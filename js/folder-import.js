// ============================================================
// AUTO IMPORT FOLDER (memory cache + IndexedDB persistence)
// ============================================================
var cachedDirHandles = {};
function getDirDB() {
  return new Promise(function(resolve, reject) {
    var req = indexedDB.open('SCMDirHandles', 1);
    req.onupgradeneeded = function(e) {
      if (!e.target.result.objectStoreNames.contains('handles')) {
        e.target.result.createObjectStore('handles');
      }
    };
    req.onsuccess = function(e) { resolve(e.target.result); };
    req.onerror = function(e) { reject(e.target.error); };
  });
}
function getImportFolderStore(){
  if(!store.settings) store.settings = {};
  if(!store.settings.importFolders) store.settings.importFolders = {};
  return store.settings.importFolders;
}
function rememberImportFolderLabel(key, handle){
  var folders = getImportFolderStore();
  folders[key] = handle && handle.name ? handle.name : '已选择';
  saveStore();
}
function getSourceHandleKey(sourceKey){
  return sourceKey || 'dataSourceDir';
}
async function loadDirHandle(sourceKey) {
  try {
    var db = await getDirDB();
    return await new Promise(function(resolve, reject) {
      var tx = db.transaction('handles', 'readonly');
      var get = tx.objectStore('handles').get(getSourceHandleKey(sourceKey));
      get.onsuccess = function() { db.close(); resolve(get.result); };
      get.onerror = function() { db.close(); reject(get.error); };
    });
  } catch(e) { return null; }
}
async function saveDirHandle(handle, sourceKey) {
  try {
    var db = await getDirDB();
    var tx = db.transaction('handles', 'readwrite');
    tx.objectStore('handles').put(handle, getSourceHandleKey(sourceKey));
    await new Promise(function(resolve) { tx.oncomplete = resolve; });
    db.close();
  } catch(e) { console.error('Save dir handle failed:', e); }
}
async function clearDirHandle(sourceKey) {
  delete cachedDirHandles[getSourceHandleKey(sourceKey)];
  try {
    var db = await getDirDB();
    var tx = db.transaction('handles', 'readwrite');
    tx.objectStore('handles').delete(getSourceHandleKey(sourceKey));
    await new Promise(function(resolve) { tx.oncomplete = resolve; });
    db.close();
  } catch(e) { console.error('Clear dir handle failed:', e); }
}
async function ensureDirHandleChain(handle, verifyChain){
  if(!handle) return false;
  if(!(verifyChain || []).length) return true;
  var current = handle;
  for(var i = 0; i < verifyChain.length; i++){
    current = await current.getDirectoryHandle(verifyChain[i]);
  }
  return true;
}
async function getDirHandle(forcePick, sourceKey, verifyChain) {
  if (forcePick) {
    await clearDirHandle(sourceKey);
  }
  var cacheKey = getSourceHandleKey(sourceKey);
  if (cachedDirHandles[cacheKey]) {
    try {
      await ensureDirHandleChain(cachedDirHandles[cacheKey], verifyChain || []);
      return cachedDirHandles[cacheKey];
    } catch(e) { delete cachedDirHandles[cacheKey]; }
  }
  var stored = await loadDirHandle(sourceKey);
  if (stored) {
    var opts = { mode: 'read' };
    try {
      if (await stored.queryPermission(opts) !== 'granted') {
        await stored.requestPermission(opts);
      }
      if (await stored.queryPermission(opts) === 'granted') {
        await ensureDirHandleChain(stored, verifyChain || []);
        cachedDirHandles[cacheKey] = stored;
        return stored;
      }
    } catch(e) {}
  }
  var handle = await window.showDirectoryPicker({ mode: 'read' });
  cachedDirHandles[cacheKey] = handle;
  saveDirHandle(handle, sourceKey);
  return handle;
}
function getSourceFolderConfig(targetKey){
  var map = {
    dept1: { sourceKey:'source:dept1', label:'制造一部 — 生产中心运营看板', prefix:'生产中心运营看板', exclude:'制造二部', autoSub:true },
    dept2: { sourceKey:'source:dept2', label:'制造二部 — 生产中心运营看板', prefix:'生产中心运营看板-制造二部', autoSub:true },
    dept1Exception: { sourceKey:'source:dept1Exception', label:'制造一部 — 手工补充（OA+异常）', prefix:'生产中心运营看板', exclude:'制造二部', manualOnly:true },
    dept2Exception: { sourceKey:'source:dept2Exception', label:'制造二部 — 手工补充（OA+异常）', prefix:'生产中心运营看板-制造二部', manualOnly:true },
    inv: { sourceKey:'source:inv', label:'库存报表', match:/库存报表/i, autoSub:true },
    sc: { sourceKey:'source:sc', label:'供应链效率月看板', prefix:'事业部供应链各环节效率数据月看板' },
    shipSample: { sourceKey:'source:shipSample', label:'船样订单表', prefix:'船样' },
    rawStock: { sourceKey:'source:rawStock', label:'原料库存明细', match:/^(原料(?!安全库存|采购计划)|YUANLIAO_Z100).*\.xlsx$/i, excludePattern:/(原料采购计划|库存报表|安全库存)/i },
    rawPlan: { sourceKey:'source:rawPlan', label:'原料采购计划', match:/原料采购计划/i },
    rawSafeStock: { sourceKey:'source:rawSafeStock', label:'原料安全库存约束', match:/原料安全库存/i }
  };
  return map[targetKey] || null;
}
async function pickBestFile(scanDirs, target){
  function extractRank(name){
    if (typeof extractDateRankFromName === 'function') return extractDateRankFromName(name) || 0;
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
  }
  var best = null, bestTime = 0, bestRank = 0;
  for (var di = 0; di < scanDirs.length; di++) {
    var scanDir = scanDirs[di];
    if (!scanDir) continue;
    for await (var pair of scanDir.entries()) {
      var name = pair[0], handle = pair[1];
      if (name && name.startsWith('~$')) continue;
      if (handle.kind !== 'file' || !name.match(/\.xlsx?$/i)) continue;
      if (target.match ? !target.match.test(name) : !name.startsWith(target.prefix)) continue;
      if (target.exclude && name.includes(target.exclude)) continue;
      if (target.excludePattern && target.excludePattern.test(name)) continue;
      if (target.manualOnly && isAutoLikeFileName(name)) continue;
      var f = await handle.getFile();
      var rank = extractRank(name);
      if (rank && rank > bestRank) { bestRank = rank; best = f; bestTime = f.lastModified; continue; }
      if (rank && rank === bestRank && f.lastModified > bestTime) { best = f; bestTime = f.lastModified; continue; }
      if (!bestRank && f.lastModified > bestTime) { bestTime = f.lastModified; best = f; }
    }
  }
  return best;
}
function processRecognizedSourceFile(targetKey, file){
  if(targetKey === 'dept1') return processProdFile(file, 'dept1');
  if(targetKey === 'dept2') return processProdFile(file, 'dept2');
  if(targetKey === 'dept1Exception') return processProdExceptionFile(file, 'dept1');
  if(targetKey === 'dept2Exception') return processProdExceptionFile(file, 'dept2');
  if(targetKey === 'inv') return processInvFile(file);
  if(targetKey === 'sc') return processSCFile(file);
  if(targetKey === 'shipSample') return processShipSampleFile(file);
  if(targetKey === 'rawStock' || targetKey === 'rawPlan' || targetKey === 'rawSafeStock') return processRawMaterialFile(file, targetKey);
}
async function scanSingleSourceFolder(targetKey, forcePick){
  var cfg = getSourceFolderConfig(targetKey);
  if(!cfg) throw new Error('未配置该数据源');
  var status = document.getElementById('fileStatus');
  status.textContent = forcePick ? ('请选择 ' + cfg.label + ' 文件夹...') : ('正在识别 ' + cfg.label + ' ...');
  var dirHandle = await getDirHandle(!!forcePick, cfg.sourceKey);
  rememberImportFolderLabel(targetKey, dirHandle);
  var scanDirs = [dirHandle];
  if (cfg.autoSub) {
    try {
      scanDirs.push(await dirHandle.getDirectoryHandle('auto'));
    } catch(e) {}
  }
  var best = await pickBestFile(scanDirs, cfg);
  if(!best){
    status.textContent = cfg.label + ' 未找到匹配文件';
    throw new Error('未找到匹配文件');
  }
  beginImportBatch(1);
  processRecognizedSourceFile(targetKey, best);
  status.textContent = '已识别: ' + cfg.label + '（' + (best.name || '') + '）';
  setTimeout(function(){ status.textContent = '供应链数据已就绪'; renderImport(); }, 1200);
  return best;
}
async function pickSourceFolder(targetKey){
  if (!canUseDirectoryPicker()) {
    try {
      await importLatestFromServer(targetKey);
    } catch(e) {
      console.error(e);
      alert((getSourceFolderConfig(targetKey) || {}).label + '识别失败: ' + ((e && e.message) || e));
    }
    return;
  }
  try {
    await scanSingleSourceFolder(targetKey, true);
  } catch(e) {
    if(e && e.name !== 'AbortError'){
      console.error(e);
    }
  }
}
async function recognizeSourceFolder(targetKey){
  if (!canUseDirectoryPicker()) {
    try {
      await importLatestFromServer(targetKey);
    } catch(e) {
      console.error(e);
      alert((getSourceFolderConfig(targetKey) || {}).label + '识别失败: ' + ((e && e.message) || e));
    }
    return;
  }
  try {
    await scanSingleSourceFolder(targetKey, false);
  } catch(e) {
    if(e && e.name !== 'AbortError'){
      console.error(e);
      alert((getSourceFolderConfig(targetKey) || {}).label + '识别失败: ' + e.message);
    }
  }
}
async function scanFolder(dirHandle) {
  var found = { dept1: null, dept2: null, inv: null, sc: null, dept1Exception: null, dept2Exception: null, shipSample: null, rawStock: null, rawPlan: null, rawSafeStock: null };
  var targets = [
    { key: 'dept1', dir: '制造一部', prefix: '生产中心运营看板', exclude: '制造二部', autoSub: true },
    { key: 'dept2', dir: '制造二部', prefix: '生产中心运营看板-制造二部', autoSub: true },
    { key: 'dept1Exception', dirChain: ['手工补充', '制造一部'], prefix: '生产中心运营看板', exclude: '制造二部', manualOnly: true },
    { key: 'dept2Exception', dirChain: ['手工补充', '制造二部'], prefix: '生产中心运营看板-制造二部', manualOnly: true },
    { key: 'inv',   dir: '制造一部', prefix: '26年库存报表', autoSub: true },
    { key: 'sc',    dir: '物流',     prefix: '事业部供应链各环节效率数据月看板' },
    { key: 'shipSample', dir: 'SAP导出', prefix: '船样' },
    { key: 'rawStock', dir: '采购数据', match: /^(原料(?!安全库存|采购计划)|YUANLIAO_Z100).*\.xlsx$/i, excludePattern: /(原料采购计划|库存报表|安全库存)/i },
    { key: 'rawPlan', dir: '采购数据', match: /原料采购计划/i },
    { key: 'rawSafeStock', dir: '采购数据', match: /原料安全库存/i }
  ];
  for (var t of targets) {
    try {
      var sub = dirHandle;
      var chain = t.dirChain || [t.dir];
      for (var ci = 0; ci < chain.length; ci++) {
        sub = await sub.getDirectoryHandle(chain[ci]);
      }
      var scanDirs = [sub];
      if (t.autoSub) {
        try {
          var autoDir = await sub.getDirectoryHandle('auto');
          scanDirs.push(autoDir);
        } catch(e) {}
      }
      var best = await pickBestFile(scanDirs, t);
      found[t.key] = best;
    } catch(e) {}
  }
  return applyFoundSourceFiles(found);
}
function canUseDirectoryPicker() {
  return typeof window.showDirectoryPicker === 'function';
}
function applyFoundSourceFiles(found) {
  found = found || {};
  var loaded = [];
  var status = document.getElementById('fileStatus');
  function shouldImportManualException(file, deptKey) {
    if (!file) return false;
    var gate = typeof resolveManualSupplementGateMonth === 'function'
      ? resolveManualSupplementGateMonth((store && store[deptKey]) || null)
      : ((new Date()).getMonth() + 1);
    var month = typeof parseMonthFromFileName === 'function' ? (parseMonthFromFileName(file.name) || 0) : 0;
    if (month > 0 && gate > 0 && month < gate) {
      loaded.push((deptKey === 'dept1' ? '一部' : '二部') + '手工补充已跳过(仍为' + month + '月)');
      return false;
    }
    return true;
  }
  var importDept1Exception = !!(found.dept1Exception && shouldImportManualException(found.dept1Exception, 'dept1'));
  var importDept2Exception = !!(found.dept2Exception && shouldImportManualException(found.dept2Exception, 'dept2'));
  var jobCount = 0;
  if (found.dept1) jobCount++;
  if (found.dept2) jobCount++;
  if (importDept1Exception) jobCount++;
  if (importDept2Exception) jobCount++;
  if (found.inv) jobCount++;
  if (found.sc) jobCount++;
  if (found.shipSample) jobCount++;
  if (found.rawStock) jobCount++;
  if (found.rawPlan) jobCount++;
  if (found.rawSafeStock) jobCount++;
  if (jobCount) beginImportBatch(jobCount);
  if (found.dept1) { processProdFile(found.dept1, 'dept1'); loaded.push('制造一部(' + (found.dept1.name||'') + ')'); }
  if (found.dept2) { processProdFile(found.dept2, 'dept2'); loaded.push('制造二部(' + (found.dept2.name||'') + ')'); }
  if (importDept1Exception) {
    processProdExceptionFile(found.dept1Exception, 'dept1');
    loaded.push('一部手工补充(' + (found.dept1Exception.name||'') + ')');
  }
  if (importDept2Exception) {
    processProdExceptionFile(found.dept2Exception, 'dept2');
    loaded.push('二部手工补充(' + (found.dept2Exception.name||'') + ')');
  }
  if (found.inv)   { processInvFile(found.inv); loaded.push('库存报表(' + (found.inv.name||'') + ')'); }
  if (found.sc)    { processSCFile(found.sc); loaded.push('供应链(' + (found.sc.name||'') + ')'); }
  if (found.shipSample) { processShipSampleFile(found.shipSample); loaded.push('船样(' + (found.shipSample.name||'') + ')'); }
  if (found.rawStock) { processRawMaterialFile(found.rawStock, 'rawStock'); loaded.push('原料库存明细(' + (found.rawStock.name||'') + ')'); }
  if (found.rawPlan) { processRawMaterialFile(found.rawPlan, 'rawPlan'); loaded.push('原料采购计划(' + (found.rawPlan.name||'') + ')'); }
  if (found.rawSafeStock) { processRawMaterialFile(found.rawSafeStock, 'rawSafeStock'); loaded.push('原料安全库存(' + (found.rawSafeStock.name||'') + ')'); }
  if (loaded.length > 0) {
    if (status) status.textContent = '已加载: ' + loaded.join(', ');
    if (typeof schedulePublishSharedStore === 'function') {
      schedulePublishSharedStore();
      setTimeout(function() { schedulePublishSharedStore(); }, 6000);
    }
    setTimeout(function() { if (status) status.textContent = '供应链数据已就绪'; if (typeof renderImport === 'function' && activeView === 'import') renderImport(); }, 1500);
  } else if (status) {
    status.textContent = '未找到匹配文件，请确认选择了正确的数据源文件夹';
  }
  return loaded.length > 0;
}
async function fetchDatasourceAsFile(item) {
  var res = await fetch('/api/datasource-file?rel=' + encodeURIComponent(item.rel), { cache: 'no-store' });
  if (!res.ok) throw new Error('下载失败: ' + (item.name || item.rel));
  var blob = await res.blob();
  return new File([blob], item.name, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    lastModified: Number(item.mtime) || Date.now()
  });
}
async function importLatestFromServer(targetKey) {
  var status = document.getElementById('fileStatus');
  if (status) status.textContent = targetKey ? '正在从服务器识别最新文件...' : '正在从服务器扫描 1.数据源 ...';
  var url = '/api/datasource-latest' + (targetKey ? ('?key=' + encodeURIComponent(targetKey)) : '');
  var res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error('服务器扫描失败');
  var data = await res.json();
  var items = (data && data.files) || [];
  if (!items.length) {
    if (status) status.textContent = '服务器 1.数据源 未找到匹配文件';
    throw new Error('未找到匹配文件');
  }
  var found = {};
  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    if (status) status.textContent = '正在下载 ' + (item.name || '') + ' ...';
    found[item.key] = await fetchDatasourceAsFile(item);
    rememberImportFolderLabel(item.key, { name: '服务器 1.数据源' });
  }
  rememberImportFolderLabel('dataSourceDir', { name: '服务器 1.数据源' });
  applyFoundSourceFiles(found);
}
async function autoImportFolder(forcePick) {
  var cloud = window.__SCM_CLOUDBASE__;
  if (cloud === true || (cloud && cloud.readOnly)) {
    alert('云端为只读看板。请在本机导出/生成 data.js 后运行「部署云端数据」。');
    return;
  }
  var status = document.getElementById('fileStatus');
  if (!canUseDirectoryPicker()) {
    if (status) status.textContent = '正在从服务器扫描 1.数据源 ...';
    try {
      await importLatestFromServer();
    } catch (e) {
      console.error(e);
      if (status) status.textContent = '扫描失败: ' + ((e && e.message) || e);
      alert('无法从服务器读取 1.数据源：' + ((e && e.message) || e));
    }
    return;
  }
  if (status) status.textContent = forcePick ? '请选择新的数据源文件夹...' : '正在扫描文件夹...';
  try {
    var dirHandle = await getDirHandle(!!forcePick, 'dataSourceDir', ['制造一部']);
    await scanFolder(dirHandle);
  } catch(e) {
    if (e.name !== 'AbortError') {
      console.error(e);
      if (status) status.textContent = '扫描失败: ' + e.message;
    }
  }
}
function reselectImportFolder() {
  autoImportFolder(true);
}

function refreshData(){
  if(window.INITIAL_DATA){
    ['dept1','dept2'].forEach(function(k){
      var initialDept = window.INITIAL_DATA[k] || {};
      if(!hasMeaningfulDeptProductionData(initialDept)) return;
      store[k] = applyDeptProductionFromInitial(store[k] || {}, initialDept);
      normalizeDeptMonthlyPlans(store[k]);
      enrichDeptWorkshopDetails(store[k]);
    });
    if(window.INITIAL_DATA.inv && !window.INITIAL_DATA.inv._empty) store.inv = cloneData(window.INITIAL_DATA.inv);
    if(window.INITIAL_DATA.sc) store.sc = cloneData(window.INITIAL_DATA.sc);
    if(window.INITIAL_DATA._builtAt) store._builtAt = window.INITIAL_DATA._builtAt;
    saveStore({ publish: true });
  }
  showView(activeView);
}
