/* iOS 版桥接层：Safari 独立 PWA 与原生 WKWebView 封装共用。
   职责：渲染 DPR 上限 / 侧滑抽屉 / 录制文件保存 / 悬浮工具条与帮助。 */
(function () {
  'use strict';

  /* 标记：移动端（北海量程降级用，桌面网页不受影响）*/
  window.__SOLAR_MOBILE__ = true;

  var isNative = !!(window.webkit && window.webkit.messageHandlers &&
                    window.webkit.messageHandlers.solarSave);

  /* 1. 渲染像素比上限：iPhone 物理 DPR 常为 3，全分辨率渲染 WebGL 会掉帧。
        原生菜单可带 ?dpr=2 / ?dpr=1.5 切换。 */
  try {
    var raw = window.devicePixelRatio || 1;
    var m = /[?&]dpr=([0-9.]+)/.exec(location.search);
    var cap = m ? parseFloat(m[1]) : 2;
    if (!isFinite(cap) || cap < 1 || cap > 3) cap = 2;
    Object.defineProperty(window, 'devicePixelRatio', {
      configurable: true,
      get: function () { return Math.min(raw, cap); }
    });
  } catch (e) { /* 某些 WebView 不允许重定义，忽略即可 */ }

  /* 2. 侧滑抽屉 / 宽屏侧栏收起：
        窄屏（≤900）是抽屉；iPad 横屏等宽屏下面板常驻，
        ☰ / ⓘ 改用 .closed 类把面板整体收起，再点一次展开。 */
  function el(id) { return document.getElementById(id); }
  function mq(q) { return window.matchMedia ? window.matchMedia(q).matches : false; }
  window.SolarPanel = {
    toggle: function (which) {
      var a = el('left'), b = el('right');
      var t = (which === 'right') ? b : a;
      var o = (which === 'right') ? a : b;
      if (!t) return false;
      var wide = (which === 'right') ? mq('(min-width: 901px)') : mq('(min-width: 1201px)');
      if (wide && t.offsetWidth > 0) {
        var reopening = t.classList.contains('closed');
        t.classList.toggle('closed', !reopening);
        return reopening;
      }
      if (o) o.classList.remove('open');
      /* 第一版页面在选中天体前把信息卡设为 display:none，打开时先恢复 */
      if (which === 'right' && t.style && t.style.display === 'none') t.style.display = 'block';
      var open = !t.classList.contains('open');
      t.classList.toggle('open', open);
      return open;
    },
    close: function () {
      var a = el('left'), b = el('right');
      if (a) a.classList.remove('open');
      if (b) b.classList.remove('open');
    },
    isOpen: function (which) {
      var e = el(which);
      return !!(e && e.classList.contains('open'));
    }
  };
  function outside(e) {
    var n = e.target;
    if (n && n.closest && (n.closest('#left,#right') || n.closest('#iosBar'))) return;
    window.SolarPanel.close();
  }
  if (window.PointerEvent) document.addEventListener('pointerdown', outside, true);
  else document.addEventListener('touchstart', outside, true);

  /* 3. 录制导出：原生层用 WKScriptMessage 把 WebM 写到「文件」App；
        Safari PWA 没有原生桥，交给系统下载（iOS 13+ 支持 <a download>）。 */
  function handoff(href, name) {
    if (!isNative) return false;
    fetch(href).then(function (r) { return r.blob(); }).then(function (b) {
      var fr = new FileReader();
      fr.onload = function () {
        try {
          window.webkit.messageHandlers.solarSave.postMessage({
            name: name || 'solar_recording.webm',
            data: String(fr.result).split(',')[1]
          });
        } catch (err) { /* 交回浏览器默认行为 */ }
      };
      fr.readAsDataURL(b);
    }).catch(function () { });
    return true;
  }
  var origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    try {
      var href = this.getAttribute('href') || '';
      if (this.hasAttribute('download') && href.indexOf('blob:') === 0 &&
          handoff(href, this.getAttribute('download'))) return;
    } catch (e) { }
    return origClick.apply(this, arguments);
  };
  document.addEventListener('click', function (e) {
    var a = (e.target && e.target.closest) ? e.target.closest('a[download]') : null;
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (href.indexOf('blob:') === 0 && handoff(href, a.getAttribute('download'))) {
      e.preventDefault(); e.stopPropagation();
    }
  }, true);

  /* 4. 悬浮工具条（安卓由原生 FAB 提供，iOS 需在页面内补上） */
  var HELP =
    '<h3>太阳系 3D 观测台 · 使用帮助</h3>' +
    '<b>视角手势</b><br>单指拖动旋转 · 双指捏合缩放 · 单击天体选中 · 双击贴近跟随<br><br>' +
    '<b>☰ 导航</b>：天体列表、各类总数、每颗行星的卫星数量<br>' +
    '<b>ⓘ 信息</b>：当前天体的实测数据与外观来源<br>' +
    '<b>✦ 深空</b>：一键打开 / 关闭深空内容（银河系、星云、河外星系）<br>' +
    '<b>◐ 画质</b>：流畅（DPR 1.2）⇄ 高清（DPR 2），切换会重新载入<br><br>' +
    '<b>底部控制台</b>：时间流速、轨道真实度、尺寸真实度；' +
    '两个真实度滑块都拉到 100% 即为真实距离 + 真实尺寸 1:1<br><br>' +
    '<b>录制</b>：顶部「● 录制」→「■ 停止并下载」。' +
    '原生版保存到「文件」App 的 SolarSystem3D 目录；' +
    'iOS 的 WebM 编码支持取决于系统版本，个别设备可能不可用。<br><br>' +
    '<b>离线</b>：全部贴图、轨道与统计数据已内置，运行时不联网。';

  function buildBar() {
    if (el('iosBar')) return;
    var bar = document.createElement('div');
    bar.id = 'iosBar';
    var defs = [
      ['☰', 'left', function () { window.SolarPanel.toggle('left'); }],
      ['ⓘ', 'right', function () { window.SolarPanel.toggle('right'); }],
      ['✦', 'deepsky', function () {
        /* 深空内容总开关（两个页面都内置深空层，不再跳页） */
        if (window.SolarDeepSky) window.SolarDeepSky.toggle();
      }],
      ['◐', 'quality', function () {
        var q = /[?&]dpr=([0-9.]+)/.exec(location.search);
        var cur = q ? parseFloat(q[1]) : 2;
        var next = (cur >= 2) ? 1.2 : 2;
        location.href = location.pathname + '?dpr=' + next;
      }],
      ['?', 'help', function () {
        var m = el('iosModal');
        if (!m) {
          m = document.createElement('div');
          m.id = 'iosModal';
          m.innerHTML = '<div class="card">' + HELP +
                        '<button class="close" type="button">知道了</button></div>';
          document.body.appendChild(m);
          m.addEventListener('click', function (e) {
            if (e.target === m || e.target.className === 'close') m.classList.remove('on');
          });
        }
        m.classList.add('on');
      }]
    ];
    defs.forEach(function (d) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = d[0];
      b.setAttribute('aria-label', d[1]);
      if (d[1] === 'deepsky') b.id = 'iosDsBtn';
      b.addEventListener('click', function (e) { e.stopPropagation(); d[2](); });
      bar.appendChild(b);
    });
    document.body.appendChild(bar);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildBar);
  } else { buildBar(); }

  window.__SOLAR_IOS_READY__ = true;
})();

