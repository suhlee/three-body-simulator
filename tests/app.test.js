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

/* ------------------------------------------------------------- 3D 보기 */

test('2D/3D 버튼이 보기를 전환하고 계를 입체로 세운다', function () {
  App.loadPreset('trisolaris');
  App.setView3D(false);
  App.setMode('launch');
  assert.strictEqual(state.view3d, false);
  assert.strictEqual(txt('view3dLabel'), '2D 보기');
  assert.ok(sys().isPlanar(), '기본은 평면');

  dom.get('view3dBtn').dispatch('click', { type: 'click' });
  assert.strictEqual(state.view3d, true);
  assert.strictEqual(txt('view3dLabel'), '3D 보기');
  assert.strictEqual(dom.get('view3dBtn').getAttribute('aria-pressed'), 'true');
  assert.ok(!sys().isPlanar(), 'z 가 생긴다');
  assert.ok(sys().maxOutOfPlane() > 0.01, '|z| ' + sys().maxOutOfPlane().toFixed(3));
  assert.ok(txt('hudView').indexOf('3D') === 0, 'HUD 보기 표시: ' + txt('hudView'));
  assert.ok(num('hudZ') > 0.01, 'HUD 평면 이탈: ' + txt('hudZ'));

  /* 3D 에서는 바로 드래그로 시점을 돌릴 수 있게 궤도 회전 모드 */
  assert.strictEqual(state.mode, 'pan');
  assert.strictEqual(txt('modeLabel'), '궤도 회전');

  dom.runFrames(20);
  assert.ok(sys().isFinite(), '3D 적분 유한');

  dom.get('view3dBtn').dispatch('click', { type: 'click' });
  assert.strictEqual(state.view3d, false);
  assert.ok(sys().isPlanar(), '평면으로 되돌아온다');
  assert.strictEqual(txt('hudView'), '2D');
  assert.ok(num('hudZ') < 1e-9, 'HUD |z| 0');
});

test('3D 보기에서 드래그하면 방위각·고도가 돌아가고 관성이 남는다', function () {
  App.loadPreset('figure8');
  App.setView3D(true);
  App.setMode('pan');
  const az0 = cam().az;
  const el0 = cam().el;
  pointer('pointerdown', 640, 500);
  pointer('pointermove', 700, 540);
  pointer('pointerup', 700, 540);
  assert.ok(Math.abs(cam().az - az0) > 0.05, '방위각 회전 ' + (cam().az - az0).toFixed(3));
  assert.ok(cam().el < el0, '고도가 내려간다 (카메라가 낮아진다)');
  assert.ok(cam().el >= 0.12 - 1e-9 && cam().el <= 1.45 + 1e-9, '고도 범위 ' + cam().el);
  assert.ok(Math.abs(App.getSpin().az) > 0, '관성 저장');

  const azAfter = cam().az;
  dom.runFrames(6);
  assert.ok(Math.abs(cam().az - azAfter) > 1e-4, '관성으로 계속 돈다');

  /* 고도 상한을 넘도록 밀어도 잘린다 */
  pointer('pointerdown', 640, 400);
  pointer('pointermove', 640, -400);
  pointer('pointerup', 640, -400);
  assert.ok(cam().el <= 1.45 + 1e-9, '고도 상한 ' + cam().el);
  assert.ok(cam().el >= 0.12 - 1e-9, '고도 하한 ' + cam().el);
  dom.runFrames(3);
  assert.ok(sys().isFinite());
});

test('3D 에서 발사한 천체는 평면 밖 속도 성분까지 갖는다', function () {
  App.loadPreset('figure8');
  App.setView3D(true);
  App.setMode('launch');
  const before = sys().bodies.length;
  pointer('pointerdown', 520, 470);
  pointer('pointermove', 580, 420);
  pointer('pointerup', 580, 420);
  assert.strictEqual(sys().bodies.length, before + 1, '천체 추가');
  const b = sys().bodies[sys().bodies.length - 1];
  assert.ok(Math.abs(b.vz) > 0.02, 'vz ' + b.vz.toFixed(3));
  assert.ok(Math.hypot(b.vx, b.vy, b.vz) > 0.2, '속도 크기');
  assert.ok(Math.abs(b.z) < 1e-9, '발사 지점은 z = 0 기준면');
  dom.runFrames(12);
  assert.ok(sys().isFinite());
  assert.ok(Math.abs(b.z) > 1e-6, '발사 뒤 평면을 벗어난다');
});

