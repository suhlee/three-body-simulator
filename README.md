# 🛸 삼체 궤도 시뮬레이터 · Three-Body Orbit Simulator

세 천체의 중력만으로 이루어지는 궤도를 실시간으로 보고, 직접 손으로 밀어 보는 브라우저 시뮬레이터입니다.
8자 안정 궤도부터 소설 《삼체》의 혼돈 시대까지, 여섯 가지 초기 조건을 프리셋으로 담았습니다.
**2D / 3D 보기**를 버튼 하나로 오가며, 3D 에서는 궤도를 360° 돌려 보는 입체 카메라로 감상할 수 있습니다.
빌드 도구도, 서버도, 외부 라이브러리도 필요 없습니다. `index.html` 을 열면 바로 돌아갑니다.

**An interactive N-body gravity playground** — RK4 integration with adaptive sub-stepping,
glowing canvas rendering, live energy diagnostics, six presets including the
Chenciner–Montgomery figure-eight and a *Trisolaris* stable/chaotic era monitor,
and a **true 3D view** with a perspective orbit camera and depth-sorted glow trails.
No build step, no dependencies, works straight from `index.html`.

---

## 실행

```bash
# 1) 그냥 열기
open index.html            # macOS
xdg-open index.html        # Linux
start index.html           # Windows

# 2) 로컬 서버로 열기(권장, 모바일 테스트용)
python3 -m http.server 8000
# → http://localhost:8000
```

파일 구성이 단순한 정적 사이트라 GitHub Pages 로도 그대로 배포할 수 있습니다
(공개 저장소에서 Settings → Pages → Branch: `main` / root).

---

## 조작

| 동작 | 결과 |
| --- | --- |
| 캔버스 드래그 | 그 자리에서 새 천체를 발사 (드래그 방향·길이 = 초기 속도 벡터) |
| 천체 탭/클릭 | 그 천체 추적 시작 (다시 빈 곳을 탭하면 무게중심 추적) |
| 이동 모드 + 드래그 | 시점 이동 (3D 보기에서는 **궤도 회전** — 방위각·고도) |
| 마우스 휠 | 커서 위치를 기준으로 확대·축소 |
| 두 손가락 | 확대·축소 + 시점 이동 / 3D 보기에서는 확대 + 시점 회전 (모바일) |
| `Space` | 재생 / 일시정지 |
| `S` | 한 스텝 진행 (에너지 보존을 눈으로 확인) |
| `R` | 현재 프리셋을 처음 상태로 |
| `F` | 화면 맞춤 |
| `V` | 속도 벡터 표시 |
| `C` | 추적 방식 순환 (무게중심 → 고정 → 선택 천체) |
| `L` | 발사 모드 ↔ 이동(궤도 회전) 모드 |
| `D` | **2D 보기 ↔ 3D 보기** |
| `1` – `6` | 프리셋 전환 |

하단 바에서 시간 배율(0.1–4×), 중력 상수 G(0.2–2), 궤적 길이(0–2000점), 궤적 잔상,
발사 질량(0.05–3)을 조절하고, **충돌·합체 / 속도 벡터 / 무게중심 / 이름 표시**를 켜고 끌 수 있습니다.
같은 줄 오른쪽의 **🎵 배경음 ON/OFF · 🔊 효과음 ON/OFF** 칩으로 소리를 끌 수 있고, 이 선택은 기기에 저장됩니다.

iPhone 은 화면을 **처음 만진 순간**(탭·드래그)에만 소리를 열어 주므로, 첫 터치에서 BGM 이 함께 시작됩니다.

---

## 2D / 3D 보기

하단 바의 **2D 보기 / 3D 보기** 버튼(또는 `D` 키) 하나로 평면 보기와 입체 보기를 오갑니다.

