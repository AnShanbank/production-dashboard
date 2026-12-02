#!/usr/bin/env node
/**
 * 供应链日推 · 内部段自动生成
 *
 * 取数唯一入口（强制）：
 *   1) http://192.168.120.13:5500/data.js  （看板服务正在对外的文件）
 *   2) 失败则回退项目根 data.js，并在 meta 里标注 fallback
 *
 * 口径：与看板「合计=制造一部+二部」运营概览同一套函数
 *   (getActiveData / getActivePlanSummary / getDashboardOffPlan6401Exclusion)
 *
 * 用法：
 *   node scripts/build_daily_brief.js
 *   node scripts/build_daily_brief.js --dry-run
 *   node scripts/build_daily_brief.js --local-only
 *   node scripts/build_daily_brief.js --data-url http://127.0.0.1:5500/data.js
 */
'use strict';

var fs = require('fs');
var path = require('path');
var http = require('http');
var https = require('https');
var { URL } = require('url');
var vm = require('vm');
var { spawnSync } = require('child_process');

var ROOT = path.resolve(__dirname, '..');
var BOT_DIR = path.join(ROOT, '供应链机器人');
var OUT_MD = path.join(BOT_DIR, 'latest.md');
var META_OUT = path.join(BOT_DIR, '_brief_meta.json');
var EXTERNAL_FILE = path.join(BOT_DIR, 'latest-external.txt');
var EXTERNAL_USED = path.join(BOT_DIR, '.external-used.json');
var DEFAULT_DATA_URL = 'http://192.168.120.13:5500/data.js';
var SC_DIR = path.join(ROOT, '1.数据源', '物流');
var SC_PREFIX = '事业部供应链各环节效率数据月看板';

function parseArgs(argv) {
  var opts = { dryRun: false, dataUrl: DEFAULT_DATA_URL, localOnly: false };
  for (var i = 2; i < argv.length; i++) {
    var a = argv[i];
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--local-only') opts.localOnly = true;
    else if (a === '--data-url' && argv[i + 1]) opts.dataUrl = argv[++i];
  }
  return opts;
}

function fetchText(url, timeoutMs) {
  return new Promise(function (resolve, reject) {
    var u = new URL(url);
    var lib = u.protocol === 'https:' ? https : http;
    var req = lib.get(url, { timeout: timeoutMs || 20000 }, function (res) {
      if (res.statusCode && res.statusCode >= 400) {
        reject(new Error('HTTP ' + res.statusCode + ' ' + url));
        res.resume();
        return;
      }
      var chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        resolve(Buffer.concat(chunks).toString('utf8'));
      });
    });
    req.on('error', reject);
    req.on('timeout', function () {
      req.destroy();
      reject(new Error('timeout ' + url));
    });
  });
}

function loadDataJs(opts) {
  var localPath = path.join(ROOT, 'data.js');
  if (opts.localOnly) {
    return {
      text: fs.readFileSync(localPath, 'utf8'),
      source: 'local:' + localPath,
      fallback: true
    };
  }
  return fetchText(opts.dataUrl, 25000)
    .then(function (text) {
      return { text: text, source: opts.dataUrl, fallback: false };
    })
    .catch(function (err) {
      console.warn('[WARN] 拉取看板 data.js 失败，回退本地:', err.message);
      return {
        text: fs.readFileSync(localPath, 'utf8'),
        source: 'local:' + localPath,
        fallback: true
      };
    });
}

function createSandbox() {
  var localStorage = {
    _data: {},
    getItem: function (k) { return this._data[k] == null ? null : String(this._data[k]); },
    setItem: function (k, v) { this._data[k] = String(v); },
    removeItem: function (k) { delete this._data[k]; }
  };
  var sandbox = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    setInterval: setInterval,
    clearInterval: clearInterval,
    window: { localStorage: localStorage },
    document: {
      getElementById: function () { return null; },
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; },
      createElement: function () {
        return { style: {}, setAttribute: function () {}, appendChild: function () {} };
      }
    },
    localStorage: localStorage,
    Chart: function () {},
    activeDept: 'all',
    activeMonth: 10,
    currentMonth: 10,
    activeView: 'dashboard',
    store: null,
    round2: function (n) { return Math.round((Number(n) || 0) * 100) / 100; }
  };
  sandbox.window = sandbox.window || {};
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  return sandbox;
}

