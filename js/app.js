/*
 * 삼체 궤도 시뮬레이터 — 앱
 * Three-Body Simulator — UI, camera, input, animation loop
 *
 * 필요한 전역: TB.System, TB.makeBody, TB.presets, TB.build3D, TB.Renderer
 */
(function (root) {
  'use strict';

  var TB = root.TB;
  var doc = root.document;

  var RAF = root.requestAnimationFrame
    ? root.requestAnimationFrame.bind(root)
    : function (cb) { return root.setTimeout(function () { cb(Date.now()); }, 16); };

  var TAU = Math.PI * 2;

  /* 3D 카메라 기본값 — 고도 58°, 방위 -35° */
  var DEFAULT_AZ = -0.62;
  var DEFAULT_EL = 1.02;
  var EL_MIN = 0.12;          // 기준면(z=0) 위로 유지: 아래에서 올려다보지 않는다
  var EL_MAX = 1.45;          // 83° (거의 수직)

  /* -------------------------------------------------------------- 상태 */

  var state = {
    presetId: 'trisolaris',
    playing: true,
    timeScale: 1,
    gravity: 1,
    trailLen: 700,
    fade: 0.85,
    mass: 0.8,
    merge: true,
    vectors: false,
    labels: true,
    com: true,
    mode: 'launch',      // 'launch' | 'pan'(이동 또는 궤도 회전)
    follow: 'com',       // 'com' | 'fixed' | 'body'
    followId: null,
    view3d: false
  };

  var MAX_BODIES = 40;
  var VELOCITY_GAIN = 2.0;     // 드래그 픽셀 → 세계 속도
  var LAUNCH_MIN_PX = 7;
  var LAUNCH_DEPTH = 0.18;     // 3D 발사 시 평면 밖으로 주는 속도 비율

  var system = null;
  var renderer = null;
  var preset = null;
  var canvas = null;
  var els = {};
  var cam = { x: 0, y: 0, z: 0, zoom: 1, az: DEFAULT_AZ, el: DEFAULT_EL };
  var spin = { az: 0, el: 0 };   // 궤도 회전 관성
  var drag = null;
  var pointers = {};
  var pinch = null;
  var lastTs = 0;
  var lastDt = 1 / 60;
  var fps = 60;
  var hudClock = 0;
  var sizeClock = 0;
  var eraWatch = { win: [], lastSample: -1, state: '', shown: '', label: '', desc: '', lastFlip: -1e9, mean: 0 };
  var mergeSeen = 0;
  var booted = false;
  var colorIndex = 0;
  var toastTimer = 0;
  var hintTimer = 0;

  var BODY_PALETTE = ['#7cf6ff', '#ffd166', '#ff9ad5', '#a3ff9b', '#ffa07a', '#c4a7ff', '#8bd0ff', '#fff2a8'];

  /* ------------------------------------------------------------- 유틸 */

  function $(id) { return doc.getElementById(id); }
  function text(el, v) { if (el) el.textContent = v; }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function fmt(v, digits) {
    if (!isFinite(v)) return '—';
    var a = Math.abs(v);
    if (a >= 10000) return v.toExponential(2);
    return v.toFixed(digits);
  }

  function setPressed(el, on) {
    if (!el) return;
    if (el.setAttribute) el.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function wrapAngle(a) {
    a = (a + Math.PI) % TAU;
    if (a < 0) a += TAU;
    return a - Math.PI;
  }

  function toast(msg) {
    var el = els.toast;
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    root.clearTimeout(toastTimer);
    toastTimer = root.setTimeout(function () { el.classList.remove('show'); }, 1900);
  }

  /* -------------------------------------------------------------- 사운드 */
  // js/audio.js 가 있을 때만 소리를 낸다(없으면 조용히 넘어간다)
  function audio() { return TB.Audio || null; }
  function unlockAudio() {
    var a = audio();
    if (a && a.unlock) a.unlock();
  }
  function sfx(name) {
    var a = audio();
    if (a && a.play) a.play(name);
  }

  /* --------------------------------------------------------- 좌표 변환 */

  function localPoint(e) {
    var rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { left: 0, top: 0 };
    return { x: (e.clientX || 0) - rect.left, y: (e.clientY || 0) - rect.top };
  }

  function pixelsPerUnit() { return renderer.scale(cam.zoom); }

  /** 화면 픽셀 → 세계 좌표 (3D 에서는 z = 0 기준면 위의 점) */
  function screenToWorld(sx, sy) {
    if (state.view3d) return renderer.unprojectPlane(sx, sy, cam, cam.zoom);
    var s = pixelsPerUnit();
    return {
      x: cam.x + (sx - renderer.centerX()) / s,
      y: cam.y - (sy - renderer.centerY()) / s,
      z: 0
    };
  }

  /** 천체의 화면 위치 */
  function bodyScreen(b, sx, sy) {
    if (state.view3d) return renderer.project(b.x, b.y, b.z, cam, cam.zoom);
    return { x: renderer.w2sX(b.x, cam, cam.zoom), y: renderer.w2sY(b.y, cam, cam.zoom), persp: 1 };
  }

  function bodyAt(sx, sy, tolPx) {
    var s = pixelsPerUnit();
    var tol = tolPx || 22;
    var best = null, bestD = Infinity;
    for (var i = 0; i < system.bodies.length; i++) {
      var b = system.bodies[i];
      var p = bodyScreen(b, sx, sy);
      var d = Math.hypot(p.x - sx, p.y - sy);
      if (d < Math.max(tol, b.radius * (p.persp || 1) * s * 1.6) && d < bestD) { best = b; bestD = d; }
    }
    return best;
  }

  function findBody(id) {
    for (var i = 0; i < system.bodies.length; i++) if (system.bodies[i].id === id) return system.bodies[i];
    return null;
  }

  /** 드래그 픽셀 → 초기 속도 (3D 에서는 카메라 평면 기준 + 약간의 평면 밖 성분) */
  function dragVelocity(dxPx, dyPx) {
    var s = pixelsPerUnit();
    if (!state.view3d) {
      return { vx: dxPx / s * VELOCITY_GAIN, vy: -dyPx / s * VELOCITY_GAIN, vz: 0 };
    }
    var b = renderer.cameraBasis(cam, cam.zoom);
    var a = dxPx / s * VELOCITY_GAIN;
    var c = -dyPx / s * VELOCITY_GAIN;
    var vx = b.right.x * a + b.up.x * c;
    var vy = b.right.y * a + b.up.y * c;
    var vz = b.right.z * a + b.up.z * c;
    var sp = Math.sqrt(vx * vx + vy * vy + vz * vz);
    // 평면에 딱 붙지 않게 살짝 띄운다 — 3D 궤도가 입체로 흔들린다
    vz += LAUNCH_DEPTH * sp;
    return { vx: vx, vy: vy, vz: vz };
  }

  /* ------------------------------------------------------------ 프리셋 */

  function presetSpecs(p) {
    if (!p) return [];
    if (state.view3d) return TB.build3D ? TB.build3D(p) : p.build();
    return p.build();
  }

  function loadPreset(id) {
    var p = TB.presetById[id] || TB.presets[0];
    preset = p;
    state.presetId = p.id;

    // 프리셋마다 합체 기본값이 다르다(성단은 합체, 나머지는 탄성 충돌)
    state.merge = p.merge === true;
    system = new TB.System({
      G: state.gravity,
      softening: p.softening,
      dt: p.dt,
      merge: state.merge
    });
    var specs = presetSpecs(p);
    for (var i = 0; i < specs.length; i++) system.addBody(TB.makeBody(specs[i]));
    system.E0 = system.energy().total;

    mergeSeen = 0;
    eraWatch = { win: [], lastSample: -1, state: '', shown: '', label: '', desc: '', lastFlip: -1e9, mean: 0 };

    renderer.setView(p.view);
    renderer.clear();
    cam.x = 0; cam.y = 0; cam.z = 0; cam.zoom = 1;
    spin.az = 0; spin.el = 0;
    state.follow = 'com';
    state.followId = null;

    syncPresetUI();
    syncControls();
    updateEra(true);
    updateHud();
    setPlaying(true);
    sfx('preset');
  }

  function syncPresetUI() {
    var p = preset;
    if (!p) return;
    var items = els.presetList ? els.presetList.children : [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var id = item.getAttribute ? item.getAttribute('data-id') : null;
      if (item.setAttribute) item.setAttribute('aria-selected', id === p.id ? 'true' : 'false');
    }
    text(els.presetDetail, p.detail);
    text(els.presetNote, p.note);
  }

  function buildPresetList() {
    if (!els.presetList) return;
    els.presetList.innerHTML = '';
    for (var i = 0; i < TB.presets.length; i++) {
      (function (p) {
        var btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'preset';
        btn.setAttribute('data-id', p.id);
        btn.setAttribute('aria-selected', 'false');
        btn.innerHTML =
          '<span class="p-name">' + p.name + '</span>' +
          '<span class="p-sub">' + p.nameEn + '</span>' +
          '<span class="p-tag">' + p.tag + '</span>';
        btn.addEventListener('click', function () {
          loadPreset(p.id);
          closeSheets();
        });
        els.presetList.appendChild(btn);
      })(TB.presets[i]);
    }
  }

  /* -------------------------------------------------------------- 루프 */

  function loop(ts) {
    RAF(loop);
    if (!booted) return;
    var now = typeof ts === 'number' ? ts : Date.now();
    var dtReal = lastTs ? (now - lastTs) / 1000 : 1 / 60;
    lastTs = now;
    if (!isFinite(dtReal) || dtReal < 0) dtReal = 0;
    dtReal = Math.min(dtReal, 0.06);
    lastDt = dtReal;
    fps = fps * 0.9 + (dtReal > 0.0005 ? 1 / dtReal : 60) * 0.1;

    if (state.playing) {
      advance(dtReal);
      pushTrails();
      collectMerges();
    }
    updateCamera(dtReal);
    updateEra(false);

    renderer.render({
      system: system,
      cam: cam,
      dtReal: dtReal,
      opts: {
        trailLen: state.trailLen,
        fade: state.fade,
        vectors: state.vectors,
        labels: state.labels,
        com: state.com,
        drag: dragPreview(),
        view3d: state.view3d
      }
    });

    hudClock += dtReal;
    if (hudClock > 0.12) {
      hudClock = 0;
      updateHud();
    }

    /* 레이아웃이 늦게 잡혔으면 캔버스를 따라잡는다 */
    sizeClock += dtReal;
    if (sizeClock > 0.5) {
      sizeClock = 0;
      if (renderer.checkSize && renderer.checkSize()) {
        if (preset) renderer.setView(preset.view);
      }
    }
  }

  function advance(dtReal) {
    var target = dtReal * state.timeScale;
    var steps = 0;
    var maxSteps = 900;
    var remain = target;
    var h;
    while (remain > 1e-9 && steps < maxSteps) {
      h = Math.min(system.nextDt(), remain);
      system.step(h);
      remain -= h;
      steps++;
    }
    if (remain > 1e-9 && steps >= maxSteps) {
      // 너무 큰 배율: 남은 시간은 버리고 프레임 예산을 지킨다
      system.time += remain;
    }
    if (!system.isFinite()) {
      setPlaying(false);
      toast('수치가 발산했습니다 — 리셋해 주세요');
    }
  }

  function stepOnce() {
    if (!system) return;
    setPlaying(false);
    system.step(system.dt);
    pushTrails();
    collectMerges();
    updateEra(true);
    updateHud();
  }

  function pushTrails() {
    if (state.trailLen <= 0) return;
    var max = state.trailLen * 3;
    for (var i = 0; i < system.bodies.length; i++) {
      var b = system.bodies[i];
      b.trail.push(b.x, b.y, b.z);
      var over = b.trail.length - max;
      if (over > 0) b.trail.splice(0, over);
    }
  }

  function collectMerges() {
    if (system.mergeTotal <= mergeSeen) return;
    for (var i = 0; i < system.merges.length; i++) {
      var m = system.merges[i];
      if (m.t > (system.time - 0.05)) renderer.addFlash(m.x, m.y, m.z || 0, m.color, m.radius);
    }
    mergeSeen = system.mergeTotal;
    sfx('merge');
  }

  function updateCamera(dtReal) {
    /* 3D 궤도 회전 관성 */
    if (state.view3d) {
      var orbiting = !!drag;
      if (!orbiting) {
        var decay = Math.exp(-dtReal * 3.4);
        if (Math.abs(spin.az) > 0.02 || Math.abs(spin.el) > 0.02) {
          cam.az = wrapAngle(cam.az + spin.az * dtReal);
          cam.el = clamp(cam.el + spin.el * dtReal, EL_MIN, EL_MAX);
          spin.az *= decay;
          spin.el *= decay;
        } else {
          spin.az = 0;
          spin.el = 0;
        }
      }
    }

    var k = 1 - Math.exp(-dtReal * 5.5);
    if (state.follow === 'com' || state.follow === 'body') {
      var target = null;
      if (state.follow === 'body' && state.followId != null) {
        target = findBody(state.followId);
        if (!target) { state.follow = 'com'; syncControls(); }
      }
      if (!target) target = system.centerOfMass();
      cam.x += (target.x - cam.x) * k;
      cam.y += (target.y - cam.y) * k;
      if (state.view3d) cam.z += ((target.z || 0) - cam.z) * k;
    }
  }

  function dragPreview() {
    if (!drag || drag.mode !== 'launch' || !drag.moved) return null;
    var v = dragVelocity(drag.x - drag.x0, drag.y - drag.y0);
    return {
      wx: drag.wx, wy: drag.wy, wz: drag.wz || 0,
      sx: drag.x, sy: drag.y,
      radius: TB.radiusFromMass(state.mass),
      mag: Math.sqrt(v.vx * v.vx + v.vy * v.vy + v.vz * v.vz)
    };
  }

  /* --------------------------------------------------------------- HUD */

  function updateHud() {
    if (!system) return;
    var s = system.stats();
    text(els.hudTime, fmt(s.time, 2));
    text(els.hudBodies, String(s.count));
    text(els.hudKe, fmt(s.ke, 2));
    text(els.hudPe, fmt(s.pe, 2));
    text(els.hudE, fmt(s.total, 2));

    var drift = s.drift * 100;
    var dEl = els.hudDrift;
    text(dEl, (drift >= 0 ? '+' : '') + drift.toFixed(3) + '%');
    if (dEl && dEl.classList) {
      dEl.classList.remove('warn', 'bad', 'good');
      var ad = Math.abs(drift);
      dEl.classList.add(ad > 2 ? 'bad' : (ad > 0.5 ? 'warn' : 'good'));
    }

    text(els.hudMin, fmt(s.minDist, 3));
    text(els.hudMerges, String(system.mergeTotal));
    text(els.hudFps, String(Math.round(fps)));

    var vEl = els.hudView;
    if (vEl) {
      var v = state.view3d
        ? '3D · ' + Math.round(cam.el * 180 / Math.PI) + '°'
        : '2D';
      text(vEl, v);
    }
    if (els.hudZ) text(els.hudZ, fmt(s.maxZ, 2));
  }

  /* ------------------------------------------------------ 삼체 시대 판정 */
  /*
   * 행성이 도는 주 태양(가장 가까운 태양)과 나머지 태양의 조석비
   *   tide = Σ(m_i / d_i²) / (m_host / d_host²)
   * 를 1.0 시간 단위로 평균 내어, 두 히스테리시스 문턱(0.045 / 0.07)과
   * 최소 지속 시간(2.5)으로 안정/혼돈 시대를 판정한다.
   */
  function setEra(kind, label, desc) {
    var badge = els.eraBadge;
    if (!badge) return;
    if (eraWatch.shown !== kind) {
      eraWatch.shown = kind;
      if (badge.classList) {
        badge.classList.remove('stable', 'chaos', 'unknown');
        badge.classList.add(kind);
      }
    }
    if (eraWatch.label !== label) {
      eraWatch.label = label;
      text(els.eraLabel, label);
    }
    if (eraWatch.desc !== desc) {
      eraWatch.desc = desc;
      text(els.eraText, desc);
    }
  }

  function updateEra(force) {
    var badge = els.eraBadge;
    if (!badge) return;
    if (!preset || !preset.era) {
      if (badge.hidden !== true) badge.hidden = true;
      return;
    }
    badge.hidden = false;

    var planet = null;
    var stars = [];
    for (var i = 0; i < system.bodies.length; i++) {
      var b = system.bodies[i];
      if (b.role === 'planet') planet = b;
      else if (b.role === 'star') stars.push(b);
    }

    if (!planet) {
      setEra('chaos', '행성 소멸', '행성이 태양에 삼켜졌습니다. 세 태양만 남아 계속 운동합니다.');
      return;
    }

    var list = [];
    for (i = 0; i < stars.length; i++) {
      var s = stars[i];
      list.push({ d: Math.hypot(s.x - planet.x, s.y - planet.y, s.z - planet.z), m: s.m });
    }
    if (!list.length) return;
    list.sort(function (a, b) { return a.d - b.d; });

    var host = list[0];
    if (host.d > 2.5) {
      setEra('chaos', '행성 이탈', '행성이 세 태양의 중력에서 벗어나 어둠 속으로 밀려났습니다.');
      return;
    }

    var tide = 0;
    for (i = 1; i < list.length; i++) tide += list[i].m / (list[i].d * list[i].d);
    tide = tide / (host.m / (host.d * host.d));

    if (force || system.time - eraWatch.lastSample >= 0.1 || eraWatch.lastSample < 0) {
      eraWatch.lastSample = system.time;
      eraWatch.win.push({ t: system.time, tide: tide });
      while (eraWatch.win.length > 2 && system.time - eraWatch.win[0].t > 1.0) eraWatch.win.shift();
    }

    var sum = 0;
    for (i = 0; i < eraWatch.win.length; i++) sum += eraWatch.win[i].tide;
    var mean = eraWatch.win.length ? sum / eraWatch.win.length : tide;
    eraWatch.mean = mean;

    var other = list.length > 1 ? list[1].d : 0;

    if (!eraWatch.state) {
      eraWatch.state = mean > 0.058 ? 'chaos' : 'stable';
      eraWatch.lastFlip = system.time;
    } else if (eraWatch.state === 'chaos' && mean < 0.045 && system.time - eraWatch.lastFlip > 2.5) {
      eraWatch.state = 'stable';
      eraWatch.lastFlip = system.time;
    } else if (eraWatch.state === 'stable' && mean > 0.07 && system.time - eraWatch.lastFlip > 2.5) {
      eraWatch.state = 'chaos';
      eraWatch.lastFlip = system.time;
    }

    if (eraWatch.state === 'stable') {
      setEra('stable', '안정 시대', '가장 가까운 다른 태양까지 ' + other.toFixed(2) + ' · 한 태양의 규칙 궤도');
    } else {
      setEra('chaos', '혼돈 시대', '다른 태양이 ' + other.toFixed(2) + '까지 접근 · 궤도가 흔들립니다');
    }
  }

  /* ------------------------------------------------------------- 입력 */

  function pointerCount() {
    var n = 0;
    for (var k in pointers) if (Object.prototype.hasOwnProperty.call(pointers, k)) n++;
    return n;
  }

  function onPointerDown(e) {
    if (!system) return;
    unlockAudio();
    var p = localPoint(e);
    pointers[e.pointerId] = { x: p.x, y: p.y };
    if (canvas.setPointerCapture) {
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
    }
    var count = pointerCount();
    if (count === 2) {
      pinch = startPinch();
      drag = null;
      spin.az = 0;
      spin.el = 0;
      return;
    }
    if (count > 2) return;

    if (state.mode === 'launch' && e.button !== 2 && !e.altKey) {
      spin.az = 0;
      spin.el = 0;
      var w = screenToWorld(p.x, p.y);
      drag = {
        mode: 'launch', x0: p.x, y0: p.y, x: p.x, y: p.y,
        wx: w.x, wy: w.y, wz: w.z || 0, moved: false
      };
    } else {
      drag = {
        mode: state.view3d ? 'orbit' : 'pan',
        x0: p.x, y0: p.y, x: p.x, y: p.y,
        camX: cam.x, camY: cam.y, az0: cam.az, el0: cam.el,
        lastX: p.x, lastY: p.y, lastT: Date.now(),
        moved: false
      };
      spin.az = 0;
      spin.el = 0;
      if (els.stage && els.stage.classList) els.stage.classList.add('is-panning');
    }
  }

  function onPointerMove(e) {
    if (!system) return;
    var p = localPoint(e);
    if (pointers[e.pointerId]) {
      pointers[e.pointerId].x = p.x;
      pointers[e.pointerId].y = p.y;
    }

    if (pinch && pointerCount() >= 2) {
      updatePinch();
      return;
    }
    if (!drag) return;

    var dx = p.x - drag.x0;
    var dy = p.y - drag.y0;
    if (Math.hypot(dx, dy) > 3) drag.moved = true;

    if (drag.mode === 'launch') {
      drag.x = p.x;
      drag.y = p.y;
    } else if (drag.mode === 'orbit') {
      var now = Date.now();
      var dtm = Math.max(8, now - drag.lastT) / 1000;
      var stepAz = -(p.x - drag.lastX) * 0.0068;
      var stepEl = -(p.y - drag.lastY) * 0.0068;
      cam.az = wrapAngle(cam.az + stepAz);
      cam.el = clamp(cam.el + stepEl, EL_MIN, EL_MAX);
      spin.az = clamp(stepAz / dtm, -6, 6);
      spin.el = clamp(stepEl / dtm, -6, 6);
      drag.lastX = p.x;
      drag.lastY = p.y;
      drag.lastT = now;
      drag.x = p.x;
      drag.y = p.y;
    } else {
      var s = pixelsPerUnit();
      cam.x = drag.camX - dx / s;
      cam.y = drag.camY + dy / s;
      state.follow = 'fixed';
      syncControls();
    }
  }

  function onPointerUp(e) {
    if (!system) return;
    var p = localPoint(e);
    delete pointers[e.pointerId];

    if (pinch) {
      if (pointerCount() < 2) pinch = null;
      drag = null;
      return;
    }
    if (!drag) return;

    if (drag.mode === 'launch') {
      var dx = p.x - drag.x0;
      var dy = p.y - drag.y0;
      var dist = Math.hypot(dx, dy);
      if (dist < LAUNCH_MIN_PX) {
        tapSelect(p.x, p.y);
      } else {
        var v = dragVelocity(dx, dy);
        spawnBody(drag.wx, drag.wy, drag.wz || 0, v.vx, v.vy, v.vz);
      }
    } else if (drag.mode === 'orbit' && !drag.moved) {
      /* 3D 궤도 회전 모드에서도 톡 누르면 천체를 고른다 */
      tapSelect(p.x, p.y);
    }

    if (els.stage && els.stage.classList) els.stage.classList.remove('is-panning');
    drag = null;
  }

  function tapSelect(x, y) {
    var hit = bodyAt(x, y);
    if (hit) {
      state.follow = 'body';
      state.followId = hit.id;
      toast(hit.name ? hit.name + ' 추적' : '천체 추적 시작');
      syncControls();
    } else {
      state.follow = 'com';
      state.followId = null;
      syncControls();
    }
  }

  function spawnBody(x, y, z, vx, vy, vz) {
    if (system.bodies.length >= MAX_BODIES) {
      toast('천체가 너무 많습니다 (' + MAX_BODIES + '개 한도)');
      return;
    }
    var color = BODY_PALETTE[colorIndex++ % BODY_PALETTE.length];
    var b = TB.makeBody({
      x: x, y: y, z: z || 0,
      vx: vx, vy: vy, vz: vz || 0,
      m: state.mass, color: color, name: '', role: 'body'
    });
    system.addBody(b);
    sfx('launch');
    var sp = Math.sqrt(vx * vx + vy * vy + (vz || 0) * (vz || 0));
    toast('천체 발사 · m ' + state.mass.toFixed(2) + ' · v ' + sp.toFixed(2));
    updateHud();
  }

  /* -------------------------------------------------------------- 핀치 */

  function pointerValues() {
    var out = [];
    for (var k in pointers) {
      if (Object.prototype.hasOwnProperty.call(pointers, k)) out.push(pointers[k]);
    }
    return out;
  }

  function startPinch() {
    var ps = pointerValues();
    if (ps.length < 2) return null;
    return {
      dist: Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) || 1,
      zoom: cam.zoom,
      mx: (ps[0].x + ps[1].x) / 2,
      my: (ps[0].y + ps[1].y) / 2
    };
  }

  function updatePinch() {
    var ps = pointerValues();
    if (ps.length < 2 || !pinch) return;
    var dist = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) || 1;
    var mx = (ps[0].x + ps[1].x) / 2;
    var my = (ps[0].y + ps[1].y) / 2;

    if (state.view3d) {
      /* 3D: 두 손가락 = 확대 + 시점 회전 */
      cam.zoom = clamp(pinch.zoom * (dist / pinch.dist), 0.12, 14);
      cam.az = wrapAngle(cam.az - (mx - pinch.mx) * 0.0068);
      cam.el = clamp(cam.el - (my - pinch.my) * 0.0068, EL_MIN, EL_MAX);
      pinch.mx = mx;
      pinch.my = my;
      pinch.dist = dist;
      pinch.zoom = cam.zoom;
      return;
    }

    var before = screenToWorld(pinch.mx, pinch.my);
    cam.zoom = clamp(pinch.zoom * (dist / pinch.dist), 0.12, 14);
    var after = screenToWorld(pinch.mx, pinch.my);
    cam.x += before.x - after.x;
    cam.y += before.y - after.y;
    // 두 손가락 이동은 시점 이동으로
    var s = pixelsPerUnit();
    cam.x -= (mx - pinch.mx) / s;
    cam.y += (my - pinch.my) / s;
    pinch.mx = mx;
    pinch.my = my;
    pinch.dist = dist;
    pinch.zoom = cam.zoom;
    state.follow = 'fixed';
  }

  function onWheel(e) {
    if (e.preventDefault) e.preventDefault();
    if (state.view3d) {
      var f = Math.exp(-(e.deltaY || 0) * 0.0016);
      cam.zoom = clamp(cam.zoom * f, 0.12, 14);
      syncControls();
      return;
    }
    var p = localPoint(e);
    var before = screenToWorld(p.x, p.y);
    var factor = Math.exp(-(e.deltaY || 0) * 0.0016);
    cam.zoom = clamp(cam.zoom * factor, 0.12, 14);
    var after = screenToWorld(p.x, p.y);
    cam.x += before.x - after.x;
    cam.y += before.y - after.y;
    state.follow = 'fixed';
    syncControls();
  }

  /* ------------------------------------------------------- 2D / 3D 보기 */

  /**
   * 3D 보기로 들어가면 지금 돌고 있는 계를 그대로 들어올린다(시간·위치 유지).
   * 2D 로 돌아가면 z 를 0 으로 눕혀 평면 문제로 되돌린다.
   */
  function setView3D(on, silent) {
    on = !!on;
    if (on === state.view3d) {
      syncControls();
      return;
    }
    state.view3d = on;

    if (system) {
      if (on) {
        var tilt = preset && preset.tilt3d != null ? preset.tilt3d : 0.36;
        var depth = preset && preset.depth3d != null ? preset.depth3d : 0.13;
        var seed = (TB.hashSeed ? TB.hashSeed(preset ? preset.id : 'seed') : 99) + 7;
        system.setDimension(true, {
          tilt: tilt,
          depth: depth,
          random: TB.seeded ? TB.seeded(seed) : null
        });
        cam.az = DEFAULT_AZ;
        cam.el = DEFAULT_EL;
        cam.z = system.centerOfMass().z || 0;
        if (state.mode === 'launch') setMode('pan');   // 바로 드래그해서 시점을 돌릴 수 있게
      } else {
        system.setDimension(false);
        cam.z = 0;
      }
      if (state.follow === 'com') { cam.x = system.centerOfMass().x; cam.y = system.centerOfMass().y; }
      renderer.clear();
      spin.az = 0;
      spin.el = 0;
    }

    if (els.stage && els.stage.classList) els.stage.classList.toggle('mode-3d', on);
    syncControls();
    updateHud();
    if (!silent) {
      toast(on ? '3D 보기 · 드래그로 시점 회전' : '2D 보기 · 평면 궤도');
    }
  }

  function toggleView3D() {
    setView3D(!state.view3d);
  }

  /* ------------------------------------------------------------- 조작부 */

  function setPlaying(on) {
    state.playing = !!on;
    syncPlayButton();
  }

  function syncPlayButton() {
    var icon = els.playIcon;
    if (icon && icon.setAttribute) {
      icon.setAttribute('d', state.playing ? 'M6 5h4v14H6zm8 0h4v14h-4z' : 'M8 5v14l11-7z');
    }
    text(els.playLabel, state.playing ? '일시정지' : '재생');
  }

  function setMode(mode) {
    state.mode = mode;
    if (els.stage && els.stage.classList) {
      els.stage.classList.toggle('mode-pan', mode === 'pan');
    }
    text(els.modeLabel, mode === 'launch' ? '발사 모드' : (state.view3d ? '궤도 회전' : '이동 모드'));
    setPressed(els.modeBtn, mode === 'launch');
    syncControls();
  }

  function cycleFollow() {
    if (state.follow === 'com') {
      state.follow = 'fixed';
    } else if (state.follow === 'fixed') {
      var target = state.followId != null ? findBody(state.followId) : null;
      if (target) state.follow = 'body';
      else state.follow = 'com';
    } else {
      state.follow = 'com';
    }
    syncControls();
  }

  function toggle(key, el) {
    state[key] = !state[key];
    setPressed(el, state[key]);
    if (key === 'merge' && system) system.merge = state.merge;
    if (key === 'trailLen' && state.trailLen === 0) {
      if (system) system.clearTrails();
      if (renderer) renderer.clear();
    }
    updateHud();
  }

  function fitView() {
    if (!system) return;
    renderer.setView(preset ? preset.view : 2);
    cam.zoom = 1;
    if (state.view3d) {
      cam.az = DEFAULT_AZ;
      cam.el = DEFAULT_EL;
    }
    spin.az = 0;
    spin.el = 0;
    var c = system.centerOfMass();
    cam.x = c.x;
    cam.y = c.y;
    cam.z = state.view3d ? (c.z || 0) : 0;
    state.follow = 'com';
    state.followId = null;
    syncControls();
    toast('화면을 맞췄습니다');
  }

  function syncControls() {
    if (els.timeScaleOut) text(els.timeScaleOut, state.timeScale.toFixed(1) + '×');
    if (els.gravityOut) text(els.gravityOut, state.gravity.toFixed(2));
    if (els.trailOut) text(els.trailOut, String(state.trailLen));
    if (els.fadeOut) text(els.fadeOut, state.fade.toFixed(2));
    if (els.massOut) text(els.massOut, state.mass.toFixed(2));

    setPressed(els.mergeToggle, state.merge);
    setPressed(els.vectorToggle, state.vectors);
    setPressed(els.comToggle, state.com);
    setPressed(els.labelToggle, state.labels);
    setPressed(els.modeBtn, state.mode === 'launch');
    setPressed(els.view3dBtn, state.view3d);

    text(els.view3dLabel, state.view3d ? '3D 보기' : '2D 보기');
    text(els.modeLabel, state.mode === 'launch' ? '발사 모드' : (state.view3d ? '궤도 회전' : '이동 모드'));

    var label = '무게중심 추적';
    if (state.follow === 'fixed') label = '시점 고정';
    else if (state.follow === 'body') label = '선택 추적';
    text(els.followBtn, label);
    setPressed(els.followBtn, state.follow !== 'fixed');
    syncPlayButton();
  }

  function bindRange(el, key, onInput, transform) {
    if (!el) return;
    if (el.addEventListener) {
      el.addEventListener('input', function () {
        var v = parseFloat(el.value);
        if (!isFinite(v)) return;
        state[key] = transform ? transform(v) : v;
        syncControls();
        if (onInput) onInput(state[key]);
      });
    }
  }

  function closeSheets() {
    if (els.presets && els.presets.classList) els.presets.classList.remove('open');
    if (els.hud && els.hud.classList) els.hud.classList.remove('open');
  }

  function wire() {
    if (els.playBtn) els.playBtn.addEventListener('click', function () { setPlaying(!state.playing); });
    if (els.stepBtn) els.stepBtn.addEventListener('click', stepOnce);
    if (els.resetBtn) els.resetBtn.addEventListener('click', function () { loadPreset(state.presetId); toast('처음 상태로 되돌렸습니다'); });
    if (els.fitBtn) els.fitBtn.addEventListener('click', fitView);
    if (els.modeBtn) els.modeBtn.addEventListener('click', function () { setMode(state.mode === 'launch' ? 'pan' : 'launch'); });
    if (els.followBtn) els.followBtn.addEventListener('click', cycleFollow);
    if (els.view3dBtn) els.view3dBtn.addEventListener('click', toggleView3D);

    if (els.mergeToggle) els.mergeToggle.addEventListener('click', function () { toggle('merge', els.mergeToggle); });
    if (els.vectorToggle) els.vectorToggle.addEventListener('click', function () { toggle('vectors', els.vectorToggle); });
    if (els.comToggle) els.comToggle.addEventListener('click', function () { toggle('com', els.comToggle); });
    if (els.labelToggle) els.labelToggle.addEventListener('click', function () { toggle('labels', els.labelToggle); });

    bindRange(els.timeScale, 'timeScale');
    bindRange(els.gravity, 'gravity', function (v) {
      if (!system) return;
      system.G = v;
      // G 를 바꾸면 에너지 자체가 달라지므로 기준선을 다시 잡는다
      system.E0 = system.energy().total;
    });
    bindRange(els.trailLen, 'trailLen', function (v) {
      if (v === 0 && system) { system.clearTrails(); renderer.clear(); }
    }, Math.round);
    bindRange(els.fade, 'fade');
    bindRange(els.mass, 'mass');

    if (els.hintClose) {
      els.hintClose.addEventListener('click', function () {
        if (els.hint && els.hint.classList) els.hint.classList.add('hidden');
      });
      hintTimer = root.setTimeout(function () {
        if (els.hint && els.hint.classList) els.hint.classList.add('hidden');
      }, 9000);
    }

    if (els.panelToggle) els.panelToggle.addEventListener('click', function () {
      if (els.presets && els.presets.classList) els.presets.classList.toggle('open');
      if (els.hud && els.hud.classList) els.hud.classList.remove('open');
    });
    if (els.hudToggle) els.hudToggle.addEventListener('click', function () {
      if (els.hud && els.hud.classList) els.hud.classList.toggle('open');
      if (els.presets && els.presets.classList) els.presets.classList.remove('open');
    });
    if (els.presetsClose) els.presetsClose.addEventListener('click', closeSheets);
    if (els.hudClose) els.hudClose.addEventListener('click', closeSheets);
    if (els.ctrlToggle) els.ctrlToggle.addEventListener('click', function () {
      if (els.controls && els.controls.classList) els.controls.classList.toggle('collapsed');
    });

    if (canvas.addEventListener) {
      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerup', onPointerUp);
      canvas.addEventListener('pointercancel', onPointerUp);
      canvas.addEventListener('wheel', onWheel, { passive: false });
      canvas.addEventListener('contextmenu', function (e) { if (e.preventDefault) e.preventDefault(); });
    }

    root.addEventListener('resize', function () {
      renderer.resize();
      if (preset) renderer.setView(preset.view);
    });

    doc.addEventListener('keydown', function (e) {
      var tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      unlockAudio();
      var k = e.key;
      if (k === ' ' || k === 'Spacebar') {
        if (e.preventDefault) e.preventDefault();
        setPlaying(!state.playing);
      } else if (k === 's' || k === 'S') {
        stepOnce();
      } else if (k === 'r' || k === 'R') {
        loadPreset(state.presetId);
      } else if (k === 'f' || k === 'F') {
        fitView();
      } else if (k === 'v' || k === 'V') {
        toggle('vectors', els.vectorToggle);
      } else if (k === 'c' || k === 'C') {
        cycleFollow();
      } else if (k === 'l' || k === 'L') {
        setMode(state.mode === 'launch' ? 'pan' : 'launch');
      } else if (k === 'd' || k === 'D') {
        toggleView3D();
      } else if (k === 'a' || k === 'A') {
        toggle('labels', els.labelToggle);
      } else if (k >= '1' && k <= '6') {
        var idx = parseInt(k, 10) - 1;
        if (TB.presets[idx]) loadPreset(TB.presets[idx].id);
      }
    });
  }

  /* -------------------------------------------------------------- 부팅 */

  function boot() {
    if (booted) return;
    canvas = $('space');
    if (!canvas) return;

    els = {
      stage: $('stage'),
      canvas: canvas,
      presetList: $('presetList'),
      presetDetail: $('presetDetail'),
      presetNote: $('presetNote'),
      presets: $('presets'),
      presetsClose: $('presetsClose'),
      hud: $('hud'),
      hudClose: $('hudClose'),
      hudTime: $('hudTime'),
      hudBodies: $('hudBodies'),
      hudKe: $('hudKe'),
      hudPe: $('hudPe'),
      hudE: $('hudE'),
      hudDrift: $('hudDrift'),
      hudMin: $('hudMin'),
      hudMerges: $('hudMerges'),
      hudFps: $('hudFps'),
      hudView: $('hudView'),
      hudZ: $('hudZ'),
      eraBadge: $('eraBadge'),
      eraLabel: $('eraLabel'),
      eraText: $('eraText'),
      controls: $('controls'),
      ctrlToggle: $('ctrlToggle'),
      playBtn: $('playBtn'),
      playIcon: $('playIcon'),
      playLabel: $('playLabel'),
      stepBtn: $('stepBtn'),
      resetBtn: $('resetBtn'),
      fitBtn: $('fitBtn'),
      modeBtn: $('modeBtn'),
      modeLabel: $('modeLabel'),
      followBtn: $('followBtn'),
      view3dBtn: $('view3dBtn'),
      view3dLabel: $('view3dLabel'),
      mergeToggle: $('mergeToggle'),
      vectorToggle: $('vectorToggle'),
      comToggle: $('comToggle'),
      labelToggle: $('labelToggle'),
      timeScale: $('timeScale'),
      timeScaleOut: $('timeScaleOut'),
      gravity: $('gravity'),
      gravityOut: $('gravityOut'),
      trailLen: $('trailLen'),
      trailOut: $('trailOut'),
      fade: $('fade'),
      fadeOut: $('fadeOut'),
      mass: $('mass'),
      massOut: $('massOut'),
      hint: $('hint'),
      hintClose: $('hintClose'),
      toast: $('toast'),
      panelToggle: $('panelToggle'),
      hudToggle: $('hudToggle')
    };

    renderer = new TB.Renderer(canvas);
    buildPresetList();
    wire();
    loadPreset(state.presetId);
    setMode(state.mode);
    booted = true;
    lastTs = 0;
    RAF(loop);
  }

  TB.App = {
    boot: boot,
    state: state,
    loadPreset: loadPreset,
    stepOnce: stepOnce,
    fitView: fitView,
    setView3D: setView3D,
    toggleView3D: toggleView3D,
    setMode: setMode,
    getSystem: function () { return system; },
    getPreset: function () { return preset; },
    getRenderer: function () { return renderer; },
    getCam: function () { return cam; },
    getSpin: function () { return spin; },
    frame: loop,
    isBooted: function () { return booted; }
  };
  root.TBApp = TB.App;

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);
