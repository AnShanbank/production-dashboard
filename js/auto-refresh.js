// ============================================================
// AUTO REFRESH — 当前模块定时刷新（可关、可调间隔）
// ============================================================
var AUTO_REFRESH_KEY = 'scm_auto_refresh';
var AUTO_REFRESH_INTERVALS = [
  { value: 30, label: '30秒' },
  { value: 60, label: '1分钟' },
  { value: 120, label: '2分钟' },
  { value: 300, label: '5分钟' },
  { value: 600, label: '10分钟' }
];

var autoRefreshState = {
  enabled: false,
  intervalSec: 60,
  timerId: null,
  ticking: false,
  lastAt: 0,
  lastError: ''
};

function loadAutoRefreshSettings() {
  try {
    var raw = localStorage.getItem(AUTO_REFRESH_KEY);
    if (!raw) return;
    var cfg = JSON.parse(raw);
    if (cfg && typeof cfg === 'object') {
      autoRefreshState.enabled = !!cfg.enabled;
      var sec = parseInt(cfg.intervalSec, 10);
      if (AUTO_REFRESH_INTERVALS.some(function (x) { return x.value === sec; })) {
        autoRefreshState.intervalSec = sec;
      }
    }
  } catch (e) { /* ignore */ }
}

function saveAutoRefreshSettings() {
  try {
    localStorage.setItem(AUTO_REFRESH_KEY, JSON.stringify({
      enabled: !!autoRefreshState.enabled,
      intervalSec: autoRefreshState.intervalSec
    }));
  } catch (e) { /* ignore */ }
}

function syncAutoRefreshControls() {
  var toggle = document.getElementById('autoRefreshToggle');
  var select = document.getElementById('autoRefreshInterval');
  var label = document.getElementById('autoRefreshStatus');
  if (toggle) toggle.checked = !!autoRefreshState.enabled;
  if (select) {
    select.value = String(autoRefreshState.intervalSec);
    select.disabled = !autoRefreshState.enabled;
  }
  if (label) {
    if (!autoRefreshState.enabled) {
      label.textContent = '';
      label.title = '';
    } else if (autoRefreshState.ticking) {
      label.textContent = '刷新中…';
    } else if (autoRefreshState.lastAt) {
      var d = new Date(autoRefreshState.lastAt);
      var hh = String(d.getHours()).padStart(2, '0');
      var mm = String(d.getMinutes()).padStart(2, '0');
      var ss = String(d.getSeconds()).padStart(2, '0');
      label.textContent = '上次 ' + hh + ':' + mm + ':' + ss;
      label.title = autoRefreshState.lastError || '';
    } else {
      label.textContent = '已开启';
    }
  }
}

function stopAutoRefreshTimer() {
  if (autoRefreshState.timerId) {
    clearInterval(autoRefreshState.timerId);
    autoRefreshState.timerId = null;
  }
}

function startAutoRefreshTimer() {
  stopAutoRefreshTimer();
  if (!autoRefreshState.enabled) return;
  var ms = Math.max(15, autoRefreshState.intervalSec) * 1000;
  autoRefreshState.timerId = setInterval(function () {
    tickAutoRefresh();
  }, ms);
}

function setAutoRefreshEnabled(on) {
  autoRefreshState.enabled = !!on;
  saveAutoRefreshSettings();
  syncAutoRefreshControls();
  if (autoRefreshState.enabled) {
    startAutoRefreshTimer();
    // 开启后先刷一次当前页（不打扰则仅启动计时也可；这里轻刷一次）
    tickAutoRefresh();
  } else {
    stopAutoRefreshTimer();
  }
}

function setAutoRefreshInterval(sec) {
  var n = parseInt(sec, 10);
  if (!AUTO_REFRESH_INTERVALS.some(function (x) { return x.value === n; })) return;
  autoRefreshState.intervalSec = n;
  saveAutoRefreshSettings();
  syncAutoRefreshControls();
  if (autoRefreshState.enabled) startAutoRefreshTimer();
}

function onAutoRefreshToggleChange(el) {
  setAutoRefreshEnabled(!!(el && el.checked));
}

function onAutoRefreshIntervalChange(el) {
  setAutoRefreshInterval(el && el.value);
}

function autoRefreshShouldSkip() {
  if (!autoRefreshState.enabled) return true;
  if (typeof document !== 'undefined' && document.hidden) return true;
  if (autoRefreshState.ticking) return true;
  // 导入页不做自动刷新，避免打断操作
  if (typeof activeView !== 'undefined' && activeView === 'import') return true;
  // 抽屉打开时跳过，避免明细被冲掉
  var overlay = document.getElementById('drawerOverlay');
  if (overlay && overlay.classList.contains('open')) return true;
  return false;
}

async function tickAutoRefresh() {
  if (autoRefreshShouldSkip()) return;
  autoRefreshState.ticking = true;
  autoRefreshState.lastError = '';
  syncAutoRefreshControls();
  var view = typeof activeView !== 'undefined' ? activeView : 'dashboard';
  try {
    if (typeof checkDataSyncQuiet === 'function') {
      var synced = await checkDataSyncQuiet();
      if (synced) return;
    }
    if (view === 'packaging' && typeof loadPackUnifyData === 'function') {
      await loadPackUnifyData(true);
    } else if (view === 'qihold' && typeof loadQiHoldData === 'function') {
      await loadQiHoldData(true);
    } else if (view === 'shipsample' && typeof refreshShipDbView === 'function') {
      await refreshShipDbView();
    } else if (typeof showView === 'function') {
      showView(view, { quiet: true });
    }
    autoRefreshState.lastAt = Date.now();
  } catch (e) {
    autoRefreshState.lastError = (e && e.message) ? e.message : String(e);
    autoRefreshState.lastAt = Date.now();
  } finally {
    autoRefreshState.ticking = false;
    syncAutoRefreshControls();
  }
}

function initAutoRefresh() {
  loadAutoRefreshSettings();
  syncAutoRefreshControls();
  if (autoRefreshState.enabled) startAutoRefreshTimer();
  document.addEventListener('visibilitychange', function () {
    // 切回前台时若已开启，补一次刷新
    if (!document.hidden && autoRefreshState.enabled) {
      tickAutoRefresh();
    }
  });
}