function bootDashboard(dataJsText) {
  var sandbox = createSandbox();
  vm.createContext(sandbox);
  vm.runInContext(dataJsText.replace(/window\.INITIAL_DATA/g, 'window.INITIAL_DATA'), sandbox);
  sandbox.store = sandbox.window.INITIAL_DATA;
  var files = [
    'js/utils-early.js',
    'js/utils.js',
    'js/store.js',
    'js/drawer.js',
    'js/view-production.js',
    'js/view-dashboard.js'
  ];
  files.forEach(function (rel) {
    var code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, sandbox, { filename: rel });
  });
  // store.js 会把 activeDept 置回 dept1 —— 日推强制合计
  sandbox.activeDept = 'all';
  var now = new Date();
  sandbox.currentMonth = now.getMonth() + 1;
  sandbox.activeMonth = sandbox.currentMonth;
  // 方案 A：过滤带年；沿用 store 推导的 dataYear，缺省系统年
  if (!sandbox.dataYear) {
    sandbox.dataYear = (typeof sandbox.detectDataYearFromStore === 'function')
      ? sandbox.detectDataYearFromStore(sandbox.store)
      : now.getFullYear();
  }
  sandbox.activeYear = sandbox.dataYear;
  return sandbox;
}

function parseScFileDate(fileName) {
  var m = String(fileName || '').match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
  if (!m) return null;
  return {
    y: Number(m[1]),
    m: Number(m[2]),
    d: Number(m[3]),
    iso: m[1] + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[3]).padStart(2, '0')
  };
}

/** 本地物流目录最新效率看板（按文件名日期，其次 mtime） */
function findNewestLocalScFile() {
  if (!fs.existsSync(SC_DIR)) return null;
  var best = null;
  var files = fs.readdirSync(SC_DIR);
  for (var i = 0; i < files.length; i++) {
    var name = files[i];
    if (name.indexOf(SC_PREFIX) !== 0 || !/\.xlsx?$/i.test(name) || name.indexOf('~$') === 0) continue;
    var fullPath = path.join(SC_DIR, name);
    var st;
    try {
      st = fs.statSync(fullPath);
      if (!st.isFile()) continue;
    } catch (e) {
      continue;
    }
    var parsed = parseScFileDate(name);
    var rank = parsed ? parsed.iso : '';
    var mtime = st.mtimeMs || 0;
    if (
      !best ||
      (rank && (!best.iso || rank > best.iso)) ||
      (rank === best.iso && mtime > best.mtime)
    ) {
      best = { name: name, fullPath: fullPath, iso: rank, mtime: mtime };
    }
  }
  return best;
}

function runBuildDataJs() {
  console.log('[INFO] 检测到更新的物流效率表，自动执行 node build-data.js …');
  var r = spawnSync(process.execPath, [path.join(ROOT, 'build-data.js')], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 600000,
    maxBuffer: 20 * 1024 * 1024
  });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  if (r.status !== 0) {
    throw new Error('build-data.js 失败，exit=' + r.status + (r.error ? ' ' + r.error.message : ''));
  }
  var localPath = path.join(ROOT, 'data.js');
  return {
    text: fs.readFileSync(localPath, 'utf8'),
    source: 'local-rebuild:' + localPath,
    fallback: false,
    rebuiltForSc: true
  };
}

/**
 * 销售/发货来自物流效率表。若本地已有更新文件但 data.js 仍锁旧 fileName，
 * 先 rebuild 再取数——避免「表已导入、日推却因滞后省略销售」。
 */
function ensureScInData(loaded) {
  var sandbox = bootDashboard(loaded.text);
  var scFile = (sandbox.store && sandbox.store.sc && sandbox.store.sc.fileName) || '';
  var dataDate = parseScFileDate(scFile);
  var localNewest = findNewestLocalScFile();
  if (!localNewest || !localNewest.iso) {
    return { loaded: loaded, sandbox: sandbox, scAutoRebuild: false };
  }
  if (dataDate && localNewest.iso <= dataDate.iso) {
    return { loaded: loaded, sandbox: sandbox, scAutoRebuild: false };
  }
  console.warn(
    '[WARN] data.js 物流表偏旧：内嵌「' +
      (scFile || '无') +
      '」，本地最新「' +
      localNewest.name +
      '」→ 自动重建'
  );
  var rebuilt = runBuildDataJs();
  var sandbox2 = bootDashboard(rebuilt.text);
  return { loaded: rebuilt, sandbox: sandbox2, scAutoRebuild: true, localSc: localNewest.name };
}

