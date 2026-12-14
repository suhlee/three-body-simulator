/*
 * 사운드(js/audio.js) 테스트 — 브라우저 없이 DOM/오디오 스텁으로 검증
 *   node tests/run.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'js', 'audio.js'), 'utf8');

function makeClassList() {
  const set = new Set();
  return {
    add() { for (const n of arguments) set.add(n); },
    remove() { for (const n of arguments) set.delete(n); },
    contains(n) { return set.has(n); },
    toggle(n, force) {
      const want = force === undefined ? !set.has(n) : !!force;
      if (want) set.add(n); else set.delete(n);
      return want;
    }
  };
}

function makeElement(id) {
  return {
    id: id,
    textContent: '',
    classList: makeClassList(),
    _attributes: Object.create(null),
    _listeners: Object.create(null),
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
    dispatch(type, ev) { (this._listeners[type] || []).forEach(function (fn) { fn(ev || {}); }); },
    setAttribute(k, v) { this._attributes[k] = String(v); },
    getAttribute(k) { return k in this._attributes ? this._attributes[k] : null; }
  };
}

function createWorld(saved) {
  const els = Object.create(null);
  const store = Object.assign({}, saved || {});
  const created = [];
  const docListeners = Object.create(null);

  function getEl(id) {
    if (!els[id]) {
      if (id === 'bgm') {
        const a = new AudioStub('sounds/bgm.mp3');
        a.id = id;
        a.classList = makeClassList();
        els[id] = a;
      } else {
        els[id] = makeElement(id);
      }
    }
    return els[id];
  }

  function AudioStub(src) {
    this.src = src;
    this.loop = false;
    this.volume = 1;
    this.muted = false;
    this.currentTime = 0;
    this.paused = true;
    this.ended = false;
    this.playCount = 0;
    created.push(this);
  }
  AudioStub.prototype.play = function () {
    this.playCount++;
    this.paused = false;
    return { catch() {} };
  };
  AudioStub.prototype.pause = function () { this.paused = true; };
  AudioStub.prototype.setAttribute = function () {};

  const timers = [];
  const sandbox = {
    console: console,
    Audio: AudioStub,
    localStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem(k, v) { store[k] = String(v); }
    },
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
    addEventListener() {},
    document: {
      readyState: 'complete',
      hidden: false,
      getElementById: getEl,
      addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
      dispatch(type, ev) { (docListeners[type] || []).forEach(function (fn) { fn(ev || {}); }); }
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  const context = vm.createContext(sandbox);
  vm.runInContext(SRC, context, { filename: 'js/audio.js' });

  return {
    A: sandbox.TB.Audio,
    els: els,
    store: store,
    created: created,
    timers: timers,
    doc: sandbox.document
  };
}

const tests = [];
function test(name, fn) { tests.push({ name: name, fn: fn }); }

test('사운드 초기화: BGM 엘리먼트와 효과음 풀을 준비하고 기본은 켜짐', function () {
  const w = createWorld();
  const A = w.A;
  assert.ok(A, 'TB.Audio 없음');
  assert.strictEqual(A.bgmEl, w.els.bgm, 'BGM 은 페이지의 <audio id="bgm"> 를 쓴다');
  assert.strictEqual(A.bgmEl.loop, true, 'BGM 루프');
  ['launch', 'merge', 'preset'].forEach(function (n) {
    assert.ok(A.pools[n] && A.pools[n].length === 2, n + ' 풀 2개');
    assert.ok(A.pools[n][0].src.indexOf('sounds/' + n + '.mp3') >= 0, n + ' 경로');
  });
  assert.strictEqual(A.bgmOn, true);
  assert.strictEqual(A.sfxOn, true);
  assert.strictEqual(w.els.bgmToggle.getAttribute('aria-pressed'), 'true');
  assert.strictEqual(w.els.bgmState.textContent, 'ON');
  assert.strictEqual(A.ready, false, '아직 잠금 상태');
});

test('첫 제스처에서 잠금이 풀리고 BGM 이 재생된다', function () {
  const w = createWorld();
  const A = w.A;
  A.play('launch');
  assert.strictEqual(A.pools.launch.filter(function (a) { return a.playCount > 0; }).length, 0,
    '잠금 전에는 소리가 나지 않는다');
  A.unlock();
  assert.strictEqual(A.ready, true);
  assert.ok(A.bgmEl.playCount >= 1, 'BGM 재생');
  assert.ok(A.pools.launch[0].playCount >= 1, '효과음 잠금 해제용 무음 재생');
  // 무음 재생은 잠시 뒤 되돌린다
  w.timers.forEach(function (fn) { fn(); });
  assert.strictEqual(A.pools.launch[0].muted, false, '무음 해제');
  assert.strictEqual(A.pools.launch[0].paused, true);
});

test('효과음 재생은 켜짐 상태에서만', function () {
  const w = createWorld();
  const A = w.A;
  A.unlock();
  const before = A.pools.merge.reduce(function (s, a) { return s + a.playCount; }, 0);
  A.play('merge');
  const after = A.pools.merge.reduce(function (s, a) { return s + a.playCount; }, 0);
  assert.strictEqual(after, before + 1, 'merge 재생');
  assert.ok(A.pools.merge.some(function (a) { return a.currentTime === 0 && !a.muted; }));
  A.setSFX(false);
  const off = A.pools.merge.reduce(function (s, a) { return s + a.playCount; }, 0);
  A.play('merge');
  assert.strictEqual(A.pools.merge.reduce(function (s, a) { return s + a.playCount; }, 0), off,
    '꺼짐 상태에서는 재생하지 않는다');
});

test('토글은 localStorage 에 남고 UI 에 반영된다', function () {
  const w = createWorld();
  const A = w.A;
  A.setBGM(false);
  A.setSFX(false);
  assert.strictEqual(w.store['tb.bgm'], '0');
  assert.strictEqual(w.store['tb.sfx'], '0');
  assert.strictEqual(w.els.bgmToggle.getAttribute('aria-pressed'), 'false');
  assert.strictEqual(w.els.bgmState.textContent, 'OFF');
  assert.strictEqual(w.els.sfxState.textContent, 'OFF');
  assert.ok(w.els.bgmToggle.classList.contains('is-off'));
  assert.strictEqual(A.bgmEl.paused, true, 'BGM 정지');
});

test('저장된 설정을 다음 실행에서 그대로 읽는다', function () {
  const w = createWorld({ 'tb.bgm': '0', 'tb.sfx': '1' });
  assert.strictEqual(w.A.bgmOn, false);
  assert.strictEqual(w.A.sfxOn, true);
  w.A.unlock();
  assert.strictEqual(w.A.bgmEl.playCount, 0, '꺼진 BGM 은 제스처에서도 재생하지 않는다');
});

test('토글 버튼 클릭이 상태를 바꾼다', function () {
  const w = createWorld();
  const A = w.A;
  w.els.bgmToggle.dispatch('click');
  assert.strictEqual(A.bgmOn, false);
  w.els.bgmToggle.dispatch('click');
  assert.strictEqual(A.bgmOn, true);
  w.els.sfxToggle.dispatch('click');
  assert.strictEqual(A.sfxOn, false);
});

test('페이지가 가려지면 BGM 을 멈춘다', function () {
  const w = createWorld();
  const A = w.A;
  A.unlock();
  w.doc.hidden = true;
  w.doc.dispatch('visibilitychange');
  assert.strictEqual(A.bgmEl.paused, true);
  w.doc.hidden = false;
  w.doc.dispatch('visibilitychange');
  assert.ok(A.bgmEl.playCount >= 2, '다시 보이면 재개');
});

module.exports = tests;