/* 4. 移动端浮层控制：
      a) 太阳系版 / 深空版 互相切换（手机上没有菜单栏，必须有页面内入口）
      b) 点击 3D 空白处收起顶部+底部工具条，再点恢复
      c) 「常驻」按钮：钉住后工具栏永不自动收起（状态记忆） */
(function () {
  'use strict';
  window.__SOLAR_MOBILE__ = true;

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  ready(function () {
    var path = location.pathname;
    var isFull = /index-full\.html$/.test(path);
    var isGal = /index-galaxy\.html$/.test(path);
    if (!isFull && !isGal) return;
    if (document.getElementById('sideCol')) return;

    var body = document.body;
    var PIN_KEY = 'solar_chrome_pin';
    var pinned = false;
    try { pinned = localStorage.getItem(PIN_KEY) === '1'; } catch (e) {}

    /* ---- 左侧竖列：版本切换 + 常驻 ---- */
    var col = document.createElement('div');
    col.id = 'sideCol';
    col.style.cssText =
      'position:fixed;left:6px;top:50%;transform:translateY(-50%);z-index:59;' +
      'display:flex;flex-direction:column;gap:6px;' +
      '-webkit-tap-highlight-color:transparent;touch-action:manipulation;';

    var baseBtn =
      'width:52px;height:50px;display:flex;flex-direction:column;align-items:center;' +
      'justify-content:center;gap:1px;border-radius:12px;text-decoration:none;' +
      'color:#cfe2f7;background:rgba(10,18,32,.66);border:1px solid rgba(120,180,255,.30);' +
      'font:9.5px/1.15 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;' +
      'text-align:center;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);' +
      'box-shadow:0 2px 10px rgba(0,0,0,.35);padding:0;cursor:pointer;white-space:nowrap;';

    /* 深空内容总开关：两个页面都已内置深空层，这里只切换显示，不再跳页 */
    var link = document.createElement('button');
    link.type = 'button';
    link.id = 'dsSwitch';
    var ico = 'font-size:13px;line-height:1;';
    var txt = 'font-size:10px;line-height:1.1;white-space:nowrap;letter-spacing:0;';
    link.innerHTML = '<span class="ds-ico" style="' + ico + '">✦</span>' +
      '<span class="ds-txt" style="' + txt + '">深空</span>';
    link.title = '打开 / 关闭全部深空内容（银河系、星云、河外星系）';
    link.style.cssText = baseBtn;
    link.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      if (window.SolarDeepSky) window.SolarDeepSky.toggle();
      else location.href = 'index-galaxy.html';
    });

    var pin = document.createElement('button');
    pin.id = 'pinSwitch';
    pin.type = 'button';
    pin.style.cssText = baseBtn;

    function paintPin() {
      var a1 = 'font-size:13px;line-height:1;';
      var a2 = 'font-size:10px;line-height:1.1;white-space:nowrap;letter-spacing:0;';
      pin.innerHTML = pinned
        ? '<span style="' + a1 + '">📌</span><span style="' + a2 + '">常驻</span>'
        : '<span style="' + a1 + '">⬚</span><span style="' + a2 + '">自动</span>';
      pin.style.borderColor = pinned ? 'rgba(124,224,168,.62)' : 'rgba(120,180,255,.30)';
      pin.style.color = pinned ? '#b9f0d2' : '#cfe2f7';
      pin.title = pinned
        ? '工具栏常驻显示 · 点击恢复「点画面自动收起」'
        : '点击 3D 画面时自动收起工具栏 · 点击改为常驻显示';
    }
    function setPinned(on) {
      pinned = !!on;
      body.classList.toggle('ui-pinned', pinned);
      if (pinned) body.classList.remove('ui-hidden');
      try { localStorage.setItem(PIN_KEY, pinned ? '1' : '0'); } catch (e) {}
      paintPin();
    }
    pin.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      setPinned(!pinned);
    });

    col.appendChild(link);
    col.appendChild(pin);
    body.appendChild(col);

    /* ---- 避让左侧面板：抽屉展开时整组隐去，宽屏常驻侧栏时贴到它右侧，
           避免这两个按钮压在行星列表上挡住内容 ---- */
    var leftPanel = document.getElementById('left');
    var lastLeftOff = null, lastLeft = -1;

    function layoutCol() {
      var off = false, left = 6;
      if (leftPanel) {
        var st = window.getComputedStyle(leftPanel);
        var vis = st.display !== 'none' && st.visibility !== 'hidden' && leftPanel.offsetWidth > 0;
        if (vis) {
          if (window.matchMedia('(max-width: 900px)').matches) {
            off = leftPanel.classList.contains('open');      /* 抽屉模式：展开即让位 */
          } else if (leftPanel.classList.contains('closed')) {
            /* 宽屏侧栏被 ☰ 收起：按钮列回到屏幕左缘 */
          } else {
            var r = leftPanel.getBoundingClientRect();       /* 宽屏常驻侧栏：贴右侧 */
            if (r.right > 0 && r.right + 66 < window.innerWidth) left = Math.round(r.right + 8);
            else off = true;
          }
        }
      }
      if (left !== lastLeft) { col.style.left = left + 'px'; lastLeft = left; }
      if (off !== lastLeftOff) { col.classList.toggle('is-off', off); lastLeftOff = off; }
    }
    layoutCol();
    if (leftPanel && window.MutationObserver) {
      new MutationObserver(layoutCol)
        .observe(leftPanel, { attributes: true, attributeFilter: ['class', 'style'] });
    }
    window.addEventListener('resize', layoutCol);
    window.addEventListener('orientationchange', function () { setTimeout(layoutCol, 160); });
    document.addEventListener('transitionend', function (e) {
      if (e.target === leftPanel) layoutCol();
    }, true);
    setTimeout(layoutCol, 500);

    body.classList.toggle('ui-pinned', pinned);
    paintPin();

    /* ---- 点 3D 空白处收起 / 恢复 ---- */
    var down = { x: 0, y: 0, t: 0, id: -1, multi: false };
    var lastToggle = 0, lastHit = 0;

    function sel() {
      try {
        var d = window.__SOLAR_DEBUG && window.__SOLAR_DEBUG();
        return d && d.S ? d.S.selected : null;
      } catch (e) { return null; }
    }

    function bindCanvas() {
      var cv = document.getElementById('scene') || document.querySelector('canvas');
      if (!cv) { setTimeout(bindCanvas, 400); return; }

      cv.addEventListener('pointerdown', function (e) {
        if (down.id === -1) {
          down.x = e.clientX; down.y = e.clientY; down.t = Date.now();
          down.id = e.pointerId; down.multi = false;
        } else {
          down.multi = true;          /* 第二根手指 → 认为是缩放，不接管 */
        }
      }, true);

      cv.addEventListener('pointercancel', function () { down.id = -1; down.multi = false; }, true);

      cv.addEventListener('pointerup', function (e) {
        if (e.pointerId !== down.id) return;
        var dx = e.clientX - down.x, dy = e.clientY - down.y;
        var dt = Date.now() - down.t, multi = down.multi;
        down.id = -1; down.multi = false;
        if (multi) return;                                  /* 双指缩放 */
        if (Math.abs(dx) > 10 || Math.abs(dy) > 10) return;  /* 拖动旋转 */
        if (dt > 600) return;                               /* 长按 */
        setTimeout(function () {
          var now = Date.now();
          var s = sel();
          if (s) { lastHit = now; return; }      /* 点中的是天体 → 选中/聚焦，保留工具栏 */
          if (now - (window.__DS_LAST_PICK || 0) < 260) { lastHit = now; return; }  /* 点中星云/星系 */
          if (now - lastHit < 420) return;      /* 刚点过天体：双击第二下，不收起 */
          if (now - lastToggle < 320) return;   /* 连点防抖 */
          if (pinned) return;
          lastToggle = now;
          body.classList.toggle('ui-hidden');
        }, 70);
      }, true);
    }
    bindCanvas();

    /* 供原生菜单调用 */
    window.SolarChrome = {
      setPinned: setPinned,
      isPinned: function () { return pinned; },
      toggleChrome: function () {
        if (pinned) return false;
        body.classList.toggle('ui-hidden');
        return body.classList.contains('ui-hidden');
      },
      show: function () { body.classList.remove('ui-hidden'); }
    };
  });
})();