/** 日推现场按排产表「天正×AABI」计划重算额度/缺口（不依赖 data.js 里可能仍写死的 PBC 快照） */
function recomputeAabiFromTzPlan(store, round2) {
  var ki = store.keyIntermediates || {};
  var dp = ki.aabiDemandPlan;
  if (!dp || !dp.tzProduction || !dp.tzProduction.monthly) return null;
  var table = ki.table || {};
  var monthPlans = ki.monthPlans || {};
  var currentMonth = new Date().getMonth() + 1;
  var asOfMonth = Math.max(1, currentMonth - 1);
  var fromMonth = Math.min(asOfMonth + 1, 12);
  var annualQuota = round2(dp.annualQuota || 2392);
  var ytdProduced = 0;
  for (var m = 1; m <= asOfMonth; m++) ytdProduced += Number(dp.tzProduction.monthly[m]) || 0;
  ytdProduced = round2(ytdProduced);
  var remainingQuota = round2(Math.max(0, annualQuota - ytdProduced));
  var anshanStock = round2((table.aabiStockAx0900 || 0) + (table.aabiStockAx0903 || 0));
  var tzStock = round2((table.aabiTianzhengAx0900 || 0) + (table.aabiTianzhengAx0903 || 0));
  var max0900Stock = round2(table.max0900Stock || 0);
  var dryInv = round2(anshanStock + tzStock);
  var inventoryTotal = round2(dryInv + max0900Stock);
  var qicaiCustomers = (dp.demandCustomers || []).filter(function (c) {
    return c.name === '七彩';
  });
  function hydroAabi(mm) {
    var manual = monthPlans[mm] || monthPlans[String(mm)];
    if (manual && manual.hydroAabi != null && manual.hydroAabi !== '') return Number(manual.hydroAabi) || 0;
    return (dp.hydroProduction && dp.hydroProduction.monthly && dp.hydroProduction.monthly[mm]) || 0;
  }
  var remainingDemand = 0;
  var hydroRemainingPlan = 0;
  var monthly = [];
  var cum = round2(inventoryTotal + remainingQuota);
  for (var mm = fromMonth; mm <= 12; mm++) {
    var demand = round2(
      qicaiCustomers.reduce(function (s, c) {
        return s + (Number(c.monthly[mm]) || 0);
      }, 0)
    );
    var tzSupply = Number(dp.tzProduction.monthly[mm]) || 0;
    var hydroSupply = hydroAabi(mm);
    var supply = round2(tzSupply + hydroSupply);
    remainingDemand = round2(remainingDemand + demand);
    hydroRemainingPlan = round2(hydroRemainingPlan + hydroSupply);
    var monthGap = round2(supply - demand);
    cum = round2(cum + hydroSupply - demand);
    monthly.push({
      month: mm,
      demand: demand,
      tzSupply: tzSupply,
      hydroSupply: hydroSupply,
      supply: supply,
      gap: monthGap,
      cumulativeGap: cum
    });
  }
  var totalAvailable = round2(remainingQuota + inventoryTotal + hydroRemainingPlan);
  var gapVal = round2(totalAvailable - remainingDemand);
  var coverRate = remainingDemand > 0 ? round2(Math.min(100, (totalAvailable / remainingDemand) * 100)) : 100;
  return {
    loaded: true,
    asOfMonth: asOfMonth,
    fromMonth: fromMonth,
    fileName: dp.fileName,
    inventory: {
      qicai: anshanStock,
      anshan: anshanStock,
      tianzheng: tzStock,
      max0900: max0900Stock,
      dry: dryInv,
      total: inventoryTotal
    },
    supply: {
      annualQuota: annualQuota,
      ytdProduced: ytdProduced,
      remainingQuota: remainingQuota,
      ytdSource: '排产表天正AABI计划1-' + asOfMonth + '月累计',
      hydroRemainingPlan: hydroRemainingPlan,
      quotaRate: annualQuota > 0 ? round2((ytdProduced / annualQuota) * 100) : 0
    },
    balance: {
      totalAvailable: totalAvailable,
      remainingDemand: remainingDemand,
      gap: gapVal,
      coverRate: coverRate,
      monthly: monthly
    }
  };
}

