// ============================================================
// NAVIGATION
// ============================================================
function toggleProdZone(dept, zone, label){
  var idx = -1;
  for(var i=0; i<activeProdZones.length; i++){
    if(activeProdZones[i].dept===dept && activeProdZones[i].zone===zone){ idx=i; break; }
  }
  if(idx>=0){ activeProdZones.splice(idx,1); }
  else{ activeProdZones.push({dept:dept, zone:zone, label:label}); }
  renderProduction();
}

function showView(name, opts){
  opts = opts || {};
  activeView = name;
  var ds = document.getElementById('deptSelect');
  var ms = document.getElementById('monthSelect');
  // 组织切换已下放到页面内（总览/人效/差异/计划）；顶栏下拉永久隐藏，避免误以为全局生效
  if (ds) ds.style.display = 'none';
  if (typeof syncPageDeptSwitchUI === 'function') syncPageDeptSwitchUI();
  if (name === 'production') activeProdZones = [];
  if (ms) {
    var hideMonth = (name === 'import' || name === 'shipsample' || name === 'qihold' || name === 'packaging' || name === 'stagnant' || name === 'spc' || name === 'blend');
    ms.style.display = hideMonth ? 'none' : 'inline';
    ms.value = String(activeMonth);
    var yb = document.getElementById('yearBadge');
    if (yb) {
      yb.style.display = hideMonth ? 'none' : 'inline-flex';
      if (typeof syncYearBadge === 'function') syncYearBadge();
      else yb.textContent = (Number(activeYear) || Number(dataYear) || new Date().getFullYear()) + '年';
    }
  }
  Object.keys(charts).forEach(k=>destroyChart(k));
  try {
  switch(name){
    case 'dashboard':renderDashboard();break;
    case 'chain':renderChain();break;
    case 'production':renderProduction();break;
    case 'blend':(typeof renderBlendProgress==='function'?renderBlendProgress():null);break;
    case 'inventory':renderInventory();break;
    case 'stagnant':renderStagnant();break;
    case 'packaging':renderPackaging();break;
    case 'qihold':renderQiHold();break;
    case 'procurement':renderProcurement();break;
    case 'shipsample':(typeof renderOrders==='function'?renderOrders():renderShipSample());break;
    case 'spc':(typeof renderSpc==='function'?renderSpc():null);break;
    case 'efficiency':renderEfficiency();break;
    case 'variance':renderVariance();break;
    case 'plan6':renderPlan6();break;
    case 'import':renderImport();break;
    default:renderDashboard();
  }
  } catch (err) {
    console.error('showView', name, err);
    var area = document.getElementById('contentArea');
    if (area) {
      area.innerHTML = '<div class="alert-box" style="margin:16px 0"><h4 style="color:var(--danger)">页面渲染失败</h4><p>' + String(err && err.message ? err.message : err) + '</p></div>';
    }
    return;
  }
  if (!opts.quiet) animateEntrance();
}

function animateEntrance(){
  if(typeof gsap==='undefined')return;
  if(window.__SCM_DEMO_SHOWCASE) return; // 演示页跳过入场动画，避免 chart-box 卡在 opacity:0
  var area=document.getElementById('contentArea');
  if(!area) return;
  // KPI cards stagger in
  var cards=area.querySelectorAll('.kpi-card');
  if(cards.length){
    gsap.fromTo(cards,{opacity:0,y:24,scale:0.96},{opacity:1,y:0,scale:1,duration:0.35,stagger:0.06,ease:'power2.out',clearProps:'transform'});
  }
  // Chain nodes: skip animation to avoid flickering when clicking
  // Chart boxes fade up（统一包装图表用 isolation+overflow 防穿模，不做 transform）
  var boxes=area.querySelectorAll('.chart-box:not(.pack-chart-box)');
  if(boxes.length){
    gsap.fromTo(boxes,{opacity:0,y:20},{opacity:1,y:0,duration:0.4,stagger:0.08,delay:0.15,ease:'power2.out',clearProps:'transform'});
  }
  var packBoxes=area.querySelectorAll('.pack-chart-box');
  if(packBoxes.length){
    gsap.fromTo(packBoxes,{opacity:0},{opacity:1,duration:0.35,delay:0.15,ease:'power2.out'});
  }
  // Table boxes：只用 opacity，避免 transform 破坏 sticky 表头（在检释放穿模）
  var tbs=area.querySelectorAll('.table-box');
  if(tbs.length){
    gsap.fromTo(tbs,{opacity:0},{opacity:1,duration:0.35,delay:0.25,ease:'power2.out'});
  }
  // 表格行：禁止对 tr 做 transform（会与 sticky thead 叠层穿模）；在检表明细也不做行动画
  var rows=area.querySelectorAll('.table-box:not(#qiHoldTableRoot) tbody tr');
  if(rows.length>0 && rows.length<=30){
    gsap.fromTo(rows,{opacity:0},{opacity:1,duration:0.2,stagger:0.015,delay:0.3,ease:'power2.out'});
  }
}

function isMobileNavLayout() {
  try {
    return window.matchMedia && window.matchMedia('(max-width: 768px)').matches;
  } catch (e) {
    return window.innerWidth <= 768;
  }
}

function openMobileNav() {
  document.body.classList.add('nav-open');
  var btn = document.getElementById('navToggle');
  if (btn) {
    btn.setAttribute('aria-label', '关闭菜单');
    btn.setAttribute('aria-expanded', 'true');
  }
}

