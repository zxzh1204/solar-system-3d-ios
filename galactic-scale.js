/* 银河尺度层 · 立体银河系 —— 太阳系「长在」猎户支臂里，缩放连续过渡到银河全景。
 *
 * 与 v3 的差别：v3 用的是 NASA 俯视照片贴在一张 20.9 万光年的平面「卡片」上，
 * 只能俯视、侧面看是一条线、放大到中距还会露出矩形边缘。v5 改为**三维粒子模型**：
 *   银盘（薄盘 + 厚盘）、核球、棒、四条对数螺旋臂、猎户支臂、HII 亮结，
 * 每个粒子带真实的三维位置（含盘厚），因此从任何角度看都是立体星系。
 *
 * 几何依据（可溯源）：
 *   · 太阳距银心 26,700 光年（GRAVITY/ Gaia 2021 综合值，8.2 kpc）
 *   · 银盘恒星半径 ≈ 50,000 光年；薄盘标高 ≈ 1,000 光年；厚盘 ≈ 3,000 光年
 *   · 银心棒半长 ≈ 12,000–13,000 光年，与太阳—银心连线成 25°–30°
 *   · 四条主旋臂：盾牌-半人马、人马-船底、矩尺、英仙；太阳在 Orion Spur（猎户支臂）
 *   · 旋臂俯仰角 ≈ 12°–13°（对数螺旋 r = r0·exp(θ·tan p)）
 * 1 光年 = 63,241 AU；场景单位 = 1 AU（与太阳系完全同一坐标系，太阳位于原点）。
 */