function businessDaysBetween(fromIso, toIso) {
  // 不含周末的日历工作日差（粗算，不含节假日）
  var a = new Date(fromIso + 'T00:00:00');
  var b = new Date(toIso + 'T00:00:00');
  if (isNaN(a) || isNaN(b) || b < a) return 999;
  var n = 0;
  var cur = new Date(a);
  cur.setDate(cur.getDate() + 1);
  while (cur <= b) {
    var wd = cur.getDay();
    if (wd !== 0 && wd !== 6) n++;
    cur.setDate(cur.getDate() + 1);
  }
  return n;
}

function fmt1(n) {
  return (Math.round((Number(n) || 0) * 10) / 10).toFixed(1).replace(/\.0$/, '.0');
}

function fmtTon(n) {
  var v = Math.round((Number(n) || 0) * 10) / 10;
  return String(v);
}

function extractBundle(sandbox) {
  var month = sandbox.activeMonth;
  var store = sandbox.store;
  var p = sandbox.getActiveData();
  var m = sandbox.getMonthlyRow(p.monthly, month);
  var planSummary = sandbox.getActivePlanSummary(month);
  var off = typeof sandbox.getDashboardOffPlan6401Exclusion === 'function'
    ? sandbox.getDashboardOffPlan6401Exclusion(month)
    : { sap: 0, oa: 0 };
  var totalPlan = sandbox.round2(planSummary.monthPlan || 0);
  // planSummary 已含 6401 无计划入库剔除，勿再减
  var sapDone = sandbox.round2(planSummary.sapActual || 0);
  var oaDone = sandbox.round2(planSummary.oaActual || 0);
  var dashDye = sapDone;
  var dashActual = oaDone;
  var sapRate = totalPlan > 0 ? sapDone / totalPlan : 0;
  var oaRate = totalPlan > 0 ? oaDone / totalPlan : 0;

  var monthDaily = sandbox.filterDailyByMonth(p.daily, month);
  // 合计视图 daily=一部.concat(二部)，不能按数组末尾取「最新」；按日期取有入库数的最大日
  var lastActualSerial = 0;
  for (var i = 0; i < monthDaily.length; i++) {
    if ((monthDaily[i].sapIn || monthDaily[i].actualIn || 0) > 0) {
      var ser = Number(monthDaily[i].date) || 0;
      if (ser > lastActualSerial) lastActualSerial = ser;
    }
  }
  var dataEnd = lastActualSerial > 0 ? sandbox.serialToDate(lastActualSerial) : '';
  var asOfDay = Number(String(dataEnd).split('/')[1] || 0);
  var daysInMonth = new Date(new Date().getFullYear(), month, 0).getDate();
  var timedRate = asOfDay > 0 && daysInMonth > 0 ? asOfDay / daysInMonth : null;

  var sc = sandbox.getSCData(month).metrics || {};
  var scFile = (store.sc && store.sc.fileName) || '';
  var scDate = parseScFileDate(scFile);
  // 销售/发货：看「最新 data.js 是否今日构建」；物流表文件名日期一般为前一工作日（T-1），允许今日或滞后≤1个工作日
  function localIso(d) {
    if (!d || isNaN(d.getTime())) return '';
    return (
      d.getFullYear() +
      '-' +
      String(d.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getDate()).padStart(2, '0')
    );
  }
  var nowLocal = new Date();
  var todayIso = localIso(nowLocal);
  var builtAtRaw = store._builtAt || null;
  var builtIso = builtAtRaw ? localIso(new Date(builtAtRaw)) : '';
  var dataBuiltToday = builtIso === todayIso;
  var scLagBiz = scDate ? businessDaysBetween(scDate.iso, todayIso) : 999;
  var scDateOk = !!(scDate && scLagBiz <= 1);
  var scFresh = dataBuiltToday && scDateOk;

  var gapRecomputed = recomputeAabiFromTzPlan(store, sandbox.round2);
  var gap = gapRecomputed || (store.keyIntermediates && store.keyIntermediates.aabiSupplyGap) || {};
  var inv = gap.inventory || {};
  var bal = gap.balance || {};
  var octGap = ((bal.monthly || []).find(function (x) { return x.month === month; }) || {}).gap;
  var items = (store.keyIntermediates && store.keyIntermediates.items) || {};
  function it(code) {
    var x = items[code] || {};
    return {
      stock: sandbox.round2(x.stock || 0),
      avail: sandbox.round2(x.avail || 0),
      freeze: sandbox.round2(x.freeze || 0)
    };
  }

  var rm = store.rawMaterials || {};
  var summary = rm.summary || {};
  var rmItems = rm.items || [];
  var below = rmItems
    .filter(function (x) { return x.status && String(x.status).indexOf('低于') >= 0; })
    .sort(function (a, b) { return (a.safeGap || 0) - (b.safeGap || 0); });
  var top3 = below.slice(0, 3).map(function (x) {
    var shortName = String(x.name || x.key || '')
      .replace(/\|.*$/, '')
      .replace(/-\d{2,}.*/, '')
      .replace(/26576.*/, '')
      .trim();
    if (String(x.name || '').indexOf('颜料黄180二步') >= 0) shortName = '颜料黄180二步料';
    // 原料 TOP 必须写编码+形态，禁止笼统「AABI干品」（易与中间体段七彩合计混淆）
    if (String(x.key || '') === 'AX0900' || String(x.name || '').indexOf('AX0900') >= 0) shortName = 'AX0900干品';
    else if (String(x.key || '') === 'AX0903' || String(x.name || '').indexOf('AX0903') >= 0) shortName = 'AX0903块状干品';
    else if (String(x.key || '') === 'MAX0900' || String(x.name || '').indexOf('MAX0900') >= 0) shortName = 'MAX0900潮品';
    if (String(x.name || '').indexOf('亚硝酸钠') >= 0) shortName = '亚硝酸钠';
    return {
      name: shortName || x.key,
      avail: sandbox.round2(x.available || 0),
      safe: sandbox.round2(x.safeStock || 0)
    };
  });

  var ax0 = items.AX0900 || {};
  var ax3 = items.AX0903 || {};
  // AABI 异常：天正相对七彩过大（疑似串 BI）
  var qicai = Number(inv.qicai || inv.anshan || 0);
  var tz = Number(inv.tianzheng || 0);
  var bi = items.AXH6401 ? Number(items.AXH6401.stock || 0) : 0;
  var aabiWarn = [];
  if (tz > 40 && bi > 40 && Math.abs(tz - bi) < 8) {
    aabiWarn.push('天正AX0903块状' + fmtTon(tz) + '吨与 BI(AXH6401≈' + fmtTon(bi) + '吨)接近，疑似物料/库位串记，推送前请人工核对');
  }
  if (tz > qicai * 3 && tz > 50) {
    aabiWarn.push('天正块状较七彩异常偏高，请核对 AABI_XXXX 导出');
  }

  return {
    builtAt: store._builtAt || null,
    month: month,
    dataEnd: dataEnd,
    dashDye: dashDye,
    dashActual: dashActual,
    totalPlan: totalPlan,
    sapRate: Math.round(sapRate * 1000) / 10,
    oaRate: Math.round(oaRate * 1000) / 10,
    timedRate: timedRate == null ? null : Math.round(timedRate * 1000) / 10,
    off6401: off,
    salesQty: sandbox.round2((sc['销售数量'] && sc['销售数量'].monthly) || 0),
    ship: sandbox.round2((sc['厂区发货'] && sc['厂区发货'].monthly) || 0),
    scFile: scFile,
    scDate: scDate,
    scFresh: scFresh,
    scLagBiz: scLagBiz,
    dataBuiltToday: dataBuiltToday,
    builtIso: builtIso,
    aabi: {
      dry: sandbox.round2(inv.dry || 0),
      qicai: sandbox.round2(qicai),
      tz: sandbox.round2(tz),
      max: sandbox.round2(inv.max0900 || 0),
      // 分形态：AX0900 干品 / AX0903 块状干品（库存+可用），避免与原料 TOP 混读
      ax0900: {
        stock: sandbox.round2(ax0.stock || 0),
        avail: sandbox.round2(ax0.avail || 0),
        tz: sandbox.round2(ax0.tianzhengStock || 0)
      },
      ax0903: {
        stock: sandbox.round2(ax3.stock || 0),
        avail: sandbox.round2(ax3.avail || 0),
        tz: sandbox.round2(ax3.tianzhengStock || 0)
      },
      yearGap: sandbox.round2(Math.abs(bal.gap || 0)),
      yearGapSigned: Number(bal.gap || 0),
      cover: sandbox.round2(bal.coverRate || 0),
      octGap: sandbox.round2(Math.abs(octGap || 0)),
      octGapSigned: Number(octGap || 0),
      remainingQuota: sandbox.round2((gap.supply && gap.supply.remainingQuota) || 0),
      ytdProduced: sandbox.round2((gap.supply && gap.supply.ytdProduced) || 0),
      ytdSource: (gap.supply && gap.supply.ytdSource) || '',
      asOfMonth: gap.asOfMonth || null,
      recomputed: !!gapRecomputed
    },
    ambi: it('MZ90330'),
    mz12: it('MZ30012'),
    mz10: it('MZ30010'),
    raw: {
      safeRiskCount: summary.safeRiskCount || 0,
      shortageCount: summary.shortageCount || 0,
      top3: top3
    },
    sources: {
      dept1: store.dept1 && store.dept1.fileName,
      dept2: store.dept2 && store.dept2.fileName,
      inv: store.inv && store.inv.fileName,
      aabi: ((store.keyIntermediates && store.keyIntermediates.sources) || [])
        .map(function (s) { return s.fileName; })
        .filter(Boolean)
    },
    warnings: aabiWarn
  };
}