test('3D 보기에서도 천체를 톡 누르면 추적한다', function () {
  App.loadPreset('figure8');
  App.setView3D(true);
  App.setMode('pan');
  dom.runFrames(2);
  const b = sys().bodies[0];
  const p = renderer().project(b.x, b.y, b.z, cam(), cam().zoom);
  pointer('pointerdown', p.x, p.y);
  pointer('pointerup', p.x, p.y);
  assert.strictEqual(state.follow, 'body', '추적 시작');
  assert.strictEqual(state.followId, b.id);
  assert.strictEqual(txt('followBtn'), '선택 추적');
});

test('투영: 고도 90°·방위 0° 는 2D 좌표와 같고, 높은 천체가 가깝게 보인다', function () {
  const r = renderer();
  const top = { x: 0, y: 0, z: 0, zoom: 1, az: 0, el: Math.PI / 2 };
  const s = r.scale(1);
  const p = r.project(0.7, -0.4, 0, top, 1);
  assert.ok(Math.abs(p.x - (r.centerX() + 0.7 * s)) < 1e-9, '평면 보기 x');
  assert.ok(Math.abs(p.y - (r.centerY() + 0.4 * s)) < 1e-9, '평면 보기 y');
  assert.ok(Math.abs(p.persp - 1) < 1e-6, '기준면 원근 1');

  const tilt = { x: 0, y: 0, z: 0, zoom: 1, az: 0, el: 1.0 };
  const up = r.project(0, 0, 0.8, tilt, 1);
  const down = r.project(0, 0, -0.8, tilt, 1);
  assert.ok(up.depth < down.depth, 'z 가 높은 천체가 카메라에 가깝다');
  assert.ok(up.persp > down.persp, '가까운 천체의 원근 배율이 크다');
  assert.ok(up.y < down.y, '높은 천체가 화면 위쪽');
});

test('화면 → 기준면 역투영이 투영의 역이 된다', function () {
  const r = renderer();
  const c = { x: 0.2, y: -0.1, z: 0, zoom: 1.4, az: -0.6, el: 1.0 };
  [[700, 300], [300, 620], [640, 400]].forEach(function (xy) {
    const w = r.unprojectPlane(xy[0], xy[1], c, 1.4);
    assert.ok(Math.abs(w.z) < 1e-9, 'z = 0');
    const p = r.project(w.x, w.y, 0, c, 1.4);
    const err = Math.hypot(p.x - xy[0], p.y - xy[1]);
    assert.ok(err < 2, '화면 복귀 오차 ' + err.toFixed(2));
  });
});

test('3D 렌더는 기준면 격자·그림자·궤적을 그리고 좌표가 모두 유한하다', function () {
  const log = [];
  App.loadPreset('trisolaris');
  App.setView3D(true);
  const c0 = renderer().counters;
  const framesBefore = c0.frames3d;
  setRecorder(log);
  try {
    dom.runFrames(24);
  } finally {
    setRecorder(null);
  }
  assert.ok(renderer().counters.frames3d > framesBefore, '3D 프레임이 돈다');
  assert.ok(renderer().counters.grids > 0, '기준면 격자');
  assert.ok(renderer().counters.trailChunks > 0, '궤적 조각');
  assert.ok(renderer().counters.shadowMarks > 0, '바닥 자취');

  assert.ok(log.length > 300, '그리기 호출 수 ' + log.length);
  const ops = new Set(log.map(function (c) { return c.op; }));
  ['setTransform', 'clearRect', 'drawImage', 'arc', 'stroke', 'lineTo'].forEach(function (op) {
    assert.ok(ops.has(op), op + ' 호출 없음');
  });
  log.forEach(function (c) {
    c.args.forEach(function (a) {
      if (typeof a === 'number') assert.ok(isFinite(a), c.op + ' 인자에 NaN/Infinity');
    });
  });
  App.setView3D(false);
});

