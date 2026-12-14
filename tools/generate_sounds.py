#!/usr/bin/env python3
"""삼체 궤도 시뮬레이터 — 우주 배경음·효과음 합성기.

외부 음원 없이 numpy 로 직접 만든 앰비언트를 ffmpeg 로 mp3 로 인코딩한다.
- sounds/bgm.mp3    : 22초, 이음매 없이 반복되는 우주 앰비언트 (패드 + 서브 베이스 + 별의 아르페지오)
- sounds/launch.mp3 : 천체 발사 — 상승하는 휘슬 + 낮은 울림
- sounds/merge.mp3  : 두 천체가 하나로 — 유리 같은 화음 + 낮게 가라앉는 서브
- sounds/preset.mp3 : 프리셋 전환 — 짧은 디지털 블립

이음매 없는 루프 비법:
 1) 모든 지속음의 주파수를 루프 길이에 맞춰 정수 주기로 맞춘다(f = round(f*DUR)/DUR).
 2) 감쇠하는 소리(별 종소리)는 모듈러 덧셈으로 꼬리를 루프 앞쪽에 겹친다.
 3) 리버브는 원형 합성곱(circular convolution)으로 처리해 꼬리가 시작부분에 감긴다.

사용법: python3 tools/generate_sounds.py
"""
from __future__ import annotations

import os
import subprocess
import sys
import tempfile

import numpy as np

SR = 44100
DUR = 22.0                     # BGM 루프 길이(초)
N = int(round(SR * DUR))
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "sounds")
rng = np.random.default_rng(20261214)


# ---------------------------------------------------------------- helpers
def qfreak(f: float) -> float:
    """루프 길이 안에서 정수 주기가 되는 주파수로 맞춘다(이음매 없는 지속음)."""
    return max(1.0, round(f * DUR)) / DUR


def smooth_env(n: int, edge: int) -> np.ndarray:
    e = np.ones(n)
    edge = max(1, min(edge, n // 2))
    ramp = np.sin(np.linspace(0, np.pi / 2, edge)) ** 2
    e[:edge] = ramp
    e[-edge:] = ramp[::-1]
    return e


def periodic_lfo(depth: float, cycles: int, phase: float = 0.0) -> np.ndarray:
    """루프 안에서 정수 사이클인 느린 LFO(이음매 유지)."""
    t = np.arange(N) / SR
    return 1.0 - depth + depth * (0.5 + 0.5 * np.sin(2 * np.pi * cycles * t / DUR + phase))


def add_wrapped(buf: np.ndarray, start: int, sig: np.ndarray, gain: float = 1.0) -> None:
    """감쇠음을 루프 경계에 걸쳐도 이음매 없이 겹친다."""
    n = len(sig)
    if n == 0:
        return
    idx = (np.arange(n) + start) % len(buf)
    np.add.at(buf, idx, sig * gain)


def pad_voice(freq: float, amp: float, partials=((1, 1.0), (2, 0.34), (3, 0.16), (4, 0.08), (6, 0.04)),
              detune_cents=6.0) -> np.ndarray:
    t = np.arange(N) / SR
    out = np.zeros(N)
    det = 2 ** (detune_cents / 1200.0)
    for mult, pa in partials:
        # 살짝 어긋난 두 겹으로 두께를 준다(정수 주기 유지)
        for dm in (1.0, det):
            f = qfreak(freq * mult * dm)
            if f >= SR / 2 - 200:
                continue
            out += pa * 0.5 * np.sin(2 * np.pi * f * t + rng.uniform(0, 2 * np.pi))
    return out * amp


def bell(freq: float, dur: float, amp: float) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    env = (1 - np.exp(-t / 0.008)) * np.exp(-t / (dur * 0.30))
    sig = np.zeros(n)
    for mult, pa, dec in ((1.0, 1.0, 1.0), (2.01, 0.42, 0.7), (3.02, 0.2, 0.45), (5.04, 0.09, 0.3)):
        sig += pa * np.sin(2 * np.pi * freq * mult * t) * np.exp(-t / (dur * 0.30 * dec))
    return sig * env * amp


def circular_reverb(x: np.ndarray, decay: float, mix: float, seed: int) -> np.ndarray:
    """원형 합성곱 리버브 — 꼬리가 루프 시작부분에 감겨 이음매가 유지된다."""
    r = np.random.default_rng(seed)
    irn = int(decay * SR)
    it = np.arange(irn) / SR
    ir = r.normal(0, 1, irn) * np.exp(-it / (decay * 0.34))
    # 초기 반사음 몇 개로 공간감을 준다
    for d, g in ((0.011, 0.5), (0.019, 0.36), (0.031, 0.28), (0.047, 0.2)):
        k = int(d * SR)
        if k < irn:
            ir[k] += g
    ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
    wet = np.fft.irfft(np.fft.rfft(x) * np.fft.rfft(ir, len(x)), len(x))
    return (1 - mix) * x + mix * wet * 1.6


def normalize(x: np.ndarray, peak_db: float = -3.0) -> np.ndarray:
    peak = np.max(np.abs(x)) + 1e-12
    return x * (10 ** (peak_db / 20.0) / peak)


def save_mp3(sig: np.ndarray, name: str, bitrate: str = "128k") -> None:
    os.makedirs(OUT, exist_ok=True)
    mp3_path = os.path.join(OUT, name + ".mp3")
    if sig.ndim == 1:
        sig = np.stack([sig, sig], axis=1)
    pcm = np.clip(sig, -1.0, 1.0)
    pcm16 = (pcm * 32767.0).astype("<i2")
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        wav_path = tmp.name
    try:
        import wave

        with wave.open(wav_path, "wb") as w:
            w.setnchannels(2)
            w.setsampwidth(2)
            w.setframerate(SR)
            w.writeframes(pcm16.tobytes())
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-i", wav_path, "-codec:a", "libmp3lame",
             "-b:a", bitrate, "-ar", str(SR), mp3_path],
            check=True, capture_output=True,
        )
        size = os.path.getsize(mp3_path) / 1024
        dur = len(sig) / SR
        print(f"  ✔ sounds/{name}.mp3  {dur:.2f}s  {size:.0f} KB")
    finally:
        os.unlink(wav_path)