function buildInternal(b) {
  var lines = [];
  lines.push('【内部·产供销速览】');

  var prod =
    '1、产销信息：截至' +
    String(b.dataEnd).replace('/', '月') +
    (String(b.dataEnd).indexOf('/') >= 0 ? '日' : '') +
    '，制造一部+二部' +
    b.month +
    '月染颜料SAP入库约' +
    fmtTon(b.dashDye) +
    '吨，对照' +
    b.month +
    '月计划' +
    fmtTon(b.totalPlan) +
    '吨，SAP完成率约' +
    fmt1(b.sapRate) +
    '%' +
    (b.timedRate != null
      ? '（序时进度约' +
        fmt1(b.timedRate) +
        '%' +
        (b.sapRate + 2 < b.timedRate ? '，略落后' : b.sapRate > b.timedRate + 2 ? '，略超前' : '，基本持平') +
        '）'
      : '');

  if (b.scFresh) {
    prod +=
      '；当月销售数量约' +
      fmtTon(b.salesQty) +
      '吨、厂区发货约' +
      fmtTon(b.ship) +
      '吨；';
  } else {
    prod += '；'; // 物流表过期：整项省略销售/发货
  }
  lines.push(prod);

  var gapYear =
    b.aabi.yearGapSigned < 0
      ? '年度缺口约' + fmtTon(b.aabi.yearGap) + '吨'
      : '年度余额约' + fmtTon(b.aabi.yearGap) + '吨';
  var gapOct =
    b.aabi.octGapSigned < 0
      ? b.month + '月单月缺口约' + fmtTon(b.aabi.octGap) + '吨'
      : b.month + '月单月余量约' + fmtTon(b.aabi.octGap) + '吨';

  // AABI：按形态拆开写（AX0900干品 / AX0903块状 / MAX0900潮品），七彩库存与可用并列，避免与原料TOP「可用」混读
  var ax0 = b.aabi.ax0900 || { stock: 0, avail: 0, tz: 0 };
  var ax3 = b.aabi.ax0903 || { stock: 0, avail: 0, tz: 0 };
  var aabiParts = [];
  aabiParts.push(
    'AX0900干品七彩库存约' +
      fmtTon(ax0.stock) +
      '吨（可用约' +
      fmtTon(ax0.avail) +
      '吨）'
  );
  aabiParts.push(
    'AX0903块状干品七彩库存约' +
      fmtTon(ax3.stock) +
      '吨（可用约' +
      fmtTon(ax3.avail) +
      '吨）' +
      (ax3.tz > 0.05 || b.aabi.tz > 0.05
        ? '、天正约' + fmtTon(ax3.tz || b.aabi.tz) + '吨'
        : '')
  );
  aabiParts.push('潮品MAX0900约' + fmtTon(b.aabi.max) + '吨');
  var mid =
    '2、关键中间体：AABI合计约' +
    fmtTon(b.aabi.dry + b.aabi.max) +
    '吨（' +
    aabiParts.join('；') +
    '），' +
    gapYear +
    '（覆盖率约' +
    fmtTon(b.aabi.cover) +
    '%），' +
    gapOct +
    '；AMBI（MZ90330）库存约' +
    fmtTon(b.ambi.stock) +
    '吨、可用约' +
    fmtTon(b.ambi.avail) +
    '吨' +
    (b.ambi.avail < 5 ? '，可用偏低' : '') +
    '；邻苯二腈 MZ30012 约' +
    fmtTon(b.mz12.stock) +
    '吨（可用' +
    fmtTon(b.mz12.avail) +
    '吨）、MZ30010 约' +
    fmtTon(b.mz10.stock) +
    '吨（可用' +
    fmtTon(b.mz10.avail) +
    (b.mz10.freeze > 0 ? '、冻结' + fmtTon(b.mz10.freeze) + '吨，需关注' : '吨') +
    '）；';
  lines.push(mid);

  var topTxt = (b.raw.top3 || [])
    .map(function (t) {
      return t.name + '（可用' + fmtTon(t.avail) + '吨、安全线' + fmtTon(t.safe) + '吨）';
    })
    .join('、');
  lines.push(
    '3、原料情况：' +
      b.raw.safeRiskCount +
      '种低于各自安全库存线、' +
      b.raw.shortageCount +
      '种有缺口。' +
      (topTxt ? 'TOP关注：' + topTxt + '。' : '')
  );

  return lines.join('\n');
}

