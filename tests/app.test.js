/*
 * 앱/렌더러 테스트 (Node + 최소 DOM 스텁)
 *   node tests/run.js
 */
'use strict';

const assert = require('assert');
const { createDom, setRecorder } = require('./dom-stub');

const dom = createDom();
const TB = dom.TB;
const App = dom.App;
const state = App.state;

const tests = [];
function test(name, fn) { tests.push({ name: name, fn: fn }); }

function sys() { return App.getSystem(); }
function renderer() { return App.getRenderer(); }
function cam() { return App.getCam(); }
function txt(id) { return String(dom.get(id).textContent); }
function num(id) {
  const v = parseFloat(txt(id).replace(/[^0-9eE+.\-]/g, ''));
  return v;
}

function pointer(type, x, y, extra) {
  const ev = Object.assign({
    pointerId: 1, clientX: x, clientY: y, button: 0, altKey: false, preventDefault() {}
  }, extra || {});
  dom.get('space').dispatch(type, ev);
}

function bodyScreen(b) {
  const r = renderer();
  const c = cam();
  const s = r.scale(c.zoom);
  return { x: r.centerX() + (b.x - c.x) * s, y: r.centerY() - (b.y - c.y) * s };
}

/* ------------------------------------------------------------------ 부팅 */

test('앱이 부팅되고 프리셋 목록·HUD가 만들어진다', function () {
  assert.ok(App.isBooted(), 'booted');
  const list = dom.get('presetList');
  assert.strictEqual(list.children.length, TB.presets.length, '프리셋 버튼 수');
  assert.ok(sys() && sys().bodies.length >= 3, '기본 계');
  assert.ok(App.getPreset().id === 'trisolaris', '기본 프리셋');
  assert.ok(txt('presetDetail').length > 20, '상세 설명이 채워진다');
  assert.ok(txt('playLabel') === '일시정지', '재생 중');
});

test('모든 프리셋을 60프레임씩 돌려도 오류가 없고 수치가 유한하다', function () {
  TB.presets.forEach(function (p) {
    App.loadPreset(p.id);
    dom.runFrames(60);
    const s = sys();
    assert.ok(s.isFinite(), p.id + ' 발산');
    assert.ok(s.time > 0, p.id + ' 시간이 흐른다');
    assert.ok(s.bodies.length >= 3, p.id + ' 천체 수');
    s.bodies.forEach(function (b) {
      assert.ok(b.trail.length > 0, p.id + ' 궤적이 쌓인다');
    });
    ['hudTime', 'hudKe', 'hudPe', 'hudE', 'hudDrift', 'hudMin', 'hudFps'].forEach(function (id) {
      const v = txt(id);
      assert.ok(v.length > 0 && v.indexOf('NaN') < 0 && v.indexOf('—') < 0, p.id + ' ' + id + '=' + v);
    });
  });
});

test('프리셋 버튼을 누르면 그 계로 바뀐다', function () {
  const list = dom.get('presetList');
  const btn = list.children[2];
  btn.dispatch('click', { type: 'click' });
  assert.strictEqual(state.presetId, 'lagrange');
  assert.strictEqual(App.getPreset().id, 'lagrange');
  assert.strictEqual(btn.getAttribute('aria-selected'), 'true');
  App.loadPreset('trisolaris');
});

/* ------------------------------------------------------------------- HUD */

test('8자 궤도의 적분 오차는 HUD에 작게 표시된다', function () {
  App.loadPreset('figure8');
  dom.runFrames(240);
  const drift = Math.abs(num('hudDrift'));
  assert.ok(drift < 1e-4, '드리프트 ' + drift);
  assert.ok(num('hudTime') > 3, '경과 시간');
  assert.strictEqual(txt('hudBodies'), '3');
});

/* --------------------------------------------------------------- 시대 표시 */

