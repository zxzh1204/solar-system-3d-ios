/* 深空层 UI（v1.10）
 *  a) 顶部「✦ 深空内容」总开关：一键关掉 / 打开全部深空内容（贴片 + 清单 + 银河层）
 *  b) 左侧「深空天体」清单，点击直接打开高清官方渲染图
 *  c) 高清查看器：懒加载 deepsky-hires.js，只在打开时解码，平时不占内存
 *  d) 银河尺度层（galactic-scale.js）启动引导
 * 该文件由 index-full.html 与 index-galaxy.html 共用。
 */
(function () {
  'use strict';

  var enabled = true;
  var listBox = null, topBtn = null, viewer = null, styleDone = false;
  var rows = [];

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  /* ---------- 样式（一次注入，避免改两份 HTML） ---------- */
  function injectStyle() {
    if (styleDone) return;
    styleDone = true;
    var st = document.createElement('style');
    st.id = 'dsUiStyle';
    st.textContent = [
      '#dsViewer{position:fixed;inset:0;z-index:120;display:none;background:rgba(3,6,12,.92);',
      '-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);}',
      '#dsViewer.on{display:flex;flex-direction:column;align-items:center;justify-content:center;}',
      '#dsViewer .dsv-img{max-width:94vw;max-height:68vh;object-fit:contain;border-radius:10px;',
      'box-shadow:0 18px 60px rgba(0,0,0,.7);background:#05080f;image-rendering:auto;}',
      '#dsViewer .dsv-info{max-width:min(760px,92vw);margin-top:12px;color:#c9d7ea;',
      'font:12px/1.6 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;text-align:left;}',
      '#dsViewer .dsv-name{font-size:16px;font-weight:650;color:#eaf3ff;}',
      '#dsViewer .dsv-en{font-size:10.5px;color:#8fa3c0;letter-spacing:.3px;margin-left:8px;}',
      '#dsViewer .dsv-meta{color:#8fa3c0;font-size:10.5px;margin-top:3px;}',
      '#dsViewer .dsv-note{margin-top:6px;color:#b9c8db;}',
      '#dsViewer .dsv-credit{margin-top:6px;font-size:10px;color:#6f819a;}',
      '#dsViewer .dsv-x{position:absolute;top:14px;right:16px;width:38px;height:38px;border-radius:50%;',
      'display:flex;align-items:center;justify-content:center;font-size:20px;color:#dce8fa;',
      'background:rgba(12,22,38,.72);border:1px solid rgba(120,170,230,.35);cursor:pointer;}',
      '#dsViewer .dsv-load{color:#8fa3c0;font-size:12px;padding:40px;}',
      '#dsViewer .dsv-tip{position:absolute;left:16px;bottom:12px;font-size:10px;color:#5f7291;}',
      'body.ds-off .dsListBox{display:none !important;}',
      '@media (max-width:430px){#dsViewer .dsv-img{max-height:58vh;}',
      '#dsViewer .dsv-info{margin-top:8px;font-size:11.5px;} #dsViewer .dsv-note{font-size:11px;}}'
    ].join('');
    document.head.appendChild(st);
  }

  /* ---------- 顶部开关 ---------- */
  function buildTop() {
    var top = $('top');
    if (!top) return;
    if ($('dsBtn')) { topBtn = $('dsBtn'); return; }
    topBtn = el('button', 'btn on');
    topBtn.id = 'dsBtn';
    topBtn.type = 'button';
    topBtn.title = '打开 / 关闭全部深空内容（银河系、星云、河外星系）';
    topBtn.textContent = '✦ 深空内容';
    topBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      window.SolarDeepSky.toggle();
    });
    top.appendChild(topBtn);
  }

  /* ---------- 左侧清单 ---------- */
  function buildList() {
    var left = $('left');
    if (!left || $('dsListBox')) return;
    listBox = el('div', 'dsListBox');
    listBox.id = 'dsListBox';
    listBox.style.cssText = 'margin-top:10px;border-top:1px solid rgba(120,170,230,.16);padding-top:9px';
    var hd = el('div', null, '深空天体 · 按真实坐标定位');
    hd.style.cssText = 'font-size:10px;letter-spacing:.6px;color:#8fa3c0;margin-bottom:6px';
    listBox.appendChild(hd);

    (window.DEEPSKY_OBJECTS || []).forEach(function (o) {
      var row = el('div');
      row.style.cssText = 'display:flex;gap:6px;align-items:baseline;font-size:11px;padding:4px 0;' +
        'cursor:pointer;color:#c7d5e8;border-radius:6px';
      row.innerHTML = '<span style="color:#eaf3ff">' + o.cn + '</span>' +
        '<span style="color:#6f819a;font-size:9.5px;margin-left:auto">' + o.type + '</span>';
      row.dataset.k = o.k;
      row.addEventListener('pointerenter', function () {
        if (row.dataset.on !== '1') row.style.background = 'rgba(102,217,255,.10)';
      });
      row.addEventListener('pointerleave', function () {
        if (row.dataset.on !== '1') row.style.background = 'transparent';
      });
      row.addEventListener('click', function (e) {
        e.stopPropagation();
        /* 点条目＝在星空里定位并放大该天体（内容就在天上，不另开照片） */
        markSel(o.k);
        if (window.DEEPSKY) window.DEEPSKY.lookAt(o.k);
        /* 手机抽屉展开时先收起，否则看不到被放大的星空 */
        if (window.SolarPanel && window.innerWidth <= 900) {
          setTimeout(function () { window.SolarPanel.close(); }, 260);
        }
      });
      rows.push(row);
      listBox.appendChild(row);
    });
    left.appendChild(listBox);
  }

  /* 清单选中态：跟随星空里正在聚焦的天体 */
  function markSel(key) {
    rows.forEach(function (r) {
      var on = r.dataset.k === key;
      r.dataset.on = on ? '1' : '0';
      r.style.background = on ? 'rgba(102,217,255,.16)' : 'transparent';
      r.style.boxShadow = on ? 'inset 2px 0 0 rgba(124,224,168,.85)' : 'none';
      r.style.color = on ? '#eaf6ff' : '#c7d5e8';
    });
  }

  /* ---------- 状态同步 ---------- */
  function sync() {
    if (topBtn) {
      topBtn.classList.toggle('on', enabled);
      topBtn.textContent = enabled ? '✦ 深空内容' : '✦ 深空 · 关';
    }
    document.body.classList.toggle('ds-off', !enabled);
    var b = $('dsSwitch');            /* 手机左侧悬浮按钮 */
    if (b) {
      b.classList.toggle('on', enabled);
      var t = b.querySelector('.ds-txt');
      if (t) t.textContent = enabled ? '深空' : '已关';
      var i = b.querySelector('.ds-ico');
      if (i) i.textContent = enabled ? '✦' : '✕';
    }
    var ib = $('iosDsBtn');           /* iOS 悬浮圆按钮 */
    if (ib) ib.classList.toggle('on', enabled);
  }

  var API = window.SolarDeepSky = {
    isEnabled: function () { return enabled; },
    setEnabled: function (on, silent) {
      enabled = !!on;
      if (window.DEEPSKY) window.DEEPSKY.setEnabled(enabled);
      if (!enabled && window.GALAXY && window.GALAXY.level && window.GALAXY.level() > 0.05) {
        window.GALAXY.flyHome();      /* 关掉深空时别把人留在银河视角 */
      }
      if (!silent) {
        if (window.SOLAR_APP && window.SOLAR_APP.toast) {
          window.SOLAR_APP.toast(enabled ? '深空内容已打开' : '深空内容已关闭 · 只显示太阳系');
        }
      }
      sync();
      return enabled;
    },
    toggle: function () { return API.setEnabled(!enabled); },
    open: function (key) { openViewer(key); },
    markSel: markSel
  };

  /* ---------- 高清查看器 ---------- */
  function ensureViewer() {
    if (viewer) return viewer;
    injectStyle();
    viewer = el('div', null);
    viewer.id = 'dsViewer';
    viewer.innerHTML = '<div class="dsv-x" role="button" aria-label="关闭">×</div>' +
      '<div class="dsv-body"></div><div class="dsv-tip">点击空白处或右上角关闭</div>';
    viewer.addEventListener('click', function (e) {
      if (e.target === viewer || e.target.className === 'dsv-x') closeViewer();
    });
    document.body.appendChild(viewer);
    return viewer;
  }

  function closeViewer() {
    if (!viewer) return;
    viewer.classList.remove('on');
    var b = viewer.querySelector('.dsv-body');
    if (b) b.innerHTML = '';          /* 释放大图位图 */
  }

  /* 高清原图是独立文件（deepsky/hi/<key>.jpg），打开时才请求、关闭即释放，
     不占启动时间也不吃常驻内存 */
  function openViewer(key) {
    var o = (window.DEEPSKY_OBJECTS || []).filter(function (x) { return x.k === key; })[0];
    if (!o) return;
    var card = document.querySelector('.ds-card');   /* 大图打开时收起文字卡，避免叠两层 */
    if (card) card.style.display = 'none';
    ensureViewer();
    viewer.classList.add('on');
    var body = viewer.querySelector('.dsv-body');
    body.innerHTML = '<div class="dsv-load">正在载入官方高清原图…</div>';
    var info = '<div class="dsv-info">' +
      '<div><span class="dsv-name">' + o.cn + '</span>' +
      '<span class="dsv-en">' + o.en + '</span></div>' +
      '<div class="dsv-meta">' + o.type + ' · ' + o.dist + ' · ' + o.size +
      (o.realArcmin ? ' · 真实视直径 ' + o.realArcmin + '′' : '') + '</div>' +
      '<div class="dsv-note">' + o.note + '</div>' +
      '<div class="dsv-credit">图像来源：' + (o.credit || 'NASA') + '</div></div>';
    var img = el('img', 'dsv-img');
    img.alt = o.cn;
    img.onload = function () {
      body.innerHTML = '';
      body.appendChild(img);
      body.insertAdjacentHTML('beforeend', info);
    };
    img.onerror = function () {
      /* 没有独立原图时退回贴片（仍是官方图，只是分辨率低一些） */
      var src = (window.DEEPSKY_TEXTURES || {})[key];
      if (!src) { body.innerHTML = '<div class="dsv-load">该天体暂无高清原图</div>' + info; return; }
      img.onerror = null;
      img.src = src;
    };
    img.src = 'deepsky/hi/' + key + '.jpg';
  }

  /* ---------- 入口：full-app.js 在 SOLAR_APP 就绪后调用 ---------- */
  window.DEEPSKY_UI = function () {
    injectStyle();
    buildTop();
    if (window.GALAXY) {
      var gb = $('gxBtn');
      if (!gb && $('top')) {
        gb = el('button', 'btn', '◎ 银河系');
        gb.id = 'gxBtn';
        gb.type = 'button';
        gb.title = '拉远到银河系全景 / 回到太阳系';
        gb.addEventListener('click', function (e) {
          e.stopPropagation();
          if (window.GALAXY.level() > 0.55) window.GALAXY.flyHome();
          else window.GALAXY.flyTo();
        });
        $('top').appendChild(gb);
      }
    }
    buildList();
    enabled = window.DEEPSKY ? window.DEEPSKY.isEnabled() : true;
    sync();
  };

  /* 页面脚本可能先于此文件完成加载：DOM 就绪后自行补建 UI */
  function boot() {
    if (window.SOLAR_APP && window.DEEPSKY) window.DEEPSKY_UI();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(boot, 300); });
  } else setTimeout(boot, 300);

  /* 银河尺度层启动 */
  (function () {
    var t = setInterval(function () {
      var A = window.SOLAR_APP;
      if (!A || !window.GALAXY) return;
      clearInterval(t);
      if (!window.GALAXY.ready()) {
        window.GALAXY.init({ THREE: A.THREE, scene: A.scene, camera: A.camera, controls: A.controls });
      }
    }, 150);
  })();
})();
