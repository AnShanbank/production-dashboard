// ============================================================
// DUAL DATA STORES
// ============================================================
// 冻结 data.js 快照：禁止 store 与 INITIAL_DATA 共享引用（否则共享仓同步会挖空 data.js）
var PRISTINE_INITIAL_DATA = null;
try {
  if (window.INITIAL_DATA && window.INITIAL_DATA.dept1) {
    PRISTINE_INITIAL_DATA = JSON.parse(JSON.stringify(window.INITIAL_DATA));
  }
} catch (ePristine) {
  PRISTINE_INITIAL_DATA = null;
}
function getPristineInitialData(){
  return PRISTINE_INITIAL_DATA || window.INITIAL_DATA || null;
}
function rawMaterialsNeedsConstraintRefresh(localRaw, initRaw){
  if(!initRaw || !initRaw.loaded || !initRaw.safeStockFileName) return false;
  if(!localRaw || !localRaw.loaded) return true;
  var initSafe=Number((initRaw.summary&&initRaw.summary.totalSafeStock)||0);
  var localSafe=Number((localRaw.summary&&localRaw.summary.totalSafeStock)||0);
  if(!localRaw.safeStockFileName) return true;
  if(localSafe===0 && initSafe>0) return true;
  // 本地仍是旧「无约束」结构：缺 constraintMatched / monitorLgorts
  var sample=(localRaw.items&&localRaw.items[0])||null;
  if(initSafe>0 && sample && typeof sample.constraintMatched==='undefined' && !(localRaw.monitorLgorts&&localRaw.monitorLgorts.length)) return true;
  // 库位明细（含产品等级）本地缺失时同步
  var initSample=(initRaw.items&&initRaw.items[0])||null;
  if(initSample && Array.isArray(initSample.locDetails) && sample && !Array.isArray(sample.locDetails)) return true;
  // 新月度采购跟进（Sheet1 需求/采购计划）本地缺失时同步
  var initFollow=initRaw.followByMonth||{};
  var localFollow=localRaw.followByMonth||{};
  var months=Object.keys(initFollow);
  for(var i=0;i<months.length;i++){
    var m=months[i];
    if(!localFollow[m] || Number(localFollow[m].itemCount||0)<Number(initFollow[m].itemCount||0)) return true;
  }
  return false;
}
function cloneRawMaterials(src){
  try{ return JSON.parse(JSON.stringify(src)); }catch(e){ return src; }
}
function ensureRawMaterialsFromInitial(target){
  if(!target) return false;
  var pristine=getPristineInitialData();
  var initRaw=pristine && pristine.rawMaterials;
  if(!initRaw || !initRaw.loaded) return false;
  var refreshed=false;
  if(rawMaterialsNeedsConstraintRefresh(target.rawMaterials, initRaw)){
    target.rawMaterials=cloneRawMaterials(initRaw);
    refreshed=true;
  }
  var cur=target.rawMaterials || {};
  // 原料库存曲线：始终跟 data.js（localStorage 旧包可能没有）
  if(initRaw.productHistory && Object.keys(initRaw.productHistory).length){
    cur.productHistory=cloneData(initRaw.productHistory);
  }
  return refreshed;
}
function ensureInvFromInitial(target){
  if(!target) return false;
  var pristine=getPristineInitialData();
  var initInv=pristine && pristine.inv;
  if(!initInv || initInv._empty) return false;
  var cur=target.inv || {};
  var curCount=(cur.dyeProducts||[]).length + (cur.interProducts||[]).length + (cur.products||[]).length;
  if(cur.loaded && curCount > 0){
    // 单品库存曲线：始终跟 data.js（localStorage 旧包可能没有）
    if(initInv.productHistory && Object.keys(initInv.productHistory).length){
      cur.productHistory = cloneData(initInv.productHistory);
    }
    if((!cur.history || !cur.history.length) && initInv.history && initInv.history.length){
      cur.history = cloneData(initInv.history);
    }
    return false;
  }
  target.inv=cloneData(initInv);
  return true;
}
// 升版会换 localStorage key，旧缓存自动失效（运行计划接入后避免「刷新仍月计划=0」）
var STORE_SCHEMA_VERSION = '20261106_daily_from_sap_v1';
var STORE_KEY = ((typeof IS_AUTO_MODE !== 'undefined' && IS_AUTO_MODE) ? 'scm_store_auto' : 'scm_store') + '_' + STORE_SCHEMA_VERSION;
var _sharedStorePushTimer = null;
var _sharedStoreSyncing = false;
function isLocalDevHost() {
  var h = String(location.hostname || '').toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1';
}
function saveStore(opts) {
  opts = opts || {};
  // 离线单文件已内嵌完整快照：禁止再 JSON.stringify 整包写 localStorage（打开会卡数秒）
  if (window.__SCM_OFFLINE_HTML) return;
  try {
    var ts=new Date().toISOString();
    store._savedAt=ts;
    if(!store._builtAt && window.INITIAL_DATA && window.INITIAL_DATA._builtAt) store._builtAt=window.INITIAL_DATA._builtAt;
    if(store._prodLogicVersion == null) store._prodLogicVersion = 7;
    localStorage.setItem(STORE_KEY,JSON.stringify(store));
  }
  catch(e) { console.warn('localStorage full, cannot save'); }
  if (opts.publish) publishSharedStore();
}
function applySharedStoreInPlace(remote) {
  if (!remote || !remote.dept1 || !remote.sc) return false;
  var keepMap = store.materialNameMap || (window.INITIAL_DATA && window.INITIAL_DATA.materialNameMap) || null;
  Object.keys(store).forEach(function(k) { delete store[k]; });
  Object.keys(remote).forEach(function(k) { store[k] = remote[k]; });
  if ((!store.materialNameMap || !Object.keys(store.materialNameMap).length) && keepMap) {
    store.materialNameMap = keepMap;
  } else if (window.INITIAL_DATA && window.INITIAL_DATA.materialNameMap) {
    // 对照表以 data.js 为准，避免共享旧包覆盖
    store.materialNameMap = window.INITIAL_DATA.materialNameMap;
  }
  // 生产监控：共享仓可能是旧计划（缺 301/185），始终用 data.js 对齐产量/计划/工段
  var pristine = getPristineInitialData();
  if (pristine) {
    ['dept1', 'dept2'].forEach(function(k) {
      if (!pristine[k]) return;
      store[k] = applyDeptProductionFromInitial(store[k] || {}, pristine[k]);
      normalizeDeptMonthlyPlans(store[k]);
      enrichDeptWorkshopDetails(store[k]);
    });
    if (pristine._builtAt) store._builtAt = pristine._builtAt;
    if (pristine.materialNameMap) store.materialNameMap = pristine.materialNameMap;
    if (pristine.keyIntermediates) store.keyIntermediates = pristine.keyIntermediates;
    ensureRawMaterialsFromInitial(store);
    ensureInvFromInitial(store);
    store._prodLogicVersion = Math.max(Number(store._prodLogicVersion) || 0, 12);
  }
  if (typeof enrichInvProductsWithMaterialNames === 'function' && store.inv) {
    enrichInvProductsWithMaterialNames(store.inv);
  }
  window.store = store;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch (e) {
    console.warn('localStorage full, cannot mirror shared store');
  }
  return true;
}
function publishSharedStore() {
  if (!store || !store.dept1 || !store.sc) return Promise.resolve(false);
  store._publishedAt = new Date().toISOString();
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch (e) {}
  return fetch('/api/shared-store', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ store: store })
  }).then(function(res) {
    return res.json().catch(function() { return { ok: false }; }).then(function(data) {
      return !!(res.ok && data && data.ok);
    });
  }).catch(function(err) {
    console.warn('publishSharedStore failed', err);
    return false;
  });
}
function schedulePublishSharedStore() {
  if (_sharedStorePushTimer) clearTimeout(_sharedStorePushTimer);
  _sharedStorePushTimer = setTimeout(function() {
    _sharedStorePushTimer = null;
    publishSharedStore();
  }, 400);
}
async function syncFromSharedStore() {
  if (_sharedStoreSyncing) return 'busy';
  _sharedStoreSyncing = true;
  try {
    var metaRes = await fetch('/api/shared-store?meta=1', { cache: 'no-store' });
    if (!metaRes.ok) return 'http-' + metaRes.status;
    var meta = await metaRes.json();
    var remotePubHint = meta && meta.publishedAt || '';
    var localPubHint = store && store._publishedAt || '';
    if (remotePubHint && localPubHint && remotePubHint === localPubHint) return 'same';
    if (!meta || !meta.hasStore) {
      if (isLocalDevHost() && store && store.dept1 && store.sc) {
        var okBoot = await publishSharedStore();
        return okBoot ? 'bootstrapped' : 'bootstrap-failed';
      }
      return 'empty';
    }
    var res = await fetch('/api/shared-store', { cache: 'no-store' });
    if (!res.ok) return 'http-' + res.status;
    var data = await res.json();
    var remote = data && data.store;
    if (remote && remote.dept1 && remote.sc) {
      var localPub = store && store._publishedAt || '';
      var remotePub = remote._publishedAt || '';
      if (localPub && remotePub && localPub === remotePub) return 'same';
      if (localPub && remotePub && localPub > remotePub) {
        // 本机刚导入过、比共享更新：回写共享
        await publishSharedStore();
        return 'pushed-newer-local';
      }
      if (applySharedStoreInPlace(remote)) {
        // 拉下来后已用 data.js 对齐生产计划；回写共享，避免局域网继续下发上月手工计划
        try { await publishSharedStore(); } catch (ePub) {}
        return 'pulled';
      }
      return 'apply-failed';
    }
    // 尚无共享数据：仅本机地址自动发布，避免局域网旧缓存污染
    if (isLocalDevHost() && store && store.dept1 && store.sc) {
      var ok = await publishSharedStore();
      return ok ? 'bootstrapped' : 'bootstrap-failed';
    }
    return 'empty';
  } catch (e) {
    console.warn('syncFromSharedStore failed', e);
    return 'error';
  } finally {
    _sharedStoreSyncing = false;
  }
}
var _sharedStorePollTimer = null;
var _lastPolledPublishedAt = '';
function applyPulledSharedStoreView() {
  if (typeof enrichInvProductsWithMaterialNames === 'function' && store && store.inv) {
    enrichInvProductsWithMaterialNames(store.inv);
  }
  if (typeof updateSavedBadge === 'function') updateSavedBadge();
  if (typeof showView === 'function') showView(typeof activeView !== 'undefined' ? activeView : 'dashboard', { quiet: true });
}
async function pollSharedStoreIfNeeded() {
  if (_sharedStoreSyncing) return;
  if (typeof window !== 'undefined' && Date.now() < Number(window._importQuietUntil || 0)) return;
  if (typeof activeView !== 'undefined' && activeView === 'import') return;
  try {
    var res = await fetch('/api/shared-store?meta=1', { cache: 'no-store' });
    if (!res.ok) return;
    var data = await res.json();
    var remotePub = data && data.publishedAt || '';
    var localPub = store && store._publishedAt || '';
    if (!remotePub || remotePub === localPub || remotePub === _lastPolledPublishedAt) return;
    var result = await syncFromSharedStore();
    if (result === 'pulled') {
      _lastPolledPublishedAt = remotePub;
      applyPulledSharedStoreView();
    }
  } catch (e) {}
}
function startSharedStorePoll() {
  if (_sharedStorePollTimer) return;
  _sharedStorePollTimer = setInterval(function() {
    pollSharedStoreIfNeeded();
  }, 15000);
}
function hasMeaningfulRows(rows, keys){
  return (rows||[]).some(function(row){
    return keys.some(function(key){ return Math.abs(Number(row && row[key]) || 0) > 0; });
  });
}
function hasMeaningfulDeptProductionData(dept){
  if(!dept) return false;
  if(hasMeaningfulRows(dept.workshops, ['planned','actual','sap','deviation'])) return true;
  if(hasMeaningfulRows(dept.monthly, ['dye','actual','mix','powder','logistics','sales'])) return true;
  if(hasMeaningfulRows(dept.daily, ['sapIn','actualIn','planIn','ship','cumActual','cumPlan','diff'])) return true;
  if(hasMeaningfulRows(dept.regions, ['plan','actual','sap','diff'])) return true;
  return (dept.monthlyPlan||[]).length > 0;
}
function cloneData(val){
  return val == null ? val : JSON.parse(JSON.stringify(val));
}
function enrichDeptWorkshopDetails(dept){
  if(!dept) return;
  var workshops=dept.workshops||[];
  var plans=dept.monthlyPlan||[];
  var workshopPlanMap={};
  // 只使用当前月份的计划数据，避免数据累加错误
  var currentMonthPlans=[];
  if(dept.planMonthImported){
    currentMonthPlans=plans.filter(function(p){ return Number(p.month)===Number(dept.planMonthImported); });
  }
  // 如果没有明确的导入月份，则先尝试获取最新的月份
  if(currentMonthPlans.length===0){
    var months=plans.map(function(p){ return Number(p.month)||0; }).filter(function(m){ return m>0; });
    if(months.length>0){
      var latestMonth=Math.max.apply(Math, months);
      currentMonthPlans=plans.filter(function(p){ return Number(p.month)===latestMonth; });
    }
  }
  // 如果还是没有，就使用所有计划（虽然这可能还是有问题，但至少能显示点东西）
  var plansToUse=currentMonthPlans.length>0?currentMonthPlans:plans;
  var planCutoffDay = resolveMonthlyPlanCutoffDay(
    (currentMonthPlans.length && Number(currentMonthPlans[0].month)) || Number(dept && dept.planMonthImported) || (new Date()).getMonth() + 1,
    dept
  );
  plansToUse.forEach(function(p){
    var wid=String(p && p.workshop || '').trim().replace(/工段/g,'').trim();
    if(!wid) return;
    var cat=String((p && (p.category||p.category1)) || '').trim() || String((p && p.code) || '').trim() || '未分类';
    if(!workshopPlanMap[wid]) workshopPlanMap[wid]={ categories:[], detailMap:{} };
    var rec=workshopPlanMap[wid];
    if(rec.categories.indexOf(cat)<0) rec.categories.push(cat);
    if(!rec.detailMap[cat]) rec.detailMap[cat]={ category:cat, planned:0, actual:0, sap:0, actualUsed:0, deviation:0 };
    rec.detailMap[cat].planned += resolveMonthlyPlanDecomposedTon(p, planCutoffDay);
    rec.detailMap[cat].actual += Number(p.completed)||0;
    rec.detailMap[cat].actualUsed += Number(p.completed)||0;
  });
  workshops.forEach(function(w){
    if(typeof w.sap === 'undefined') w.sap = 0;
    var rec=workshopPlanMap[String(w.id||'').trim()];
    // 如果工段已经有了实时明细，就不覆盖
    if(w.details && w.details.length > 0 && w.categories && w.categories.length > 0){
      return;
    }
    if(!rec){
      if(!w.categories) w.categories = w.category ? [w.category] : [];
      if(!w.details) w.details = [];
      return;
    }
    var detailRows=Object.values(rec.detailMap);
    var totalActual=detailRows.reduce(function(s,d){ return s + (Number(d.actual)||0); }, 0);
    var totalPlanned=detailRows.reduce(function(s,d){ return s + (Number(d.planned)||0); }, 0);
    var workshopSap=Number(w.sap)||0;
    // SAP 没有值时保持 0，禁止用 OA 实际入库伪装成 SAP
    // 确保 store 里的 w.sap 也是对的
    w.sap = Math.round(workshopSap * 100) / 100;
    detailRows.forEach(function(d){
      var weight = totalActual>0 ? (d.actual/totalActual) : (totalPlanned>0 ? d.planned/totalPlanned : 0);
      d.sap = workshopSap>0 ? Math.round(workshopSap * weight * 100) / 100 : 0;
      d.planned = Math.round(d.planned * 100) / 100;
      d.actual = Math.round(d.actual * 100) / 100;
      d.actualUsed = Math.round(d.actualUsed * 100) / 100;
      var used = d.sap>0 ? d.sap : d.actualUsed;
      d.deviation = Math.round((used - d.planned) * 100) / 100;
    });
    detailRows.sort(function(a,b){ return (b.planned||0) - (a.planned||0); });
    // 只有在没有实时明细时，才用计划补充 categories 和 details
    if(!w.categories || !w.categories.length) w.categories = rec.categories.slice();
    if(!w.category && rec.categories.length) w.category = rec.categories[0];
    if(!w.details || !w.details.length) w.details = detailRows;
  });
}
function deptSourceFileRank(dept){
  // 取计划/实际/主文件名中最大 MMDD，避免只看 auto 文件名导致手工计划更新不刷新
  var names = [
    (dept && dept.planSourceFileName) || '',
    (dept && dept.manualSupplementFileName) || '',
    (dept && dept.actualSourceFileName) || '',
    (dept && dept.fileName) || ''
  ];
  var best = 0;
  names.forEach(function(name){
    var rank = typeof extractDateRankFromName === 'function'
      ? extractDateRankFromName(name)
      : (function(){
          if (typeof extractDatePartsFromName === 'function') {
            var p = extractDatePartsFromName(name);
            return p ? (p.year * 10000 + p.month * 100 + p.day) : 0;
          }
          var m = String(name || '').match(/(20\d{2})[.\-_]?((0[1-9]|1[0-2]))[.\-_]?([0-3]\d)/);
          if (m) return Number(m[1] + m[2] + m[4]);
          m = String(name || '').match(/(?:^|[^\d])(\d{2})(0[1-9]|1[0-2])([0-3]\d)(?:[^\d]|$)/);
          if (m) {
            var yy = Number(m[1]);
            var y = yy >= 70 ? 1900 + yy : 2000 + yy;
            return y * 10000 + Number(m[2]) * 100 + Number(m[3]);
          }
          m = String(name || '').match(/(?:^|[^\d])(0[1-9]|1[0-2])([0-3]\d)(?:[^\d]|$)/);
          return m ? (new Date().getFullYear() * 10000 + Number(m[1]) * 100 + Number(m[2])) : 0;
        })();
    if (rank > best) best = rank;
  });
  return best;
}
function shouldRefreshDeptProductionFromInitial(savedDept, initialDept){
  if(!hasMeaningfulDeptProductionData(initialDept)) return false;
  if(!hasMeaningfulDeptProductionData(savedDept)) return true;
  var savedRank = deptSourceFileRank(savedDept);
  var initialRank = deptSourceFileRank(initialDept);
  if(initialRank > savedRank) return true;
  var savedPlanMonth = Number(savedDept && savedDept.planMonthImported) || 0;
  var initialPlanMonth = Number(initialDept && initialDept.planMonthImported) || 0;
  if(initialPlanMonth > savedPlanMonth) return true;
  var savedWs = (savedDept.workshops || []).length;
  var initialWs = (initialDept.workshops || []).length;
  if(initialWs > 0 && savedWs === 0) return true;
  if(initialPlanMonth > 0 && savedPlanMonth === initialPlanMonth && initialWs > savedWs) return true;
  // 计划/实际来源文件名变化 → 强制对齐（避免旧 LS 缺手工计划导致 301 等工段消失）
  var initPlanFile = String(initialDept.planSourceFileName || initialDept.planFileName || '').trim();
  var savedPlanFile = String(savedDept.planSourceFileName || savedDept.planFileName || '').trim();
  if(initPlanFile && initPlanFile !== savedPlanFile) return true;
  var initActualFile = String(initialDept.actualSourceFileName || initialDept.fileName || '').trim();
  var savedActualFile = String(savedDept.actualSourceFileName || savedDept.fileName || '').trim();
  if(initActualFile && initActualFile !== savedActualFile) return true;
  if(initialPlanMonth > 0){
    function countPositivePlans(dept, month){
      return (dept && dept.monthlyPlan || []).filter(function(p){
        return Number(p && p.month) === month && (Number(p && p.monthPlan) || 0) > 0;
      }).length;
    }
    if(countPositivePlans(initialDept, initialPlanMonth) > countPositivePlans(savedDept, initialPlanMonth)) return true;
  }
  return false;
}
function replaceMonthlyPlansByMonths(existingPlans, incomingPlans){
  var months = Array.from(new Set((incomingPlans || []).map(function(p){ return Number(p && p.month) || 0; }).filter(function(m){ return m > 0; })));
  if(!months.length) return (existingPlans || []).slice();
  var keep = (existingPlans || []).filter(function(p){ return months.indexOf(Number(p && p.month) || 0) < 0; });
  return keep.concat((incomingPlans || []).map(function(p){ return Object.assign({}, p); }));
}
function mergeMonthlyPlanHistory(existingPlans, incomingPlans, incomingPlanMonth){
  // 按月合并：incoming 覆盖同月，其它历史月保留
  var merged;
  if(!(incomingPlans || []).length) merged = (existingPlans || []).slice();
  else if(!(existingPlans || []).length) merged = cloneData(incomingPlans || []);
  else merged = replaceMonthlyPlansByMonths(existingPlans || [], incomingPlans || []);
  var cap = Number(incomingPlanMonth) || 0;
  if(cap > 0){
    var incomingMonths = {};
    (incomingPlans || []).forEach(function(p){
      var pm = Number(p && p.month) || 0;
      if(pm) incomingMonths[pm] = true;
    });
    merged = merged.filter(function(p){
      var pm = Number(p && p.month) || 0;
      if(pm > cap && !incomingMonths[pm]) return false;
      return true;
    });
  }
  return merged;
}
function applyDeptProductionFromInitial(savedDept, initialDept){
  if(!savedDept || !initialDept) return savedDept;
  var mergedPlans = mergeMonthlyPlanHistory(savedDept.monthlyPlan || [], initialDept.monthlyPlan || [], initialDept.planMonthImported);
  var planMonth = Number(initialDept.planMonthImported) || 0;
  if(!planMonth){
    var ms = mergedPlans.map(function(p){ return Number(p && p.month) || 0; }).filter(Boolean);
    if(ms.length) planMonth = Math.max.apply(null, ms);
  }
  return Object.assign({}, cloneData(savedDept), {
    monthly: cloneData(initialDept.monthly || []),
    daily: cloneData(initialDept.daily || []),
    workshops: cloneData(initialDept.workshops || []),
    regions: cloneData(initialDept.regions || []),
    monthlyPlan: mergedPlans,
    monthlyPlanManual: cloneData(initialDept.monthlyPlanManual || savedDept.monthlyPlanManual || []),
    monthlyPlanRun: cloneData(initialDept.monthlyPlanRun || savedDept.monthlyPlanRun || []),
    seriesInbound: cloneData(initialDept.seriesInbound || savedDept.seriesInbound || []),
    workshopDailyInbound: cloneData(initialDept.workshopDailyInbound || savedDept.workshopDailyInbound || {}),
    sapProductByMonth: cloneData(initialDept.sapProductByMonth || savedDept.sapProductByMonth || {}),
    prodGradeByMonth: cloneData(initialDept.prodGradeByMonth || savedDept.prodGradeByMonth || {}),
    prodGradeFileName: initialDept.prodGradeFileName || savedDept.prodGradeFileName || '',
    inventory: cloneData(initialDept.inventory || savedDept.inventory || []),
    efficiency: cloneData(initialDept.efficiency || {}),
    planMonthImported: planMonth || initialDept.planMonthImported,
    fileName: initialDept.fileName || savedDept.fileName,
    actualSourceFileName: initialDept.actualSourceFileName || initialDept.fileName || savedDept.actualSourceFileName,
    actualSourceUpdatedAt: initialDept.actualSourceUpdatedAt || savedDept.actualSourceUpdatedAt,
    planSourceFileName: initialDept.planSourceFileName || savedDept.planSourceFileName,
    planSourceUpdatedAt: initialDept.planSourceUpdatedAt || savedDept.planSourceUpdatedAt,
    planSourceKind: initialDept.planSourceKind || savedDept.planSourceKind,
    planFileName: initialDept.planFileName || savedDept.planFileName,
    manualSupplementFileName: initialDept.manualSupplementFileName || savedDept.manualSupplementFileName,
    sapChanliangFileName: initialDept.sapChanliangFileName || savedDept.sapChanliangFileName,
    dataDate: initialDept.dataDate || savedDept.dataDate,
    loaded: initialDept.loaded != null ? initialDept.loaded : savedDept.loaded
  });
}
function repairDeptProductionFromInitial(savedDept, initialDept){
  if(!savedDept || !initialDept) return;
  if(!hasMeaningfulRows(savedDept.monthly, ['dye','actual','mix','powder','logistics','sales']) && hasMeaningfulRows(initialDept.monthly, ['dye','actual','mix','powder','logistics','sales'])) savedDept.monthly = cloneData(initialDept.monthly);
  // 新数据有有效 SAP(dye) 而旧数据没有 → 必须覆盖
  if(hasMeaningfulRows(initialDept.monthly, ['dye']) && !hasMeaningfulRows(savedDept.monthly, ['dye'])) savedDept.monthly = cloneData(initialDept.monthly);
  if(!hasMeaningfulRows(savedDept.daily, ['sapIn','actualIn','planIn','ship','cumActual','cumPlan','diff']) && hasMeaningfulRows(initialDept.daily, ['sapIn','actualIn','planIn','ship','cumActual','cumPlan','diff'])) savedDept.daily = cloneData(initialDept.daily);
  if(hasMeaningfulRows(initialDept.daily, ['sapIn']) && !hasMeaningfulRows(savedDept.daily, ['sapIn'])) savedDept.daily = cloneData(initialDept.daily);
  if(!hasMeaningfulRows(savedDept.workshops, ['planned','actual','sap','deviation']) && hasMeaningfulRows(initialDept.workshops, ['planned','actual','sap','deviation'])) savedDept.workshops = cloneData(initialDept.workshops);
  if(hasMeaningfulRows(initialDept.workshops, ['sap']) && !hasMeaningfulRows(savedDept.workshops, ['sap'])) savedDept.workshops = cloneData(initialDept.workshops);
  if(!hasMeaningfulRows(savedDept.regions, ['plan','actual','sap','diff']) && hasMeaningfulRows(initialDept.regions, ['plan','actual','sap','diff'])) savedDept.regions = cloneData(initialDept.regions);
  if((savedDept.regions||[]).length && !hasMeaningfulRows(savedDept.regions, ['sap']) && hasMeaningfulRows(initialDept.regions, ['sap'])) savedDept.regions = cloneData(initialDept.regions);
  if((initialDept.monthlyPlan||[]).length){
    savedDept.monthlyPlan = mergeMonthlyPlanHistory(savedDept.monthlyPlan || [], initialDept.monthlyPlan || [], initialDept.planMonthImported);
  }
  if((initialDept.monthlyPlanManual||[]).length){
    savedDept.monthlyPlanManual = cloneData(initialDept.monthlyPlanManual);
  }
  if((initialDept.monthlyPlanRun||[]).length){
    savedDept.monthlyPlanRun = cloneData(initialDept.monthlyPlanRun);
  }
  if(initialDept.planSourceKind) savedDept.planSourceKind = initialDept.planSourceKind;
  if((initialDept.seriesInbound||[]).length){
    savedDept.seriesInbound = cloneData(initialDept.seriesInbound);
  }
  if(initialDept.workshopDailyInbound && Object.keys(initialDept.workshopDailyInbound).length){
    savedDept.workshopDailyInbound = cloneData(initialDept.workshopDailyInbound);
  }
  if(initialDept.sapProductByMonth && Object.keys(initialDept.sapProductByMonth).length){
    savedDept.sapProductByMonth = cloneData(initialDept.sapProductByMonth);
  }
  if(initialDept.prodGradeByMonth && Object.keys(initialDept.prodGradeByMonth).length){
    savedDept.prodGradeByMonth = cloneData(initialDept.prodGradeByMonth);
  }
  if(initialDept.prodGradeFileName) savedDept.prodGradeFileName = initialDept.prodGradeFileName;
  if((initialDept.inventory||[]).length && !(savedDept.inventory||[]).length){
    savedDept.inventory = cloneData(initialDept.inventory);
  }
  if(initialDept.actualSourceFileName) savedDept.actualSourceFileName = initialDept.actualSourceFileName;
  if(initialDept.planSourceFileName) savedDept.planSourceFileName = initialDept.planSourceFileName;
  if(initialDept.planFileName) savedDept.planFileName = initialDept.planFileName;
  if(initialDept.manualSupplementFileName) savedDept.manualSupplementFileName = initialDept.manualSupplementFileName;
  if((!savedDept.efficiency || !(savedDept.efficiency.monthly||[]).length) && initialDept.efficiency) savedDept.efficiency = cloneData(initialDept.efficiency);
  // 文件日期或导入月更新时，强制对齐 planMonth / 工段，避免二部卡在旧月导致「全部门」只剩一部
  if(shouldRefreshDeptProductionFromInitial(savedDept, initialDept)){
    var refreshed = applyDeptProductionFromInitial(savedDept, initialDept);
    Object.keys(refreshed).forEach(function(key){ savedDept[key] = refreshed[key]; });
  } else if((Number(initialDept.planMonthImported) || 0) > (Number(savedDept.planMonthImported) || 0)){
    savedDept.planMonthImported = initialDept.planMonthImported;
  }
}
function getDeptPlanMonth(dept){
  if(!dept) return 0;
  var importedMonth = Number(dept.planMonthImported) || 0;
  if(importedMonth > 0) return importedMonth;
  var months = (dept.monthlyPlan || []).map(function(p){
    return Number(p && p.month) || 0;
  }).filter(function(m){ return m > 0; });
  if(months.length > 0) return Math.max.apply(null, months);
  return 0;
}
function isLivePlanMonth(deptData, viewMonth){
  var view = Number(viewMonth) || 0;
  var imported = Number(deptData && deptData.planMonthImported) || 0;
  if(!view) return true;
  // 手工计划尚未换到该月时，禁止把 auto 文件名（如 0903）里的上月计划表当成当月计划
  if(imported > 0 && view > imported) return false;
  return true;
}
function planRowMatchesViewMonth(plan, deptData, viewMonth){
  var view = Number(viewMonth) || 0;
  if(!isLivePlanMonth(deptData, view)) return false;
  var pm = Number(plan && plan.month) || 0;
  var fallback = getDeptPlanMonth(deptData);
  if(pm > 0) return pm === view;
  return fallback > 0 && fallback === view;
}
function normalizeDeptMonthlyPlans(dept){
  if(!dept) return false;
  var plans = dept.monthlyPlan || [];
  if(!plans.length) return false;
  var changed = false;
  var resolvedMonth = getDeptPlanMonth(dept);
  if(resolvedMonth <= 0) resolvedMonth = (new Date()).getMonth() + 1;
  if((Number(dept.planMonthImported) || 0) <= 0 && resolvedMonth > 0){
    dept.planMonthImported = resolvedMonth;
    changed = true;
  }
  plans.forEach(function(plan){
    if(!plan) return;
    if((Number(plan.month) || 0) <= 0 && resolvedMonth > 0){
      plan.month = resolvedMonth;
      changed = true;
    }
  });
  return changed;
}
function loadStore() {
  try {
    var raw=localStorage.getItem(STORE_KEY);
    if(raw){ var d=JSON.parse(raw); if(d && d.dept1 && d.sc){
      // Check if data.js has structural updates localStorage doesn't have
      var jsVer=(window.INITIAL_DATA&&window.INITIAL_DATA._builtAt)||'';
      var lsVer=d._builtAt||'';
      var dataJsNewer = !!(jsVer && jsVer>lsVer);
      // 生产监控并集逻辑版本：升版时强制用 data.js 对齐产量/计划/工段
      var PROD_LOGIC_VERSION = 13; // 13: FAHUO 几级品/品质构成挂生产监控
      var logicNewer = (Number(d._prodLogicVersion) || 0) < PROD_LOGIC_VERSION;
      // data.js 更新时不再整包丢弃 localStorage：产量跟 data.js 刷新，月计划按月合并保留历史
      if((dataJsNewer || logicNewer) && window.INITIAL_DATA){
        var merged = cloneData(window.INITIAL_DATA);
        ['dept1','dept2'].forEach(function(k){
          merged[k] = applyDeptProductionFromInitial(d[k] || {}, window.INITIAL_DATA[k] || {});
          normalizeDeptMonthlyPlans(merged[k]);
          enrichDeptWorkshopDetails(merged[k]);
        });
        // 其它业务块跟 data.js；本地独有状态尽量保留
        if(d.settings) merged.settings = d.settings;
        if(d.manualExceptionMap || (d.dept1 && d.dept1.manualExceptionMap)){
          ['dept1','dept2'].forEach(function(k){
            if(d[k] && d[k].manualExceptionMap) merged[k].manualExceptionMap = d[k].manualExceptionMap;
            if(d[k] && d[k].exceptionFileName) merged[k].exceptionFileName = d[k].exceptionFileName;
          });
        }
        merged._builtAt = jsVer || lsVer;
        merged._prodLogicVersion = PROD_LOGIC_VERSION;
        d = merged;
      }
      // Check if localStorage data is missing categories field (old format)
      var lsWs=(d.dept1.workshops||[])[0];
      if(lsWs && (!lsWs.categories || !lsWs.products)){
        ['dept1','dept2'].forEach(function(k){
          var dd=d[k]||{};
          (dd.workshops||[]).forEach(function(w){
            if(!w.categories) w.categories = w.category ? [w.category] : [];
            if(!w.details) w.details = [];
            if(!w.products) w.products = [];
            if(typeof w.sap === 'undefined') w.sap = 0;
          });
        });
      }
      if(window.INITIAL_DATA && !(dataJsNewer || logicNewer)){
        ['dept1','dept2'].forEach(function(k){
          var savedDept=d[k]||{};
          var initialDept=window.INITIAL_DATA[k]||{};
          if(shouldRefreshDeptProductionFromInitial(savedDept, initialDept)){
            d[k]=applyDeptProductionFromInitial(savedDept, initialDept);
          }else{
            repairDeptProductionFromInitial(savedDept, initialDept);
          }
          normalizeDeptMonthlyPlans(d[k]);
          enrichDeptWorkshopDetails(d[k]);
        });
      }
      if(window.INITIAL_DATA && window.INITIAL_DATA.shipSample && window.INITIAL_DATA.shipSample.loaded && !d.shipSample) return null;
      if(window.INITIAL_DATA && window.INITIAL_DATA.rawMaterials && window.INITIAL_DATA.rawMaterials.loaded && !d.rawMaterials) return null;
      ensureRawMaterialsFromInitial(d);
      ensureInvFromInitial(d);
      if(window.INITIAL_DATA && window.INITIAL_DATA.stagnant && window.INITIAL_DATA.stagnant.loaded && !d.stagnant) return null;
      if(window.INITIAL_DATA && window.INITIAL_DATA.keyIntermediates){
        d.keyIntermediates = window.INITIAL_DATA.keyIntermediates;
      }
      return d;
    }}
  } catch(e) {}
  return null;
}
/* SCM_EXPORT_STORE_BEGIN */
const store = loadStore()
  || (function(){
    var src = getPristineInitialData();
    if (src && src.dept1 && src.sc) {
      try { return JSON.parse(JSON.stringify(src)); } catch (eClone) { return null; }
    }
    return null;
  })()
  || {
    // File 1:   供应链运营看板
    dept1: {
      loaded: true, fileName: '供应链运营看板260520.xlsx',
      dataDate: '2026-05-20',
      monthly: [
        { month:1, dye:578.084, mix:595.84, powder:539.64, logistics:694.13, sales:830.85 },
        { month:2, dye:573.218, mix:590.96, powder:443.65, logistics:329.38, sales:342.36 },
        { month:3, dye:660.092, mix:655.43, powder:661.06, logistics:771.81, sales:1006.32 },
        { month:4, dye:651.463, mix:713.56, powder:649.24, logistics:839.55, sales:932.98 },
        { month:5, dye:428.802, mix:427.30, powder:415.08, logistics:481.64, sales:524.63 },
        { month:6, dye:0, mix:0, powder:0, logistics:0, sales:0 },
        { month:7, dye:0, mix:0, powder:0, logistics:0, sales:0 },
        { month:8, dye:0, mix:0, powder:0, logistics:0, sales:0 },
        { month:9, dye:0, mix:0, powder:0, logistics:0, sales:0 },
        { month:10, dye:0, mix:0, powder:0, logistics:0, sales:0 },
        { month:11, dye:0, mix:0, powder:0, logistics:0, sales:0 },
        { month:12, dye:0, mix:0, powder:0, logistics:0, sales:0 }
      ],
      daily: [
        { date:46143,sapIn:7.57,actualIn:14.24,planIn:18.87,ship:35.21,cumActual:14.24,cumPlan:26.55,diff:-12.31},
        { date:46144,sapIn:21.95,actualIn:20.90,planIn:19.22,ship:22.38,cumActual:35.14,cumPlan:53.10,diff:-17.95},
        { date:46145,sapIn:19.01,actualIn:25.43,planIn:19.92,ship:0,cumActual:60.57,cumPlan:79.65,diff:-19.07},
        { date:46146,sapIn:27.66,actualIn:25.11,planIn:20.88,ship:0,cumActual:85.68,cumPlan:106.19,diff:-20.51},
        { date:46147,sapIn:24.32,actualIn:20.15,planIn:20.24,ship:17.74,cumActual:105.83,cumPlan:132.74,diff:-26.91},
        { date:46148,sapIn:22.60,actualIn:28.32,planIn:22.19,ship:37.65,cumActual:134.16,cumPlan:159.29,diff:-25.13},
        { date:46149,sapIn:22.85,actualIn:21.02,planIn:22.96,ship:34.81,cumActual:155.17,cumPlan:185.84,diff:-30.66},
        { date:46150,sapIn:20.65,actualIn:26.45,planIn:23.29,ship:43.06,cumActual:181.63,cumPlan:212.39,diff:-30.76},
        { date:46151,sapIn:29.66,actualIn:17.70,planIn:22.98,ship:40.30,cumActual:199.33,cumPlan:238.94,diff:-39.61},
        { date:46152,sapIn:3.41,actualIn:22.97,planIn:23.78,ship:32.40,cumActual:222.30,cumPlan:265.48,diff:-43.19},
        { date:46153,sapIn:38.95,actualIn:20.15,planIn:23.60,ship:30.57,cumActual:242.45,cumPlan:292.03,diff:-49.59},
        { date:46154,sapIn:20.09,actualIn:21.81,planIn:21.02,ship:30.65,cumActual:264.25,cumPlan:318.58,diff:-54.33},
        { date:46155,sapIn:19.25,actualIn:21.34,planIn:19.15,ship:26.47,cumActual:285.59,cumPlan:345.13,diff:-59.54},
        { date:46156,sapIn:27.04,actualIn:22.86,planIn:20.15,ship:35.89,cumActual:308.45,cumPlan:371.68,diff:-63.23},
        { date:46157,sapIn:20.54,actualIn:24.41,planIn:19.61,ship:34.93,cumActual:332.86,cumPlan:398.23,diff:-65.37},
        { date:46158,sapIn:13.02,actualIn:14.20,planIn:23.65,ship:35.90,cumActual:347.06,cumPlan:424.77,diff:-77.71},
        { date:46159,sapIn:19.98,actualIn:17.96,planIn:21.85,ship:0,cumActual:365.02,cumPlan:451.32,diff:-86.31},
        { date:46160,sapIn:22.05,actualIn:24.91,planIn:24.03,ship:9.99,cumActual:389.92,cumPlan:477.87,diff:-87.95},
        { date:46161,sapIn:25.59,actualIn:22.59,planIn:22.31,ship:38.34,cumActual:412.51,cumPlan:504.42,diff:-91.91},
        { date:46162,sapIn:22.62,actualIn:23.30,planIn:22.30,ship:18.34,cumActual:435.80,cumPlan:530.97,diff:-95.16}
      ],
      regions: [
        { name:'制造A区', plan:165.83, actual:184.82, sap:184.13 },
        { name:'制造B区', plan:129.22, actual:109.68, sap:105.16 },
        { name:'制造C区', plan:136.93, actual:141.31, sap:139.52 }
      ],
      workshops: [
        { id:'101',deviation:1.967,planned:120.08,actual:122.047,deviationRate:1.6,category:'制造C区' },
        { id:'301',deviation:0,planned:0,actual:0,deviationRate:0,category:'制造B区' },
        { id:'302',deviation:-0.382,planned:5.90,actual:5.52,deviationRate:-6.5,category:'制造B区' },
        { id:'306',deviation:-14.43,planned:74.22,actual:59.79,deviationRate:-19.4,category:'制造B区',reason:'产量未达计划，部分产线停工' },
        { id:'403',deviation:13.66,planned:59.50,actual:73.16,deviationRate:23.0,category:'制造A区' },
        { id:'501',deviation:-2.38,planned:40.70,actual:38.32,deviationRate:-5.8,category:'制造B区',reason:'设备故障导致减产' },
        { id:'502',deviation:-2.35,planned:8.40,actual:6.05,deviationRate:-28.0,category:'制造B区' },
        { id:'601',deviation:2.43,planned:13.35,actual:15.78,deviationRate:18.2,category:'制造C区' },
        { id:'602',deviation:1.12,planned:2.50,actual:3.62,deviationRate:44.8,category:'制造C区' },
        { id:'701',deviation:1.69,planned:17.03,actual:18.72,deviationRate:9.9,category:'制造A区' },
        { id:'901',deviation:-0.52,planned:89.30,actual:88.78,deviationRate:-0.6,category:'制造A区' }
      ],
      inventory: [
        { code:'180系列',stock:230.13,change:-2.42,daily:7.53 },
        { code:'151系列',stock:87.78,change:-0.55,daily:4.09 },
        { code:'139系列',stock:147.30,change:-1.46,daily:2.82 },
        { code:'64橙',stock:55.03,change:-2.21,daily:1.65 },
        { code:'36橙',stock:49.15,change:-7.50,daily:0.68 },
        { code:'155黄',stock:50.30,change:0,daily:0.82 },
        { code:'67橙',stock:18.04,change:0,daily:0 },
        { code:'8G',stock:8.61,change:-0.00,daily:0.79 },
        { code:'154黄',stock:5.39,change:-1.70,daily:0.34 },
        { code:'25棕',stock:8.75,change:0,daily:0 },
        { code:'181黄',stock:9.72,change:-1.38,daily:0.63 },
        { code:'大分子红',stock:32.42,change:-0.00,daily:0.90 },
        { code:'176',stock:6.84,change:-0.72,daily:0 },
        { code:'62橙',stock:3.31,change:0,daily:0.16 },
        { code:'185红',stock:0.04,change:0,daily:0 },
        { code:'185黄',stock:8.32,change:0,daily:0 },
        { code:'194',stock:47.27,change:0,daily:0.21 },
        { code:'195',stock:26.81,change:0,daily:0 }
      ],
      efficiency: {
        yearlyTarget:18.26, cumulativeActual:4.43,
        monthly:[
          { month:1,headcount:415,target:1.52,output:578.08,actual:1.39 },
          { month:2,headcount:406,target:1.52,output:573.22,actual:1.41 },
          { month:3,headcount:406,target:1.52,output:660.09,actual:1.63 },
          { month:4,headcount:409,target:1.52,output:651.46,actual:1.60 },
          { month:5,headcount:379,target:1.52,output:428.80,actual:1.13 }
        ]
      },
      monthlyPlan: [
        { code:'MPY001F3T',workshop:'101',area:'制造C区',category:'180',monthPlan:65,decomposed:65,completed:44,daily:[4000,4000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,2000,1000] },
        { code:'MPY004L',workshop:'306',area:'制造B区',category:'139',monthPlan:90,decomposed:91.02,completed:68.22,daily:[4770,4770,4770,4770,4770,4770,4800,4800,4800,4800,4800,1200,1200,1200,1200,2400,1200,2400,2400,2400,1200,2400,2400,2400,1200,2400,2400,2400,1200,2400,2400] },
        { code:'MPY001E',workshop:'403',area:'制造A区',category:'180',monthPlan:60,decomposed:60,completed:32.5,daily:[1250,1250,1250,1250,1250,1250,1250,1250,1250,1250,1250,1250,1250,1250,2500,2500,2500,2500,2500,2500,2500,2500,2500,2500,2500,2500,2500,2500,2500,2500,2500] },
        { code:'MPC0030',workshop:'501',area:'制造B区',category:'64',monthPlan:60,decomposed:60.42,completed:37.1,daily:[1060,1060,2120,1060,2120,2120,2120,2120,1060,2120,2120,2120,2120,2120,2120,2120,2120,2120,1060,2120,2120,2120,2120,2120,2120,2120,2120,2120,2120,2120,2120] },
        { code:'MPY001SYA',workshop:'101',area:'制造C区',category:'180',monthPlan:40,decomposed:40.18,completed:30.38,daily:[980,1960,1960,1960,1960,1960,980,1960,1960,980,1960,1960,980,1960,1960,980,1960,1960,1960,1960,1960,1960,1960] },
        { code:'MPY001F3T_403',workshop:'403',area:'制造A区',category:'180',monthPlan:40,decomposed:40.5,completed:27,daily:[1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350,1350] },
        { code:'MPY0120',workshop:'306',area:'制造B区',category:'185',monthPlan:20,decomposed:20,completed:6,daily:[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1200,1200,1200,1200,1200,1200,1200,1200,1200,1200,1200,1200,1200,1200,1200,2000] },
        { code:'MPC001C',workshop:'101',area:'制造C区',category:'36',monthPlan:20,decomposed:19.92,completed:11.62,daily:[830,830,830,830,830,830,830,830,830,830,830,830,830,830,830,830,830,830,830,830,830,830,830,830] }
      ]
    },
    // File 2: 供应链效率月看板
    dept2: { _empty: true },
    inv: { _empty: true },
    sc: {
      loaded: true, fileName: '事业部供应链各环节效率数据月看板-2026年5月24日.xlsx',
      // Current month (May) supply chain data
      current: {
        month: 5,
        metrics: {
          '销售订单': { unit:'吨', monthly:817.45, plan:974.69, rate:0.839, weeks:[311.13,177.06,171.01,158.26] },
          '销售额': { unit:'万元', monthly:9360.78, plan:9229.17, rate:1.014, weeks:[2354.09,2515.23,2174.41,2317.05] },
          '销售数量': { unit:'吨', monthly:616.28, plan:637.7, rate:0.966, weeks:[164.86,156.43,140.65,154.34] },
          '厂区发货': { unit:'吨', monthly:546.88, weeks:[141.95,147.19,127.49,130.25] },
          '包装': { unit:'吨', monthly:557.49, weeks:[147.01,141.76,127.39,141.33] },
          '粉碎': { unit:'吨', monthly:616.40, weeks:[210.25,163.07,120.40,122.68] },
          '半成品下单': { unit:'吨', monthly:616.71, weeks:[188.68,127.39,137.82,162.82] },
          '半成品入库': { unit:'吨', monthly:507.41, plan:484.5, rate:1.047, weeks:[190.60,97.30,128.74,90.77] }
        },
        // Daily data for May (sampled)
        dailySample: [
          { day:'5/8', order:56.33, salesQty:24.82, ship:13.16, pack:22.23, crush:106.61, semiOut:52.80, semiIn:33.22 },
          { day:'5/9', order:64.65, salesQty:27.22, ship:25.95, pack:24.18, crush:30.53, semiOut:23.03, semiIn:18.72 },
          { day:'5/10', order:86.66, salesQty:31.00, ship:23.17, pack:25.71, crush:15.56, semiOut:36.69, semiIn:18.37 }
        ]
      },
      // Monthly comparison data
      comparison: [
        { month:4, metrics:{
          '销售订单': { monthly:391.65, plan:933.12, rate:0.42 },
          '销售额': { monthly:4503.09, plan:10109.58, rate:0.445 },
          '销售数量': { monthly:306.88, plan:704.01, rate:0.436 },
          '半成品入库': { monthly:164.49, plan:451, rate:0.365 }
        }},
        { month:3, metrics:{
          '销售订单': { monthly:399.56, plan:970.74, rate:0.412 },
          '销售额': { monthly:4281.86, plan:10890.62, rate:0.393 },
          '销售数量': { monthly:310.52, plan:758.4, rate:0.409 },
          '半成品入库': { monthly:235.60, plan:569, rate:0.414 }
        }}
      ]
    },
    shipSample: {
      loaded: false,
      fileName: '等待导入',
      products: [],
      channels: {},
      summary: {}
    },
    rawMaterials: {
      loaded: false,
      stockFileName: '',
      reportFileName: '',
      planFileName: '',
      safeStockFileName: '',
      monitorLgorts: [],
      summary: {},
      items: []
    },
    stagnant: {
      loaded: false,
      fileName: '',
      summary: {},
      ageBuckets: [],
      categories: [],
      materials: [],
      turnover: { loaded: false, months: [], latest: null, history: [] }
    },
    keyIntermediates: {
      loaded: false,
      unit: '吨',
      sources: [],
      items: {},
      inboundByMonth: {},
      inboundByDay: {},
      inboundLocs: {},
      history: [],
      table: {},
      aabiDemandPlan: null,
      aabiSupplyGap: { loaded: false }
    }
  };
