/* ============================================================
   太阳系全要素 3D 运行图 —— 引擎
   · 连续比例系统：观赏 → 100% 真实（轨道距离 / 天体尺寸各自可调）
   · 统一尺寸比例：行星、矮行星、卫星、彗核共用同一个 km→单位系数 K，R = 真实半径 × K，
     天体之间的尺寸比在任何滑杆位置都等于真实比；K = 1×10⁻⁶ 即完全真实 1:1
   · 对数深度 + 动态 near/far + 屏幕空间定位光点，解决 6500 倍尺度差
   ============================================================ */
(function(){
'use strict';

const D = window.FULL_DATA, TEXRAW = window.SOLAR_TEXTURES, A = window.SOLAR_ASTRO;
const $ = s => document.querySelector(s), $$ = s => Array.prototype.slice.call(document.querySelectorAll(s));
const D2R = Math.PI/180, AU_KM = 149597870.7, KM_UNIT = 1e6;
/* 金星改用可见光硫酸云顶；海王星使用 2024 真彩重定标版本；土星环用 Cassini 实测环缝 */
/* 太阳观赏态直接用原始 2K 影像（橙红、米粒组织与活动区完整），
   完全真实 1:1 才切到按 5,778 K 白平衡校正过的 m_sun_true。
   金星改用麦哲伦雷达重建的地表，橙褐色构造比接近无纹理的云顶更能辨认。 */
const TEXMAP = {sun:'m_sun_true.jpg',sunVis:'2k_sun.jpg',mercury:'2k_mercury.jpg',venus:'2k_venus_surface.jpg',
 earth:'2k_earth_daymap.jpg',clouds:'2k_earth_clouds.jpg',mars:'2k_mars.jpg',jupiter:'2k_jupiter.jpg',
 saturn:'2k_saturn.jpg',ring:'m_ring_saturn.png',uranus:'2k_uranus.jpg',neptune:'m_neptune_true.jpg',
 moon:'2k_moon.jpg',stars:'2k_stars_milky_way.jpg',pluto:'pluto_real.jpg'};
/* 同一文件共用一张 Texture：为别名键建立映射，避免重复加载或退回程序化纹理 */
const TEXALIAS={};
Object.keys(A.TEXKEYS).forEach(k=>{
  const f=A.TEXKEYS[k];let hit=null;
  Object.keys(TEXMAP).forEach(x=>{if(TEXMAP[x]===f)hit=x;});
  if(hit)TEXALIAS[k]=hit;
  else if(TEXMAP[k]===undefined)TEXMAP[k]=f;
});
/* 贴图按需加载：只有主行星与环在启动时解码，其余天体在「被看得见 / 被聚焦」时才载入。
   这样贴图可以全部用原生最高分辨率（2048），而显存与内存占用反而低于全量预载。 */
const TEX = {}, TEXPEND = {}, TEXREF = {};      // TEXREF: 键 -> 使用该贴图的材质
const EAGER_TEX = new Set(['sun','sunVis','mercury','venus','earth','clouds','mars','jupiter',
  'saturn','ring','uranus','neptune','moon','stars','pluto',
  'ringUranus','ringJupiter','ringNeptune','ringHaumea','ringQuaoar','ringMakemake','ringSaturn']);
let texLoader = null;
function bindTex(key, holder){(TEXREF[key]||(TEXREF[key]=[])).push(holder);}
function applyTex(key){
  const t=TEX[key];if(!t)return;
  (TEXREF[key]||[]).forEach(h=>{
    h.mat.map=t;
    if(h.mat.color)h.mat.color.setHex(0xffffff);
    h.mat.needsUpdate=true;
  });
}
function ensureTex(key){
  if(!key||TEX[key]||TEXPEND[key]||!TEXMAP[key]||!texLoader)return;
  // 同一文件若已由别的键加载，直接复用，避免重复解码
  const f=TEXMAP[key];
  const shared=Object.keys(TEX).find(k=>TEXMAP[k]===f);
  if(shared){TEX[key]=TEX[shared];applyTex(key);return;}
  TEXPEND[key]=true;
  const t=texLoader.load(TEXRAW[f],()=>{
    t.encoding=THREE.sRGBEncoding;t.anisotropy=8;
    TEX[key]=t;delete TEXPEND[key];applyTex(key);
  },undefined,()=>{delete TEXPEND[key];});
}

/* ---------- 状态 ---------- */
const S = {orbitReal:0, sizeReal:0, paused:false, speed:12, simDays:0, cruise:false,
           follow:null, selected:null, tween:null, tourActive:false, tourTimer:null, tourIdx:0,
           markers:true, recorder:null, recChunks:[], recStart:0, lastFrame:0};
const opts = {belts:{main:true,trojan:true,kuiper:true,scattered:true,centaur:true,neptuneTrojan:true,oort:false},
              orbits:true,labels:true,moons:true,stars:true,grid:false,cruise:false};
let renderer,scene,camera,controls,starSphere,gridRef,markerPts,markerGeo,markerArr;
let glintPts=null,glintRec=null;   // 屏幕空间补点：小于 2.6px 的天体标出可见光点
let sunBody=null,sunRealMode=null; // 观赏态原始橙红 2K 影像 / 真实 1:1 官方白黄
let pxKGlobal=1000;               // 当前帧「场景单位 → 屏幕像素」系数，供标签定位复用
let bodies=[],moons=[],beltRecs=[],orbitLines=[],cometTails=[],labels=[],pickables=[],navItems=[];
let raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2(),lastFollowPos=new THREE.Vector3();
let frameN=0;
/* 动态分辨率状态：qScale 是像素比倍率，帧时超预算就降、富余就升（有滞回，不会抖） */
const PERF_BASE=/[?&]perf=base/.test(location.search);   // 仅用于 A/B 实测，正常打开不触发
const PERF_LOCK=/[?&]perf=lock/.test(location.search);   // 锁定像素比 1.25、不启用动态分辨率（对照用）
const DPR_MAX=PERF_BASE?Math.min(window.devicePixelRatio||1,2):Math.min(window.devicePixelRatio||1,1.25);
let qScale=1, qCool=0, qAvgMs=16;
let _discCache=null,_discCacheKey=-1;
function applyPixelRatio(){
  renderer.setPixelRatio(DPR_MAX*qScale);
  renderer.setSize(window.innerWidth,window.innerHeight);
}
const _v=new THREE.Vector3(),_v2=new THREE.Vector3(),_v3=new THREE.Vector3(),_y=new THREE.Vector3(0,1,0);

/* ---------- 工具 ---------- */
function rng(seed){return function(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};}
function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('show');clearTimeout(t._t);t._t=setTimeout(()=>t.classList.remove('show'),2400);}
function fmt(n,d){return Number(n).toLocaleString('zh-CN',{minimumFractionDigits:d,maximumFractionDigits:d});}
function fmtSci(n){if(n>=1e6)return n.toExponential(2).replace('e+','×10^');return fmt(n,0);}
function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
function logLerp(a,b,t){if(a<=0||b<=0)return 0;if(t<=0)return a;if(t>=1)return b;return Math.exp(Math.log(a)*(1-t)+Math.log(b)*t);}
/* 纯几何插值：入参是「长度/倍数」而非半径，不需要正数保护（对数本身是负的） */
function geoLerp(a,b,t){if(t<=0)return a;if(t>=1)return b;return Math.exp(Math.log(a)*(1-t)+Math.log(b)*t);}
function solveKepler(M,e){let E=M;for(let k=0;k<7;k++)E-=(E-e*Math.sin(E)-M)/(1-e*Math.cos(E));return E;}
function orbitalPos(a,e,inc,node,peri,M0,P,t,out){
  const M=(M0*D2R+2*Math.PI*t/P)%(Math.PI*2),E=solveKepler(M,e);
  const nu=2*Math.atan2(Math.sqrt(1+e)*Math.sin(E/2),Math.sqrt(1-e)*Math.cos(E/2));
  const r=a*(1-e*Math.cos(E)),u=nu+peri*D2R,O=node*D2R,ii=inc*D2R;
  const xe=r*(Math.cos(O)*Math.cos(u)-Math.sin(O)*Math.sin(u)*Math.cos(ii));
  const ye=r*(Math.sin(O)*Math.cos(u)+Math.cos(O)*Math.sin(u)*Math.cos(ii));
  const ze=r*(Math.sin(u)*Math.sin(ii));
  return out.set(xe,ze,ye);
}
function currentAU(o,t){
  const M=(o.M0*D2R+2*Math.PI*t/o.P)%(Math.PI*2),E=solveKepler(M,o.e);
  return o.a*(1-o.e*Math.cos(E));
}
function dateStr(days){const d=new Date(Date.UTC(2000,0,1,12)+days*86400000);
  return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0');}

/* ---------- 比例系统（核心） ----------
   统一比例：行星、矮行星、卫星、彗核共用同一个「单位/公里」系数 K，半径 = 真实半径 × K。
   滑杆只改变 K 这一个数：0% = 观赏（K 由当前轨道布局反推，取所有约束里最紧的一条，
   保证任何天体都塞不进相邻轨道）；100% = K 恰好命中 1/KM_UNIT，每颗天体的半径都
   严格等于真实半径。于是任意滑杆位置下，天体之间的尺寸比都等于真实比，可以直接横向量比大小。
   太阳是唯一例外：真实太阳半径是地球的 109 倍，在压缩轨道下按统一 K 会盖住整个内行星区，
   故显示半径单独限幅（水星轨道的 34%），该限幅在 100% 时自动失效。 */
const K_REAL=1/KM_UNIT, SUN_KM=696340;
function visOrbit(a){return 30*Math.pow(a,0.45);}
function realOrbit(a){return a*AU_KM/KM_UNIT;}
function realRadius(rKm){return rKm/KM_UNIT;}
let _k0=null,_k0Key='';
function fitK0(){
  const key=S.orbitReal.toFixed(4)+'/'+bodies.length;
  if(_k0!==null&&_k0Key===key)return _k0;
  let k=Infinity;
  const sunCap=0.34*orbitR(0.387);                     // 太阳显示半径上限
  const pl=bodies.filter(b=>b.kind==='planet'&&b.def.a>0).sort((a,b)=>a.def.a-b.def.a);
  for(let i=0;i<pl.length;i++){
    const r=pl[i].def.radius||pl[i].def.r,oi=orbitR(pl[i].def.a);
    const prev=i>0?orbitR(pl[i-1].def.a):0;
    const next=i<pl.length-1?orbitR(pl[i+1].def.a):oi*1.3;
    k=Math.min(k,Math.min(oi-prev,next-oi)*.40/r);      // 不得压到相邻轨道
    k=Math.min(k,sunCap*.98/r);                         // 行星不得比太阳显示半径还大
  }
  _k0=Math.max(k,K_REAL);_k0Key=key;return _k0;
}
function sizeK(){return geoLerp(fitK0(),K_REAL,S.sizeReal);}
function orbitR(a){return a<=0?0:logLerp(visOrbit(a),realOrbit(a),S.orbitReal);}
function bodyR(rKm){return rKm*sizeK();}
function sunR(){return Math.min(SUN_KM*sizeK(),0.34*orbitR(0.387));}
function kmPerUnit(){return AU_KM/Math.max(1e-9,orbitR(1));}   // 按地球轨道折算
function pxKm(){const d=camera.position.distanceTo(controls.target);
  return 2*d*Math.tan(camera.fov*D2R/2)/window.innerHeight*kmPerUnit();}
function sceneExtent(){return orbitR(50)*1.45;}
function fullViewDist(){return sceneExtent()*1.38;}

/* ---------- 程序化贴图（无实拍拼图天体：以月球真实影像为底 + 真实反照率着色） ---------- */
function procTexture(hex,kind,seed){
  const c=document.createElement('canvas');c.width=384;c.height=192;
  const g=c.getContext('2d');
  try{g.drawImage(TEX.moon.image,0,0,384,192);}catch(e){g.fillStyle=hex;g.fillRect(0,0,384,192);}
  const im=g.getImageData(0,0,384,192),d=im.data,col=new THREE.Color(hex);
  const R=col.r*255,G=col.g*255,B=col.b*255,r=rng(seed*7919+17);
  for(let p=0;p<d.length;p+=4){
    let l=(d[p]*.299+d[p+1]*.587+d[p+2]*.114)/255;
    l=Math.pow(l,kind==='ice'?.58:kind==='dark'?.72:.95)*1.22;
    const f=kind==='dark'?.72:1;
    d[p]=Math.min(255,R*l*f);d[p+1]=Math.min(255,G*l*f);d[p+2]=Math.min(255,B*l*f);
  }
  g.putImageData(im,0,0);
  if(kind==='ice'){
    g.globalAlpha=.3;g.strokeStyle='#8a6c58';g.lineWidth=1;
    for(let n=0;n<20;n++){let x=r()*384,y=r()*192;g.beginPath();g.moveTo(x,y);
      for(let s=0;s<4;s++){x+=(r()-.5)*54;y+=(r()-.5)*20;g.lineTo(x,y);}g.stroke();}
    g.globalAlpha=1;
  }
  if(kind==='red'){
    g.globalAlpha=.22;g.fillStyle='#7a2418';
    for(let n=0;n<28;n++){g.beginPath();g.arc(r()*384,r()*192,3+r()*14,0,7);g.fill();}g.globalAlpha=1;
  }
  if(kind==='dark'){
    g.globalAlpha=.35;
    for(let n=0;n<60;n++){g.fillStyle=r()>.5?'#15120f':'#3a332c';
      g.beginPath();g.arc(r()*384,r()*192,1+r()*9,0,7);g.fill();}
    g.globalAlpha=1;
  }
  const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;return t;
}
const procCache={};
function texKeyFor(o){
  const k=A.texKey(o.en||o.name);
  if(k&&TEXMAP[k])return k;
  if(o.tex&&TEXMAP[o.tex])return o.tex;
  return null;
}
function texFor(o){
  // 优先使用探测器实测全球影像拼图（按天体英文名）
  const k=A.texKey(o.en||o.name);
  if(k&&TEX[k])return TEX[k];
  if(o.tex&&TEX[o.tex])return TEX[o.tex];
  const key=(o.color||'#888')+'|'+(o.tex||'x');
  if(!procCache[key]){
    const kind=/pluto|ceres|vesta|pallas|hygiea|psyche|juno|eunomia/.test(o.tex||'')?'rock':
      /eris|haumea|makemake/.test(o.tex||'')?'ice':/gonggong|sedna|quaoar|orcus|ixion/.test(o.tex||'')?'red':'dark';
    procCache[key]=procTexture(o.color||'#888',kind,Object.keys(procCache).length+3);
  }
  return procCache[key];
}
function glowSprite(rgb,size,opacity){
  const c=document.createElement('canvas');c.width=c.height=128;
  const g=c.getContext('2d');
  const gr=g.createRadialGradient(64,64,0,64,64,64),a=v=>rgb.replace('rgb(','rgba(').replace(')',','+v+')');
  gr.addColorStop(0,'rgba(255,250,230,.95)');gr.addColorStop(.14,a('.75'));
  gr.addColorStop(.38,a('.22'));gr.addColorStop(.7,a('.05'));gr.addColorStop(1,'rgba(0,0,0,0)');
  g.fillStyle=gr;g.fillRect(0,0,128,128);
  const s=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(c),transparent:true,
    blending:THREE.AdditiveBlending,depthWrite:false,opacity:opacity}));
  s.scale.set(size,size,1);return s;
}