test('삼체 프리셋에서만 시대 배지가 나타나고 시대가 판정된다', function () {
  App.loadPreset('trisolaris');
  assert.strictEqual(dom.get('eraBadge').hidden, false);
  dom.runFrames(300);
  const label = txt('eraLabel');
  assert.ok(['안정 시대', '혼돈 시대'].indexOf(label) >= 0, '시대 라벨: ' + label);
  assert.ok(txt('eraText').length > 5, '시대 설명');

  App.loadPreset('figure8');
  dom.runFrames(5);
  assert.strictEqual(dom.get('eraBadge').hidden, true, '다른 프리셋에서는 숨김');
});

test('시대는 한 번 정해지면 곧바로 뒤집히지 않는다(히스테리시스)', function () {
  App.loadPreset('trisolaris');
  const seen = [];
  for (let i = 0; i < 600; i++) {
    dom.tick();
    const t = txt('eraLabel');
    if (seen[seen.length - 1] !== t) seen.push(t);
  }
  assert.ok(seen.length <= 8, '시대 전환이 너무 잦다: ' + seen.join(' / '));
});

/* ------------------------------------------------------------ 발사와 조작 */

test('드래그하면 새 천체가 발사된다', function () {
  App.loadPreset('figure8');
  const before = sys().bodies.length;
  pointer('pointerdown', 600, 400);
  pointer('pointermove', 700, 430);
  pointer('pointerup', 700, 430);
  assert.strictEqual(sys().bodies.length, before + 1, '천체 추가');
  const b = sys().bodies[sys().bodies.length - 1];
  assert.ok(Math.hypot(b.vx, b.vy) > 0.1, '초기 속도 ' + Math.hypot(b.vx, b.vy));
  dom.runFrames(10);
  assert.ok(sys().isFinite(), '발사 후에도 유한');
});

test('천체를 탭하면 추적 대상이 된다', function () {
  App.loadPreset('figure8');
  dom.runFrames(2);
  const b = sys().bodies[0];
  const p = bodyScreen(b);
  pointer('pointerdown', p.x, p.y);
  pointer('pointerup', p.x, p.y);
  assert.strictEqual(state.follow, 'body');
  assert.strictEqual(state.followId, b.id);
  assert.strictEqual(txt('followBtn'), '선택 추적');
});

test('이동 모드에서 드래그하면 시점이 움직인다', function () {
  App.loadPreset('figure8');
  dom.get('modeBtn').dispatch('click', { type: 'click' });
  assert.strictEqual(state.mode, 'pan');
  assert.strictEqual(txt('modeLabel'), '이동 모드');
  const before = { x: cam().x, y: cam().y };
  pointer('pointerdown', 600, 400);
  pointer('pointermove', 500, 400);
  pointer('pointerup', 500, 400);
  assert.ok(Math.abs(cam().x - before.x) > 0.05, '시점 이동');
  assert.strictEqual(state.follow, 'fixed');
  dom.get('modeBtn').dispatch('click', { type: 'click' });
  assert.strictEqual(state.mode, 'launch');
});

test('휠로 확대·축소한다', function () {
  App.loadPreset('figure8');
  const z0 = cam().zoom;
  dom.get('space').dispatch('wheel', { clientX: 640, clientY: 400, deltaY: -300, preventDefault() {} });
  assert.ok(cam().zoom > z0, '확대');
  dom.get('space').dispatch('wheel', { clientX: 640, clientY: 400, deltaY: 600, preventDefault() {} });
  assert.ok(cam().zoom < z0, '축소');
});

test('화면 맞춤 버튼이 시점을 되돌린다', function () {
  App.loadPreset('figure8');
  cam().zoom = 4;
  cam().x = 3;
  dom.get('fitBtn').dispatch('click', { type: 'click' });
  assert.ok(Math.abs(cam().zoom - 1) < 1e-9, 'zoom 1');
  dom.runFrames(5);
  assert.strictEqual(state.follow, 'com');
});

/* --------------------------------------------------------------- 컨트롤 */

