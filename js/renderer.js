/*
 * 삼체 궤도 시뮬레이터 — 렌더러
 * Three-Body Simulator — canvas renderer
 *
 * 2D 캔버스에 별·궤적·속도 벡터·무게중심을 그린다.
 * 무대 좌표계: 물리 y축이 위로 향한다(화면 y는 뒤집어 그린다).
 */
(function (root) {
  'use strict';

  var TB = root.TB || (root.TB = {});
  var rgba = TB.rgba;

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
  };

  Renderer.prototype.setView = function (view) {
    this.view = Math.max(0.05, view);
    this.baseScale = Math.min(this.w, this.h) / (2 * this.view);
  };

  Renderer.prototype.scale = function (zoom) {
    return this.baseScale * (zoom || 1);
  };

  Renderer.prototype.centerX = function () { return this.w / 2; };
  Renderer.prototype.centerY = function () { return this.h / 2 + (this.offsetY || 0); };

  /** 세계 좌표 → 화면 픽셀 */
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

  /* --------------------------------------------------------------- 그리기 */

  Renderer.prototype.addFlash = function (x, y, color, radius) {
    this.flashes.push({ x: x, y: y, color: color, age: 0, radius: radius || 0.05 });
    if (this.flashes.length > 24) this.flashes.shift();
  };

  Renderer.prototype.clear = function () {
    this.flashes.length = 0;
  };

  /**
   * @param {Object} scene
   *  system, cam {x,y,zoom}, dtReal, opts {vectors, labels, com, trailLen, fade, drag}
   */
  Renderer.prototype.render = function (scene) {
    var ctx = this.ctx;
    var system = scene.system;
    var cam = scene.cam || { x: 0, y: 0, zoom: 1 };
    var zoom = cam.zoom || 1;
    var scale = this.scale(zoom);
    var opts = scene.opts || {};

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

  Renderer.prototype.drawTrail = function (body, cam, zoom, fade) {
    var pts = body.trail;
    var n = pts.length / 2;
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
      var sx = w2sX + (pts[i0 * 2] - cx) * scale;
      var sy = w2sY - (pts[i0 * 2 + 1] - cy) * scale;
      ctx.moveTo(sx, sy);
      for (var k = i0 + 1; k <= i1; k++) {
        sx = w2sX + (pts[k * 2] - cx) * scale;
        sy = w2sY - (pts[k * 2 + 1] - cy) * scale;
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
    var scale = this.scale(zoom);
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
})(typeof window !== 'undefined' ? window : globalThis);