/* 圆形软点贴图：PointsMaterial 默认画正方形，放大后是一片小方格 */
const _dotCache={};
function softDot(){
  if(_dotCache.t)return _dotCache.t;
  const c=document.createElement('canvas');c.width=c.height=64;
  const g=c.getContext('2d');
  const gr=g.createRadialGradient(32,32,0,32,32,32);
  gr.addColorStop(0,'rgba(255,255,255,1)');
  gr.addColorStop(.38,'rgba(255,255,255,.85)');
  gr.addColorStop(.75,'rgba(255,255,255,.18)');
  gr.addColorStop(1,'rgba(255,255,255,0)');
  g.fillStyle=gr;g.fillRect(0,0,64,64);
  _dotCache.t=new THREE.CanvasTexture(c);
  return _dotCache.t;
}

/* ---------- 场景 ---------- */
function initScene(){
  renderer=new THREE.WebGLRenderer({canvas:$('#scene'),antialias:PERF_BASE,logarithmicDepthBuffer:true,
    powerPreference:'high-performance'});
  /* 像素比与动态分辨率：所有天体、贴图、标注、点云一个都不少，只调「屏幕像素数」。
   * 1) 上限 1.25：HiDPI 屏上 retina 的 2.0 对 3D 场景没有可见收益，却要渲染 2.6 倍像素；
   * 2) 运行时按实测帧时在 0.62~1.0 之间浮动，弱显卡自动降到能跑满帧的分辨率。 */
  renderer.setPixelRatio(DPR_MAX*qScale);
  renderer.setSize(window.innerWidth,window.innerHeight);
  renderer.outputEncoding=THREE.sRGBEncoding;
  /* ACES 电影级色调映射：太阳光照强度必须足够高（点光源 2.4）才让远处的暗天体可见，
   * 但那样一来高反照率天体（阋神星 0.96、妊神星 0.51）会整片削平成一个白球，
   * 贴图上的地形全部丢失。ACES 把 >1 的亮度压回可见范围，保留高光层次。 */
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.02;
  scene=new THREE.Scene();scene.background=new THREE.Color(0x02040a);
  camera=new THREE.PerspectiveCamera(48,window.innerWidth/window.innerHeight,1e-6,2e6);
  const dist=fullViewDist();camera.position.set(0,dist*.44,dist*.9);
  controls=new THREE.OrbitControls(camera,renderer.domElement);
  controls.enableDamping=true;controls.dampingFactor=.055;
  controls.minDistance=1e-8;controls.maxDistance=1e8;controls.target.set(0,0,0);
  scene.add(new THREE.AmbientLight(0x4a5a78,.45));
  scene.add(new THREE.PointLight(0xfff2dc,2.4,0,0));
  const st=TEX.stars;st.encoding=THREE.sRGBEncoding;
  starSphere=new THREE.Mesh(new THREE.SphereGeometry(1,40,20),
    new THREE.MeshBasicMaterial({map:st,side:THREE.BackSide,depthWrite:false,depthTest:false}));
  starSphere.renderOrder=-10;starSphere.frustumCulled=false;scene.add(starSphere);
  const r=rng(20261107),sp=[];
  for(let n=0;n<3000;n++){const th=r()*6.283,ph=Math.acos(2*r()-1),rr=.7+r()*.3;
    sp.push(rr*Math.sin(ph)*Math.cos(th),rr*Math.cos(ph),rr*Math.sin(ph)*Math.sin(th));}
  const sg=new THREE.BufferGeometry();sg.setAttribute('position',new THREE.Float32BufferAttribute(sp,3));
  const stars=new THREE.Points(sg,new THREE.PointsMaterial({color:0xbcd6ff,size:1.4,sizeAttenuation:false,
    map:softDot(),alphaTest:.02,transparent:true,opacity:.6,depthWrite:false,depthTest:true}));
  // 星点必须参与深度测试，否则会穿透行星圆盘形成"贴在星球表面的闪烁白点"
  stars.renderOrder=-9;stars.frustumCulled=false;scene.add(stars);starSphere.userData.stars=stars;
  gridRef=new THREE.GridHelper(1,36,0x2b4a72,0x1b2c46);
  gridRef.material.transparent=true;gridRef.material.opacity=.28;gridRef.visible=false;scene.add(gridRef);
}

/* ---------- 通用天体对象 ---------- */
let BODY_SEQ=0;
function makeBody(o,kind,parent){
  const b={id:BODY_SEQ++,kind:kind,def:o,cn:o.name||o.cn,en:o.en,color:o.color||'#aaa',
    parent:parent||null,R:1,world:new THREE.Vector3(),cat:kind};
  const group=new THREE.Group();scene.add(group);
  const tilt=new THREE.Group();tilt.rotation.z=(o.tilt||0)*D2R;group.add(tilt);
  const w=kind==='moon'?48:kind==='comet'?48:kind==='asteroid'?48:72;
  const sph=A.makeGeometry(THREE,o.en||o.name||o.cn,w,Math.round(w*.7));
  // 实测三轴比 + 行星实测扁率（NASA Planetary Fact Sheet）
  const ax=A.axisOf(o.en||o.name||o.cn),flat=(o.id&&A.FLAT[o.id])||1;
  b.shape=[ax[0],ax[1]*flat,ax[2]];
  const isSun=o.name==='太阳'||o.id==='sun';
  let mat,tk=null;
  if(isSun){
    mat=new THREE.MeshBasicMaterial({map:TEX.sun});
  }else{
    tk=texKeyFor(o);
    const ready=tk&&TEX[tk];
    if(tk){
      // 高清贴图按需解码：先用天体本色占位，可见/被聚焦时再换成实测贴图
      mat=new THREE.MeshStandardMaterial({map:ready?TEX[tk]:null,roughness:1,metalness:0});
      if(!ready){mat.color.set(o.color||'#888');bindTex(tk,{mat:mat});}
    }else{
      mat=new THREE.MeshStandardMaterial({map:texFor(o),roughness:1,metalness:0});
    }
  }
  const mesh=new THREE.Mesh(sph,mat);tilt.add(mesh);
  /* 卫星夜面加一点自发光：真实月球夜面有地球反照（earthshine）微光，
     完全不补光时月球在深空里就是一团纯黑。系数必须很小——0.22 会把暗部整体抬亮、
     环形山与月海的层次全部压平，看着像一只白灰球。 */
  if(kind==='moon'&&mat.emissive)mat.emissive.set(o.color||'#888').multiplyScalar(.06);
  b.group=group;b.tilt=tilt;b.mesh=mesh;b.texKey=tk;b.isSun=isSun;
  mesh.userData.body=b;pickables.push(mesh);
  const moonRoot=new THREE.Group();group.add(moonRoot);b.moonRoot=moonRoot;b.sats=[];
  b.label=makeLabel(o.name||o.cn,kind,b);
  bodies.push(b);
  return b;
}
function makeLabel(txt,kind,obj){
  const el=document.createElement('div');
  el.className='lbl'+(kind==='moon'?' moon':'')+(kind==='dwarf'?' cat-dwarf':'')+
    (kind==='comet'?' cat-comet':'')+(kind==='asteroid'?' cat-ast':'');
  el.textContent=txt;
  el.addEventListener('click',e=>{e.stopPropagation();select(obj);focus(obj);});
  $('#labels').appendChild(el);labels.push(el);return el;
}

/* ---------- 轨道线（单位椭圆 + scale，比例切换无需重建几何） ---------- */
function makeOrbitLine(o,color,opacity){
  if(!o.a||o.a<=0)return null;
  const pts=[],N=280;
  for(let k=0;k<=N;k++){
    const M=k/N*6.283,E=solveKepler(M,o.e);
    const nu=2*Math.atan2(Math.sqrt(1+o.e)*Math.sin(E/2),Math.sqrt(1-o.e)*Math.cos(E/2));
    const rr=1-o.e*Math.cos(E),u=nu+o.peri*D2R,O=o.node*D2R,ii=o.i*D2R;
    const xe=rr*(Math.cos(O)*Math.cos(u)-Math.sin(O)*Math.sin(u)*Math.cos(ii));
    const ye=rr*(Math.sin(O)*Math.cos(u)+Math.cos(O)*Math.sin(u)*Math.cos(ii));
    const ze=rr*(Math.sin(u)*Math.sin(ii));
    pts.push(new THREE.Vector3(xe,ze,ye));
  }
  const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({color:new THREE.Color(color),transparent:true,opacity:opacity||.26,
      depthWrite:false}));
  line.frustumCulled=false;scene.add(line);
  const rec={line:line,a:o.a,color:color};orbitLines.push(rec);return rec;
}

