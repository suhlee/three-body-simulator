/*
 * 삼체 궤도 시뮬레이터 — 프리셋
 * Three-Body Simulator — preset initial conditions
 *
 * 좌표계: G = 1, 질량 1 ≈ 태양 질량, 길이 1 ≈ 임의 단위(화면 스케일은 view 로 맞춘다).
 * 각 프리셋은 자체 dt(적분 간격)와 softening 을 가진다 — 근접 통과가 잦은 계일수록 작게.
 *
 * 모든 프리셋의 기본형은 평면(z = vz = 0) 문제다. 3D 보기에서는 lift3D() 가
 * 같은 초기 조건을 z 방향으로 기울이고 살짝 흔들어 입체 궤도로 만든다.
 */
(function (root) {
  'use strict';

  var TB = root.TB || (root.TB = {});
  var TAU = Math.PI * 2;

  function body(x, y, vx, vy, m, color, name, role, z, vz) {
    return {
      x: x, y: y, z: z || 0,
      vx: vx, vy: vy, vz: vz || 0,
      m: m, color: color, name: name || '', role: role || 'star'
    };
  }

  /** 무게중심을 원점·정지 상태로 옮긴다(카메라 추적이 흔들리지 않도록). */
  function recenter(list) {
    var M = 0, cx = 0, cy = 0, px = 0, py = 0, pz = 0, i, b;
    for (i = 0; i < list.length; i++) {
      b = list[i];
      M += b.m; cx += b.m * b.x; cy += b.m * b.y;
      px += b.m * b.vx; py += b.m * b.vy; pz += b.m * (b.vz || 0);
    }
    if (M <= 0) return list;
    cx /= M; cy /= M; px /= M; py /= M; pz /= M;
    for (i = 0; i < list.length; i++) {
      b = list[i];
      b.x -= cx; b.y -= cy;
      b.vx -= px; b.vy -= py;
      // 3D 성분은 평면 프리셋에서 0 이므로 결과도 그대로 0 이다
      b.vz = (b.vz || 0) - pz;
    }
    return list;
  }

  /** 무게중심·총운동량을 3차원에서 0 으로 맞춘다 */
  function recenter3(list) {
    var M = 0, cx = 0, cy = 0, cz = 0, px = 0, py = 0, pz = 0, i, b;
    for (i = 0; i < list.length; i++) {
      b = list[i];
      M += b.m;
      cx += b.m * b.x; cy += b.m * b.y; cz += b.m * (b.z || 0);
      px += b.m * b.vx; py += b.m * b.vy; pz += b.m * (b.vz || 0);
    }
    if (M <= 0) return list;
    cx /= M; cy /= M; cz /= M; px /= M; py /= M; pz /= M;
    for (i = 0; i < list.length; i++) {
      b = list[i];
      b.x -= cx; b.y -= cy; b.z = (b.z || 0) - cz;
      b.vx -= px; b.vy -= py; b.vz = (b.vz || 0) - pz;
    }
    return list;
  }

  /** 결정론적 난수(프리셋 재현용) */
  function seeded(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  /** 문자열 → 안정된 32비트 시드 */
  function hashSeed(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 16777619) >>> 0;
    }
    return h >>> 0;
  }

  /* ------------------------------------------------------------ 8자 궤도 */
  /* Chenciner–Montgomery (2000). G = 1, m = 1, 주기 T ≈ 6.3259 */
  function figureEight() {
    var x = 0.97000436, y = -0.24308753;
    var vx = 0.4662036850, vy = 0.4323657300;
    return recenter([
      body(x, y, vx, vy, 1, '#6ee7ff', 'A'),
      body(-x, -y, vx, vy, 1, '#ff9ad5', 'B'),
      body(0, 0, -2 * vx, -2 * vy, 1, '#ffe066', 'C')
    ]);
  }

  /* -------------------------------------------------------- 라그랑주 삼각형 */
  /* 세 질량이 같은 별이 정삼각형을 유지하며 함께 회전. v = √(G m / (√3 R)) */
  function lagrange() {
    var R = 1.0, m = 1.0, G = 1;
    var v = Math.sqrt(G * m / (Math.sqrt(3) * R));
    var w = v / R;
    var colors = ['#9d7bff', '#4ade80', '#f472b6'];
    var out = [];
    for (var k = 0; k < 3; k++) {
      var th = Math.PI / 2 + k * TAU / 3;
      var px = R * Math.cos(th), py = R * Math.sin(th);
      out.push(body(px, py, -w * py, w * px, m, colors[k], 'ABCD'[k]));
    }
    return recenter(out);
  }

  /* ------------------------------------------------------ 피타고라스 3-4-5 */
  /* Burrau(1913): 질량 3·4·5, 3-4-5 직각삼각형, 정지 상태에서 출발.
     혼돈을 거쳐 한 쌍의 쌍성과 탈출체로 갈라진다. */
  function pythagorean() {
    return recenter([
      body(1, 3, 0, 0, 3, '#ff8a5c', '3'),
      body(-2, -1, 0, 0, 4, '#5eb0ff', '4'),
      body(1, -1, 0, 0, 5, '#b0ff8a', '5')
    ]);
  }

  /* ------------------------------------------------------- 삼체 · 혼돈 시대 */
  /* 삼체의 세계: Chenciner–Montgomery 8자 해를 2% 어긋나게 시작한 세 태양과,
     그중 첫 번째 태양을 도는 작은 행성. 세 태양이 서로를 스치며 흔들리고,
     다른 태양이 다가올 때마다 행성 궤도가 흔들린다(안정 시대 ↔ 혼돈 시대). */
  function trisolaris() {
    var x = 0.97000436, y = -0.24308753;
    var vx = 0.4662036850, vy = 0.4323657300;
    var p = 0.02;
    var s1 = body(x, y, vx * (1 + p), vy * (1 - p), 1, '#ffd166', '태양 1');
    var s2 = body(-x, -y, vx, vy, 1, '#ff6b6b', '태양 2');
    var s3 = body(0, 0, -2 * vx, -2 * vy, 1, '#ffb4e6', '태양 3');
    var rpl = 0.17;
    var vp = Math.sqrt(s1.m / rpl);
    var planet = body(s1.x, s1.y + rpl, s1.vx + vp, s1.vy, 1e-6, '#8bffb0', '행성', 'planet');
    return recenter([s1, s2, s3, planet]);
  }

  /* ------------------------------------------------------- 태양–지구–달 */
  /* 위계적 3체: 지구가 태양을, 달이 지구를 돈다. 질량비는 화면용으로 과장. */
  function solar() {
    var Ms = 1, Me = 0.003, Mm = 0.00005;
    var rE = 1.0, rM = 0.048;
    var vE = Math.sqrt(Ms / rE);
    var vM = Math.sqrt(Me / rM);
    return recenter([
      body(0, 0, 0, 0, Ms, '#ffcc33', '태양'),
      body(rE, 0, 0, vE, Me, '#4fa8ff', '지구', 'planet'),
      body(rE + rM, 0, 0, vE + vM, Mm, '#cfd8e3', '달', 'moon')
    ]);
  }

  /* --------------------------------------------------------- 무작위 성단 */
  /* 평면 원반 성단. 3D 보기에서는 lift3D 가 두께를 크게 주어 입체 성단이 된다. */
  function cluster() {
    var rnd = seeded(20261214);
    var palette = ['#6ee7ff', '#ff9ad5', '#ffe066', '#9d7bff', '#4ade80', '#ff8a5c', '#5eb0ff', '#ff6b6b'];
    var out = [];
    for (var i = 0; i < 8; i++) {
      var r = 0.45 + 0.95 * Math.sqrt(rnd());
      var th = rnd() * TAU;
      var v = Math.sqrt(3.0 / r) * (0.55 + 0.35 * rnd());
      var px = r * Math.cos(th), py = r * Math.sin(th);
      out.push(body(px, py, -v * Math.sin(th), v * Math.cos(th), 0.4 + 1.1 * rnd(), palette[i], ''));
    }
    return recenter(out);
  }

  /* ------------------------------------------------------- 3D 로 들어올리기 */

  /**
   * 평면 초기 조건을 입체 궤도로 옮긴다.
   *  1) x축 둘레로 tilt 만큼 기울인다(궤도면이 화면 평면에서 비켜선다)
   *  2) 천체마다 결정론적 z·vz 잡음을 준다(진짜 3D 궤도 → 깊이 정렬이 살아난다)
   *  3) 무게중심·총운동량을 3D 에서 0 으로 다시 맞춘다
   *
   * @param {Array}  specs  평면 초기 조건
   * @param {{tilt?:number, depth?:number, seed?:number}} opts
   */
  function lift3D(specs, opts) {
    opts = opts || {};
    var tilt = opts.tilt == null ? 0.36 : opts.tilt;
    var depth = opts.depth == null ? 0.13 : opts.depth;
    var rnd = seeded(opts.seed == null ? 20261214 : opts.seed);
    var ct = Math.cos(tilt), st = Math.sin(tilt);

    var R = 0, V = 0, i, s;
    for (i = 0; i < specs.length; i++) {
      s = specs[i];
      R = Math.max(R, Math.hypot(s.x, s.y));
      V = Math.max(V, Math.hypot(s.vx || 0, s.vy || 0));
    }
    if (!R) R = 1;
    if (!V) V = 1;

    var out = [];
    for (i = 0; i < specs.length; i++) {
      s = specs[i];
      var jz = (rnd() - 0.5) * 2 * depth * R;
      var jvz = (rnd() - 0.5) * 2 * depth * V;
      out.push({
        x: s.x,
        y: s.y * ct,
        z: s.y * st + jz,
        vx: s.vx || 0,
        vy: (s.vy || 0) * ct,
        vz: (s.vy || 0) * st + jvz,
        m: s.m,
        color: s.color,
        name: s.name || '',
        role: s.role || 'star'
      });
    }
    return recenter3(out);
  }

  var presets = [
    {
      id: 'figure8',
      name: '8자 안정 궤도',
      nameEn: 'Figure-8',
      tag: '주기 궤도',
      summary: '세 별이 하나의 8자 곡선을 함께 그리며 영원히 반복합니다.',
      detail: 'Chenciner와 Montgomery가 2000년에 존재를 증명한 주기해입니다. 질량이 같은 세 별이 같은 8자 경로를 따라가며, 약 6.33 시간 단위마다 처음 자리로 정확히 돌아옵니다. 완벽하게 대칭인 계라 잡음이 없으면 영원히 반복됩니다.',
      note: 'RK4와 작은 스텝 덕분에 100주기를 돌아도 8자 모양이 무너지지 않습니다. 별 하나를 살짝 건드리면 곧바로 혼돈으로 무너지는 모습도 볼 수 있습니다.',
      dt: 0.0015,
      softening: 0.008,
      timeScale: 1.2,
      view: 1.6,
      era: false,
      merge: false,
      tilt3d: 0.42,
      depth3d: 0.10,
      build: figureEight
    },
    {
      id: 'trisolaris',
      name: '삼체 · 혼돈 시대',
      nameEn: 'Trisolaris',
      tag: '소설 삼체',
      summary: '세 태양 아래의 행성. 안정 시대와 혼돈 시대가 번갈아 찾아옵니다.',
      detail: '질량이 같은 세 태양이 8자에 가까운 궤도를 함께 그리며 서로를 스칩니다. 작은 행성은 그중 한 태양을 가까이에서 돌고 있는데, 다른 태양이 다가오면 조석력이 커져 궤도가 흔들립니다. 오른쪽 위 표시가 지금이 어느 시대인지, 다른 태양이 얼마나 가까운지 알려줍니다.',
      note: '8자 궤도는 원래 완벽한 주기해이지만, 2% 어긋나게 시작해 세 태양이 조금씩 흔들립니다. 행성을 탭해 추적하면 태양이 스쳐 갈 때 궤도가 늘어나는 모습이 보입니다.',
      dt: 0.0015,
      softening: 0.006,
      timeScale: 1.2,
      view: 1.9,
      era: true,
      merge: false,
      tilt3d: 0.5,
      depth3d: 0.17,
      build: trisolaris
    },
    {
      id: 'lagrange',
      name: '라그랑주 삼각형',
      nameEn: 'Lagrange Equilateral',
      tag: '해석해',
      summary: '정삼각형을 유지한 채 함께 회전하는 세 별.',
      detail: '같은 질량의 세 천체가 정삼각형 꼭짓점에 놓이면, 각 천체에 작용하는 두 중력의 합이 정확히 중심을 향합니다. 그래서 모양을 유지한 채 별자리처럼 함께 돕니다. 태양–목성의 L4·L5 점에 소행성이 모이는 것과 같은 원리입니다.',
      note: '아주 느린 속도로 회전합니다. 시간 배율을 올리면 삼각형이 도는 모습이 잘 보입니다.',
      dt: 0.002,
      softening: 0.01,
      timeScale: 2.0,
      view: 1.5,
      era: false,
      merge: false,
      tilt3d: 0.55,
      depth3d: 0.08,
      build: lagrange
    },
    {
      id: 'pythagorean',
      name: '피타고라스 삼체',
      nameEn: 'Pythagorean 3-4-5',
      tag: '혼돈 · 방출',
      summary: '정지 상태에서 시작해 쌍성과 탈출체로 갈라지는 고전 혼돈 문제.',
      detail: '1913년 Burrau가 제시한 문제로, 질량 3·4·5인 세 천체가 3-4-5 직각삼각형에 정지해 있습니다. 중력만으로 출발해 몇 차례 근접 통과를 거친 뒤, 두 천체는 쌍성으로 묶이고 나머지 하나는 계 밖으로 내던져집니다.',
      note: '근접 통과 때마다 속도가 크게 튀므로 dt를 작게 잡았습니다. 점프 버튼으로 한 스텝씩 보면 에너지가 얼마나 정확히 보존되는지 확인할 수 있습니다.',
      dt: 0.0004,
      softening: 0.004,
      timeScale: 1.0,
      view: 2.6,
      era: false,
      merge: false,
      tilt3d: 0.34,
      depth3d: 0.14,
      build: pythagorean
    },
    {
      id: 'solar',
      name: '태양–지구–달',
      nameEn: 'Hierarchical',
      tag: '위계 구조',
      summary: '태양을 도는 지구, 그 지구를 다시 도는 달.',
      detail: '규모가 다른 두 궤도가 겹쳐 있는 위계적 3체계입니다. 달은 지구를 도는 동시에 태양 주위를 함께 돕니다. 실제 질량비는 너무 극단적이라 화면용으로 과장했지만, 중력의 구조는 실제와 같습니다.',
      note: '달의 궤적은 지구를 따라 흔들리는 사이클로이드 모양이 됩니다. 궤적 길이를 길게 두고 지구를 추적해 보세요.',
      dt: 0.001,
      softening: 0.006,
      timeScale: 1.6,
      view: 1.3,
      era: false,
      merge: false,
      tilt3d: 0.4,
      depth3d: 0.10,
      build: solar
    },
    {
      id: 'cluster',
      name: '무작위 성단',
      nameEn: 'Random Cluster',
      tag: '자유 실험',
      summary: '여덟 개의 별이 뒤엉켜 합체하고 튕겨 나가는 난장판.',
      detail: '반지름 1.4 안에 여덟 천체를 무작위로 흩뿌리고 회전 속도를 준 계입니다. 중력 붕괴, 근접 산란, 합체가 연달아 일어나며 몇 개의 쌍성만 남습니다. 같은 난수 시드를 써서 언제 열어도 같은 초기 조건으로 시작합니다.',
      note: '충돌·합체를 켜고 시간 배율을 3배로 올려 보세요. 별이 삼켜질 때 질량이 합쳐지고 색이 섞입니다.',
      dt: 0.0008,
      softening: 0.015,
      timeScale: 1.4,
      view: 2.2,
      era: false,
      merge: true,
      tilt3d: 0.62,
      depth3d: 0.34,
      build: cluster
    }
  ];

  var byId = {};
  for (var i = 0; i < presets.length; i++) byId[presets[i].id] = presets[i];

  /**
   * 프리셋의 3D 초기 조건.
   * 프리셋이 직접 build3d 를 주면 그것을, 아니면 build() 를 lift3D 로 들어올린다.
   */
  function build3D(p) {
    if (p.build3d) return p.build3d();
    return lift3D(p.build(), {
      tilt: p.tilt3d,
      depth: p.depth3d,
      seed: hashSeed(p.id)
    });
  }

  TB.presets = presets;
  TB.presetById = byId;
  TB.presetDefaults = { dt: 0.0015, softening: 0.01, timeScale: 1.2, view: 2.0 };
  TB.lift3D = lift3D;
  TB.build3D = build3D;
  TB.recenter3 = recenter3;
  TB.hashSeed = hashSeed;
  TB.seeded = seeded;
})(typeof window !== 'undefined' ? window : globalThis);