- **물리 자체가 3차원입니다.** 상태 벡터가 `[x, y, z, vx, vy, vz]` 이고, 2D 프리셋은 `z = vz = 0` 인
  평면 문제일 뿐입니다. 3D 보기로 들어가면 **지금 돌고 있는 계를 그대로** x축 둘레로 기울이고
  천체마다 작은 `z·vz` 를 더해 입체 궤도로 세웁니다(시간·위치·질량은 그대로).
  2D 로 돌아가면 다시 `z = vz = 0` 으로 눕습니다.
- **궤도 카메라**: 3D 보기에서는 `이동 모드` 가 `궤도 회전` 으로 바뀝니다. 빈 곳을 드래그하면
  방위각(360°)과 고도(7°–83°)가 돌아가고, 손을 떼면 **관성**으로 살짝 더 돕니다.
  두 손가락은 확대·회전, 휠은 확대·축소입니다.
- **원근 투영**: `(x, y, z)` 를 방위각·고도·초점거리(6.4)로 투영합니다. 고도를 90° 로 두면
  평면 보기와 정확히 같은 좌표가 됩니다(테스트로 보장).
- **깊이 정렬**: 별과 궤적 조각을 12개 깊이 층으로 나눠 **먼 것부터** 그립니다. 가까운 별은
  크고 밝게, 먼 별은 작고 흐리게 그려지고, 가까운 별·궤적이 먼 것 위를 지나갑니다.
- **기준면 격자**: `z = 0` 면에 동심원 4겹 + 방사선 12개를 깔고, 천체가 있던 자리를 점선 수선과
  작은 원으로 바닥에 표시합니다. 별이 평면에서 얼마나 떠 있는지 바로 읽힙니다.
- **3D 발사**: 3D 보기에서 드래그하면 화면 기준면 위의 그 자리에 천체가 놓이고, 드래그 방향이
  카메라 평면의 속도가 되며 여기에 평면 밖 성분 18% 가 더해져 입체 궤도로 날아갑니다.
- **프리셋별 입체 정도**: 8자·라그랑주처럼 대칭이 중요한 계는 기울기만 주고(잡음 8–10%),
  `삼체 · 혼돈 시대` 는 17%, `무작위 성단` 은 34% 로 두께를 크게 주어 입체 성단이 됩니다.
  같은 프리셋은 언제 열어도 같은 3D 초기 조건으로 시작합니다(결정론적 시드).

---

## 사운드

외부 음원 없이 `numpy` 로 직접 합성하고 `ffmpeg` 로 인코딩합니다(`python3 tools/generate_sounds.py`).

| 파일 | 길이 | 내용 |
| --- | --- | --- |
| `sounds/bgm.mp3` | 22.0초 | 이음매 없이 반복되는 우주 앰비언트 — 55 Hz 서브 드론, Am9 패드, 펜타토닉 별의 아르페지오, 성간 바람, 원형 합성곱 리버브 |
| `sounds/launch.mp3` | 0.62초 | 천체 발사 — 180→1150 Hz 로 올라가는 휘슬 + 바람 + 58 Hz 낮은 울림 |
| `sounds/merge.mp3` | 0.95초 | 충돌·합체 — 유리 같은 화음 + 190→88 Hz 로 가라앉는 서브 + 반짝임 |
| `sounds/preset.mp3` | 0.36초 | 프리셋 전환·리셋 — 620→990 Hz 디지털 블립 |

**루프가 끊기지 않는 이유**

1. 지속음의 주파수를 루프 길이에 맞춰 정수 주기로 양자화합니다(`f = round(f·DUR)/DUR`).
2. 감쇠하는 종소리는 모듈러 덧셈으로 꼬리를 루프 앞부분에 겹칩니다.
3. 리버브는 **원형 합성곱**(`fft(x)·fft(ir)` 후 역변환)이라 꼬리가 시작 부분에 감깁니다.

재생은 `<audio>` 엘리먼트만 씁니다(`AudioContext` 미의존 → iPhone 에서도 소리가 납니다).
효과음은 이름별 2개짜리 풀로 겹쳐 재생을 처리하고, 잠금 해제용 무음 재생은 140 ms 뒤 되돌립니다.
설정은 `localStorage` 의 `tb.bgm` / `tb.sfx` 에 `1`/`0` 으로 저장됩니다.