/* ---------- 卫星 ---------- */
/* 主要卫星的轨道倾角（相对母天体赤道面，度）。未列出的取 1.2°，避免全部严格共面显得刻意。
   逆行卫星（海卫一、土卫九）真实倾角 >90°，视觉上按小倾角处理，逆行由 retro 标记表达。 */
const SAT_INC={Moon:5.145,Io:.04,Europa:.47,Ganymede:.20,Callisto:.19,Titan:.35,
  Rhea:.35,Dione:.02,Tethys:1.09,Enceladus:.02,Mimas:1.57,Iapetus:15.5,
  Triton:157,Phoebe:175,Charon:.08,Phobos:1.08,Deimos:1.79,
  Miranda:4.34,Ariel:.26,Umbriel:.13,Oberon:.07,Titania:.34,
  Dysnomia:12,Weywot:14,Hiiaka:11,Namaka:13};
function addSatellites(parent,list,kind){
  const minA=Math.min.apply(null,list.map(m=>m[2])),maxA=Math.max.apply(null,list.map(m=>m[2]));
  const la=Math.log(minA),lb=Math.log(maxA);
  const pR=parent.def.radius||parent.def.r||6371;
  const isDwarf=parent.kind==='dwarf',dr=isDwarf?DWARF_RINGS[parent.def.en]:null;
  // 允许的最小轨道：不能嵌进本体，也不能压在本体环系上
  let rMin=1.45;
  if(dr)rMin=Math.max.apply(null,dr.map(c=>c.outer))+0.22;
  const pr=PLANET_RINGS[parent.def.id];
  if(pr)rMin=Math.max(rMin,Math.max.apply(null,pr.map(c=>c.outer))+.12);  // 土卫二等内卫星原来嵌在环里
  if(list.length===1)rMin=Math.max(rMin,isDwarf?3.4:1.9);
  let lastMul=0;
  list.forEach((m,i)=>{
    const cn=m[0],en=m[1],akm=m[2],rkm=m[3],P=m[4],col=m[5]||'#999',typ=m[6]||'rock';
    const t=(Math.log(akm)-la)/((lb-la)||1);
    const b=makeBody({cn:cn,en:en,radius:rkm,color:col,
      tex:en==='Moon'?'moon':(typ==='ice'?'ice':typ==='sulfur'?'io':'rock'),tilt:0},'moon',parent);
    b.akm=akm;b.rkm=rkm;b.P=P;b.t=t;b.typ=typ;
    /* 观赏轨道半径 = 母天体半径 × 倍数（不是绝对单位）。倍数与母天体大小无关，
       统一比例滑杆改变母天体半径时，整个卫星系统会跟着等比缩放，不会嵌进星球里。
       最内侧卫星固定在 2.15 倍母天体半径，外侧按 (a/a最内)^0.5 展开，
       相邻卫星再保证 0.34 倍半径的间隔，避免压缩后几条轨道叠成一条。 */
    const base=Math.max(2.15,rMin),d=akm/minA;
    let mul=base*Math.pow(Math.max(d,1),.5);
    if(i>0)mul=Math.max(mul,lastMul+.34);
    b.orbMul=Math.min(mul,isDwarf?12:13);b.realOrbMul=akm/pR;
    b.visOrb=b.orbMul*pR;b.realOrb=akm/KM_UNIT;    // 兼容旧字段
    lastMul=b.orbMul;
    b.phase=rng(i*97+parent.id*1009+7)()*6.283;
    // 轨道倾角 + 升交点：真实卫星轨道并不与母天体赤道严格共面
    const inc=Math.abs(SAT_INC[en]!==undefined?SAT_INC[en]:1.2);
    b.incR=Math.min(inc,18)*D2R;b.nodeR=rng(i*331+parent.id*617+5)()*6.283;
    b.retro=/Triton|Phoebe|Sinope|Pasiphae|Ananke|Carme|Neso/.test(en);
    // 轨道圈：卫星原来只有跑动的光点、没有轨道线，无法判断轨道是否正确
    // 矮行星的环与卫星轨道圈同屏，轨道线统一压暗、改冷色，避免与暖色环带混淆
    const dwarfP=parent.kind==='dwarf';
    const pts=[];
    for(let k=0;k<=160;k++){const a=k/160*Math.PI*2;pts.push(new THREE.Vector3(Math.cos(a),0,Math.sin(a)));}
    const rl=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({color:new THREE.Color(dwarfP?'#5d7d9c':col),
        transparent:true,opacity:dwarfP?.13:.26,depthWrite:false}));
    parent.group.add(rl);b.orbLine=rl;
    /* 轨道姿态：先按轨道倾角绕 X，再按升交点绕 Y，最后叠加母天体的展示倾角
       （天王星 97.8° 的卫星系统要跟着环一起立起来）。点与轨道圈共用同一四元数。 */
    const pt=clamp((parent.def.tilt||0)*.35,-35,35)*D2R;
    b.quat=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),pt)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),b.nodeR))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),b.incR));
    rl.quaternion.copy(b.quat);
    parent.sats.push(b);moons.push(b);
  });
}
function addIrregularMoons(parent,n,seed){
  if(n<=0)return;
  const r=rng(seed),arr=new Float32Array(n*3),list=[];
  const pR=parent.def.radius||parent.def.r||6371;
  for(let i=0;i<n;i++){
    // 同样按母天体半径的倍数存：滑杆改变母天体大小时，不规则卫星云跟着缩放
    const q=Math.pow(r(),1.7),mul=10+26*q;
    const realMul=(5e6+r()*3e7)/pR;
    list.push({mul:mul,realMul:realMul,ph:r()*6.283,inc:(r()-.5)*1.1,node:r()*6.283,
      P:4+900*Math.pow(10+26*q,1.5)/100*(1+r()*.4),retro:r()>.68,r:r});
  }
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(arr,3));
  const pts=new THREE.Points(geo,new THREE.PointsMaterial({color:new THREE.Color(parent.color),size:2,
    sizeAttenuation:false,transparent:true,opacity:.65,depthWrite:false}));
  pts.frustumCulled=false;parent.moonRoot.add(pts);
  const rec={parent:parent,pts:pts,geo:geo,arr:arr,list:list};parent.irr=rec;beltRecs.push({type:'irr',rec:rec});
}

/* ---------- 彗尾 ---------- */
function addCometTail(b){
  const N=110,arr=new Float32Array(N*3),col=new Float32Array(N*3);
  const c=new THREE.Color(b.color),r=rng(b.id*131+9);
  for(let i=0;i<N;i++){
    const u=i/N;col[i*3]=c.r*(1-u*.35);col[i*3+1]=c.g*(1-u*.2);col[i*3+2]=c.b;
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.BufferAttribute(arr,3));
  geo.setAttribute('color',new THREE.BufferAttribute(col,3));
  const pts=new THREE.Points(geo,new THREE.PointsMaterial({size:2.4,sizeAttenuation:false,vertexColors:true,
    transparent:true,opacity:.72,depthWrite:false,blending:THREE.AdditiveBlending}));
  pts.frustumCulled=false;scene.add(pts);
  const rnd=[];for(let i=0;i<N;i++)rnd.push({u:i/N,s:(r()-.5),s2:(r()-.5),j:r()});
  const coma=glowSprite('rgb(150,220,255)',1,.5);scene.add(coma);
  const rec={body:b,pts:pts,geo:geo,arr:arr,rnd:rnd,coma:coma};cometTails.push(rec);return rec;
}

/* ---------- 族群点云 ---------- */
function buildBelt(key,cfg,seed){
  const r=rng(seed),n=cfg.count,arr=new Float32Array(n*3),list=[];
  const gaps=key==='main'?[2.50,2.82,2.96,3.27]:null;
  for(let i=0;i<n;i++){
    let a,e=0,inc,node=r()*6.283,ph=r()*6.283,extra=0;
    if(key==='trojan'||key==='neptuneTrojan'){
      a=cfg.aCenter+(r()-.5)*cfg.aSpread*2;
      const camp=r()>.5?1:-1;
      extra=(camp*60+ (r()-.5)*22)*D2R;
      inc=(r()-.5)*cfg.incMax;e=.02+r()*.09;
    }else if(key==='scattered'){
      a=cfg.aMin+(cfg.aMax-cfg.aMin)*Math.pow(r(),1.8);
      e=cfg.eMin+(cfg.eMax-cfg.eMin)*r();inc=(r()-.5)*cfg.incMax*2;
    }else if(key==='oort'){
      a=cfg.aMin*Math.pow(cfg.aMax/cfg.aMin,r());e=.2+r()*.7;inc=(r()-.5)*cfg.incMax*2;
    }else{
      let guard=0;
      do{a=cfg.aMin+(cfg.aMax-cfg.aMin)*r();guard++;}
      while(gaps&&guard<20&&gaps.some(g=>Math.abs(a-g)<.035));
      e=.02+r()*.18;inc=(r()-.5)*cfg.incMax*2;
    }
    // 奥尔特云为示意外壳，不参与真实比例（否则 5 万 AU 会撑爆深度范围）
    const visA=visOrbit(a),realA=(key==='oort'?visA*2.4:realOrbit(a));
    list.push({a:a,e:e,inc:inc,node:node,ph:ph,extra:extra,
      logV:Math.log(visA),logR:Math.log(realA),
      P:365.256*Math.pow(a,1.5),r:0});
  }
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(arr,3));
  const big=(key==='main'||key==='kuiper');
  const pts=new THREE.Points(geo,new THREE.PointsMaterial({color:new THREE.Color(cfg.color),
    size:big?1.35:1.7,sizeAttenuation:false,transparent:true,
    opacity:key==='oort'?.35:(big?.5:.72),depthWrite:false}));
  pts.frustumCulled=false;pts.visible=opts.belts[key];scene.add(pts);
  const rec={key:key,cfg:cfg,pts:pts,geo:geo,arr:arr,list:list};beltRecs.push({type:'belt',rec:rec});return rec;
}

/* ---------- 环系统 ----------
   内外半径为「主体半径倍数」，按实测环半径换算；贴图为实测径向环缝条带。
   环挂在 group 而非 tilt：真实轴倾角（天王星 97.8°、妊神星 80°）会让环
   完全侧对相机压成一根线，故展示倾角压缩为真实值的 35%（上限 ±35°）。*/
function addRings(b,cfg,tiltDeg){
  const root=new THREE.Group();
  root.rotation.z=clamp((tiltDeg||0)*.35,-35,35)*D2R;
  b.group.add(root);b.ring=root;b.rings=[];
  cfg.forEach(c=>{
    const inner=c.inner,outer=c.outer;
    const geo=new THREE.RingGeometry(inner,outer,180,1),pos=geo.attributes.position,uv=geo.attributes.uv;
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i),y=pos.getY(i);
      uv.setXY(i,(Math.sqrt(x*x+y*y)-inner)/(outer-inner),.5);
    }
    const rt=TEX[c.tex]||null;if(rt)rt.wrapS=THREE.ClampToEdgeWrapping;
    const rm=new THREE.MeshBasicMaterial(rt
      ?{map:rt,transparent:true,opacity:c.op,side:THREE.DoubleSide,depthWrite:false,depthTest:true}
      :{color:c.color||0x9aa8b4,transparent:true,opacity:c.op,side:THREE.DoubleSide,
        depthWrite:false,depthTest:true});
    const ring=new THREE.Mesh(geo,rm);
    ring.rotation.x=-Math.PI/2;root.add(ring);b.rings.push(ring);
  });
}
const PLANET_RINGS={
  saturn:[{inner:1.11,outer:2.33,tex:'ring',op:.96}],
  uranus:[{inner:1.63,outer:2.01,tex:'ringUranus',op:.90}],
  jupiter:[{inner:1.62,outer:1.98,tex:'ringJupiter',op:.16}],
  neptune:[{inner:1.68,outer:2.58,tex:'ringNeptune',op:.15}]
};
/* 半径按实测值 / 主体半径换算；极窄环为便于观察已适度加宽，信息卡注明 */
/* 矮行星环：实测宽度仅数十公里，为便于观察适度加宽；不透明度取高值，
   否则与卫星轨道圈同屏时几乎分辨不出环带 */