/* SCM_EXPORT_STORE_END */
['dept1','dept2'].forEach(function(k){ enrichDeptWorkshopDetails(store[k]); });
if(window.INITIAL_DATA && window.INITIAL_DATA.materialNameMap){
  store.materialNameMap = window.INITIAL_DATA.materialNameMap;
}
window.store = store;
// 延迟写入 localStorage，避免首屏被 JSON.stringify 大对象卡住
(function scheduleBootSaveStore(){
  var run = function(){ saveStore(); };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 800);
})();

if (!store.settings) store.settings = {};
if (!store.settings.prodImportMode) store.settings.prodImportMode = 'summary';
function setProdImportMode(m){
  store.settings = store.settings || {};
  store.settings.prodImportMode = m;
  saveStore();
  renderImport();
}
function normalizePlanCode(val){
  var s = String(val == null ? '' : val);
  // 去零宽字符、全角空格
  s = s.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\u3000/g, ' ');
  // 全角字符 → 半角
  s = s.replace(/[\uFF01-\uFF5E]/g, function(ch){
    return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
  });
  s = s.trim();
  if(!s) return '';
  // Excel 数值型 / 带 .0
  if(/^\d+(\.0+)?$/.test(s)) return String(Number(s));
  s = s.toUpperCase();
  // 匹配键：忽略空格、短横线、下划线差异
  s = s.replace(/[\s\-_]+/g, '');
  if(/^\d+$/.test(s)) return String(Number(s)); // 去前导零
  return s;
}
function normalizePlanWorkshopKey(val){
  var s = normalizeWorkshopId(val);
  if(/^\d+$/.test(s)) return String(Number(s));
  return s.toUpperCase();
}
function getMonthlyPlanRowKey(plan){
  return normalizePlanWorkshopKey(plan && plan.workshop) + '|' + normalizePlanCode(plan && plan.code);
}
var UNASSIGNED_WORKSHOP_ID = '未分配工段';
function isUnassignedWorkshopId(val){
  var s = normalizeWorkshopId(val);
  return !s || s === UNASSIGNED_WORKSHOP_ID || s === '未分配';
}
function normalizeProductSeriesKey(val){
  var s = String(val == null ? '' : val).trim();
  if(!s) return '';
  if(/^\d+(\.0+)?$/.test(s)) return String(Number(s));
  return s.toUpperCase();
}
function buildProductWorkshopIndex(deptData, month){
  var byCode = {};
  var byCategoryArea = {};
  var targetMonth = Number(month) || 0;
  var fallbackPlanMonth = getDeptPlanMonth(deptData);
  function remember(code, workshop, category, area, source, priority){
    var c = normalizePlanCode(code);
    var wid = normalizeWorkshopId(workshop);
    if(!c || !wid) return;
    var cat = String(category || '').trim();
    var zone = String(area || '').trim();
    var pri = Number(priority) || 0;
    if(!byCode[c] || pri >= (byCode[c].priority || 0)){
      byCode[c] = { code: c, workshop: wid, category: cat, area: zone, source: source || '', priority: pri };
    }
    var ck = normalizeProductSeriesKey(cat) + '|' + zone;
    if(cat && (!byCategoryArea[ck] || pri >= (byCategoryArea[ck].priority || 0))){
      byCategoryArea[ck] = { workshop: wid, category: cat, area: zone, source: source || '', priority: pri };
    }
  }
  (deptData && deptData.monthlyPlan || []).forEach(function(p){
    var pm = Number(p && p.month) || 0;
    var monthMatch = targetMonth > 0
      ? (pm > 0 ? pm === targetMonth : fallbackPlanMonth === targetMonth)
      : true;
    // 目标月计划优先；其它月仅作低优先级回退
    var pri = monthMatch ? 100 : 10;
    if(String(p && p.source || '') === 'plan' || true){
      remember(p && p.code, p && p.workshop, p && (p.category || p.category1), p && p.area, 'plan', pri);
    }
  });
  (deptData && deptData.workshops || []).forEach(function(w){
    var wid = normalizeWorkshopId(w && w.id);
    var zone = String(w && w.zone || '').trim();
    (w && w.products || []).forEach(function(p){
      remember(p && p.code, wid, p && p.category, zone, 'progress', 20);
    });
  });
  return { byCode: byCode, byCategoryArea: byCategoryArea };
}
function resolveProductWorkshop(opts){
  var code = normalizePlanCode(opts && opts.code);
  var category = String((opts && opts.category) || '').trim();
  var area = String((opts && (opts.area || opts.zone)) || '').trim();
  var workshopHint = normalizeWorkshopId(opts && opts.workshop);
  var deptData = (opts && opts.deptData) || {};
  var index = (opts && opts.index) || buildProductWorkshopIndex(deptData, opts && opts.month);
  // 1) 月度生产计划中的产品编码 → 工段（最高优先）
  if(code && index.byCode[code] && index.byCode[code].source === 'plan'){
    var planHit = index.byCode[code];
    return {
      workshop: planHit.workshop,
      category: category || planHit.category,
      area: area || planHit.area,
      matchedBy: 'plan-code',
      unassigned: false
    };
  }
  // 2) 显式工段（进度表行自带）或看板已有编码
  if(workshopHint && !isUnassignedWorkshopId(workshopHint)){
    return {
      workshop: workshopHint,
      category: category,
      area: area,
      matchedBy: 'explicit',
      unassigned: false
    };
  }
  if(code && index.byCode[code]){
    var hit = index.byCode[code];
    return {
      workshop: hit.workshop,
      category: category || hit.category,
      area: area || hit.area,
      matchedBy: hit.source === 'plan' ? 'plan-code' : 'progress-code',
      unassigned: false
    };
  }
  var ck = normalizeProductSeriesKey(category) + '|' + area;
  if(category && index.byCategoryArea[ck]){
    var hit2 = index.byCategoryArea[ck];
    return {
      workshop: hit2.workshop,
      category: category,
      area: area || hit2.area,
      matchedBy: 'category-area',
      unassigned: false
    };
  }
  if(category){
    var catKey = normalizeProductSeriesKey(category);
    var catHit = null;
    Object.keys(index.byCategoryArea).forEach(function(k){
      if(catHit) return;
      if(k.split('|')[0] === catKey) catHit = index.byCategoryArea[k];
    });
    if(catHit){
      return {
        workshop: catHit.workshop,
        category: category,
        area: area || catHit.area,
        matchedBy: 'category',
        unassigned: false
      };
    }
  }
  return {
    workshop: UNASSIGNED_WORKSHOP_ID,
    category: category || '未分类',
    area: area || '未分区',
    matchedBy: 'unassigned',
    unassigned: true
  };
}
function getSeriesInboundQty(deptData, series, month){
  var key = normalizeProductSeriesKey(series);
  if(!key || !(month > 0)) return 0;
  var rows = (deptData && deptData.seriesInbound) || [];
  for(var i = 0; i < rows.length; i++){
    var row = rows[i];
    if(normalizeProductSeriesKey(row && row.series) !== key) continue;
    var months = row.months || [];
    return round2(Number(months[month - 1]) || 0);
  }
  return 0;
}
function applySeriesInboundToProducts(products, deptData, month, ensureProductFn){
  var list = (products || []).slice();
  var groups = {};
  list.forEach(function(p, idx){
    var cat = normalizeProductSeriesKey(p && p.category);
    if(!cat) return;
    if(!groups[cat]) groups[cat] = [];
    groups[cat].push(idx);
  });
  Object.keys(groups).forEach(function(cat){
    var idxs = groups[cat];
    var existingSap = idxs.reduce(function(s, i){ return s + (Number(list[i].sap) || 0); }, 0);
    if(Math.abs(existingSap) > 0.0001) return;
    var seriesSap = getSeriesInboundQty(deptData, cat, month);
    if(Math.abs(seriesSap) <= 0.0001) return;
    var planSum = idxs.reduce(function(s, i){ return s + (Number(list[i].planned) || 0); }, 0);
    if(planSum > 0){
      idxs.forEach(function(i){
        var weight = (Number(list[i].planned) || 0) / planSum;
        list[i].sap = round2(seriesSap * weight);
        list[i].sapFromSeries = true;
      });
    } else {
      list[idxs[0]].sap = round2(seriesSap);
      list[idxs[0]].sapFromSeries = true;
      for(var j = 1; j < idxs.length; j++){
        list[idxs[j]].sap = 0;
        list[idxs[j]].sapFromSeries = true;
      }
    }
  });
  // 系列有 SAP、但计划/进度均无对应产品时，创建占位产品，禁止静默丢弃
  var covered = {};
  list.forEach(function(p){
    var cat = normalizeProductSeriesKey(p && p.category);
    if(cat) covered[cat] = true;
    var codeKey = normalizeProductSeriesKey(p && p.code);
    if(codeKey) covered[codeKey] = true;
  });
  ((deptData && deptData.seriesInbound) || []).forEach(function(row){
    var series = String(row && row.series || '').trim();
    var key = normalizeProductSeriesKey(series);
    if(!key || covered[key]) return;
    var seriesSap = getSeriesInboundQty(deptData, series, month);
    if(Math.abs(seriesSap) <= 0.0001) return;
    covered[key] = true;
    if(typeof ensureProductFn === 'function'){
      var created = ensureProductFn({
        code: series,
        rawCode: series,
        category: series,
        sap: seriesSap,
        fromProgress: true,
        fromSeries: true
      });
      if(created){
        created.sap = round2(Math.max(Number(created.sap) || 0, seriesSap));
        created.sapFromSeries = true;
      }
      return;
    }
    var resolved = resolveProductWorkshop({
      code: series,
      category: series,
      deptData: deptData,
      month: month
    });
    list.push({
      code: series,
      codeNorm: normalizePlanCode(series),
      workshop: resolved.workshop,
      category: series,
      zone: resolved.area || '未分区',
      planned: 0,
      monthPlan: 0,
      actual: 0,
      sap: round2(seriesSap),
      deviation: 0,
      status: '',
      matchedBy: resolved.matchedBy,
      unassigned: !!resolved.unassigned,
      sapFromSeries: true
    });
  });
  return list;
}
function buildMergedWorkshopProducts(deptData, month){
  var targetMonth = Number(month) || 0;
  var productMap = {};
  var planCodeSet = {};
  var sapCodeSeen = {};
  var actualCodeSeen = {};
  var seriesAllocated = {};

  function productKey(workshop, code){
    return targetMonth + '|' + normalizePlanWorkshopKey(workshop) + '|' + normalizePlanCode(code);
  }
  function getPlanRows(){
    return (deptData && deptData.monthlyPlan || []).filter(function(p){
      return planRowMatchesViewMonth(p, deptData, targetMonth);
    });
  }
  function ensureProduct(opts){
    var rawCode = String(opts && opts.code != null ? opts.code : '').trim();
    var codeNorm = normalizePlanCode(rawCode || (opts && opts.codeNorm) || '');
    if(!codeNorm) return null;
    var wid = normalizeWorkshopId(opts && opts.workshop) || UNASSIGNED_WORKSHOP_ID;
    if(isUnassignedWorkshopId(wid)) wid = UNASSIGNED_WORKSHOP_ID;
    var key = productKey(wid, codeNorm);
    if(!productMap[key]){
      productMap[key] = {
        code: rawCode || codeNorm,
        codeNorm: codeNorm,
        workshop: wid,
        category: String((opts && opts.category) || '未分类').trim() || '未分类',
        zone: String((opts && opts.zone) || '未分区').trim() || '未分区',
        planned: 0,
        monthPlan: 0,
        actual: 0,
        sap: 0,
        deviation: 0,
        status: '',
        matchedBy: (opts && opts.matchedBy) || '',
        unassigned: isUnassignedWorkshopId(wid),
        inPlanFrame: !!(opts && opts.inPlanFrame),
        sapFromSeries: false,
        _planCompleted: 0
      };
    }
    var row = productMap[key];
    if(opts && opts.inPlanFrame) row.inPlanFrame = true;
    if(opts && opts.matchedBy && !row.matchedBy) row.matchedBy = opts.matchedBy;
    if(opts && opts.category && (!row.category || row.category === '未分类')){
      row.category = String(opts.category).trim();
    }
    if(opts && opts.zone && (!row.zone || row.zone === '未分区')){
      row.zone = String(opts.zone).trim();
    }
    return row;
  }
  function findPlanTargets(codeNorm, workshopHint){
    var list = [];
    Object.keys(productMap).forEach(function(k){
      var row = productMap[k];
      if(!row.inPlanFrame || row.codeNorm !== codeNorm) return;
      list.push(row);
    });
    if(!list.length) return [];
    var hint = normalizePlanWorkshopKey(workshopHint);
    // 进度表给出明确工段时：先同工段，再合并工段（301↔301302、601↔601602）。
    // 仍禁止把多工段并存的同编码计划折叠（如 MPY0120@306 与 @301 同时有计划时）。
    if(hint && !isUnassignedWorkshopId(hint)){
      var exact = list.filter(function(r){ return normalizePlanWorkshopKey(r.workshop) === hint; });
      if(exact.length) return exact;
      if(typeof workshopsPlanCompatible === 'function'){
        var compat = list.filter(function(r){ return workshopsPlanCompatible(r.workshop, hint); });
        if(compat.length) return compat;
      }
      // 运行计划仅有一条该编码计划时，允许跨工段回填（402↔403、603↔306 等过账差异）
      if(list.length === 1) return list;
      return [];
    }
    return list;
  }
  function fillIntoPlanFrame(code, workshopHint, category, sap, actual){
    var codeNorm = normalizePlanCode(code);
    if(!codeNorm) return false;
    var targets = findPlanTargets(codeNorm, workshopHint);
    if(!targets.length) return false;
    var hit = targets[0];
    hit.sap = round2((Number(hit.sap) || 0) + (Number(sap) || 0));
    hit.actual = round2((Number(hit.actual) || 0) + (Number(actual) || 0));
    if(category && (!hit.category || hit.category === '未分类')) hit.category = String(category).trim();
    return true;
  }
  function markSeriesCoveredByProductSap(category, code){
    var ck = normalizeProductSeriesKey(category);
    if(ck) seriesAllocated[ck] = true;
    var nk = normalizeProductSeriesKey(code);
    if(nk) seriesAllocated[nk] = true;
  }

  // 1) 手工版月度生产计划（并集骨架；计划量为 0 也保留）
  // 计划量 = 日列(kg)从1号累计到截止日 /1000，禁止用 H 列模板快照
  var planCutoffDay = resolveMonthlyPlanCutoffDay(targetMonth, deptData);
  getPlanRows().forEach(function(p){
    var rawCode = String(p && p.code != null ? p.code : '').trim();
    var codeNorm = normalizePlanCode(rawCode);
    if(!codeNorm) return;
    var rawWs = normalizeWorkshopId(p && p.workshop);
    // 运行计划合并工段归一：301/302、601、602 → 301302 / 601602
    var wid = (typeof normalizeMergedPlanWorkshopId === 'function'
      ? normalizeMergedPlanWorkshopId(rawWs)
      : rawWs) || UNASSIGNED_WORKSHOP_ID;
    var row = ensureProduct({
      code: rawCode,
      codeNorm: codeNorm,
      workshop: wid,
      category: (p && (p.category || p.category1)) || '未分类',
      zone: (p && p.area) || '未分区',
      matchedBy: 'manual-monthly-plan',
      inPlanFrame: true
    });
    if(!row) return;
    row.matchedBy = 'manual-monthly-plan';
    var planTon = resolveMonthlyPlanDecomposedTon(p, planCutoffDay);
    row.planned = round2((Number(row.planned) || 0) + planTon);
    row.monthPlan = round2((Number(row.monthPlan) || 0) + (Number(p.monthPlan) || 0));
    row._planCompleted = round2((Number(row._planCompleted) || 0) + (Number(p.completed) || 0));
    planCodeSet[codeNorm] = true;
  });

  // 2) auto 生产进度表产品（并集；即使 SAP/OA 为 0 也保留编码）
  //    有 CHANLIANG 全月明细时，产品 SAP 按查看月取 sapProductByMonth，禁止沿用进度表里写死的「查看月」存量
  var sapByMonthMap = (deptData && deptData.sapProductByMonth) || {};
  var chanliangMonthMap = sapByMonthMap[targetMonth] || sapByMonthMap[String(targetMonth)] || null;
  var useChanliangProductSap = !!(chanliangMonthMap && typeof chanliangMonthMap === 'object');
  function lookupChanliangProductSap(workshop, code){
    if(!useChanliangProductSap) return null;
    var codeNorm = normalizePlanCode(code);
    if(!codeNorm) return 0;
    var wid = normalizeWorkshopId(workshop);
    var keys = [];
    function pushKey(ws){
      var variants = (typeof workshopIdKeyVariants === 'function')
        ? workshopIdKeyVariants(ws)
        : [normalizeWorkshopId(ws)].filter(Boolean);
      variants.forEach(function(w){
        var k = w + '|' + codeNorm;
        if(keys.indexOf(k) < 0) keys.push(k);
      });
    }
    pushKey(wid);
    if(typeof normalizeMergedPlanWorkshopId === 'function'){
      var group = normalizeMergedPlanWorkshopId(wid);
      if(group) pushKey(group);
      if(group && typeof MERGED_PLAN_WORKSHOP_GROUPS !== 'undefined' && MERGED_PLAN_WORKSHOP_GROUPS[group]){
        (MERGED_PLAN_WORKSHOP_GROUPS[group] || []).forEach(pushKey);
      }
    }
    for(var i = 0; i < keys.length; i++){
      if(Object.prototype.hasOwnProperty.call(chanliangMonthMap, keys[i])){
        return Number(chanliangMonthMap[keys[i]]) || 0;
      }
    }
    return null; // 未命中（与 0 吨命中区分，避免占坑导致 CHANLIANG 回填被跳过）
  }
  var progressInbound = [];
  var chanliangConsumed = {};
  (deptData && deptData.workshops || []).forEach(function(w){
    var wid = normalizeWorkshopId(w && w.id);
    var zone = String(w && w.zone || '').trim();
    (w && w.products || []).forEach(function(p){
      var code = String(p && p.code != null ? p.code : '').trim();
      if(!code) return;
      var sapFromCl = lookupChanliangProductSap(wid, code);
      var sap = useChanliangProductSap
        ? (sapFromCl == null ? 0 : (Number(sapFromCl) || 0))
        : (Number(p && p.sap) || 0);
      var actual = Number(p && p.actual) || 0;
      if(useChanliangProductSap && sapFromCl != null){
        var codeNorm = normalizePlanCode(code);
        chanliangConsumed[wid + '|' + codeNorm] = true;
        if(typeof normalizeMergedPlanWorkshopId === 'function'){
          var g = normalizeMergedPlanWorkshopId(wid);
          if(g) chanliangConsumed[g + '|' + codeNorm] = true;
        }
        // 同步占住 002/2 等变体，避免后续 CHANLIANG 循环重复加
        if(typeof workshopIdKeyVariants === 'function'){
          workshopIdKeyVariants(wid).forEach(function(v){
            chanliangConsumed[v + '|' + codeNorm] = true;
          });
        }
      }
      if(Math.abs(sap) > 0.0001) sapCodeSeen[normalizePlanCode(code)] = true;
      if(Math.abs(actual) > 0.0001) actualCodeSeen[normalizePlanCode(code)] = true;
      progressInbound.push({
        code: code,
        workshop: wid,
        category: p.category,
        zone: zone,
        sap: sap,
        actual: actual,
        fromProgress: true,
        sapFromChanliang: useChanliangProductSap
      });
    });
  });
  // CHANLIANG 当月有量、但进度表无该编码的产品：补进并集
  if(useChanliangProductSap){
    Object.keys(chanliangMonthMap).forEach(function(key){
      var sap = Number(chanliangMonthMap[key]) || 0;
      if(Math.abs(sap) < 0.0001) return;
      if(chanliangConsumed[key]) return;
      var parts = String(key).split('|');
      var wid = normalizeWorkshopId(parts[0]);
      var code = String(parts[1] || '').trim();
      if(!wid || !code) return;
      chanliangConsumed[key] = true;
      sapCodeSeen[normalizePlanCode(code)] = true;
      progressInbound.push({
        code: code,
        workshop: wid,
        category: '',
        zone: '',
        sap: sap,
        actual: 0,
        fromProgress: false,
        sapFromChanliang: true
      });
    });
  }

  // 3) 产品级 SAP / OA：先按「产品×工段」回填计划框架；无同工段计划行则新建进度产品
  //    （必须在系列 SAP 之前，否则 185 等系列会找不到 301 上的进度产品）
  //    同一编码可并存于多工段（MPY0120@301 与 @306），禁止因计划只在另一工段而折叠。
  function upsertProgressProduct(item){
    var codeNorm = normalizePlanCode(item.code);
    if(!codeNorm) return null;
    var inboundWs = resolvePhysicalWorkshopId(item.workshop);
    if(fillIntoPlanFrame(item.code, inboundWs, item.category, item.sap, item.actual)){
      if(Math.abs(Number(item.sap) || 0) > 0.0001){
        markSeriesCoveredByProductSap(item.category, item.code);
      }
      return findPlanTargets(codeNorm, inboundWs)[0] || null;
    }
    var resolved = resolveProductWorkshop({
      code: item.code,
      category: item.category,
      area: item.zone,
      workshop: item.workshop,
      deptData: deptData,
      month: targetMonth
    });
    var wid = inboundWs || resolvePhysicalWorkshopId(resolved.workshop) || UNASSIGNED_WORKSHOP_ID;
    if(isUnassignedWorkshopId(wid)) wid = UNASSIGNED_WORKSHOP_ID;
    // 进度表自带工段时优先用显式工段（502 虚拟库归并到 501）
    if(item.workshop && !isUnassignedWorkshopId(item.workshop)) wid = resolvePhysicalWorkshopId(item.workshop);
    var row = ensureProduct({
      code: String(item.code || '').trim() || codeNorm,
      codeNorm: codeNorm,
      workshop: wid,
      category: item.category || resolved.category || '未分类',
      zone: item.zone || resolved.area || '未分区',
      matchedBy: resolved.matchedBy || 'progress',
      inPlanFrame: false
    });
    if(!row) return null;
    row.fromProgress = true;
    row.sap = round2((Number(row.sap) || 0) + (Number(item.sap) || 0));
    row.actual = round2((Number(row.actual) || 0) + (Number(item.actual) || 0));
    if(Math.abs(Number(item.sap) || 0) > 0.0001){
      markSeriesCoveredByProductSap(item.category, item.code);
    }
    return row;
  }
  progressInbound.forEach(function(item){ upsertProgressProduct(item); });

  // 4) 系列级 SAP：回填到同系列已有产品（计划优先，其次进度）；禁止重复叠加
  function findSeriesTargets(seriesKey, seriesCodeNorm){
    var list = [];
    Object.keys(productMap).forEach(function(k){
      var r = productMap[k];
      if(normalizeProductSeriesKey(r.category) === seriesKey || r.codeNorm === seriesCodeNorm || r.codeNorm === seriesKey){
        list.push(r);
      }
    });
    // 计划框架优先，其次有计划量，再次当前月进度工段
    list.sort(function(a, b){
      var sa = (a.inPlanFrame ? 100 : 0) + ((Number(a.planned) || 0) > 0 ? 10 : 0);
      var sb = (b.inPlanFrame ? 100 : 0) + ((Number(b.planned) || 0) > 0 ? 10 : 0);
      return sb - sa;
    });
    return list;
  }
  function allocateSeriesSap(targets, seriesSap){
    var existing = targets.reduce(function(s, r){ return s + (Number(r.sap) || 0); }, 0);
    if(Math.abs(existing) > 0.0001) return false;
    var planSum = targets.reduce(function(s, r){ return s + (Number(r.planned) || 0); }, 0);
    if(planSum > 0){
      targets.forEach(function(r){
        r.sap = round2(seriesSap * ((Number(r.planned) || 0) / planSum));
        r.sapFromSeries = true;
      });
    } else {
      // 无计划量：全部记到排序后的第一项（优先计划框架/进度产品，如 301 的 185）
      targets[0].sap = round2(seriesSap);
      targets[0].sapFromSeries = true;
      for(var i = 1; i < targets.length; i++){
        targets[i].sapFromSeries = true;
      }
    }
    return true;
  }
  ((deptData && deptData.seriesInbound) || []).forEach(function(row){
    var series = String(row && row.series || '').trim();
    var seriesKey = normalizeProductSeriesKey(series);
    var seriesSap = getSeriesInboundQty(deptData, series, targetMonth);
    if(!seriesKey || Math.abs(seriesSap) <= 0.0001) return;
    sapCodeSeen[normalizePlanCode(series) || seriesKey] = true;
    if(seriesAllocated[seriesKey]) return;

    var targets = findSeriesTargets(seriesKey, normalizePlanCode(series));
    if(targets.length){
      if(allocateSeriesSap(targets, seriesSap)) seriesAllocated[seriesKey] = true;
      else seriesAllocated[seriesKey] = true; // 已有产品级 SAP，不再叠加系列
      return;
    }

    // 真正没有任何产品承载时，按类别解析工段后创建占位（不丢弃）
    var resolved = resolveProductWorkshop({
      code: series,
      category: series,
      deptData: deptData,
      month: targetMonth
    });
    // 进度表里同类别工段优先（例如 185 → 301）
    var progressWs = '';
    progressInbound.forEach(function(p){
      if(progressWs) return;
      if(normalizeProductSeriesKey(p.category) === seriesKey && p.workshop){
        progressWs = resolvePhysicalWorkshopId(p.workshop);
      }
    });
    var wid = progressWs || resolvePhysicalWorkshopId(resolved.workshop) || UNASSIGNED_WORKSHOP_ID;
    if(isUnassignedWorkshopId(wid)) wid = UNASSIGNED_WORKSHOP_ID;
    var created = ensureProduct({
      code: series,
      codeNorm: normalizePlanCode(series) || seriesKey,
      workshop: wid,
      category: series,
      zone: resolved.area || '未分区',
      matchedBy: 'series-inbound',
      inPlanFrame: false
    });
    if(created){
      created.sap = round2(seriesSap);
      created.sapFromSeries = true;
      created.status = '有SAP入库，但未匹配到月度计划';
    }
    seriesAllocated[seriesKey] = true;
  });

  // 6) 生成产品级计划 / SAP / 实际 / 偏差 / 状态
  var products = Object.keys(productMap).map(function(k){ return productMap[k]; });
  products.forEach(function(p){
    if(Math.abs(Number(p.actual) || 0) <= 0 && Math.abs(Number(p._planCompleted) || 0) > 0){
      p.actual = round2(Number(p._planCompleted) || 0);
      actualCodeSeen[p.codeNorm] = true;
    }
    delete p._planCompleted;
    p.category = enrichProdCategoryLabel(p.code, p.category);
    p.productName = (typeof lookupMaterialProductName === 'function' ? lookupMaterialProductName(p.code) : '') || '';
    p.unassigned = isUnassignedWorkshopId(p.workshop);
    if(p.unassigned) p.workshop = UNASSIGNED_WORKSHOP_ID;
    // deviation 优先 sap - planned（禁止用 OA 顶替 SAP）
    p.deviation = round2((Number(p.sap) || 0) - (Number(p.planned) || 0));
    if(p.inPlanFrame){
      if((Number(p.planned) || 0) > 0 && Math.abs(Number(p.sap) || 0) < 0.0001){
        p.status = '有计划无入库';
      } else {
        p.status = '';
      }
    } else if(Math.abs(Number(p.sap) || 0) > 0.0001 || Math.abs(Number(p.actual) || 0) > 0.0001){
      p.status = '有SAP入库，但未匹配到月度计划';
    } else {
      p.status = '';
    }
  });

  // 并集保留：计划框架产品永不因计划量=0 删除；入库侧有量也保留
  products = products.filter(function(p){
    if(p.inPlanFrame) return true;
    return Math.abs(Number(p.planned) || 0) > 0.0001
      || Math.abs(Number(p.monthPlan) || 0) > 0.0001
      || Math.abs(Number(p.sap) || 0) > 0.0001
      || Math.abs(Number(p.actual) || 0) > 0.0001
      || !!p.fromProgress;
  });

  var monthRow = (deptData && deptData.monthly || [])[targetMonth - 1] || {};
  var deptSapTotal = round2(Number(monthRow.dye) || 0);
  var planTotal = round2(products.reduce(function(s, p){ return s + (Number(p.planned) || 0); }, 0));
  var productSapTotal = round2(products.reduce(function(s, p){ return s + (Number(p.sap) || 0); }, 0));
  var noPlanButSapCount = products.filter(function(p){
    return !p.inPlanFrame && Math.abs(Number(p.sap) || 0) > 0.0001;
  }).length;
  var noSapButPlanCount = products.filter(function(p){
    return p.inPlanFrame && (Number(p.planned) || 0) > 0 && Math.abs(Number(p.sap) || 0) < 0.0001;
  }).length;
  var unmatchedWorkshopCount = products.filter(function(p){ return !!p.unassigned; }).length;

  var debug = {
    month: targetMonth,
    planProductCount: Object.keys(planCodeSet).length,
    sapProductCount: Object.keys(sapCodeSeen).length,
    actualProductCount: Object.keys(actualCodeSeen).length,
    mergedProductCount: products.length,
    noPlanButSapCount: noPlanButSapCount,
    noSapButPlanCount: noSapButPlanCount,
    unmatchedWorkshopCount: unmatchedWorkshopCount,
    planTotal: planTotal,
    sapTotal: deptSapTotal,
    productSapTotal: productSapTotal,
    // 辅助验收字段
    productSapLteDeptSap: !(deptSapTotal > 0) || productSapTotal <= deptSapTotal + 0.05,
    planSourceFileName: (deptData && (deptData.planSourceFileName || deptData.planFileName)) || '',
    actualSourceFileName: (deptData && (deptData.actualSourceFileName || deptData.fileName)) || ''
  };

  try {
    if(typeof window !== 'undefined'){
      window._lastProdMergeDebug = window._lastProdMergeDebug || {};
      var deptTag = (deptData && (deptData.deptKey || deptData.name || deptData.planSourceFileName || 'dept')) || 'dept';
      window._lastProdMergeDebug[String(deptTag) + '#' + targetMonth] = debug;
      window._lastProdMergeDebug.latest = debug;
    }
    console.debug('[生产监控-产品合并层]', debug);
  } catch (eDbg) {}

  return products;
}

