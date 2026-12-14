/*
 * 물리 엔진 테스트 (Node)
 *   node tests/run.js
 */
'use strict';

const assert = require('assert');
const path = require('path');

require(path.join(__dirname, '..', 'js', 'physics.js'));
require(path.join(__dirname, '..', 'js', 'presets.js'));

const TB = globalThis.TB;

function build(id, merge) {
  const p = TB.presetById[id];
  const sys = new TB.System({ G: 1, softening: p.softening, dt: p.dt, merge: !!merge });
  p.build().forEach(function (spec) { sys.addBody(TB.makeBody(spec)); });
  sys.E0 = sys.energy().total;
  return { sys: sys, p: p };
}

const tests = [];
function test(name, fn) { tests.push({ name: name, fn: fn }); }

/* ------------------------------------------------------------------ 프리셋 */

test('모든 프리셋이 무게중심 원점·정지 상태에서 시작한다', function () {
  TB.presets.forEach(function (p) {
    const specs = p.build();
    let M = 0, cx = 0, cy = 0, px = 0, py = 0;
    specs.forEach(function (b) {
      M += b.m; cx += b.m * b.x; cy += b.m * b.y; px += b.m * b.vx; py += b.m * b.vy;
    });
    assert.ok(Math.abs(cx / M) < 1e-9, p.id + ' COM x');
    assert.ok(Math.abs(cy / M) < 1e-9, p.id + ' COM y');
    assert.ok(Math.abs(px / M) < 1e-9, p.id + ' P x');
    assert.ok(Math.abs(py / M) < 1e-9, p.id + ' P y');
    assert.ok(specs.length >= 3, p.id + ' 은 3체 이상');
    assert.ok(isFinite(p.dt) && p.dt > 0, p.id + ' dt');
    assert.ok(isFinite(p.view) && p.view > 0, p.id + ' view');
  });
});

test('프리셋 6종이 모두 정의되어 있고 필수 메타데이터를 갖는다', function () {
  const ids = TB.presets.map(function (p) { return p.id; });
  ['figure8', 'trisolaris', 'lagrange', 'pythagorean', 'solar', 'cluster'].forEach(function (id) {
    assert.ok(ids.indexOf(id) >= 0, id + ' 프리셋 없음');
  });
  TB.presets.forEach(function (p) {
    assert.ok(p.name && p.nameEn && p.detail && p.note, p.id + ' 메타데이터');
    assert.ok(typeof p.build === 'function', p.id + ' build');
  });
});

/* ---------------------------------------------------------------- 8자 궤도 */

test('8자 궤도는 한 주기(6.3259) 뒤 처음 자리로 돌아온다', function () {
  const b = build('figure8');
  const start = b.sys.bodies.map(function (x) { return { x: x.x, y: x.y }; });
  b.sys.advance(6.32591398, 200000);
  let err = 0;
  b.sys.bodies.forEach(function (x, i) {
    err = Math.max(err, Math.hypot(x.x - start[i].x, x.y - start[i].y));
  });
  assert.ok(err < 0.005, '주기 오차 ' + err.toFixed(6));
});

test('8자 궤도 20주기 동안 에너지 오차 < 1e-9', function () {
  const b = build('figure8');
  b.sys.advance(6.32591398 * 20, 2000000);
  const drift = Math.abs(b.sys.stats().drift);
  assert.ok(drift < 1e-9, '에너지 오차 ' + drift.toExponential(2));
});

test('RK4는 스텝을 절반으로 줄이면 오차가 4차로 줄어든다', function () {
  function driftAfter(dt, total) {
    const p = TB.presetById.figure8;
    const sys = new TB.System({ G: 1, softening: p.softening, dt: dt });
    p.build().forEach(function (spec) { sys.addBody(TB.makeBody(spec)); });
    const e0 = sys.energy().total;
    const n = Math.floor(total / dt + 1e-9);
    for (let i = 0; i < n; i++) sys.step(dt);
    return Math.abs(sys.energy().total - e0) / Math.abs(e0);
  }
  const d1 = driftAfter(0.008, 4);
  const d2 = driftAfter(0.004, 4);
  const ratio = d1 / Math.max(d2, 1e-16);
  assert.ok(d1 < 1e-6 && d2 < 1e-7, '절대 오차 ' + d1.toExponential(2) + ' / ' + d2.toExponential(2));
  assert.ok(ratio > 6, '오차비 ' + ratio.toFixed(2) + ' (기대: 8 이상)');
});

/* --------------------------------------------------------------- 보존 법칙 */

test('모든 프리셋에서 10시간 단위 적분 후 수치가 유한하고 에너지 오차 < 1e-4', function () {
  TB.presets.forEach(function (p) {
    const b = build(p.id, false);
    b.sys.advance(10, 5000000);
    assert.ok(b.sys.isFinite(), p.id + ' 수치 발산');
    const drift = Math.abs(b.sys.stats().drift);
    assert.ok(drift < 1e-4, p.id + ' 에너지 오차 ' + drift.toExponential(2));
  });
});

test('운동량은 적분 중 보존된다', function () {
  const b = build('pythagorean', false);
  b.sys.advance(5, 500000);
  const p = b.sys.momentum();
  assert.ok(Math.hypot(p.x, p.y) < 1e-9, '운동량 ' + Math.hypot(p.x, p.y).toExponential(2));
});