function weekdayTheme(d) {
  // 0日 1一 ... 6六
  var map = {
    1: '中间体一体化/龙头布局',
    2: '绿色供应链/碳足迹/REACH/CBAM',
    3: '有机颜料/染颜料出口与物流',
    4: '下游纺织印染需求与渠道',
    5: '行业政策/产能与园区'
  };
  return map[d.getDay()] || '颜料染料供应链观察';
}

function loadExternalUsed() {
  if (!fs.existsSync(EXTERNAL_USED)) return { items: [] };
  try {
    var raw = fs.readFileSync(EXTERNAL_USED, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch (e) {
    console.warn('[WARN] .external-used.json 解析失败:', e.message);
    return { items: [] };
  }
}

function pruneExternalUsed(db, keepDays) {
  var cutoff = Date.now() - (keepDays || 7) * 86400000;
  db.items = (db.items || []).filter(function (it) {
    return new Date(it.date || 0).getTime() >= cutoff;
  });
  return db;
}

function recentExternalFingerprints(db) {
  return (db.items || []).map(function (it) {
    return String(it.fingerprint || it.title || '').toLowerCase();
  });
}

function defaultExternalStub(theme, used) {
  // 无 latest-external.txt 时不编造新闻，只写占位提示
  var hint =
    '【外部·颜料染料行业】\n' +
    '1、（待补）今日主题「' +
    theme +
    '」：请联网检索近7–14天可验证资讯后写入 供应链机器人/latest-external.txt，再重跑本脚本。\n' +
    '2、禁止沿用上期 CBAM/REACH/H酸 等已用稿；7天内已用指纹数 ' +
    used.items.length +
    '。';
  return hint;
}

function readExternalSection(theme, used) {
  if (fs.existsSync(EXTERNAL_FILE)) {
    var t = fs.readFileSync(EXTERNAL_FILE, 'utf8').trim();
    if (t) {
      if (t.indexOf('【外部·') < 0) t = '【外部·颜料染料行业】\n' + t;
      return { text: t, fromFile: true };
    }
  }
  // 保留 latest.md 里已有外部段（人工改过时不覆盖）
  if (fs.existsSync(OUT_MD)) {
    var md = fs.readFileSync(OUT_MD, 'utf8');
    var m = md.match(/【外部·颜料染料行业】[\s\S]*$/);
    if (m && m[0].trim().length > 40) {
      return { text: m[0].trim(), fromFile: false, kept: true };
    }
  }
  return { text: defaultExternalStub(theme, used), fromFile: false, stub: true };
}

function main() {
  var opts = parseArgs(process.argv);
  return Promise.resolve(loadDataJs(opts)).then(function (loaded0) {
    var ensured = ensureScInData(loaded0);
    var loaded = ensured.loaded;
    var sandbox = ensured.sandbox;
    var bundle = extractBundle(sandbox);
    var theme = weekdayTheme(new Date());
    var used = pruneExternalUsed(loadExternalUsed(), 7);
    var external = readExternalSection(theme, used);
    var internal = buildInternal(bundle);
    var full = internal + '\n\n' + external.text + '\n';

    var meta = {
      generatedAt: new Date().toISOString(),
      dataSource: loaded.source,
      dataFallback: loaded.fallback,
      builtAt: bundle.builtAt,
      theme: theme,
      dataEnd: bundle.dataEnd,
      scFile: bundle.scFile,
      scFresh: bundle.scFresh,
      scLagBiz: bundle.scLagBiz,
      dataBuiltToday: bundle.dataBuiltToday,
      builtIso: bundle.builtIso,
      scAutoRebuild: !!ensured.scAutoRebuild,
      warnings: bundle.warnings.slice(),
      kpis: {
        dashDye: bundle.dashDye,
        dashActual: bundle.dashActual,
        totalPlan: bundle.totalPlan,
        sapRate: bundle.sapRate,
        oaRate: bundle.oaRate,
        salesQty: bundle.salesQty,
        ship: bundle.ship
      },
      sources: bundle.sources,
      aabiQuota: {
        recomputed: !!(bundle.aabi && bundle.aabi.recomputed),
        asOfMonth: bundle.aabi && bundle.aabi.asOfMonth,
        ytdProduced: bundle.aabi && bundle.aabi.ytdProduced,
        remainingQuota: bundle.aabi && bundle.aabi.remainingQuota,
        ytdSource: bundle.aabi && bundle.aabi.ytdSource,
        yearGapSigned: bundle.aabi && bundle.aabi.yearGapSigned,
        cover: bundle.aabi && bundle.aabi.cover
      },
      external: {
        fromFile: !!external.fromFile,
        kept: !!external.kept,
        stub: !!external.stub,
        usedCount7d: (used.items || []).length
      }
    };

    if (!bundle.scFresh) {
      var why = [];
      if (!bundle.dataBuiltToday) why.push('data.js 非今日构建(builtAt=' + (bundle.builtIso || '无') + ')');
      if (bundle.scLagBiz > 1) {
        why.push(
          '物流表日期偏旧(滞后' + bundle.scLagBiz + '个工作日，正常为前一工作日；' + (bundle.scFile || '无') + ')'
        );
        var localNewest = findNewestLocalScFile();
        if (localNewest && localNewest.name && localNewest.name !== bundle.scFile) {
          why.push('本地另有更新文件未进 data.js：' + localNewest.name);
        }
      } else if (!bundle.scFile) {
        why.push('无物流表');
      }
      meta.warnings.push('已省略销售/发货：' + (why.length ? why.join('；') : '口径未满足'));
    }
    if (loaded.fallback) {
      meta.warnings.push('未拉到看板 data.js，使用了本地回退文件');
    }
    if (ensured.scAutoRebuild) {
      meta.warnings.push('已因本地物流表更新自动 rebuild（' + (ensured.localSc || '') + '）');
    }

    console.log(JSON.stringify(meta, null, 2));
    if (opts.dryRun) {
      console.log('\n----- DRY RUN latest.md -----\n' + full);
      return;
    }

    if (!fs.existsSync(BOT_DIR)) fs.mkdirSync(BOT_DIR, { recursive: true });
    fs.writeFileSync(OUT_MD, full, 'utf8');
    fs.writeFileSync(META_OUT, JSON.stringify(meta, null, 2), 'utf8');
    console.log('\n[OK] wrote', OUT_MD);
    if (meta.warnings.length) {
      console.log('[WARN]', meta.warnings.join(' | '));
      process.exitCode = 0; // 仍写出，人工确认后再推
    }
  });
}

main().catch(function (err) {
  console.error('[ERROR]', err && err.stack ? err.stack : err);
  process.exit(1);
});