(function () {
  'use strict';

  var LY = 63241.0;                     // 1 光年 = 63241 AU
  var SUN_R = 26700;                    // 太阳距银心（ly）
  var Z0 = SUN_R * LY;                  // 银心的世界坐标 z = -Z0
  var R_DISK = 50000;                   // 银盘恒星半径（ly）
  var R_BAR = 12500;                    // 棒半长（ly）
  var R_BULGE = 6500;                   // 核球半径（ly）
  var H_THIN = 620;                     // 薄盘标高（ly，1σ）
  var H_THICK = 2600;                   // 厚盘标高（ly）
  var PITCH = 19.5 * Math.PI / 180;     // 旋臂俯仰角
  var ARM_R0 = 9000;                    // 旋臂起点半径
  var ARM_TH0 = [96, 6, 186, 276];     // 四条臂在 r0 处的相位（度），见文件头推导

  var THREE = null, scene = null, camera = null, controls = null;
  var group = null, pts = null, mat = null, sunGlow = null, coreGlow = null, diskGlow = null;
  var nearStars = null, localStars = null;
  var labels = [];
  var enabled = true, ready = false;
  var T = 0;                            // 0 = 太阳系视角, 1 = 银河全景
  var D_NEAR = 2.0e4, D_FAR = 9.5e9;    // 过渡起止相机距离（AU）
  var NEED_FAR = 6.0e9;                 // 远平面下限：必须容下银盘（半径 3.16e9 AU）
  var D2R = Math.PI / 180;

  /* 太阳邻域 16 颗恒星：J2000 赤经赤纬 + 真实距离（光年） */
  var NEARBY = [
    ['半人马座 α', 4.37, 219.90, -60.83, '离太阳最近的恒星系统'],
    ['巴纳德星', 5.96, 269.45, 4.69, '红矮星，自行最快'],
    ['沃尔夫 359', 7.86, 164.12, 7.01, '极暗红矮星'],
    ['拉兰德 21185', 8.31, 165.83, 35.97, ''],
    ['天狼星', 8.60, 101.29, -16.72, '全天最亮恒星，双星'],
    ['罗斯 154', 9.69, 280.90, -48.23, ''],
    ['罗斯 248', 10.32, 355.24, 44.06, ''],
    ['天苑四', 10.49, 53.23, -9.46, '带尘埃盘的类太阳恒星'],
    ['拉卡伊 9352', 10.74, 345.47, -35.85, ''],
    ['罗斯 128', 11.01, 176.94, 0.80, ''],
    ['天鹅座 61', 11.40, 316.72, 38.34, '双星，肉眼可见'],
    ['南河三', 11.46, 114.83, 5.23, '小犬座 α'],
    ['印第安座 ε', 11.87, 330.80, -56.79, ''],
    ['天仓五', 11.90, 26.02, -15.94, '鲸鱼座 τ，类太阳'],
    ['格利泽 1061', 11.99, 53.10, -49.51, '含宜居带行星'],
    ['鲁坦星', 12.36, 110.80, 5.20, '']
  ];

  /* ---------- 小工具 ---------- */
  function el(tag, css, html) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function smooth(a, b, x) {
    var t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }
  /* 确定性随机：每次打开星图完全一致，避免「旋臂形状每次都不一样」 */
  function mulberry(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function gauss(rnd) {
    var u = Math.max(1e-9, rnd()), v = rnd();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * v);
  }
  function eqToVec(distLy, raDeg, decDeg) {
    var ra = raDeg * D2R, dec = decDeg * D2R;
    var d = distLy * LY;
    var cd = Math.cos(dec);
    return new THREE.Vector3(
      d * cd * Math.cos(ra),
      d * Math.sin(dec),
      -d * cd * Math.sin(ra)
    );
  }

  /* 圆形软点贴图：PointsMaterial 默认是方块，放大后是一片小方格 */
  function dotTexture() {
    var c = document.createElement('canvas');
    c.width = c.height = 64;
    var g = c.getContext('2d');
    var gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.35, 'rgba(255,255,255,0.85)');
    gr.addColorStop(0.72, 'rgba(255,255,255,0.22)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    var t = new THREE.CanvasTexture(c);
    return t;
  }
  function glowSprite(color, size) {
    var c = document.createElement('canvas');
    c.width = c.height = 256;
    var g = c.getContext('2d');
    var gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, color);
    gr.addColorStop(0.16, color.replace(/[\d.]+\)$/, '0.62)'));
    gr.addColorStop(0.42, color.replace(/[\d.]+\)$/, '0.20)'));
    gr.addColorStop(0.72, color.replace(/[\d.]+\)$/, '0.05)'));
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 256);
    var tex = new THREE.CanvasTexture(c);
    var m = new THREE.SpriteMaterial({
      map: tex, transparent: true, depthWrite: false, depthTest: true,
      blending: THREE.AdditiveBlending
    });
    var sp = new THREE.Sprite(m);
    sp.scale.set(size, size, 1);
    return sp;
  }
  /* 银盘弥散光贴图：指数衰减的径向渐变 + 极低幅噪声，
   * 避免「完美同心圆」的塑料感。整张图边缘归零，因此不会露出矩形边界。 */
  function hazeTexture() {
    var N = 512;
    var c = document.createElement('canvas');
    c.width = c.height = N;
    var g = c.getContext('2d');
    var gr = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
    gr.addColorStop(0.00, 'rgba(255,246,222,1.00)');
    gr.addColorStop(0.075, 'rgba(255,226,178,0.80)');
    gr.addColorStop(0.19, 'rgba(226,232,255,0.52)');
    gr.addColorStop(0.36, 'rgba(190,210,255,0.34)');
    gr.addColorStop(0.56, 'rgba(158,188,250,0.19)');
    gr.addColorStop(0.78, 'rgba(130,160,230,0.06)');
    gr.addColorStop(1.00, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, N, N);
    try {
      var im = g.getImageData(0, 0, N, N), d = im.data, rnd = mulberry(777);
      for (var i = 0; i < d.length; i += 4) {
        var k = 0.90 + 0.20 * rnd();
        d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
      }
      g.putImageData(im, 0, 0);
    } catch (e) { /* 无 getImageData 权限时退回平滑渐变 */ }
    var t = new THREE.CanvasTexture(c);
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    return t;
  }

  function makeLabel(text, sub) {
    var d = el('div',
      'position:fixed;pointer-events:none;transform:translate(-50%,-50%);' +
      'font:600 11px/1.35 system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;' +
      'color:#cfe4ff;text-shadow:0 0 6px #000,0 0 14px #000;letter-spacing:.4px;' +
      'white-space:nowrap;display:none;z-index:6;text-align:center');
    d.innerHTML = text + (sub ? '<div style="font-size:9px;font-weight:400;color:#8fa8c8;margin-top:1px">' +
      sub + '</div>' : '');
    document.body.appendChild(d);
    labels.push(d);
    return d;
  }

  /* ---------- 三维银河系：粒子生成 ----------
   * 银河系坐标系：银心在原点，银盘 = XZ 平面，+Y 为银河北极。
   * 太阳在 galactocentric (r = SUN_R, θ = 90°) 处，换算到世界坐标即原点。
   */
  var pos = [], col = [], mul = [];
  function push(x, y, z, c, m) {
    // 银河坐标（ly）→ 世界坐标（AU）：先换算单位，再平移使太阳落到原点
    pos.push(x * LY, y * LY, z * LY - Z0);
    col.push(c[0], c[1], c[2]);
    mul.push(m);
  }
  function mixc(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  var C_BULGE = [1.00, 0.90, 0.72];
  var C_BULGE_HOT = [1.00, 0.97, 0.86];
  var C_BAR = [1.00, 0.87, 0.66];
  var C_ARM_YOUNG = [0.60, 0.76, 1.00];
  var C_ARM_OLD = [1.00, 0.86, 0.70];
  var C_HII = [1.00, 0.55, 0.72];
  var C_DISK = [0.80, 0.86, 0.98];
  var C_THICK = [1.00, 0.84, 0.66];

  function buildPoints() {
    var rnd = mulberry(20261107);

    /* 1) 核球：扁球，中心最亮 */
    var NB = 34000;
    for (var i = 0; i < NB; i++) {
      var u = rnd();
      var r = R_BULGE * Math.pow(u, 0.52);
      var th = rnd() * 6.283185307, ph = Math.acos(2 * rnd() - 1);
      var rr = r * (0.85 + 0.15 * rnd());
      // 扁率 0.62：核球沿银极方向压扁
      var x = rr * Math.sin(ph) * Math.cos(th);
      var z = rr * Math.sin(ph) * Math.sin(th);
      var y = rr * Math.cos(ph) * 0.62;
      var t = Math.min(1, Math.hypot(x, y, z) / R_BULGE);
      var c = mixc(C_BULGE_HOT, C_BULGE, t);
      push(x, y, z, c, 0.5 + 0.34 * rnd());
    }

    /* 2) 银心棒：与太阳—银心连线约 27°，半长 12,500 ly */
    var NBAR = 22000, PHI_BAR = 63 * D2R;
    for (i = 0; i < NBAR; i++) {
      var s = Math.max(-1, Math.min(1, gauss(rnd) * 0.55));
      var along = s * R_BAR;
      var perp = gauss(rnd) * 1750;
      var yb = gauss(rnd) * 900;
      var bx = along * Math.cos(PHI_BAR) - perp * Math.sin(PHI_BAR);
      var bz = along * Math.sin(PHI_BAR) + perp * Math.cos(PHI_BAR);
      var fade = 1 - 0.45 * Math.abs(s);
      push(bx, yb, bz, mixc(C_BAR, C_BULGE_HOT, 1 - fade), 0.7 * fade + 0.3);
    }

    /* 3) 四条对数螺旋臂 + 猎户支臂 */
    var armTh = ARM_TH0.map(function (d) { return d * D2R; });
    var NA = 262000;
    for (i = 0; i < NA; i++) {
      var arm = i % 4;
      // 半径分布：外盘更宽、密度按面积补偿
      var ra = ARM_R0 + (R_DISK - ARM_R0) * Math.pow(rnd(), 0.62);
      var thRidge = armTh[arm] + Math.log(ra / ARM_R0) / Math.tan(PITCH);
      // 双成分：75% 贴着臂脊（细亮），25% 弥散到臂外（宽）——
      // 单靠一种散度，要么是一根「串珠」，要么糊成一团没有旋臂结构。
      var tight = rnd() < 0.75;
      var thA = thRidge + gauss(rnd) * (tight ? 0.048 : 0.195);
      var rad = ra + gauss(rnd) * (tight ? 280 : (1100 + ra * 0.085));
      var hh = H_THIN * (1 + 0.55 * ra / R_DISK) * gauss(rnd);
      /* 尘埃带：沿旋臂内缘（凹侧）挖出一道窄缝——不是把几个点染黑，
       * 而是真的少一批粒子，让后面的弥散盘透出来，形成连续的暗带。 */
      var dPerp = (thA - thRidge) * rad;
      if (Math.abs(dPerp + 1000) < 520 && rnd() < 0.72) continue;
      var ax = rad * Math.cos(thA), az = rad * Math.sin(thA);
      var pick = rnd();
      var c2, m2 = 0.55 + 0.5 * rnd();
      if (pick < 0.009) {           // HII 电离氢区：少量粉红色亮结
        c2 = C_HII; m2 = 1.1 + 0.5 * rnd();
      } else if (pick < 0.050) {    // 年轻蓝星团
        c2 = mixc(C_ARM_YOUNG, [0.52, 0.68, 1.00], rnd()); m2 = 1.25 + 0.4 * rnd();
      } else if (pick < 0.44) {
        c2 = C_ARM_YOUNG;
      } else {
        c2 = mixc(C_ARM_OLD, C_ARM_YOUNG, 0.32);
      }
      // 外盘表面亮度随半径下降（真实星系的指数盘）
      m2 *= (0.42 + 0.58 * Math.exp(-Math.pow(ra / (R_DISK * 0.72), 2.4)));
      if (!tight) m2 *= 0.78;
      push(ax, hh, az, c2, m2);
    }

    /* 猎户支臂：太阳所在的次级短臂，从 r≈18,000 延伸到 r≈32,000 ly */
    var NS = window.__SOLAR_MOBILE__ ? 16000 : 26000;   // 手机上减粒子，视觉差异很小
    for (i = 0; i < NS; i++) {
      var rs = 17500 + rnd() * 15000;
      var thS = Math.PI / 2 + (rs - SUN_R) / SUN_R * 0.52 + gauss(rnd) * 0.045;
      var hs = H_THIN * 1.15 * gauss(rnd);
      var xs = rs * Math.cos(thS), zs = rs * Math.sin(thS);
      var cs = rnd() < 0.6 ? C_ARM_YOUNG : mixc(C_ARM_OLD, C_ARM_YOUNG, 0.5);
      push(xs, hs, zs, cs, 0.55 + 0.45 * rnd());
    }

    /* 4) 盘（臂间）背景：指数盘，让旋臂之间有连续的恒星海 */
    var ND = 76000;
    for (i = 0; i < ND; i++) {
      var rd = -R_DISK * 0.34 * Math.log(1e-6 + rnd() * 0.999994);
      rd = Math.min(rd, R_DISK * 1.05);
      var thD = rnd() * 6.283185307;
      var hd = H_THIN * 1.3 * gauss(rnd);
      push(rd * Math.cos(thD), hd, rd * Math.sin(thD), C_DISK, 0.42 + 0.34 * rnd());
    }

    /* 5) 厚盘：稀疏、偏暖、厚，侧看时给银盘「体积」而不是一条纸片 */
    var NT = 12000;
    for (i = 0; i < NT; i++) {
      var rt = -R_DISK * 0.30 * Math.log(1e-6 + rnd() * 0.999994);
      rt = Math.min(rt, R_DISK);
      var thT = rnd() * 6.283185307;
      var ht = H_THICK * gauss(rnd);
      push(rt * Math.cos(thT), ht, rt * Math.sin(thT), C_THICK, 0.14 + 0.18 * rnd());
    }
  }

  /* ---------- 着色器：屏幕空间尺寸 + 近处淡出 ---------- */
  function makeMaterial() {
    return new THREE.ShaderMaterial({
      uniforms: {
        uPx: { value: 1.5 },
        uRef: { value: 1e6 },
        uOp: { value: 0 }
      },
      vertexShader: [
        'attribute vec3 aCol;',
        'attribute float aMul;',
        'uniform float uPx;',
        'uniform float uRef;',
        'uniform float uOp;',
        'varying vec3 vCol;',
        'varying float vA;',
        'void main(){',
        '  vCol = aCol;',
        '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
        '  float dz = max(-mv.z, 1.0);',
        // 近处略大、远处略小：给出体积感，但夹在 1~4 像素内，避免贴脸的大光斑
        '  float k = clamp(uRef / dz, 0.12, 8.0);',
        '  gl_PointSize = clamp(uPx * aMul * pow(k, 0.10), 1.8, 8.0);',
        // 距相机过近的粒子淡出（走进星系内部时不糊成一堵白墙）
        '  float near = smoothstep(0.0, 1.0, clamp(dz / (uRef * 0.06), 0.0, 1.0));',
        '  float farA = 1.0 - 0.35 * smoothstep(uRef * 1.2, uRef * 6.0, dz);',
        '  vA = uOp * near * farA;',
        '  gl_Position = projectionMatrix * mv;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vCol;',
        'varying float vA;',
        'void main(){',
        '  vec2 d = gl_PointCoord - vec2(0.5);',
        '  float r2 = dot(d, d);',
        '  if (r2 > 0.25) discard;',
        '  float a = 1.0 - r2 * 4.0;',
        '  a *= a;',
        '  gl_FragColor = vec4(vCol, a * vA);',
        '}'
      ].join('\n'),
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending
    });
  }

  var GX = window.GALAXY = {
    ready: function () { return ready; },

    init: function (opt) {
      THREE = opt.THREE; scene = opt.scene; camera = opt.camera; controls = opt.controls;

      group = new THREE.Group();
      group.name = 'galacticScale';
      scene.add(group);

      if (controls) controls.maxDistance = D_FAR * 2.6;

      buildPoints();

      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
      geo.setAttribute('aMul', new THREE.Float32BufferAttribute(mul, 1));
      geo.computeBoundingSphere();
      mat = makeMaterial();
      pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      pts.renderOrder = -9.4;
      group.add(pts);

      /* 银盘弥散光：一张躺在**银道面内**的加性渐变盘（不是朝向相机的贴片）。
       * 粒子只能表现「臂」，臂间的弥散恒星海要靠它补——否则臂像发光的绳子、
       * 臂与臂之间是死黑。它随银盘一起倾斜、侧看压成一条亮线，仍是三维的一部分。 */
      diskGlow = new THREE.Mesh(
        new THREE.PlaneGeometry(R_DISK * 2.3 * LY, R_DISK * 2.3 * LY),
        new THREE.MeshBasicMaterial({
          map: hazeTexture(), transparent: true, opacity: 0,
          depthWrite: false, depthTest: true, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending
        })
      );
      diskGlow.rotation.x = -Math.PI / 2;
      diskGlow.position.set(0, 0, -Z0);
      diskGlow.renderOrder = -9.42;
      diskGlow.frustumCulled = false;
      group.add(diskGlow);

      /* 银心辉光：角径固定，不随缩放胀大 */
      coreGlow = glowSprite('rgba(255,226,170,1)', 1);
      coreGlow.position.set(0, 0, -Z0);
      coreGlow.renderOrder = -9.35;
      group.add(coreGlow);

      /* 太阳位置标记 */
      sunGlow = glowSprite('rgba(255,236,190,1)', 1);
      sunGlow.position.set(0, 0, 0);
      sunGlow.renderOrder = -9.36;
      group.add(sunGlow);

      /* 太阳邻域 16 颗恒星：真实三维位置 */
      var np = [], nc = [];
      var dot = dotTexture();
      NEARBY.forEach(function (s) {
        var v = eqToVec(s[1], s[2], s[3]);
        np.push(v.x, v.y, v.z);
        nc.push(1.0, 0.96, 0.86);
      });
      var sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.Float32BufferAttribute(np, 3));
      sg.setAttribute('color', new THREE.Float32BufferAttribute(nc, 3));
      nearStars = new THREE.Points(sg, new THREE.PointsMaterial({
        map: dot, size: 7, sizeAttenuation: false, vertexColors: true,
        transparent: true, opacity: 0, depthWrite: false, depthTest: true,
        blending: THREE.AdditiveBlending
      }));
      nearStars.renderOrder = -9.45;
      nearStars.frustumCulled = false;
      group.add(nearStars);

      /* 太阳邻域星场：几百到几千光年内的真实密度恒星海。
       * 只有 16 颗具名恒星的话，「离开太阳系」到「看见银河盘」之间会是一段空黑；
       * 这一段实际是满天的恒星，按薄盘指数分布补上。 */
      (function () {
        var rnd = mulberry(9917);
        var n = window.__SOLAR_MOBILE__ ? 14000 : 26000, p2 = [], c2 = [];
        var palette = [
          [[1.00, 0.72, 0.55], 0.52],   // K/M 型橙红矮星（数量最多）
          [[1.00, 0.94, 0.84], 0.28],   // G/F 型黄白
          [[0.78, 0.86, 1.00], 0.14],   // A/B 型蓝白
          [[1.00, 0.82, 0.62], 0.06]    // 红巨星
        ];
        for (var k = 0; k < n; k++) {
          var r = -1800 * Math.log(1e-6 + rnd() * 0.999994);
          if (r > 5200) { k--; continue; }
          var th = rnd() * 6.283185307, ph = Math.acos(2 * rnd() - 1);
          var rr = r * (0.82 + 0.18 * rnd());
          var x = rr * Math.sin(ph) * Math.cos(th);
          var z = rr * Math.sin(ph) * Math.sin(th);
          var y = rr * Math.cos(ph) * 0.22;      // 薄盘：垂直方向压到 1/5
          var q = rnd(), acc = 0, c = palette[0][0];
          for (var j = 0; j < palette.length; j++) {
            acc += palette[j][1];
            if (q <= acc) { c = palette[j][0]; break; }
          }
          p2.push(x * LY, y * LY, z * LY);
          c2.push(c[0], c[1], c[2]);
        }
        var lg = new THREE.BufferGeometry();
        lg.setAttribute('position', new THREE.Float32BufferAttribute(p2, 3));
        lg.setAttribute('color', new THREE.Float32BufferAttribute(c2, 3));
        localStars = new THREE.Points(lg, new THREE.PointsMaterial({
          map: dot, size: 2.2, sizeAttenuation: false, vertexColors: true,
          transparent: true, opacity: 0, depthWrite: false, depthTest: true,
          blending: THREE.AdditiveBlending
        }));
        localStars.renderOrder = -9.44;
        localStars.frustumCulled = false;
        group.add(localStars);
      })();

      GX._labSun = makeLabel('太阳系 · 你在这里', '猎户支臂 · 距银心 2.67 万光年');
      GX._labCore = makeLabel('银心', '人马座 A* · 4.3 百万倍太阳质量');
      GX._labArm = makeLabel('猎户支臂', '夹在人马臂与英仙臂之间的次级旋臂');

      /* 星空球必须先变成 transparent 材质，否则后面把 opacity 设成 0 也不会生效
       * （不透明材质忽略 opacity，且改 transparent 需要重新编译着色器）。
       *
       * ★ 关键：一旦变成 transparent，它就从「不透明批」挪到「透明批」，
       *   而透明批永远画在所有不透明物体（太阳、行星、卫星）之后。
       *   full-app.js 建球时用的是 depthTest:false，本意是「背景不参与深度」，
       *   但挪到透明批之后，depthTest:false 就变成「无条件覆盖」——
       *   星星会整片盖在行星前面，点击天体后画面里只剩星空、看不到球体。
       *   因此这里必须打开 depthTest：球半径 0.45×远平面，恒在一切天体之后，
       *   深度测试会自动让它退到行星背后（depthWrite 仍为 false，不产生遮挡阴影）。 */
      var st0 = window.SOLAR_APP && window.SOLAR_APP.starSphere;
      if (st0 && st0.material) {
        st0.material.transparent = true;
        st0.material.depthTest = true;
        st0.material.depthWrite = false;
        st0.material.needsUpdate = true;
      }
      var stars0 = st0 && st0.userData && st0.userData.stars;
      if (stars0 && stars0.material) {
        stars0.material.map = dot;
        stars0.material.alphaTest = 0.01;
        stars0.material.size = 2.0;
        stars0.material.needsUpdate = true;
      }

      ready = true;
      return true;
    },

    /* 每帧：d = 相机到轨道中心距离 */
    update: function (d, sr) {
      if (!ready || !pts) return;
      var lg0 = Math.log(D_NEAR), lg1 = Math.log(D_FAR);
      T = Math.min(1, Math.max(0, (Math.log(Math.max(d, 1)) - lg0) / (lg1 - lg0)));

      /* 远平面必须容下整个银盘（半径 3.16e9 AU），否则边缘被裁成「突然缺一块」 */
      if (camera.far < NEED_FAR) {
        camera.far = NEED_FAR;
        camera.updateProjectionMatrix();
      }

      /* 银盘粒子：从 T=0.10 就开始透出一层薄雾。
       * 原来 0.42 才起步，而星空球在 0.19 就退完了 —— 中间 T≈0.2~0.42
       * 是一整段「全黑空窗」，看起来像点了银河没有任何反应。
       * 现在两层互相交叠：贴图银河带逐渐让位给 3D 银河盘。 */
      var a = smooth(0.10, 0.50, T);
      /* 切成「在盘内」与「在盘外」两段：盘内时粒子摊在整片天空上，
       * 表面亮度天然很低，要提亮；盘外看到的是整张盘面，反而要压住。 */
      var inside = 1 - smooth(0.62, 0.92, T);
      mat.uniforms.uOp.value = a * (0.0105 + 0.034 * inside);
      mat.uniforms.uRef.value = Math.max(d, 1);
      var dpr = (window.SOLAR_APP && window.SOLAR_APP.renderer) ?
        Math.min(window.SOLAR_APP.renderer.getPixelRatio() || 1, 2) : 1;
      mat.uniforms.uPx.value = 5.2 * dpr;
      pts.visible = a > 0.002;

      /* 恒星邻域点：在「离太阳几光年」的尺度最亮，银河铺开后淡出 */
      var b = smooth(0.02, 0.09, T) * (1 - smooth(0.26, 0.44, T));
      if (nearStars) {
        nearStars.material.opacity = b * 0.9;
        nearStars.visible = b > 0.01;
        nearStars.material.size = (6 + 6 * (1 - b)) * dpr;
      }

      /* 本星场：离开太阳系即出现，银河盘铺开后交棒 */
      if (localStars) {
        var la = smooth(0.030, 0.13, T) * (1 - smooth(0.46, 0.72, T));
        localStars.material.opacity = la * 0.95;
        localStars.visible = la > 0.01;
        localStars.material.size = (2.0 + 1.8 * (1 - la)) * dpr;
      }

      /* 辉光用「固定屏幕角径」而不是固定世界尺寸 */
      var dSun = 2 * Math.max(d, 1) * Math.tan(0.22 * D2R);
      sunGlow.scale.setScalar(dSun);
      sunGlow.visible = T > 0.10;
      sunGlow.material.opacity = 0.42;

      coreGlow.scale.setScalar(2 * Math.max(d, 1) * Math.tan(2.2 * D2R));
      coreGlow.visible = T > 0.32;
      coreGlow.material.opacity = 0.26 + 0.18 * smooth(0.5, 0.9, T);

      /* 弥散盘要等相机真正离开银盘之后再淡入：T<0.76 时相机还在盘内，
       * 一张穿过眼睛的平面会变成横贯画面的亮带。 */
      diskGlow.visible = T > 0.76;
      diskGlow.material.opacity = 0.70 * smooth(0.76, 0.95, T);
      diskGlow.material.needsUpdate = false;

      /* 标签投影 */
      if (GX._labSun) place(GX._labSun, new THREE.Vector3(0, 0, 0), T > 0.28 && T < 0.995);
      if (GX._labCore) place(GX._labCore, coreGlow.position, T > 0.48);
      if (GX._labArm) place(GX._labArm, new THREE.Vector3(0, 0, 0), T > 0.62 && T < 0.985);

      /* 星空球在银河模式下淡出，否则会挡住银河。
       * 但退场必须晚于银河盘成形（0.10→0.50），否则中间会出现纯黑空窗。 */
      var fadeSky = smooth(0.34, 0.72, T);
      var fadePts = smooth(0.62, 0.86, T);
      var st = window.SOLAR_APP && window.SOLAR_APP.starSphere;
      if (st && st.material) st.material.opacity = 1 - fadeSky;
      var ss = st && st.userData && st.userData.stars;
      if (ss && ss.material) ss.material.opacity = 0.62 * (1 - fadePts);

      /* 深空天体层随之淡出：银河盘已是「真身」，不能再叠一个 26° 的银河系图标 */
      if (window.DEEPSKY && window.DEEPSKY.setOpacityScale) {
        window.DEEPSKY.setOpacityScale(1 - 0.985 * smooth(0.30, 0.68, T), 'milkyway');
      }
    },

    setEnabled: function (on) {
      enabled = !!on;
      if (group) group.visible = enabled;
      var b = document.getElementById('gxBtn');
      if (b) b.classList.toggle('on', enabled);
    },

    isEnabled: function () { return enabled; },
    toggle: function () { GX.setEnabled(!enabled); return enabled; },
    level: function () { return T; },

    /* 一键飞到银河全景：抬到银道面之上 34°，才有立体感 */
    flyTo: function () {
      if (!controls) return;
      var d0 = camera.position.distanceTo(controls.target) || 1;
      var az = Math.atan2(camera.position.z - controls.target.z, camera.position.x - controls.target.x);
      var D = D_FAR * 0.82;
      var elev = 34 * D2R;
      var to = new THREE.Vector3(
        Math.cos(az) * Math.cos(elev) * D,
        Math.sin(elev) * D,
        Math.sin(az) * Math.cos(elev) * D
      );
      // 视线中心放在银心与太阳之间的中点，使整个盘落在画面中央
      var look = new THREE.Vector3(0, 0, -Z0 * 0.5);
      var fromP = camera.position.clone(), fromT = controls.target.clone();
      tween(function (k) {
        camera.position.lerpVectors(fromP, to, k);
        controls.target.lerpVectors(fromT, look, k);
        controls.update();
      }, 2400);
      void d0;
    },

    /* 回到太阳系全景 */
    flyHome: function () {
      if (!controls) return;
      var home = (window.SOLAR_APP && window.SOLAR_APP.fullViewDist) ? window.SOLAR_APP.fullViewDist() : 60;
      var fromP = camera.position.clone(), fromT = controls.target.clone();
      var to = new THREE.Vector3(0, home * 0.44, home * 0.9);
      tween(function (k) {
        camera.position.lerpVectors(fromP, to, k);
        controls.target.lerpVectors(fromT, new THREE.Vector3(0, 0, 0), k);
        controls.update();
      }, 1800);
    }
  };

  function place(node, world, show) {
    if (!show) { node.style.display = 'none'; return; }
    var v = world.clone().project(camera);
    if (v.z > 1 || v.z < -1) { node.style.display = 'none'; return; }
    var x = (v.x * 0.5 + 0.5) * window.innerWidth;
    var y = (-v.y * 0.5 + 0.5) * window.innerHeight;
    node.style.display = 'block';
    node.style.left = x + 'px';
    node.style.top = y + 'px';
  }

  var tw = null;
  function tween(fn, dur) {
    if (tw) cancelAnimationFrame(tw.rid);
    var t0 = performance.now();
    tw = { rid: 0 };
    (function step() {
      var k = Math.min(1, (performance.now() - t0) / dur);
      var e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      fn(e);
      if (k < 1) tw.rid = requestAnimationFrame(step);
      else tw = null;
    })();
  }
})();
