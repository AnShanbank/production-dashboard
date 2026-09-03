// ============================================================
// DATA SYNC — 一键 SAP 导出后，浏览器刷新自动补跑 build-data.js
// ============================================================
var dataSyncState = {
  running: false,
  pollTimer: null
};

function showDataSyncBanner(text) {
  var bar = document.getElementById('dataSyncBanner');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'dataSyncBanner';
    bar.className = 'data-sync-banner';
    document.body.appendChild(bar);
  }
  bar.textContent = text;
  bar.style.display = 'block';
}

function hideDataSyncBanner() {
  var bar = document.getElementById('dataSyncBanner');
  if (bar) bar.style.display = 'none';
}

function canUseDataSyncApi() {
  if (typeof location === 'undefined') return false;
  if (location.protocol === 'file:') return false;
  var h = String(location.hostname || '').toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || /^192\.168\./.test(h) || /^10\./.test(h);
}

async function fetchDataMeta() {
  var res = await fetch('/api/data-meta', { cache: 'no-store' });
  if (!res.ok) throw new Error('data-meta HTTP ' + res.status);
  return res.json();
}

async function triggerDataRebuild() {
  var res = await fetch('/api/refresh', { cache: 'no-store' });
  var data = {};
  try { data = await res.json(); } catch (e) { /* ignore */ }
  if (res.status === 409 && data && data.busy) return 'busy';
  if (!res.ok) throw new Error((data && data.error) || ('refresh HTTP ' + res.status));
  return 'ok';
}

function sleep(ms) {
  return new Promise(function(resolve) { setTimeout(resolve, ms); });
}

async function waitForDataReady(maxMs) {
  var started = Date.now();
  while (Date.now() - started < maxMs) {
    var meta = await fetchDataMeta();
    if (!meta.building && !meta.needsRebuild) return meta;
    await sleep(2000);
  }
  throw new Error('等待 data.js 生成超时');
}

async function initDataSync() {
  if (!canUseDataSyncApi()) return;
  if (dataSyncState.running) return;
  dataSyncState.running = true;
  try {
    var meta = await fetchDataMeta();
    if (meta.building) {
      showDataSyncBanner('SAP 数据正在写入看板，请稍候（约 2～3 分钟）…');
      await waitForDataReady(660000);
      location.reload();
      return;
    }
    if (meta.needsRebuild) {
      showDataSyncBanner('检测到新 SAP 导出，正在生成看板数据（约 2～3 分钟）…');
      var result = await triggerDataRebuild();
      if (result === 'busy') await waitForDataReady(660000);
      location.reload();
      return;
    }
    hideDataSyncBanner();
  } catch (e) {
    console.warn('initDataSync', e);
    hideDataSyncBanner();
  } finally {
    dataSyncState.running = false;
  }
}

async function checkDataSyncQuiet() {
  if (!canUseDataSyncApi() || dataSyncState.running) return false;
  try {
    var meta = await fetchDataMeta();
    if (meta.building || meta.needsRebuild) {
      await initDataSync();
      return true;
    }
  } catch (e) {
    console.warn('checkDataSyncQuiet', e);
  }
  return false;
}
