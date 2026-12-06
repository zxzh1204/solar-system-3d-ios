/* ============================================================
   天体外观校准模块（桌面版 / 安卓版 / iPhone 版共用）
   · 贴图：NASA/JPL、Galileo、Cassini、Voyager 2、New Horizons、
           Dawn、OSIRIS-REx、Hayabusa2、Rosetta 的真实全球影像拼图
           （经 Celestia 官方贴图库整理的等距柱状投影）
   · 形状：NASA Planetary Fact Sheet 实测扁率；探测器实测三轴与外形
   · 色彩：海王星按 Irwin et al. 2024 (MNRAS 527) 真彩重定标；
           金星用可见光硫酸云顶，不使用麦哲伦雷达伪彩地表
   ============================================================ */
(function(){
'use strict';

/* 贴图键 → 文件（全部 2:1 等距柱状，环为 1D 径向条带） */
var TEXKEYS = {
  io:'m_io.jpg', europa:'m_europa.jpg', ganymede:'m_ganymede.jpg', callisto:'m_callisto.jpg',
  mimas:'m_mimas.jpg', enceladus:'m_enceladus.jpg', tethys:'m_tethys.jpg', dione:'m_dione.jpg',
  rhea:'m_rhea.jpg', titan:'m_titan.jpg', iapetus:'m_iapetus.jpg', hyperion:'m_hyperion.jpg',
  phoebe:'m_phoebe.jpg', janus:'m_janus.jpg', epimetheus:'m_epimetheus.jpg',
  prometheus:'m_prometheus.jpg', pandora:'m_prometheus.jpg', pan:'m_janus.jpg', atlas:'m_epimetheus.jpg',
  miranda:'m_miranda.jpg', ariel:'m_ariel.jpg', umbriel:'m_umbriel.jpg', titania:'m_titania.jpg',
  oberon:'m_oberon.jpg', puck:'m_puck.jpg',
  triton:'m_triton.jpg', proteus:'m_proteus.jpg', larissa:'m_larissa.jpg',
  charon:'m_charon.jpg', nix:'m_nix.jpg', hydra:'m_hydra.jpg',
  phobos:'m_phobos.jpg', deimos:'m_deimos.jpg',
  amalthea:'m_amalthea.jpg', metis:'m_metis.jpg', thebe:'m_thebe.jpg',
  ceres:'m_ceres.jpg', vesta:'m_vesta.jpg', bennu:'m_bennu.jpg', ryugu:'m_ryugu.jpg',
  eros:'m_eros.jpg', itokawa:'m_itokawa.jpg',
  asteroid:'m_asteroid.jpg', icy:'m_icy.jpg', rocky:'m_rocky.jpg',
  comet67p:'m_67p.jpg', cometNucleus:'m_comet_nucleus.jpg', arrokoth:'m_arrokoth.jpg',
  /* 矮行星 / 大型海外天体：无近距离实拍全球图，依官方光谱与测光色彩重建的表面 */
  eris:'m_dwarf_eris.jpg', makemake:'m_dwarf_makemake.jpg', haumea:'m_dwarf_haumea.jpg',
  quaoar:'m_dwarf_quaoar.jpg', orcus:'m_dwarf_orcus.jpg', gonggong:'m_dwarf_gonggong.jpg',
  sedna:'m_dwarf_sedna.jpg', ed138:'m_dwarf_ed138.jpg', ms4:'m_dwarf_2002ms4.jpg',
  salacia:'m_dwarf_salacia.jpg', varda:'m_dwarf_varda.jpg', ixion:'m_dwarf_ixion.jpg',
  varuna:'m_dwarf_varuna.jpg',
  venusCloud:'2k_venus_atmosphere.jpg', neptuneTrue:'m_neptune_true.jpg',
  ringSaturn:'m_ring_saturn.png', ringUranus:'m_ring_uranus.png', ringJupiter:'m_ring_jupiter.png',
  ringNeptune:'m_ring_neptune.png', ringHaumea:'m_ring_haumea.png',
  ringQuaoar:'m_ring_quaoar.png', ringMakemake:'m_ring_makemake.png'
};

/* 来源说明（信息卡逐颗显示，不把程序化纹理谎称为实拍） */
var SOURCE = {
  io:'Galileo / Voyager 全球彩色拼图', europa:'Galileo / Voyager 冰壳全球拼图',
  ganymede:'Galileo / Voyager 全球拼图', callisto:'Galileo / Voyager 全球拼图',
  mimas:'Cassini 全球彩色拼图', enceladus:'Cassini 全球彩色拼图',
  tethys:'Cassini 全球彩色拼图', dione:'Cassini 全球彩色拼图', rhea:'Cassini 全球彩色拼图',
  titan:'Cassini 近红外地表拼图 + 可见光橙色雾霾合成', iapetus:'Cassini 全球彩色拼图',
  hyperion:'Cassini 全球拼图', phoebe:'Cassini 全球拼图',
  miranda:'Voyager 2 全球拼图', ariel:'Voyager 2 全球拼图', umbriel:'Voyager 2 全球拼图',
  titania:'Voyager 2 全球拼图', oberon:'Voyager 2 全球拼图',
  triton:'Voyager 2 全球彩色拼图', charon:'New Horizons 全球彩色拼图',
  pluto:'New Horizons 真实全球彩色拼图（南半球未成像区羽化补全）',
  phobos:'Viking / Mars Express 全球拼图', deimos:'Viking / Mars Express 全球拼图',
  amalthea:'Galileo / Voyager 全球拼图', metis:'Galileo / Voyager 全球拼图',
  thebe:'Galileo / Voyager 全球拼图', puck:'Voyager 2 低分辨率全球影像',
  janus:'Cassini 全球彩色拼图', epimetheus:'Cassini 全球彩色拼图',
  prometheus:'Cassini 全球彩色拼图', pandora:'Cassini 全球彩色拼图',
  pan:'无独立全球拼图 · 以 Cassini 同类小卫星影像代用',
  atlas:'无独立全球拼图 · 以 Cassini 同类小卫星影像代用',
  nix:'New Horizons 低分辨率全球影像', hydra:'New Horizons 低分辨率全球影像',
  proteus:'Voyager 2 全球拼图', larissa:'Voyager 2 全球拼图',
  ceres:'NASA Dawn 全球拼图', vesta:'NASA Dawn 全球拼图',
  bennu:'OSIRIS-REx 全球拼图', ryugu:'隼鸟 2 号全球拼图', eros:'NEAR Shoemaker 全球拼图',
  comet67p:'Rosetta / OSIRIS 彗核全球拼图',
  venusCloud:'可见光硫酸云顶（非雷达伪彩地表）',
  neptuneTrue:'Voyager 2 + HST / VLT，按 Irwin 2024 真彩重定标',
  ringSaturn:'Cassini 实测环缝结构（含卡西尼缝）',
  ringUranus:'13 条实测窄环（ε 环最亮）',
  asteroid:'通用岩质小天体纹理（非该天体实拍）',
  icy:'通用冰质表面纹理（非该天体实拍）',
  rocky:'通用岩质表面纹理（非该天体实拍）',
  cometNucleus:'暗色粗糙彗核表面重建（反照率约 0.04；无近距离实拍全球图）',
  eris:'依光谱/测光重建：高反照率甲烷冰，亮灰白（无实拍全球图）',
  makemake:'依光谱/测光重建：甲烷乙烷冰 + 托林，红棕色（无实拍全球图）',
  haumea:'依光谱/测光重建：近纯结晶水冰，亮白并带暗红斑（无实拍全球图）',
  quaoar:'依光谱/测光重建：结晶水冰 + 托林，暗红棕（无实拍全球图）',
  orcus:'依光谱/测光重建：结晶水冰 + 甲烷，中性灰白（无实拍全球图）',
  gonggong:'依光谱/测光重建：托林富集，整体暗红色（无实拍全球图）',
  sedna:'依光谱/测光重建：托林富集，深红棕色（无实拍全球图）',
  ed138:'表面颜色尚未测定 · 按中性暗色 TNO 重建（无实拍全球图）',
  ms4:'依测光重建：中性偏暗表面（无实拍全球图）',
  salacia:'依测光重建：低反照率暗灰表面（无实拍全球图）',
  varda:'依光谱/测光重建：红褐色表面（无实拍全球图）',
  ixion:'依光谱/测光重建：红棕色表面（无实拍全球图）',
  varuna:'依测光重建：暗褐色表面（无实拍全球图）',
  ringSaturn:'Cassini 实测环缝结构（D/C/B/卡西尼缝/A/恩克缝/F 环）',
  ringUranus:'13 条实测窄环（ε 环最亮）',
  ringHaumea:'2017 掩星确认的单条窄暗环（半径约 2287 km）',
  ringQuaoar:'2023 掩星确认的两道细环 Q1R / Q2R',
  ringMakemake:'2025 JWST 中红外过量的候选解释：细尘埃环（尚未确认）'
};
var GENERIC_SOURCE = '无独立全球实拍拼图 · 通用岩质/冰质纹理';

/* 天体英文名 → 贴图键 */
var BODY_TEX = {
  'Moon':'moon',
  'Phobos':'phobos','Deimos':'deimos',
  'Metis':'metis','Adrastea':'rocky','Amalthea':'amalthea','Thebe':'thebe',
  'Io':'io','Europa':'europa','Ganymede':'ganymede','Callisto':'callisto',
  'Themisto':'rocky','Leda':'rocky','Himalia':'asteroid','Lysithea':'rocky','Elara':'asteroid',
  'Dia':'rocky','Carme':'rocky','Valetudo':'rocky','Euporie':'rocky','Orthosie':'rocky',
  'Ananke':'rocky','Pasiphae':'rocky','Sinope':'rocky',
  'Pan':'pan','Atlas':'atlas','Prometheus':'prometheus','Pandora':'pandora',
  'Epimetheus':'epimetheus','Janus':'janus','Aegaeon':'rocky','Mimas':'mimas',
  'Methone':'icy','Anthe':'icy','Pallene':'icy','Enceladus':'enceladus','Tethys':'tethys',
  'Telesto':'icy','Calypso':'icy','Dione':'dione','Helene':'icy','Polydeuces':'icy',
  'Rhea':'rhea','Titan':'titan','Hyperion':'hyperion','Iapetus':'iapetus','Phoebe':'phoebe',
  'Ymir':'rocky','Siarnaq':'rocky','Albiorix':'rocky',
  'Cordelia':'rocky','Ophelia':'rocky','Bianca':'rocky','Cressida':'rocky','Desdemona':'rocky',
  'Juliet':'rocky','Portia':'rocky','Rosalind':'rocky','Belinda':'rocky','Puck':'puck',
  'Mab':'rocky','Miranda':'miranda','Ariel':'ariel','Umbriel':'umbriel',
  'Titania':'titania','Oberon':'oberon','Francisco':'rocky','Caliban':'rocky',
  'Stephano':'rocky','Trinculo':'rocky','Sycorax':'rocky','Margaret':'rocky',
  'Prospero':'rocky','Setebos':'rocky',
  'Naiad':'rocky','Thalassa':'rocky','Despina':'rocky','Galatea':'rocky',
  'Larissa':'larissa','Hippocamp':'rocky','Proteus':'proteus','Triton':'triton',
  'Nereid':'rocky','Halimede':'rocky','Sao':'rocky','Laomedeia':'rocky','Psamathe':'rocky','Neso':'rocky',
  'Charon':'charon','Styx':'rocky','Nix':'nix','Kerberos':'rocky','Hydra':'hydra',
  'Dysnomia':'rocky','S/2015 (136472) 1':'rocky','Hiiaka':'icy','Namaka':'icy',
  'Weywot':'rocky','Vanth':'rocky','Xiangliu':'rocky','Actaea':'rocky','Ilmare':'rocky',
  'Ceres':'ceres','Pluto':'pluto',
  'Vesta':'vesta','Eros':'eros','Bennu':'bennu','Ryugu':'ryugu','Itokawa':'itokawa',
  'Gaspra':'asteroid','Ida':'asteroid','Mathilde':'asteroid','Lutetia':'asteroid',
  'Pallas':'asteroid','Hygiea':'asteroid','Psyche':'rocky','Juno':'asteroid','Eunomia':'asteroid',
  'Apophis':'asteroid','Patroclus':'rocky','Hektor':'rocky',
  '67P/Churyumov-Gerasimenko':'comet67p','1P/Halley':'cometNucleus',
  '2P/Encke':'cometNucleus','109P/Swift-Tuttle':'cometNucleus','C/1995 O1 Hale-Bopp':'cometNucleus',
  'C/1996 B2 Hyakutake':'cometNucleus','C/2020 F3':'cometNucleus','96P/Machholz':'cometNucleus',
  'Eris':'eris','Makemake':'makemake','Haumea':'haumea','Quaoar':'quaoar','Orcus':'orcus',
  'Gonggong':'gonggong','Sedna':'sedna','2026 ED138':'ed138','2002 MS4':'ms4',
  'Salacia':'salacia','Varda':'varda','Ixion':'ixion','Varuna':'varuna'
};

/* 行星实测扁率（NASA Planetary Fact Sheet）：极半径 / 赤道半径 */
var FLAT = {sun:1, mercury:1, venus:1, earth:0.99665, mars:0.99410,
            jupiter:0.93513, saturn:0.90204, uranus:0.97710, neptune:0.98290};
var FLAT_NOTE = {saturn:'扁率 0.098（最扁的行星）',jupiter:'扁率 0.065',
  uranus:'扁率 0.023',neptune:'扁率 0.017',earth:'扁率 0.00335',mars:'扁率 0.0059'};

/* 探测器实测形状：a = 三轴比，f = 外形算法，amp = 起伏幅度 */
var SHAPE = {
  'Phobos':{a:[1,.81,.67],f:'irregular',amp:.17,note:'实测 27×22×18 km 马铃薯形，有斯蒂克尼大坑'},
  'Deimos':{a:[1,.80,.73],f:'irregular',amp:.12,note:'实测 15×12×11 km 不规则形'},
  'Metis':{a:[1,.75,.65],f:'irregular',amp:.15,note:'不规则小卫星'},
  'Adrastea':{a:[1,.8,.65],f:'irregular',amp:.18,note:'不规则小卫星'},
  'Amalthea':{a:[1,.58,.51],f:'irregular',amp:.12,note:'实测 250×146×128 km 拉长形，表面偏红'},
  'Thebe':{a:[1,.8,.7],f:'irregular',amp:.14,note:'不规则小卫星'},
  'Pan':{a:[1,.62,1],f:'saucer',amp:.05,note:'Cassini 实测飞碟形（赤道裙边）'},
  'Atlas':{a:[1,.55,1],f:'saucer',amp:.05,note:'Cassini 实测飞碟形（赤道裙边）'},
  'Prometheus':{a:[1,.70,.75],f:'irregular',amp:.16,note:'细长不规则形'},
  'Pandora':{a:[1,.72,.78],f:'irregular',amp:.16,note:'不规则形'},
  'Janus':{a:[1,.78,.85],f:'irregular',amp:.10,note:'不规则形'},
  'Epimetheus':{a:[1,.80,.82],f:'irregular',amp:.12,note:'不规则形'},
  'Hyperion':{a:[1,.80,.63],f:'irregular',amp:.23,note:'实测 360×280×225 km 海绵状不规则形'},
  'Iapetus':{a:[1,.96,1],f:'ridge',amp:.05,note:'实测赤道脊（高达 20 km 的环状山脊）'},
  'Phoebe':{a:[1,.92,.90],f:'irregular',amp:.13,note:'不规则暗色捕获天体'},
  'Puck':{a:[1,.94,.94],f:'irregular',amp:.09,note:'不规则小卫星'},
  'Miranda':{a:[1,.96,.94],f:'irregular',amp:.07,note:'有巨大的维罗纳断崖与冕状地形'},
  'Proteus':{a:[1,.90,.88],f:'irregular',amp:.14,note:'不规则形，有法罗斯大坑'},
  'Larissa':{a:[1,.82,.75],f:'irregular',amp:.16,note:'不规则小卫星'},
  'Naiad':{a:[1,.80,.72],f:'irregular',amp:.16,note:'不规则小卫星'},
  'Thalassa':{a:[1,.78,.72],f:'irregular',amp:.16,note:'不规则小卫星'},
  'Despina':{a:[1,.84,.78],f:'irregular',amp:.14,note:'不规则小卫星'},
  'Galatea':{a:[1,.84,.80],f:'irregular',amp:.14,note:'不规则小卫星'},
  'Nereid':{a:[1,.85,.80],f:'irregular',amp:.14,note:'不规则小卫星'},
  'Nix':{a:[1,.62,.54],f:'irregular',amp:.18,note:'New Horizons 实测拉长不规则形'},
  'Hydra':{a:[1,.55,.50],f:'irregular',amp:.18,note:'New Horizons 实测拉长不规则形'},
  'Kerberos':{a:[1,.60,.55],f:'irregular',amp:.18,note:'不规则双叶状小卫星'},
  'Styx':{a:[1,.62,.55],f:'irregular',amp:.18,note:'不规则小卫星'},
  'Dysnomia':{a:[1,.90,.86],f:'irregular',amp:.08,note:'形状未精测，按不规则小天体示意'},
  'Haumea':{a:[1.30,.82,.60],f:'ellipsoid',amp:.02,note:'实测三轴约 2322×1704×1026 km，太阳系最扁的大天体（3.9 h 自转）'},
  'Varuna':{a:[1.12,.92,.90],f:'ellipsoid',amp:.03,note:'快速自转，可能略拉长'},
  'Vesta':{a:[1,.97,.78],f:'irregular',amp:.08,note:'Dawn 实测 572.6×557.2×446.4 km，南极雷亚希尔维亚盆地'},
  'Pallas':{a:[1,.92,.80],f:'irregular',amp:.13,note:'高倾角不规则大天体'},
  'Hygiea':{a:[1,.97,.93],f:'irregular',amp:.05,note:'VLT 观测接近球形'},
  'Psyche':{a:[1,.82,.72],f:'irregular',amp:.14,note:'金属质不规则形（形状未精测）'},
  'Juno':{a:[1,.82,.74],f:'irregular',amp:.15,note:'不规则 S 型小行星'},
  'Eunomia':{a:[1,.78,.72],f:'irregular',amp:.14,note:'不规则 S 型小行星'},
  'Eros':{a:[1,.38,.36],f:'peanut',amp:.10,note:'NEAR 实测 34×11×11 km 花生/香蕉形'},
  'Bennu':{a:[1,.94,1],f:'top',amp:.05,note:'OSIRIS-REx 实测直径 490 m 陀螺形，有明显赤道脊'},
  'Ryugu':{a:[1,.96,1],f:'top',amp:.05,note:'隼鸟 2 号实测直径约 870 m 陀螺形，赤道脊'},
  'Apophis':{a:[1,.72,.65],f:'irregular',amp:.18,note:'不规则近地小行星（2029 近距离掠过地球）'},
  'Patroclus':{a:[1.25,.72,.70],f:'bilobed',amp:.10,note:'双小行星系统，近似双叶示意'},
  'Hektor':{a:[1.35,.62,.60],f:'bilobed',amp:.10,note:'最大木星特洛伊，哑铃形/双叶结构'},
  '1P/Halley':{a:[1,.55,.52],f:'peanut',amp:.12,note:'Giotto 实测 15×8×8 km 花生形彗核'},
  '67P/Churyumov-Gerasimenko':{a:[1.30,.62,.60],f:'bilobed',amp:.12,note:'Rosetta 实测双叶「橡皮鸭」形彗核'},
  '2P/Encke':{a:[1,.72,.68],f:'irregular',amp:.15,note:'不规则彗核（形状未精测）'},
  '109P/Swift-Tuttle':{a:[1,.75,.70],f:'irregular',amp:.15,note:'不规则彗核（形状未精测）'},
  'C/1995 O1 Hale-Bopp':{a:[1,.84,.80],f:'irregular',amp:.13,note:'大彗核，形状未精测'},
  'C/1996 B2 Hyakutake':{a:[1,.78,.72],f:'irregular',amp:.15,note:'不规则彗核（形状未精测）'},
  'C/2020 F3':{a:[1,.80,.74],f:'irregular',amp:.15,note:'不规则彗核（形状未精测）'},
  '96P/Machholz':{a:[1,.75,.70],f:'irregular',amp:.15,note:'不规则彗核（形状未精测）'}
};

/* 依据实测外形生成几何（半径 1；轴比由 mesh.scale 施加） */
function makeGeometry(THREE, en, w, h){
  var sp=SHAPE[en]||{}, geo=new THREE.SphereGeometry(1,w||40,h||28);
  if(!sp.f||sp.f==='ellipsoid')return geo;
  var pos=geo.attributes.position, amp=sp.amp||.12, f=sp.f;
  for(var i=0;i<pos.count;i++){
    var x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i),r=1,stretch=1;
    var n1=Math.sin(x*3.1+y*1.7)*Math.cos(z*2.9-y*1.1);
    var n2=Math.sin(x*7.3-z*5.1)*Math.cos(y*6.7+x*2.3);
    var n3=Math.sin(y*11.2+x*8.9)*Math.cos(z*10.4);
    if(f==='irregular')      r*=1+amp*(n1*.62+n2*.30+n3*.08);
    else if(f==='top')       r*=1-.30*Math.pow(Math.abs(y),.70)+.085*Math.exp(-Math.pow(y/.13,2))+amp*n1*.25;
    else if(f==='bilobed'){  r*=1-.36*Math.exp(-Math.pow(x/.42,2))+amp*n1*.14; stretch=1.28; }
    else if(f==='peanut'){   r*=1-.22*Math.exp(-Math.pow(x/.50,2))+amp*n1*.12; stretch=1.22; }
    else if(f==='saucer')    r*=1+.34*Math.exp(-Math.pow(y/.16,2))+amp*n2*.10;
    else if(f==='ridge')     r*=1+.10*Math.exp(-Math.pow(y/.09,2))+amp*n1*.08;
    pos.setXYZ(i,x*r*stretch,y*r,z*r);
  }
  pos.needsUpdate=true;geo.computeVertexNormals();return geo;
}
function axisOf(en){return (SHAPE[en]&&SHAPE[en].a)||[1,1,1];}
function shapeNote(en){return (SHAPE[en]&&SHAPE[en].note)||null;}
function texKey(en){return BODY_TEX[en]||null;}
function sourceOf(en){
  var k=BODY_TEX[en];
  if(!k)return GENERIC_SOURCE;
  if(SOURCE[k])return SOURCE[k];
  if(k==='moon')return 'NASA LRO / 阿波罗影像全球拼图';
  return GENERIC_SOURCE;
}
function ringKey(id){
  return {saturn:'ringSaturn',uranus:'ringUranus',jupiter:'ringJupiter',neptune:'ringNeptune'}[id]||null;
}
window.SOLAR_ASTRO={TEXKEYS:TEXKEYS,SOURCE:SOURCE,BODY_TEX:BODY_TEX,FLAT:FLAT,FLAT_NOTE:FLAT_NOTE,
  SHAPE:SHAPE,makeGeometry:makeGeometry,axisOf:axisOf,shapeNote:shapeNote,
  texKey:texKey,sourceOf:sourceOf,ringKey:ringKey,GENERIC_SOURCE:GENERIC_SOURCE};
})();