const DWARF_RINGS={
  Haumea:[{inner:2.82,outer:3.04,tex:'ringHaumea',op:.85}],
  Quaoar:[{inner:4.40,outer:4.70,tex:'ringQuaoar',op:.80},
          {inner:7.12,outer:7.54,tex:'ringQuaoar',op:.92}],
  Makemake:[{inner:5.92,outer:6.10,tex:'ringMakemake',op:.50}]
};

/* ---------- 构建全部 ---------- */
function build(){
  // 太阳与行星
  D.planets.forEach((p,idx)=>{
    const b=makeBody(p,p.id==='sun'?'star':'planet',null);b.idx=idx;
    if(p.id==='sun'){
      sunBody=b;
      b.glow=glowSprite('rgb(255,170,60)',1,.85);b.tilt.add(b.glow);
      b.glow2=glowSprite('rgb(255,222,160)',1,.55);b.tilt.add(b.glow2);
    }
    if(p.id==='earth'){
      const c=new THREE.Mesh(new THREE.SphereGeometry(1.016,40,28),
        new THREE.MeshStandardMaterial({map:TEX.clouds,transparent:true,opacity:.4,depthWrite:false,roughness:1}));
      b.tilt.add(c);b.clouds=c;
      const at=new THREE.Mesh(new THREE.SphereGeometry(1.05,40,28),
        new THREE.MeshBasicMaterial({color:0x4fa8ff,transparent:true,opacity:.1,side:THREE.BackSide,depthWrite:false}));
      b.tilt.add(at);b.extraMesh=at;
    }
    const rc=PLANET_RINGS[p.id];
    if(rc)addRings(b,rc,p.tilt);
    if(p.a>0)b.orbitRec=makeOrbitLine(p,p.color,.3);
    if(D.moons[p.id])addSatellites(b,D.moons[p.id],'moon');
    addIrregularMoons(b,p.moons-(D.moons[p.id]?D.moons[p.id].length:0),idx*7919+11);
  });
  // 矮行星
  D.dwarfs.forEach((o,i)=>{
    const b=makeBody(o,'dwarf',null);b.idx=i;
    b.orbitRec=makeOrbitLine(o,o.color,.22);
    const dr=DWARF_RINGS[o.en];
    if(dr)addRings(b,dr,o.tilt);
    if(D.dwarfMoons[o.en])addSatellites(b,D.dwarfMoons[o.en].map(m=>[m[0],m[1],m[2],m[3],m[4],m[5],'rock']),'moon');
  });
  // 命名小行星
  D.asteroids.forEach((o,i)=>{
    const b=makeBody(o,'asteroid',null);b.idx=i;
    b.orbitRec=makeOrbitLine(o,o.color,.15);
  });
  // 彗星
  D.comets.forEach((o,i)=>{
    const b=makeBody(o,'comet',null);b.idx=i;
    b.orbitRec=makeOrbitLine(o,o.color,.2);
    b.tail=addCometTail(b);
  });
  // 族群
  Object.keys(D.belts).forEach((k,i)=>buildBelt(k,D.belts[k],i*3571+401));
  // 定位光点
  const named=bodies.filter(b=>b.kind!=='moon');
  markerArr=new Float32Array(named.length*3);
  const cols=new Float32Array(named.length*3);
  named.forEach((b,i)=>{const c=new THREE.Color(b.color);cols[i*3]=c.r;cols[i*3+1]=c.g;cols[i*3+2]=c.b;});
  markerGeo=new THREE.BufferGeometry();
  markerGeo.setAttribute('position',new THREE.BufferAttribute(markerArr,3));
  markerGeo.setAttribute('color',new THREE.BufferAttribute(cols,3));
  markerPts=new THREE.Points(markerGeo,new THREE.PointsMaterial({size:5.4,sizeAttenuation:false,
    map:softDot(),alphaTest:.02,vertexColors:true,
    transparent:true,opacity:0,depthWrite:false,depthTest:true}));
  markerPts.frustumCulled=false;markerPts.renderOrder=8;scene.add(markerPts);
  markerPts.userData.named=named;markerPts.userData.cols=cols;markerPts.userData.srcCols=cols.slice();
  // 屏幕空间补点：任何比例下，投影后小于阈值的天体都用彩色光点标出位置
  const all=bodies.slice(),N=all.length;
  const ga=new Float32Array(N*3),gc=new Float32Array(N*3),gs=new Float32Array(N*3);
  all.forEach((b,i)=>{const c=new THREE.Color(b.color);
    gs[i*3]=c.r;gs[i*3+1]=c.g;gs[i*3+2]=c.b;});
  const gg=new THREE.BufferGeometry();
  gg.setAttribute('position',new THREE.BufferAttribute(ga,3));
  gg.setAttribute('color',new THREE.BufferAttribute(gc,3));
  gg.setDrawRange(0,0);
  glintPts=new THREE.Points(gg,new THREE.PointsMaterial({size:4.8,sizeAttenuation:false,
    map:softDot(),alphaTest:.02,vertexColors:true,transparent:true,opacity:.92,depthWrite:false,depthTest:true}));
  glintPts.frustumCulled=false;glintPts.renderOrder=9;scene.add(glintPts);
  glintRec={arr:ga,cols:gc,src:gs,geo:gg,bodies:all};
  buildNav();buildToggles();
  applyScale();
}

/* ---------- 导航：每项标注卫星数，分组标注该类总数 ---------- */
function navRow(cn,en,color,obj,belt,sat){
  const el=document.createElement('button');el.className='nav'+(belt?' belt':'');
  const sattxt=sat===undefined?'':(sat===null?' · 卫星未编目':' · '+sat+' 颗卫星');
  const badge=sat===undefined?'':(sat===null?'—':fmt(sat,0));
  el.innerHTML='<span class="dot" style="color:'+color+'"></span>'+
    '<span class="ntext"><b>'+cn+'</b><small>'+en+sattxt+'</small></span>'+
    (badge!==''?'<span class="cnt'+(sat===0||sat===null?' zero':'')+'">'+badge+'</span>':'');
  el.addEventListener('click',()=>{if(S.tourActive)stopTour();if(belt)focusBelt(belt);else{select(obj);focus(obj);}});
  $('#navList').appendChild(el);obj&&(obj.nav=el);navItems.push(el);return el;
}
function head(t,n){const d=document.createElement('div');d.className='ph';
  d.innerHTML='<span>'+t+'</span>'+(n?'<i>共 '+n+'</i>':'');$('#navList').appendChild(d);}
function statBlock(title,sub,rows){
  return '<div class="statTitle"><span>'+title+'</span><em>'+sub+'</em></div><div class="statGrid">'+
    rows.map(r=>'<div title="'+r[2]+'"><b>'+r[1]+'</b><span>'+r[0]+'</span></div>').join('')+'</div>';
}
function buildStats(){
  const st=D.stats;
  const known=[
    ['恒星','1','太阳系唯一恒星'],['行星','8','水星、金星、地球、火星、木星、土星、天王星、海王星'],
    ['IAU 矮行星','5',fmt(st.dwarfPlanetsIAU,0)+' 颗正式认定'],
    ['已确认卫星',fmt(st.planetarySatellites,0),'JPL：含矮行星卫星；八大行星 '+fmt(st.moonsOf8Planets,0)+' 颗'],
    ['小行星',fmt(st.asteroidsTotal,0),'JPL 已编目小行星总数，其中主带 '+fmt(st.mainBelt,0)+' 颗'],
    ['海外天体 TNO',fmt(st.tno,0),'含柯伊伯带、离散盘等'],
    ['彗星',fmt(st.comets,0),'JPL 已编目彗星（含碎片）'],
    ['星际天体','3','奥陌陌、鲍里索夫、3I/ATLAS']];
  const irrTotal=beltRecs.filter(e=>e.type==='irr').reduce((s,e)=>s+e.rec.list.length,0);
  const cloudTotal=Object.keys(D.belts).reduce((s,k)=>s+D.belts[k].count,0);
  $('#statBox').innerHTML=statBlock('已编目天体总数',st.asOf,known)+
    '<div class="statSum">本场景：实体 '+fmt(bodies.length,0)+' 个（主要卫星 '+fmt(moons.length,0)+
    ' 颗）· 编目卫星光点 '+fmt(irrTotal,0)+' · 点云 '+fmt(cloudTotal,0)+' 点 / '+
    Object.keys(D.belts).length+' 群</div>';
}
function buildNav(){
  buildStats();
  head('太阳与八大行星',fmt(D.planets.length,0)+' 颗');
  D.planets.forEach(p=>{const b=bodies.find(x=>x.def===p);navRow(b.cn,b.en,b.color,b,null,p.moons);});
  head('矮行星与大型海外天体',fmt(D.dwarfs.length,0)+' 颗');
  D.dwarfs.forEach(o=>{const b=bodies.find(x=>x.def===o);
    navRow(b.cn,b.en,b.color,b,null,(D.dwarfMoons[o.en]||[]).length);});
  head('命名小行星',fmt(D.asteroids.length,0)+' 颗');
  D.asteroids.forEach(o=>{const b=bodies.find(x=>x.def===o);navRow(b.cn,b.en,b.color,b,null,null);});
  head('彗星',fmt(D.comets.length,0)+' 颗');
  D.comets.forEach(o=>{const b=bodies.find(x=>x.def===o);navRow(b.cn,b.en,b.color,b,null,null);});
  head('小天体族群 · 点击聚焦',fmt(Object.keys(D.belts).length,0)+' 群');
  Object.keys(D.belts).forEach(k=>{
    const o=D.belts[k];navRow(o.cn,'已知 '+fmt(o.known,0)+' 颗',o.color,{navOnly:true},k);
  });
}

/* ---------- 底部族群开关 ---------- */
function buildToggles(){
  const box=$('#toggles');
  Object.keys(D.belts).forEach(k=>{
    const el=document.createElement('button');el.className='toggle'+(opts.belts[k]?' on':'');
    el.innerHTML='<i style="color:'+D.belts[k].color+'"></i>'+D.belts[k].cn;
    el.addEventListener('click',()=>{opts.belts[k]=!opts.belts[k];el.classList.toggle('on',opts.belts[k]);syncPts();});
    box.appendChild(el);
  });
  [['orbits','轨道线'],['labels','名称'],['moons','卫星'],['stars','星空'],
   ['grid','黄道网格'],['cruise','自动巡航']].forEach(pair=>{
    const k=pair[0],el=document.createElement('button');
    el.className='toggle'+(opts[k]?' on':'');el.textContent=pair[1];
    el.addEventListener('click',()=>{opts[k]=!opts[k];el.classList.toggle('on',opts[k]);applyOpts();});
    box.appendChild(el);
  });
  applyOpts();
}
function applyOpts(){
  orbitLines.forEach(o=>o.line.visible=opts.orbits);
  gridRef.visible=opts.grid;starSphere.visible=opts.stars;
  if(starSphere.userData.stars)starSphere.userData.stars.visible=opts.stars;
  moons.forEach(m=>{m.mesh.visible=opts.moons;
    if(m.orbLine)m.orbLine.visible=opts.moons&&opts.orbits;});
  beltRecs.forEach(e=>{if(e.type==='irr')e.rec.pts.visible=opts.moons;});
  S.cruise=opts.cruise;
  if(opts.cruise){S.follow=null;S.tween=null;}
}
function syncPts(){
  beltRecs.forEach(e=>{
    if(e.type!=='belt')return;
    e.rec.pts.visible=opts.belts[e.rec.key];
  });
}

