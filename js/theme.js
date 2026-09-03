// ============================================================
// THEME / 护眼配色 + 自定义调色
// ============================================================
var THEME_PRESETS = [
  {id:'dark',  name:'深色',   desc:'默认',     colors:['#0A0E1A','#111827','#4F6EF7']},
  {id:'light', name:'浅色',   desc:'明亮',     colors:['#F8FAFC','#FFFFFF','#4F6EF7']},
  {id:'eye',   name:'护眼绿', desc:'低蓝光',   colors:['#C7EDCC','#E3F5E6','#2D7A4F']},
  {id:'sepia', name:'米黄',   desc:'纸质感',   colors:['#F3E9D2','#FBF6EA','#8B6914']},
  {id:'night', name:'柔蓝夜', desc:'暗色护眼', colors:['#1A2332','#243044','#5B8DEF']},
  {id:'gray',  name:'浅灰',   desc:'低对比',   colors:['#E8EAED','#F4F5F7','#3D6B9A']}
];
var THEME_CUSTOM_KEYS = ['--primary','--primary-bg','--bg','--bg-lighter','--surface','--surface-hover','--text','--text-dim','--text-muted'];
var themeCustom = {};
var themeContrast = 100;

function hexToRgb(hex){
  hex=String(hex||'').replace('#','');
  if(hex.length===3)hex=hex[0]+hex[0]+hex[1]+hex[1]+hex[2]+hex[2];
  var n=parseInt(hex,16);
  if(isNaN(n))return {r:0,g:0,b:0};
  return {r:(n>>16)&255,g:(n>>8)&255,b:n&255};
}
function rgbToHex(r,g,b){
  function h(v){v=Math.max(0,Math.min(255,Math.round(v)));return ('0'+v.toString(16)).slice(-2);}
  return '#'+h(r)+h(g)+h(b);
}
function cssColorToHex(val, fallback){
  val=String(val||'').trim();
  if(!val) return fallback||'#888888';
  if(val.charAt(0)==='#'){
    if(val.length===4) return '#'+val[1]+val[1]+val[2]+val[2]+val[3]+val[3];
    if(val.length>=7) return val.slice(0,7).toLowerCase();
  }
  var m=val.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if(m) return rgbToHex(+m[1],+m[2],+m[3]);
  return fallback||'#888888';
}
function rgbaFromHex(hex,a){
  var c=hexToRgb(hex);
  return 'rgba('+c.r+','+c.g+','+c.b+','+a+')';
}
function mixHex(hex,toward,ratio){
  var a=hexToRgb(cssColorToHex(hex,'#000000')), b=hexToRgb(cssColorToHex(toward,'#ffffff'));
  return rgbToHex(a.r+(b.r-a.r)*ratio, a.g+(b.g-a.g)*ratio, a.b+(b.b-a.b)*ratio);
}
function getCssColor(name){
  return cssColorToHex(getComputedStyle(document.documentElement).getPropertyValue(name).trim(), '#888888');
}
function clearThemeCustomVars(){
  var el=document.documentElement;
  THEME_CUSTOM_KEYS.forEach(function(k){ el.style.removeProperty(k); });
}
function applyThemeCustomOverrides(){
  var el=document.documentElement;
  clearThemeCustomVars();
  var custom=themeCustom||{};
  var contrast=(Number(themeContrast)||100)/100;
  var hasContrast=themeContrast!==100;
  // 清掉内联后读预设底色
  var baseBg=getCssColor('--bg');
  var baseSf=getCssColor('--surface');
  var baseTx=getCssColor('--text');

  var bg=custom.bg||null;
  var surface=custom.surface||null;
  var text=custom.text||null;
  var primary=custom.primary||null;

  if(bg||hasContrast){
    var srcBg=bg||baseBg;
    var bgAdj=hasContrast?mixHex(srcBg, contrast>=1?'#FFFFFF':'#000000', Math.abs(contrast-1)*0.55):srcBg;
    el.style.setProperty('--bg', bgAdj);
    el.style.setProperty('--bg-lighter', mixHex(bgAdj,'#000000',0.06));
  }
  if(surface||hasContrast){
    var srcSf=surface||baseSf;
    var sfAdj=hasContrast?mixHex(srcSf, contrast>=1?'#FFFFFF':'#000000', Math.abs(contrast-1)*0.4):srcSf;
    el.style.setProperty('--surface', sfAdj);
    el.style.setProperty('--surface-hover', mixHex(sfAdj,'#000000',0.05));
  }
  if(text){
    el.style.setProperty('--text', text);
    var bgNow=getCssColor('--bg');
    el.style.setProperty('--text-dim', mixHex(text, bgNow, 0.35));
    el.style.setProperty('--text-muted', mixHex(text, bgNow, 0.5));
  } else if(hasContrast){
    var bgNow2=getCssColor('--bg');
    el.style.setProperty('--text-dim', mixHex(baseTx, bgNow2, 0.35));
    el.style.setProperty('--text-muted', mixHex(baseTx, bgNow2, 0.5));
  }
  if(primary){
    el.style.setProperty('--primary', primary);
    el.style.setProperty('--primary-bg', rgbaFromHex(primary, 0.12));
  }
}
function saveThemeState(){
  localStorage.setItem('theme', document.documentElement.getAttribute('data-theme')||'dark');
  localStorage.setItem('themeCustom', JSON.stringify(themeCustom||{}));
  localStorage.setItem('themeContrast', String(themeContrast||100));
}
function loadThemeState(){
  var saved=localStorage.getItem('theme')||'dark';
  var known=THEME_PRESETS.some(function(t){return t.id===saved;});
  if(!known) saved='dark';
  try{ themeCustom=JSON.parse(localStorage.getItem('themeCustom')||'{}')||{}; }catch(e){ themeCustom={}; }
  themeContrast=parseInt(localStorage.getItem('themeContrast')||'100',10);
  if(isNaN(themeContrast)) themeContrast=100;
  document.documentElement.setAttribute('data-theme', saved);
  applyThemeCustomOverrides();
  syncThemePickers();
  renderThemeGrid();
}
function setTheme(id, opts){
  opts=opts||{};
  if(!THEME_PRESETS.some(function(t){return t.id===id;})) id='dark';
  document.documentElement.setAttribute('data-theme', id);
  if(!opts.keepCustom){
    themeCustom={};
    themeContrast=100;
  }
  clearThemeCustomVars();
  applyThemeCustomOverrides();
  saveThemeState();
  syncThemePickers();
  renderThemeGrid();
  // 图表颜色依赖 CSS 变量，切主题后重绘当前页
  try{
    if(typeof showView==='function' && typeof activeView!=='undefined' && activeView){
      showView(activeView);
    }
  }catch(e){}
}
function renderThemeGrid(){
  var grid=document.getElementById('themeGrid');
  if(!grid) return;
  var cur=document.documentElement.getAttribute('data-theme')||'dark';
  var h='';
  THEME_PRESETS.forEach(function(t){
    h+='<button type="button" class="theme-swatch'+(t.id===cur?' active':'')+'" onclick="setTheme(\''+t.id+'\')" title="'+t.name+'">';
    h+='<div class="theme-swatch-preview">';
    h+='<i style="background:'+t.colors[0]+'"></i>';
    h+='<i style="background:'+t.colors[1]+'"></i>';
    h+='<i style="background:'+t.colors[2]+'"></i>';
    h+='</div>';
    h+='<div class="theme-swatch-name">'+t.name+'</div>';
    h+='<div class="theme-swatch-desc">'+t.desc+'</div>';
    h+='</button>';
  });
  grid.innerHTML=h;
}
function syncThemePickers(){
  // 先清掉再读，确保读到预设底色；再叠自定义
  clearThemeCustomVars();
  var base={
    primary:getCssColor('--primary'),
    bg:getCssColor('--bg'),
    surface:getCssColor('--surface'),
    text:getCssColor('--text')
  };
  applyThemeCustomOverrides();
  var p=document.getElementById('tcPrimary');
  var b=document.getElementById('tcBg');
  var s=document.getElementById('tcSurface');
  var t=document.getElementById('tcText');
  var c=document.getElementById('tcContrast');
  if(p) p.value=themeCustom.primary||base.primary||'#4F6EF7';
  if(b) b.value=themeCustom.bg||base.bg||'#0A0E1A';
  if(s) s.value=themeCustom.surface||base.surface||'#111827';
  if(t) t.value=themeCustom.text||base.text||'#E5E7EB';
  if(c) c.value=String(themeContrast||100);
}
function onThemeColorInput(key, val){
  themeCustom=themeCustom||{};
  themeCustom[key]=val;
  applyThemeCustomOverrides();
  saveThemeState();
  scheduleThemeChartRefresh();
}
function onThemeContrastInput(val){
  themeContrast=parseInt(val,10)||100;
  applyThemeCustomOverrides();
  saveThemeState();
  scheduleThemeChartRefresh();
}
var _themeChartRefreshTimer=null;
function scheduleThemeChartRefresh(){
  if(_themeChartRefreshTimer) clearTimeout(_themeChartRefreshTimer);
  _themeChartRefreshTimer=setTimeout(function(){
    _themeChartRefreshTimer=null;
    try{
      if(typeof showView==='function' && typeof activeView!=='undefined' && activeView){
        showView(activeView);
      }
    }catch(e){}
  }, 350);
}
function resetThemeCustom(){
  themeCustom={};
  themeContrast=100;
  clearThemeCustomVars();
  applyThemeCustomOverrides();
  saveThemeState();
  syncThemePickers();
  try{
    if(typeof showView==='function' && typeof activeView!=='undefined' && activeView){
      showView(activeView);
    }
  }catch(e){}
}
function toggleThemePanel(e){
  if(e) e.stopPropagation();
  var panel=document.getElementById('themePanel');
  if(!panel) return;
  var open=!panel.classList.contains('open');
  panel.classList.toggle('open', open);
  if(open){
    syncThemePickers();
    renderThemeGrid();
  }
}
function closeThemePanel(){
  var panel=document.getElementById('themePanel');
  if(panel) panel.classList.remove('open');
}
// 兼容旧按钮逻辑：快速在深色/浅色间切换
function toggleTheme(){
  var cur=document.documentElement.getAttribute('data-theme');
  setTheme(cur==='light'?'dark':'light');
}
document.addEventListener('click', function(e){
  var panel=document.getElementById('themePanel');
  var picker=e.target && e.target.closest ? e.target.closest('.theme-picker') : null;
  if(panel && panel.classList.contains('open') && !picker) closeThemePanel();
});
document.addEventListener('keydown', function(e){
  if(e.key==='Escape') closeThemePanel();
});
(function(){ loadThemeState(); })();