test('재생/정지·한 스텝·리셋이 동작한다', function () {
  App.loadPreset('figure8');
  dom.runFrames(10);
  dom.key(' ');
  assert.strictEqual(state.playing, false);
  assert.strictEqual(txt('playLabel'), '재생');
  const t0 = sys().time;
  dom.runFrames(10);
  assert.strictEqual(sys().time, t0, '정지 중에는 시간이 멈춘다');

  dom.get('stepBtn').dispatch('click', { type: 'click' });
  assert.ok(sys().time > t0, '한 스텝 진행');

  dom.runFrames(10);
  dom.get('resetBtn').dispatch('click', { type: 'click' });
  assert.ok(sys().time < 0.01, '리셋 후 t=0');
  assert.strictEqual(sys().bodies.length, 3);
});

test('슬라이더가 상태와 표시에 반영된다', function () {
  App.loadPreset('figure8');
  const ts = dom.get('timeScale');
  ts.value = '2.5';
  ts.dispatch('input', {});
  assert.strictEqual(state.timeScale, 2.5);
  assert.strictEqual(txt('timeScaleOut'), '2.5×');

  const g = dom.get('gravity');
  g.value = '1.5';
  g.dispatch('input', {});
  assert.strictEqual(state.gravity, 1.5);
  assert.ok(Math.abs(sys().G - 1.5) < 1e-9, 'G 반영');

  const tl = dom.get('trailLen');
  tl.value = '0';
  tl.dispatch('input', {});
  assert.strictEqual(state.trailLen, 0);
  dom.runFrames(5);
  sys().bodies.forEach(function (b) {
    assert.strictEqual(b.trail.length, 0, '궤적 꺼짐');
  });
  tl.value = '700';
  tl.dispatch('input', {});

  const m = dom.get('mass');
  m.value = '2';
  m.dispatch('input', {});
  const before = sys().bodies.length;
  pointer('pointerdown', 400, 300);
  pointer('pointermove', 460, 300);
  pointer('pointerup', 460, 300);
  assert.strictEqual(sys().bodies.length, before + 1);
  assert.ok(Math.abs(sys().bodies[sys().bodies.length - 1].m - 2) < 1e-9, '발사 질량');
});

test('토글 버튼이 상태를 바꾼다', function () {
  App.loadPreset('figure8');
  assert.strictEqual(state.merge, false, '8자 프리셋은 합체 기본값 꺼짐');
  dom.get('mergeToggle').dispatch('click', { type: 'click' });
  assert.strictEqual(state.merge, true);
  assert.strictEqual(sys().merge, true);
  assert.strictEqual(dom.get('mergeToggle').getAttribute('aria-pressed'), 'true');

  dom.get('vectorToggle').dispatch('click', { type: 'click' });
  assert.strictEqual(state.vectors, true);
  dom.runFrames(3);

  dom.get('comToggle').dispatch('click', { type: 'click' });
  assert.strictEqual(state.com, false);
  dom.get('labelToggle').dispatch('click', { type: 'click' });
  assert.strictEqual(state.labels, false);
  dom.runFrames(3);

  dom.get('mergeToggle').dispatch('click', { type: 'click' });
  assert.strictEqual(sys().merge, false);
});

test('키보드 단축키: 숫자로 프리셋, R 리셋, V 벡터', function () {
  App.loadPreset('trisolaris');
  dom.key('5');
  assert.strictEqual(state.presetId, 'solar');
  dom.key('1');
  assert.strictEqual(state.presetId, 'figure8');
  const before = state.vectors;
  dom.key('v');
  assert.strictEqual(state.vectors, !before, 'V 토글');
  dom.key('v');
  assert.strictEqual(state.vectors, before);
  dom.runFrames(5);
  dom.key('r');
  assert.ok(sys().time < 0.01);
});

test('프리셋마다 합체 기본값이 다르다', function () {
  App.loadPreset('cluster');
  assert.strictEqual(state.merge, true, '성단은 합체 켜짐');
  App.loadPreset('pythagorean');
  assert.strictEqual(state.merge, false, '피타고라스는 합체 꺼짐');
});

