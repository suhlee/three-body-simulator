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

/* ---------------------------------------------------------------- 3D 물리 */

test('2D 프리셋은 모두 평면(z = vz = 0) 초기 조건을 갖는다', function () {
  TB.presets.forEach(function (p) {
    p.build().forEach(function (b, i) {
      assert.strictEqual(b.z || 0, 0, p.id + ' #' + i + ' z');
      assert.strictEqual(b.vz || 0, 0, p.id + ' #' + i + ' vz');
    });
  });
});

test('lift3D 는 평면 초기 조건을 입체로 옮기고 3D 무게중심·운동량을 0 에 맞춘다', function () {
  TB.presets.forEach(function (p) {
    const specs = TB.lift3D(p.build(), { seed: 7 });
    let M = 0, cx = 0, cy = 0, cz = 0, px = 0, py = 0, pz = 0, maxZ = 0, maxVz = 0;
    specs.forEach(function (s) {
      M += s.m;
      cx += s.m * s.x; cy += s.m * s.y; cz += s.m * s.z;
      px += s.m * s.vx; py += s.m * s.vy; pz += s.m * s.vz;
      maxZ = Math.max(maxZ, Math.abs(s.z));
      maxVz = Math.max(maxVz, Math.abs(s.vz));
    });
    assert.ok(Math.abs(cx / M) < 1e-9, p.id + ' COM x');
    assert.ok(Math.abs(cy / M) < 1e-9, p.id + ' COM y');
    assert.ok(Math.abs(cz / M) < 1e-9, p.id + ' COM z');
    assert.ok(Math.abs(px / M) < 1e-9, p.id + ' P x');
    assert.ok(Math.abs(py / M) < 1e-9, p.id + ' P y');
    assert.ok(Math.abs(pz / M) < 1e-9, p.id + ' P z');
    assert.ok(maxZ > 1e-4, p.id + ' z 가 살아 있어야 한다: ' + maxZ);
    assert.ok(maxVz > 1e-4, p.id + ' vz 가 살아 있어야 한다: ' + maxVz);
  });
});

test('lift3D 는 결정론적이다(같은 시드 → 같은 초기 조건)', function () {
  const p = TB.presetById.trisolaris;
  const a = TB.lift3D(p.build(), { seed: 11 });
  const b = TB.lift3D(p.build(), { seed: 11 });
  a.forEach(function (s, i) {
    assert.strictEqual(s.z, b[i].z);
    assert.strictEqual(s.vz, b[i].vz);
  });
  const c = TB.lift3D(p.build(), { seed: 12 });
  assert.notStrictEqual(a[0].z, c[0].z, '시드가 다르면 값도 다르다');
});

test('build3D 는 프리셋마다 3D 초기 조건을 만든다', function () {
  TB.presets.forEach(function (p) {
    const specs = TB.build3D(p);
    assert.strictEqual(specs.length, p.build().length, p.id + ' 천체 수');
    const planar = specs.every(function (s) { return (s.z || 0) === 0 && (s.vz || 0) === 0; });
    assert.ok(!planar, p.id + ' 은 3D 여야 한다');
  });
});

test('3D 계에서도 에너지·운동량이 보존되고 z 방향 운동이 생긴다', function () {
  const p = TB.presetById.trisolaris;
  const sys = new TB.System({ G: 1, softening: p.softening, dt: p.dt });
  TB.build3D(p).forEach(function (spec) { sys.addBody(TB.makeBody(spec)); });
  sys.E0 = sys.energy().total;
  assert.ok(!sys.isPlanar(), '입체로 시작');
  const z0 = sys.maxOutOfPlane();
  assert.ok(z0 > 0.01, '초기 |z| ' + z0.toFixed(3));
  sys.advance(6, 500000);
  assert.ok(sys.isFinite(), '발산');
  assert.ok(Math.abs(sys.stats().drift) < 1e-4, '에너지 오차 ' + sys.stats().drift.toExponential(2));
  const mom = sys.momentum();
  assert.ok(Math.hypot(mom.x, mom.y, mom.z) < 1e-8, '3D 운동량 ' + Math.hypot(mom.x, mom.y, mom.z).toExponential(2));
  assert.ok(sys.maxOutOfPlane() > 0.01, 'z 운동이 유지된다');
});