function closeMobileNav() {
  document.body.classList.remove('nav-open');
  var btn = document.getElementById('navToggle');
  if (btn) {
    btn.setAttribute('aria-label', '打开菜单');
    btn.setAttribute('aria-expanded', 'false');
  }
}

function toggleMobileNav(event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }
  if (document.body.classList.contains('nav-open')) closeMobileNav();
  else openMobileNav();
}

document.querySelectorAll('.nav-item').forEach(item=>{
  item.addEventListener('click',function(){
    document.querySelectorAll('.nav-item').forEach(n=>n.classList.remove('active'));
    this.classList.add('active');
    showView(this.dataset.view);
    if (isMobileNavLayout()) closeMobileNav();
  });
});

window.addEventListener('resize', function () {
  if (!isMobileNavLayout()) closeMobileNav();
});

// Init
bindShipDbOverdueTableEvents();
bindShipDbSalesOrderTableEvents();
bindShipDbCustomerDrawerEvents();
bindQiHoldTableEvents();
updateSavedBadge();
if (typeof enrichInvProductsWithMaterialNames === 'function' && store && store.inv) {
  enrichInvProductsWithMaterialNames(store.inv);
}

function isScmCloudReadOnly() {
  var flag = window.__SCM_CLOUDBASE__;
  if (!flag) return false;
  if (flag === true) return true;
  return !!(flag && flag.readOnly);
}

/** 云端静态托管：隐藏本机导入/刷新/船样入口，避免误操作 */
function applyScmCloudReadOnlyUi() {
  if (!isScmCloudReadOnly()) return;
  try {
    document.body.classList.add('scm-cloud-readonly');
    document.querySelectorAll('.nav-item[data-view="import"], .nav-item[data-view="shipsample"]').forEach(function (el) {
      el.style.display = 'none';
    });
    document.querySelectorAll('.auto-refresh-bar').forEach(function (el) {
      el.style.display = 'none';
    });
    document.querySelectorAll('button[onclick*="autoImportFolder"], button[onclick*="data-view=import"]').forEach(function (el) {
      el.style.display = 'none';
    });
    var status = document.getElementById('fileStatus');
    if (status) {
      var built = (window.INITIAL_DATA && window.INITIAL_DATA._builtAt) || (store && store._builtAt) || '';
      var builtLabel = '';
      if (built) {
        try {
          var d = new Date(built);
          if (!isNaN(d.getTime())) {
            builtLabel = d.getFullYear() + '-' +
              String(d.getMonth() + 1).padStart(2, '0') + '-' +
              String(d.getDate()).padStart(2, '0') + ' ' +
              String(d.getHours()).padStart(2, '0') + ':' +
              String(d.getMinutes()).padStart(2, '0');
          }
        } catch (e2) {}
      }
      status.textContent = builtLabel
        ? ('云端只读 · 数据批次 ' + builtLabel)
        : '云端只读 · 数据由本机部署更新';
      status.title = built ? ('data.js _builtAt = ' + built) : '';
    }
  } catch (e) {}
  // 兜底：若仍被点到导入/船样，直接回总览
  var _showView = typeof showView === 'function' ? showView : null;
  if (_showView && !window.__SCM_CLOUD_SHOWVIEW_WRAPPED) {
    window.__SCM_CLOUD_SHOWVIEW_WRAPPED = true;
    window.showView = function (view, opts) {
      if (view === 'import' || view === 'shipsample') view = 'dashboard';
      return _showView(view, opts);
    };
  }
}

function runDeferredSharedStoreSync() {
  if (window.__SCM_OFFLINE_HTML || location.protocol === 'file:') return;
  if (isScmCloudReadOnly()) return;
  if (typeof syncFromSharedStore !== 'function') return;
  syncFromSharedStore().then(function(result) {
    if (result === 'pulled' || result === 'bootstrapped' || result === 'pushed-newer-local') {
      if (typeof enrichInvProductsWithMaterialNames === 'function' && store && store.inv) {
        enrichInvProductsWithMaterialNames(store.inv);
      }
      updateSavedBadge();
      showView(activeView || 'dashboard', { quiet: true });
    }
    if (typeof startSharedStorePoll === 'function') startSharedStorePoll();
  });
}

async function bootApp() {
  applyScmCloudReadOnlyUi();
  var bootView = 'dashboard';
  try {
    var q = new URLSearchParams(location.search || '');
    var v = String(q.get('view') || '').trim();
    if (isScmCloudReadOnly() && (v === 'import' || v === 'shipsample')) v = 'dashboard';
    if (v && document.querySelector('.nav-item[data-view="' + v + '"]')) bootView = v;
  } catch (e) {}
  showView(bootView);
  try {
    document.querySelectorAll('.nav-item').forEach(function (n) {
      n.classList.toggle('active', n.dataset.view === bootView);
    });
  } catch (e2) {}
  if (typeof initAutoRefresh === 'function') initAutoRefresh();
  // 云端只读：无 LM Studio /api/ai，不挂 AI 浮窗
  if (!isScmCloudReadOnly()) {
    setTimeout(function() {
      if (typeof initAiAssistant === 'function') initAiAssistant();
    }, 300);
  }
  setTimeout(function() {
    if (typeof initDataSync === 'function') initDataSync();
  }, 1200);
  setTimeout(runDeferredSharedStoreSync, 1800);
}
bootApp();