# ------------------------------------------------------------------ BGM
def build_bgm() -> np.ndarray:
    """A 단조 9화음 위를 별이 천천히 흐르는 22초 앰비언트 루프."""
    left = np.zeros(N)
    right = np.zeros(N)

    # 1) 서브 드론 + 낮은 패드 (우주 바닥의 웅웅거림)
    drone = pad_voice(55.0, 0.30, partials=((1, 1.0), (2, 0.22), (3, 0.06)), detune_cents=4.0)
    drone *= periodic_lfo(0.28, 1, 0.0)
    pad_a = pad_voice(110.0, 0.20)
    pad_b = pad_voice(164.81, 0.15)          # E3
    pad_c = pad_voice(246.94, 0.10)          # B3 (9th)
    pad_d = pad_voice(261.63, 0.085)         # C4 (단3도)
    pad_e = pad_voice(329.63, 0.06)          # E4

    # 밝기가 아주 천천히 숨 쉬는 상층 패드
    bright = pad_voice(523.25, 0.045, partials=((1, 1.0), (2, 0.2)), detune_cents=9.0)
    bright *= periodic_lfo(0.65, 2, 1.1)

    # 2) 별의 아르페지오 — 펜타토닉(Am9) 종소리가 루프를 따라 흐른다
    scale = [440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5]
    step = DUR / 18.0
    arp = np.zeros(N)
    for i in range(18):
        idx = [0, 2, 4, 3, 5, 1, 4, 6, 2, 5, 3, 1, 4, 0, 5, 2, 6, 3][i]
        f = scale[idx]
        amp = 0.085 * (0.75 + 0.25 * np.sin(2 * np.pi * i / 18))
        add_wrapped(arp, int(i * step * SR), bell(f, 2.8, amp))
    # 한 옥타브 위의 아주 옅은 반짝임
    for i in range(9):
        add_wrapped(arp, int((i * DUR / 9.0 + 0.8) * SR), bell(scale[(i * 2) % len(scale)] * 2, 1.8, 0.028))

    # 3) 성간 바람 — 아주 옅은 노이즈 스웰
    t = np.arange(N) / SR
    wind = rng.normal(0, 1, N)
    # 간단한 저역 통과(누적 평균)로 부드럽게
    k = 220
    kern = np.hanning(k)
    kern /= kern.sum()
    wind = np.convolve(wind, kern, mode="same")
    wind *= 0.05 * (0.5 + 0.5 * np.sin(2 * np.pi * 1 * t / DUR - np.pi / 2)) ** 2

    body = drone + pad_a + pad_b + pad_c + pad_d + pad_e + bright + arp + wind

    # 4) 리버브(좌우를 살짝 다르게 → 넓은 공간)
    left = circular_reverb(body, 3.2, 0.42, 11)
    right = circular_reverb(body, 3.6, 0.45, 29)

    # 5) 좌우를 미세하게 어긋나게(스테레오 폭) — 지연은 루프 안에서 감긴다
    shift = int(0.006 * SR)
    right = np.roll(right, shift)

    stereo = np.stack([left, right], axis=1)
    stereo = normalize(stereo, -3.5)
    print("  · BGM 피크", round(float(np.max(np.abs(stereo))), 3))
    return stereo