test('3D 합체는 z 방향 운동량까지 보존한다', function () {
  const sys = new TB.System({ G: 1, softening: 0.004, dt: 0.001, merge: true });
  sys.addBody(TB.makeBody({ x: -0.05, y: 0, z: 0.02, vx: 1, vy: 0.3, vz: 0.5, m: 1 }));
  sys.addBody(TB.makeBody({ x: 0.05, y: 0, z: -0.02, vx: -1, vy: -0.1, vz: -0.2, m: 3 }));
  const p0 = sys.momentum();
  for (let i = 0; i < 400; i++) sys.step(0.001);
  assert.strictEqual(sys.bodies.length, 1, '하나로 합체');
  const b = sys.bodies[0];
  assert.ok(Math.abs(b.m - 4) < 1e-9, '질량 ' + b.m);
  const p1 = sys.momentum();
  assert.ok(Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z) < 1e-9, '3D 운동량 보존');
  assert.ok(Math.abs(sys.merges[0].z - (-0.01)) < 1e-4, '합체 위치 z ' + sys.merges[0].z);
  assert.ok(Math.abs(sys.merges[0].z + 0.02) > 1e-3, '질량 가중 평균이지 큰 천체 자리가 아니다');
  /* 합체 뒤에는 합치기된 z 운동량으로 계속 움진다 */
  assert.ok(Math.abs(b.vz - (-0.025)) < 1e-9, '합체 속도 vz ' + b.vz);
});

test('setDimension 으로 3D 로 들어올렸다가 평면으로 다시 눕힐 수 있다', function () {
  const b = build('figure8', false);
  const sys = b.sys;
  assert.ok(sys.isPlanar(), '평면에서 시작');
  const t0 = sys.time;

  sys.setDimension(true, { tilt: 0.4, depth: 0.16, random: TB.seeded(3) });
  assert.ok(!sys.isPlanar(), 'z 가 생긴다');
  assert.ok(sys.maxOutOfPlane() > 0.01, '|z| ' + sys.maxOutOfPlane().toFixed(3));
  assert.strictEqual(sys.bodies[0].trail.length, 0, '궤적은 새로 쌓는다');
  const com = sys.centerOfMass();
  assert.ok(Math.abs(com.z) < 1e-9, 'COM z ' + com.z);
  const mom = sys.momentum();
  assert.ok(Math.abs(mom.z) < 1e-9, 'P z ' + mom.z);
  assert.strictEqual(sys.time, t0, '시각은 그대로');

  sys.advance(2, 200000);
  assert.ok(sys.isFinite(), '3D 적분 유한');
  assert.ok(sys.maxOutOfPlane() > 0.01, 'z 운동 유지');

  sys.setDimension(false, {});
  assert.ok(sys.isPlanar(), '평면으로 복귀');
  assert.strictEqual(sys.bodies[0].z, 0);
  assert.strictEqual(sys.bodies[0].vz, 0);
});

test('3D 상태 벡터: 운동 에너지·최대 속도·무게중심이 z 까지 포함한다', function () {
  const sys = new TB.System({ G: 1 });
  sys.addBody(TB.makeBody({ x: 1, y: 2, z: 3, vx: 0.1, vy: 0.2, vz: 0.3, m: 2 }));
  const e = sys.energy();
  assert.ok(Math.abs(e.ke - 0.5 * 2 * (0.01 + 0.04 + 0.09)) < 1e-12, '3D 운동 에너지 ' + e.ke);
  assert.ok(Math.abs(sys.maxSpeed() - Math.hypot(0.1, 0.2, 0.3)) < 1e-12, '3D 최대 속도');
  const com = sys.centerOfMass();
  assert.ok(Math.abs(com.z - 3) < 1e-12, 'COM z');
  const mom = sys.momentum();
  assert.ok(Math.abs(mom.z - 0.6) < 1e-12, 'P z');
  assert.ok(Math.abs(sys.maxOutOfPlane() - 3) < 1e-12, 'max|z|');
});

module.exports = tests;
