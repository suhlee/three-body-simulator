/*
 * 삼체 궤도 시뮬레이터 — 사운드
 *   BGM: sounds/bgm.mp3 (22초 무한 루프) · 효과음: launch / merge / preset
 *
 * iPhone 은 사용자가 화면을 처음 만진 순간(제스처 안)에만 소리를 열어 준다.
 * 그래서 첫 탭·드래그에서 unlock() 을 부르고, 그 뒤로는 자유롭게 재생한다.
 * 설정은 localStorage(tb.bgm / tb.sfx)에 남겨 다음에 열어도 그대로다.
 */
(function (root) {
  'use strict';

  var TB = root.TB = root.TB || {};
  var doc = root.document;

  var SFX = ['launch', 'merge', 'preset'];
  var BGM_KEY = 'tb.bgm';
  var SFX_KEY = 'tb.sfx';
  var BGM_VOLUME = 0.38;
  var SFX_VOLUME = 0.55;

  function pref(key, fallback) {
    try {
      var v = root.localStorage.getItem(key);
      return v === null ? fallback : v === '1';
    } catch (e) { return fallback; }
  }
  function store(key, on) {
    try { root.localStorage.setItem(key, on ? '1' : '0'); } catch (e) { /* 무시 */ }
  }
  function safePlay(el) {
    try {
      var p = el.play();
      if (p && p.catch) p.catch(function () {});
    } catch (e) { /* 자동재생 차단 등 */ }
  }

  var A = {
    bgmOn: pref(BGM_KEY, true),
    sfxOn: pref(SFX_KEY, true),
    ready: false,
    bgmEl: null,
    pools: {},
    els: {},

    init: function () {
      if (this.bgmEl) return;
      this.bgmEl = doc.getElementById('bgm');
      if (!this.bgmEl) {
        this.bgmEl = new root.Audio('sounds/bgm.mp3');
        this.bgmEl.loop = true;
        if (this.bgmEl.setAttribute) this.bgmEl.setAttribute('preload', 'auto');
      }
      this.bgmEl.loop = true;
      this.bgmEl.volume = BGM_VOLUME;

      for (var i = 0; i < SFX.length; i++) {
        var name = SFX[i];
        var pool = [];
        for (var j = 0; j < 2; j++) {
          var a = new root.Audio('sounds/' + name + '.mp3');
          a.preload = 'auto';
          a.volume = SFX_VOLUME;
          pool.push(a);
        }
        this.pools[name] = pool;
      }

      this.els.bgmToggle = doc.getElementById('bgmToggle');
      this.els.sfxToggle = doc.getElementById('sfxToggle');
      this.els.bgmState = doc.getElementById('bgmState');
      this.els.sfxState = doc.getElementById('sfxState');

      var self = this;
      if (this.els.bgmToggle && this.els.bgmToggle.addEventListener) {
        this.els.bgmToggle.addEventListener('click', function () { self.setBGM(!self.bgmOn); });
      }
      if (this.els.sfxToggle && this.els.sfxToggle.addEventListener) {
        this.els.sfxToggle.addEventListener('click', function () { self.setSFX(!self.sfxOn); });
      }
      if (doc.addEventListener) {
        doc.addEventListener('visibilitychange', function () {
          if (doc.hidden) {
            self.pauseBGM();
          } else if (self.ready && self.bgmOn) {
            safePlay(self.bgmEl);
          }
        });
      }
      this.sync();
    },

    // 사용자가 처음 화면을 만진 순간(제스처 안)에만 오디오 잠금을 푼다
    unlock: function () {
      if (this.ready) return;
      this.ready = true;
      this.sync();
      var self = this;
      // 효과음: 무음으로 한 번 재생해 잠금 해제
      SFX.forEach(function (n) {
        self.pools[n].forEach(function (a) {
          try {
            a.muted = true;
            safePlay(a);
          } catch (e) { /* 무시 */ }
        });
      });
      if (this.bgmOn) safePlay(this.bgmEl);
      root.setTimeout(function () {
        SFX.forEach(function (n) {
          self.pools[n].forEach(function (a) {
            try { a.pause(); a.currentTime = 0; a.muted = false; } catch (e) { /* 무시 */ }
          });
        });
      }, 140);
    },

    play: function (name) {
      if (!this.sfxOn || !this.ready) return;
      var pool = this.pools[name];
      if (!pool) return;
      var a = pool[0];
      for (var i = 0; i < pool.length; i++) {
        if (pool[i].paused || pool[i].ended) { a = pool[i]; break; }
      }
      try {
        a.currentTime = 0;
        a.muted = false;
        a.volume = SFX_VOLUME;
        safePlay(a);
      } catch (e) { /* 무시 */ }
    },

    pauseBGM: function () {
      try { this.bgmEl.pause(); } catch (e) { /* 무시 */ }
    },

    setBGM: function (on) {
      this.bgmOn = !!on;
      store(BGM_KEY, this.bgmOn);
      if (this.bgmOn) {
        if (this.ready) safePlay(this.bgmEl);
        else this.unlock();          // 토글 누른 순간이 첫 제스처일 수 있다
      } else {
        this.pauseBGM();
      }
      this.sync();
    },

    setSFX: function (on) {
      this.sfxOn = !!on;
      store(SFX_KEY, this.sfxOn);
      if (this.sfxOn && !this.ready) this.unlock();
      this.sync();
      if (this.sfxOn) this.play('preset');
    },

    sync: function () {
      var b = this.els.bgmToggle, s = this.els.sfxToggle;
      if (b && b.setAttribute) {
        b.setAttribute('aria-pressed', this.bgmOn ? 'true' : 'false');
        if (b.classList) b.classList.toggle('is-off', !this.bgmOn);
      }
      if (s && s.setAttribute) {
        s.setAttribute('aria-pressed', this.sfxOn ? 'true' : 'false');
        if (s.classList) s.classList.toggle('is-off', !this.sfxOn);
      }
      if (this.els.bgmState) this.els.bgmState.textContent = this.bgmOn ? 'ON' : 'OFF';
      if (this.els.sfxState) this.els.sfxState.textContent = this.sfxOn ? 'ON' : 'OFF';
    }
  };

  TB.Audio = A;

  // 스크립트는 본문 끝에서 불리므로 DOM 은 이미 준비되어 있다
  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', function () { A.init(); });
  } else {
    A.init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
