/* 太阳系3D观测台 · 离线缓存 Service Worker v1.10.1
   仅 HTTPS 生效。点击页面「离线」按钮后预缓存全部资源，此后断网可用。 */
var CACHE = 'solar3d-v1.10.1';
var ASSETS = [
  "./index.html",
  "./index-full.html",
  "./vendor/three.min.js",
  "./vendor/OrbitControls.js",
  "./textures.js",
  "./astronomy.js",
  "./full-data.js",
  "./full-app.js",
  "./deepsky-data.js",
  "./deepsky-textures.js",
  "./deep-sky.js",
  "./galactic-scale.js",
  "./deep-sky-ui.js",
  "./apple-touch-icon.png",
  "./deepsky/andromeda.jpg",
  "./deepsky/carina.jpg",
  "./deepsky/catseye.jpg",
  "./deepsky/centaurus.jpg",
  "./deepsky/crab.jpg",
  "./deepsky/deepfield.jpg",
  "./deepsky/eagle.jpg",
  "./deepsky/hi/andromeda.jpg",
  "./deepsky/hi/carina.jpg",
  "./deepsky/hi/catseye.jpg",
  "./deepsky/hi/centaurus.jpg",
  "./deepsky/hi/crab.jpg",
  "./deepsky/hi/deepfield.jpg",
  "./deepsky/hi/horsehead.jpg",
  "./deepsky/hi/lagoon.jpg",
  "./deepsky/hi/lmc.jpg",
  "./deepsky/hi/milkyway.jpg",
  "./deepsky/hi/orion.jpg",
  "./deepsky/hi/pillars.jpg",
  "./deepsky/hi/pleiades.jpg",
  "./deepsky/hi/quintet.jpg",
  "./deepsky/hi/ring.jpg",
  "./deepsky/hi/rosette.jpg",
  "./deepsky/hi/sombrero.jpg",
  "./deepsky/hi/southernring.jpg",
  "./deepsky/hi/trifid.jpg",
  "./deepsky/hi/veil.jpg",
  "./deepsky/hi/whirlpool.jpg",
  "./deepsky/horsehead.jpg",
  "./deepsky/lagoon.jpg",
  "./deepsky/lmc.jpg",
  "./deepsky/milkyway.jpg",
  "./deepsky/orion.jpg",
  "./deepsky/pillars.jpg",
  "./deepsky/pleiades.jpg",
  "./deepsky/quintet.jpg",
  "./deepsky/ring.jpg",
  "./deepsky/rosette.jpg",
  "./deepsky/sombrero.jpg",
  "./deepsky/southernring.jpg",
  "./deepsky/trifid.jpg",
  "./deepsky/veil.jpg",
  "./deepsky/whirlpool.jpg",
  "./galaxy-tex.js",
  "./index-galaxy.html",
  "./ios-bridge.js",
  "./ios.css"
];

self.addEventListener('install', function(e){
  // 安装时先缓存应用外壳，保证立即接管；大文件由按钮触发逐批缓存
  e.waitUntil(
    caches.open(CACHE).then(function(c){
      return Promise.all(ASSETS.slice(0, 6).map(function(u){
        return c.add(u).catch(function(){});
      }));
    }).then(function(){ return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function(e){
  e.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.map(function(k){
        return (k === CACHE) ? null : caches.delete(k);
      }));
    }).then(function(){ return self.clients.claim(); })
  );
});

// 缓存优先：命中缓存直接返回，否则走网络并顺手缓存
self.addEventListener('fetch', function(e){
  var req = e.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch(err){ return; }
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    caches.match(req).then(function(hit){
      if (hit) return hit;
      return fetch(req).then(function(res){
        if (res && res.status === 200 && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE).then(function(c){ c.put(req, copy).catch(function(){}); });
        }
        return res;
      }).catch(function(){
        if (req.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    })
  );
});

// 按钮点击后触发：逐个下载并缓存，实时回报进度
self.addEventListener('message', function(e){
  var d = e.data || {};
  if (d.type !== 'PRECACHE') return;
  var client = e.source;
  var done = 0, fail = [];
  var list = ASSETS.slice();

  function progress(name, state){
    if (client && client.postMessage) {
      client.postMessage({type:'PROGRESS', done:done, total:list.length, name:name, state:state});
    }
  }
  function step(){
    if (done >= list.length) {
      if (client && client.postMessage) {
        client.postMessage({type:'DONE', fail:fail, total:list.length});
      }
      return;
    }
    var u = list[done];
    fetch(new Request(u, {cache:'reload'})).then(function(res){
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return caches.open(CACHE).then(function(c){ return c.put(u, res.clone()); });
    }).then(function(){
      done++; progress(u, 'ok'); setTimeout(step, 0);
    }).catch(function(err){
      fail.push(u); done++; progress(u, 'fail'); setTimeout(step, 0);
    });
  }
  step();
});