---

## 프리셋

| # | 프리셋 | 구성 | 포인트 |
| --- | --- | --- | --- |
| 1 | **8자 안정 궤도** (Figure-8) | 같은 질량의 별 3개 | Chenciner–Montgomery 주기해. 6.33 시간 단위마다 제자리로 돌아옵니다. |
| 2 | **삼체 · 혼돈 시대** (Trisolaris) | 세 태양 + 작은 행성 | 8자 해를 2% 어긋나게 시작한 세 태양. 행성은 한 태양을 돌며, 다른 태양이 다가올 때 “혼돈 시대”가 됩니다. |
| 3 | **라그랑주 삼각형** (Lagrange) | 같은 질량의 별 3개 | 정삼각형을 유지한 채 함께 회전하는 해석해(L4·L5 원리). |
| 4 | **피타고라스 삼체** (Pythagorean 3-4-5) | 질량 3·4·5 | Burrau(1913)의 고전 혼돈 문제. 근접 삼체 통과 뒤 쌍성 + 탈출체로 갈라집니다. |
| 5 | **태양–지구–달** (Hierarchical) | 위계적 3체 | 규모가 다른 두 궤도가 겹친 구조. 달은 지구를 따라 사이클로이드를 그립니다. |
| 6 | **무작위 성단** (Random Cluster) | 8체, 고정 난수 시드 | 중력 붕괴·근접 산란·합체가 연달아 일어납니다. |

`삼체 · 혼돈 시대` 는 화면 위쪽에 **시대 배지**가 나타납니다. 배지에는 지금 행성에서 가장 가까운
“다른 태양”까지의 거리가 함께 표시됩니다.

프리셋마다 **합체 기본값**이 다릅니다. 성단은 합체가 켜진 채로 시작하고, 나머지는 천체가 서로를
통과하는 탄성 충돌로 시작합니다(피타고라스 문제의 쌍성·탈출체 결과를 보려면 합체를 끄는 편이 좋습니다).

---

## 물리

### 적분기 (RK4 + 적응 스텝)

상태 벡터 `y = [x, y, z, vx, vy, vz] × N` 에 대해 고전적인 4차 룽게–쿠타를 사용합니다.
2D 프리셋은 `z = vz = 0` 이므로 평면 문제와 완전히 같은 궤적을 냅니다.

```
dr/dt = v
dv_i/dt = Σ_{j≠i} G m_j (r_j − r_i) / (|r|² + ε²)^{3/2}
```

- **softening ε**: 두 천체가 극단적으로 가까워질 때 힘이 무한대로 튀는 것을 막습니다.
  프리셋마다 값이 다릅니다(0.004–0.015).
- **적응 스텝**: 매 스텝마다 두 천체의 동역학적 시간 `τ = √(r³ / G(m₁+m₂))` 를 계산해
  `h ≤ 0.02τ` 로 제한합니다(하한 `dt/40`). 근접 통과 구간에서만 스텝이 잘게 쪼개지므로,
  평소에는 빠르고 결정적인 순간에는 정확합니다.
- 스텝당 연산은 O(N²)이며, 프레임당 스텝 수는 900개로 제한해 시간 배율을 크게 올려도
  프레임이 무너지지 않습니다.

### 충돌·합체

켜면 두 천체의 표면이 닿는 순간 하나로 합쳐집니다.

- 질량은 합, 위치는 무게중심, 속도는 운동량 보존(`p = m₁v₁ + m₂v₂`)으로 결정
- 반지름은 `r = 0.06 · m^{1/3}` (밀도 일정), 색은 질량 가중 혼합
- 합체는 **비탄성 충돌**이라 역학적 에너지가 줄어듭니다(상호 위치에너지가 내부 에너지로).
  그래서 합체 직후 에너지 기준선을 다시 잡아, HUD의 “에너지 오차”가 적분 오차만 가리키게 했습니다.

### 에너지와 오차

