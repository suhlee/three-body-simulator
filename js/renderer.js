/*
 * 삼체 궤도 시뮬레이터 — 렌더러
 * Three-Body Simulator — canvas renderer
 *
 * 2D 캔버스에 별·궤적·속도 벡터·무게중심을 그린다.
 * 무대 좌표계: 물리 y축이 위로 향한다(화면 y는 뒤집어 그린다).
 *
 * 3D 보기(scene.opts.view3d)에서는 (x, y, z) 를 원근 카메라
 * (방위각 az · 고도 el · 초점거리 focal)로 투영하고,
 * z = 0 기준면 격자를 깔고, 별과 궤적 조각을 깊이 순서대로 그린다.
 */
(function (root) {
  'use strict';

  var TB = root.TB || (root.TB = {});
  var rgba = TB.rgba;

  /** 3D 깊이 정렬에 쓰는 층 수 (멀수록 큰 index) */
  var DEPTH_LAYERS = 12;
  /** 궤적을 깊이 판정용으로 나누는 조각 수 */
  var TRAIL_CHUNKS = 14;

  function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.w = 800;
    this.h = 600;
    this.baseScale = 100;     // zoom 1 일 때 세계 1단위당 픽셀
    this.view = 2.0;          // 화면 절반이 담는 세계 길이
    this.offsetY = 0;         // 모바일 하단 패널을 피하기 위한 무대 중심 이동(px)
    this.glow = {};
    this.bg = null;
    this.flashes = [];
    this.focal3 = 6.4;        // 3D 원근 초점거리(세계 단위) — 클수록 원근이 약해진다
    this.near3 = 0.45;        // 카메라 최소 깊이(0 나눗셈 방지)
    this._pc = null;          // 3D 투영 캐시(삼각함수 재계산 방지)
    // 3D 그리기 계측(테스트·디버그용)
    this.counters = { frames3d: 0, grids: 0, trailChunks: 0, shadowMarks: 0 };
    this.resize();
  }

  /* ------------------------------------------------------------- 크기/배경 */

  Renderer.prototype.resize = function () {
    var canvas = this.canvas;
    var dpr = Math.min(root.devicePixelRatio || 1, 2);
    var rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
    var w = Math.max(1, Math.round((rect && rect.width) || canvas.clientWidth || root.innerWidth || 800));
    var h = Math.max(1, Math.round((rect && rect.height) || canvas.clientHeight || root.innerHeight || 600));

    this.dpr = dpr;
    this.w = w;
    this.h = h;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    if (canvas.style) {
      canvas.style.width = w + 'px';
      canvas.style.height = h + 'px';
    }
    // 모바일에서는 하단 컨트롤 패널이 화면을 가리므로 무대 중심을 조금 위로 올린다
    this.offsetY = w < 900 ? -Math.round(h * 0.10) : 0;
    this.setView(this.view);
    this.buildBackground();
    this._pc = null;
  };

  Renderer.prototype.setView = function (view) {
    this.view = Math.max(0.05, view);
    this.baseScale = Math.min(this.w, this.h) / (2 * this.view);
    this._pc = null;
  };

  /**
   * 레이아웃이 나중에 잡힌 경우(스타일 지연 로딩·화면 회전)를 따라잡는다.
   * 스타일이 적용되기 전에 부팅하면 캔버스가 작은 채로 남기 때문이다.
   */
  Renderer.prototype.checkSize = function () {
    var c = this.canvas;
    if (!c) return false;
    var rect = c.getBoundingClientRect ? c.getBoundingClientRect() : null;
    var w = Math.max(1, Math.round((rect && rect.width) || c.clientWidth || 0));
    var h = Math.max(1, Math.round((rect && rect.height) || c.clientHeight || 0));
    if ((rect && !rect.width && !c.clientWidth) || (rect && !rect.height && !c.clientHeight)) return false;
    if (Math.abs(w - this.w) > 2 || Math.abs(h - this.h) > 2) {
      this.resize();
      return true;
    }
    return false;
  };

  Renderer.prototype.scale = function (zoom) {
    return this.baseScale * (zoom || 1);
  };

  Renderer.prototype.centerX = function () { return this.w / 2; };
  Renderer.prototype.centerY = function () { return this.h / 2 + (this.offsetY || 0); };

  /** 세계 좌표 → 화면 픽셀 (평면 보기) */
  Renderer.prototype.w2sX = function (x, cam, zoom) {
    return this.centerX() + (x - cam.x) * this.scale(zoom);
  };
  Renderer.prototype.w2sY = function (y, cam, zoom) {
    return this.centerY() - (y - cam.y) * this.scale(zoom);
  };

  Renderer.prototype.buildBackground = function () {
    var w = this.w, h = this.h, dpr = this.dpr;
    var doc = root.document;
    var cv = doc.createElement('canvas');
    cv.width = Math.max(1, Math.round(w * dpr));
    cv.height = Math.max(1, Math.round(h * dpr));
    var g = cv.getContext('2d');
    if (g.setTransform) g.setTransform(dpr, 0, 0, dpr, 0, 0);

    var base = g.createLinearGradient(0, 0, 0, h);
    base.addColorStop(0, '#05060f');
    base.addColorStop(0.55, '#080b18');
    base.addColorStop(1, '#03040a');
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);

    var nebulae = [
      { x: 0.18, y: 0.22, r: 0.75, c: 'rgba(88,101,242,0.16)' },
      { x: 0.82, y: 0.72, r: 0.62, c: 'rgba(255,94,160,0.10)' },
      { x: 0.62, y: 0.16, r: 0.5, c: 'rgba(64,224,208,0.09)' }
    ];
    for (var i = 0; i < nebulae.length; i++) {
      var n = nebulae[i];
      var rad = Math.max(w, h) * n.r;
      var grd = g.createRadialGradient(w * n.x, h * n.y, 0, w * n.x, h * n.y, rad);
      grd.addColorStop(0, n.c);
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, w, h);
    }

    var count = Math.round((w * h) / 5200);
    for (var s = 0; s < count; s++) {
      var sx = Math.random() * w;
      var sy = Math.random() * h;
      var r = Math.random() * 1.15 + 0.25;
      var a = 0.12 + Math.random() * 0.55;
      var tint = Math.random();
      g.fillStyle = tint > 0.82
        ? 'rgba(180,205,255,' + a + ')'
        : (tint < 0.12 ? 'rgba(255,220,200,' + a + ')' : 'rgba(255,255,255,' + a + ')');
      g.beginPath();
      g.arc(sx, sy, r, 0, Math.PI * 2);
      g.fill();
    }

    this.bg = cv;
  };

  /* ---------------------------------------------------------------- 발광 */

  Renderer.prototype.glowSprite = function (color) {
    var cached = this.glow[color];
    if (cached) return cached;
    var size = 160;
    var cv = root.document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    var g = cv.getContext('2d');
    var grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.12, rgba(color, 0.95));
    grad.addColorStop(0.34, rgba(color, 0.42));
    grad.addColorStop(0.62, rgba(color, 0.12));
    grad.addColorStop(1, rgba(color, 0));
    g.fillStyle = grad;
    g.beginPath();
    g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    g.fill();
    this.glow[color] = cv;
    return cv;
  };

  /* ------------------------------------------------------- 3D 카메라/투영 */

  /**
   * 방위각·고도로 만든 카메라 기저.
   *   right = ( cos az, -sin az, 0)
   *   up    = ( sin az·sin el, cos az·sin el, cos el)
   *   dir   = ( sin az·cos el, cos az·cos el, -sin el)   (카메라 → 장면)
   * el = π/2 이면 곧바로 위에서 내려다보는 2D 보기와 완전히 같아진다.
   */
  Renderer.prototype.cameraBasis = function (cam, zoom) {
    var az = cam.az || 0;
    var el = cam.el == null ? Math.PI / 2 : cam.el;
    var scalePx = this.scale(zoom);
    var c = this._pc;
    if (c && c.az === az && c.el === el && c.scalePx === scalePx &&
        c.cx === this.centerX() && c.cy === this.centerY() && c.focal === this.focal3) {
      return c;
    }
    var ca = Math.cos(az), sa = Math.sin(az);
    var ce = Math.cos(el), se = Math.sin(el);
    c = this._pc = {
      az: az, el: el,
      ca: ca, sa: sa, ce: ce, se: se,
      scalePx: scalePx, focal: this.focal3,
      cx: this.centerX(), cy: this.centerY(),
      right: { x: ca, y: -sa, z: 0 },
      up: { x: sa * se, y: ca * se, z: ce },
      dir: { x: sa * ce, y: ca * ce, z: -se }
    };
    return c;
  };

  /**
   * 세계 좌표 (x, y, z) → 화면 픽셀 + 깊이.
   * depth 가 작을수록 카메라에 가깝다. persp 는 원근 배율(1 = 카메라 기준면).
   */
  Renderer.prototype.project = function (x, y, z, cam, zoom) {
    var b = this.cameraBasis(cam, zoom);
    var dx = x - cam.x, dy = y - cam.y, dz = z - (cam.z || 0);
    var x1 = dx * b.ca - dy * b.sa;
    var y1 = dx * b.sa + dy * b.ca;
    var depth = y1 * b.ce - dz * b.se;      // 커질수록 멀다
    var upAxis = y1 * b.se + dz * b.ce;     // 화면 위쪽
    var d = b.focal + depth;
    if (d < this.near3) d = this.near3;
    var persp = b.focal / d;
    var s = b.scalePx * persp;
    return { x: b.cx + x1 * s, y: b.cy - upAxis * s, depth: depth, persp: persp };
  };

  /** 3D 기저로 바로 계산(궤적처럼 점이 많을 때 객체 생성 없이) */
  Renderer.prototype.projectInto = function (out, x, y, z, cam, zoom) {
    var b = this.cameraBasis(cam, zoom);
    var dx = x - cam.x, dy = y - cam.y, dz = z - (cam.z || 0);
    var x1 = dx * b.ca - dy * b.sa;
    var y1 = dx * b.sa + dy * b.ca;
    var depth = y1 * b.ce - dz * b.se;
    var upAxis = y1 * b.se + dz * b.ce;
    var d = b.focal + depth;
    if (d < this.near3) d = this.near3;
    var persp = b.focal / d;
    var s = b.scalePx * persp;
    out[0] = b.cx + x1 * s;
    out[1] = b.cy - upAxis * s;
    out[2] = depth;
    out[3] = persp;
    return out;
  };

  /**
   * 화면 픽셀 → z = 0 기준면 위의 세계 좌표 (천체 발사 위치).
   * 원근 투영을 정확히 풀어 손가락 위치와 일치시킨다.
   */
  Renderer.prototype.unprojectPlane = function (sx, sy, cam, zoom) {
    var b = this.cameraBasis(cam, zoom);
    var s = b.scalePx;
    var u = (sx - b.cx) / s;
    var v = -(sy - b.cy) / s;
    var f = b.focal;
    var camZ = cam.z || 0;
    var dzc = -camZ;                 // 기준면은 카메라 기준점보다 camZ 만큼 아래
    var se = b.se;
    if (Math.abs(se) < 0.05) se = se < 0 ? -0.05 : 0.05;

    // u = x1·persp, v = z2·persp, persp = f / (f + depth)
    var num = f - dzc / se;
    var den = f - v * b.ce / se;
    var k = Math.abs(den) < 1e-6 ? 1 : num / den;
    var y1 = (v * k - dzc * b.ce) / se;
    var x1 = u * k;

    var dx = x1 * b.ca + y1 * b.sa;
    var dy = -x1 * b.sa + y1 * b.ca;
    return { x: cam.x + dx, y: cam.y + dy, z: 0 };
  };

  /* --------------------------------------------------------------- 그리기 */

  Renderer.prototype.addFlash = function (x, y, z, color, radius) {
    // 2D 호출 addFlash(x, y, color, radius) 과 3D 호출 addFlash(x, y, z, color, radius) 을 모두 받는다
    if (typeof z === 'string') {
      radius = color;
      color = z;
      z = 0;
    }
    this.flashes.push({ x: x, y: y, z: z || 0, color: color, age: 0, radius: radius || 0.05 });
    if (this.flashes.length > 24) this.flashes.shift();
  };

  Renderer.prototype.clear = function () {
    this.flashes.length = 0;
  };

  /**
   * @param {Object} scene
   *  system, cam {x,y,z,zoom,az,el}, dtReal,
   *  opts {vectors, labels, com, trailLen, fade, drag, view3d}
   */
  Renderer.prototype.render = function (scene) {
    var opts = scene.opts || {};
    if (opts.view3d) {
      this.render3D(scene);
      return;
    }
    var ctx = this.ctx;
    var system = scene.system;
    var cam = scene.cam || { x: 0, y: 0, zoom: 1 };
    var zoom = cam.zoom || 1;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    if (this.bg) ctx.drawImage(this.bg, 0, 0, this.w, this.h);

    /* 궤적 */
    if (opts.trailLen !== 0) {
      ctx.globalCompositeOperation = 'lighter';
      for (var i = 0; i < system.bodies.length; i++) {
        this.drawTrail(system.bodies[i], cam, zoom, opts.fade == null ? 0.85 : opts.fade);
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    /* 합체 섬광 */
    this.drawFlashes(scene.dtReal || 0, cam, zoom);

    /* 속도 벡터 */
    if (opts.vectors) {
      for (var v = 0; v < system.bodies.length; v++) {
        this.drawVelocity(system.bodies[v], cam, zoom, 0.34);
      }
    }

    /* 천체 */
    for (var b = 0; b < system.bodies.length; b++) {
      this.drawBody(system.bodies[b], cam, zoom, opts.labels !== false);
    }

    /* 무게중심 */
    if (opts.com) this.drawCom(system.centerOfMass(), cam, zoom);

    /* 발사 미리보기 */
    if (opts.drag) this.drawDrag(opts.drag, cam, zoom);
  };

  /* ------------------------------------------------------------- 3D 그리기 */

  Renderer.prototype.render3D = function (scene) {
    var ctx = this.ctx;
    var system = scene.system;
    var cam = scene.cam || {};
    var zoom = cam.zoom || 1;
    var opts = scene.opts || {};
    var dtReal = scene.dtReal || 0;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    if (this.bg) ctx.drawImage(this.bg, 0, 0, this.w, this.h);

    this.counters.frames3d++;
    this.counters.grids++;
    this.counters.trailChunks = 0;

    /* 기준면 격자 + 바닥 그림자 */
    this.drawGrid3D(cam, zoom);
    this.drawShadows3D(system, cam, zoom);

    /* 깊이 층: index 0 이 가장 가까움, 마지막이 가장 멂 */
    var layers = [];
    for (var l = 0; l < DEPTH_LAYERS; l++) layers.push({ trails: [], bodies: [], extras: [] });

    this.cameraBasis(cam, zoom);
    var dMin = Infinity, dMax = -Infinity;
    var i, body, p;
    for (i = 0; i < system.bodies.length; i++) {
      body = system.bodies[i];
      p = this.project(body.x, body.y, body.z, cam, zoom);
      body._d = p.depth;
      if (p.depth < dMin) dMin = p.depth;
      if (p.depth > dMax) dMax = p.depth;
    }
    if (!isFinite(dMin)) { dMin = 0; dMax = 0; }
    var span = dMax - dMin;
    if (span < 1e-3) span = Math.max(this.view * 0.6, 1e-3);
    else span *= 1.12;
    var mid = (dMin + dMax) / 2;

    function layerOf(depth) {
      var t = (depth - (mid - span / 2)) / span;
      var idx = Math.floor(t * DEPTH_LAYERS);
      if (idx < 0) idx = 0;
      if (idx > DEPTH_LAYERS - 1) idx = DEPTH_LAYERS - 1;
      return idx;
    }

    /* 궤적 조각 — 조각 가운데 점의 깊이로 층을 정한다 */
    var fade = opts.fade == null ? 0.85 : opts.fade;
    if (opts.trailLen !== 0) {
      var scratch = [0, 0, 0, 1];
      for (i = 0; i < system.bodies.length; i++) {
        body = system.bodies[i];
        var pts = body.trail;
        var n = pts.length / 3;
        if (n < 2) continue;
        var chunks = TRAIL_CHUNKS;
        var last = n - 1;
        for (var c = 0; c < chunks; c++) {
          var i0 = Math.floor(last * c / chunks);
          var i1 = Math.min(last, Math.floor(last * (c + 1) / chunks));
          if (i1 - i0 < 1) continue;
          var im = (i0 + i1) >> 1;
          this.projectInto(scratch, pts[im * 3], pts[im * 3 + 1], pts[im * 3 + 2], cam, zoom);
          this.counters.trailChunks++;
          layers[layerOf(scratch[2])].trails.push({
            body: body, pts: pts, i0: i0, i1: i1,
            t: (c + 1) / chunks,
            depth: scratch[2],
            persp: scratch[3]
          });
        }
      }
    }

    /* 합체 섬광 */
    for (i = this.flashes.length - 1; i >= 0; i--) {
      var f = this.flashes[i];
      f.age += dtReal;
      if (f.age / 0.8 >= 1) { this.flashes.splice(i, 1); continue; }
      var fp = this.project(f.x, f.y, f.z || 0, cam, zoom);
      layers[layerOf(fp.depth)].extras.push({ kind: 'flash', f: f, p: fp });
    }

    /* 천체 (+속도 벡터를 바로 뒤 층에) */
    for (i = 0; i < system.bodies.length; i++) {
      body = system.bodies[i];
      var d = body._d;
      if (opts.vectors) {
        var vl = layerOf(d + span * 0.004);
        layers[vl].extras.push({ kind: 'vel', body: body });
      }
      layers[layerOf(d)].bodies.push(body);
    }

    /* 무게중심 */
    if (opts.com) {
      var com = system.centerOfMass();
      var cp = this.project(com.x, com.y, com.z || 0, cam, zoom);
      layers[layerOf(cp.depth)].extras.push({ kind: 'com', p: cp });
    }

    /* 멀리서부터 차례로 */
    for (l = DEPTH_LAYERS - 1; l >= 0; l--) {
      var L = layers[l];
      var k;
      if (L.trails.length) {
        ctx.globalCompositeOperation = 'lighter';
        for (k = 0; k < L.trails.length; k++) this.drawTrail3D(L.trails[k], cam, zoom, fade);
        ctx.globalCompositeOperation = 'source-over';
      }
      for (k = 0; k < L.extras.length; k++) {
        var it = L.extras[k];
        if (it.kind === 'flash') this.drawFlash3D(it.f, it.p, cam, zoom);
        else if (it.kind === 'vel') this.drawVelocity3D(it.body, cam, zoom, 0.34);
        else if (it.kind === 'com') this.drawCom3D(it.p, cam, zoom);
      }
      for (k = 0; k < L.bodies.length; k++) {
        this.drawBody3D(L.bodies[k], cam, zoom, opts.labels !== false);
      }
    }

    ctx.globalCompositeOperation = 'source-over';

    /* 발사 미리보기(맨 위) */
    if (opts.drag) this.drawDrag3D(opts.drag, cam, zoom);
  };

  /** z = 0 기준면: 동심원 + 방사선 + 흐린 바닥 광 */
  Renderer.prototype.drawGrid3D = function (cam, zoom) {
    var ctx = this.ctx;
    var R = this.view * 1.35;
    var i, p;

    var o = this.project(cam.x, cam.y, 0, cam, zoom);
    var glowR = Math.max(R * this.scale(zoom), 60);
    var grd = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, glowR);
    grd.addColorStop(0, 'rgba(88,140,255,0.075)');
    grd.addColorStop(0.6, 'rgba(70,120,230,0.028)');
    grd.addColorStop(1, 'rgba(60,100,200,0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(o.x, o.y, glowR, 0, Math.PI * 2);
    ctx.fill();

    var rings = [0.22, 0.44, 0.68, 0.95];
    var SEG = 64;
    ctx.lineWidth = 1;
    for (var r = 0; r < rings.length; r++) {
      var rad = R * rings[r];
      ctx.beginPath();
      for (i = 0; i <= SEG; i++) {
        var th = i / SEG * Math.PI * 2;
        p = this.project(rad * Math.cos(th), rad * Math.sin(th), 0, cam, zoom);
        if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = 'rgba(126,176,255,' + (0.155 - r * 0.024).toFixed(3) + ')';
      ctx.stroke();
    }

    ctx.beginPath();
    for (i = 0; i < 12; i++) {
      var a = i / 12 * Math.PI * 2;
      var p0 = this.project(R * 0.22 * Math.cos(a), R * 0.22 * Math.sin(a), 0, cam, zoom);
      var p1 = this.project(R * 0.95 * Math.cos(a), R * 0.95 * Math.sin(a), 0, cam, zoom);
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
    }
    ctx.strokeStyle = 'rgba(126,176,255,0.08)';
    ctx.stroke();

    /* 기준면 방향 표시 — +x 는 살짝 밝게 */
    var ax = this.project(R * 0.98, 0, 0, cam, zoom);
    ctx.beginPath();
    ctx.moveTo(o.x, o.y);
    ctx.lineTo(ax.x, ax.y);
    ctx.strokeStyle = 'rgba(126,176,255,0.12)';
    ctx.stroke();
  };

  /** 천체를 z = 0 면에 내린 자취 + 높이를 읽는 얇은 수선 */
  Renderer.prototype.drawShadows3D = function (system, cam, zoom) {
    var ctx = this.ctx;
    var i, body, p, top, r, h;

    /* 높이 수선(기준면 → 천체) — 깊이 감각을 확실히 준다 */
    ctx.save();
    ctx.lineWidth = 0.9;
    ctx.setLineDash([2, 4]);
    for (i = 0; i < system.bodies.length; i++) {
      body = system.bodies[i];
      if (Math.abs(body.z) < this.view * 0.012) continue;
      p = this.project(body.x, body.y, 0, cam, zoom);
      top = this.project(body.x, body.y, body.z, cam, zoom);
      h = Math.min(1, Math.abs(body.z) / (this.view * 1.1));
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(top.x, top.y);
      ctx.strokeStyle = rgba(body.color, 0.17 * (1 - 0.45 * h));
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();

    for (i = 0; i < system.bodies.length; i++) {
      body = system.bodies[i];
      p = this.project(body.x, body.y, 0, cam, zoom);
      r = Math.max(1.6, body.radius * this.scale(zoom) * p.persp * 0.85);
      h = Math.min(1, Math.abs(body.z) / (this.view * 1.1));
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = rgba(body.color, 0.13 * (1 - 0.6 * h));
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(body.color, 0.26 * (1 - 0.6 * h));
      ctx.lineWidth = 0.8;
      ctx.stroke();
      this.counters.shadowMarks++;
    }
  };

  /** 깊이 층 하나의 궤적 조각 */
  Renderer.prototype.drawTrail3D = function (chunk, cam, zoom, fade) {
    var ctx = this.ctx;
    var pts = chunk.pts;
    var out = [0, 0, 0, 1];
    var t = chunk.t;
    var atten = 0.55 + 0.55 * Math.min(1.6, Math.max(0.45, chunk.persp));
    var alpha = Math.pow(t, 1.7) * 0.9 * fade * atten;
    if (alpha <= 0.005) return;

    ctx.beginPath();
    this.projectInto(out, pts[chunk.i0 * 3], pts[chunk.i0 * 3 + 1], pts[chunk.i0 * 3 + 2], cam, zoom);
    ctx.moveTo(out[0], out[1]);
    for (var k = chunk.i0 + 1; k <= chunk.i1; k++) {
      this.projectInto(out, pts[k * 3], pts[k * 3 + 1], pts[k * 3 + 2], cam, zoom);
      ctx.lineTo(out[0], out[1]);
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = rgba(chunk.body.color, alpha);
    ctx.lineWidth = (0.55 + 1.55 * t) * (0.85 + 0.4 * Math.min(1.5, chunk.persp));
    ctx.stroke();
  };

  Renderer.prototype.drawFlash3D = function (f, p, cam, zoom) {
    var ctx = this.ctx;
    var life = f.age / 0.8;
    var r = (f.radius * 2 + 0.22 * life) * this.scale(zoom) * p.persp;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1, r), 0, Math.PI * 2);
    ctx.strokeStyle = rgba(f.color, 0.55 * (1 - life));
    ctx.lineWidth = 2 * (1 - life) + 0.4;
    ctx.stroke();
  };

  Renderer.prototype.drawBody3D = function (body, cam, zoom, labels) {
    var ctx = this.ctx;
    var p = this.project(body.x, body.y, body.z, cam, zoom);
    var s = this.scale(zoom) * p.persp;
    var r = Math.max(2.0, body.radius * s);
    var atten = Math.min(1.05, Math.max(0.5, 0.45 + 0.55 * p.persp));
    var halo = Math.max(r * 5.5, 12 * p.persp);

    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = atten;
    ctx.drawImage(this.glowSprite(body.color), p.x - halo, p.y - halo, halo * 2, halo * 2);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = body.color;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(p.x - r * 0.18, p.y - r * 0.18, r * 0.52, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fill();

    if (labels && body.name && r > 3.5) {
      ctx.font = '11px "Helvetica Neue", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = rgba(body.color, 0.62 * atten);
      ctx.fillText(body.name, p.x, p.y - r - 6);
    }
    return p;
  };

  Renderer.prototype.drawVelocity3D = function (body, cam, zoom, vScale) {
    var speed = Math.sqrt(body.vx * body.vx + body.vy * body.vy + body.vz * body.vz);
    if (speed < 0.02) return;
    var ctx = this.ctx;
    var p0 = this.project(body.x, body.y, body.z, cam, zoom);
    var p1 = this.project(body.x + body.vx * vScale, body.y + body.vy * vScale,
                          body.z + body.vz * vScale, cam, zoom);
    var dx = p1.x - p0.x, dy = p1.y - p0.y;
    var len = Math.hypot(dx, dy);
    if (len < 1) return;
    var x0 = p0.x, y0 = p0.y, x1 = p1.x, y1 = p1.y;
    if (len > 160) {
      var k = 160 / len;
      x1 = x0 + dx * k;
      y1 = y0 + dy * k;
      dx = x1 - x0; dy = y1 - y0; len = 160;
    }
    var ux = dx / len, uy = dy / len;

    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.strokeStyle = rgba(body.color, 0.8);
    ctx.lineWidth = 1.4;
    ctx.stroke();

    var head = Math.min(9, len * 0.4);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - ux * head - uy * head * 0.45, y1 - uy * head + ux * head * 0.45);
    ctx.lineTo(x1 - ux * head + uy * head * 0.45, y1 - uy * head - ux * head * 0.45);
    ctx.closePath();
    ctx.fillStyle = rgba(body.color, 0.85);
    ctx.fill();
  };

  Renderer.prototype.drawCom3D = function (p, cam, zoom) {
    var ctx = this.ctx;
    var s = Math.max(0.6, p.persp);
    var k = 8 * s;
    ctx.save();
    ctx.strokeStyle = 'rgba(160,200,255,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(p.x - k, p.y); ctx.lineTo(p.x + k, p.y);
    ctx.moveTo(p.x, p.y - k); ctx.lineTo(p.x, p.y + k);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(p.x, p.y, 6.5 * s, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(160,200,255,0.25)';
    ctx.stroke();
    ctx.restore();
  };

  Renderer.prototype.drawDrag3D = function (drag, cam, zoom) {
    var ctx = this.ctx;
    var p0 = this.project(drag.wx, drag.wy, drag.wz || 0, cam, zoom);
    var x0 = p0.x, y0 = p0.y;
    var x1 = drag.sx, y1 = drag.sy;
    var dx = x1 - x0, dy = y1 - y0;
    var len = Math.hypot(dx, dy);
    if (len < 2) return;

    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = 'rgba(140,235,255,0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.setLineDash([]);

    var ux = dx / len, uy = dy / len;
    var head = 10;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - ux * head - uy * head * 0.5, y1 - uy * head + ux * head * 0.5);
    ctx.lineTo(x1 - ux * head + uy * head * 0.5, y1 - uy * head - ux * head * 0.5);
    ctx.closePath();
    ctx.fillStyle = 'rgba(140,235,255,0.8)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x0, y0, Math.max(3, drag.radius * this.scale(zoom) * p0.persp), 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(140,235,255,0.9)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.fillStyle = 'rgba(140,235,255,0.22)';
    ctx.fill();

    var v = drag.mag.toFixed(2);
    ctx.font = '11px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(200,240,255,0.85)';
    ctx.fillText('v = ' + v, x1 + 8, y1 - 12);
    ctx.restore();
  };

  /* ----------------------------------------------------------- 2D 그리기 */

  Renderer.prototype.drawTrail = function (body, cam, zoom, fade) {
    var pts = body.trail;
    var n = pts.length / 3;
    if (n < 2) return;
    var ctx = this.ctx;
    var scale = this.scale(zoom);
    var w2sX = this.centerX(), w2sY = this.centerY();
    var cx = cam.x, cy = cam.y;
    var chunks = 14;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (var c = 0; c < chunks; c++) {
      var i0 = Math.floor(n * c / chunks);
      var i1 = Math.min(n - 1, Math.floor(n * (c + 1) / chunks));
      if (i1 - i0 < 1) continue;
      var t = (c + 1) / chunks;               // 1 = 가장 최근
      var alpha = Math.pow(t, 1.7) * 0.9 * fade;
      if (alpha <= 0.005) continue;
      ctx.beginPath();
      var sx = w2sX + (pts[i0 * 3] - cx) * scale;
      var sy = w2sY - (pts[i0 * 3 + 1] - cy) * scale;
      ctx.moveTo(sx, sy);
      for (var k = i0 + 1; k <= i1; k++) {
        sx = w2sX + (pts[k * 3] - cx) * scale;
        sy = w2sY - (pts[k * 3 + 1] - cy) * scale;
        ctx.lineTo(sx, sy);
      }
      ctx.strokeStyle = rgba(body.color, alpha);
      ctx.lineWidth = 0.5 + 1.5 * t;
      ctx.stroke();
    }
  };

  Renderer.prototype.drawFlashes = function (dtReal, cam, zoom) {
    var ctx = this.ctx;
    var scale = this.scale(zoom);
    for (var i = this.flashes.length - 1; i >= 0; i--) {
      var f = this.flashes[i];
      f.age += dtReal;
      var life = f.age / 0.8;
      if (life >= 1) {
        this.flashes.splice(i, 1);
        continue;
      }
      var sx = this.w2sX(f.x, cam, zoom);
      var sy = this.w2sY(f.y, cam, zoom);
      var r = (f.radius * 2 + 0.22 * life) * scale;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(1, r), 0, Math.PI * 2);
      ctx.strokeStyle = rgba(f.color, 0.55 * (1 - life));
      ctx.lineWidth = 2 * (1 - life) + 0.4;
      ctx.stroke();
    }
  };

  Renderer.prototype.drawBody = function (body, cam, zoom, labels) {
    var ctx = this.ctx;
    var scale = this.scale(zoom);
    var sx = this.w2sX(body.x, cam, zoom);
    var sy = this.w2sY(body.y, cam, zoom);
    var r = Math.max(2.2, body.radius * scale);
    var halo = Math.max(r * 5.5, 12);

    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(this.glowSprite(body.color), sx - halo, sy - halo, halo * 2, halo * 2);
    ctx.globalCompositeOperation = 'source-over';

    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fillStyle = body.color;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(sx - r * 0.18, sy - r * 0.18, r * 0.52, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fill();

    if (labels && body.name && r > 3.5) {
      ctx.font = '11px "Helvetica Neue", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = rgba(body.color, 0.62);
      ctx.fillText(body.name, sx, sy - r - 6);
    }
  };

  Renderer.prototype.drawVelocity = function (body, cam, zoom, vScale) {
    var speed = Math.sqrt(body.vx * body.vx + body.vy * body.vy);
    if (speed < 0.02) return;
    var ctx = this.ctx;
    var x0 = this.w2sX(body.x, cam, zoom);
    var y0 = this.w2sY(body.y, cam, zoom);
    var x1 = this.w2sX(body.x + body.vx * vScale, cam, zoom);
    var y1 = this.w2sY(body.y + body.vy * vScale, cam, zoom);
    var dx = x1 - x0, dy = y1 - y0;
    var len = Math.hypot(dx, dy);
    if (len < 1) return;
    if (len > 160) {
      // 화면 밖으로 뻗어나가지 않도록 화살표 길이를 제한
      var k = 160 / len;
      x1 = x0 + dx * k;
      y1 = y0 + dy * k;
      dx = x1 - x0; dy = y1 - y0; len = 160;
    }
    var ux = dx / len, uy = dy / len;

    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.strokeStyle = rgba(body.color, 0.8);
    ctx.lineWidth = 1.4;
    ctx.stroke();

    var head = Math.min(9, len * 0.4);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - ux * head - uy * head * 0.45, y1 - uy * head + ux * head * 0.45);
    ctx.lineTo(x1 - ux * head + uy * head * 0.45, y1 - uy * head - ux * head * 0.45);
    ctx.closePath();
    ctx.fillStyle = rgba(body.color, 0.85);
    ctx.fill();
  };

  Renderer.prototype.drawCom = function (com, cam, zoom) {
    var ctx = this.ctx;
    var sx = this.w2sX(com.x, cam, zoom);
    var sy = this.w2sY(com.y, cam, zoom);
    ctx.save();
    ctx.strokeStyle = 'rgba(160,200,255,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sx - 8, sy); ctx.lineTo(sx + 8, sy);
    ctx.moveTo(sx, sy - 8); ctx.lineTo(sx, sy + 8);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(160,200,255,0.25)';
    ctx.stroke();
    ctx.restore();
  };

  Renderer.prototype.drawDrag = function (drag, cam, zoom) {
    var ctx = this.ctx;
    var x0 = this.w2sX(drag.wx, cam, zoom);
    var y0 = this.w2sY(drag.wy, cam, zoom);
    var x1 = drag.sx, y1 = drag.sy;
    var dx = x1 - x0, dy = y1 - y0;
    var len = Math.hypot(dx, dy);
    if (len < 2) return;

    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = 'rgba(140,235,255,0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.setLineDash([]);

    var ux = dx / len, uy = dy / len;
    var head = 10;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - ux * head - uy * head * 0.5, y1 - uy * head + ux * head * 0.5);
    ctx.lineTo(x1 - ux * head + uy * head * 0.5, y1 - uy * head - ux * head * 0.5);
    ctx.closePath();
    ctx.fillStyle = 'rgba(140,235,255,0.8)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x0, y0, Math.max(3, drag.radius * this.scale(zoom)), 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(140,235,255,0.9)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.fillStyle = 'rgba(140,235,255,0.22)';
    ctx.fill();

    var v = drag.mag.toFixed(2);
    ctx.font = '11px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(200,240,255,0.85)';
    ctx.fillText('v = ' + v, x1 + 8, y1 - 12);
    ctx.restore();
  };

  TB.Renderer = Renderer;
  TB.DEPTH_LAYERS = DEPTH_LAYERS;
})(typeof window !== 'undefined' ? window : globalThis);