test('추적 버튼이 무게중심 → 고정 → 무게중심으로 순환한다', function () {
  App.loadPreset('figure8');
  assert.strictEqual(state.follow, 'com');
  dom.get('followBtn').dispatch('click', { type: 'click' });
  assert.strictEqual(state.follow, 'fixed');
  assert.strictEqual(txt('followBtn'), '시점 고정');
  dom.get('followBtn').dispatch('click', { type: 'click' });
  assert.strictEqual(state.follow, 'com');
});

test('모바일 패널 토글과 닫기', function () {
  dom.get('panelToggle').dispatch('click', { type: 'click' });
  assert.ok(dom.get('presets').classList.contains('open'));
  dom.get('presetsClose').dispatch('click', { type: 'click' });
  assert.ok(!dom.get('presets').classList.contains('open'));
  dom.get('hudToggle').dispatch('click', { type: 'click' });
  assert.ok(dom.get('hud').classList.contains('open'));
  dom.get('hudClose').dispatch('click', { type: 'click' });
  assert.ok(!dom.get('hud').classList.contains('open'));
  dom.get('ctrlToggle').dispatch('click', { type: 'click' });
  assert.ok(dom.get('controls').classList.contains('collapsed'));
  dom.get('ctrlToggle').dispatch('click', { type: 'click' });
});

/* ---------------------------------------------------------------- 합체 */

test('성단 프리셋에서 합체가 일어나고 HUD에 기록된다', function () {
  App.loadPreset('cluster');
  state.timeScale = 3;
  const before = sys().bodies.length;
  dom.runFrames(500);
  assert.ok(sys().mergeTotal > 0, '합체 발생');
  assert.ok(sys().bodies.length < before, '천체 수 감소');
  assert.ok(num('hudMerges') >= 1, 'HUD 합체 = ' + txt('hudMerges'));
  assert.ok(sys().isFinite());
  state.timeScale = 1;
});

test('천체 수 상한을 넘기면 발사를 막는다', function () {
  App.loadPreset('figure8');
  for (let i = 0; i < 60; i++) {
    pointer('pointerdown', 200 + i, 200);
    pointer('pointermove', 260 + i, 200);
    pointer('pointerup', 260 + i, 200);
  }
  assert.ok(sys().bodies.length <= 40, '상한 40: ' + sys().bodies.length);
});

/* --------------------------------------------------------------- 렌더러 */

test('렌더러는 유한한 좌표로 발광·궤적·본체를 그린다', function () {
  const log = [];
  setRecorder(log);
  try {
    App.loadPreset('trisolaris');
    dom.runFrames(20);
  } finally {
    setRecorder(null);
  }
  assert.ok(log.length > 100, '그리기 호출 수 ' + log.length);
  const ops = new Set(log.map(function (c) { return c.op; }));
  ['setTransform', 'clearRect', 'drawImage', 'arc', 'stroke', 'fill'].forEach(function (op) {
    assert.ok(ops.has(op), op + ' 호출 없음');
  });
  log.forEach(function (c) {
    c.args.forEach(function (a) {
      if (typeof a === 'number') {
        assert.ok(isFinite(a), c.op + ' 인자에 NaN/Infinity');
      }
    });
  });
});

/* --------------------------------------------------------------- 기타 */

test('리사이즈해도 렌더러가 살아 있다', function () {
  App.loadPreset('figure8');
  dom.resize();
  dom.runFrames(3);
  assert.ok(renderer().w > 0 && renderer().h > 0);
  assert.ok(sys().isFinite());
});

test('일시정지 상태에서도 렌더링이 반복된다', function () {
  App.loadPreset('figure8');
  state.playing = false;
  const t0 = sys().time;
  dom.runFrames(20);
  assert.strictEqual(sys().time, t0);
  assert.ok(dom.pendingFrame(), '계속 프레임을 예약한다');
  state.playing = true;
});

module.exports = tests;