```
KE = Σ ½ m v²
PE = −Σ_{i<j} G m_i m_j / √(r² + ε²)
E  = KE + PE,   오차 = (E − E₀) / |E₀|
```

실측값(테스트에 포함):

| 계 | 조건 | 에너지 오차 |
| --- | --- | --- |
| 8자 궤도 | 20주기(≈126 시간 단위) | < 1e-12 |
| 8자 궤도 | 스텝 0.008 → 0.004 | 오차비 ≈ 16 (4차 수렴 확인) |
| 라그랑주·태양계 | 10 시간 단위 | < 1e-13 |
| 피타고라스 | 60 시간 단위(근접 삼체 통과 포함) | ≈ 0.04 % |

### 삼체 시대 판정 (Trisolaris)

행성이 도는 **주 태양**(가장 가까운 태양)과 나머지 태양의 조석비를 씁니다.

```
tide = Σ_{i≠host} (m_i / d_i²) / (m_host / d_host²)
```

이 값을 1.0 시간 단위로 이동 평균하고, 히스테리시스 문턱(`0.045` / `0.07`)과
최소 지속 시간(2.5)으로 **안정 시대 ↔ 혼돈 시대**를 판정합니다.
문턱을 두 개 두는 이유는 값이 경계 근처에서 흔들릴 때 배지가 깜빡이지 않게 하기 위해서입니다.
행성이 태양에 삼켜지거나 계 밖으로 밀려나면 배지가 그 사실을 알려 줍니다.

---

## HUD 읽기

| 항목 | 의미 |
| --- | --- |
| 경과 시간 | 시뮬레이션 시간(프레임 시간 × 시간 배율) |
| 천체 수 / 합체 | 현재 천체 수, 누적 합체 횟수 |
| 운동·위치·총 에너지 | 위의 정의 (G = 1 기준 단위) |
| 에너지 오차 | `(E − E₀)/|E₀|` — 0.5% 이하 초록, 2% 이상 빨강 |
| 최소 표면 간격 | 두 천체 표면 사이 최소 거리(음수면 겹침) |
| 보기 | `2D` 또는 `3D · 고도각` |
| 평면 이탈 \|z\| | 천체 중 가장 큰 \|z\| — 3D 궤도가 실제로 평면을 벗어난 정도 |
| 프레임 | 초당 프레임(지수 평활) |

---

## 파일 구조

```
three-body-simulator/
├── index.html            # 마크업 + HUD/컨트롤 + <audio id="bgm">
├── style.css             # 다크 스페이스 UI, 반응형
├── js/
│   ├── physics.js        # System·RK4·적응 스텝·에너지·합체 (DOM 비의존)
│   ├── presets.js        # 여섯 가지 초기 조건과 메타데이터
│   ├── renderer.js       # 캔버스 렌더러(발광·궤적·벡터·섬광)
│   ├── audio.js          # BGM·효과음 재생, ON/OFF 토글, localStorage
│   └── app.js            # 카메라·입력·HUD·시대 판정·애니메이션 루프
├── sounds/
│   ├── bgm.mp3           # 22초 무한 루프 앰비언트
│   ├── launch.mp3        # 발사
│   ├── merge.mp3         # 합체
│   └── preset.mp3        # 프리셋 전환
├── tools/
│   ├── generate_sounds.py # numpy+ffmpeg 사운드 합성기
│   └── sync_mini_app.py   # mini-apps/three-body-simulator 동기화
├── tests/
│   ├── dom-stub.js       # Node용 최소 DOM·캔버스 스텁
│   ├── physics.test.js   # 적분 정확도·보존 법칙·합체
│   ├── app.test.js       # 부팅·프리셋·입력·HUD·시대 배지
│   ├── audio.test.js     # 사운드 잠금 해제·토글·저장·가시성 처리
│   ├── page.test.js      # 페이지/사운드 자산 검사(외부 요청 0)
│   └── run.js            # 테스트 러너
├── package.json
├── LICENSE
└── README.md
```

