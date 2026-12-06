/* 深空天体层 · 银河系 / 创生之柱 / 蟹状星云 等
 * 依据 DEEPSKY_OBJECTS 的真实赤经赤纬（J2000）放置在天球上。
 *
 * 渲染契约（与 full-app.js 既有层级严格对齐，不可改动）：
 *   starSphere  renderOrder = -10   （半径 1，BackSide，跟随相机平移）
 *   deepSky     renderOrder =  -9.6 （半径 0.9，Sprite，跟随相机平移）
 *   stars       renderOrder =  -9
 *   planets     renderOrder =   0
 * 三者都是透明批（Sprite 天然透明，星空球被银河层改成 transparent 以便淡出），
 * 所以「先画后画」只能决定深空层内部次序；要让行星盖住深空层，必须靠深度测试。
 * 贴片恒在 0.9×星空球半径处（远平面以内、一切行星之外），因此
 * depthTest 打开即可让行星正确遮挡贴片；depthWrite 仍为 false，不遮挡更远的星。
 */
(function () {
  'use strict';

  var R = 1.0;                 // 天球单位半径；实际由 group.scale 按星空球半径缩放
  var MIN_ANG = 3.2;           // 小视直径天体的最小显示角（度），保证可见
  var D2R = Math.PI / 180;

  var THREE = null, camera = null, scene = null;
  var group = null, sprites = [], byKey = {};
  var enabled = true, loaded = false;
  var panel = null, labelBox = null;
  var layerK = 1, layerDimKey = null;   // 银河尺度层的整体亮度衰减
  var preFocus = null;         // 进入聚焦前的相机位置/目标，返回太阳系用
  var focusedKey = null;       // 当前聚焦的深空天体
  var chip = null;             // 关闭信息卡后的「重新打开」小条
  var cardDismissed = false;   // 信息卡被手动关闭（相机保持不动）
  var lastFocus = null;        // {o, ang}：重新展开信息卡用
  var focusToken = 0;          // 聚焦动画令牌（连续点击时作废旧动画）
  var hiCache = {}, hiOrder = [];   // 高清原图纹理缓存（最多 2 张）

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  /* RA/Dec → 天球直角坐标 */
  function place(raDeg, decDeg, rad) {
    var ra = raDeg * D2R, dec = decDeg * D2R;
    var cd = Math.cos(dec);
    return new THREE.Vector3(
      rad * cd * Math.cos(ra),
      rad * Math.sin(dec),
      -rad * cd * Math.sin(ra)
    );
  }

  function buildInfoPanel() {
    if (panel) return panel;
    panel = el('div', 'ds-card');
    panel.id = 'dsCard';
    panel.style.cssText = [
      'position:fixed', 'left:306px', 'top:104px', 'width:288px', 'z-index:8',
      'background:rgba(8,14,26,.92)', 'border:1px solid rgba(120,170,230,.28)',
      'border-radius:14px', 'padding:14px 15px 13px', 'display:none',
      'backdrop-filter:blur(10px)', 'box-shadow:0 12px 34px rgba(0,0,0,.55)',
      'font-size:12px', 'line-height:1.62', 'color:#dfe9f8', 'pointer-events:auto'
    ].join(';');
    document.body.appendChild(panel);
    /* 关闭信息卡后的「重新打开」小条：点条＝重新展开卡片，↩＝返回太阳系。
     * 关闭卡片不动相机——星空停在当前深空天体的位置。 */
    chip = el('div', '');
    chip.id = 'dsChip';
    chip.style.cssText = [
      'position:fixed', 'left:306px', 'top:104px', 'z-index:9', 'display:none',
      'background:rgba(8,14,26,.92)', 'border:1px solid rgba(120,170,230,.30)',
      'border-radius:999px', 'padding:7px 8px 7px 14px', 'display:none',
      'backdrop-filter:blur(10px)', 'box-shadow:0 8px 22px rgba(0,0,0,.5)',
      'font-size:12px', 'color:#dfe9f8', 'align-items:center', 'gap:9px',
      'pointer-events:auto', 'cursor:pointer'
    ].join(';');
    chip.innerHTML =
      '<span class="ds-chip-name" style="letter-spacing:.3px">ℹ <b style="font-weight:650;color:#eaf3ff"></b></span>' +
      '<button class="ds-chip-back" type="button" style="padding:5px 12px;border-radius:999px;' +
      'border:1px solid rgba(120,170,230,.30);background:rgba(20,32,52,.85);color:#a8d8ff;' +
      'font-size:11px;cursor:pointer;-webkit-tap-highlight-color:transparent">↩ 返回太阳系</button>';
    document.body.appendChild(chip);
    if (!document.getElementById('dsCardStyle')) {
      var st = document.createElement('style');
      st.id = 'dsCardStyle';
      st.textContent = '#dsCard .ds-btn{flex:1;padding:6px 0;border-radius:8px;' +
        'border:1px solid rgba(120,170,230,.30);background:rgba(20,32,52,.85);' +
        'color:#c9d9ee;font-size:11px;line-height:1.2;cursor:pointer;' +
        '-webkit-tap-highlight-color:transparent;}' +
        '#dsCard .ds-btn:hover{background:rgba(38,60,92,.95);border-color:rgba(140,190,240,.5);}' +
        '#dsCard .ds-back{color:#a8d8ff;}' +
        '#dsCard .ds-brief{display:none;font-size:11px;line-height:1.5;}' +
        '@media (max-width:900px){' +
          '#dsCard.ds-compact .ds-brief{display:block;}' +
          '#dsCard.ds-compact .ds-full{display:none;}' +
          '#dsCard.ds-compact .ds-hi{display:none;}' +
        '}' +
        '@media (min-width:901px){#dsCard .ds-more{display:none;}}' +
        '#dsCard.ds-min{left:62px;right:auto;width:auto;max-height:none;padding:7px 12px;cursor:pointer;}' +
        '#dsCard.ds-min .ds-name{font-size:12px;}' +
        '#dsCard.ds-min .ds-en,#dsCard.ds-min .ds-brief,#dsCard.ds-min .ds-full,' +
        '#dsCard.ds-min .ds-btn{display:none;}';
      document.head.appendChild(st);
    }
    return panel;
  }

  /* 信息卡自适应：窄屏贴右侧、限高可滚，宽屏固定在左侧栏右边 */
  function layoutCard() {
    if (!panel) return;
    if (chip) {
      if (window.innerWidth <= 900) { chip.style.left = '62px'; chip.style.top = '118px'; }
      else { chip.style.left = '306px'; chip.style.top = '104px'; }
    }
    if (!panel) return;
    if (window.innerWidth <= 900) {
      panel.style.left = '62px'; panel.style.right = '10px';
      panel.style.width = 'auto'; panel.style.top = '118px';
      var mini = panel.classList.contains('ds-min') || panel.classList.contains('ds-compact');
      panel.style.overflowY = mini ? 'visible' : 'auto';
      panel.style.maxHeight = mini ? 'none' : '52vh';
      if (panel.classList.contains('ds-min')) { panel.style.right = 'auto'; panel.style.width = 'auto'; }
      else { panel.style.right = '10px'; panel.style.width = 'auto'; }
    } else {
      panel.style.left = '306px'; panel.style.right = 'auto';
      panel.style.width = '288px'; panel.style.top = '104px';
      panel.style.maxHeight = 'calc(100vh - 220px)'; panel.style.overflowY = 'auto';
    }
  }

  if (!window.__dsCardResize) {
    window.__dsCardResize = true;
    window.addEventListener('resize', function () { layoutCard(); });
  }

  var cardExpanded = false;

  /* 窄屏默认「紧凑条」：标题 + 类型距离，详情按需展开，
     这样放大后的天体不会被信息卡整块盖住 */
  function applyCard() {
    if (!panel) return;
    var narrow = window.innerWidth <= 900;
    panel.classList.toggle('ds-compact', narrow && !cardExpanded);
    layoutCard();
  }

  /* 手机上信息卡 5 秒后自动收成一个小条，避免一直压着刚放大的天体 */
  var cardTimer = null;
  function scheduleMini() {
    if (cardTimer) { clearTimeout(cardTimer); cardTimer = null; }
    if (window.innerWidth > 900) return;
    cardTimer = setTimeout(function () {
      if (!panel || panel.style.display === 'none' || cardExpanded) return;
      panel.classList.add('ds-min');
      layoutCard();
    }, 5200);
  }

  function showInfo(o, focusAng) {
    var p = buildInfoPanel();
    bindChip();
    var credit = o.credit || 'NASA';
    var shown = (typeof focusAng === 'number' && focusAng > 0) ? focusAng : dispAng(o);
    cardDismissed = false;
    cardExpanded = false;
    lastFocus = { o: o, ang: shown };
    if (chip) chip.style.display = 'none';
    p.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">' +
        '<div><div class="ds-name" style="font-size:15px;font-weight:650;color:#eaf3ff">' + o.cn + '</div>' +
        '<div style="font-size:10.5px;color:#8fa3c0;letter-spacing:.3px;margin-top:1px">' + o.en + '</div></div>' +
        '<span class="ds-x" style="cursor:pointer;color:#8fa3c0;font-size:16px;line-height:1;padding:2px 4px">×</span>' +
      '</div>' +
      '<div class="ds-brief" style="margin-top:5px;color:#9fb3cd">' +
        o.type + ' · ' + o.dist + (o.realArcmin ? ' · 视直径 ' + o.realArcmin + '′' : '') + '</div>' +
      '<div class="ds-full">' +
        '<div style="margin:10px 0 8px;border-top:1px solid rgba(120,170,230,.16)"></div>' +
        '<div style="display:grid;grid-template-columns:58px 1fr;row-gap:4px;font-size:11.5px;color:#c7d5e8">' +
          '<span style="color:#7c8ea8">类型</span><span>' + o.type + '</span>' +
          '<span style="color:#7c8ea8">距离</span><span>' + o.dist + '</span>' +
          '<span style="color:#7c8ea8">尺度</span><span>' + o.size + '</span>' +
          '<span style="color:#7c8ea8">坐标</span><span>赤经 ' + o.ra.toFixed(2) + '° · 赤纬 ' +
            (o.dec >= 0 ? '+' : '') + o.dec.toFixed(2) + '°</span>' +
          '<span style="color:#7c8ea8">视直径</span><span>' +
            (o.realArcmin ? o.realArcmin + '′（真实）' : '—') +
            ' → 聚焦 ' + shown.toFixed(1) + '°</span>' +
          '<span style="color:#7c8ea8">相对位置</span><span style="color:#a8d8ff">' +
            (WHERE[o.k] || '—') + '</span>' +
        '</div>' +
        '<div style="margin:9px 0 8px;border-top:1px solid rgba(120,170,230,.16)"></div>' +
        '<div style="font-size:11.5px;color:#b9c8db">' + o.note + '</div>' +
      '</div>' +
      '<div style="margin-top:10px;display:flex;gap:7px">' +
        '<button class="ds-btn ds-back" type="button">↩ 返回太阳系</button>' +
        '<button class="ds-btn ds-more" type="button">详情</button>' +
        '<button class="ds-btn ds-hi" type="button">官方原图</button>' +
      '</div>' +
      '<div class="ds-full" style="margin-top:7px;font-size:10px;color:#6f819a;letter-spacing:.2px">' +
        '图像来源：' + credit + '</div>';
    p.style.display = 'block';
    applyCard();
    if (!p.__miniBound) {
      p.__miniBound = true;
      p.addEventListener('click', function (e) {
        if (!p.classList.contains('ds-min')) return;
        if (e.target.classList.contains('ds-x')) return;
        p.classList.remove('ds-min');
        applyCard();
        scheduleMini();
      });
    }
    /* ✕ 只收起信息卡：相机保持在当前深空位置不动，小条可重新打开 */
    p.querySelector('.ds-x').onclick = function () { dismissCard(); };
    p.querySelector('.ds-back').onclick = function () { DS.resetFocus(); };
    p.querySelector('.ds-more').onclick = function () {
      cardExpanded = !cardExpanded;
      this.textContent = cardExpanded ? '收起' : '详情';
      applyCard();
    };
    p.querySelector('.ds-hi').onclick = function () {
      if (window.SolarDeepSky && window.SolarDeepSky.open) window.SolarDeepSky.open(o.k);
    };
    p.classList.remove('ds-min');
    scheduleMini();
  }

  /* 手动关闭信息卡：星空停在当前深空天体位置，浮出小条供重新打开 / 返回 */
  function dismissCard() {
    if (!panel) return;
    panel.style.display = 'none';
    cardDismissed = true;
    if (chip && lastFocus) {
      chip.querySelector('.ds-chip-name b').textContent = lastFocus.o.cn;
      chip.style.display = 'flex';
    }
    if (cardTimer) { clearTimeout(cardTimer); cardTimer = null; }
  }

  /* 小条事件：点条身重新展开信息卡（相机不动），↩ 才真正返回太阳系 */
  function bindChip() {
    if (!chip || chip.__bound) return;
    chip.__bound = true;
    chip.addEventListener('click', function (e) {
      if (e.target.closest('.ds-chip-back')) { DS.resetFocus(); return; }
      if (lastFocus) showInfo(lastFocus.o, lastFocus.ang);
    });
  }

  /* 这些天体相对太阳系的位置——选中后的信息卡直接给出，
   * 让「银河系内 / 银河系外」一目了然（数据取自各天体实测距离）。 */
  var WHERE = {
    milkyway: '银河系本身 · 我们所在',
    lmc: '银河系卫星矮星系 · 银河系外',
    andromeda: '本星系群 · 银河系外',
    centaurus: '半人马座 A · 银河系外 1,200 万光年',
    whirlpool: '涡状星系 · 银河系外 2,300 万光年',
    sombrero: '草帽星系 · 银河系外 3,100 万光年',
    pillars: '银河系内 · 人马臂 · 距太阳 5,700 光年',
    eagle: '银河系内 · 人马臂 · 距太阳 5,700 光年',
    crab: '银河系内 · 距太阳 6,500 光年',
    orion: '银河系内 · 猎户臂 · 距太阳 1,344 光年',
    rosette: '银河系内 · 距太阳 5,200 光年',
    horsehead: '银河系内 · 猎户臂 · 距太阳 1,375 光年',
    catseye: '银河系内 · 距太阳 3,300 光年',
    ring: '银河系内 · 距太阳 2,300 光年',
    carina: '银河系内 · 船底座臂 · 距太阳 7,600 光年',
    southernring: '银河系内 · 船帆座 · 距太阳 2,500 光年',
    quintet: '飞马座方向 · 星系群 · 约 2.9 亿光年',
    deepfield: '南天 · 星系团深场 · 光行 46 亿年',
    lagoon: '银河系内 · 人马臂 · 距太阳 4,100 光年',
    trifid: '银河系内 · 人马臂 · 距太阳 5,200 光年',
    veil: '银河系内 · 天鹅座 · 距太阳 2,100 光年',
    pleiades: '银河系内 · 金牛座 · 距太阳 444 光年'
  };

  /* 各天体的显示透明度：加性混合下大而亮的星系必须压暗，否则会糊成一片白光 */
  var OPACITY = {
    milkyway: 0.52, lmc: 0.78, andromeda: 0.74, centaurus: 0.78,
    whirlpool: 0.86, sombrero: 0.86, pillars: 0.95, crab: 0.95,
    orion: 0.90, eagle: 0.92, rosette: 0.88, horsehead: 0.95, catseye: 0.95, ring: 0.95,
    carina: 0.92, southernring: 0.92, quintet: 0.86, deepfield: 0.78,
    lagoon: 0.90, trifid: 0.90, veil: 0.88, pleiades: 0.85
  };

  /* 显示角（度）。真实视直径见卡片的「视直径」一行，这里按「占屏幕高度约 1/4」
   * 给一个可看清的显示尺寸——否则 2.6′ 的创生之柱只有几个像素。
   * 这是展示约定，不是数据造假：卡片同时列出真实视直径，并注明「显示放大至」。 */
  var DISPLAY_ANG = {
    milkyway: 26, lmc: 18, andromeda: 17, centaurus: 14,
    whirlpool: 13, sombrero: 13, orion: 12, rosette: 12,
    pillars: 12, eagle: 11, horsehead: 11, crab: 11, catseye: 10, ring: 10,
    carina: 20, southernring: 13, quintet: 18, deepfield: 16,
    lagoon: 18, trifid: 14, veil: 22, pleiades: 16
  };

  function dispAng(o) {
    if (DISPLAY_ANG[o.k]) return DISPLAY_ANG[o.k];
    var a = o.ang || MIN_ANG;
    return Math.max(a, MIN_ANG);
  }

  /* 源图多为「小星系 + 大片黑边」的版式（如 ds_milkyway 1400² 中星系只占中央 35%），
   * 直接贴上会让天体缩在贴片中间。这里在加载时自动裁剪到非黑包围盒，
   * 只裁不改：不拉伸、不重采样画面内容，只去掉空白边。 */
  function autocrop(img, thr) {
    thr = thr || 16;
    var W = img.width, H = img.height;
    var c = document.createElement('canvas');
    c.width = W; c.height = H;
    var ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    var dat;
    try { dat = ctx.getImageData(0, 0, W, H).data; }
    catch (e) { return { canvas: c, x: 0, y: 0, w: W, h: H }; }
    var x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (var y = 0; y < H; y++) {
      var base = y * W * 4;
      for (var x = 0; x < W; x++) {
        var i = base + x * 4;
        var l = (dat[i] * 0.299 + dat[i + 1] * 0.587 + dat[i + 2] * 0.114);
        if (l > thr) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < x0 || y1 < y0) return { canvas: c, x: 0, y: 0, w: W, h: H };
    var pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04) + 2;
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
    x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
    var w = x1 - x0 + 1, h = y1 - y0 + 1;
    // 裁得太狠时不动，避免把暗星云裁没
    if (w < W * 0.15 || h < H * 0.15) return { canvas: c, x: 0, y: 0, w: W, h: H };
    var o = document.createElement('canvas');
    o.width = w; o.height = h;
    var octx = o.getContext('2d');
    octx.drawImage(c, x0, y0, w, h, 0, 0, w, h);
    /* 边缘羽化：加性混合下贴片的矩形边界会露出来（截图里能直接看到方块）。
     * 用「径向渐隐」而不是简单的四边压暗——羽化到 28% 内缘，
     * 归一化半径 ≤0.72 保持原样（天体主体不受影响），到 1.0 处完全融入夜空。 */
    try {
      var im = octx.getImageData(0, 0, w, h), d = im.data;
      var cx = (w - 1) / 2, cy = (h - 1) / 2, hw = w / 2, hh = h / 2;
      var R0 = 0.72, R1 = 1.0;
      for (var yy = 0; yy < h; yy++) {
        var ny = (yy - cy) / hh;
        for (var xx = 0; xx < w; xx++) {
          var nx = (xx - cx) / hw;
          var r = Math.sqrt(nx * nx + ny * ny);
          var k = r <= R0 ? 1 : (r >= R1 ? 0 : 1 - (r - R0) / (R1 - R0));
          k = k * k * (3 - 2 * k);
          if (k === 1) continue;
          var p = (yy * w + xx) * 4;
          d[p] *= k; d[p + 1] *= k; d[p + 2] *= k;
        }
      }
      octx.putImageData(im, 0, 0);
    } catch (e) { /* 跨域/内存不足时放弃羽化，不影响主体 */ }
    return { canvas: o, x: x0, y: y0, w: w, h: h };
  }

  function makeSprite(o, tex) {
    var ang = dispAng(o);
    var size = 2 * R * Math.tan(ang * D2R / 2);
    var iw = tex.image ? tex.image.width : 1, ih = tex.image ? tex.image.height : 1;
    var ar = ih > 0 ? iw / ih : 1;
    var mat = new THREE.SpriteMaterial({
      map: tex, transparent: true,
      opacity: (OPACITY[o.k] != null ? OPACITY[o.k] : 0.8),
      depthWrite: false, depthTest: true,
      blending: THREE.AdditiveBlending, sizeAttenuation: true
    });
    var sp = new THREE.Sprite(mat);
    if (ar >= 1) sp.scale.set(size, size / ar, 1);
    else sp.scale.set(size * ar, size, 1);
    sp.userData.base = { x: sp.scale.x, y: sp.scale.y };
    sp.userData.baseOp = mat.opacity;
    sp.userData.loMap = tex;            /* 低分辨率贴片，退出聚焦时还原 */
    sp.position.copy(place(o.ra, o.dec, R));
    sp.renderOrder = -9.6;
    sp.userData.ds = o;
    return sp;
  }

  /* 所有贴片的最终透明度都在这里算：baseOp × 聚焦压暗 × 银河层衰减。
     银河层每帧都会调 setOpacityScale(1)，必须统一算，否则会把聚焦压暗覆盖掉。 */
  function recomputeOpacity() {
    sprites.forEach(function (x) {
      var base = x.userData.baseOp != null ? x.userData.baseOp : 1;
      var dim = x.userData.dim != null ? x.userData.dim : 1;
      var k = layerK;
      if (layerDimKey && x.userData.ds && x.userData.ds.k === layerDimKey) {
        k = Math.min(layerK, 0.10);
      }
      x.material.opacity = base * dim * k;
    });
  }

  /* 贴片当前的长边视角（度） */
  function spriteAng(sp) {
    return 2 * Math.atan(Math.max(sp.scale.x, sp.scale.y) / (2 * R)) / D2R;
  }

  /* 聚焦动画：目标贴片长边涨到 ang，其余天体压暗到 12% */
  function animFocus(sp, ang, dur) {
    var token = ++focusToken;
    var b = sp.userData.base || { x: sp.scale.x, y: sp.scale.y };
    var ar = b.y > 0 ? b.x / b.y : 1;
    var size = 2 * R * Math.tan(ang * D2R / 2);
    var to = ar >= 1 ? { x: size, y: size / ar } : { x: size * ar, y: size };
    var from = { x: sp.scale.x, y: sp.scale.y };
    tween(function (e) {
      if (token !== focusToken) return;
      sp.scale.set(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e, 1);
      sprites.forEach(function (x) {
        x.userData.dim = (x === sp) ? 1 : (1 - 0.945 * e);
      });
      recomputeOpacity();
    }, dur * 1000);
  }

  /* file://（桌面 zip 双击打开）下，deepsky/hi/*.jpg 画进 canvas 会把画布「污染」，
     WebGL 上传直接抛 SecurityError → 贴片变纯黑 → 加性混合下完全看不见。
     先用 1×1 探针检测污染；被污染就退回内置低分辨率贴片（base64 data:，无污染），
     「官方原图」查看器走 <img> 标签不受影响。 */
  function canvasSafe(img) {
    try {
      var pc = document.createElement('canvas');
      pc.width = 1; pc.height = 1;
      var px = pc.getContext('2d');
      px.drawImage(img, 0, 0, 1, 1);
      px.getImageData(0, 0, 1, 1);
      return true;
    } catch (e) { return false; }
  }

  /* 聚焦时把贴图换成高清官方原图（deepsky/hi/<key>.jpg，长边约 2000px）。
   * 只在放大时加载、最多缓存 2 张，退出聚焦即 dispose——
   * 既保证放大后不发虚，也不吃常驻显存。 */
  function loadHi(o, sp, ang) {
    var key = o.k;
    var rec = hiCache[key];
    if (rec) { applyHi(sp, rec); return; }
    var img = new Image();
    img.onload = function () {
      if (focusedKey !== key) return;      /* 已经切到别的天体，丢弃 */
      if (!canvasSafe(img)) return;        /* file:// 被污染 → 保持低清贴片 */
      var crop = autocrop(img);
      var ct = new THREE.CanvasTexture(crop.canvas);
      ct.generateMipmaps = !window.__SOLAR_MOBILE__;
      ct.minFilter = window.__SOLAR_MOBILE__ ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
      ct.magFilter = THREE.LinearFilter;
      ct.anisotropy = window.__SOLAR_MOBILE__ ? 2 : 8;
      ct.needsUpdate = true;
      var r = { tex: ct, ar: crop.w / Math.max(1, crop.h) };
      hiCache[key] = r;
      hiOrder.push(key);
      while (hiOrder.length > 2) {
        var old = hiOrder.shift();
        if (old === key) { hiOrder.push(old); break; }
        var c = hiCache[old];
        if (!c) continue;
        var osp = byKey[old];
        if (osp && osp.material.map === c.tex) { hiOrder.push(old); break; }
        try { c.tex.dispose(); } catch (e) { }
        delete hiCache[old];
      }
      if (sp.material.map !== r.tex) {
        sp.material.map = r.tex;
        sp.material.needsUpdate = true;
      }
    };
    img.onerror = function () { };
    img.src = 'deepsky/hi/' + key + '.jpg';
  }

  function applyHi(sp, rec) {
    if (!sp.userData.loMap) sp.userData.loMap = sp.material.map;
    sp.material.map = rec.tex;
    sp.material.needsUpdate = true;
  }

  /* 轻量缓动：不引入外部动画库 */
  function tween(fn, dur) {
    var t0 = performance.now();
    (function step() {
      var k = Math.min(1, (performance.now() - t0) / dur);
      var e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      fn(e);
      if (k < 1) requestAnimationFrame(step);
    })();
  }

  var DS = window.DEEPSKY = {
    ready: function () { return loaded; },

    init: function (opts) {
      THREE = opts.THREE; camera = opts.camera; scene = opts.scene;
      if (!window.DEEPSKY_OBJECTS || !window.DEEPSKY_TEXTURES) {
        console.warn('[deepsky] 数据缺失，深空层未加载');
        return false;
      }
      group = new THREE.Group();
      group.name = 'deepSky';
      scene.add(group);

      var loader = new THREE.TextureLoader();
      window.DEEPSKY_OBJECTS.forEach(function (o) {
        var url = window.DEEPSKY_TEXTURES[o.k];
        if (!url) return;
        loader.load(url, function (tex) {
          tex.minFilter = THREE.LinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.generateMipmaps = false;
          var img = tex.image;
          if (img && img.width) {
            var crop = autocrop(img);
            var ct = new THREE.CanvasTexture(crop.canvas);
            tex = ct;
          }
          /* mipmap + 各向异性：贴片被放到 12–26° 时缩得很厉害，
             只用线性过滤会出现台阶与闪烁，放大后也发虚 */
          /* 手机上 21 张 1150² 贴图开 mip 会多吃约 35% 显存，移动端只保留线性过滤 */
          tex.generateMipmaps = !window.__SOLAR_MOBILE__;
          tex.minFilter = window.__SOLAR_MOBILE__ ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.anisotropy = window.__SOLAR_MOBILE__ ? 2 : 4;
          tex.needsUpdate = true;
          var sp = makeSprite(o, tex);
          group.add(sp);
          sprites.push(sp);
          byKey[o.k] = sp;
        });
      });
      loaded = true;
      DS.setEnabled(true);
      return true;
    },

    /* 每帧调用：跟随相机平移 + 按星空球半径缩放，与 starSphere 保持同一层级。
     * full-app.js 里星空球半径 sr 是动态的（随远平面与场景尺度变化），
     * 深空层必须同比例缩放，否则会飘到行星前面或掉出视锥。 */
    update: function (sr) {
      if (!group || !camera) return;
      group.position.copy(camera.position);
      var s = (typeof sr === 'number' && sr > 0) ? sr * 0.9 : 1;
      group.scale.setScalar(s);
    },

    setEnabled: function (on) {
      enabled = !!on;
      if (group) group.visible = enabled;
      var v = document.getElementById('dsViewer');
      if (v && !enabled) v.classList.remove('on');
      var b = document.getElementById('dsBtn');
      if (b) b.classList.toggle('on', enabled);
    },

    isEnabled: function () { return enabled; },

    /* 供银河尺度层调用：整体衰减深空贴片亮度。
     * 银河盘铺满时若仍叠一个 26° 的「银河系图标」，会和真实盘面打架。 */
    setOpacityScale: function (k, dimKey) {
      layerK = (typeof k === 'number' && k >= 0) ? k : 1;
      if (dimKey) layerDimKey = dimKey;
      recomputeOpacity();
    },

    toggle: function () { DS.setEnabled(!enabled); return enabled; },

    /* 点击拾取：屏幕坐标 → 最近的深空天体（角距 < 阈值） */
    pick: function (clientX, clientY) {
      if (!enabled || !camera) return null;
      var w = window.innerWidth, h = window.innerHeight;
      var ndc = new THREE.Vector2(clientX / w * 2 - 1, -(clientY / h * 2 - 1));
      var ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      var dir = ray.ray.direction.clone().normalize();
      var best = null, bestDot = 0.999965;   // ≈ 0.48° 容差
      var wp = new THREE.Vector3();
      sprites.forEach(function (sp) {
        if (!sp.visible || !sp.material.map) return;
        sp.getWorldPosition(wp);
        var d = dir.dot(wp.sub(camera.position).normalize());
        if (d > bestDot) { bestDot = d; best = sp; }
      });
      if (best) {
        window.__DS_LAST_PICK = Date.now();
        /* 点天上的天体＝定位到它：转向 + 放大，内容仍在这片星空里 */
        if (focusedKey !== best.userData.ds.k) DS.lookAt(best.userData.ds.k);
        else showInfo(best.userData.ds, spriteAng(best));
      }
      else DS.resetFocus();          // 点空白：退出聚焦，飞回太阳系
      return best;
    },

    /* 选中后「转向 + 在星空里放大」：相机视线对准该天体的真实位置，
     * 贴片放大到占屏幕短边约 82%，贴图同时换成 2000px 官方原图。
     * 看到的是星空里那颗天体本身，而不是另开一张照片。 */
    lookAt: function (key) {
      var sp = byKey[key];
      if (!sp) return false;
      if (!enabled) DS.setEnabled(true);

      var app = window.SOLAR_APP || {};
      var ctr = app.controls, S = app.S;
      if (S) { S.follow = null; S.tween = null; S.cruise = false; S.tourActive = false; }

      var o = sp.userData.ds;
      var wp = new THREE.Vector3();
      sp.getWorldPosition(wp);
      var dir = wp.clone().sub(camera.position).normalize();

      /* 目标显示角：屏幕短边视角的 82%（手机竖屏也不会溢出），
         同时不小于天体自身的展示尺寸 */
      var vfov = camera.fov;
      var hfov = 2 * Math.atan(Math.tan(vfov * D2R / 2) * camera.aspect) / D2R;
      var ang = Math.min(80, Math.max(dispAng(o), Math.min(vfov, hfov) * 0.82));

      if (focusedKey !== key) {
        if (!preFocus) {
          preFocus = {
            p: camera.position.clone(),
            t: (ctr ? ctr.target : new THREE.Vector3()).clone()
          };
        }
        focusedKey = key;
      }

      var center = ctr ? ctr.target.clone() : new THREE.Vector3();
      var base = camera.position.distanceTo(center) || 3;
      var L = Math.max(2, base);
      var D = Math.max(80, base * 8);
      /* 相机移到太阳系之外、朝外看：行星全在身后，不会挡住贴片 */
      var toP = center.clone().addScaledVector(dir, D);
      var toT = toP.clone().addScaledVector(dir, L);

      if (S) {
        S.tween = {
          from: camera.position.clone(), fromT: center.clone(),
          to: toP, toT: toT, t: 0, dur: 1.15
        };
      } else if (ctr) {
        var fromP = camera.position.clone(), fromT = center.clone();
        tween(function (e) {
          camera.position.lerpVectors(fromP, toP, e);
          ctr.target.lerpVectors(fromT, toT, e);
          ctr.update();
        }, 1150);
      }

      animFocus(sp, ang, 1.15);
      if (o.k !== 'milkyway') loadHi(o, sp, ang);
      showInfo(o, ang);
      return true;
    },

    /* 退出聚焦但不动相机（点了行星时调用，避免跟行星聚焦抢镜头） */
    blurFocus: function () {
      focusToken++;
      sprites.forEach(function (x) {
        var b = x.userData.base;
        if (!b) return;
        x.scale.set(b.x, b.y, 1);
        x.userData.dim = 1;
        if (x.userData.loMap && x.material.map && x.material.map !== x.userData.loMap) {
          x.material.map = x.userData.loMap;
          x.material.needsUpdate = true;
        }
      });
      recomputeOpacity();
      Object.keys(hiCache).forEach(function (k) {
        try { hiCache[k].tex.dispose(); } catch (e) { }
        delete hiCache[k];
      });
      hiOrder.length = 0;
      focusedKey = null;
      var p = document.getElementById('dsCard');
      if (p) p.style.display = 'none';
      cardDismissed = false;
      if (chip) chip.style.display = 'none';
      if (window.SolarDeepSky && window.SolarDeepSky.markSel) window.SolarDeepSky.markSel(null);
    },

    /* 退出聚焦：恢复贴片 + 飞回进入聚焦前的太阳系视角 */
    resetFocus: function () {
      var back = preFocus;
      preFocus = null;
      DS.blurFocus();
      if (!back) return;
      var app = window.SOLAR_APP || {}, S = app.S, ctr = app.controls;
      if (!ctr) return;
      if (S) {
        S.follow = null;
        S.tween = {
          from: camera.position.clone(), fromT: ctr.target.clone(),
          to: back.p, toT: back.t, t: 0, dur: 0.95
        };
      } else {
        var fromP = camera.position.clone(), fromT = ctr.target.clone();
        tween(function (e) {
          camera.position.lerpVectors(fromP, back.p, e);
          ctr.target.lerpVectors(fromT, back.t, e);
          ctr.update();
        }, 950);
      }
    },

    list: function () { return window.DEEPSKY_OBJECTS || []; }
  };
})();