/* ---------- 比例应用（切换真实度时全局重算） ---------- */
function applyScale(){
  const oldExtent=scene._extent||sceneExtent();
  const K=sizeK();
  bodies.forEach(b=>{
    const rKm=b.def.radius||b.def.r||1;
    b.R=b.kind==='star'?sunR():rKm*K;      // 统一系数：非恒星天体一律 真实半径 × K
    const sh=b.shape||[1,1,1];
    b.mesh.scale.set(b.R*sh[0],b.R*sh[1],b.R*sh[2]);
    if(b.clouds)b.clouds.scale.setScalar(b.R);
    if(b.extraMesh)b.extraMesh.scale.setScalar(b.R);
    if(b.ring)b.ring.scale.setScalar(b.R);
    if(b.glow){b.glow.scale.set(b.R*7.5,b.R*7.5,1);b.glow2.scale.set(b.R*3.4,b.R*3.4,1);}
    /* 卫星轨道：观赏端是「母天体半径 × 倍数」，真实端是「a(km) × K」，
       两者都用母天体当前半径折算，所以任何滑杆位置卫星都不会嵌进母天体里。 */
    b.sats.forEach(s=>{s.orb=(b.R||0)*geoLerp(s.orbMul,s.realOrbMul,S.sizeReal);});
    if(b.irr)b.irr.list.forEach(p=>{p.r=(b.R||0)*geoLerp(p.mul,p.realMul,S.sizeReal);});
  });
  moons.forEach(m=>{
    /* 卫星同样走统一系数（月球 = 地球的 0.273，与真实一致）——不做任何尺寸下限，
       火卫一这类半径不足 1 像素的极小卫星靠标签/定位光点选中，保证比例不被破坏。 */
    m.R=m.rkm*K;
    const sh=m.shape||[1,1,1];
    m.mesh.scale.set(m.R*sh[0],m.R*sh[1],m.R*sh[2]);
    if(m.orbLine)m.orbLine.scale.setScalar(m.orb||m.visOrb);
  });
  // 轨道线缩放
  orbitLines.forEach(o=>{const s=orbitR(o.a);o.line.scale.setScalar(s);});
  // 族群点半径
  beltRecs.forEach(e=>{
    if(e.type==='belt')e.rec.list.forEach(p=>{p.r=Math.exp(p.logV*(1-S.orbitReal)+p.logR*S.orbitReal);});
  });
  // 黄道网格
  gridRef.scale.setScalar(orbitR(50)*2);
  // 相机自适应
  const newExtent=sceneExtent();
  if(!S.follow&&!S.tween){
    const d=camera.position.distanceTo(controls.target),ratio=newExtent/oldExtent;
    const dir=_v.subVectors(camera.position,controls.target).normalize();
    camera.position.copy(controls.target).add(dir.multiplyScalar(d*ratio));
  }else if(S.follow){
    const p=S.follow.world.clone();
    const dist=focusDist(S.follow);
    const dir=_v.subVectors(camera.position,controls.target).normalize();
    const off=dir.clone().multiplyScalar(dist);
    S.tween={from:camera.position.clone(),fromT:controls.target.clone(),to:p.clone().add(off),
      toT:p.clone(),off:off,t:0,dur:.7,target:S.follow};
  }else if(S.tween){
    // 全景/族群镜头过渡中切换比例：原过渡目标已过期，按新尺度重设全景距离
    S.tween=null;
    const dir=_v.subVectors(camera.position,controls.target).normalize();
    controls.target.set(0,0,0);
    camera.position.copy(controls.target).add(dir.multiplyScalar(fullViewDist()));
  }
  scene._extent=newExtent;
  updateScaleBar();
}
function updateScaleBar(){
  const o=S.orbitReal,s=S.sizeReal;
  const real=(o>=.999&&s>=.999);
  const mult=sizeK()/K_REAL;                 // 当前「统一放大倍数」：所有天体同一个数
  const mtxt=mult<10?fmt(mult,2):(mult<100?fmt(mult,1):fmt(mult,0));
  const tag=$('#modeTag');tag.textContent=real?'完全真实 1:1':(o>.05||s>.05?'过渡比例 '+(Math.round((o+s)*50))+'%':'观赏比例');
  tag.className='mode'+(real?'':' vis');
  $('#sbOrbit').textContent=real?'真实':(o<=0?'压缩 0.45 次幂':fmt(o*100,0)+'% → 真实');
  $('#sbSize').textContent=real?'真实 1:1':(s>=.999?'真实 ×1':'统一 ×'+mtxt);
  $('#sbUnit').textContent=fmt(kmPerUnit(),0)+' km';
  const pk=pxKm();
  const unitPerPx=2*camera.position.distanceTo(controls.target)*Math.tan(camera.fov*D2R/2)/window.innerHeight;
  const ePx=2*bodyR(6371)/Math.max(unitPerPx,1e-12);
  $('#sbPx').textContent=real?(pk>=1?fmt(pk,0)+' km':pk>=.001?fmt(pk*1000,2)+' m':fmt(pk*1000,4)+' m')
    :'按地球轨道折算';
  $('#sbEarth').textContent=ePx>=1e5?fmtSci(ePx):(ePx>=.01?fmt(ePx,2):ePx.toExponential(1));
  $('#orbitRealVal').textContent=fmt(o*100,0)+'%';
  $('#sizeRealVal').textContent=s>=.999?'真实':fmt(s*100,0)+'%';
  $('#sizeReal').setAttribute('title','所有天体统一 R = 真实半径 × '+mtxt+'（×1 即完全真实）');
  $('#orbitReal').value=Math.round(o*100);$('#sizeReal').value=Math.round(s*100);
  $$('[data-preset]').forEach(b=>b.classList.toggle('on',
    (b.dataset.preset==='vis'&&o===0&&s===0)||
    (b.dataset.preset==='half'&&o===.5&&s===.5)||
    (b.dataset.preset==='real'&&real)));
  markerPts&&(markerPts.material.opacity=S.markers?clamp((Math.max(o,s)-.32)*1.7,0,.95):0);
}

/* ---------- 信息卡 ---------- */
function cells(arr){return arr.map(c=>'<div class="cell"><small>'+c[0]+'</small><b>'+c[1]+'</b></div>').join('');}
function select(o){
  S.selected=o;navItems.forEach(n=>n.classList.remove('on'));o.nav&&o.nav.classList.add('on');
  labels.forEach(l=>l.classList.remove('sel'));o.label&&o.label.classList.add('sel');
  showInfo(o);
}
function showInfo(o){
  const d=o.def,k=o.kind;
  /* ⓘ 收起（宽屏 .closed）或窄屏隐藏后，点天体 → 信息卡自动滑回 */
  const rp=document.getElementById('right');
  if(rp){rp.classList.remove('closed');if(rp.style.display==='none')rp.style.display='block';}
  $('#infoIcon').style.color=o.color;
  const _tk=A.texKey(o.en||o.cn);
  /* 太阳缩略图跟随当前模式，否则卡面是白黄色、画面却是橙红色 */
  const ik=o.def.id==='sun'?TEXMAP[sunRealMode?'sun':'sunVis']
    :((_tk&&TEXMAP[_tk])||(o.def.tex&&TEXMAP[o.def.tex])||null);
  $('#infoIcon').style.backgroundImage=ik?'url('+TEXRAW[ik]+')':'none';
  $('#infoIcon').style.backgroundColor=ik?'':o.color;
  $('#infoName').textContent=o.cn;$('#infoEn').textContent=o.en;
  $('#infoDesc').textContent=d.desc||'';
  const PLANET_SRC={sun:'观赏比例：Solar System Scope 2K 太阳影像原始色（橙红，米粒组织与活动区可见）；完全真实 1:1：按 5,778 K 可见光白平衡校正的白黄色',mercury:'MESSENGER 全球影像拼图',
    venus:'麦哲伦号雷达测绘重建的地表反照率（橙褐色构造；可见光下真实外观是被硫酸云包裹的淡黄云顶）',earth:'NASA Blue Marble 2K + 云层',
    mars:'Viking / MRO 全球影像拼图',jupiter:'Cassini / Voyager 全球影像拼图',
    saturn:'Cassini 全球影像拼图',uranus:'Voyager 2 真彩全球拼图',
    neptune:'Voyager 2 + HST/VLT，Irwin 2024 真彩重定标'};
  const srcTxt=(k==='star'||k==='planet')?(PLANET_SRC[o.def.id]||'NASA/ESA 2K 全球影像拼图')
    :A.sourceOf(o.en||o.cn);
  const shapeTxt=A.shapeNote(o.en)||(o.def.id&&A.FLAT_NOTE[o.def.id])||
    (k==='star'?'近正球（扁率约 9×10⁻⁶）':'流体静力平衡近球形');
  let tag='',grid=[],sub='',note='';
  const rKm=d.radius||d.r||0;
  if(k==='star'||k==='planet'){
    tag=d.type;grid=[['赤道半径',fmt(rKm,0)+' km'],['直径',fmt(rKm*2,0)+' km'],['质量',d.mass],
      ['温度',d.temp],['日距',d.dist],['公转周期',d.P?fmt(d.P,1)+' 天':'—'],
      ['自转周期',fmt(Math.abs(d.rot),2)+' 小时'],['轴倾角',fmt(d.tilt,2)+'°'],
      ['已确认卫星',d.moons+' 颗']];
    sub=satList(o,D.moons[d.id],d.moons);
    const mx=sizeK()/K_REAL;
    note='真实半径 '+fmt(rKm,0)+' km × 统一倍数 '+(mx<10?fmt(mx,2):fmt(mx,0))+' = 当前视觉半径 '+
      fmt(o.R,4)+' 场景单位（所有天体共用同一倍数，尺寸比恒为真实比）。';
  }else if(k==='dwarf'){
    tag=d.status;grid=[['平均半径',fmt(rKm,1)+' km'],['直径',fmt(rKm*2,0)+' km'],
      ['半长轴',fmt(d.a,3)+' AU'],['偏心率',fmt(d.e,4)],['轨道倾角',fmt(d.i,2)+'°'],
      ['公转周期',fmt(d.P/365.256,1)+' 年'],['分类',d.group],['自转',fmt(Math.abs(d.rot),2)+' 小时'],
      ['卫星',(D.dwarfMoons[d.en]||[]).length+' 颗'],['尺寸口径',d.cat==='iau'?'IAU 正式认定':'估计值']];
    sub=satList(o,D.dwarfMoons[d.en],(D.dwarfMoons[d.en]||[]).length);
    const surf=(d.desc||'').split('。')[0];
    const ringNote=DWARF_RINGS[d.en]
      ?(d.en==='Makemake'?' 环系：2025 JWST 中红外过量的候选尘埃环假说，尚未确认；示意细环已适度加宽。'
        :d.en==='Quaoar'?' 环系：Q1R / Q2R 两道实测细环（半径 4057 / 2520 km），示意已适度加宽。'
        :' 环系：2017 掩星确认的单条黯淡窄环（半径 2287 km），示意已适度加宽。')
      :'';
    note='表面贴图：'+(d.tex==='pluto'
      ?'New Horizons 真实全球彩色拼图（南半球未成像区已做羽化色调补全）'
      :srcTxt)+'。表面状态：'+surf+'。'+ringNote
      +(DWARF_RINGS[d.en]?'环的展示倾角已压缩以便观察，真实轴倾角 '+fmt(Math.abs(d.tilt),1)+'°。':'');
  }else if(k==='asteroid'){
    tag=d.type;grid=[['平均半径',fmt(rKm,2)+' km'],['半长轴',fmt(d.a,4)+' AU'],
      ['偏心率',fmt(d.e,4)],['轨道倾角',fmt(d.i,2)+'°'],['公转周期',fmt(d.P,1)+' 天'],
      ['直径',fmt(rKm*2,2)+' km'],['色彩/光谱',d.type.split(' · ')[0]]];
    note='小行星尺寸远低于可见阈值，观赏模式下已放大显示；切到 100% 真实尺寸后需贴近观察。';
  }else if(k==='comet'){
    tag='彗星 · '+d.en;grid=[['彗核半径',fmt(rKm,2)+' km'],['半长轴',fmt(d.a,2)+' AU'],
      ['偏心率',fmt(d.e,5)],['轨道倾角',fmt(d.i,2)+'°'],['近日点',fmt(d.q,3)+' AU'],
      ['公转周期',d.P>365000?fmtSci(d.P/365.256)+' 年':fmt(d.P/365.256,1)+' 年'],
      ['彗尾','接近太阳时生成']];
    note='彗发与彗尾亮度按日距实时计算，方向始终背向太阳；逆行彗星以真实倾角呈现。';
  }else if(k==='moon'){
    tag=(o.parent?o.parent.cn:'')+' 的卫星';
    grid=[['平均半径',fmt(o.rkm,1)+' km'],['轨道半长轴',fmt(o.akm,0)+' km'],
      ['公转周期',fmt(o.P,3)+' 天'],['逆行轨道',o.retro?'是':'否'],
      ['所属天体',o.parent?o.parent.cn:'—'],['表面类型',({rock:'岩石质',ice:'冰质',sulfur:'硫磺火山',haze:'稠密大气'})[o.typ]||'岩石质']];
    sub='<div class="subHead"><span>返回主天体</span></div><div class="moonItem" id="backParent">← '+
      (o.parent?o.parent.cn:'')+'（点击查看全部卫星）</div>';
    note='主要卫星使用真实轨道半长轴、半径与公转周期；半径与母天体共用同一倍数，'+
      '所以「卫星半径 : 母天体半径」在任何滑杆位置都等于真实比。形状按探测器实测三轴比建模。';
  }
  grid=grid.concat([['表面贴图',srcTxt],['形状',shapeTxt]]);
  $('#infoTag').textContent=tag;$('#infoGrid').innerHTML=cells(grid);
  $('#moonSec').innerHTML=sub;
  $$('#moonSec .moonItem[data-en]').forEach(el=>el.addEventListener('click',()=>{
    const m=moons.find(x=>x.en===el.dataset.en&&x.parent===o);if(m){select(m);focus(m);}
  }));
  const bp=$('#backParent');if(bp)bp.addEventListener('click',()=>{select(o.parent);focus(o.parent);});
  $('#infoNote').innerHTML=note+'<br>轨道为 J2000 近似开普勒轨道，忽略行星摄动；比例状态见顶部状态条。'+
    '<br>形状依据 NASA Planetary Fact Sheet 实测扁率与 Galileo / Cassini / Voyager 2 / New Horizons / Dawn / '+
    'OSIRIS-REx / 隼鸟 2 号 / Rosetta 的实测外形；无独立全球实拍拼图者已标注为通用纹理。';
}
function satList(o,list,total){
  if(!list||!list.length)return '<div class="subHead"><span>卫星</span><span>'+(total||0)+'</span></div>'+
    '<div style="font-size:9px;color:#8fa3c0;line-height:1.7">目前未发现天然卫星。</div>';
  let h='<div class="subHead"><span>主要卫星 · 点击聚焦</span><span>'+list.length+' / '+total+'</span></div>';
  h+=list.map(m=>'<div class="moonItem" data-en="'+m[1]+'"><i style="background:'+(m[5]||'#999')+'"></i>'+
    m[0]+' <em>'+fmt(m[3],0)+' km</em></div>').join('');
  if(total>list.length)h+='<div class="subHead" style="border:0;margin:6px 0 0;padding:0"><span>其余 '+
    (total-list.length)+' 颗已编目卫星以光点显示</span></div>';
  return h;
}