# ------------------------------------------------------------------ SFX
def sfx_launch() -> np.ndarray:
    dur = 0.62
    n = int(dur * SR)
    t = np.arange(n) / SR
    # 상승하는 휘슬
    f0, f1 = 180.0, 1150.0
    ph = 2 * np.pi * np.cumsum(np.linspace(f0, f1, n)) / SR
    whistle = np.sin(ph) * (1 - np.exp(-t / 0.03)) * np.exp(-t / 0.34) * 0.34
    whistle += 0.12 * np.sin(2 * ph) * np.exp(-t / 0.22)
    # 바람 소리
    noise = rng.normal(0, 1, n)
    kern = np.ones(48) / 48
    noise = np.convolve(noise, kern, mode="same")
    noise *= np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 2 * 0.22
    # 낮은 울림
    sub = np.sin(2 * np.pi * 58 * t) * np.exp(-t / 0.16) * 0.5
    sig = whistle + noise + sub
    sig[-int(0.05 * SR):] *= np.linspace(1, 0, int(0.05 * SR))
    return normalize(np.stack([sig, np.roll(sig, 40)], axis=1), -3.0)


def sfx_merge() -> np.ndarray:
    dur = 0.95
    n = int(dur * SR)
    t = np.arange(n) / SR
    sig = np.zeros(n)
    # 유리 같은 화음 (5도 + 옥타브)
    for f, a, d in ((880.0, 0.32, 0.30), (1320.0, 0.2, 0.22), (1760.0, 0.1, 0.16)):
        sig += a * np.sin(2 * np.pi * f * t) * np.exp(-t / d)
    # 가라앉는 서브
    f = np.linspace(190.0, 88.0, n)
    ph = 2 * np.pi * np.cumsum(f) / SR
    sig += 0.4 * np.sin(ph) * np.exp(-t / 0.24)
    # 짧은 반짝임
    sig[: int(0.12 * SR)] += 0.12 * rng.normal(0, 1, int(0.12 * SR)) * np.exp(
        -np.arange(int(0.12 * SR)) / (0.03 * SR)
    )
    sig = circular_reverb(np.pad(sig, (0, 0)), 1.1, 0.25, 7)[:n]
    sig[-int(0.06 * SR):] *= np.linspace(1, 0, int(0.06 * SR))
    return normalize(np.stack([sig, np.roll(sig, 26)], axis=1), -3.5)


def sfx_preset() -> np.ndarray:
    dur = 0.36
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = np.linspace(620.0, 990.0, n)
    ph = 2 * np.pi * np.cumsum(f) / SR
    sig = 0.34 * np.sin(ph) * np.exp(-t / 0.09)
    sig += 0.12 * np.sin(2 * ph) * np.exp(-t / 0.06)
    sig += 0.06 * np.sin(0.5 * ph) * np.exp(-t / 0.12)
    sig[-int(0.04 * SR):] *= np.linspace(1, 0, int(0.04 * SR))
    return normalize(np.stack([sig, np.roll(sig, 18)], axis=1), -6.0)


def main() -> None:
    print("🛸 삼체 궤도 시뮬레이터 사운드 합성")
    save_mp3(build_bgm(), "bgm", bitrate="128k")
    save_mp3(sfx_launch(), "launch")
    save_mp3(sfx_merge(), "merge")
    save_mp3(sfx_preset(), "preset")
    print("완료:", OUT)


if __name__ == "__main__":
    main()