/** 生产产品类别回填：进度表空/未分类时，用对照品名或编码，避免卡片只显示「未分类」 */
function enrichProdCategoryLabel(code, category){
  var cat = String(category == null ? '' : category).trim();
  if(cat && cat !== '未分类') return cat;
  var name = (typeof lookupMaterialProductName === 'function') ? lookupMaterialProductName(code) : '';
  if(name) return name;
  var codeNorm = normalizePlanCode(code);
  if(codeNorm) return codeNorm;
  return cat || '未分类';
}

/**
 * 生产监控统一呈现框（原模式）：
 * - 骨架 = 进度表全部产品编码（含 0 量）∪ CHANLIANG 当月有量 ∪ 本轮计划识别到的编码
 * - 工段保持物理入库号（301/302，不折叠成 301302 卡片）
 * - SAP 优先 CHANLIANG 查看月
 * - 计划量按 activeProdPlanSource 填充：run=运行计划 / manual=手工看板计划
 */
function buildInboundWorkshopProducts(deptData, month){
  var targetMonth = Number(month) || 0;
  var productMap = {};
  var planCutoffDay = resolveMonthlyPlanCutoffDay(targetMonth, deptData);
  var sapByMonthMap = (deptData && deptData.sapProductByMonth) || {};
  var chanliangMonthMap = sapByMonthMap[targetMonth] || sapByMonthMap[String(targetMonth)] || null;
  var useChanliangProductSap = !!(chanliangMonthMap && typeof chanliangMonthMap === 'object');

  function productKey(workshop, code){
    return targetMonth + '|' + normalizeWorkshopId(workshop) + '|' + normalizePlanCode(code);
  }
  function lookupChanliangProductSap(workshop, code){
    if(!useChanliangProductSap) return null;
    var codeNorm = normalizePlanCode(code);
    if(!codeNorm) return 0;
    var wid = normalizeWorkshopId(workshop);
    var keys = [];
    function pushKey(ws){
      var variants = (typeof workshopIdKeyVariants === 'function')
        ? workshopIdKeyVariants(ws)
        : [normalizeWorkshopId(ws)].filter(Boolean);
      variants.forEach(function(w){
        var k = w + '|' + codeNorm;
        if(keys.indexOf(k) < 0) keys.push(k);
      });
    }
    pushKey(wid);
    // 虚拟库反查：物理 501 也要能命中 CHANLIANG 的 502|编码
    if(typeof VIRTUAL_TO_PHYSICAL_WORKSHOP !== 'undefined'){
      Object.keys(VIRTUAL_TO_PHYSICAL_WORKSHOP).forEach(function(virt){
        if(VIRTUAL_TO_PHYSICAL_WORKSHOP[virt] === wid) pushKey(virt);
      });
    }
    if(typeof normalizeMergedPlanWorkshopId === 'function'){
      var group = normalizeMergedPlanWorkshopId(wid);
      if(group && group !== wid) pushKey(group);
      if(group && typeof MERGED_PLAN_WORKSHOP_GROUPS !== 'undefined' && MERGED_PLAN_WORKSHOP_GROUPS[group]){
        (MERGED_PLAN_WORKSHOP_GROUPS[group] || []).forEach(pushKey);
      }
    }
    for(var i = 0; i < keys.length; i++){
      if(Object.prototype.hasOwnProperty.call(chanliangMonthMap, keys[i])){
        return Number(chanliangMonthMap[keys[i]]) || 0;
      }
    }
    return null; // 未命中（与 0 吨命中区分，避免占坑导致 CHANLIANG 回填被跳过）
  }
  function ensureProduct(opts){
    var rawCode = String(opts && opts.code != null ? opts.code : '').trim();
    var codeNorm = normalizePlanCode(rawCode || (opts && opts.codeNorm) || '');
    if(!codeNorm) return null;
    var wid = resolvePhysicalWorkshopId(opts && opts.workshop) || UNASSIGNED_WORKSHOP_ID;
    if(isUnassignedWorkshopId(wid)) wid = UNASSIGNED_WORKSHOP_ID;
    var key = productKey(wid, codeNorm);
    if(!productMap[key]){
      productMap[key] = {
        code: rawCode || codeNorm,
        codeNorm: codeNorm,
        workshop: wid,
        category: enrichProdCategoryLabel(rawCode || codeNorm, (opts && opts.category) || ''),
        productName: (typeof lookupMaterialProductName === 'function' ? lookupMaterialProductName(rawCode || codeNorm) : '') || '',
        zone: String((opts && opts.zone) || '未分区').trim() || '未分区',
        planned: 0,
        monthPlan: 0,
        actual: 0,
        sap: 0,
        deviation: 0,
        status: '',
        matchedBy: (opts && opts.matchedBy) || 'inbound',
        unassigned: isUnassignedWorkshopId(wid),
        inPlanFrame: false,
        fromProgress: !!(opts && opts.fromProgress),
        caliber: 'inbound'
      };
    }
    var row = productMap[key];
    if(opts && opts.category){
      row.category = enrichProdCategoryLabel(row.code, opts.category);
    } else if(!row.category || row.category === '未分类'){
      row.category = enrichProdCategoryLabel(row.code, row.category);
    }
    if(opts && opts.zone && (!row.zone || row.zone === '未分区')){
      row.zone = String(opts.zone).trim();
    }
    if(opts && opts.fromProgress) row.fromProgress = true;
    if(opts && opts.matchedBy && !row.matchedBy) row.matchedBy = opts.matchedBy;
    return row;
  }

  var chanliangConsumed = {};
  (deptData && deptData.workshops || []).forEach(function(w){
    var wid = resolvePhysicalWorkshopId(w && w.id);
    var zone = String(w && w.zone || '').trim();
    (w && w.products || []).forEach(function(p){
      var code = String(p && p.code != null ? p.code : '').trim();
      if(!code) return;
      var codeNorm = normalizePlanCode(code);
      var consumeKey = wid + '|' + codeNorm;
      var sapFromCl = lookupChanliangProductSap(wid, code);
      var actual = Number(p && p.actual) || 0;
      var row = ensureProduct({
        code: code,
        workshop: wid,
        category: p && p.category,
        zone: zone,
        matchedBy: 'progress',
        fromProgress: true
      });
      if(!row) return;
      // 虚拟库并入物理库后，同一编码可能从 501+502 各扫一次：SAP 只写入一次
      if(useChanliangProductSap){
        if(sapFromCl != null && !chanliangConsumed[consumeKey]){
          row.sap = round2(Number(sapFromCl) || 0);
          chanliangConsumed[consumeKey] = true;
          if(typeof workshopIdKeyVariants === 'function'){
            workshopIdKeyVariants(wid).forEach(function(v){
              chanliangConsumed[v + '|' + codeNorm] = true;
            });
          }
        }
      } else {
        row.sap = round2((Number(row.sap) || 0) + (Number(p && p.sap) || 0));
      }
      row.actual = round2((Number(row.actual) || 0) + actual);
    });
  });

  if(useChanliangProductSap){
    Object.keys(chanliangMonthMap).forEach(function(key){
      var sap = Number(chanliangMonthMap[key]) || 0;
      if(Math.abs(sap) < 0.0001) return;
      var parts = String(key).split('|');
      var wid = resolvePhysicalWorkshopId(parts[0]);
      var code = String(parts[1] || '').trim();
      if(!wid || !code) return;
      var codeNorm = normalizePlanCode(code);
      if(chanliangConsumed[wid + '|' + codeNorm] || chanliangConsumed[key]) return;
      // 跳过合并工段键（301302|xxx），避免与物理键重复；物理键优先
      if(typeof MERGED_PLAN_WORKSHOP_GROUPS !== 'undefined' && MERGED_PLAN_WORKSHOP_GROUPS[normalizeWorkshopId(parts[0])]){
        return;
      }
      chanliangConsumed[wid + '|' + codeNorm] = true;
      var row = ensureProduct({
        code: code,
        workshop: wid,
        category: '',
        zone: '',
        matchedBy: 'chanliang',
        fromProgress: false
      });
      if(row) row.sap = round2((Number(row.sap) || 0) + sap);
    });
  }

  function pickPhysicalWorkshopForPlan(planWs, codeNorm, category){
    var planWid = normalizeWorkshopId(planWs);
    var groupId = (typeof normalizeMergedPlanWorkshopId === 'function')
      ? normalizeMergedPlanWorkshopId(planWid) : planWid;
    var members = (typeof MERGED_PLAN_WORKSHOP_GROUPS !== 'undefined' && MERGED_PLAN_WORKSHOP_GROUPS[groupId])
      ? MERGED_PLAN_WORKSHOP_GROUPS[groupId].slice()
      : null;
    var candidates = members && members.length ? members : [resolvePhysicalWorkshopId(planWid) || planWid];
    var existing = [];
    candidates.forEach(function(m){
      var k = productKey(m, codeNorm);
      if(productMap[k]) existing.push(productMap[k]);
    });
    if(existing.length){
      var withSap = existing.filter(function(r){ return Math.abs(Number(r.sap) || 0) > 0.0001; });
      return (withSap[0] || existing[0]).workshop;
    }
    var catKey = normalizeProductSeriesKey(category);
    if(catKey && members && members.length){
      for(var i = 0; i < members.length; i++){
        var hasCat = Object.keys(productMap).some(function(k){
          var r = productMap[k];
          return r.workshop === members[i] && normalizeProductSeriesKey(r.category) === catKey;
        });
        if(hasCat) return members[i];
      }
    }
    return resolvePhysicalWorkshopId(candidates[0]) || candidates[0] || UNASSIGNED_WORKSHOP_ID;
  }

  // 把选定计划源识别到的量填进原框；原框没有的编码则追加进对应物理工段
  var planSource = (typeof activeProdPlanSource !== 'undefined' ? activeProdPlanSource : 'run');
  var planRows = (typeof getDeptPlanRowsBySource === 'function')
    ? getDeptPlanRowsBySource(deptData, targetMonth, planSource)
    : ((deptData && deptData.monthlyPlan) || []).filter(function(p){
      return planRowMatchesViewMonth(p, deptData, targetMonth);
    });
  planRows.forEach(function(p){
    var rawCode = String(p && p.code != null ? p.code : '').trim();
    var codeNorm = normalizePlanCode(rawCode);
    if(!codeNorm) return;
    var planWs = normalizeWorkshopId(p && p.workshop);
    var planTon = resolveMonthlyPlanDecomposedTon(p, planCutoffDay);
    var monthPlan = Number(p && p.monthPlan) || 0;
    var cat = (p && (p.category || p.category1)) || '';
    var hits = [];
    Object.keys(productMap).forEach(function(k){
      var row = productMap[k];
      if(row.codeNorm !== codeNorm) return;
      if(typeof workshopsPlanCompatible === 'function'
        ? workshopsPlanCompatible(planWs, row.workshop)
        : normalizeWorkshopId(row.workshop) === planWs){
        hits.push(row);
      }
    });
    // 计划工段与 SAP 过账工段不一致（如 306 计划文件 / 603 入库）：同编码仅一处有 SAP 时，计划划到该工段
    if(!hits.length){
      var withSap = [];
      Object.keys(productMap).forEach(function(k){
        var row = productMap[k];
        if(row.codeNorm === codeNorm && Math.abs(Number(row.sap) || 0) > 0.0001) withSap.push(row);
      });
      if(withSap.length === 1) hits = withSap;
    }
    if(!hits.length){
      var wid = pickPhysicalWorkshopForPlan(planWs, codeNorm, cat);
      var created = ensureProduct({
        code: rawCode,
        workshop: wid,
        category: cat,
        zone: (p && p.area) || '',
        matchedBy: planSource === 'manual' ? 'manual-plan' : 'run-plan',
        fromProgress: false
      });
      if(created) hits = [created];
    }
    if(!hits.length) return;
    if(hits.length > 1){
      var withSap = hits.filter(function(r){ return Math.abs(Number(r.sap) || 0) > 0.0001; });
      hits = withSap.length ? [withSap[0]] : [hits[0]];
    }
    hits.forEach(function(row){
      row.planned = round2((Number(row.planned) || 0) + planTon);
      row.monthPlan = round2((Number(row.monthPlan) || 0) + monthPlan);
      if(cat) row.category = enrichProdCategoryLabel(row.code, cat);
      if(!row.matchedBy || row.matchedBy === 'progress' || row.matchedBy === 'chanliang'){
        row.matchedBy = planSource === 'manual' ? 'manual-plan' : 'run-plan';
      }
    });
  });

  var products = Object.keys(productMap).map(function(k){ return productMap[k]; });
  products.forEach(function(p){
    p.category = enrichProdCategoryLabel(p.code, p.category);
    p.unassigned = isUnassignedWorkshopId(p.workshop);
    if(p.unassigned) p.workshop = UNASSIGNED_WORKSHOP_ID;
    p.deviation = round2((Number(p.sap) || 0) - (Number(p.planned) || 0));
    if((Number(p.planned) || 0) > 0 && Math.abs(Number(p.sap) || 0) < 0.0001){
      p.status = '有计划无入库';
    } else if(Math.abs(Number(p.sap) || 0) > 0.0001 && (Number(p.planned) || 0) <= 0){
      p.status = '有入库无计划';
    } else {
      p.status = '';
    }
  });
  // 原框：进度表有编码即保留；另保留有量 / 本轮计划追加行
  products = products.filter(function(p){
    return !!p.fromProgress
      || Math.abs(Number(p.sap) || 0) > 0.0001
      || Math.abs(Number(p.actual) || 0) > 0.0001
      || Math.abs(Number(p.planned) || 0) > 0.0001;
  });

  try {
    if(typeof window !== 'undefined'){
      window._lastProdInboundDebug = {
        month: targetMonth,
        planSource: planSource,
        planRowCount: planRows.length,
        productCount: products.length,
        workshopCount: Object.keys(products.reduce(function(acc, p){
          acc[p.workshop] = 1; return acc;
        }, {})).length,
        sapTotal: round2(products.reduce(function(s, p){ return s + (Number(p.sap) || 0); }, 0)),
        planTotal: round2(products.reduce(function(s, p){ return s + (Number(p.planned) || 0); }, 0))
      };
      console.debug('[生产监控-产品框]', window._lastProdInboundDebug);
    }
  } catch (eInb) {}

  return products;
}
function aggregateWorkshopsFromProducts(deptData, month, deptKey, products){
  var workshopMap = {};
  var fallbackMeta = {};
  (deptData && deptData.workshops || []).forEach(function(w){
    var wid = resolvePhysicalWorkshopId(w && w.id);
    if(!wid) return;
    if(!fallbackMeta[wid]) fallbackMeta[wid] = w;
    else if(!fallbackMeta[wid].reason && w.reason) fallbackMeta[wid].reason = w.reason;
  });
  (products || []).forEach(function(p){
    var wid = resolvePhysicalWorkshopId(p && p.workshop) || UNASSIGNED_WORKSHOP_ID;
    if(isUnassignedWorkshopId(wid)) wid = UNASSIGNED_WORKSHOP_ID;
    if(!workshopMap[wid]){
      var base = fallbackMeta[wid] || {};
      workshopMap[wid] = {
        id: wid,
        category: String(p.category || base.category || '未分类').trim(),
        categories: [],
        details: [],
        products: [],
        zone: String(p.zone || base.zone || '未分区').trim(),
        planned: 0,
        actual: 0,
        sap: 0,
        deviation: 0,
        deviationRate: 0,
        reason: String(base.reason || '').trim(),
        dept: deptKey,
        unassigned: isUnassignedWorkshopId(wid),
        sapDaily: typeof getWorkshopSapDailySeries === 'function'
          ? getWorkshopSapDailySeries(deptData, wid, month)
          : []
      };
    }
    var w = workshopMap[wid];
    w.products.push({
      code: p.code,
      category: p.category,
      productName: p.productName || '',
      planned: round2(Number(p.planned) || 0),
      monthPlan: round2(Number(p.monthPlan) || 0),
      actual: round2(Number(p.actual) || 0),
      sap: round2(Number(p.sap) || 0),
      deviation: round2(Number(p.deviation) || 0),
      status: p.status || '',
      matchedBy: p.matchedBy || '',
      unassigned: !!p.unassigned,
      grade: null
    });
  });
  // 品质构成（几级品合格率）：FAHUO 按月+工段+旧物料（1–3合格 / ≥4不合格）
  function resolveProdGradeMonthMap(dept, mon){
    var src = dept || {};
    var map = src.prodGradeByMonth || {};
    var hit = map[String(mon)] || map[mon] || null;
    if(hit && typeof hit === 'object' && Object.keys(hit).length) return hit;
    // localStorage 旧仓缺字段时回退 data.js
    var initialRoot = (typeof getPristineInitialData === 'function')
      ? getPristineInitialData()
      : (window.INITIAL_DATA || null);
    var dk = deptKey || (src === (store && store.dept2) ? 'dept2' : 'dept1');
    if(!dk && store){
      if(src === store.dept2) dk = 'dept2';
      else if(src === store.dept1) dk = 'dept1';
    }
    var initDept = (initialRoot && dk && initialRoot[dk]) || null;
    var initMap = (initDept && initDept.prodGradeByMonth) || {};
    return initMap[String(mon)] || initMap[mon] || {};
  }
  function resolveProdGradeFileName(dept){
    if(dept && dept.prodGradeFileName) return dept.prodGradeFileName;
    var initialRoot = (typeof getPristineInitialData === 'function')
      ? getPristineInitialData()
      : (window.INITIAL_DATA || null);
    var dk = deptKey || 'dept1';
    return (initialRoot && initialRoot[dk] && initialRoot[dk].prodGradeFileName) || '';
  }
  var gradeMonthMap = resolveProdGradeMonthMap(deptData, month) || {};
  var gradeFileName = resolveProdGradeFileName(deptData);
  function lookupProdGrade(wid, code){
    var codeKey = (typeof normalizePlanCode === 'function')
      ? normalizePlanCode(code)
      : String(code || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if(!codeKey) return null;
    var variants = (typeof workshopIdKeyVariants === 'function')
      ? workshopIdKeyVariants(wid)
      : [String(wid || '')];
    // FAHUO normalizeStage 会把纯数字工段补成 3 位
    var extra = [];
    variants.forEach(function(v){
      if(/^\d+$/.test(v)){
        var pad = String(parseInt(v, 10)).padStart(3, '0');
        if(extra.indexOf(pad) < 0) extra.push(pad);
      }
    });
    var ids = variants.concat(extra);
    for(var i = 0; i < ids.length; i++){
      var hit = gradeMonthMap[ids[i] + '|' + codeKey];
      if(hit) return hit;
    }
    return null;
  }
  Object.keys(workshopMap).forEach(function(wid){
    var w = workshopMap[wid];
    w.products.forEach(function(p){
      var g = lookupProdGrade(wid, p.code);
      if(g){
        p.grade = {
          tons: Number(g.tons) || 0,
          gradedTons: Number(g.gradedTons) || 0,
          passTons: Number(g.passTons) || 0,
          failTons: Number(g.failTons) || 0,
          unknownTons: Number(g.unknownTons) || 0,
          byGrade: g.byGrade || {},
          passRate: g.passRate != null ? Number(g.passRate) : null
        };
      }
    });
  });
  Object.keys(workshopMap).forEach(function(wid){
    var w = workshopMap[wid];
    var catMap = {};
    w.products.forEach(function(p){
      var cat = String(p.category || '未分类').trim() || '未分类';
      if(!catMap[cat]) catMap[cat] = { category: cat, planned: 0, actual: 0, sap: 0, sapOnPlan: 0, actualOnPlan: 0, deviation: 0, gradePassTons: 0, gradeFailTons: 0, gradeGradedTons: 0, gradeUnknownTons: 0 };
      catMap[cat].planned += Number(p.planned) || 0;
      catMap[cat].actual += Number(p.actual) || 0;
      catMap[cat].sap += Number(p.sap) || 0;
      if((Number(p.planned) || 0) > 0.0001){
        catMap[cat].sapOnPlan += Number(p.sap) || 0;
        catMap[cat].actualOnPlan += Number(p.actual) || 0;
      }
      if(p.grade){
        catMap[cat].gradePassTons += Number(p.grade.passTons) || 0;
        catMap[cat].gradeFailTons += Number(p.grade.failTons) || 0;
        catMap[cat].gradeGradedTons += Number(p.grade.gradedTons) || 0;
        catMap[cat].gradeUnknownTons += Number(p.grade.unknownTons) || 0;
      }
    });
    w.details = Object.values(catMap).map(function(d){
      d.planned = round2(d.planned);
      d.actual = round2(d.actual);
      d.sap = round2(d.sap);
      d.sapOnPlan = round2(d.sapOnPlan);
      d.actualOnPlan = round2(d.actualOnPlan);
      d.offPlanSap = round2(d.sap - d.sapOnPlan);
      var rated = d.planned > 0.0001 ? d.sapOnPlan : d.sap;
      d.deviation = round2(rated - d.planned);
      d.gradePassTons = round2(d.gradePassTons);
      d.gradeFailTons = round2(d.gradeFailTons);
      d.gradeGradedTons = round2(d.gradeGradedTons);
      d.gradeUnknownTons = round2(d.gradeUnknownTons);
      d.gradePassRate = d.gradeGradedTons > 0.00005 ? round2(d.gradePassTons / d.gradeGradedTons * 100) : null;
      return d;
    });
    w.planned = round2(w.products.reduce(function(s,p){ return s + (Number(p.planned) || 0); }, 0));
    w.actual = round2(w.products.reduce(function(s,p){ return s + (Number(p.actual) || 0); }, 0));
    // 工段 SAP 必须等于产品 SAP 合计，禁止用工段级回退破坏等式
    w.sap = round2(w.products.reduce(function(s,p){ return s + (Number(p.sap) || 0); }, 0));
    // 达成率 / 偏差只计有计划的产品；无计划入库留在明细里，不进分子
    var onPlanProducts = w.products.filter(function(p){ return (Number(p.planned) || 0) > 0.0001; });
    w.sapOnPlan = round2(onPlanProducts.reduce(function(s,p){ return s + (Number(p.sap) || 0); }, 0));
    w.actualOnPlan = round2(onPlanProducts.reduce(function(s,p){ return s + (Number(p.actual) || 0); }, 0));
    w.offPlanSap = round2(w.sap - w.sapOnPlan);
    w.offPlanActual = round2(w.actual - w.actualOnPlan);
    w.deviation = round2(w.sapOnPlan - w.planned);
    w.deviationRate = w.planned > 0 ? round2(w.deviation / w.planned * 100) : 0;
    w.gradePassTons = round2(w.products.reduce(function(s,p){ return s + ((p.grade && Number(p.grade.passTons)) || 0); }, 0));
    w.gradeFailTons = round2(w.products.reduce(function(s,p){ return s + ((p.grade && Number(p.grade.failTons)) || 0); }, 0));
    w.gradeGradedTons = round2(w.products.reduce(function(s,p){ return s + ((p.grade && Number(p.grade.gradedTons)) || 0); }, 0));
    w.gradeUnknownTons = round2(w.products.reduce(function(s,p){ return s + ((p.grade && Number(p.grade.unknownTons)) || 0); }, 0));
    w.gradePassRate = w.gradeGradedTons > 0.00005 ? round2(w.gradePassTons / w.gradeGradedTons * 100) : null;
    w.prodGradeFileName = gradeFileName || (deptData && deptData.prodGradeFileName) || '';
    w.products.sort(function(a,b){
      var sapDiff = (Number(b.sap) || 0) - (Number(a.sap) || 0);
      if(Math.abs(sapDiff) > 0.0001) return sapDiff;
      return (Number(b.planned) || 0) - (Number(a.planned) || 0);
    });
    // 类别标签：有 SAP 的系列靠前，避免 185 等被挤到看不见
    w.details.sort(function(a,b){
      var sapDiff = (Number(b.sap) || 0) - (Number(a.sap) || 0);
      if(Math.abs(sapDiff) > 0.0001) return sapDiff;
      return (Number(b.planned) || 0) - (Number(a.planned) || 0);
    });
    w.categories = w.details.map(function(d){ return d.category; }).filter(Boolean);
    if(w.categories.length) w.category = w.categories[0];
    if(w.unassigned && !w.reason){
      w.reason = '有SAP入库，但未匹配到月度计划';
    }
  });
  // 有产品并集时：工段 SAP 仅由产品汇总，不再附加未覆盖旧工段（避免工段合计≠产品合计）
  // 无产品并集时：回退旧工段级数据，避免卡片全空
  if(!(products || []).length && (deptData && deptData.workshops || []).length){
    return (deptData.workshops || []).map(function(w){
      var nid = normalizeWorkshopId(w.id);
      return {
        id: nid,
        category: String(w.category || '未分类').trim(),
        categories: (w.categories || []).slice(),
        details: cloneData(w.details || []),
        products: cloneData(w.products || []),
        zone: String(w.zone || '未分区').trim(),
        planned: round2(Number(w.planned) || 0),
        actual: round2(Number(w.actual) || 0),
        sap: round2(Number(w.sap) || 0),
        sapOnPlan: round2(Number(w.sap) || 0),
        actualOnPlan: round2(Number(w.actual) || 0),
        offPlanSap: 0,
        offPlanActual: 0,
        deviation: round2(Number(w.deviation) || 0),
        deviationRate: round2(Number(w.deviationRate) || 0),
        reason: String(w.reason || '').trim(),
        dept: deptKey,
        sapDaily: typeof getWorkshopSapDailySeries === 'function'
          ? getWorkshopSapDailySeries(deptData, nid, month)
          : []
      };
    }).filter(function(w){ return !!w.id; });
  }
  return Object.values(workshopMap);
}
function getDeptProductionSourceSummary(deptData){
  var d = deptData || {};
  return {
    actualFile: d.actualSourceFileName || d.fileName || '',
    planFile: d.planSourceFileName || d.planFileName || d.manualSupplementFileName || '',
    sapFile: d.sapChanliangFileName || '',
    actualUpdatedAt: d.actualSourceUpdatedAt || '',
    planUpdatedAt: d.planSourceUpdatedAt || d.exceptionUpdatedAt || ''
  };
}
function parseProgressPlanRows(rows){
  var result = [];
  if(!(rows || []).length) return result;
  function normHead(v){
    return String(v == null ? '' : v).replace(/\s+/g,'').toLowerCase().replace(/[（）()\[\]【】]/g,'');
  }
  function detectHeaderRowIdx(){
    var bestIdx = 1;
    var bestScore = -1;
    var maxScan = Math.min(rows.length, 12);
    for(var ri = 0; ri < maxScan; ri++){
      var row = rows[ri] || [];
      var s = row.map(normHead).join('|');
      var score = 0;
      if(s.indexOf('工段') >= 0) score += 3;
      if(s.indexOf('产品') >= 0) score += 2;
      if(s.indexOf('计划') >= 0) score += 2;
      if(s.indexOf('实际') >= 0) score += 2;
      if(s.indexOf('区域') >= 0 || s.indexOf('部门') >= 0) score += 1;
      if(score > bestScore){ bestScore = score; bestIdx = ri; }
    }
    return bestIdx;
  }
  var headerRowIdx = detectHeaderRowIdx();
  var header = rows[headerRowIdx] || [];
  function findCol(keys, fallback){
    var ks = keys.map(function(x){ return normHead(x); });
    for(var ci = 0; ci < header.length; ci++){
      var s = normHead(header[ci]);
      if(!s) continue;
      var ok = true;
      for(var ki = 0; ki < ks.length; ki++){
        if(s.indexOf(ks[ki]) < 0){ ok = false; break; }
      }
      if(ok) return ci;
    }
    return fallback;
  }
  var colWorkshop = findCol(['工段'], 0);
  var colCode = findCol(['产品编码'], -1);
  if(colCode < 0) colCode = findCol(['产品'], 1);
  if(colCode < 0) colCode = 1;
  var colCategory = findCol(['系列'], -1);
  if(colCategory < 0) colCategory = findCol(['分类'], -1);
  if(colCategory < 0) colCategory = 2;
  var colArea = findCol(['区域'], -1);
  if(colArea < 0) colArea = findCol(['部门'], -1);
  if(colArea < 0) colArea = 3;
  var colPlan = findCol(['计划','产量'], -1);
  if(colPlan < 0) colPlan = findCol(['计划'], 4);
  if(colPlan < 0) colPlan = 4;
  var colActual = findCol(['实际','入库'], -1);
  if(colActual < 0) colActual = findCol(['实际'], 5);
  if(colActual < 0) colActual = 5;
  for(var i = headerRowIdx + 1; i < rows.length; i++){
    var row = rows[i];
    if(!row) continue;
    var workshop = String(row[colWorkshop] == null ? '' : row[colWorkshop]).trim();
    var code = normalizePlanCode(row[colCode]);
    if(!workshop || !code) continue;
    result.push({
      key: normalizePlanWorkshopKey(workshop) + '|' + code,
      workshop: workshop,
      code: code,
      area: String(row[colArea] == null ? '' : row[colArea]).trim(),
      category: String(row[colCategory] == null ? '' : row[colCategory]).trim(),
      planned: round2(Number(row[colPlan]) || 0),
      completed: round2(Number(row[colActual]) || 0)
    });
  }
  return result;
}
function applyProgressRowsToPlans(plans, progressRows){
  var progressMap = {};
  (progressRows || []).forEach(function(row){
    if(row && row.key) progressMap[row.key] = row;
  });
  return (plans || []).map(function(plan){
    var key = getMonthlyPlanRowKey(plan);
    var progress = progressMap[key];
    var next = Object.assign({}, plan);
    // 截止计划一律按日列重算；进度表只补完成量与归属信息，禁止用其 E 列快照覆盖
    var cutoffDay = resolveMonthlyPlanCutoffDay(next.month, null);
    next.cutoffDay = cutoffDay;
    next.decomposed = resolveMonthlyPlanDecomposedTon(next, cutoffDay);
    next.completed = 0;
    next.sourceProgressMatched = false;
    if(progress){
      next.workshop = next.workshop || progress.workshop;
      next.area = String(next.area || progress.area || '').trim();
      next.category = String(next.category || progress.category || '').trim();
      next.completed = round2(Number(progress.completed) || 0);
      next.sourceProgressMatched = true;
    }
    return next;
  });
}
function upsertMonthlyPlans(existingPlans, incomingPlans, month){
  var targetMonth = Number(month) || 0;
  var existingMonthMap = {};
  (existingPlans || []).forEach(function(p){
    var pm = Number(p && p.month) || 0;
    if(targetMonth > 0 && pm > 0 && pm !== targetMonth) return;
    existingMonthMap[getMonthlyPlanRowKey(p)] = p;
  });
  var mergedIncoming = (incomingPlans || []).map(function(p){
    var prev = existingMonthMap[getMonthlyPlanRowKey(p)];
    if(!prev || p.sourceProgressMatched) return p;
    var next = Object.assign({}, p);
    if(prev.sourceProgressMatched){
      next.decomposed = round2(Number(prev.decomposed) || 0);
      next.completed = round2(Number(prev.completed) || 0);
      next.sourceProgressMatched = true;
    }
    return next;
  });
  var keep = (existingPlans || []).filter(function(p){
    var pm = Number(p && p.month) || 0;
    if (targetMonth > 0) return pm > 0 ? pm !== targetMonth : false;
    return true;
  });
  return keep.concat(mergedIncoming);
}
function getPlanSheetName(wb){
  var visibleNames = getVisibleSheetNames(wb);
  if (!visibleNames.length) return null;
  if (visibleNames.indexOf('月度生产计划') >= 0) return '月度生产计划';
  return visibleNames.find(function(name){
    return String(name || '').indexOf('生产计划') >= 0;
  }) || null;
}
/** 月度计划日列(kg)累计到 throughDay（含该日），再转吨 */
function sumMonthlyPlanDailyTon(daily, throughDay){
  var list = daily || [];
  var end = Math.max(0, Math.min(Math.floor(Number(throughDay) || 0), list.length));
  var sumKg = 0;
  for(var i = 0; i < end; i++) sumKg += Number(list[i]) || 0;
  return round2(sumKg / 1000);
}
function hasMonthlyPlanDailyValues(daily){
  for(var i = 0; i < (daily || []).length; i++){
    if(Math.abs(Number(daily[i]) || 0) > 0) return true;
  }
  return false;
}
/**
 * 计划截止日：当前月 = 当日前一天（有 SAP 日则不超过 SAP 最新有数日）；
 * 历史月 = 31；未来月 = 0。
 * 禁止使用模板 H 列「截止N日」快照日。
 */
function resolveMonthlyPlanCutoffDay(month, deptData, nowDate){
  var m = Number(month) || 0;
  var now = nowDate instanceof Date && !isNaN(nowDate.getTime()) ? nowDate : new Date();
  var curM = now.getMonth() + 1;
  var yesterday = now.getDate() - 1;
  if(yesterday < 1) yesterday = 0;
  if(m > 0 && m < curM) return 31;
  if(m > 0 && m > curM) return 0;

  var sapDay = 0;
  ((deptData && deptData.daily) || []).forEach(function(row){
    if(!row || Math.abs(Number(row.sapIn) || 0) < 0.0001) return;
    var serial = Number(row.date) || 0;
    if(serial < 40000) return;
    var d = new Date((serial - 25569) * 86400 * 1000);
    if((d.getMonth() + 1) !== (m || curM)) return;
    var day = d.getDate();
    if(day > sapDay) sapDay = day;
  });

  var cutoff = yesterday;
  if(sapDay > 0) cutoff = cutoff > 0 ? Math.min(cutoff, sapDay) : sapDay;
  if(cutoff < 0) cutoff = 0;
  if(cutoff > 31) cutoff = 31;
  return cutoff;
}
/** 优先日列累计；无日列时才回退 sheet H / 分解产量 */
function resolveMonthlyPlanDecomposedTon(plan, cutoffDay){
  if(hasMonthlyPlanDailyValues(plan && plan.daily)){
    return sumMonthlyPlanDailyTon(plan.daily, cutoffDay);
  }
  var sheetCutoff = Number(plan && plan.cutoffPlan) || 0;
  if(sheetCutoff > 0) return round2(sheetCutoff);
  return round2(Number(plan && (plan.rawDecomposed != null ? plan.rawDecomposed : plan.decomposed)) || 0);
}
function parseMonthlyPlanRows(rows, month){
  var planMonth = Number(month) || 0;
  var cutoffDay = resolveMonthlyPlanCutoffDay(planMonth, null);
  var plans = [];
  for (var i = 1; i < (rows || []).length; i++) {
    var row = rows[i];
    if (!row || !row[0]) continue;
    var code = String(row[0]).trim();
    if (!code) continue;
    var workshop = String(row[1] || '').trim();
    var area = String(row[2] || '').trim();
    var category = String(row[3] || '').trim();
    var mp = Number(row[4]) || 0;
    var rawDecomposed = Number(row[5]) || 0;
    // H 列仅为模板快照，仅作无日列时的回退，不作为生产监控主口径
    var cutoffPlanSheet = Number(row[7]) || 0;
    var daily = [];
    var startCol = 8;
    for (var j = startCol; j < Math.min(row.length, startCol + 31); j++) daily.push(Number(row[j]) || 0);
    var cutoffPlan = hasMonthlyPlanDailyValues(daily)
      ? sumMonthlyPlanDailyTon(daily, cutoffDay)
      : cutoffPlanSheet;
    var decomposed = cutoffPlan || rawDecomposed || 0;
    // 即使月度计划为 0，只要有编码+工段（或分解量），也保留归属关系，避免「有SAP无计划」产品丢失
    if (mp <= 0 && !workshop && Math.abs(decomposed) < 0.0001 && !hasMonthlyPlanDailyValues(daily)) continue;
    plans.push({
      month: planMonth,
      code: code,
      workshop: workshop,
      area: area,
      category: category,
      monthPlan: mp,
      rawDecomposed: rawDecomposed,
      cutoffPlanSheet: cutoffPlanSheet,
      cutoffPlan: cutoffPlan,
      cutoffDay: cutoffDay,
      decomposed: decomposed,
      completed: 0,
      sourceProgressMatched: false,
      daily: daily
    });
  }
  return plans;
}

// Helpers
function hasBusinessDataForMonth(s, month){
  if(!month || month<1 || month>12) return false;
  function hasDeptData(dept){
    if(!dept || dept._empty) return false;
    var m=(dept.monthly||[])[month-1]||{};
    if(Math.abs(m.dye||0)>0 || Math.abs(m.actual||0)>0 || Math.abs(m.mix||0)>0 || Math.abs(m.powder||0)>0 || Math.abs(m.logistics||0)>0 || Math.abs(m.sales||0)>0) return true;
    var daily=dept.daily||[];
    for(var i=0;i<daily.length;i++){
      var d=daily[i]||{};
      if(serialToMonth(d.date)!==month) continue;
      if(Math.abs(d.sapIn||0)>0 || Math.abs(d.actualIn||0)>0 || Math.abs(d.planIn||0)>0 || Math.abs(d.ship||0)>0) return true;
    }
    var fallbackPlanMonth = getDeptPlanMonth(dept);
    if((dept.monthlyPlan||[]).some(function(plan){
      var pm = Number(plan && plan.month) || 0;
      if(pm > 0) return pm === month;
      return fallbackPlanMonth > 0 && fallbackPlanMonth === month;
    })) return true;
    return false;
  }
  if(hasDeptData(s && s.dept1) || hasDeptData(s && s.dept2)) return true;
  if(s && s.plan6 && (s.plan6.plans||[]).some(function(p){ return p && p.month===month; })) return true;
  return false;
}
function hasAnyDataForMonth(s, month){
  if(hasBusinessDataForMonth(s, month)) return true;
  if(s && s.sc && (s.sc.allMonths||[]).some(function(mo){ return mo && mo.month===month && mo.metrics && Object.keys(mo.metrics).length>0; })) return true;
  return false;
}
function detectLatestBusinessMonth(s){
  for(var m=12;m>=1;m--){ if(hasBusinessDataForMonth(s,m)) return m; }
  return 0;
}
function detectLatestDataMonth(s){
  for(var m=12;m>=1;m--){ if(hasAnyDataForMonth(s,m)) return m; }
  return 0;
}
function detectCurrentMonthFromStore(s){
  var todayMonth=(new Date()).getMonth()+1;
  if(hasBusinessDataForMonth(s,todayMonth)) return todayMonth;
  var businessLatest=detectLatestBusinessMonth(s);
  if(businessLatest) return businessLatest;
  if(s && s.sc && s.sc.current && s.sc.current.month) return s.sc.current.month;
  var latest=detectLatestDataMonth(s);
  return latest || todayMonth;
}
function detectDataYearFromStore(s){
  var candidates=[];
  ['dept1','dept2'].forEach(function(key){
    ((s&&s[key]&&s[key].daily)||[]).forEach(function(row){
      if(row && typeof row.date==='number' && row.date>40000) candidates.push(row.date);
    });
  });
  if(candidates.length){
    var maxSerial=Math.max.apply(null,candidates);
    var dt=new Date(Date.UTC(1899,11,30)+maxSerial*86400000);
    return dt.getUTCFullYear();
  }
  var builtAt=s&&s._builtAt;
  if(builtAt){
    var builtDate=new Date(builtAt);
    if(!isNaN(builtDate.getTime())) return builtDate.getFullYear();
  }
  return (new Date()).getFullYear();
}
['dept1','dept2'].forEach(function(key){
  normalizeDeptMonthlyPlans(store && store[key]);
});
var currentMonth = detectCurrentMonthFromStore(store);
var dataYear = detectDataYearFromStore(store);
var activeYear = dataYear; // 方案 A：只看当年，年只读
var activeMonth = currentMonth;
var activeDept = 'dept1';
/** 生产监控页内组织：与顶栏/总览 activeDept 解耦，默认合计 */
var activeProdDept = 'all';
var activeView = 'dashboard';
var activeProdZones = []; // empty = show all zones
/** 生产监控计划源：run=生产运行计划；manual=手工/看板月度生产计划。呈现框始终为进度表全量产品。 */
var activeProdPlanSource = 'run';
function setProdPlanSource(source){
  activeProdPlanSource = (source === 'manual') ? 'manual' : 'run';
  if(typeof renderProduction === 'function') renderProduction();
}
/** 按切换取计划行：manual←monthlyPlanManual；run←monthlyPlanRun（无则回退 monthlyPlan） */
function getDeptPlanRowsBySource(deptData, month, source){
  var targetMonth = Number(month) || 0;
  var src = source || (typeof activeProdPlanSource !== 'undefined' ? activeProdPlanSource : 'run');
  var rows = [];
  if(src === 'manual'){
    rows = (deptData && deptData.monthlyPlanManual) || [];
    if(!(rows && rows.length)) rows = (deptData && deptData.monthlyPlan) || [];
  } else {
    rows = (deptData && deptData.monthlyPlanRun) || [];
    if(!(rows && rows.length)){
      // 无独立运行计划快照时：若当前主计划就是运行计划，用 monthlyPlan
      if((deptData && deptData.planSourceKind) === 'production_run_plan'){
        rows = (deptData && deptData.monthlyPlan) || [];
      } else {
        rows = (deptData && deptData.monthlyPlan) || [];
      }
    }
  }
  return (rows || []).filter(function(p){
    return planRowMatchesViewMonth(p, deptData, targetMonth);
  });
}
var activeShipSampleFilter = 'all';
var invSearchKeyword = '';
var shipSampleSearch = '';
var shipSampleSortCol = 'default';
var shipSampleSortDir = 'desc';
var shipSampleColFilters = {};
var shipSampleOrderSortCol = 'default';
var shipSampleOrderSortDir = 'desc';
var shipSampleOrderColFilters = {};
var shipSampleDrawerProductIdx = -1;
var shipDbState = {
  initialized: false,
  offline: false,
  useLegacy: false,
  loadingSnapshots: false,
  loadingOrders: false,
  loadingAnalysis: false,
  loadingTimeline: false,
  importBusy: false,
  productionImportBusy: false,
  salesBaselineImportBusy: false,
  productionMeta: null,
  productionMetaError: '',
  productionAutoTried: false,
  error: '',
  snapshots: [],
  snapshotDate: '',
  compareFrom: '',
  compareTo: '',
  importFile: '1.数据源/船样/船样.xlsx',
  importDate: (typeof formatIsoDate === 'function'
    ? formatIsoDate(new Date())
    : new Date().toISOString().slice(0, 10)),
  stageFilter: 'all',
  routeFilter: 'all',
  delayFilter: 'all',
  categoryFilter: 'all',
  seriesFilter: 'all',
  keyword: '',
  allOrders: [],
  baselineClosedOrders: [],
  ordersBySnapshot: {},
  loadedSnapshotDate: '',
  analysisSummary: null,
  analysisRows: [],
  analysisCsv: '',
  timelineKeyword: '',
  timelineTracks: [],
  timelineSummary: null,
  timelineExpandedTracks: {},
  timelineGroupsExpanded: {},
  timelineProcessExpanded: {},
  timelineMatchHistoryExpanded: {},
  drawerTimelineCache: {},
  customerDrawer: {
    customerIdx: -1,
    expandedOrderId: '',
    overdueAlertOpen: false,
    orderFilter: 'all',
    orderKeyword: '',
    orderColFilters: {},
    orderSortCol: 'default',
    orderSortDir: 'desc',
    loading: false,
    error: ''
  },
  overdueDrawer: {
    itemIdx: -1,
    loading: false,
    error: ''
  },
  overdueChannelFilter: 'all',
  overdueStageFilter: 'all',
  overdueKeyword: '',
  overdueColFilters: {},
  overdueSortCol: 'match_age_days',
  overdueSortDir: 'desc',
  productKeyword: '',
  productSortCol: 'default',
  productSortDir: 'desc',
  productColFilters: {},
  productDrawer: {
    productIdx: -1,
    expandedOrderKey: '',
    loading: false,
    error: '',
    orderColFilters: {},
    orderSortCol: 'default',
    orderSortDir: 'desc',
    orderKeyword: ''
  },
  salesOrderKeyword: '',
  salesOrderSortCol: 'orderCreatedDate',
  salesOrderSortDir: 'desc',
  salesOrderFilter: 'all',
  salesYear: '',
  salesYearSummary: null,
  salesYearLoading: false,
  salesYearError: '',
  salesYearLoaded: false,
  salesYearLoadedFor: '',
  salesOrderChannelFilter: 'all',
  salesOrderStageFilter: 'all',
  salesOrderLinkFilter: 'all',
  salesOrderColFilters: {},
  salesOrderDrawer: {
    salesIdx: -1,
    expandedOrderKey: '',
    loading: false,
    error: '',
    orderColFilters: {},
    orderSortCol: 'default',
    orderSortDir: 'desc',
    orderKeyword: ''
  },
  /* 三级壳模块：sales / ship / quality / tools（旧 track/overdue 键会在 getShipDbWorkspace 映射） */
  workspace: 'sales',
  /* 各模块展开状态（按 Tab 裁剪后默认打开可见区） */
  openSections: {
    shipqty: true,
    cycle: true,
    overdue: true,
    sales: true,
    product: false,
    customer: true,
    timeline: false,
    quality: false,
    prefs: true,
    tools: false
  },
  qualityImportBusy: false,
  qualityLoading: false,
  qualityLoaded: false,
  qualityError: '',
  qualityKeyword: '',
  qualityProduct: '',
  qualityCustomer: '',
  qualityTestingSystem: '',
  qualityTone: 'dilution',
  qualityChartMode: 'auto', // auto | batch | productAvg — auto：选了客户则用产品均值
  qualityRows: [],
  qualityColFilters: {},
  qualitySummary: null,
  qualityFilters: { products: [], customers: [], testing_systems: [], tones: [] },
  qualityLegend: null,
  qualityMeta: null,
  qualityToneLabel: '冲淡',
  prefsLoading: false,
  prefsLoaded: false,
  prefsError: '',
  prefsKeyword: '',
  prefsProduct: '',
  prefsCustomer: '',
  prefsTrade: 'all',
  prefsSalesGroup: '',
  prefsTestingSystem: '',
  prefsFlag: 'special',
  prefsViewMode: 'need', // need（特殊需求清单）| product | customer
  prefsFocusKey: '', // 当前环图聚焦的产品或客户
  prefsRows: [],
  prefsColFilters: {},
  prefsSummary: null,
  prefsFilters: { products: [], customers: [], sales_groups: [], testing_systems: [], trades: [], flags: [] },
  prefsLegend: null,
  prefsMeta: null
};

var qiHoldState = {
  loading: false,
  loaded: false,
  error: '',
  data: null,
  filterLevel: 'alert', // all | alert | warn | investigate | urgent | ok | legacy | grade_pending
  keyword: '',
  colFilters: {},
  sortCol: 'age_days',
  sortDir: 'desc'
};
function getShipDbExportPayload(){
  // 导出时必须容错：store.js 中段若曾抛错，shipDbState 可能仍是 undefined（仅 hoisted）
  var state = (typeof shipDbState !== 'undefined' && shipDbState) ? shipDbState
    : ((typeof window !== 'undefined' && window.shipDbState) ? window.shipDbState : null);
  if (!state || typeof state !== 'object') {
    return {
      offline: true,
      exportedAt: new Date().toISOString(),
      useLegacy: true,
      snapshotDate: '',
      routeFilter: 'all',
      delayFilter: 'all',
      categoryFilter: 'all',
      seriesFilter: 'all',
      compareFrom: '',
      compareTo: '',
      snapshots: [],
      ordersBySnapshot: {},
      loadedSnapshotDate: '',
      analysisSummary: null,
      analysisRows: [],
      analysisCsv: '',
      timelineKeyword: '',
      timelineTracks: [],
      timelineSummary: null,
      exportSkipped: 'shipDbState_unavailable'
    };
  }
  var snapshotDate=String(state.snapshotDate||'').trim();
  var currentSnapshot=null;
  (state.snapshots||[]).some(function(item){
    if(String(item&&item.snapshot_date||'')===snapshotDate){
      currentSnapshot=cloneData(item);
      return true;
    }
    return false;
  });
  if(!currentSnapshot && snapshotDate){
    currentSnapshot={ snapshot_date:snapshotDate, source_file_name:'导出内嵌快照' };
  }
  var ordersBySnapshot={};
  if(snapshotDate){
    ordersBySnapshot[snapshotDate]=cloneData(state.allOrders||[]);
  }
  return {
    offline:true,
    exportedAt:new Date().toISOString(),
    useLegacy:!!state.useLegacy && !(snapshotDate && (state.allOrders||[]).length),
    snapshotDate:snapshotDate,
    routeFilter:String(state.routeFilter||'all'),
    delayFilter:String(state.delayFilter||'all'),
    categoryFilter:String(state.categoryFilter||'all'),
    seriesFilter:String(state.seriesFilter||'all'),
    compareFrom:String(state.compareFrom||''),
    compareTo:String(state.compareTo||''),
    snapshots:currentSnapshot?[currentSnapshot]:[],
    ordersBySnapshot:ordersBySnapshot,
    loadedSnapshotDate:snapshotDate,
    analysisSummary:cloneData(state.analysisSummary||null),
    analysisRows:cloneData(state.analysisRows||[]),
    analysisCsv:String(state.analysisCsv||''),
    timelineKeyword:String(state.timelineKeyword||''),
    timelineTracks:cloneData(state.timelineTracks||[]),
    timelineSummary:cloneData(state.timelineSummary||null)
  };
}
function hydrateShipDbStateFromExported(){
  var payload=window.EXPORTED_SHIP_DB;
  if(!payload || typeof payload!=='object') return false;
  shipDbState.offline=!!payload.offline;
  shipDbState.initialized=true;
  shipDbState.error='';
  shipDbState.loadingSnapshots=false;
  shipDbState.loadingOrders=false;
  shipDbState.loadingAnalysis=false;
  shipDbState.loadingTimeline=false;
  shipDbState.importBusy=false;
  shipDbState.useLegacy=!!payload.useLegacy;
  shipDbState.snapshots=cloneData(payload.snapshots||[]);
  shipDbState.ordersBySnapshot=cloneData(payload.ordersBySnapshot||{});
  shipDbState.snapshotDate=String(payload.snapshotDate||'');
  shipDbState.routeFilter=String(payload.routeFilter||'all');
  shipDbState.delayFilter=String(payload.delayFilter||'all');
  shipDbState.categoryFilter=String(payload.categoryFilter||'all');
  shipDbState.seriesFilter=String(payload.seriesFilter||'all');
  shipDbState.compareFrom=String(payload.compareFrom||'');
  shipDbState.compareTo=String(payload.compareTo||'');
  shipDbState.loadedSnapshotDate=String(payload.loadedSnapshotDate||shipDbState.snapshotDate||'');
  shipDbState.analysisSummary=cloneData(payload.analysisSummary||null);
  shipDbState.analysisRows=cloneData(payload.analysisRows||[]);
  shipDbState.analysisCsv=String(payload.analysisCsv||'');
  shipDbState.timelineKeyword=String(payload.timelineKeyword||'');
  shipDbState.timelineTracks=cloneData(payload.timelineTracks||[]);
  shipDbState.timelineSummary=cloneData(payload.timelineSummary||null);
  shipDbState.allOrders=cloneData(shipDbState.ordersBySnapshot[shipDbState.snapshotDate]||[]);
  return true;
}
function isShipDbOfflineMode(){
  // EXPORTED_SHIP_DB / 演示单文件在 hydrate 前就应视为离线，避免走在线接口 + rerender 递归卡死
  if (shipDbState && shipDbState.offline) return true;
  if (typeof window !== 'undefined') {
    if (window.__SCM_DEMO_SHOWCASE || window.__SCM_OFFLINE_HTML) return true;
    if (window.EXPORTED_SHIP_DB && typeof window.EXPORTED_SHIP_DB === 'object') return true;
  }
  return false;
}
function syncYearBadge() {
  var el = document.getElementById('yearBadge');
  if (!el) return;
  var y = Number(activeYear) || Number(dataYear) || new Date().getFullYear();
  activeYear = y;
  el.textContent = y + '年';
}
function switchMonth(val) {
  activeMonth = parseInt(val, 10);
  // 方案 A：切月不改年，始终跟 dataYear
  activeYear = Number(dataYear) || Number(activeYear) || new Date().getFullYear();
  syncYearBadge();
  showView(activeView);
  if(typeof refreshProcRiskDrawer==='function') refreshProcRiskDrawer();
  if(typeof refreshProcFollowDrawer==='function') refreshProcFollowDrawer();
}
function parseMonthFromText(text){
  var str=String(text==null?'':text);
  var m=str.match(/(?:^|[^0-9])([1-9]|1[0-2])\s*月/);
  return m?parseInt(m[1],10):null;
}
function buildEmptyMonthly(){
  var months=[];
  for(var i=1;i<=12;i++) months.push({month:i,dye:0,actual:0,mix:0,powder:0,logistics:0,sales:0});
  return months;
}
function buildEmptyDeptData(){
  return {
    loaded:false,
    _empty:true,
    fileName:'未加载',
    actualSourceFileName:'',
    planSourceFileName:'',
    actualSourceUpdatedAt:'',
    planSourceUpdatedAt:'',
    monthly:buildEmptyMonthly(),
    daily:[],
    workshops:[],
    regions:[],
    efficiency:{yearlyTarget:0,cumulativeActual:0,monthly:[]},
    monthlyPlan:[],
    seriesInbound:[],
    inventory:[]
  };
}
function getDeptStore(deptKey){
  var dept=store[deptKey]||{};
  if(dept && !dept._empty) return dept;
  return buildEmptyDeptData();
}
function getDeptLabel(deptKey){
  return deptKey==='dept2' ? '制造二部' : '制造一部';
}
function deriveWorkshopMetaFromPlan(deptData, workshop, month){
  var targetMonth = month || activeMonth;
  var wid=String(workshop && workshop.id || '').trim();
  var plans=(deptData && deptData.monthlyPlan || []).filter(function(p){
    var matchesWorkshop = String(p && p.workshop || '').trim().replace(/工段/g,'').trim()===wid;
    return matchesWorkshop && planRowMatchesViewMonth(p, deptData, targetMonth);
  });
  if(!plans.length) return { categories:(workshop&&workshop.categories)||[], details:(workshop&&workshop.details)||[], products:(workshop&&workshop.products)||[] };
  var categoryList=[];
  var detailMap={};
  var productList=[]; // 保存产品详情
  var planCutoffDay = resolveMonthlyPlanCutoffDay(targetMonth, deptData);
  plans.forEach(function(p){
    var cat=String((p && (p.category||p.category1)) || '').trim() || String((p && p.code) || '').trim() || '未分类';
    if(categoryList.indexOf(cat)<0) categoryList.push(cat);
    if(!detailMap[cat]) detailMap[cat]={ category:cat, planned:0, actual:0, sap:0, actualUsed:0, deviation:0 };
    var planTon = resolveMonthlyPlanDecomposedTon(p, planCutoffDay);
    detailMap[cat].planned += planTon;
    detailMap[cat].actual += Number(p.completed)||0;
    detailMap[cat].actualUsed += Number(p.completed)||0;
    // 添加产品详情
    productList.push({
      code: p.code,
      category: cat,
      planned: planTon,
      actual: Number(p.completed)||0,
      monthPlan: Number(p.monthPlan)||0
    });
  });
  var details=Object.values(detailMap);
  var totalActual=details.reduce(function(s,d){ return s + (Number(d.actual)||0); }, 0);
  var totalPlanned=details.reduce(function(s,d){ return s + (Number(d.planned)||0); }, 0);
  var workshopSap=Number(workshop && workshop.sap)||0;
  // SAP 没有值时保持 0，禁止用 OA 实际入库伪装成 SAP
  details.forEach(function(d){
    var weight = totalActual>0 ? (d.actual/totalActual) : (totalPlanned>0 ? d.planned/totalPlanned : 0);
    d.sap = workshopSap>0 ? Math.round(workshopSap * weight * 100) / 100 : 0;
    d.planned = Math.round(d.planned * 100) / 100;
    d.actual = Math.round(d.actual * 100) / 100;
    d.actualUsed = Math.round(d.actualUsed * 100) / 100;
    var used = d.sap>0 ? d.sap : d.actualUsed;
    d.deviation = Math.round((used - d.planned) * 100) / 100;
  });
  // 为产品明细也计算 SAP 分摊
  var productsTotalActual=productList.reduce(function(s,p){ return s + (Number(p.actual)||0); }, 0);
  var productsTotalPlanned=productList.reduce(function(s,p){ return s + (Number(p.planned)||0); }, 0);
  productList.forEach(function(p){
    var weight = productsTotalActual>0 ? (p.actual/productsTotalActual) : (productsTotalPlanned>0 ? p.planned/productsTotalPlanned : 0);
    p.sap = workshopSap>0 ? Math.round(workshopSap * weight * 100) / 100 : 0;
    p.planned = Math.round(p.planned * 100) / 100;
    p.actual = Math.round(p.actual * 100) / 100;
    var used = p.sap>0 ? p.sap : p.actual;
    p.deviation = Math.round((used - p.planned) * 100) / 100;
    p.rate = p.planned>0 ? Math.round(used/p.planned*1000)/10 : 0;
  });
  details.sort(function(a,b){ return (b.planned||0) - (a.planned||0); });
  productList.sort(function(a,b){ return (b.planned||0) - (a.planned||0); });
  return { categories:categoryList, details:details, products:productList };
}
function getRegionRows(deptKey, deptData, withDeptPrefix, month, workshopsRows){
  var targetMonth = month || activeMonth;
  var areaMap={};
  var hasMonthPlans = false;
  var planCutoffDay = resolveMonthlyPlanCutoffDay(targetMonth, deptData);
  (deptData.monthlyPlan||[]).forEach(function(p){
    if(!planRowMatchesViewMonth(p, deptData, targetMonth)) return;
    hasMonthPlans = true;
    var area=String(p.area||'未分区').trim()||'未分区';
    if(!areaMap[area]) areaMap[area]={dept:deptKey,deptLabel:getDeptLabel(deptKey),name:area,label:(withDeptPrefix?getDeptLabel(deptKey)+' - ':'')+area,plan:0,actual:0,sap:0,diff:0};
    areaMap[area].plan += resolveMonthlyPlanDecomposedTon(p, planCutoffDay);
  });
  var wsAreaMap={};
  (workshopsRows||deptData.workshops||[]).forEach(function(w){
    var area=String(w.zone||'未分区').trim()||'未分区';
    if(!wsAreaMap[area]) wsAreaMap[area]={actual:0,sap:0,hasSap:false,fromMerge:!!workshopsRows};
    // 合并层工段已把无计划入库从达成口径拆出；区域完成率用有计划部分
    var oa=(w.actualOnPlan != null && workshopsRows) ? (Number(w.actualOnPlan)||0) : (Number(w.actual)||0);
    var sapVal=(w.sapOnPlan != null && workshopsRows) ? Number(w.sapOnPlan) : Number(w.sap);
    wsAreaMap[area].actual += oa;
    if(!isNaN(sapVal)){
      wsAreaMap[area].sap += sapVal;
      if(Math.abs(sapVal)>0) wsAreaMap[area].hasSap = true;
    }
  });
  var monthSap = Number(((deptData.monthly||[])[targetMonth-1]||{}).dye)||0;
  var regionMap={};
  function ensureRegion(name){
    var areaName=String(name||'未分区').trim()||'未分区';
    if(!regionMap[areaName]){
      regionMap[areaName]=areaMap[areaName]
        ? cloneData(areaMap[areaName])
        : {dept:deptKey,deptLabel:getDeptLabel(deptKey),name:areaName,label:(withDeptPrefix?getDeptLabel(deptKey)+' - ':'')+areaName,plan:0,actual:0,sap:0,diff:0};
    }
    return regionMap[areaName];
  }
  Object.keys(areaMap).forEach(function(area){
    ensureRegion(area);
  });
  // regions 是当前快照数据，不带 month。只允许在当前实时月份兜底，避免历史月份被当前快照串月污染。
  var liveMonth = getDeptPlanMonth(deptData) || currentMonth;
  var allowRegionSnapshotFallback = targetMonth === liveMonth || targetMonth === currentMonth;
  if(allowRegionSnapshotFallback && !workshopsRows){
    (deptData.regions||[]).forEach(function(r){
      var region=ensureRegion(r && r.name);
      var plan=Number(r && r.plan)||0;
      var actual=Number(r && r.actual)||0;
      var sap=Number(r && r.sap)||0;
      if(plan!==0) region.plan = plan;
      if(actual!==0) region.actual = actual;
      if(sap!==0) region.sap = sap;
    });
  }
  var areaRows = Object.values(regionMap);
  // 确保合并层工段区域也进入区域表（含未分配）
  Object.keys(wsAreaMap).forEach(function(area){
    ensureRegion(area);
  });
  areaRows = Object.values(regionMap);
  areaRows.forEach(function(r){
    var wsArea=wsAreaMap[r.name];
    if(wsArea){
      // 有合并层工段时：区域 SAP/OA 直接用工段产品汇总，避免旧 regions 快照覆盖
      if(workshopsRows){
        r.actual = wsArea.actual;
        r.sap = wsArea.sap;
      } else {
        if((Number(r.actual)||0)===0 && wsArea.actual>0) r.actual = wsArea.actual;
        if((Number(r.sap)||0)===0){
          if(wsArea.hasSap) r.sap = wsArea.sap;
          else if(areaRows.length===1 && monthSap>0) r.sap = monthSap;
        }
      }
    }else if(areaRows.length===1 && monthSap>0){
      if((Number(r.sap)||0)===0) r.sap = monthSap;
    }
  });
  return areaRows.map(function(r){
    r.plan=round2(r.plan);
    r.actual=round2(r.actual);
    r.sap=round2(r.sap);
    r.diff=round2(r.sap-r.plan); // 偏差优先 SAP - 计划
    return r;
  }).filter(function(r){
    // 过滤无数据的空区域行（如制造二部模板里的 A/B/C 区占位）
    return (Number(r.plan)||0)!==0 || (Number(r.actual)||0)!==0 || (Number(r.sap)||0)!==0;
  });
}
/** 制造二部 6401：无手工计划分解量时的入库，不计入计划完成率汇总（生产监控明细仍展示） */
function getOffPlan6401Exclusion(deptKey, month){
  month = Number(month) || 0;
  if (!month || deptKey !== 'dept2') return { sap: 0, oa: 0, byZone: {} };
  var deptData = getDeptStore('dept2');
  if (!deptData) return { sap: 0, oa: 0, byZone: {} };
  var sap = 0, oa = 0, byZone = {};
  (buildMergedWorkshopProducts(deptData, month) || []).forEach(function(p){
    if (normalizeProductSeriesKey(p.category) !== '6401') return;
    if ((Number(p.planned) || 0) > 0.0001) return;
    var z = String(p.zone || '制造二部').trim() || '制造二部';
    var ps = Number(p.sap) || 0;
    var pa = Number(p.actual) || 0;
    sap += ps;
    oa += pa;
    if (!byZone[z]) byZone[z] = { sap: 0, oa: 0 };
    byZone[z].sap += ps;
    byZone[z].oa += pa;
  });
  Object.keys(byZone).forEach(function(z){
    byZone[z].sap = round2(byZone[z].sap);
    byZone[z].oa = round2(byZone[z].oa);
  });
  return { sap: round2(sap), oa: round2(oa), byZone: byZone };
}
function getDeptPlanSummary(deptKey, month){
  var deptData=getDeptStore(deptKey);
  var monthEntry=(deptData.monthly||[])[month-1] || {dye:0,actual:0};
  var plans=deptData.monthlyPlan||[];
  var monthPlans=plans.filter(function(p){
    return planRowMatchesViewMonth(p, deptData, month);
  });
  var monthWorkshops=buildWorkshopsForMonth(deptData, month, deptKey);
  var regions=getRegionRows(deptKey, deptData, false, month, monthWorkshops);
  var monthPlan=round2(monthPlans.reduce(function(s,x){return s+(Number(x.monthPlan)||0);},0));
  var planCutoffDay = resolveMonthlyPlanCutoffDay(month, deptData);
  var decomposed=round2(monthPlans.reduce(function(s,x){return s+resolveMonthlyPlanDecomposedTon(x, planCutoffDay);},0));
  var completed=round2(monthPlans.reduce(function(s,x){return s+(Number(x.completed)||0);},0));
  var sapActual=round2(Number(monthEntry.dye)||0);
  var oaActual=round2(Number(monthEntry.actual)||0);
  // 月度表已有该月行时（含 actual/dye=0），禁止再用 regions/工段快照兜底，避免 11 月串上 10 月 OA
  var hasMonthlyRow = !!(deptData.monthly || [])[month - 1];
  if(monthPlan<=0 && regions.length>0){
    monthPlan=round2(regions.reduce(function(s,r){ return s + (Number(r.plan)||0); },0));
  }
  if(!hasMonthlyRow && sapActual<=0 && regions.length>0){
    sapActual=round2(regions.reduce(function(s,r){ return s + (Number(r.sap)||0); },0));
  }
  if(!hasMonthlyRow && oaActual<=0 && regions.length>0){
    oaActual=round2(regions.reduce(function(s,r){ return s + (Number(r.actual)||0); },0));
  }
  // 月度染颜料完成率仍只剔二部 6401 无计划（表内经常已经不含，探测后不减第二次）。
  // 工段/区域达成率按 sapOnPlan，所有无计划入库都不进分子；区域行不再减第二次。
  var offPlan6401 = getOffPlan6401Exclusion(deptKey, month);
  if ((offPlan6401.sap || 0) > 0 || (offPlan6401.oa || 0) > 0) {
    var excludeSapFromMonthly = Number(offPlan6401.sap) || 0;
    var excludeOaFromMonthly = Number(offPlan6401.oa) || 0;
    if (excludeSapFromMonthly > 0.0001 || excludeOaFromMonthly > 0.0001) {
      var mergedForOff = buildMergedWorkshopProducts(deptData, month) || [];
      var sapInclOff = round2(mergedForOff.reduce(function(s, p){ return s + (Number(p.sap) || 0); }, 0));
      var oaInclOff = round2(mergedForOff.reduce(function(s, p){ return s + (Number(p.actual) || 0); }, 0));
      if (excludeSapFromMonthly > 0.0001 && sapInclOff > 0.01) {
        var sapExclOff = round2(Math.max(0, sapInclOff - excludeSapFromMonthly));
        // 月度 dye 更接近「已剔除」口径 → Excel 已扣过，勿对 monthly 再减
        if (Math.abs(sapActual - sapExclOff) + 0.05 < Math.abs(sapActual - sapInclOff)) {
          excludeSapFromMonthly = 0;
          offPlan6401 = Object.assign({}, offPlan6401, { sapAlreadyExcludedFromMonthly: true });
        }
      }
      if (excludeOaFromMonthly > 0.0001 && oaInclOff > 0.01) {
        var oaExclOff = round2(Math.max(0, oaInclOff - excludeOaFromMonthly));
        if (Math.abs(oaActual - oaExclOff) + 0.05 < Math.abs(oaActual - oaInclOff)) {
          excludeOaFromMonthly = 0;
          offPlan6401 = Object.assign({}, offPlan6401, { oaAlreadyExcludedFromMonthly: true });
        }
      }
    }
    sapActual = round2(Math.max(0, sapActual - excludeSapFromMonthly));
    oaActual = round2(Math.max(0, oaActual - excludeOaFromMonthly));
    // 合并层区域 SAP 已是 sapOnPlan，这里再减会把无计划入库扣两次
    var regionAlreadyExcludesOffPlan = (monthWorkshops || []).some(function(w){ return w && w.sapOnPlan != null; });
    if (regions && regions.length && !regionAlreadyExcludesOffPlan) {
      regions = regions.map(function(r){
        var o = offPlan6401.byZone && offPlan6401.byZone[r.name];
        if (!o && regions.length === 1) o = { sap: offPlan6401.sap, oa: offPlan6401.oa };
        if (!o) return r;
        var next = Object.assign({}, r);
        next.sap = round2(Math.max(0, (Number(next.sap) || 0) - (o.sap || 0)));
        next.actual = round2(Math.max(0, (Number(next.actual) || 0) - (o.oa || 0)));
        next.diff = round2(next.sap - (Number(next.plan) || 0));
        return next;
      }).filter(function(r){
        return (Number(r.plan)||0)!==0 || (Number(r.actual)||0)!==0 || (Number(r.sap)||0)!==0;
      });
    }
  }
  if(completed<=0 && oaActual>0 && monthPlans.length===0){
    completed=oaActual;
  }
  return {
    deptKey:deptKey,
    label:getDeptLabel(deptKey),
    month:month,
    monthPlan:monthPlan,
    decomposed:decomposed,
    completed:completed,
    sapActual:sapActual,
    oaActual:oaActual,
    sapRate:monthPlan>0?sapActual/monthPlan:0,
    oaRate:monthPlan>0?oaActual/monthPlan:0,
    completedRate:monthPlan>0?completed/monthPlan:0,
    regions:regions,
    plans:monthPlans,
    offPlan6401: offPlan6401
  };
}
function getVisiblePlanSummaries(month){
  var deptKeys=activeDept==='all' ? ['dept1','dept2'] : [activeDept];
  return deptKeys.map(function(key){ return getDeptPlanSummary(key, month); }).filter(function(summary){
    return summary.monthPlan>0 || summary.sapActual>0 || summary.oaActual>0 || summary.plans.length>0 || summary.regions.length>0;
  });
}
function getActivePlanSummary(month){
  var list=getVisiblePlanSummaries(month);
  return list.reduce(function(acc, item){
    acc.monthPlan += item.monthPlan||0;
    acc.decomposed += item.decomposed||0;
    acc.completed += item.completed||0;
    acc.sapActual += item.sapActual||0;
    acc.oaActual += item.oaActual||0;
    return acc;
  }, {monthPlan:0,decomposed:0,completed:0,sapActual:0,oaActual:0,sapRate:0,oaRate:0,completedRate:0,list:list});
}
function getActiveData() {
  var dept1=getDeptStore('dept1');
  var dept2=getDeptStore('dept2');
  if (activeDept === 'all') {
    var mergedRegions = getRegionRows('dept1', dept1, true, activeMonth).concat(getRegionRows('dept2', dept2, true, activeMonth));
    var mergedDaily = (typeof mergeDailyByDate === 'function')
      ? mergeDailyByDate((dept1.daily || []).concat(dept2.daily || []))
      : (dept1.daily || []).concat(dept2.daily || []);
    // 合计累计按合并后的日行重算（避免 concat 双行）
    var cumA = 0, cumP = 0, prevM = 0;
    mergedDaily = mergedDaily.map(function(row){
      var mon = (typeof serialToMonth === 'function') ? serialToMonth(row.date) : 0;
      if (mon !== prevM) { cumA = 0; cumP = 0; prevM = mon; }
      cumA += Number(row.actualIn) || 0;
      cumP += Number(row.planIn) || 0;
      return Object.assign({}, row, {
        cumActual: Math.round(cumA * 100) / 100,
        cumPlan: Math.round(cumP * 100) / 100,
        diff: Math.round(((Number(row.actualIn) || 0) - (Number(row.planIn) || 0)) * 100) / 100
      });
    });
    return {
      monthly: (dept1.monthly || buildEmptyMonthly()).map(function(m, i) {
        var d2 = (dept2.monthly || [])[i] || {};
        return { month: m.month, dye: (m.dye||0)+(d2.dye||0), actual: (m.actual||0)+(d2.actual||0), mix: (m.mix||0)+(d2.mix||0), powder: (m.powder||0)+(d2.powder||0), logistics: (m.logistics||0)+(d2.logistics||0), sales: (m.sales||0)+(d2.sales||0) };
      }),
      daily: mergedDaily,
      workshops: (dept1.workshops || []).concat(dept2.workshops || []),
      regions: mergedRegions,
      efficiency: dept1.efficiency || {},
      monthlyPlan: (dept1.monthlyPlan || []).concat(dept2.monthlyPlan || []),
      inventory: (dept1.inventory || []).concat(dept2.inventory || [])
    };
  }
  if (activeDept === 'dept2') {
    return dept2;
  }
  return dept1;
}
/** 组织切换条：只放在真正吃组织口径的页面内，不再用顶栏全局切换 */
function buildPageDeptSwitchHtml(opts){
  opts = opts || {};
  var mode = opts.mode || 'global'; // global→activeDept；production→activeProdDept
  var cur = mode === 'production'
    ? ((typeof activeProdDept !== 'undefined' && activeProdDept) ? activeProdDept : 'all')
    : ((typeof activeDept !== 'undefined' && activeDept) ? activeDept : 'dept1');
  var onchange = mode === 'production' ? 'switchProdDept(this.value)' : 'switchDept(this.value)';
  var name = mode === 'production' ? 'pageProdDeptSwitch' : 'pageDeptSwitch';
  var title = opts.title || '组织';
  var tip = opts.tip || '仅本页生效';
  var h = '<div class="page-dept-switch" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 12px;font-size:12px">';
  h += '<span style="color:var(--text-dim)">'+title+'</span>';
  [
    { v:'dept1', l:'制造一部' },
    { v:'dept2', l:'制造二部' },
    { v:'all', l:'合计' }
  ].forEach(function(opt){
    var on = cur === opt.v;
    h += '<label style="cursor:pointer;display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border-radius:4px;border:1px solid var(--border);background:'+(on?'var(--primary)':'var(--surface)')+';color:'+(on?'#fff':'var(--text)')+';font-size:11px">';
    h += '<input type="radio" name="'+name+'" value="'+opt.v+'" '+(on?'checked':'')+' onchange="'+onchange+'" style="display:none">'+opt.l;
    h += '</label>';
  });
  h += '<span style="font-size:11px;color:var(--text-muted)">'+tip+'</span>';
  h += '</div>';
  return h;
}
function switchProdDept(val){
  activeProdDept = (val === 'dept1' || val === 'dept2') ? val : 'all';
  if (typeof renderProduction === 'function') renderProduction();
}
function syncPageDeptSwitchUI(){
  var cur = (typeof activeDept !== 'undefined' && activeDept) ? activeDept : 'dept1';
  var label = cur === 'dept1' ? '制造一部' : cur === 'dept2' ? '制造二部' : '合计';
  var b = document.getElementById('dateBadge');
  // 顶栏徽章仅作弱提示；真正切换在页面内
  if (b) {
    var deptViews = { dashboard:1, efficiency:1, variance:1, plan6:1 };
    if (deptViews[typeof activeView !== 'undefined' ? activeView : '']) {
      b.style.display = '';
      b.textContent = label;
    } else {
      b.style.display = 'none';
    }
  }
  var topSel = document.getElementById('deptSelect');
  if (topSel) {
    topSel.value = cur;
    topSel.style.display = 'none';
  }
}
function switchDept(val) {
  activeDept = val;
  syncPageDeptSwitchUI();
  showView(activeView);
}