/* ---------- 相机 ---------- */
/* 有环矮行星的环/卫星比本体大数倍，按 5.2 倍半径聚焦会把它们全推出画面；
   行星的卫星轨道同样会超出画面（例如月球），需要一并把最外侧主要卫星纳入视野。 */
function focusDist(o){
  let dist=Math.max(o.R*5.2,1e-8);
  let ringOuter=0,satOuter=0;
  (o.rings||[]).forEach(r=>{ringOuter=Math.max(ringOuter,r.geometry.parameters.outerRadius*o.R);});
  (o.sats||[]).forEach(s=>{satOuter=Math.max(satOuter,s.orb||s.visOrb||0);});
  const outer=Math.max(ringOuter,satOuter);
  if(outer>0){
    /* 卫星很少的行星（地球/火星这类 1–2 颗）把卫星轨道一并纳入视野，否则聚焦地球时月球总在画面外；
       巨行星有七八颗主要卫星、轨道跨十几倍半径，全纳入会把本体压成小点，因此仍以本体+环为主。
       矮行星的核心看点是本体形状与环（Haumea 环仅在 3 倍半径处），卫星距离可达数十倍半径，
       按卫星轨道取景会把环压到看不见，所以只按环外缘留边。 */
    const nSat=(o.sats||[]).length;
    const includePlanet=nSat>0&&nSat<=2&&o.kind!=='dwarf';
    const includeDwarf=o.kind==='dwarf'&&!!DWARF_RINGS[o.def.en];
    if(includePlanet||includeDwarf){
      const ref=includeDwarf?ringOuter:outer;
      if(ref<=0)return dist;
      const need=ref/Math.tan(camera.fov*D2R/2)*1.06;
      dist=Math.max(dist,Math.min(need,o.R*70));
    }
  }
  return dist;
}
function focus(o){
  const wp=o.world.clone();
  if(o.texKey)ensureTex(o.texKey);          // 聚焦即解码该天体最高清贴图
  const dir=_v.subVectors(camera.position,controls.target).normalize();
  if(dir.lengthSq()<.001)dir.set(0,.45,.9).normalize();
  const dist=focusDist(o);
  const off=dir.clone().multiplyScalar(dist);   // 必须独立，_v 会被后续标签投影复用
  S.tween={from:camera.position.clone(),fromT:controls.target.clone(),to:wp.clone().add(off),
    toT:wp.clone(),off:off,t:0,dur:1.0,target:o};
  S.follow=o;lastFollowPos.copy(wp);
  S.cruise=false;opts.cruise=false;
  const cb=$$('#toggles .toggle').find(e=>e.textContent==='自动巡航');if(cb)cb.classList.remove('on');
}
function focusBelt(key){
  const cfg=D.belts[key];
  const r=key==='oort'?visOrbit(2000)*2.4:orbitR(cfg.aMax||cfg.aCenter||50);
  S.follow=null;
  const dir=_v.subVectors(camera.position,controls.target).normalize();
  const dist=Math.max(r*1.9,1);
  S.tween={from:camera.position.clone(),fromT:controls.target.clone(),
    to:new THREE.Vector3(0,r*.42,r*.9).add(dir.multiplyScalar(dist*.15)),
    toT:new THREE.Vector3(0,0,0),t:0,dur:1.1,target:null};
  toast(cfg.cn+' · 已知 '+fmt(cfg.known,0)+' 颗，画面显示 '+fmt(cfg.count,0)+' 个代表点');
}
function resetView(){
  S.follow=null;const d=fullViewDist();
  S.tween={from:camera.position.clone(),fromT:controls.target.clone(),
    to:new THREE.Vector3(0,d*.44,d*.9),toT:new THREE.Vector3(0,0,0),t:0,dur:1.1,target:null};
}
function setScale(o,s,quiet){
  S.orbitReal=clamp(o,0,1);S.sizeReal=clamp(s,0,1);applyScale();
  if(!quiet){
    const mult=sizeK()/K_REAL;
    toast(S.orbitReal>=.999&&S.sizeReal>=.999
      ?'已切换完全真实 1:1（1 单位 = 1,000,000 km）· 天体半径与真实半径完全相等'
      :'所有天体统一 R = 真实半径 × '+(mult<10?fmt(mult,2):fmt(mult,0))+'（尺寸比始终真实）');
  }
}

/* ---------- 巡览 / 录制 ---------- */
const TOUR=['sun','mercury','earth','mars','jupiter','saturn','uranus','neptune','Ceres','Pluto','Eris','1P/Halley'];
function stopTour(){S.tourActive=false;clearTimeout(S.tourTimer);const b=$('#tourBtn');b.classList.remove('on');b.textContent='▶ 巡览';}
function toggleTour(){
  if(S.tourActive){stopTour();toast('巡览已停止');return;}
  S.tourActive=true;S.tourIdx=0;S.paused=false;
  $('#playBtn').textContent='❚❚ 暂停';$('#playBtn').classList.remove('on');
  const b=$('#tourBtn');b.classList.add('on');b.textContent='■ 停止巡览';
  toast('巡览开始 · 建议同时点「录制」导出视频');
  const step=()=>{
    if(!S.tourActive)return;
    const key=TOUR[S.tourIdx];
    let o=bodies.find(x=>(x.def.id||x.def.en)===key);
    if(o){select(o);focus(o);toast('巡览 '+(S.tourIdx+1)+'/'+TOUR.length+' · '+o.cn);}
    S.tourIdx++;
    S.tourTimer=setTimeout(S.tourIdx<TOUR.length?step:()=>{stopTour();resetView();toast('巡览完成');},4200);
  };
  step();
}
function toggleRecord(){
  if(S.recorder){S.recorder.stop();return;}
  try{
    const stream=renderer.domElement.captureStream(30);
    const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(m=>MediaRecorder.isTypeSupported(m));
    S.recorder=new MediaRecorder(stream,{mimeType:mime||'video/webm',videoBitsPerSecond:12000000});
    S.recChunks=[];
    S.recorder.ondataavailable=e=>{if(e.data.size)S.recChunks.push(e.data);};
    S.recorder.onstop=()=>{
      const blob=new Blob(S.recChunks,{type:'video/webm'}),url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download='太阳系全要素3D_'+dateStr(S.simDays).replace(/-/g,'')+'.webm';
      document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
      toast('视频已导出 · '+fmt(blob.size/1048576,1)+' MB');S.recorder=null;
      $('#recBtn').classList.remove('rec');$('#recBtn').textContent='● 录制';
    };
    S.recorder.start(200);S.recStart=performance.now();
    $('#recBtn').classList.add('rec');$('#recBtn').textContent='■ 停止并下载';
    toast('开始录制 · 可自由调整比例与视角，停止后自动下载');
  }catch(e){toast('当前浏览器不支持录制：'+e.message);S.recorder=null;}
}