test('태양–지구–달에서 달은 40시간 단위 동안 지구 곁에 머문다', function () {
  const b = build('solar', false);
  const earth = b.sys.bodies.find(function (x) { return x.name === '지구'; });
  const moon = b.sys.bodies.find(function (x) { return x.name === '달'; });
  let maxD = 0;
  for (let t = 0; t < 40; t++) {
    b.sys.advance(1, 100000);
    maxD = Math.max(maxD, Math.hypot(moon.x - earth.x, moon.y - earth.y));
  }
  assert.ok(maxD < 0.09, '달–지구 최대 거리 ' + maxD.toFixed(3));
  assert.ok(maxD > 0.02, '달이 지구에서 떨어지지 않았다');
});

test('삼체 프리셋의 행성은 30시간 단위 동안 주 태양 곁을 돈다', function () {
  const b = build('trisolaris', false);
  const planet = b.sys.bodies.find(function (x) { return x.role === 'planet'; });
  const s1 = b.sys.bodies[0];
  let maxPar = 0;
  for (let t = 0; t < 30; t++) {
    b.sys.advance(1, 200000);
    maxPar = Math.max(maxPar, Math.hypot(planet.x - s1.x, planet.y - s1.y));
  }
  assert.ok(planet.alive, '행성이 살아 있어야 한다');
  assert.ok(maxPar < 0.45, '행성–태양 최대 거리 ' + maxPar.toFixed(3));
});

/* ------------------------------------------------------------- 근접 통과 */

test('근접 통과에서 적응 스텝이 줄어든다', function () {
  const sys = new TB.System({ G: 1, softening: 0.005, dt: 0.002 });
  sys.addBody(TB.makeBody({ x: 0, y: 0, m: 10 }));
  sys.addBody(TB.makeBody({ x: 0.02, y: 0, vx: 0, vy: 3, m: 1 }));
  const dtNear = sys.nextDt();
  assert.ok(dtNear < 0.002, '근접 시 스텝 축소 ' + dtNear);

  const far = new TB.System({ G: 1, softening: 0.005, dt: 0.002 });
  far.addBody(TB.makeBody({ x: -30, y: 0, m: 1 }));
  far.addBody(TB.makeBody({ x: 30, y: 0, m: 1 }));
  assert.ok(far.nextDt() === 0.002, '먼 거리에서는 원래 스텝');
});

test('softening 덕분에 초근접 통과도 발산하지 않는다', function () {
  const sys = new TB.System({ G: 1, softening: 0.004, dt: 0.0005 });
  sys.addBody(TB.makeBody({ x: 0, y: 0, m: 2 }));
  sys.addBody(TB.makeBody({ x: 0.0005, y: 0, vx: 0, vy: 8, m: 1 }));
  for (let i = 0; i < 20000; i++) sys.step(0.0005);
  assert.ok(sys.isFinite(), '발산');
  const speed = sys.maxSpeed();
  assert.ok(speed < 40, '속도 폭주 ' + speed.toFixed(2));
});

/* ------------------------------------------------------------------ 합체 */

test('합체는 질량과 운동량을 보존한다', function () {
  const sys = new TB.System({ G: 1, softening: 0.004, dt: 0.001, merge: true });
  sys.addBody(TB.makeBody({ x: -0.05, y: 0, vx: 1, m: 1 }));
  sys.addBody(TB.makeBody({ x: 0.05, y: 0, vx: -1, m: 3 }));
  sys.E0 = sys.energy().total;
  for (let i = 0; i < 200; i++) sys.step(0.001);
  assert.strictEqual(sys.bodies.length, 1, '두 천체가 하나로');
  const b = sys.bodies[0];
  assert.ok(Math.abs(b.m - 4) < 1e-9, '질량 ' + b.m);
  const p = sys.momentum();
  assert.ok(Math.hypot(p.x - (1 * 1 + 3 * -1), p.y) < 1e-9, '운동량 보존');
  assert.strictEqual(sys.mergeTotal, 1);
});

test('합체 뒤에는 에너지 기준선을 다시 잡아 적분 오차만 남는다', function () {
  const sys = new TB.System({ G: 1, softening: 0.004, dt: 0.001, merge: true });
  sys.addBody(TB.makeBody({ x: -0.2, y: 0, vx: 0.6, m: 1 }));
  sys.addBody(TB.makeBody({ x: 0.2, y: 0, vx: -0.6, m: 1 }));
  sys.E0 = sys.energy().total;
  for (let i = 0; i < 400; i++) sys.step(0.001);
  assert.ok(sys.mergeTotal >= 1, '합체 발생');
  sys.advance(2, 20000);
  const drift = Math.abs(sys.stats().drift);
  assert.ok(drift < 1e-6, '합체 후 에너지 오차 ' + drift.toExponential(2));
});

test('합체 토글을 끄면 천체가 서로를 통과한다', function () {
  const sys = new TB.System({ G: 1, softening: 0.004, dt: 0.001, merge: false });
  sys.addBody(TB.makeBody({ x: -0.05, y: 0, vx: 1, m: 1 }));
  sys.addBody(TB.makeBody({ x: 0.05, y: 0, vx: -1, m: 1 }));
  for (let i = 0; i < 200; i++) sys.step(0.001);
  assert.strictEqual(sys.bodies.length, 2);
  assert.strictEqual(sys.mergeTotal, 0);
});

/* --------------------------------------------------------------- 유틸리티 */

test('반지름은 질량의 세제곱근에 비례한다', function () {
  const r1 = TB.radiusFromMass(1);
  const r8 = TB.radiusFromMass(8);
  assert.ok(Math.abs(r8 / r1 - 2) < 1e-9);
});

test('makeBody 는 기본값을 채운다', function () {
  const b = TB.makeBody({ x: 1, y: 2, m: 0.5 });
  assert.strictEqual(b.x, 1);
  assert.strictEqual(b.vx, 0);
  assert.ok(b.radius > 0);
  assert.ok(Array.isArray(b.trail));
  assert.ok(b.id > 0);
});

module.exports = tests;