`physics.js` 는 DOM 을 전혀 쓰지 않으므로 브라우저와 Node 양쪽에서 같은 코드를 씁니다.
스크립트는 ES 모듈이 아닌 클래식 스크립트라서, `file://` 로 열어도 CORS 문제 없이 동작합니다.

---

## 테스트

```bash
node tests/run.js      # 또는: npm test
```

브라우저 없이 검증합니다(최소 DOM 스텁으로 `app.js`·`renderer.js`·`audio.js` 까지 실행). 현재 **72개** 통과.

검증 항목:

- 8자 궤도 한 주기 복귀, 20주기 에너지 보존
- RK4 4차 수렴(스텝 절반 → 오차 1/16)
- 모든 프리셋 10 시간 단위 적분 후 유한성·에너지 오차
- 운동량 보존, 달–지구 위계 안정성, 삼체 행성의 결박
- 근접 통과 시 적응 스텝 축소, softening 하에서의 비발산
- 합체의 질량·운동량 보존, 합체 후 에너지 기준선 재설정
- 드래그 발사, 탭 추적, 이동 모드, 휠 줌, 단축키, 슬라이더, 토글, 리셋, 리사이즈
- 시대 배지 노출/판정/히스테리시스, 합체 HUD, 천체 수 상한
- 사운드: 오디오 풀·기본값·첫 제스처 잠금 해제·효과음 재생 게이트·토글 저장·가시성 처리
- 페이지·자산: `<audio>`·토글·외부 요청 0·사운드 4종 존재
- 3D: 2D 프리셋의 평면성, `lift3D` 의 3D 무게중심·운동량·결정론, 3D 적분의 에너지·운동량 보존,
  3D 합체의 z 운동량, `setDimension` 왕복, 투영↔역투영, 원근 크기 차, 깊이 층·기준면 격자·바닥 자취,
  3D 궤도 회전·관성·고도 한계, 3D 발사의 `vz`, 3D 에서의 탭 추적, 모든 프리셋의 3D 유한성

---

## 참고

- Chenciner, A. & Montgomery, R. (2000), *A remarkable periodic solution of the three-body problem in the case of equal masses*, Annals of Mathematics 152.
- Šuvakov, M. & Dmitrašinović, V. (2013), *Three classes of Newtonian three-body planar periodic orbits*, PRL 110.
- Burrau, C. (1913), *Numerische Berechnung eines Spezialfalles des Dreikörperproblems*.
- Gascheau (1843) 의 정삼각형 해 안정 조건.

## 라이선스

MIT License. `LICENSE` 참고.

---

## English

**Three-Body Orbit & Gravity Simulator** — a dependency-free, build-free canvas app.

- **Physics**: 4th-order Runge–Kutta on the full N-body state, with Plummer softening
  and an adaptive sub-step limited by the local dynamical time `τ = √(r³/G(m₁+m₂))`.
- **Bodies**: 3 by default; drag anywhere on the canvas to launch more with a velocity
  vector, tap a body to follow it, pinch/wheel to zoom.
- **2D / 3D view**: one tap (or `D`) lifts the running system out of the plane into a true 3D
  orbit; drag empty space to orbit the perspective camera (360° azimuth, 7°–83° elevation,
  smooth inertia), pinch to zoom. Stars and trail segments are depth-bucketed and drawn
  back-to-front with perspective-scaled radius and depth-attenuated glow, over a `z = 0`
  reference grid with height drop-lines.
- **Presets**: figure-eight (Chenciner–Montgomery), Trisolaris chaos with a stable/chaotic
  era monitor, Lagrange equilateral, Pythagorean 3-4-5, Sun–Earth–Moon, and a random cluster.
- **Diagnostics**: elapsed time, KE/PE/total energy, energy drift, minimum separation,
  merge count, max |z|, view mode, FPS.
- **Merging** (optional): momentum-conserving inelastic collisions with mass-proportional
  radii, energy baseline re-anchored after each merge so the HUD reports integration error only.
- **Tests**: `node tests/run.js` runs 72 headless checks (physics + app + audio + page) with a
  minimal DOM stub.

Open `index.html`, or serve the folder with any static server.