test('3D 보기에서 모든 프리셋이 프레임을 돌려도 유한하고 z 가 살아 있다', function () {
  TB.presets.forEach(function (p) {
    App.setView3D(false);
    App.loadPreset(p.id);
    App.setView3D(true);
    dom.runFrames(60);
    assert.ok(sys().isFinite(), p.id + ' 발산');
    assert.ok(sys().maxOutOfPlane() > 1e-6, p.id + ' z 유지');
    ['hudTime', 'hudView', 'hudZ', 'hudDrift', 'hudMin'].forEach(function (id) {
      const v = txt(id);
      assert.ok(v.length > 0 && v.indexOf('NaN') < 0 && v.indexOf('—') < 0, p.id + ' ' + id + '=' + v);
    });
  });
  App.setView3D(false);
});

test('3D 보기에서 프리셋을 고르면 3D 초기 조건으로 시작한다', function () {
  App.setView3D(true);
  App.loadPreset('cluster');
  assert.ok(!sys().isPlanar(), '입체 성단');
  assert.ok(sys().maxOutOfPlane() > 0.05, '성단 두께 ' + sys().maxOutOfPlane().toFixed(3));
  const first = sys().bodies.map(function (b) { return b.z.toFixed(5); }).join(',');
  App.loadPreset('cluster');
  const second = sys().bodies.map(function (b) { return b.z.toFixed(5); }).join(',');
  assert.strictEqual(first, second, '같은 프리셋은 같은 초기 조건(결정론)');
  App.setView3D(false);
  App.loadPreset('cluster');
  assert.ok(sys().isPlanar(), '2D 보기에서는 평면으로 시작');
});

test('3D 화면 맞춤은 기본 시점으로 돌아간다', function () {
  App.loadPreset('figure8');
  App.setView3D(true);
  cam().az = 2.4;
  cam().el = 0.3;
  cam().zoom = 4;
  dom.get('fitBtn').dispatch('click', { type: 'click' });
  assert.ok(Math.abs(cam().zoom - 1) < 1e-9, 'zoom 1');
  assert.ok(Math.abs(cam().el - 1.02) < 1e-6, 'el 기본값');
  assert.ok(Math.abs(cam().az + 0.62) < 1e-6, 'az 기본값');
  dom.runFrames(4);
  assert.ok(sys().isFinite());
  App.setView3D(false);
});

test('레이아웃이 늦게 잡혀도 캔버스가 제 크기를 따라잡는다', function () {
  App.loadPreset('figure8');
  const r = renderer();
  const cv = dom.get('space');
  /* 스타일이 늦게 적용되어 작게 부팅한 상황 */
  cv.getBoundingClientRect = function () {
    return { left: 0, top: 0, width: cv.clientWidth, height: cv.clientHeight };
  };
  cv.clientWidth = 320;
  cv.clientHeight = 200;
  assert.ok(r.checkSize(), '작아진 레이아웃을 따라잡는다');
  assert.ok(Math.abs(r.w - 320) <= 1, 'width ' + r.w);
  assert.ok(Math.abs(r.h - 200) <= 1, 'height ' + r.h);
  assert.strictEqual(r.checkSize(), false, '같으면 다시 잡지 않는다');
  dom.runFrames(40);
  assert.ok(sys().isFinite());
  cv.clientWidth = 1280;
  cv.clientHeight = 800;
  dom.runFrames(40);
  assert.ok(Math.abs(r.w - 1280) <= 1, '원래 크기로 복귀 ' + r.w);
  delete cv.getBoundingClientRect;
});

module.exports = tests;