/* ---------- UI ---------- */
function setupUI(){
  const sp=$('#speed');
  const upd=()=>{S.speed=Math.pow(10,(+sp.value/100)*4.3-1);
    $('#speedVal').textContent=(S.speed<10?fmt(S.speed,1):fmt(S.speed,0))+' 天/秒';};
  sp.addEventListener('input',upd);upd();
  $('#playBtn').addEventListener('click',()=>{S.paused=!S.paused;
    $('#playBtn').textContent=S.paused?'▶ 继续':'❚❚ 暂停';$('#playBtn').classList.toggle('on',S.paused);});
  $('#resetBtn').addEventListener('click',()=>{if(S.tourActive)stopTour();
    if(window.DEEPSKY&&window.DEEPSKY.blurFocus)window.DEEPSKY.blurFocus();resetView();});
  $('#tourBtn').addEventListener('click',toggleTour);
  $('#recBtn').addEventListener('click',toggleRecord);
  $('#orbitReal').addEventListener('input',e=>setScale(+e.target.value/100,S.sizeReal,true));
  $('#sizeReal').addEventListener('input',e=>setScale(S.orbitReal,+e.target.value/100,true));
  $$('[data-preset]').forEach(b=>b.addEventListener('click',()=>{
    const p=b.dataset.preset;
    if(p==='vis'){setScale(0,0);resetView();}
    else if(p==='half'){setScale(.5,.5);}
    else {S.markers=true;$('#markerBtn').classList.add('on');setScale(1,1);}
  }));
  $('#markerBtn').addEventListener('click',()=>{S.markers=!S.markers;$('#markerBtn').classList.toggle('on',S.markers);updateScaleBar();});
  if(S.markers)$('#markerBtn').classList.add('on');
  const cv=renderer.domElement;
  let dx=0,dy=0;
  cv.addEventListener('pointerdown',e=>{dx=e.clientX;dy=e.clientY;});
  cv.addEventListener('pointerup',e=>{
    if(Math.abs(e.clientX-dx)>5||Math.abs(e.clientY-dy)>5)return;
    const h=pick(e);if(h){if(window.DEEPSKY&&window.DEEPSKY.blurFocus)window.DEEPSKY.blurFocus();select(h);focus(h);return;}
    // 没点到太阳系天体时，再试深空层（银河系/星云等）
    if(window.DEEPSKY&&window.DEEPSKY.ready())window.DEEPSKY.pick(e.clientX,e.clientY);
  });
  cv.addEventListener('dblclick',e=>{const h=pick(e);if(h){select(h);focus(h);}});
  window.addEventListener('keydown',e=>{
    if(e.code==='Space'){e.preventDefault();$('#playBtn').click();}
    else if(e.key==='r'||e.key==='R'){if(S.tourActive)stopTour();resetView();}
    else if(e.key==='1'){setScale(0,0);resetView();}
    else if(e.key==='2')setScale(.5,.5);
    else if(e.key==='3'){S.markers=true;$('#markerBtn').classList.add('on');setScale(1,1);}
    else if(/^[0-8]$/.test(e.key)&&e.shiftKey){const b=bodies[+e.key];if(b){select(b);focus(b);}}
    else if(e.key==='g'||e.key==='G'){if(window.DEEPSKY){window.DEEPSKY.toggle();}}   // 深空层开关
  });
  window.addEventListener('resize',()=>{camera.aspect=window.innerWidth/window.innerHeight;
    camera.updateProjectionMatrix();applyPixelRatio();updateScaleBar();});
}
function pick(e){
  pointer.x=(e.clientX/window.innerWidth)*2-1;pointer.y=-(e.clientY/window.innerHeight)*2+1;
  raycaster.setFromCamera(pointer,camera);
  const hits=raycaster.intersectObjects(pickables.filter(o=>o.visible),false);
  return hits.length?hits[0].object.userData.body:null;
}

/* 近处大天体的屏幕圆盘：用于剔除"落在星球表面"的辅助光点。
   观赏比例下天体会被放大到至少数像素，远处小天体的定位点若直接画在
   圆盘上会变成贴在星球表面的杂点，深度测试无法处理这种视觉放大遮挡。*/
function occlusionDiscs(pxK){
  const out=[],W=window.innerWidth,H=window.innerHeight;
  bodies.forEach(b=>{
    if(!b.mesh.visible||b.kind==='moon')return;
    const d=Math.max(camera.position.distanceTo(b.world),1e-9);
    const rp=(b.Rvis||b.R)*pxK/d;
    if(rp<12)return;
    _v.copy(b.world).project(camera);
    if(_v.z>1||_v.z<-1)return;
    out.push({x:(_v.x*.5+.5)*W,y:(-_v.y*.5+.5)*H,rp:rp,d:d});
  });
  return out;
}
/* 每帧只算一次遮挡盘：原来 glint 与 marker 两处各算一遍，等于把全部天体投影了两次 */
function occlusionDiscsCached(pxK){
  if(_discCache&&_discCacheKey===frameN)return _discCache;
  _discCache=occlusionDiscs(pxK);_discCacheKey=frameN;return _discCache;
}
function occluded(pos,dCand,discs){
  const W=window.innerWidth,H=window.innerHeight;
  _v2.copy(pos).project(camera);
  if(_v2.z>1||_v2.z<-1)return true;
  const x=(_v2.x*.5+.5)*W,y=(-_v2.y*.5+.5)*H;
  for(let i=0;i<discs.length;i++){
    const q=discs[i];if(q.d>=dCand)continue;      // 只剔除被更近天体挡住的点
    const dx=x-q.x,dy=y-q.y;
    if(dx*dx+dy*dy<(q.rp+4)*(q.rp+4))return true;
  }
  return false;
}

