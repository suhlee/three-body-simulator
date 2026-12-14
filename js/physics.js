/*
 * 삼체 궤도 시뮬레이터 — 물리 엔진
 * Three-Body Simulator — physics core
 *
 * 고전 중력 N체 문제를 4차 룽게-쿠타(RK4)로 적분한다.
 * 상태 벡터 y = [x0, y0, vx0, vy0, x1, y1, vx1, vy1, ...]
 *
 * 브라우저에서는 window.TB 로, Node 테스트에서는 globalThis.TB 로 노출된다.
 * (클래식 스크립트: file:// 로 바로 열어도 동작하도록 ES 모듈을 쓰지 않는다.)
 */
(function (root) {
  'use strict';

  var TB = root.TB || (root.TB = {});

  /** 반지름 = K · m^(1/3) (밀도 일정) */
  var RADIUS_K = 0.06;

  function radiusFromMass(m) {
    return RADIUS_K * Math.cbrt(Math.max(m, 1e-12));
  }

  var nextId = 1;

  /**
   * @param {{x:number,y:number,vx?:number,vy?:number,m:number,color?:string,name?:string,role?:string}} spec
   */
  function makeBody(spec) {
    var m = spec.m;
    return {
      id: nextId++,
      x: spec.x,
      y: spec.y,
      vx: spec.vx || 0,
      vy: spec.vy || 0,
      m: m,
      color: spec.color || '#8be9fd',
      name: spec.name || '',
      role: spec.role || 'star',
      radius: radiusFromMass(m),
      trail: [],        // [x0, y0, x1, y1, ...]
      alive: true
    };
  }

  /* ---------------------------------------------------------------- 색 유틸 */

  function hexToRgb(hex) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    if (!isFinite(n)) return [160, 200, 255];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgba(hex, a) {
    var c = hexToRgb(hex);
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
  }

  function blendColor(a, b, t) {
    var ca = hexToRgb(a), cb = hexToRgb(b);
    var r = Math.round(ca[0] + (cb[0] - ca[0]) * t);
    var g = Math.round(ca[1] + (cb[1] - ca[1]) * t);
    var bl = Math.round(ca[2] + (cb[2] - ca[2]) * t);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1);
  }

  /* ------------------------------------------------------------- 적분기 */

  /**
   * dy/dt 를 out 에 기록한다.
   *   dx/dt = v
   *   dv/dt = Σ_j G m_j (r_j - r_i) / (|r|² + ε²)^(3/2)
   */
  function derivative(state, masses, G, eps2, out, n) {
    for (var i = 0; i < n; i++) {
      var i4 = i * 4;
      var xi = state[i4], yi = state[i4 + 1];
      var ax = 0, ay = 0;
      for (var j = 0; j < n; j++) {
        if (j === i) continue;
        var j4 = j * 4;
        var dx = state[j4] - xi;
        var dy = state[j4 + 1] - yi;
        var r2 = dx * dx + dy * dy + eps2;
        var inv = 1 / (r2 * Math.sqrt(r2));      // (r²+ε²)^(-3/2)
        var f = G * masses[j] * inv;
        ax += f * dx;
        ay += f * dy;
      }
      out[i4] = state[i4 + 2];
      out[i4 + 1] = state[i4 + 3];
      out[i4 + 2] = ax;
      out[i4 + 3] = ay;
    }
  }

  /* ------------------------------------------------------------- System */

  function System(opts) {
    opts = opts || {};
    this.G = opts.G != null ? opts.G : 1;
    this.softening = opts.softening != null ? opts.softening : 0.02;
    this.dt = opts.dt || 0.002;
    this.merge = !!opts.merge;
    this.bodies = [];
    this.time = 0;
    this.stepCount = 0;
    this.E0 = null;
    this.merges = [];          // 최근 합체 사건 {t, x, y, mass, color, radius}
    this.mergeTotal = 0;       // 누적 합체 횟수(섬광·HUD용)
    this._n = -1;
    this._alloc(1);
  }

  System.prototype._alloc = function (n) {
    this._n = n;
    this._state = new Float64Array(4 * n);
    this._masses = new Float64Array(n);
    this._k1 = new Float64Array(4 * n);
    this._k2 = new Float64Array(4 * n);
    this._k3 = new Float64Array(4 * n);
    this._k4 = new Float64Array(4 * n);
    this._tmp = new Float64Array(4 * n);
  };

  System.prototype._ensure = function (n) {
    if (this._n !== n) this._alloc(Math.max(n, 1));
  };

  System.prototype.addBody = function (b) {
    if (!b.radius) b.radius = radiusFromMass(b.m);
    if (!b.trail) b.trail = [];
    this.bodies.push(b);
    return b;
  };

  System.prototype.removeBody = function (b) {
    var i = this.bodies.indexOf(b);
    if (i >= 0) this.bodies.splice(i, 1);
    b.alive = false;
  };

  System.prototype.clearTrails = function () {
    for (var i = 0; i < this.bodies.length; i++) this.bodies[i].trail.length = 0;
  };

  /** RK4 한 스텝 */
  System.prototype.step = function (h) {
    var bodies = this.bodies;
    var n = bodies.length;
    if (n === 0) return;
    h = h || this.dt;
    this._ensure(n);

    var s = this._state, m = this._masses;
    var i, i4;
    for (i = 0; i < n; i++) {
      i4 = i * 4;
      var b = bodies[i];
      s[i4] = b.x; s[i4 + 1] = b.y;
      s[i4 + 2] = b.vx; s[i4 + 3] = b.vy;
      m[i] = b.m;
    }

    var G = this.G;
    var eps2 = this.softening * this.softening;
    var len = 4 * n;
    var k1 = this._k1, k2 = this._k2, k3 = this._k3, k4 = this._k4, tmp = this._tmp;

    derivative(s, m, G, eps2, k1, n);
    for (i = 0; i < len; i++) tmp[i] = s[i] + 0.5 * h * k1[i];
    derivative(tmp, m, G, eps2, k2, n);
    for (i = 0; i < len; i++) tmp[i] = s[i] + 0.5 * h * k2[i];
    derivative(tmp, m, G, eps2, k3, n);
    for (i = 0; i < len; i++) tmp[i] = s[i] + h * k3[i];
    derivative(tmp, m, G, eps2, k4, n);

    var sixth = h / 6;
    for (i = 0; i < len; i++) {
      s[i] += sixth * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
    }

    for (i = 0; i < n; i++) {
      i4 = i * 4;
      var body = bodies[i];
      body.x = s[i4]; body.y = s[i4 + 1];
      body.vx = s[i4 + 2]; body.vy = s[i4 + 3];
    }

    this.time += h;
    this.stepCount++;

    if (this.merge) this._resolveMerges();
  };

  /** dt 간격으로 총 dtTotal 만큼 진행 (근접 통과 구간은 스텝을 줄인다) */
  System.prototype.advance = function (dtTotal, maxSteps) {
    maxSteps = maxSteps || 2000;
    var remain = dtTotal, steps = 0, h;
    while (remain > 1e-9 && steps < maxSteps) {
      h = Math.min(this.nextDt(), remain);
      this.step(h);
      remain -= h;
      steps++;
    }
    return steps;
  };

  /**
   * 근접 통과에서 RK4가 놓치지 않도록 안전한 스텝을 고른다.
   * 두 천체의 동역학적 시간 τ = √(r³ / G(m₁+m₂)) 의 일정 비율을 상한으로.
   */
  System.prototype.nextDt = function () {
    var b = this.bodies, n = b.length;
    var h = this.dt;
    if (n < 2) return h;
    var G = this.G > 0 ? this.G : 1;
    var floor = this.dt / 40;
    for (var i = 0; i < n; i++) {
      var bi = b[i];
      for (var j = i + 1; j < n; j++) {
        var bj = b[j];
        var dx = bj.x - bi.x, dy = bj.y - bi.y;
        var r = Math.sqrt(dx * dx + dy * dy);
        if (r < 1e-5) r = 1e-5;
        var m = bi.m + bj.m;
        if (m <= 0) continue;
        var cand = Math.sqrt((r * r * r) / (G * m)) * 0.02;
        if (cand < h) h = cand;
      }
    }
    return h < floor ? floor : h;
  };

  /* --------------------------------------------------------------- 합체 */

  System.prototype._resolveMerges = function () {
    var bodies = this.bodies;
    var again = true;
    var guard = 0;
    while (again && guard++ < 64) {
      again = false;
      for (var i = 0; i < bodies.length && !again; i++) {
        for (var j = i + 1; j < bodies.length; j++) {
          var a = bodies[i], b = bodies[j];
          var dx = b.x - a.x, dy = b.y - a.y;
          var touch = (a.radius + b.radius) * 0.92;
          if (dx * dx + dy * dy <= touch * touch) {
            this._mergePair(a, b);
            again = true;
            break;
          }
        }
      }
    }
  };

  System.prototype._mergePair = function (a, b) {
    var M = a.m + b.m;
    var keep = a.m >= b.m ? a : b;
    var gone = keep === a ? b : a;

    var px = a.m * a.vx + b.m * b.vx;
    var py = a.m * a.vy + b.m * b.vy;
    keep.x = (a.m * a.x + b.m * b.x) / M;
    keep.y = (a.m * a.y + b.m * b.y) / M;
    keep.vx = px / M;
    keep.vy = py / M;
    keep.m = M;
    keep.radius = radiusFromMass(M);
    keep.color = blendColor(keep.color, gone.color, gone.m / M);
    keep.trail.length = 0;

    this.merges.push({
      t: this.time,
      x: keep.x,
      y: keep.y,
      mass: M,
      radius: keep.radius,
      color: keep.color
    });
    if (this.merges.length > 32) this.merges.shift();
    this.mergeTotal++;

    this.removeBody(gone);

    // 합체는 비탄성 충돌이라 역학적 에너지가 줄어든다(상호 위치에너지가 내부 에너지로).
    // 그래서 에너지 기준선을 합체 직후로 다시 잡아, HUD에는 적분 오차만 남긴다.
    if (this.E0 != null) this.E0 = this.energy().total;
    return keep;
  };

  /* --------------------------------------------------------------- 측정 */

  System.prototype.energy = function () {
    var bodies = this.bodies, n = bodies.length;
    var ke = 0, pe = 0, i, j;
    var eps = this.softening;
    for (i = 0; i < n; i++) {
      var b = bodies[i];
      ke += 0.5 * b.m * (b.vx * b.vx + b.vy * b.vy);
      for (j = i + 1; j < n; j++) {
        var c = bodies[j];
        var dx = c.x - b.x, dy = c.y - b.y;
        var r = Math.sqrt(dx * dx + dy * dy + eps * eps);
        pe -= this.G * b.m * c.m / r;
      }
    }
    return { ke: ke, pe: pe, total: ke + pe };
  };

  System.prototype.momentum = function () {
    var px = 0, py = 0;
    for (var i = 0; i < this.bodies.length; i++) {
      px += this.bodies[i].m * this.bodies[i].vx;
      py += this.bodies[i].m * this.bodies[i].vy;
    }
    return { x: px, y: py };
  };

  System.prototype.centerOfMass = function () {
    var M = 0, x = 0, y = 0;
    for (var i = 0; i < this.bodies.length; i++) {
      var b = this.bodies[i];
      M += b.m; x += b.m * b.x; y += b.m * b.y;
    }
    if (M === 0) return { x: 0, y: 0 };
    return { x: x / M, y: y / M };
  };

  /** 표면 사이 최소 간격(중심거리 기준) */
  System.prototype.minSeparation = function () {
    var bodies = this.bodies, best = Infinity;
    for (var i = 0; i < bodies.length; i++) {
      for (var j = i + 1; j < bodies.length; j++) {
        var a = bodies[i], b = bodies[j];
        var dx = b.x - a.x, dy = b.y - a.y;
        var d = Math.sqrt(dx * dx + dy * dy) - (a.radius + b.radius);
        if (d < best) best = d;
      }
    }
    return best === Infinity ? 0 : best;
  };

  System.prototype.maxSpeed = function () {
    var v = 0;
    for (var i = 0; i < this.bodies.length; i++) {
      var b = this.bodies[i];
      var s = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      if (s > v) v = s;
    }
    return v;
  };

  /** HUD 용 묶음 통계 */
  System.prototype.stats = function () {
    var e = this.energy();
    var drift = 0;
    if (this.E0 != null && Math.abs(this.E0) > 1e-12) {
      drift = (e.total - this.E0) / Math.abs(this.E0);
    }
    return {
      time: this.time,
      ke: e.ke,
      pe: e.pe,
      total: e.total,
      drift: drift,
      minDist: this.minSeparation(),
      count: this.bodies.length,
      maxSpeed: this.maxSpeed(),
      com: this.centerOfMass()
    };
  };

  System.prototype.isFinite = function () {
    for (var i = 0; i < this.bodies.length; i++) {
      var b = this.bodies[i];
      if (!isFinite(b.x) || !isFinite(b.y) || !isFinite(b.vx) || !isFinite(b.vy)) return false;
    }
    return true;
  };

  TB.System = System;
  TB.makeBody = makeBody;
  TB.radiusFromMass = radiusFromMass;
  TB.rgba = rgba;
  TB.blendColor = blendColor;
  TB.RADIUS_K = RADIUS_K;
})(typeof window !== 'undefined' ? window : globalThis);
