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
  var deptViews = ['dashboard', 'efficiency', 'variance', 'plan6'];
  if (ds) ds.style.display = deptViews.indexOf(name) >= 0 ? 'inline' : 'none';
  if (name === 'production') activeProdZones = [];
  if (ms) {
    ms.style.display = (name === 'import' || name === 'shipsample' || name === 'procurement' || name === 'qihold' || name === 'packaging' || name === 'stagnant') ? 'none' : 'inline';
    ms.value = String(activeMonth);
  }
  Object.keys(charts).forEach(k=>destroyChart(k));
  try {
  switch(name){
    case 'dashboard':renderDashboard();break;
    case 'chain':renderChain();break;
    case 'production':renderProduction();break;
    case 'inventory':renderInventory();break;
    case 'stagnant':renderStagnant();break;
    case 'packaging':renderPackaging();break;
    case 'qihold':renderQiHold();break;
    case 'procurement':renderProcurement();break;
    case 'shipsample':(typeof renderOrders==='function'?renderOrders():renderShipSample());break;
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

document.querySelectorAll('.nav-item').forEach(item=>{
  item.addEventListener('click',function(){
    document.querySelectorAll('.nav-item').forEach(n=>n.classList.remove('active'));
    this.classList.add('active');
    showView(this.dataset.view);
  });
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

async function bootApp() {
  showView('dashboard');
  if (typeof initAutoRefresh === 'function') initAutoRefresh();
  if (typeof initDataSync === 'function') {
    initDataSync();
  }
  if (typeof syncFromSharedStore === 'function') {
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
}
bootApp();