/* 太阳色彩：观赏比例直接用 2K 影像原始橙红（细节最完整）；完全真实 1:1 才切回 5778 K 白平衡白黄 */
function applySunLook(){
  const real=Math.max(S.orbitReal,S.sizeReal)>=.995;
  if(real===sunRealMode||!sunBody)return;
  sunRealMode=real;
  const tex=real?TEX.sun:TEX.sunVis,m=sunBody.mesh.material;
  if(m.map!==tex){m.map=tex;m.needsUpdate=true;}
  if(sunBody.glow)sunBody.glow.material.color.setHex(real?0xffffff:0xffaa3c);
  if(sunBody.glow2)sunBody.glow2.material.color.setHex(real?0xffffff:0xffdea0);
}
/* ---------- 每帧 ---------- */
function animate(){
  requestAnimationFrame(animate);
  applySunLook();
  const now=performance.now(),dt=Math.min((now-S.lastFrame)/1000,.1);S.lastFrame=now;
  /* 动态分辨率：每帧更新帧时均值，过热就降像素比、富余就升回去。
     只改渲染分辨率，场景内容/贴图精度/标注一个都不减；带 45 帧冷却，避免来回抖。 */
  qAvgMs=qAvgMs*0.90+Math.min(dt*1000,90)*0.10;
  if(PERF_BASE||PERF_LOCK||(S.recorder&&S.recorder.state==='recording')){qCool=0;}  // 对照组/录制中：固定像素比
  else if(qCool>0)qCool--;
  else if(frameN>45){
    const want=qAvgMs>23?qScale-0.10:(qAvgMs<13.2?qScale+0.06:qScale);
    const nq=clamp(want,0.64,1.0);
    if(Math.abs(nq-qScale)>0.012){qScale=nq;applyPixelRatio();qCool=45;}
  }
  if(!S.paused)S.simDays+=dt*S.speed;
  $('#dateVal').textContent=dateStr(S.simDays);
  const t=S.simDays;

  // 绕太阳天体位置
  bodies.forEach(b=>{
    if(b.kind==='moon')return;
    const d=b.def;
    if(d.a>0)orbitalPos(orbitR(d.a),d.e,d.i,d.node,d.peri,d.M0,d.P,t,b.world);
    else b.world.set(0,0,0);
    b.group.position.copy(b.world);
    if(d.rot)b.mesh.rotation.y=(t*24/d.rot)*6.283*.35;
    if(b.clouds)b.clouds.rotation.y=(t*24/d.rot)*6.283*.35+t*.012;
    if(b.glow){b.glow.position.set(0,0,0);}
    // 环组保持展示倾角，不随天体自转（真实轴倾角数据仍见信息卡）
  });
  // 卫星：容器必须跟随父天体，否则全部堆积在太阳附近（月球因此不可见）
  moons.forEach(m=>{
    const q=m.phase+6.283*t/m.P*(m.retro?-1:1),orb=m.orb||m.visOrb;
    m.group.position.copy(m.parent.world);
    // 严格平面圆轨道：原来用 sin(q*1.2) 做上下摆动，轨道既非平面、周期又与公转不同步
    _v.set(Math.cos(q)*orb,0,Math.sin(q)*orb);
    if(m.quat)_v.applyQuaternion(m.quat);
    m.mesh.position.copy(_v);
    m.mesh.rotation.y=q;          // 潮汐锁定：始终同一面朝向母天体
    m.world.copy(m.parent.world).add(_v);
    if(m.orbLine)m.orbLine.scale.setScalar(orb);
  });
  // 不规则卫星点云：挂在父天体容器内，顶点必须用局部坐标
  const closeup=!!(S.follow&&S.follow.kind!=='moon'&&
    camera.position.distanceTo(S.follow.world)<(S.follow.Rvis||S.follow.R||1)*80);
  beltRecs.forEach(e=>{
    if(e.type!=='irr')return;
    // 贴近观察时隐藏编目不规则卫星的示意点云，避免叠在星球表面形成游动的小点
    e.rec.pts.visible=opts.moons&&!closeup;
    if(!e.rec.pts.visible)return;
    e.rec.list.forEach((o,i)=>{
      const q=o.ph+6.283*t/o.P*(o.retro?-1:1),r=o.r||o.vis;
      const ca=Math.cos(o.node),sa=Math.sin(o.node),ci=Math.cos(o.inc),si=Math.sin(o.inc);
      const x0=Math.cos(q)*r,z0=Math.sin(q)*r;
      e.rec.arr[i*3]=x0*ca-z0*ci*sa;e.rec.arr[i*3+1]=z0*si;e.rec.arr[i*3+2]=x0*sa+z0*ci*ca;
    });
    e.rec.geo.attributes.position.needsUpdate=true;
  });
  // 族群点云
  beltRecs.forEach(e=>{
    if(e.type!=='belt'||!e.rec.pts.visible)return;
    e.rec.list.forEach((o,i)=>{
      const P=o.P||1e9,q=o.ph+6.283*t/P;
      const rr=o.r*(1-o.e*Math.cos(q)),u=q+o.extra;
      const ca=Math.cos(o.node),sa=Math.sin(o.node),ci=Math.cos(o.inc),si=Math.sin(o.inc);
      const x0=rr*Math.cos(u),z0=rr*Math.sin(u);
      e.rec.arr[i*3]=x0*ca-z0*ci*sa;e.rec.arr[i*3+1]=z0*si;e.rec.arr[i*3+2]=x0*sa+z0*ci*ca;
    });
    e.rec.geo.attributes.position.needsUpdate=true;
  });
  // 彗发与彗尾
  cometTails.forEach(ct=>{
    const b=ct.body,rAU=currentAU(b.def,t),act=clamp((4.2-rAU)/3.6,0,1);
    const sunDir=_v2.copy(b.world).normalize();      // 由太阳指向彗核
    const len=Math.max(orbitR(1)*.16,b.R*30)*act;
    const spread=len*.12,p=b.world;
    ct.rnd.forEach((o,i)=>{
      const v=o.u*len;
      ct.arr[i*3]=p.x+sunDir.x*v+o.s*spread*o.u;
      ct.arr[i*3+1]=p.y+sunDir.y*v+o.s2*spread*o.u;
      ct.arr[i*3+2]=p.z+sunDir.z*v+o.j*spread*o.u;
    });
    ct.geo.attributes.position.needsUpdate=true;
    ct.pts.material.opacity=.1+act*.7;
    ct.coma.position.copy(p);
    const cs0=Math.max(b.R*6,len*.12)*(0.25+act);
    /* 彗发是加色 Sprite：相机贴近小彗核时（恩克、丘留莫夫等）它会把整屏糊成灰白。
       按相机距离把彗发限制在视野一角之内，越近越弱，贴脸时基本只留彗核。 */
    const dCam=Math.max(camera.position.distanceTo(p),1e-9);
    const cs=Math.min(cs0,dCam*.22);
    ct.coma.scale.set(cs,cs,1);
    const fill=cs0>1e-9?clamp(cs/cs0,0,1):0;         // 被压缩的比例：远观为 1
    ct.coma.material.opacity=(.12+act*.6)*(.06+.94*fill);
  });

  // 相机
  if(S.tween){
    if(S.tween.target){const wp=S.tween.target.world;S.tween.toT.copy(wp);S.tween.to.copy(wp).add(S.tween.off);}
    S.tween.t+=dt/S.tween.dur;const k=Math.min(1,S.tween.t),e=1-Math.pow(1-k,3);
    camera.position.lerpVectors(S.tween.from,S.tween.to,e);
    controls.target.lerpVectors(S.tween.fromT,S.tween.toT,e);
    if(k>=1){S.tween=null;if(S.follow)lastFollowPos.copy(S.follow.world);}
  }else if(S.follow){
    const p=_v3.copy(S.follow.world);
    camera.position.add(_v2.subVectors(p,lastFollowPos));
    if(S.tourActive){const rel=_v.subVectors(camera.position,p).applyAxisAngle(_y,dt*.18);camera.position.copy(p).add(rel);}
    controls.target.copy(p);lastFollowPos.copy(p);
  }else if(S.cruise){
    const rr=fullViewDist()*.95;
    S.cruiseAngle=(S.cruiseAngle||0)+dt*.05;
    camera.position.set(Math.cos(S.cruiseAngle)*rr*.9,rr*.46,Math.sin(S.cruiseAngle)*rr*.9);
    controls.target.set(0,0,0);
  }
  controls.update();

  // 屏幕空间最小可见尺寸：观赏/过渡比例下保证每个天体至少约 2.7px，
  // 完全真实 1:1 时关闭补偿以严格保持物理尺寸（改由光点标出位置）
  const pxK=window.innerHeight/(2*Math.tan(camera.fov*D2R/2));
  pxKGlobal=pxK;
  const allowBoost=Math.max(S.orbitReal,S.sizeReal)<.995;
  bodies.forEach(b=>{
    const d=Math.max(camera.position.distanceTo(b.world),1e-9);
    const boost=allowBoost&&b.R>0?Math.min(4000,Math.max(1,2.7*d/pxK/b.R)):1;
    if(b.kind==='moon'){const sh=b.shape||[1,1,1];   // 卫星只放大球体，避免轨道偏移被一并缩放
      b.mesh.scale.set(b.R*boost*sh[0],b.R*boost*sh[1],b.R*boost*sh[2]);}
    else if(Math.abs((b.boost||1)-boost)>.002||(boost===1&&b.boost!==1)){
      b.tilt.scale.setScalar(boost);b.boost=boost;
    }
    b.Rvis=b.R*boost;
  });
  // 投影后仍小于 5px 的天体：叠加彩色光点，保证全景下每颗天体都有可辨识标记（含全部卫星）
  if(glintRec){
    const discs=occlusionDiscsCached(pxK);
    let n=0;
    // 高清贴图按可见尺寸补载：屏幕半径超过 11px 才解码，且每帧最多 2 张，避免卡顿
    let texBudget=frameN%8===0?2:0;
    glintRec.bodies.forEach((b,i)=>{
      if(!b.mesh.visible||(b.kind==='moon'&&!opts.moons)){b.glintOn=false;return;}
      const d=Math.max(camera.position.distanceTo(b.world),1e-9);
      const px=b.Rvis*pxK/d;
      if(texBudget>0&&b.texKey&&!TEX[b.texKey]&&px>=11){ensureTex(b.texKey);texBudget--;}
      // 滞回：小于 5px 才点亮、大于 7px 才熄灭，消除阈值附近的逐帧闪烁
      if(b.glintOn?px>=7:px>=5){b.glintOn=false;return;}
      if(occluded(b.world,d,discs)){b.glintOn=false;return;}
      _v.copy(b.world).project(camera);
      if(_v.z>1||_v.z<-1){b.glintOn=false;return;}
      b.glintOn=true;
      glintRec.arr[n*3]=b.world.x;glintRec.arr[n*3+1]=b.world.y;glintRec.arr[n*3+2]=b.world.z;
      glintRec.cols[n*3]=glintRec.src[i*3];glintRec.cols[n*3+1]=glintRec.src[i*3+1];
      glintRec.cols[n*3+2]=glintRec.src[i*3+2];n++;
    });
    glintRec.geo.setDrawRange(0,n);
    glintRec.geo.attributes.position.needsUpdate=true;
    glintRec.geo.attributes.color.needsUpdate=true;
  }

  // 动态近远平面（真实比例跨越 10^9 量级）
  const d=camera.position.distanceTo(controls.target);
  /* 宏观尺度下加速滚轮：从太阳系拉到银河要跨 9 个数量级，
     按默认 ×0.95/格 需要上千格。这里随距离提高 zoomSpeed，
     让「太阳系 → 恒星邻域 → 猎户臂 → 银河盘」的过渡在几十格里走完。 */
  controls.zoomSpeed=d<2e4?1:Math.min(26,1+Math.log10(d/2e4)*4.6);
  const nr=Math.max(1e-12,d*1e-4),fr=Math.max(2e5,d*120);
  if(Math.abs(nr/camera.near-1)>.08||Math.abs(fr/camera.far-1)>.08){
    camera.near=nr;camera.far=fr;camera.updateProjectionMatrix();
  }
  // 星空球始终包围相机
  const sr=Math.max(fr*.45,sceneExtent()*2.2);
  starSphere.position.copy(camera.position);starSphere.scale.setScalar(sr);
  if(window.DEEPSKY&&window.DEEPSKY.ready())window.DEEPSKY.update(sr);
  if(window.GALAXY&&window.GALAXY.ready())window.GALAXY.update(d,sr);
  if(starSphere.userData.stars){starSphere.userData.stars.position.copy(camera.position);
    starSphere.userData.stars.scale.setScalar(sr*.9);}

  // 定位光点（真实比例下唯一可见的行星位置提示）
  if(markerPts&&markerPts.material.opacity>0){
    const discs=occlusionDiscsCached(pxK),named=markerPts.userData.named,
          cols=markerPts.userData.cols,src=markerPts.userData.srcCols;
    let n=0;
    named.forEach((b,i)=>{
      const d=Math.max(camera.position.distanceTo(b.world),1e-9);
      if(occluded(b.world,d,discs))return;
      markerArr[n*3]=b.world.x;markerArr[n*3+1]=b.world.y;markerArr[n*3+2]=b.world.z;
      cols[n*3]=src[i*3];cols[n*3+1]=src[i*3+1];cols[n*3+2]=src[i*3+2];n++;
    });
    markerGeo.setDrawRange(0,n);
    markerGeo.attributes.position.needsUpdate=true;
    markerGeo.attributes.color.needsUpdate=true;
  }
  if(opts.labels)updateLabels();
  renderer.render(scene,camera);
  if((frameN++%12)===0)updateScaleBar();   // 相机移动后实时刷新"1 像素 ≈ ?"
  if(S.recorder&&S.recorder.state==='recording'){
    const s=(performance.now()-S.recStart)/1000;
    $('#recBtn').textContent='■ '+Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
  }
}
function hideLbl(el){if(!el._hid){el.classList.add('hidden');el._hid=true;}}
function showLbl(el){if(el._hid){el.classList.remove('hidden');el._hid=false;}}
function updateLabels(){
  const W=window.innerWidth,H=window.innerHeight;
  const real=Math.max(S.orbitReal,S.sizeReal)>.55;
  bodies.forEach(b=>{
    if(b.kind==='moon'){
      const near=(S.follow&&(S.follow===b.parent||S.follow.parent===b.parent))||
        S.selected===b.parent||S.selected===b;
      if(!near||!opts.moons){hideLbl(b.label);return;}
      place(b.label,b.world,b.Rvis||b.R,W,H,false,b.parent.R*20);
    }else{
      const lim=real?1e12:(b.R*420+fullViewDist()*2);
      if(real&&!S.follow&&(b.kind==='asteroid'||(b.kind==='dwarf'&&b.def.cat!=='iau'))){
        hideLbl(b.label);return;}
      if(camera.position.distanceTo(b.world)>lim){hideLbl(b.label);return;}
      place(b.label,b.world,b.Rvis||b.R,W,H,true,lim);
    }
  });
}
function place(el,pos,r,W,H,isPlanet,lim){
  // 标签偏移用屏幕像素而非固定世界距离，避免极小/极大尺度下标签飞出视野
  _v.copy(pos).project(camera);
  if(_v.z>1||_v.z<-1){hideLbl(el);return;}
  const x=(_v.x*.5+.5)*W,y=(-_v.y*.5+.5)*H;
  if(x<-70||x>W+70||y<-40||y>H+40){hideLbl(el);return;}
  const d=Math.max(camera.position.distanceTo(pos),1e-12);
  const px=clamp(r*pxKGlobal/d,3,340);
  const lx=(Math.round(x*2)*.5)+'px',ly=(Math.round((y-Math.min(px+12,H*.42))*2)*.5)+'px';
  if(el._lx!==lx){el.style.left=lx;el._lx=lx;}
  if(el._ly!==ly){el.style.top=ly;el._ly=ly;}
  showLbl(el);
}

/* ---------- 启动 ---------- */
function start(){
  if(typeof THREE==='undefined'||!THREE.OrbitControls||!window.SOLAR_TEXTURES||
     !window.SOLAR_ASTRO||!window.FULL_DATA){
    $('#loadTxt').textContent='依赖未载入：请把 index-full.html 与 textures.js、astronomy.js、full-data.js、full-app.js、vendor/ 放在同一目录后打开';
    return;
  }
  const eager=Object.keys(TEXMAP).filter(k=>EAGER_TEX.has(k));
  const mgr=new THREE.LoadingManager();let done=0,total=eager.length;
  let bootDone=false;
  mgr.onProgress=()=>{if(bootDone)return;const bar=$('#loadBar');if(!bar)return;
    done++;bar.style.width=Math.min(100,done/total*100)+'%';};
  mgr.onLoad=()=>{
    if(bootDone)return;bootDone=true;
    $('#loadTxt').textContent='构建轨道、卫星、小行星带与柯伊伯带…';
    setTimeout(()=>{
      try{
        initScene();build();setupUI();
        /* 深空层扩展（index-galaxy.html 的 deep-sky.js）依赖这个只读入口；
           纯太阳系版不加载 deep-sky.js，因此这里只是导出、不产生任何行为。 */
        window.SOLAR_APP={scene:scene,camera:camera,controls:controls,renderer:renderer,
          starSphere:starSphere,S:S,opts:opts,THREE:THREE,select:select,focus:focus,
          toast:toast,bodies:bodies,moons:moons,D2R:D2R,applyOpts:applyOpts};
        /* 深空层：只在 index-galaxy.html 中加载 deep-sky.js 时才会真正初始化 */
        if(window.DEEPSKY&&window.DEEPSKY_OBJECTS){
          window.DEEPSKY.init({THREE:THREE,scene:scene,camera:camera});
          if(typeof window.DEEPSKY_UI==='function')window.DEEPSKY_UI();
        }
        const st=D.stats;
        S.simDays=(Date.now()-Date.UTC(2000,0,1,12))/86400000;
        $('#dateVal').textContent=dateStr(S.simDays);
        select(bodies[3]);
        const l=$('#loading');l.style.opacity='0';setTimeout(()=>l.remove(),750);
        S.lastFrame=performance.now();animate();
        toast('已载入 '+fmt(st.asteroidsTotal,0)+' 颗小行星 / '+fmt(st.tno,0)+' 颗海外天体 / '+
          fmt(st.comets,0)+' 颗彗星的统计口径 · 点云为代表性样本');
      }catch(e){$('#loadTxt').textContent='初始化失败：'+e.message;console.error(e);}
    },50);
  };
  texLoader=new THREE.TextureLoader();   // 按需加载用独立 loader，避免再次触发启动进度与 onLoad
  const ld=new THREE.TextureLoader(mgr);
  eager.forEach(k=>{
    TEX[k]=ld.load(TEXRAW[TEXMAP[k]]);
    TEX[k].encoding=THREE.sRGBEncoding;   // 环贴图为真实彩色，同样按 sRGB 解码
    TEX[k].anisotropy=8;
  });
  Object.keys(TEXALIAS).forEach(k=>{if(TEX[TEXALIAS[k]])TEX[k]=TEX[TEXALIAS[k]];});
}
/* 只读调试/自检接口：便于逐天体核对渲染状态 */
window.__SOLAR_DEBUG = function(){
  return {bodies:bodies,moons:moons,S:S,opts:opts,D:D,beltRecs:beltRecs,
    scene:scene,camera:camera,controls:controls,renderer:renderer,THREE:THREE,
    ensureTex:ensureTex, TEXMAP:TEXMAP, TEX:TEX,
    fitK0:fitK0,sizeK:sizeK,orbitR:orbitR,K_REAL:K_REAL,
    select:select,focus:focus,setScale:setScale,applyScale:applyScale,resetView:resetView};
};
start();
})();
