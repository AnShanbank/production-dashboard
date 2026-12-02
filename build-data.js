// Build data.js — auto-detect latest files in each folder
const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');
const sapProdMetrics = require('./scripts/sap-prod-metrics');

const SRC = '1.数据源';
/** 与统一包装相同：用《制造产品物料对照》把库存「大分子红/180黄」等粗分类换成正式品名 */
const MATERIAL_OVERVIEW_PATH = 'D:\\曹金裕\\物流部轮岗学习\\物流部\\wiki\\overview\\制造产品物料对照.md';

function normalizeMaterialCode(code) {
  return String(code || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

function parseMaterialOverview(markdownText) {
  const byCode = {};
  let currentSeries = '';
  String(markdownText || '').split(/\r?\n/).forEach(rawLine => {
    const line = String(rawLine || '').trim();
    if (!line) return;
    if (line.indexOf('## ') === 0) {
      currentSeries = line.slice(3).trim();
      return;
    }
    if (!currentSeries || line.indexOf('|') !== 0) return;
    if (line.indexOf('物料编码') >= 0) return;
    if (/^\|[\s\-|:]+\|?$/.test(line)) return;
    const cells = line.split('|').slice(1, -1).map(cell => String(cell || '').trim());
    if (!cells.length) return;
    const code = normalizeMaterialCode(cells[0]);
    if (!code) return;
    const productName = String(cells[1] || '').trim();
    const productDesc = String(cells[2] || '').trim();
    byCode[code] = {
      name: productName || productDesc || '',
      series: currentSeries,
      desc: productDesc
    };
  });
  return byCode;
}

function loadMaterialNameMap() {
  try {
    if (!fs.existsSync(MATERIAL_OVERVIEW_PATH)) {
      console.warn('  [WARN] 制造产品物料对照不存在:', MATERIAL_OVERVIEW_PATH);
      return {};
    }
    const content = fs.readFileSync(MATERIAL_OVERVIEW_PATH, 'utf-8');
    const full = parseMaterialOverview(content);
    const flat = {};
    Object.keys(full).forEach(code => {
      const n = String((full[code] && full[code].name) || '').trim();
      if (n) flat[code] = n;
    });
    console.log('  制造品名对照:', Object.keys(flat).length, '条 ←', path.basename(MATERIAL_OVERVIEW_PATH));
    return flat;
  } catch (err) {
    console.warn('  [WARN] 读取制造产品物料对照失败:', err && err.message);
    return {};
  }
}

function enrichInvWithMaterialNames(inv, nameMap) {
  if (!inv || !nameMap || !Object.keys(nameMap).length) return 0;
  let hit = 0;
  const seen = new Set();
  const apply = (list) => {
    (list || []).forEach(p => {
      if (!p) return;
      const code = normalizeMaterialCode(p.code);
      if (!code || seen.has(code)) return;
      seen.add(code);
      const wikiName = nameMap[code];
      if (!wikiName) return;
      if (!p.excelName) p.excelName = p.name || p.category || '';
      p.name = wikiName;
      p.nameSource = 'material_overview';
      hit++;
    });
  };
  apply(inv.dyeProducts);
  apply(inv.interProducts);
  // products 与 dye/inter 可能是同一对象引用，上面已改名；仅补漏
  apply(inv.products);
  inv.nameMappedCount = hit;
  inv.nameMapFile = path.basename(MATERIAL_OVERVIEW_PATH);
  return hit;
}

function parseMonthFromText(v){
  const m = String(v || '').match(/([1-9]|1[0-2])\s*月/);
  return m ? Number(m[1]) : null;
}
function parseMonthFromFileName(filePath){
  const base = path.basename(filePath || '');
  const fromText = parseMonthFromText(base);
  if (fromText) return fromText;
  // 文件名常见：…260804_auto / …0804 → 取月份
  const parts = extractDatePartsFromName(base);
  return parts ? parts.month : null;
}
function isAutoLikeFileName(name) {
  return /(?:^|[_\-\s])auto(?:[_\-\s.]|$)/i.test(String(name || ''));
}
/** 从文件名解析年月日。支持 20261018 / 2026-10-18 / 261018 / 1018（无年则用系统年） */
function extractDatePartsFromName(fileName) {
  const s = String(fileName || '');
  let m = s.match(/(20\d{2})[.\-_]?((0[1-9]|1[0-2]))[.\-_]?([0-3]\d)/);
  if (m) {
    return { year: Number(m[1]), month: Number(m[2]), day: Number(m[4]) };
  }
  m = s.match(/(?:^|[^\d])(\d{2})(0[1-9]|1[0-2])([0-3]\d)(?:[^\d]|$)/);
  if (m) {
    const yy = Number(m[1]);
    const year = yy >= 70 ? 1900 + yy : 2000 + yy;
    return { year, month: Number(m[2]), day: Number(m[3]) };
  }
  m = s.match(/(?:^|[^\d])(0[1-9]|1[0-2])([0-3]\d)(?:[^\d]|$)/);
  if (m) {
    return {
      year: new Date().getFullYear(),
      month: Number(m[1]),
      day: Number(m[2])
    };
  }
  return null;
}
/** 绝对排序键 YYYYMMDD；无法解析则 0 */
function extractDateRankFromName(fileName) {
  const p = extractDatePartsFromName(fileName);
  if (!p) return 0;
  return p.year * 10000 + p.month * 100 + p.day;
}
function ymdFromDateRank(rank) {
  const r = Number(rank) || 0;
  if (r >= 10000101 && r <= 99991231) {
    return {
      year: Math.floor(r / 10000),
      month: Math.floor((r % 10000) / 100),
      day: r % 100
    };
  }
  if (r >= 101 && r <= 1231) {
    return {
      year: new Date().getFullYear(),
      month: Math.floor(r / 100),
      day: r % 100
    };
  }
  return null;
}
/** 日更页签：优先当年精确名，否则模糊匹配「产量/发货/拼混 + 日更」 */
function resolveDailySheetName(sheetNames, kind) {
  const names = sheetNames || [];
  const year = new Date().getFullYear();
  const exact = {
    '产量': year + '年产量（日更）',
    '发货': year + '年发货情况（日更）',
    '拼混': year + '年拼混单（日更）'
  }[kind];
  if (exact && names.indexOf(exact) >= 0) return exact;
  const reExactAnyYear = {
    '产量': /^\d{4}年产量（日更）$/,
    '发货': /^\d{4}年发货情况（日更）$/,
    '拼混': /^\d{4}年拼混单（日更）$/
  }[kind];
  if (reExactAnyYear) {
    const hit = names.find(n => reExactAnyYear.test(String(n || '')));
    if (hit) return hit;
  }
  const fuzzy = {
    '产量': n => /产量/.test(n) && /日更/.test(n),
    '发货': n => /发货/.test(n) && /日更/.test(n),
    '拼混': n => /拼混/.test(n) && /日更/.test(n)
  }[kind];
  if (!fuzzy) return null;
  const found = names.find(n => fuzzy(String(n || '')));
  return found || null;
}
function excelSerialToDate(val){
  if (typeof val !== 'number' || val < 30000 || val > 60000) return null;
  const p = XLSX.SSF.parse_date_code(val);
  if (!p) return null;
  return new Date(p.y, p.m - 1, p.d);
}
function scanRowsForMonth(rows, maxRows = 12, maxCols = 40) {
  const rowLimit = Math.min((rows || []).length, maxRows);
  for (let ri = 0; ri < rowLimit; ri++) {
    const row = rows[ri] || [];
    const colLimit = Math.min(row.length, maxCols);
    for (let ci = 0; ci < colLimit; ci++) {
      const cell = row[ci];
      const fromText = parseMonthFromText(cell);
      if (fromText) return fromText;
      const dt = excelSerialToDate(cell);
      if (dt && !isNaN(dt.getTime())) return dt.getMonth() + 1;
    }
  }
  return null;
}
function inferMonthFromProductionRows(rows) {
  for (let i = (rows || []).length - 1; i >= 0; i--) {
    const row = rows[i];
    if (!row || typeof row[0] !== 'number' || row[0] <= 40000) continue;
    const dt = excelSerialToDate(row[0]);
    if (dt && !isNaN(dt.getTime())) return dt.getMonth() + 1;
  }
  return null;
}
function getPlanSheetName(wb) {
  if (!wb || !Array.isArray(wb.SheetNames)) return null;
  const meta = (wb.Workbook && Array.isArray(wb.Workbook.Sheets)) ? wb.Workbook.Sheets : [];
  const visibleNames = wb.SheetNames.filter((name, idx) => {
    const sheetMeta = meta[idx];
    return !sheetMeta || Number(sheetMeta.Hidden || 0) === 0;
  });
  if (visibleNames.includes('月度生产计划')) return '月度生产计划';
  return visibleNames.find(name => String(name || '').includes('生产计划')) || null;
}
function inferPlanMonthFromWorkbook(filePath, wb, planSheetName) {
  const fromFile = parseMonthFromFileName(filePath);
  if (fromFile) return fromFile;
  for (const name of (wb && wb.SheetNames) || []) {
    const fromSheet = parseMonthFromText(name);
    if (fromSheet) return fromSheet;
  }
  // 优先读生产进度表标题，如「2026年8月份生产进度表」
  const progressSheet = wb && wb.SheetNames ? wb.SheetNames.find(s => s === '生产进度表') : null;
  if (progressSheet) {
    const progressRows = XLSX.utils.sheet_to_json(wb.Sheets[progressSheet], { header: 1, defval: null, raw: true });
    const fromProgress = scanRowsForMonth(progressRows, 3, 8);
    if (fromProgress) return fromProgress;
  }
  if (planSheetName) {
    const planRows = XLSX.utils.sheet_to_json(wb.Sheets[planSheetName], { header: 1, defval: null, raw: true });
    const fromPlan = scanRowsForMonth(planRows, 12, 40);
    if (fromPlan) return fromPlan;
  }
  const prodSheet = wb && wb.SheetNames ? wb.SheetNames.find(s => s === '生产运营') : null;
  if (prodSheet) {
    const prodRows = XLSX.utils.sheet_to_json(wb.Sheets[prodSheet], { header: 1, defval: null, raw: true });
    const fromProd = inferMonthFromProductionRows(prodRows) || scanRowsForMonth(prodRows, 12, 20);
    if (fromProd) return fromProd;
  }
  return null;
}
function normalizePlanCode(val) {
  return String(val == null ? '' : val).trim().toUpperCase();
}
function normalizePlanWorkshopKey(val) {
  const s = normalizeWorkshopId(val);
  if (/^\d+$/.test(s)) return String(Number(s));
  return s.toUpperCase();
}
function getMonthlyPlanRowKey(plan) {
  return normalizePlanWorkshopKey(plan && plan.workshop) + '|' + normalizePlanCode(plan && plan.code);
}
function parseProgressPlanRows(rows) {
  const result = [];
  if (!(rows || []).length) return result;
  function normHead(v) {
    return String(v == null ? '' : v).replace(/\s+/g, '').toLowerCase().replace(/[（）()\[\]【】]/g, '');
  }
  function detectHeaderRowIdx() {
    let bestIdx = 1;
    let bestScore = -1;
    const maxScan = Math.min(rows.length, 12);
    for (let ri = 0; ri < maxScan; ri++) {
      const row = rows[ri] || [];
      const s = row.map(normHead).join('|');
      let score = 0;
      if (s.indexOf('工段') >= 0) score += 3;
      if (s.indexOf('产品') >= 0) score += 2;
      if (s.indexOf('计划') >= 0) score += 2;
      if (s.indexOf('实际') >= 0) score += 2;
      if (s.indexOf('区域') >= 0 || s.indexOf('部门') >= 0) score += 1;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = ri;
      }
    }
    return bestIdx;
  }
  const headerRowIdx = detectHeaderRowIdx();
  const header = rows[headerRowIdx] || [];
  function findCol(keys, fallback) {
    const ks = keys.map(normHead);
    for (let ci = 0; ci < header.length; ci++) {
      const s = normHead(header[ci]);
      if (!s) continue;
      let ok = true;
      for (let k = 0; k < ks.length; k++) {
        if (s.indexOf(ks[k]) < 0) {
          ok = false;
          break;
        }
      }
      if (ok) return ci;
    }
    return fallback;
  }
  let colWorkshop = findCol(['工段'], 0);
  let colCode = findCol(['产品编码'], -1);
  if (colCode < 0) colCode = findCol(['产品'], 1);
  if (colCode < 0) colCode = 1;
  let colCategory = findCol(['系列'], -1);
  if (colCategory < 0) colCategory = findCol(['分类'], -1);
  if (colCategory < 0) colCategory = 2;
  let colArea = findCol(['区域'], -1);
  if (colArea < 0) colArea = findCol(['部门'], -1);
  if (colArea < 0) colArea = 3;
  let colPlan = findCol(['计划', '产量'], -1);
  if (colPlan < 0) colPlan = findCol(['计划'], 4);
  if (colPlan < 0) colPlan = 4;
  let colActual = findCol(['实际', '入库'], -1);
  if (colActual < 0) colActual = findCol(['实际'], 5);
  if (colActual < 0) colActual = 5;
  for (let i = headerRowIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const workshop = String(row[colWorkshop] == null ? '' : row[colWorkshop]).trim();
    const code = normalizePlanCode(row[colCode]);
    if (!workshop || !code) continue;
    result.push({
      key: normalizePlanWorkshopKey(workshop) + '|' + code,
      workshop,
      code,
      area: String(row[colArea] == null ? '' : row[colArea]).trim(),
      category: String(row[colCategory] == null ? '' : row[colCategory]).trim(),
      planned: Math.round((Number(row[colPlan]) || 0) * 100) / 100,
      completed: Math.round((Number(row[colActual]) || 0) * 100) / 100
    });
  }
  return result;
}
function applyProgressRowsToPlans(plans, progressRows) {
  const progressMap = {};
  for (const row of (progressRows || [])) {
    if (row && row.key) progressMap[row.key] = row;
  }
  return (plans || []).map(plan => {
    const key = getMonthlyPlanRowKey(plan);
    const progress = progressMap[key];
    const next = Object.assign({}, plan);
    const cutoffDay = resolveMonthlyPlanCutoffDay(next.month, null);
    next.cutoffDay = cutoffDay;
    next.decomposed = Math.round(resolveMonthlyPlanDecomposedTon(next, cutoffDay) * 100) / 100;
    next.completed = 0;
    next.sourceProgressMatched = false;
    if (progress) {
      next.workshop = next.workshop || progress.workshop;
      next.area = String(next.area || progress.area || '').trim();
      next.category = String(next.category || progress.category || '').trim();
      next.completed = Math.round((Number(progress.completed) || 0) * 100) / 100;
      next.sourceProgressMatched = true;
    }
    return next;
  });
}
function sumMonthlyPlanDailyTon(daily, throughDay) {
  const list = daily || [];
  const end = Math.max(0, Math.min(Math.floor(Number(throughDay) || 0), list.length));
  let sumKg = 0;
  for (let i = 0; i < end; i++) sumKg += Number(list[i]) || 0;
  return Math.round((sumKg / 1000) * 100) / 100;
}
function hasMonthlyPlanDailyValues(daily) {
  for (let i = 0; i < (daily || []).length; i++) {
    if (Math.abs(Number(daily[i]) || 0) > 0) return true;
  }
  return false;
}
function resolveMonthlyPlanCutoffDay(month, deptData, nowDate) {
  const m = Number(month) || 0;
  const now = nowDate instanceof Date && !isNaN(nowDate.getTime()) ? nowDate : new Date();
  const curM = now.getMonth() + 1;
  let yesterday = now.getDate() - 1;
  if (yesterday < 1) yesterday = 0;
  if (m > 0 && m < curM) return 31;
  if (m > 0 && m > curM) return 0;
  let sapDay = 0;
  for (const row of ((deptData && deptData.daily) || [])) {
    if (!row || Math.abs(Number(row.sapIn) || 0) < 0.0001) continue;
    const serial = Number(row.date) || 0;
    if (serial < 40000) continue;
    const d = new Date((serial - 25569) * 86400 * 1000);
    if ((d.getMonth() + 1) !== (m || curM)) continue;
    const day = d.getDate();
    if (day > sapDay) sapDay = day;
  }
  let cutoff = yesterday;
  if (sapDay > 0) cutoff = cutoff > 0 ? Math.min(cutoff, sapDay) : sapDay;
  if (cutoff < 0) cutoff = 0;
  if (cutoff > 31) cutoff = 31;
  return cutoff;
}
function resolveMonthlyPlanDecomposedTon(plan, cutoffDay) {
  if (hasMonthlyPlanDailyValues(plan && plan.daily)) {
    return sumMonthlyPlanDailyTon(plan.daily, cutoffDay);
  }
  const sheetCutoff = Number(plan && plan.cutoffPlan) || 0;
  if (sheetCutoff > 0) return Math.round(sheetCutoff * 100) / 100;
  return Math.round((Number(plan && (plan.rawDecomposed != null ? plan.rawDecomposed : plan.decomposed)) || 0) * 100) / 100;
}
function parseMonthlyPlanRows(rows, month) {
  const planMonth = Number(month) || 0;
  const cutoffDay = resolveMonthlyPlanCutoffDay(planMonth, null);
  const plans = [];
  for (let i = 1; i < (rows || []).length; i++) {
    const row = rows[i];
    if (!row || !row[0]) continue;
    const code = String(row[0]).trim();
    if (!code) continue;
    const workshop = String(row[1] || '').trim();
    const area = String(row[2] || '').trim();
    const category = String(row[3] || '').trim();
    const mp = Number(row[4]) || 0;
    const rawDecomposed = Number(row[5]) || 0;
    const cutoffPlanSheet = Number(row[7]) || 0;
    const daily = [];
    const startCol = 8;
    for (let j = startCol; j < Math.min(row.length, startCol + 31); j++) daily.push(Number(row[j]) || 0);
    const cutoffPlan = hasMonthlyPlanDailyValues(daily)
      ? sumMonthlyPlanDailyTon(daily, cutoffDay)
      : cutoffPlanSheet;
    const decomposed = cutoffPlan || rawDecomposed || 0;
    // 即使月度计划为 0，只要有编码+工段（或分解量），也保留归属关系
    if (mp <= 0 && !workshop && Math.abs(decomposed) < 0.0001 && !hasMonthlyPlanDailyValues(daily)) continue;
    plans.push({
      month: planMonth,
      code,
      workshop,
      area,
      category,
      monthPlan: mp,
      rawDecomposed,
      cutoffPlanSheet,
      cutoffPlan,
      cutoffDay,
      decomposed,
      completed: 0,
      sourceProgressMatched: false,
      daily
    });
  }
  return plans;
}
function upsertMonthlyPlans(existingPlans, incomingPlans, month) {
  const targetMonth = Number(month) || 0;
  const existingMonthMap = {};
  for (const p of (existingPlans || [])) {
    const pm = Number(p && p.month) || 0;
    if (targetMonth > 0 && pm !== targetMonth) continue;
    existingMonthMap[getMonthlyPlanRowKey(p)] = p;
  }
  const mergedIncoming = (incomingPlans || []).map(p => {
    const prev = existingMonthMap[getMonthlyPlanRowKey(p)];
    if (!prev || p.sourceProgressMatched) return p;
    const next = Object.assign({}, p);
    if (prev.sourceProgressMatched) {
      next.decomposed = Math.round((Number(prev.decomposed) || 0) * 100) / 100;
      next.completed = Math.round((Number(prev.completed) || 0) * 100) / 100;
      next.sourceProgressMatched = true;
    }
    return next;
  });
  const keep = (existingPlans || []).filter(p => {
    const pm = Number(p && p.month) || 0;
    if (targetMonth > 0) return pm !== targetMonth;
    return true;
  });
  return keep.concat(mergedIncoming);
}
function normalizeWorkshopId(val) {
  return String(val == null ? '' : val).trim().replace(/工段/g, '').trim();
}

/** 制造一部 A/B/C 区：运行计划工段（含合并写法）→ 区域 */
const DEPT1_RUN_PLAN_AREA_BY_WS = {
  '101': '制造C区',
  '601': '制造C区',
  '602': '制造C区',
  '601602': '制造C区',
  '301': '制造B区',
  '302': '制造B区',
  '301302': '制造B区',
  '306': '制造B区',
  '501': '制造B区',
  '502': '制造B区',
  '403': '制造A区',
  '701': '制造A区',
  '901': '制造A区'
};

function resolveDept1RunPlanArea(workshop) {
  const key = normalizeWorkshopId(workshop).replace(/[\/\s_-]/g, '');
  if (DEPT1_RUN_PLAN_AREA_BY_WS[key]) return DEPT1_RUN_PLAN_AREA_BY_WS[key];
  const digits = String(key || '').match(/^\d{3}/);
  if (digits && DEPT1_RUN_PLAN_AREA_BY_WS[digits[0]]) return DEPT1_RUN_PLAN_AREA_BY_WS[digits[0]];
  return '';
}

function inferRunPlanWorkshop(fileName, titleText) {
  const t = String(titleText || '') + ' ' + String(fileName || '');
  if (/一车间/.test(t)) return '101';
  if (/301\s*302|301302/.test(t)) return '301302';
  if (/601\s*[、,\/]?\s*602|601602|601、602/.test(t)) return '601602';
  const m = t.match(/(\d{3})\s*工段/) || t.match(/(\d{3})工段/);
  if (m) return m[1];
  const m2 = path.basename(fileName || '').match(/(\d{3,6})/);
  return m2 ? m2[1] : '';
}

function pickRunPlanSheetName(wb, month) {
  const names = (wb && wb.SheetNames) || [];
  if (!names.length) return null;
  const m = Number(month) || 0;
  if (m > 0) {
    const hit = names.find((n) => {
      const fromName = parseMonthFromText(n);
      return fromName === m;
    });
    if (hit) return hit;
  }
  return names.find((n) => /产量计划/.test(String(n || ''))) || names[0];
}

function findHeaderRowIndex(rows) {
  for (let i = 0; i < Math.min((rows || []).length, 8); i++) {
    const r = rows[i] || [];
    const joined = r.map((c) => String(c == null ? '' : c)).join('|');
    if (/产品编码/.test(joined) || (/产品名称/.test(joined) && /吨|计划/.test(joined))) return i;
  }
  return -1;
}

function findDayStartCol(headerRow) {
  const hdr = headerRow || [];
  for (let j = 0; j < hdr.length; j++) {
    if (hdr[j] === 1 || hdr[j] === '1') return j;
  }
  return -1;
}

/** 日列统一存 kg（与看板「月度生产计划」日列一致） */
function normalizeRunPlanDailyToKg(dailyVals, planTon) {
  const daily = (dailyVals || []).slice(0, 31).map((v) => Number(v) || 0);
  while (daily.length < 31) daily.push(0);
  const maxAbs = daily.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const sum = daily.reduce((s, v) => s + v, 0);
  const plan = Number(planTon) || 0;
  // 日列已是 kg（常见 几百～几千）；或合计远大于计划吨
  if (maxAbs > 50 || (plan > 0 && sum > plan * 5)) return daily.map((v) => Math.round(v * 100) / 100);
  // 日列是吨（701/403「重量」行）
  if (maxAbs > 0) return daily.map((v) => Math.round(v * 1000 * 100) / 100);
  return daily;
}

function inferCategoryFromRunPlanName(name, code, metaByCode) {
  const meta = metaByCode && metaByCode[normalizePlanCode(code)];
  if (meta && meta.category) return meta.category;
  const raw = String(name == null ? '' : name).trim();
  if (!raw || /^[A-Z]{2,}/i.test(raw)) return '';
  // 口称数字/简称：67、180FB、166 0、8G
  const m = raw.match(/(\d{2,3}[A-Z0-9]*)/i);
  if (m) return m[1].toUpperCase();
  return raw.slice(0, 12);
}

function parseRunPlanSheetRows(rows, month, workshop, fileName, metaByCode) {
  const planMonth = Number(month) || 0;
  const plans = [];
  const headerIdx = findHeaderRowIndex(rows);
  if (headerIdx < 0) return plans;
  const hdr = rows[headerIdx] || [];
  const dayStart = findDayStartCol(hdr);
  const hdr0 = String(hdr[0] == null ? '' : hdr[0]);

  // 一车间版：产品名称 | 单批得量 | 吨数 | 批次 | 1..31(kg)
  if (/产品名称/.test(hdr0) && String(hdr[2] == null ? '' : hdr[2]).indexOf('吨') >= 0) {
    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r) continue;
      const code = normalizePlanCode(r[0]);
      if (!code || code === '合计' || code === '完成') break;
      if (!/^[A-Z]{2,}/.test(code)) continue;
      const planTon = Number(r[2]) || 0;
      const rawDaily = [];
      for (let d = 4; d <= 34; d++) rawDaily.push(Number(r[d]) || 0);
      const daily = normalizeRunPlanDailyToKg(rawDaily, planTon);
      const dailyTon = daily.reduce((s, v) => s + v, 0) / 1000;
      if (planTon <= 0 && dailyTon < 0.01) continue;
      const monthPlan = planTon > 0 ? planTon : Math.round(dailyTon * 100) / 100;
      const meta = (metaByCode && metaByCode[code]) || {};
      plans.push({
        month: planMonth,
        code,
        workshop: workshop || meta.workshop || '',
        area: resolveDept1RunPlanArea(workshop) || meta.area || '',
        category: meta.category || '',
        monthPlan,
        rawDecomposed: Math.round(dailyTon * 100) / 100,
        cutoffPlanSheet: 0,
        cutoffPlan: 0,
        cutoffDay: 0,
        decomposed: Math.round((dailyTon || monthPlan) * 100) / 100,
        completed: 0,
        sourceProgressMatched: false,
        daily,
        sourceRunPlanFile: path.basename(fileName || '')
      });
    }
    return plans;
  }

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r) continue;
    const c0 = normalizePlanCode(r[0]);
    const c1 = normalizePlanCode(r[1]);
    if (/产品编码|合计|备注|异常|日入库|完成|差值|平均|人均/.test(c0)) continue;

    let code = '';
    let name = '';
    let planTon = 0;
    // [排序, 编码, 名称, 计划产量, 单批得量, ...]
    if ((r[0] == null || typeof r[0] === 'number' || /^\d+$/.test(String(r[0] || ''))) && /^[A-Z]{2,}/.test(c1)) {
      code = c1;
      name = String(r[2] == null ? '' : r[2]).trim();
      planTon = Number(r[3]) || 0;
    } else if (/^[A-Z]{2,}/.test(c0)) {
      code = c0;
      name = String(r[1] == null ? '' : r[1]).trim();
      planTon = Number(r[2]) || 0;
    } else {
      continue;
    }

    let weightRow = null;
    for (let k = i; k <= i + 3 && k < rows.length; k++) {
      const rr = rows[k];
      if (!rr) continue;
      const labs = rr.map((x) => String(x == null ? '' : x).replace(/\s/g, ''));
      if (labs.some((x) => /^重量/.test(x) || x === '重量总量' || x === '重量')) {
        weightRow = rr;
        break;
      }
    }
    if (!weightRow) continue;

    const labs = weightRow.map((x) => String(x == null ? '' : x).replace(/\s/g, ''));
    const labelIdx = labs.findIndex((x) => /重量/.test(x));
    const totalCol = dayStart > 0 ? dayStart - 1 : (labelIdx >= 0 ? labelIdx + 1 : 5);
    const start = dayStart > 0 ? dayStart : (labelIdx >= 0 ? labelIdx + 2 : totalCol + 1);
    const rawDaily = [];
    for (let d = 0; d < 31; d++) rawDaily.push(Number(weightRow[start + d]) || 0);
    const weightTotal = Number(weightRow[totalCol]) || 0;
    // 计划吨优先取「计划产量」列；否则用重量合计（可能是吨或 kg）
    let monthPlan = planTon;
    if (!(monthPlan > 0) && weightTotal > 0) {
      monthPlan = weightTotal > 500 ? weightTotal / 1000 : weightTotal;
    }
    const daily = normalizeRunPlanDailyToKg(rawDaily, monthPlan);
    const dailyTon = daily.reduce((s, v) => s + v, 0) / 1000;
    if (!(monthPlan > 0) && dailyTon < 0.01) continue;
    if (!(monthPlan > 0)) monthPlan = Math.round(dailyTon * 100) / 100;

    const meta = (metaByCode && metaByCode[code]) || {};
    plans.push({
      month: planMonth,
      code,
      workshop: workshop || meta.workshop || '',
      area: resolveDept1RunPlanArea(workshop) || meta.area || '',
      category: inferCategoryFromRunPlanName(name, code, metaByCode) || meta.category || '',
      monthPlan: Math.round(monthPlan * 100) / 100,
      rawDecomposed: Math.round(dailyTon * 100) / 100,
      cutoffPlanSheet: 0,
      cutoffPlan: 0,
      cutoffDay: 0,
      decomposed: Math.round((dailyTon || monthPlan) * 100) / 100,
      completed: 0,
      sourceProgressMatched: false,
      daily,
      sourceRunPlanFile: path.basename(fileName || '')
    });
  }
  return plans;
}

function buildPlanMetaByCode(existingPlans) {
  const map = {};
  (existingPlans || []).forEach((p) => {
    const code = normalizePlanCode(p && p.code);
    if (!code) return;
    if (!map[code]) {
      map[code] = {
        workshop: String((p && p.workshop) || '').trim(),
        area: String((p && p.area) || '').trim(),
        category: String((p && p.category) || '').trim()
      };
      return;
    }
    if (!map[code].area && p.area) map[code].area = String(p.area).trim();
    if (!map[code].category && p.category) map[code].category = String(p.category).trim();
  });
  return map;
}

function listProductionRunPlanMonthDirs() {
  const root = path.join(SRC, '生产运行计划');
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((ent) => ent.isDirectory())
    .map((ent) => {
      const month = parseMonthFromText(ent.name);
      return month ? { month, dir: path.join(root, ent.name), name: ent.name } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.month - b.month);
}

/** 运营看板（二部常用）与工段「计划分解」区分：有仪表盘/月度生产计划等 sheet */
function isOpsBoardWorkbook(wb) {
  const names = (wb && wb.SheetNames) || [];
  if (!names.length) return false;
  if (names.indexOf('月度生产计划') >= 0) return true;
  if (names.indexOf('生产进度表') >= 0 && names.indexOf('仪表盘') >= 0) return true;
  if (names.indexOf('仪表盘') >= 0 && names.indexOf('OA入库') >= 0) return true;
  return false;
}

function forceMonthlyPlanMonth(plans, month) {
  const m = Number(month) || 0;
  if (!m) return (plans || []).map((p) => Object.assign({}, p));
  return (plans || []).map((p) => Object.assign({}, p, { month: m }));
}

/**
 * 部分工段计划：只替换「本批文件覆盖到的工段」，同月其它工段计划保留，便于陆续补文件。
 * 无工段信息的行按整月替换侧处理（少见）。
 */
function mergeMonthlyPlansByWorkshops(existingPlans, incomingPlans) {
  const incoming = (incomingPlans || []).map((p) => Object.assign({}, p));
  if (!incoming.length) return (existingPlans || []).slice();
  const months = new Set(incoming.map((p) => Number(p && p.month) || 0).filter(Boolean));
  const workshopsByMonth = {};
  let hasBlankWorkshop = false;
  incoming.forEach((p) => {
    const m = Number(p && p.month) || 0;
    if (!m) return;
    const w = normalizePlanWorkshopKey(p && p.workshop);
    if (!w) {
      hasBlankWorkshop = true;
      return;
    }
    if (!workshopsByMonth[m]) workshopsByMonth[m] = new Set();
    workshopsByMonth[m].add(w);
  });
  const keep = (existingPlans || []).filter((p) => {
    const m = Number(p && p.month) || 0;
    if (!months.has(m)) return true;
    if (hasBlankWorkshop && months.has(m)) return false;
    const w = normalizePlanWorkshopKey(p && p.workshop);
    const covered = workshopsByMonth[m];
    if (covered && covered.has(w)) return false;
    return true;
  });
  const byKey = new Map();
  keep.forEach((p) => byKey.set(getMonthlyPlanRowKey(p), p));
  incoming.forEach((p) => byKey.set(getMonthlyPlanRowKey(p), p));
  return Array.from(byKey.values());
}

function parseProductionRunPlanMonthDir(monthDir, month, metaByCode) {
  const files = fs.readdirSync(monthDir)
    .filter((f) => /\.xlsx?$/i.test(f) && !f.startsWith('~$'))
    .map((f) => path.join(monthDir, f));
  const all = [];
  const usedFiles = [];
  const skippedBoards = [];
  for (const fp of files) {
    try {
      const wb = XLSX.readFile(fp);
      // 二部运营看板放在同目录：不走工段计划分解解析
      if (isOpsBoardWorkbook(wb)) {
        skippedBoards.push(path.basename(fp));
        continue;
      }
      const sheetName = pickRunPlanSheetName(wb, month);
      if (!sheetName || !wb.Sheets[sheetName]) continue;
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: null, raw: true });
      const title = String((rows[0] && (rows[0][0] || rows[0][1])) || '');
      const workshop = inferRunPlanWorkshop(fp, title);
      const plans = parseRunPlanSheetRows(rows, month, workshop, fp, metaByCode);
      if (!plans.length) {
        console.warn('  [WARN] 生产运行计划无有效行:', path.basename(fp), 'sheet=' + sheetName);
        continue;
      }
      all.push(...plans);
      usedFiles.push(path.basename(fp));
    } catch (err) {
      console.warn('  [WARN] 解析生产运行计划失败', path.basename(fp) + ':', err && err.message);
    }
  }
  // 同月同工段同编码：后文件覆盖（一般一月一工段一文件）；允许目录内只有部分工段
  const byKey = new Map();
  all.forEach((p) => {
    byKey.set(getMonthlyPlanRowKey(p), p);
  });
  return {
    month: Number(month) || 0,
    plans: Array.from(byKey.values()),
    files: usedFiles,
    skippedBoards
  };
}

/**
 * 制造一部：用「生产运行计划/{月}/」各工段计划分解合并进该月 monthlyPlan（支持只交部分工段）。
 * 制造二部看板格式另走 applyDept2BoardsFromRunPlanDirs。
 */
/** 强制读看板「月度生产计划」（含 auto）。仅写入切换快照，不改主流程对 auto 计划的不信任策略。 */
function parseBoardMonthlyPlanForToggle(filePath, forcedMonth) {
  if (!filePath || !fs.existsSync(filePath)) {
    return { monthlyPlan: [], planMonthImported: 0, fileName: '' };
  }
  const wb = XLSX.readFile(filePath);
  const planSheet = getPlanSheetName(wb);
  if (!planSheet) return { monthlyPlan: [], planMonthImported: 0, fileName: path.basename(filePath) };
  let planMonth = Number(forcedMonth) || 0;
  if (!planMonth) {
    planMonth = inferPlanMonthFromWorkbook(filePath, wb, planSheet);
  }
  if (!planMonth) {
    planMonth = parseMonthFromFileName(filePath) || parseMonthFromText(path.basename(filePath)) || 0;
  }
  // 目录月优先时，进度表标题也可能带正确月份
  if (!planMonth) {
    const progressSheet = wb.SheetNames.find((s) => s === '生产进度表');
    if (progressSheet) {
      const progressRows = XLSX.utils.sheet_to_json(wb.Sheets[progressSheet], { header: 1, defval: null, raw: true });
      const title = String((progressRows[0] && progressRows[0][0]) || '');
      planMonth = parseMonthFromText(title) || 0;
    }
  }
  if (!planMonth) return { monthlyPlan: [], planMonthImported: 0, fileName: path.basename(filePath) };
  const planRows = XLSX.utils.sheet_to_json(wb.Sheets[planSheet], { header: 1, defval: null, raw: true });
  let plans = parseMonthlyPlanRows(planRows, planMonth);
  const progressSheet = wb.SheetNames.find(s => s === '生产进度表');
  if (progressSheet) {
    const progressRows = XLSX.utils.sheet_to_json(wb.Sheets[progressSheet], { header: 1, defval: null, raw: true });
    plans = applyProgressRowsToPlans(plans, parseProgressPlanRows(progressRows));
  }
  if (Number(forcedMonth) > 0) {
    plans = forceMonthlyPlanMonth(plans, forcedMonth);
    planMonth = Number(forcedMonth);
  }
  return { monthlyPlan: plans, planMonthImported: planMonth, fileName: path.basename(filePath) };
}

function applyDept1ProductionRunPlans(dept) {
  if (!dept) return null;
  const monthDirs = listProductionRunPlanMonthDirs();
  if (!monthDirs.length) return null;
  // 覆盖前快照：若调用方已预写入看板计划，则保留；否则用当前 monthlyPlan
  if (!(dept.monthlyPlanManual && dept.monthlyPlanManual.length)) {
    dept.monthlyPlanManual = JSON.parse(JSON.stringify(dept.monthlyPlan || []));
  }
  const metaByCode = buildPlanMetaByCode(dept.monthlyPlan || []);
  let applied = [];
  const runRows = [];
  monthDirs.forEach((item) => {
    const parsed = parseProductionRunPlanMonthDir(item.dir, item.month, metaByCode);
    if ((parsed.skippedBoards || []).length) {
      console.log(
        '  生产运行计划/' + item.month + '月: 跳过运营看板 ' + parsed.skippedBoards.length +
        ' 个（改走二部看板路径）: ' + parsed.skippedBoards.join(', ')
      );
    }
    if (!(parsed.plans || []).length) return;
    // 部分工段：只替换本批已交工段，其它工段等后续文件补上
    dept.monthlyPlan = mergeMonthlyPlansByWorkshops(dept.monthlyPlan || [], parsed.plans);
    dept.planMonthImported = parsed.month;
    runRows.push(...parsed.plans);
    applied.push({
      month: parsed.month,
      rows: parsed.plans.length,
      ton: Math.round(parsed.plans.reduce((s, p) => s + (Number(p.monthPlan) || 0), 0) * 100) / 100,
      files: parsed.files
    });
  });
  if (!applied.length) return null;
  // 全量重建运行计划快照（目录内有几份工段就收录几份）
  dept.monthlyPlanRun = runRows;
  const latest = applied[applied.length - 1];
  dept.planSourceFileName = '生产运行计划/' + latest.month + '月（' + latest.files.length + '个工段文件）';
  dept.planFileName = dept.planSourceFileName;
  dept.planSourceUpdatedAt = new Date().toISOString();
  dept.planSourceKind = 'production_run_plan';
  return applied;
}

/**
 * 制造二部：仍用「运营看板」格式，可放在「生产运行计划/{月}/」里与一部工段文件并存。
 * 只合并月度计划（不强行盖 OA），月份以目录月为准（文件名可能仍写上月）。
 */
function applyDept2BoardsFromRunPlanDirs(dept) {
  if (!dept) return null;
  const monthDirs = listProductionRunPlanMonthDirs();
  if (!monthDirs.length) return null;
  if (!(dept.monthlyPlanManual && dept.monthlyPlanManual.length)) {
    dept.monthlyPlanManual = JSON.parse(JSON.stringify(dept.monthlyPlan || []));
  }
  const applied = [];
  const runRows = [];
  monthDirs.forEach((item) => {
    const files = fs.readdirSync(item.dir)
      .filter((f) => /\.xlsx?$/i.test(f) && !f.startsWith('~$'))
      .map((f) => path.join(item.dir, f));
    const monthPlans = [];
    const used = [];
    files.forEach((fp) => {
      try {
        const wb = XLSX.readFile(fp);
        if (!isOpsBoardWorkbook(wb)) return;
        // 文件名带「制造一部」的不归二部
        if (/制造一部/.test(path.basename(fp)) && !/制造二部/.test(path.basename(fp))) return;
        const parsed = parseBoardMonthlyPlanForToggle(fp, item.month);
        if (!(parsed.monthlyPlan || []).length) {
          console.warn('  [WARN] 生产运行计划二部看板无计划行:', path.basename(fp));
          return;
        }
        const tagged = parsed.monthlyPlan.map((p) => Object.assign({}, p, {
          sourceRunPlanFile: path.basename(fp)
        }));
        monthPlans.push(...tagged);
        used.push(path.basename(fp));
      } catch (err) {
        console.warn('  [WARN] 解析二部运行计划看板失败', path.basename(fp) + ':', err && err.message);
      }
    });
    if (!monthPlans.length) return;
    const byKey = new Map();
    monthPlans.forEach((p) => byKey.set(getMonthlyPlanRowKey(p), p));
    const plans = Array.from(byKey.values());
    dept.monthlyPlan = mergeMonthlyPlansByWorkshops(dept.monthlyPlan || [], plans);
    dept.planMonthImported = item.month;
    runRows.push(...plans);
    applied.push({
      month: item.month,
      rows: plans.length,
      ton: Math.round(plans.reduce((s, p) => s + (Number(p.monthPlan) || 0), 0) * 100) / 100,
      files: used
    });
  });
  if (!applied.length) return null;
  const prevRun = (dept.monthlyPlanRun || []).filter((p) => {
    const m = Number(p && p.month) || 0;
    return !applied.some((a) => a.month === m);
  });
  dept.monthlyPlanRun = prevRun.concat(runRows);
  const latest = applied[applied.length - 1];
  dept.planSourceFileName = '生产运行计划/' + latest.month + '月（二部看板 ' + latest.files.length + ' 个）';
  dept.planFileName = dept.planSourceFileName;
  dept.planSourceUpdatedAt = new Date().toISOString();
  dept.planSourceKind = 'production_run_plan';
  return applied;
}

function appendUniqueReasonText(base, reason) {
  const text = String(base || '').trim();
  const next = String(reason || '').trim();
  if (!next) return text;
  if (!text) return next;
  const items = text.split('；').map(x => String(x || '').trim()).filter(Boolean);
  if (items.indexOf(next) >= 0) return text;
  items.push(next);
  return items.join('；');
}
function hasWorkshopBreakdownValue(row) {
  if (!row) return false;
  return Math.abs(Number(row.planned) || 0) > 0
    || Math.abs(Number(row.actual) || 0) > 0
    || Math.abs(Number(row.sap) || 0) > 0
    || Math.abs(Number(row.deviation) || 0) > 0;
}
function keepWorkshopProductRow(row) {
  if (!row) return false;
  if (String(row.code == null ? '' : row.code).trim()) return true;
  return hasWorkshopBreakdownValue(row);
}
function parseWorkshopReasonOverridesFromSheetData(data) {
  if (!Array.isArray(data) || data.length <= 0) return {};
  function normalizeReasonText(value) {
    const text = String(value == null ? '' : value).trim();
    return /[\u4e00-\u9fa5A-Za-z]/.test(text) ? text : '';
  }
  function normHead(v) {
    return String(v == null ? '' : v).replace(/\s+/g, '').toLowerCase().replace(/[（）()\[\]【】]/g, '');
  }
  function detectHeaderRowIdx() {
    let bestIdx = -1;
    let bestScore = -1;
    const maxScan = Math.min(data.length, 40);
    for (let ri = 0; ri < maxScan; ri++) {
      const row = data[ri] || [];
      const s = row.map(normHead).join('|');
      let score = 0;
      if (s.indexOf('工段') >= 0) score += 3;
      if (s.indexOf('原因') >= 0 || s.indexOf('备注') >= 0) score += 2;
      if (s.indexOf('异常') >= 0 || s.indexOf('偏差') >= 0) score += 1;
      if (s.indexOf('分析') >= 0) score += 1;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = ri;
      }
    }
    return bestScore > 0 ? bestIdx : -1;
  }
  function findCol(header, keys, fallback) {
    const ks = keys.map(normHead);
    for (let ci = 0; ci < header.length; ci++) {
      const s = normHead(header[ci]);
      if (!s) continue;
      let ok = true;
      for (let k = 0; k < ks.length; k++) {
        if (s.indexOf(ks[k]) < 0) {
          ok = false;
          break;
        }
      }
      if (ok) return ci;
    }
    return fallback;
  }
  const headerRowIdx = detectHeaderRowIdx();
  if (headerRowIdx < 0) return {};
  const header = data[headerRowIdx] || [];
  let colWorkshop = findCol(header, ['工段'], -1);
  if (colWorkshop < 0) colWorkshop = 0;
  let colReason = findCol(header, ['异常', '原因'], -1);
  if (colReason < 0) colReason = findCol(header, ['偏差', '原因'], -1);
  if (colReason < 0) colReason = findCol(header, ['原因', '分析'], -1);
  if (colReason < 0) colReason = findCol(header, ['原因'], -1);
  if (colReason < 0) colReason = findCol(header, ['备注'], -1);
  if (colReason < 0) return {};
  const overrides = {};
  for (let i = headerRowIdx + 1; i < data.length; i++) {
    const row = data[i];
    if (!row) continue;
    const wid = normalizeWorkshopId(row[colWorkshop]);
    if (!wid) continue;
    const reason = normalizeReasonText(row[colReason]);
    if (!reason) continue;
    overrides[wid] = appendUniqueReasonText(overrides[wid], reason);
  }
  return overrides;
}
function parseWorkshopReasonOverridesFromWorkbook(filePath) {
  const wb = XLSX.readFile(filePath);
  const overrides = {};
  const targetSheets = wb.SheetNames.filter(name => name === '生产进度表' || String(name || '').indexOf('差异分析') >= 0);
  targetSheets.forEach(sheetName => {
    const data = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: null });
    const parsed = parseWorkshopReasonOverridesFromSheetData(data);
    Object.keys(parsed).forEach(wid => {
      overrides[wid] = appendUniqueReasonText(overrides[wid], parsed[wid]);
    });
  });
  return overrides;
}
function applyWorkshopReasonOverrides(dept, overrides) {
  if (!dept || !overrides) return;
  dept.manualExceptionMap = Object.assign({}, overrides);
  const wsMap = {};
  (dept.workshops || []).forEach(w => {
    const wid = normalizeWorkshopId(w && w.id);
    if (wid) wsMap[wid] = w;
  });
  Object.keys(overrides).forEach(wid => {
    if (wsMap[wid] && overrides[wid]) wsMap[wid].reason = String(overrides[wid] || '').trim();
  });
}
function cloneBreakdownRows(rows) {
  return (rows || []).map(row => Object.assign({}, row));
}
function sumBreakdownField(rows, field) {
  return Math.round((rows || []).reduce((sum, row) => sum + (Number(row && row[field]) || 0), 0) * 100) / 100;
}
function backfillBreakdownSap(rows, totalSap) {
  const list = cloneBreakdownRows(rows);
  const sapTotal = Math.round((Number(totalSap) || 0) * 100) / 100;
  if (!list.length || sapTotal <= 0) return list;
  if (sumBreakdownField(list, 'sap') > 0) return list;
  const actualTotal = sumBreakdownField(list, 'actual');
  const plannedTotal = sumBreakdownField(list, 'planned');
  const weightField = actualTotal > 0 ? 'actual' : (plannedTotal > 0 ? 'planned' : '');
  const denominator = weightField ? sumBreakdownField(list, weightField) : 0;
  if (denominator <= 0) return list;
  let allocated = 0;
  return list.map((row, idx) => {
    const next = Object.assign({}, row);
    const isLast = idx === list.length - 1;
    const weight = (Number(next && next[weightField]) || 0) / denominator;
    const sap = isLast ? Math.round((sapTotal - allocated) * 100) / 100 : Math.round(sapTotal * weight * 100) / 100;
    allocated = Math.round((allocated + sap) * 100) / 100;
    next.sap = sap;
    return next;
  });
}
function mergeBreakdownActualOnly(baseRows, supplementRows, getKey) {
  const baseList = cloneBreakdownRows(baseRows);
  if (!baseList.length || !(supplementRows || []).length) return baseList;
  const supplementMap = {};
  (supplementRows || []).forEach(row => {
    const key = getKey(row);
    if (!key) return;
    supplementMap[key] = row;
  });
  return baseList.map(row => {
    const key = getKey(row);
    const supplement = key ? supplementMap[key] : null;
    const next = Object.assign({}, row);
    // OA 以手工补充为准（有匹配行即覆盖，含 0）
    if (supplement) {
      next.actual = Math.round((Number(supplement.actual) || 0) * 100) / 100;
    }
    next.deviation = Math.round(((Number(next.actual) || 0) - (Number(next.planned) || 0)) * 100) / 100;
    return next;
  });
}
function mergeDailySupplement(baseDaily, supplementDaily) {
  const map = {};
  (baseDaily || []).forEach(row => {
    const key = Number(row && row.date) || 0;
    if (!key) return;
    map[key] = Object.assign({}, row);
  });
  (supplementDaily || []).forEach(row => {
    const key = Number(row && row.date) || 0;
    if (!key) return;
    const manualActual = Number(row && row.actualIn) || 0;
    if (!map[key]) {
      map[key] = {
        date: key,
        sapIn: 0,
        actualIn: Math.round(manualActual * 100) / 100,
        planIn: Math.round((Number(row && row.planIn) || 0) * 100) / 100,
        ship: 0,
        cumActual: 0,
        cumPlan: 0,
        diff: 0
      };
      return;
    }
    // OA 入库只认手工补充；SAP/计划仍保留 auto
    map[key].actualIn = Math.round(manualActual * 100) / 100;
  });
  return Object.values(map)
    .sort((a, b) => (Number(a && a.date) || 0) - (Number(b && b.date) || 0))
    .map(row => {
      const next = Object.assign({}, row);
      next.sapIn = Math.round((Number(next.sapIn) || 0) * 100) / 100;
      next.actualIn = Math.round((Number(next.actualIn) || 0) * 100) / 100;
      next.planIn = Math.round((Number(next.planIn) || 0) * 100) / 100;
      next.ship = Math.round((Number(next.ship) || 0) * 100) / 100;
      next.cumActual = Math.round((Number(next.cumActual) || 0) * 100) / 100;
      next.cumPlan = Math.round((Number(next.cumPlan) || 0) * 100) / 100;
      next.diff = Math.round(((Number(next.actualIn) || 0) - (Number(next.planIn) || 0)) * 100) / 100;
      return next;
    });
}
function recalcMonthlyActualFromDaily(monthly, daily) {
  const next = (monthly && monthly.length ? monthly : Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    dye: 0,
    actual: 0,
    mix: 0,
    powder: 0,
    logistics: 0,
    sales: 0
  }))).map(item => Object.assign({}, item));
  const actualMap = {};
  (daily || []).forEach(row => {
    const serial = Number(row && row.date) || 0;
    if (!serial) return;
    const dt = new Date((serial - 25569) * 86400 * 1000);
    const mon = dt.getMonth() + 1;
    if (mon < 1 || mon > 12) return;
    actualMap[mon] = (actualMap[mon] || 0) + (Number(row.actualIn) || 0);
  });
  next.forEach((item, idx) => {
    const mon = Number(item && item.month) || (idx + 1);
    item.month = mon;
    item.actual = Math.round((actualMap[mon] || 0) * 100) / 100;
  });
  return next;
}
function replaceMonthlyPlansByMonths(existingPlans, incomingPlans) {
  const months = Array.from(new Set((incomingPlans || []).map(p => Number(p && p.month) || 0).filter(Boolean)));
  if (!months.length) return (existingPlans || []).slice();
  const keep = (existingPlans || []).filter(p => months.indexOf(Number(p && p.month) || 0) < 0);
  return keep.concat((incomingPlans || []).map(p => Object.assign({}, p)));
}
function mergeWorkshopSupplement(baseWorkshops, supplementWorkshops) {
  const mergedMap = {};
  (baseWorkshops || []).forEach(w => {
    const wid = normalizeWorkshopId(w && w.id);
    if (!wid) return;
    mergedMap[wid] = Object.assign({}, w, {
      categories: (w && w.categories || []).slice(),
      details: cloneBreakdownRows(w && w.details),
      products: cloneBreakdownRows(w && w.products)
    });
  });
  (supplementWorkshops || []).forEach(sw => {
    const wid = normalizeWorkshopId(sw && sw.id);
    if (!wid) return;
    const base = mergedMap[wid];
    if (!base) return;
    const manualActual = Number(sw && sw.actual) || 0;
    const baseSap = Number(base && base.sap) || 0;
    const next = Object.assign({}, base, {
      id: wid,
      category: String(base.category || sw.category || '').trim(),
      zone: String(base.zone || sw.zone || '').trim(),
      planned: Math.round((Number(base.planned) || 0) * 100) / 100,
      reason: appendUniqueReasonText(sw && sw.reason, base && base.reason)
    });
    next.details = mergeBreakdownActualOnly(base && base.details, sw && sw.details, row => String(row && row.category || '').trim());
    next.products = mergeBreakdownActualOnly(base && base.products, sw && sw.products, row => {
      const code = String(row && row.code || '').trim();
      const category = String(row && row.category || '').trim();
      return code ? (code + '|' + category) : '';
    });
    if (!(next.categories && next.categories.length) && (sw && sw.categories || []).length > 0) {
      next.categories = (sw.categories || []).slice();
    }
    const detailActual = sumBreakdownField(next.details, 'actual');
    const productActual = sumBreakdownField(next.products, 'actual');
    // 工段在手工补充中出现时，OA 以手工为准
    const actual = Math.abs(productActual) > 0 ? productActual
      : Math.abs(detailActual) > 0 ? detailActual
      : manualActual;
    const sap = baseSap;
    next.actual = Math.round(actual * 100) / 100;
    next.sap = Math.round(sap * 100) / 100;
    next.details = backfillBreakdownSap(next.details, next.sap);
    next.products = backfillBreakdownSap(next.products, next.sap);
    next.deviation = Math.round(((Number(next.actual) || 0) - (Number(next.planned) || 0)) * 100) / 100;
    next.deviationRate = next.planned > 0 ? Math.round(next.deviation / next.planned * 1000) / 10 : 0;
    mergedMap[wid] = next;
  });
  return Object.values(mergedMap).sort((a, b) => String(a.id || '').localeCompare(String(b.id || ''), 'zh-Hans-CN', { numeric: true }));
}
function applyManualDeptSupplement(baseDept, manualDept, manualFilePath) {
  if (!baseDept || !manualDept) return;
  const nowIso = new Date().toISOString();
  if ((manualDept.daily || []).length > 0) {
    baseDept.daily = mergeDailySupplement(baseDept.daily || [], manualDept.daily || []);
  }
  if ((manualDept.monthly || []).length > 0) {
    if (!(baseDept.monthly || []).length) {
      baseDept.monthly = (manualDept.monthly || []).map(row => Object.assign({}, row));
    } else if ((manualDept.daily || []).length > 0 || (baseDept.daily || []).length > 0) {
      baseDept.monthly = recalcMonthlyActualFromDaily(baseDept.monthly || manualDept.monthly, baseDept.daily || []);
    } else {
      baseDept.monthly = (baseDept.monthly || []).map((item, idx) => {
        const manualItem = (manualDept.monthly || [])[idx];
        const next = Object.assign({}, item);
        // 无日数据时，月度 OA(actual) 仍以手工补充为准
        if (manualItem) {
          next.actual = Math.round((Number(manualItem.actual) || 0) * 100) / 100;
        }
        return next;
      });
    }
  } else if ((baseDept.daily || []).length > 0) {
    baseDept.monthly = recalcMonthlyActualFromDaily(baseDept.monthly || [], baseDept.daily || []);
  }
  // 手工补充版：按月替换月度生产计划（即使缺少生产进度表）
  if ((manualDept.monthlyPlan || []).length > 0) {
    baseDept.monthlyPlan = replaceMonthlyPlansByMonths(baseDept.monthlyPlan || [], manualDept.monthlyPlan || []);
    const manualName = path.basename(manualFilePath || '');
    baseDept.planFileName = manualName + '（手工补充）';
    baseDept.planSourceFileName = manualName;
    baseDept.planSourceUpdatedAt = nowIso;
    const months = (manualDept.monthlyPlan || []).map(p => Number(p && p.month) || 0).filter(Boolean);
    if (months.length) baseDept.planMonthImported = Math.max(...months);
  }
  if ((manualDept.workshops || []).length > 0) {
    baseDept.workshops = mergeWorkshopSupplement(baseDept.workshops || [], manualDept.workshops || []);
  }
  if (manualFilePath) baseDept.manualSupplementFileName = path.basename(manualFilePath);
}

function collectYieldSheetStages(filePath) {
  const stages = new Set();
  if (!filePath || !fs.existsSync(filePath)) return stages;
  try {
    const wb = XLSX.readFile(filePath);
    const sheetName = resolveDailySheetName(wb.SheetNames, '产量');
    if (!sheetName) return stages;
    const data = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: null });
    for (let i = 1; i < data.length; i++) {
      const st = sapProdMetrics.normalizeStage(data[i] && data[i][2]);
      if (st) stages.add(st);
    }
  } catch (err) {
    console.warn('  [WARN] 读取产量日更工段失败:', path.basename(filePath), err && err.message);
  }
  return stages;
}

function collectDeptStageSet(dept, yieldFiles) {
  const stages = new Set();
  (yieldFiles || []).forEach(f => {
    collectYieldSheetStages(f).forEach(s => stages.add(s));
  });
  ((dept && dept.workshops) || []).forEach(w => {
    const st = sapProdMetrics.normalizeStage(w && w.id);
    if (st) stages.add(st);
  });
  ((dept && dept.monthlyPlan) || []).forEach(p => {
    const st = sapProdMetrics.normalizeStage(p && p.workshop);
    if (st) stages.add(st);
  });
  return stages;
}

function buildCodeToSeriesMap(dept1, dept2) {
  const map = {};
  function absorb(dept) {
    ((dept && dept.monthlyPlan) || []).forEach(p => {
      const code = sapProdMetrics.normalizeMaterialCode(p && p.code);
      const cat = String((p && p.category) || '').trim();
      if (code && cat && !map[code]) map[code] = cat;
    });
    ((dept && dept.workshops) || []).forEach(w => {
      ((w && w.products) || []).forEach(p => {
        const code = sapProdMetrics.normalizeMaterialCode(p && p.code);
        const cat = String((p && p.category) || '').trim();
        if (code && cat && !map[code]) map[code] = cat;
      });
    });
  }
  absorb(dept1);
  absorb(dept2);
  try {
    if (fs.existsSync(MATERIAL_OVERVIEW_PATH)) {
      const full = parseMaterialOverview(fs.readFileSync(MATERIAL_OVERVIEW_PATH, 'utf-8'));
      Object.keys(full).forEach(code => {
        if (!map[code] && full[code] && full[code].series) map[code] = full[code].series;
      });
    }
  } catch (err) {
    console.warn('  [WARN] 系列对照读取失败:', err && err.message);
  }
  return map;
}

/** Excel serial → {y,m,d}（UTC，避免本地时区把月末错日） */
function serialToYmd(serial) {
  const s = Number(serial) || 0;
  if (!(s > 0)) return null;
  const p = XLSX.SSF.parse_date_code(s);
  if (!p || !(p.y > 1900) || !(p.m >= 1 && p.m <= 12) || !(p.d >= 1)) return null;
  return { y: p.y, m: p.m, d: p.d };
}
function ymdToSerial(y, m, d) {
  return Math.round((Date.UTC(Number(y), Number(m) - 1, Number(d)) - Date.UTC(1899, 11, 30)) / 86400000);
}
/** XIAOSHOU（ZSDR016）→ 按过账日汇总厂区发货吨 */
function parseXiaoshouDailyShip(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const wb = XLSX.readFile(filePath);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const data = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true });
  const header = data[0] || [];
  const map = {};
  header.forEach((h, i) => {
    const key = String(h || '').replace(/\s+/g, '');
    if (key && map[key] == null) map[key] = i;
  });
  function pick(names) {
    for (let i = 0; i < names.length; i++) {
      const k = String(names[i]).replace(/\s+/g, '');
      if (map[k] != null) return map[k];
    }
    return -1;
  }
  const colDate = pick(['实际发货过账日期', '过账日期', '发货日期']);
  const colQty = pick(['交货数量', '数量', '交货数量(KG)', '交货数量（KG）']);
  if (colDate < 0 || colQty < 0) {
    console.warn('  [WARN] XIAOSHOU 缺过账日/交货数量列:', path.basename(filePath));
    return null;
  }
  const daily = {};
  const monthly = {};
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (!row) continue;
    let ser = null;
    const rawDate = row[colDate];
    if (typeof rawDate === 'number' && rawDate > 30000 && rawDate < 60000) ser = Math.floor(rawDate);
    else if (rawDate instanceof Date && !isNaN(rawDate.getTime())) {
      ser = ymdToSerial(rawDate.getFullYear(), rawDate.getMonth() + 1, rawDate.getDate());
    } else {
      const s = String(rawDate == null ? '' : rawDate).trim();
      const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
      if (m) ser = ymdToSerial(Number(m[1]), Number(m[2]), Number(m[3]));
    }
    if (!(ser > 0)) continue;
    const kg = Number(row[colQty]);
    if (!isFinite(kg) || kg === 0) continue;
    const tons = kg / 1000;
    daily[ser] = (daily[ser] || 0) + tons;
    const ymd = serialToYmd(ser);
    if (ymd) monthly[ymd.m] = (monthly[ymd.m] || 0) + tons;
  }
  Object.keys(daily).forEach(k => { daily[k] = Math.round(daily[k] * 100) / 100; });
  Object.keys(monthly).forEach(k => { monthly[k] = Math.round(monthly[k] * 100) / 100; });
  return { fileName: path.basename(filePath), daily, monthly };
}
/** 月度生产计划 daily[0]=1日… → 按 serial 汇总计划入库吨 */
function buildPlanInBySerial(dept, dataYear) {
  const year = Number(dataYear) || new Date().getFullYear();
  const bySerial = {};
  (dept && dept.monthlyPlan || []).forEach(plan => {
    const month = Number(plan && plan.month) || 0;
    if (!(month >= 1 && month <= 12)) return;
    const daily = plan.daily || [];
    for (let i = 0; i < Math.min(daily.length, 31); i++) {
      const kg = Number(daily[i]) || 0;
      if (Math.abs(kg) < 0.0001) continue;
      const day = i + 1;
      const serial = ymdToSerial(year, month, day);
      bySerial[serial] = (bySerial[serial] || 0) + kg / 1000;
    }
  });
  Object.keys(bySerial).forEach(k => { bySerial[k] = Math.round(bySerial[k] * 100) / 100; });
  return bySerial;
}
/**
 * 日跟踪主口径：SAP入库=CHANLIANG；发货=XIAOSHOU；计划=月度生产计划日分解；
 * OA实际仅保留手工/历史已有值，不再依赖生产运营看板日表生成骨架。
 */
function rebuildDeptDailyFromSources(dept, options) {
  if (!dept) return;
  const opts = options || {};
  const shipDaily = (opts.shipDaily && opts.shipDaily.daily) || opts.shipDaily || {};
  const planBySerial = buildPlanInBySerial(dept, opts.dataYear);
  const byDate = {};
  // 先保留历史 OA / 计划 / 发货（若后续源无覆盖）
  (dept.daily || []).forEach(d => {
    const date = Number(d && d.date) || 0;
    if (!(date > 0)) return;
    byDate[date] = {
      date,
      sapIn: 0,
      actualIn: Math.round((Number(d.actualIn) || 0) * 100) / 100,
      planIn: Math.round((Number(d.planIn) || 0) * 100) / 100,
      ship: Math.round((Number(d.ship) || 0) * 100) / 100,
      cumActual: 0,
      cumPlan: 0,
      diff: 0
    };
  });
  // CHANLIANG sapIn 为日入库权威；无行则建行（不再等生产运营看板）
  Object.keys(opts.sapDaily || {}).forEach(serialKey => {
    const date = Number(serialKey);
    if (!(date > 0)) return;
    if (!byDate[date]) {
      byDate[date] = { date, sapIn: 0, actualIn: 0, planIn: 0, ship: 0, cumActual: 0, cumPlan: 0, diff: 0 };
    }
    byDate[date].sapIn = Math.round((Number(opts.sapDaily[serialKey]) || 0) * 100) / 100;
  });
  // 计划入库：有月度分解则覆盖
  Object.keys(planBySerial).forEach(serialKey => {
    const date = Number(serialKey);
    if (!(date > 0)) return;
    if (!byDate[date]) {
      byDate[date] = { date, sapIn: 0, actualIn: 0, planIn: 0, ship: 0, cumActual: 0, cumPlan: 0, diff: 0 };
    }
    byDate[date].planIn = Math.round((Number(planBySerial[serialKey]) || 0) * 100) / 100;
  });
  // 发货：XIAOSHOU 覆盖（公司口径；合计视图合并时去重）
  if (opts.applyCompanyShip) {
    Object.keys(shipDaily).forEach(serialKey => {
      const date = Number(serialKey);
      if (!(date > 0)) return;
      if (!byDate[date]) {
        byDate[date] = { date, sapIn: 0, actualIn: 0, planIn: 0, ship: 0, cumActual: 0, cumPlan: 0, diff: 0 };
      }
      byDate[date].ship = Math.round((Number(shipDaily[serialKey]) || 0) * 100) / 100;
    });
  }
  const sorted = Object.keys(byDate).map(Number).sort((a, b) => a - b);
  let cumActual = 0;
  let cumPlan = 0;
  let prevMonth = 0;
  dept.daily = sorted.map(date => {
    const ymd = serialToYmd(date);
    const mon = ymd ? ymd.m : 0;
    if (mon !== prevMonth) {
      cumActual = 0;
      cumPlan = 0;
      prevMonth = mon;
    }
    const row = byDate[date];
    cumActual += Number(row.actualIn) || 0;
    cumPlan += Number(row.planIn) || 0;
    row.cumActual = Math.round(cumActual * 100) / 100;
    row.cumPlan = Math.round(cumPlan * 100) / 100;
    row.diff = Math.round(((Number(row.actualIn) || 0) - (Number(row.planIn) || 0)) * 100) / 100;
    return row;
  });
}

function applySapMetricsToDept(dept, metrics, viewMonth) {
  if (!dept || !metrics) return { excelDye: 0, sapDye: 0 };
  if (!Array.isArray(dept.monthly) || dept.monthly.length < 12) {
    dept.monthly = [];
    for (let i = 1; i <= 12; i++) dept.monthly.push({ month: i, dye: 0, mix: 0, powder: 0, logistics: 0, sales: 0, actual: 0 });
  }
  const mi = (Number(viewMonth) || 1) - 1;
  const excelDye = Number((dept.monthly[mi] || {}).dye) || 0;
  for (let m = 1; m <= 12; m++) {
    dept.monthly[m - 1].dye = Number(metrics.monthly[m]) || 0;
  }
  // sapIn 日骨架改由 rebuildDeptDailyFromSources 统一生成；此处只暂存 metrics 供后续重建
  dept._sapDailyPending = Object.assign({}, metrics.daily || {});
  const byDate = {};
  (dept.daily || []).forEach(d => {
    if (d && d.date) byDate[d.date] = Object.assign({}, d);
  });
  Object.keys(metrics.daily || {}).forEach(serialKey => {
    const date = Number(serialKey);
    if (!(date > 0)) return;
    if (!byDate[date]) {
      byDate[date] = { date, sapIn: 0, actualIn: 0, planIn: 0, ship: 0, cumActual: 0, cumPlan: 0, diff: 0 };
    }
    byDate[date].sapIn = Number(metrics.daily[serialKey]) || 0;
  });
  dept.daily = Object.keys(byDate).map(Number).sort((a, b) => a - b).map(k => byDate[k]);

  if (!Array.isArray(dept.workshops)) dept.workshops = [];
  const monthMap = Object.assign({}, (metrics.byProduct && metrics.byProduct[viewMonth]) || {});
  dept.workshops.forEach(w => {
    const wid = sapProdMetrics.normalizeStage(w && w.id);
    if (!wid) return;
    (w.products || []).forEach(p => {
      const code = sapProdMetrics.normalizeMaterialCode(p && p.code);
      const key = wid + '|' + code;
      if (Object.prototype.hasOwnProperty.call(monthMap, key)) {
        p.sap = Number(monthMap[key]) || 0;
        if (sapProdMetrics.isIntermediateMaterial({ code: p.code })) p.sapIntermediate = true;
        delete monthMap[key];
      } else if (code) {
        p.sap = 0;
      }
    });
  });
  Object.keys(monthMap).forEach(key => {
    const sap = Number(monthMap[key]) || 0;
    if (Math.abs(sap) < 0.0001) return;
    const parts = key.split('|');
    const wid = parts[0];
    const code = parts[1] || '';
    let w = dept.workshops.find(x => sapProdMetrics.normalizeStage(x && x.id) === wid);
    if (!w) {
      w = {
        id: wid,
        planned: 0,
        actual: 0,
        sap: 0,
        deviation: 0,
        category: '',
        zone: '',
        reason: '',
        products: [],
        details: [],
        categories: []
      };
      dept.workshops.push(w);
    }
    if (!w.products) w.products = [];
    w.products.push({
      code,
      category: '',
      planned: 0,
      actual: 0,
      sap,
      sapFromChanliang: true,
      sapIntermediate: sapProdMetrics.isIntermediateMaterial({ code }),
      deviation: 0
    });
  });
  dept.workshops.forEach(w => {
    w.sap = round2((w.products || []).reduce((s, p) => s + (Number(p.sap) || 0), 0));
  });
  if ((metrics.seriesInbound || []).length) dept.seriesInbound = metrics.seriesInbound;
  dept.workshopDailyInbound = metrics.byWorkshopDaily || {};
  // 全月产品×工段 SAP，供看板切换月份时按查看月取数（避免把「查看月」写死进 products.sap）
  if (metrics.byProduct && typeof metrics.byProduct === 'object') {
    dept.sapProductByMonth = metrics.byProduct;
  }
  dept.sapChanliangFileName = metrics.fileName;
  return { excelDye, sapDye: Number(metrics.monthly[viewMonth]) || 0 };
}

function overlayChanliangSap(dept1, dept2, options) {
  const opts = options || {};
  const filePath = sapProdMetrics.findLatestChanliangFile(SRC);
  if (!filePath) {
    console.warn('  [WARN] 未找到 CHANLIANG_*.XLSX，跳过 SAP 直出产量');
    return null;
  }
  const parsed = sapProdMetrics.parseChanliangFile(filePath);
  const stages1 = collectDeptStageSet(dept1, opts.dept1YieldFiles);
  const stages2 = collectDeptStageSet(dept2, opts.dept2YieldFiles);
  const split = sapProdMetrics.splitByDeptStages(parsed, stages1, stages2);
  const codeToSeries = buildCodeToSeriesMap(dept1, dept2);
  const m1 = sapProdMetrics.buildDeptMetrics(split.dept1, codeToSeries);
  const m2 = sapProdMetrics.buildDeptMetrics(split.dept2, codeToSeries, split.skipped);
  m1.fileName = parsed.fileName;
  m2.fileName = parsed.fileName;
  const viewMonth = Number(opts.currentMonth) || 0;
  const c1 = applySapMetricsToDept(dept1, m1, viewMonth);
  const c2 = applySapMetricsToDept(dept2, m2, viewMonth);
  function kpiVsAll(metrics, month) {
    const kpi = Number(metrics.monthly[month]) || 0;
    const all = Number((metrics.monthlyAll || {})[month]) || 0;
    return { kpi, all, inter: sapProdMetrics.round2(all - kpi) };
  }
  console.log('\n=== CHANLIANG SAP 直出产量 ===');
  console.log('  文件:', parsed.fileName, '明细行:', parsed.rows.length);
  console.log('  工段白名单 一部:', stages1.size, '二部:', stages2.size);
  console.log('  一部命中行:', m1.rowCount, '(成品KPI', m1.kpiRowCount + ')', '| 二部命中行:', m2.rowCount, '(成品KPI', m2.kpiRowCount + ')');
  if (viewMonth) {
    const v1 = kpiVsAll(m1, viewMonth);
    const v2 = kpiVsAll(m2, viewMonth);
    console.log('  看板查看月:', viewMonth, '（总览 dye=成品口径，中间体仅工段明细）');
    console.log('  一部 ' + viewMonth + '月 SAP: Excel', c1.excelDye, 't → 成品', v1.kpi, 't（含中间体', v1.all, 't，中间体', v1.inter, 't）');
    console.log('  二部 ' + viewMonth + '月 SAP: Excel', c2.excelDye, 't → 成品', v2.kpi, 't（含中间体', v2.all, 't，中间体', v2.inter, 't）');
  }
  const skippedTop = (m2.skippedByStage || []).slice().sort((a, b) => b.tons - a.tons).slice(0, 8);
  if (m2.skippedTons > 0.001) {
    console.log('  未入一部/二部工段白名单:', m2.skippedTons, 't', skippedTop.map(x => x.stage + '=' + x.tons).join(', '));
  }
  // FAHUO 产品等级：按过账月+工段+旧物料挂到生产监控（1–3合格 / ≥4不合格）
  try {
    const fahuoPath = sapProdMetrics.findLatestFahuoFile(SRC);
    if (fahuoPath) {
      const gradeParsed = sapProdMetrics.parseFahuoGradeByProduct(fahuoPath);
      const gradeSplit = sapProdMetrics.splitGradeByDeptStages(gradeParsed, stages1, stages2);
      if (dept1) {
        dept1.prodGradeByMonth = gradeSplit.dept1;
        dept1.prodGradeFileName = gradeParsed.fileName;
      }
      if (dept2) {
        dept2.prodGradeByMonth = gradeSplit.dept2;
        dept2.prodGradeFileName = gradeParsed.fileName;
      }
      console.log('\n=== FAHUO 产品等级（几级品）===');
      console.log('  文件:', gradeParsed.fileName, '明细行:', gradeParsed.rowCount);
      const mKeys1 = Object.keys(gradeSplit.dept1 || {});
      const mKeys2 = Object.keys(gradeSplit.dept2 || {});
      console.log('  一部月份:', mKeys1.join(',') || '-', '| 二部月份:', mKeys2.join(',') || '-');
    } else {
      console.warn('  [WARN] 未找到 FAHUO_*.XLSX，跳过几级品合格率');
    }
  } catch (e) {
    console.warn('  [WARN] FAHUO 产品等级解析失败:', (e && e.message) || e);
  }
  return { fileName: parsed.fileName, dept1: m1, dept2: m2 };
}

/** 日跟踪改走 CHANLIANG + XIAOSHOU + 月计划，尽量不再依赖生产运营看板日表 */
function finalizeDailyFromSapSources(dept1, dept2, options) {
  const opts = options || {};
  const ship = opts.shipDaily || null;
  const dataYear = Number(opts.dataYear) || new Date().getFullYear();
  function detectYearFromDaily(dept) {
    for (let i = ((dept && dept.daily) || []).length - 1; i >= 0; i--) {
      const ymd = serialToYmd((dept.daily[i] || {}).date);
      if (ymd && ymd.y > 2000) return ymd.y;
    }
    return 0;
  }
  const year = dataYear || detectYearFromDaily(dept1) || detectYearFromDaily(dept2) || new Date().getFullYear();
  rebuildDeptDailyFromSources(dept1, {
    sapDaily: (dept1 && dept1._sapDailyPending) || {},
    shipDaily: ship,
    applyCompanyShip: true,
    dataYear: year
  });
  rebuildDeptDailyFromSources(dept2, {
    sapDaily: (dept2 && dept2._sapDailyPending) || {},
    shipDaily: ship,
    // 公司口径发货只落一部，避免合计按日相加翻倍；二部保留历史生产运营发货（若有）
    applyCompanyShip: false,
    dataYear: year
  });
  if (dept1) {
    delete dept1._sapDailyPending;
    if (ship && ship.fileName) dept1.shipXiaoshouFileName = ship.fileName;
  }
  if (dept2) delete dept2._sapDailyPending;
  const nov1 = ((dept1 && dept1.daily) || []).filter(d => {
    const ymd = serialToYmd(d.date);
    return ymd && ymd.m === (Number(opts.viewMonth) || 0);
  });
  const nov2 = ((dept2 && dept2.daily) || []).filter(d => {
    const ymd = serialToYmd(d.date);
    return ymd && ymd.m === (Number(opts.viewMonth) || 0);
  });
  if (opts.viewMonth) {
    const sap1 = nov1.reduce((s, r) => s + (Number(r.sapIn) || 0), 0);
    const ship1 = nov1.reduce((s, r) => s + (Number(r.ship) || 0), 0);
    const sap2 = nov2.reduce((s, r) => s + (Number(r.sapIn) || 0), 0);
    console.log('\n=== 日跟踪口径（CHANLIANG/XIAOSHOU/月计划）===');
    console.log('  发货源:', ship && ship.fileName ? ship.fileName : '无（保留历史日表发货）');
    console.log(
      '  ' + opts.viewMonth + '月 一部日行', nov1.length,
      'SAP', Math.round(sap1 * 100) / 100, 't / 发货', Math.round(ship1 * 100) / 100, 't'
    );
    console.log(
      '  ' + opts.viewMonth + '月 二部日行', nov2.length,
      'SAP', Math.round(sap2 * 100) / 100, 't'
    );
  }
}

function detectLatestMonthFromDept(dept){
  const daily = (dept && dept.daily) || [];
  for (let i = daily.length - 1; i >= 0; i--) {
    const row = daily[i] || {};
    const sum = Math.abs(Number(row.sapIn) || 0) + Math.abs(Number(row.actualIn) || 0) + Math.abs(Number(row.planIn) || 0) + Math.abs(Number(row.ship) || 0);
    if (sum <= 0) continue;
    const s = row.date;
    if (!s || typeof s !== 'number') continue;
    const d = new Date((s - 25569) * 86400 * 1000);
    const m = d.getMonth() + 1;
    if (m >= 1 && m <= 12) return m;
  }
  const monthly = (dept && dept.monthly) || [];
  for (let i = monthly.length - 1; i >= 0; i--) {
    const x = monthly[i] || {};
    const mon = Number(x.month) || (i + 1);
    const sum = Math.abs(Number(x.dye) || 0) + Math.abs(Number(x.actual) || 0) + Math.abs(Number(x.mix) || 0) + Math.abs(Number(x.powder) || 0) + Math.abs(Number(x.logistics) || 0) + Math.abs(Number(x.sales) || 0);
    if (sum > 0 && mon >= 1 && mon <= 12) return mon;
  }
  return null;
}

// ============================================================
// Auto-detect latest file matching pattern in folder
// ============================================================
function findLatest(folder, patternOrPrefix, options = {}) {
  const dir = path.join(SRC, folder);
  if (!fs.existsSync(dir)) {
    if (!options.optional) console.error(`  [ERROR] Folder not found: ${dir}`);
    return null;
  }
  const scanDirs = [];
  const autoDir = path.join(dir, 'auto');
  scanDirs.push(dir);
  if (options.allowAutoFallback && fs.existsSync(autoDir)) scanDirs.push(autoDir);

  function listMatches(scanDir) {
    const files = fs.readdirSync(scanDir);
    let matches;
    if (typeof patternOrPrefix === 'string') {
      matches = files.filter(f => f.startsWith(patternOrPrefix) && f.match(/\.xlsx?$/i));
    } else {
      matches = files.filter(f => patternOrPrefix.test(f));
    }
    if (options.exclude) matches = matches.filter(f => f.indexOf(options.exclude) < 0);
    matches = matches.filter(f => !f.startsWith('~$'));
    return matches.map(name => ({
      name,
      fullPath: path.join(scanDir, name),
      fromAuto: scanDir === autoDir
    }));
  }

  let matches = [];
  for (const scanDir of scanDirs) {
    matches = matches.concat(listMatches(scanDir));
  }
  if (matches.length === 0) {
    if (options.optional) return null;
    console.error(`  [ERROR] No matching file in ${dir} (pattern: ${patternOrPrefix})`);
    return null;
  }
  matches.sort((a, b) => {
    const ad = extractDateRankFromName(a.name);
    const bd = extractDateRankFromName(b.name);
    if (bd !== ad) return bd - ad;
    return fs.statSync(b.fullPath).mtimeMs - fs.statSync(a.fullPath).mtimeMs;
  });
  const found = matches[0].fullPath;
  console.log(`  ${folder}: ${matches[0].name}`);
  if (matches[0].fromAuto) {
    console.log(`    (已优先识别 auto 目录中的较新文件)`);
  }
  if (matches.length > 1) {
    console.log(`    (${matches.length} candidates, picked latest)`);
  }
  return found;
}
function findLatestManualLike(folder, patternOrPrefix, options = {}) {
  const dir = path.join(SRC, folder);
  if (!fs.existsSync(dir)) {
    if (!options.optional) console.error(`  [ERROR] Folder not found: ${dir}`);
    return null;
  }
  const files = fs.readdirSync(dir);
  let matches;
  if (typeof patternOrPrefix === 'string') {
    matches = files.filter(f => f.startsWith(patternOrPrefix) && f.match(/\.xlsx?$/i));
  } else {
    matches = files.filter(f => patternOrPrefix.test(f));
  }
  if (options.exclude) matches = matches.filter(f => f.indexOf(options.exclude) < 0);
  matches = matches.filter(f => !f.startsWith('~$') && !isAutoLikeFileName(f));
  if (matches.length === 0) {
    if (options.optional) return null;
    console.error(`  [ERROR] No manual file in ${dir} (pattern: ${patternOrPrefix})`);
    return null;
  }
  matches.sort((a, b) => {
    const ad = extractDateRankFromName(a);
    const bd = extractDateRankFromName(b);
    if (bd !== ad) return bd - ad;
    return fs.statSync(path.join(dir, b)).mtimeMs - fs.statSync(path.join(dir, a)).mtimeMs;
  });
  console.log(`  ${folder} manual supplement: ${matches[0]}`);
  return path.join(dir, matches[0]);
}

function findLatestPreferMonthInName(folder, patternOrPrefix, options = {}) {
  const dir = path.join(SRC, folder);
  if (!fs.existsSync(dir)) {
    if (!options.optional) console.error(`  [ERROR] Folder not found: ${dir}`);
    return null;
  }
  const scanDirs = [];
  const autoDir = path.join(dir, 'auto');
  scanDirs.push(dir);
  if (options.allowAutoFallback && fs.existsSync(autoDir)) scanDirs.push(autoDir);

  function listMatches(scanDir) {
    const files = fs.readdirSync(scanDir);
    let matches;
    if (typeof patternOrPrefix === 'string') {
      matches = files.filter(f => f.startsWith(patternOrPrefix) && f.match(/\.xlsx?$/i));
    } else {
      matches = files.filter(f => patternOrPrefix.test(f));
    }
    if (options.exclude) matches = matches.filter(f => f.indexOf(options.exclude) < 0);
    matches = matches.filter(f => !f.startsWith('~$'));
    return matches.map(name => ({
      name,
      fullPath: path.join(scanDir, name),
      fromAuto: scanDir === autoDir,
      monthInName: parseMonthFromText(name) || 0
    }));
  }

  let matches = [];
  for (const scanDir of scanDirs) {
    const list = listMatches(scanDir);
    if (list.length > 0) {
      matches = list;
      if (scanDir === autoDir) {
        console.log(`  ${folder}: 手动版不存在，回退使用 auto 目录`);
      }
      break;
    }
  }
  if (matches.length === 0) {
    console.error(`  [ERROR] No matching file in ${dir} (pattern: ${patternOrPrefix})`);
    return null;
  }
  matches.sort((a, b) => {
    if ((b.monthInName || 0) !== (a.monthInName || 0)) return (b.monthInName || 0) - (a.monthInName || 0);
    return fs.statSync(b.fullPath).mtimeMs - fs.statSync(a.fullPath).mtimeMs;
  });
  const found = matches[0].fullPath;
  console.log(`  ${folder}: ${matches[0].name}`);
  if (matches.length > 1) {
    console.log(`    (${matches.length} candidates, picked best-by-month)`);
  }
  return found;
}
function findMatchingFiles(folder, patternOrPrefix, options = {}) {
  const dir = path.join(SRC, folder);
  if (!fs.existsSync(dir)) {
    console.error(`  [ERROR] Folder not found: ${dir}`);
    return [];
  }
  const scanDirs = [];
  const autoDir = path.join(dir, 'auto');
  scanDirs.push(dir);
  if (options.allowAutoFallback && fs.existsSync(autoDir)) scanDirs.push(autoDir);

  function listMatches(scanDir) {
    const files = fs.readdirSync(scanDir);
    let matches;
    if (typeof patternOrPrefix === 'string') {
      matches = files.filter(f => f.startsWith(patternOrPrefix) && f.match(/\.xlsx?$/i));
    } else {
      matches = files.filter(f => patternOrPrefix.test(f));
    }
    if (options.exclude) matches = matches.filter(f => f.indexOf(options.exclude) < 0);
    matches = matches.filter(f => !f.startsWith('~$'));
    return matches.map(name => ({
      name,
      fullPath: path.join(scanDir, name),
      fromAuto: scanDir === autoDir
    }));
  }

  let matches = [];
  for (const scanDir of scanDirs) {
    const list = listMatches(scanDir);
    if (list.length > 0) {
      matches = list;
      if (scanDir === autoDir) {
        console.log(`  ${folder}: 手动版不存在，回退使用 auto 目录`);
      }
      break;
    }
  }
  if (matches.length === 0) {
    if (options.optional) return [];
    console.error(`  [ERROR] No matching file in ${dir} (pattern: ${patternOrPrefix})`);
    return [];
  }
  matches.sort((a, b) => {
    const am = fs.statSync(a.fullPath).mtimeMs;
    const bm = fs.statSync(b.fullPath).mtimeMs;
    if (am !== bm) return am - bm;
    return a.name.localeCompare(b.name, 'zh-Hans-CN');
  });
  console.log(`  ${folder}: ${matches.map(item => item.name).join(', ')}`);
  return matches.map(item => item.fullPath);
}
/** 同时扫根目录 + auto，用于归档历史月计划（不清空浏览器也能从文件恢复） */
function listAllProdBoardFiles(folder, patternOrPrefix, options = {}) {
  const dir = path.join(SRC, folder);
  if (!fs.existsSync(dir)) return [];
  const scanDirs = [dir];
  const autoDir = path.join(dir, 'auto');
  if (fs.existsSync(autoDir)) scanDirs.push(autoDir);
  const manualDir = path.join(SRC, '手工补充', path.basename(folder));
  if (fs.existsSync(manualDir)) scanDirs.push(manualDir);
  const byKey = new Map();
  for (const scanDir of scanDirs) {
    const files = fs.readdirSync(scanDir);
    let matches;
    if (typeof patternOrPrefix === 'string') {
      matches = files.filter(f => f.startsWith(patternOrPrefix) && f.match(/\.xlsx?$/i));
    } else {
      matches = files.filter(f => patternOrPrefix.test(f));
    }
    if (options.exclude) matches = matches.filter(f => f.indexOf(options.exclude) < 0);
    matches = matches.filter(f => !f.startsWith('~$'));
    // auto 看板的「月度生产计划」常是上月手工底稿，文件名日期不能当成新月计划
    matches = matches.filter(f => !isAutoLikeFileName(f));
    for (const name of matches) {
      const fullPath = path.join(scanDir, name);
      const monthInName = parseMonthFromText(name) || 0;
      const mtime = fs.statSync(fullPath).mtimeMs;
      // 同名优先取更新的；不同日文件都保留（用 fullPath 去重）
      const key = fullPath;
      byKey.set(key, { name, fullPath, monthInName, mtime });
    }
  }
  return Array.from(byKey.values()).sort((a, b) => {
    if ((a.monthInName || 0) !== (b.monthInName || 0)) return (a.monthInName || 0) - (b.monthInName || 0);
    return a.mtime - b.mtime;
  });
}
function parseMonthlyPlanOnlyFromFile(filePath) {
  const wb = XLSX.readFile(filePath);
  const planSheet = getPlanSheetName(wb);
  if (!planSheet) return { monthlyPlan: [], planMonthImported: 0, fileName: path.basename(filePath) };
  const planMonth = inferPlanMonthFromWorkbook(filePath, wb, planSheet);
  if (!planMonth) return { monthlyPlan: [], planMonthImported: 0, fileName: path.basename(filePath) };
  const planRows = XLSX.utils.sheet_to_json(wb.Sheets[planSheet], { header: 1, defval: null, raw: true });
  let plans = parseMonthlyPlanRows(planRows, planMonth);
  const progressSheet = wb.SheetNames.find(s => s === '生产进度表');
  if (progressSheet) {
    const progressRows = XLSX.utils.sheet_to_json(wb.Sheets[progressSheet], { header: 1, defval: null, raw: true });
    plans = applyProgressRowsToPlans(plans, parseProgressPlanRows(progressRows));
  }
  return { monthlyPlan: plans, planMonthImported: planMonth, fileName: path.basename(filePath) };
}
function harvestHistoricalMonthlyPlans(dept, folder, patternOrPrefix, options = {}) {
  if (!dept) return;
  const files = listAllProdBoardFiles(folder, patternOrPrefix, options);
  if (!files.length) return;
  let plans = [];
  const monthsSeen = new Set();
  for (const item of files) {
    try {
      const partial = parseMonthlyPlanOnlyFromFile(item.fullPath);
      if (!(partial.monthlyPlan || []).length) continue;
      plans = replaceMonthlyPlansByMonths(plans, partial.monthlyPlan);
      monthsSeen.add(partial.planMonthImported);
    } catch (err) {
      console.warn(`  [WARN] 读取历史月计划失败 ${item.name}: ${err.message}`);
    }
  }
  // 当前最新解析结果覆盖其所属月
  if ((dept.monthlyPlan || []).length) {
    plans = replaceMonthlyPlansByMonths(plans, dept.monthlyPlan);
  }
  dept.monthlyPlan = plans;
  const months = Array.from(new Set(plans.map(p => Number(p && p.month) || 0).filter(Boolean))).sort((a, b) => a - b);
  console.log(`  ${folder} 月计划归档: ${months.length ? (months.join(',') + '月') : '无'} · ${plans.length} 条（来源 ${files.length} 个看板文件）`);
}
// ============================================================
// Parse a production file (dept1 or dept2)
// ============================================================
function parseProdFile(filePath) {
  const wb = XLSX.readFile(filePath);
  const result = { loaded: true, fileName: path.basename(filePath), monthlyPlan: [] };

  // 1. 月度生产计划 → monthlyPlan
  // auto 文件的计划表通常沿用上月手工底稿，禁止用导出日期（0903）冒充新月计划
  const planSheet = getPlanSheetName(wb);
  const trustPlanSheet = !isAutoLikeFileName(path.basename(filePath));
  if (planSheet && trustPlanSheet) {
    const planMonth = inferPlanMonthFromWorkbook(filePath, wb, planSheet);
    const planRows = XLSX.utils.sheet_to_json(wb.Sheets[planSheet], { header: 1, defval: null, raw: true });
    if (planMonth) {
      let plans = parseMonthlyPlanRows(planRows, planMonth);
      const progressSheet = wb.SheetNames.find(s => s === '生产进度表');
      if (progressSheet) {
        const progressRows = XLSX.utils.sheet_to_json(wb.Sheets[progressSheet], { header: 1, defval: null, raw: true });
        plans = applyProgressRowsToPlans(plans, parseProgressPlanRows(progressRows));
      }
      result.monthlyPlan = upsertMonthlyPlans(result.monthlyPlan || [], plans, planMonth);
      result.planMonthImported = planMonth;
    }
  }

  // 2. 生产运营 → monthly + daily
  const prodSheet = wb.SheetNames.find(s => s === '生产运营');
  if (prodSheet) {
    const data = XLSX.utils.sheet_to_json(wb.Sheets[prodSheet], { header: 1, defval: null });
    const monthly = [];
    for (let i = 1; i <= 12; i++) monthly.push({ month: i, dye: 0, mix: 0, powder: 0, logistics: 0, sales: 0 });
    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      if (row && row[0] && typeof row[0] === 'number' && row[0] >= 1 && row[0] <= 12) {
        const mi = row[0] - 1;
        monthly[mi].dye = Number(row[1]) || 0;
        monthly[mi].mix = Number(row[2]) || 0;
        monthly[mi].powder = Number(row[3]) || 0;
        monthly[mi].logistics = Number(row[4]) || 0;
        monthly[mi].sales = Number(row[5]) || 0;
      }
    }

    // Daily
    const daily = [];
    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      if (row && row[0] && typeof row[0] === 'number' && row[0] > 46000 && row[0] < 47000) {
        daily.push({
          date: row[0],
          sapIn: Number(row[2]) || 0,
          actualIn: Number(row[3]) || 0,
          planIn: Number(row[4]) || 0,
          ship: Number(row[9]) || 0,
          cumActual: Number(row[6]) || 0,
          cumPlan: Number(row[7]) || 0,
          diff: Number(row[8]) || 0
        });
      }
    }
    // Calculate monthly actualIn sum for each month (from daily data)
    // dye = SAP入库 (col[1] original), actual = 实际入库 (daily actualIn sum)
    var dyeActual = {};
    daily.forEach(function(d) {
      var dt = new Date((d.date - 25569) * 86400 * 1000);
      var mon = dt.getMonth() + 1;
      dyeActual[mon] = (dyeActual[mon] || 0) + (d.actualIn || 0);
    });
    for (var mi2 = 0; mi2 < 12; mi2++) {
      monthly[mi2].actual = Math.round((dyeActual[mi2 + 1] || 0) * 100) / 100;
    }
    result.monthly = monthly;
    if (daily.length > 0) result.daily = daily;
    else result.daily = [];

    // 3. ABC区域数据 (rows after daily data with header "区域")
    const regions = [];
    let regionStart = -1;
    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      if (row && String(row[0] || '').trim() === '区域') { regionStart = i; break; }
    }
    if (regionStart >= 0) {
      for (let i = regionStart + 1; i < data.length; i++) {
        const row = data[i];
        if (!row || !row[0]) break;
        const name = String(row[0] || '').trim();
        if (!name || !name.includes('区')) break;
        if (name.includes('合计')) continue;
        const plan = Math.round((Number(row[1]) || 0) * 100) / 100;
        const actual = Math.round((Number(row[2]) || 0) * 100) / 100;
        const sap = Math.round((Number(row[3]) || 0) * 100) / 100;
        // 跳过全 0 占位行（制造二部 Excel 模板里的 A/B/C 区）
        if (plan === 0 && actual === 0 && sap === 0) continue;
        regions.push({
          name: name,
          plan: plan,
          actual: actual,
          sap: sap,
          diff: Math.round((Number(row[4]) || 0) * 100) / 100,
          reason: String(row[5] || '').trim()
        });
      }
    }
    result.regions = regions;
  }

  // 2. 生产进度表 → workshops
  const jdSheet = wb.SheetNames.find(s => s === '生产进度表');
  if (jdSheet) {
    const data = XLSX.utils.sheet_to_json(wb.Sheets[jdSheet], { header: 1, defval: null });
    function normHead(v) {
      return String(v == null ? '' : v).replace(/\s+/g, '').toLowerCase().replace(/[（）()\[\]【】]/g, '');
    }
    function detectHeaderRowIdx() {
      let bestIdx = 1;
      let bestScore = -1;
      const maxScan = Math.min(data.length, 12);
      for (let ri = 0; ri < maxScan; ri++) {
        const row = data[ri] || [];
        const s = row.map(normHead).join('|');
        let score = 0;
        if (s.indexOf('工段') >= 0) score += 3;
        if (s.indexOf('计划') >= 0) score += 2;
        if (s.indexOf('入库') >= 0) score += 2;
        if (s.indexOf('sap') >= 0) score += 1;
        if (s.indexOf('原因') >= 0 || s.indexOf('备注') >= 0) score += 1;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = ri;
        }
      }
      return bestIdx;
    }
    const headerRowIdx = detectHeaderRowIdx();
    const header = data[headerRowIdx] || [];
    function findCol(keys, fallback) {
      const ks = keys.map(normHead);
      for (let ci = 0; ci < header.length; ci++) {
        const s = normHead(header[ci]);
        if (!s) continue;
        let ok = true;
        for (let k = 0; k < ks.length; k++) {
          if (s.indexOf(ks[k]) < 0) {
            ok = false;
            break;
          }
        }
        if (ok) return ci;
      }
      return fallback;
    }
    let colWorkshop = findCol(['工段'], -1);
    if (colWorkshop < 0) colWorkshop = 0;
    let colCategory = findCol(['类别'], -1);
    if (colCategory < 0) colCategory = findCol(['系列'], -1);
    if (colCategory < 0) colCategory = findCol(['分类'], -1);
    if (colCategory < 0) colCategory = findCol(['大类'], -1);
    let colZone = findCol(['部门'], -1);
    if (colZone < 0) colZone = findCol(['区域'], -1);
    if (colZone < 0) colZone = findCol(['车间'], -1);
    if (colZone < 0) colZone = 3;
    let colPlanned = findCol(['计划'], -1);
    if (colPlanned < 0) colPlanned = 4;
    let colActual = findCol(['实际', '入库'], -1);
    if (colActual < 0) colActual = findCol(['实际入库'], 5);
    function findSapCol() {
      const variants = [
        ['sap', '入库'],
        ['sap入库'],
        ['sap'],
        ['过账量'],
        ['过账'],
        ['sap完成'],
        ['sap实际'],
        ['入库sap']
      ];
      for (const keys of variants) {
        const hit = findCol(keys, -1);
        if (hit >= 0) return hit;
      }
      for (let ci = 0; ci < header.length; ci++) {
        const s = normHead(header[ci]);
        if (!s) continue;
        if (s === 'sap' || s.indexOf('sap入库') >= 0 || s.indexOf('入库sap') >= 0) return ci;
        if (s.indexOf('过账') >= 0 && s.indexOf('量') >= 0) return ci;
      }
      return -1;
    }
    let colSap = findSapCol();
    console.log('[SAP列识别]', {
      sheet: jdSheet,
      headerRow: headerRowIdx,
      sapColumn: colSap,
      header: colSap >= 0 ? header[colSap] : null
    });
    let colDeviation = findCol(['偏差'], -1);
    if (colDeviation < 0) colDeviation = 6;
    let colReason = findCol(['异常', '原因'], -1);
    if (colReason < 0) colReason = findCol(['偏差', '原因'], -1);
    if (colReason < 0) colReason = findCol(['原因'], -1);
    if (colReason < 0) colReason = findCol(['备注'], -1);
    // 新增：查找产品编码列
    let colCode = findCol(['产品编码'], -1);
    if (colCode < 0) colCode = findCol(['物料编码'], -1);
    if (colCode < 0) colCode = findCol(['产品', '编码'], -1);
    if (colCode < 0) colCode = 1; // 默认在 B 列
    const wsMap = {};
    for (let i = headerRowIdx + 1; i < data.length; i++) {
      const row = data[i];
      if (!row) continue;
      const wid = String(row[colWorkshop] || '').trim().replace(/工段/g, '').trim();
      if (!wid) continue;
      const zone = String(row[colZone] || '').trim();
      const category = colCategory >= 0 ? String(row[colCategory] || '').trim() : '';
      const reason = colReason >= 0 ? String(row[colReason] || '').trim() : '';
      const code = colCode >= 0 ? String(row[colCode] || '').trim() : '';
      const planned = Number(row[colPlanned]) || 0;
      const actual = Number(row[colActual]) || 0;
      const sap = colSap >= 0 ? (Number(row[colSap]) || 0) : 0;
      const deviation = Number(row[colDeviation]) || 0;
      if (!wsMap[wid]) {
        wsMap[wid] = { 
          planned: 0, 
          actual: 0, 
          sap: 0,
          deviation: 0, 
          category: category, 
          zone: zone, 
          id: wid, 
          reason: '',
          categories: [],
          details: [],
          products: [],
          _catMap: {}
        };
      }
      if (!wsMap[wid].category && category) wsMap[wid].category = category;
      if (!wsMap[wid].zone && zone) wsMap[wid].zone = zone;
      wsMap[wid].planned += planned;
      wsMap[wid].actual += actual;
      wsMap[wid].sap += sap;
      wsMap[wid].deviation += deviation;
      // 保存产品明细到 products 数组
      if (code || category) {
        wsMap[wid].products.push({
          code: code || '',
          category: category,
          planned: Math.round(planned * 100) / 100,
          actual: Math.round(actual * 100) / 100,
          sap: Math.round(sap * 100) / 100,
          deviation: Math.round(deviation * 100) / 100,
        });
      }
      // 按 category 分组加 details
      if (category) {
        if (!wsMap[wid]._catMap[category]) {
          wsMap[wid]._catMap[category] = {
            category: category,
            planned: 0,
            actual: 0,
            deviation: 0,
            sap: 0
          };
        }
        wsMap[wid]._catMap[category].planned += planned;
        wsMap[wid]._catMap[category].actual += actual;
        wsMap[wid]._catMap[category].sap += sap;
        wsMap[wid]._catMap[category].deviation += deviation;
        // 同时保存 unique categories
        if (wsMap[wid].categories.indexOf(category) < 0) {
          wsMap[wid].categories.push(category);
        }
      }
      // Collect unique reasons
      if (reason && wsMap[wid].reason.indexOf(reason) < 0) {
        wsMap[wid].reason += (wsMap[wid].reason ? '；' : '') + reason;
      }
    }
    const workshops = Object.values(wsMap);
    workshops.forEach(w => {
      w.planned = Math.round(w.planned * 100) / 100;
      w.actual = Math.round(w.actual * 100) / 100;
      w.sap = Math.round(w.sap * 100) / 100;
      w.deviation = Math.round(w.deviation * 100) / 100;
      w.deviationRate = w.planned > 0 ? Math.round(w.deviation / w.planned * 1000) / 10 : 0;
      // 把 _catMap 转成 details 数组并排序
      if (w._catMap) {
        w.details = Object.values(w._catMap).map(d => ({
          category: d.category,
          planned: Math.round(d.planned * 100) / 100,
          actual: Math.round(d.actual * 100) / 100,
          deviation: Math.round(d.deviation * 100) / 100,
          sap: Math.round(d.sap * 100) / 100
        })).filter(hasWorkshopBreakdownValue).sort((a,b) => (b.planned || 0) - (a.planned || 0));
        delete w._catMap;
      }
      // 按计划量排序 products 数组；有编码即保留（即使数量为 0）
      if (w.products && w.products.length > 0) {
        w.products = w.products.filter(keepWorkshopProductRow).sort((a,b) => (b.planned || 0) - (a.planned || 0));
      }
      if (w.details && w.details.length > 0) {
        w.categories = w.details.map(d => d.category).filter(Boolean);
        if (!w.category) w.category = w.categories[0] || '';
      } else if (w.products && w.products.length > 0) {
        w.categories = Array.from(new Set(w.products.map(p => p.category).filter(Boolean)));
        if (!w.category) w.category = w.categories[0] || '';
      }
    });
    if (workshops.length > 0) result.workshops = workshops;
  }

  // 日表「实际入库」列为空时（制造二部 auto 常见），用生产进度表工段 OA 回填当月 monthly.actual
  if (result.workshops && result.workshops.length && Array.isArray(result.monthly)) {
    const wsOaSum = result.workshops.reduce((s, w) => s + (Number(w.actual) || 0), 0);
    if (wsOaSum > 0.0001) {
      let fillMonth = 0;
      (result.daily || []).forEach(function (d) {
        if ((Number(d.sapIn) || 0) <= 0 && (Number(d.actualIn) || 0) <= 0) return;
        const dt = new Date((d.date - 25569) * 86400 * 1000);
        if (!isNaN(dt.getTime())) fillMonth = dt.getMonth() + 1;
      });
      if (!fillMonth) {
        const m = new Date().getMonth() + 1;
        fillMonth = m;
      }
      const row = result.monthly[fillMonth - 1];
      if (row && !(Number(row.actual) > 0.0001)) {
        row.actual = Math.round(wsOaSum * 100) / 100;
      }
    }
  }

  // Compute regions from workshops only if not already parsed from Excel
  if (result.workshops && (!result.regions || result.regions.length === 0)) {
    const regionMap = {};
    result.workshops.forEach(w => {
      const r = String(w.zone || '').trim();
      if (!r) return;
      if (!regionMap[r]) regionMap[r] = { name: r, plan: 0, actual: 0, sap: 0 };
      regionMap[r].plan += Number(w.planned) || 0;
      regionMap[r].actual += Number(w.actual) || 0;
      regionMap[r].sap += Number(w.sap) || Number(w.actual) || 0;
    });
    result.regions = Object.values(regionMap)
      .filter(r => r.plan !== 0 || r.actual !== 0 || r.sap !== 0)
      .map(r => ({
        name: r.name,
        plan: Math.round(r.plan * 100) / 100,
        actual: Math.round(r.actual * 100) / 100,
        sap: Math.round(r.sap * 100) / 100
      }));
  }

  // 3. 预期人效 → efficiency
  const effSheet = wb.SheetNames.find(s => s === '预期人效');
  if (effSheet) {
    const data = XLSX.utils.sheet_to_json(wb.Sheets[effSheet], { header: 1, defval: null });
    const eff = { yearlyTarget: 18.26, cumulativeActual: 0, monthly: [] };
    if (data[0]) eff.yearlyTarget = Number(data[0][1]) || eff.yearlyTarget;
    if (data[1]) eff.cumulativeActual = Number(data[1][3]) || eff.cumulativeActual;
    for (let i = 4; i < Math.min(data.length, 16); i++) {
      const row = data[i];
      if (!row || !row[0]) continue;
      const mth = parseInt(String(row[0]).replace(/[^0-9]/g, ''));
      if (!mth || mth < 1 || mth > 12) continue;
      eff.monthly.push({
        month: mth,
        headcount: Number(row[1]) || 0,
        target: Number(row[2]) || 1.52,
        output: Number(row[4]) || 0,
        actual: Number(row[6]) || 0
      });
    }
    result.efficiency = eff;
  }

  // 4. ZPPR013 → inventory
  const invSheet = wb.SheetNames.find(s => s && s.indexOf('ZPPR013') >= 0);
  if (invSheet) {
    const data = XLSX.utils.sheet_to_json(wb.Sheets[invSheet], { header: 1, defval: null });
    const inventory = [];
    const seen = {};
    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      if (!row || !row[0]) continue;
      const code = String(row[0]).trim();
      if (!code || seen[code]) continue;
      const stock = (Number(row[8]) || 0) / 1000; // Col 8 = 七彩可用库存(KG→吨)
      if (stock > 0) {
        seen[code] = true;
        inventory.push({ code: code, stock: Math.round(stock * 100) / 100, change: 0, daily: 0 });
      }
    }
    if (inventory.length > 0) result.inventory = inventory;
  }

  // 5. 产品月度入库明细 → seriesInbound（系列 × 月 SAP）
  const seriesSheet = wb.SheetNames.find(s => s === '产品月度入库明细');
  if (seriesSheet) {
    const seriesRows = XLSX.utils.sheet_to_json(wb.Sheets[seriesSheet], { header: 1, defval: null });
    const seriesInbound = [];
    for (let si = 1; si < seriesRows.length; si++) {
      const srow = seriesRows[si];
      if (!srow || srow[0] == null || String(srow[0]).trim() === '') continue;
      const seriesName = String(srow[0]).trim();
      if (!seriesName || seriesName.indexOf('汇总') >= 0 || seriesName.indexOf('合计') >= 0) continue;
      const months = [];
      for (let sm = 1; sm <= 12; sm++) months.push(Math.round((Number(srow[sm]) || 0) * 100) / 100);
      const total = Math.round(((Number(srow[13]) || months.reduce((a, b) => a + b, 0)) || 0) * 100) / 100;
      if (Math.abs(total) < 0.0001 && months.every(v => Math.abs(v) < 0.0001)) continue;
      seriesInbound.push({ series: seriesName, months, total });
    }
    if (seriesInbound.length) result.seriesInbound = seriesInbound;
  }

  result.actualSourceFileName = path.basename(filePath);
  result.actualSourceUpdatedAt = new Date().toISOString();
  if ((result.monthlyPlan || []).length) {
    // 单文件解析时先记为该文件计划；后续手工补充会覆盖 planSource*
    result.planSourceFileName = path.basename(filePath);
    result.planSourceUpdatedAt = result.actualSourceUpdatedAt;
  }
  const dateParts = extractDatePartsFromName(path.basename(filePath));
  result.dataDate = dateParts
    ? (dateParts.year + '-' + String(dateParts.month).padStart(2, '0') + '-' + String(dateParts.day).padStart(2, '0'))
    : '';
  return result;
}

// ============================================================
// Inventory deep structure (ZPPR013 新布局 + ZMMR001 Z400/Z500)
// 口径（KG→吨）：
//   库存合计 = 鞍山成品 + 粉料 + 半成品 + 地方仓 + 寄售
//   鞍山成品 = ZMMR 库存总计(8301+4101+4301) = 非限制 + 质检 + 冻结
//   七彩成品库存 = 非限制（含4301）
//   匹配库存合计 = 非限制剔4301（8301+4101）
//   真正可用 = 可用数量 = 匹配非限制 − SD一/二次占用
// ============================================================
function roundTon(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}
function kgToTon(v) {
  return roundTon((Number(v) || 0) / 1000);
}
function headerIndexMap(headerRow) {
  const map = {};
  (headerRow || []).forEach((h, i) => {
    const key = String(h || '').replace(/\s+/g, '').replace(/\r?\n/g, '');
    if (key && map[key] == null) map[key] = i;
  });
  return map;
}
function pickHeaderIdx(map, names) {
  for (const n of names) {
    const key = String(n).replace(/\s+/g, '');
    if (map[key] != null) return map[key];
  }
  return -1;
}
function isZppr013DeepHeader(headerRow) {
  const map = headerIndexMap(headerRow);
  return pickHeaderIdx(map, ['七彩成品库存']) >= 0 && pickHeaderIdx(map, ['船样数量']) >= 0;
}
/** 解析 ZPPR013 新布局（含船样/冻结/质检/鞍山总和），返回 code → deep 字段（吨） */
function parseZppr013DeepRows(rows) {
  if (!rows || !rows.length || !isZppr013DeepHeader(rows[0])) return null;
  const map = headerIndexMap(rows[0]);
  const ix = {
    code: pickHeaderIdx(map, ['旧物料号']),
    finishedStock: pickHeaderIdx(map, ['七彩成品库存']),
    finishedQc: pickHeaderIdx(map, ['成品质检库存']),
    shipTotal: pickHeaderIdx(map, ['七彩总船样']),
    shipQty: pickHeaderIdx(map, ['船样数量']),
    finishedAvail: pickHeaderIdx(map, ['七彩成品可用库存']),
    freeze: pickHeaderIdx(map, ['冻结库存']),
    powder: pickHeaderIdx(map, ['粉料在产库存']),
    semiUnrestricted: pickHeaderIdx(map, ['半成品非限制库存']),
    semiOccupy: pickHeaderIdx(map, ['半成品占用量']),
    semiAvail: pickHeaderIdx(map, ['半成品可用库存']),
    qicaiAvail: pickHeaderIdx(map, ['七彩可用库存']),
    shanghai: pickHeaderIdx(map, ['上海库']),
    shanghaiTransit: pickHeaderIdx(map, ['上海在途货']),
    guangzhou: pickHeaderIdx(map, ['广州库']),
    guangzhouTransit: pickHeaderIdx(map, ['广州在途货']),
    tianjin: pickHeaderIdx(map, ['天津库']),
    tianjinTransit: pickHeaderIdx(map, ['天津在途货']),
    consignPlw: pickHeaderIdx(map, ['寄售仓库（普立万）', '寄售仓库(普立万)']),
    consignWs: pickHeaderIdx(map, ['寄售仓库（威士伯上海）', '寄售仓库(威士伯上海)']),
    consignWg: pickHeaderIdx(map, ['寄售仓库（威士伯广州）', '寄售仓库(威士伯广州)']),
    consignUs: pickHeaderIdx(map, ['美国寄售库']),
    blendOccupy: pickHeaderIdx(map, ['拼混计划占用成品数量']),
    anshan: pickHeaderIdx(map, ['鞍山成品总和']),
    semiQc: pickHeaderIdx(map, ['半成品质检库存']),
    semiFreeze: pickHeaderIdx(map, ['半成品冻结库存']),
    semiTotal: pickHeaderIdx(map, ['半成品总库存']),
    totalStock: pickHeaderIdx(map, ['总库存'])
  };
  if (ix.code < 0 || ix.finishedStock < 0) return null;
  const cell = (row, i) => (i >= 0 ? Number(row[i]) || 0 : 0);
  const out = {};
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const code = String(row[ix.code] || '').trim();
    if (!code) continue;
    const shanghai = roundTon(kgToTon(cell(row, ix.shanghai)) + kgToTon(cell(row, ix.shanghaiTransit)));
    const guangzhou = roundTon(kgToTon(cell(row, ix.guangzhou)) + kgToTon(cell(row, ix.guangzhouTransit)));
    const tianjin = roundTon(kgToTon(cell(row, ix.tianjin)) + kgToTon(cell(row, ix.tianjinTransit)));
    const consign = kgToTon(
      cell(row, ix.consignPlw) + cell(row, ix.consignWs) + cell(row, ix.consignWg) + cell(row, ix.consignUs)
    );
    const totalStockRaw = ix.totalStock >= 0 ? kgToTon(cell(row, ix.totalStock)) : 0;
    out[code] = {
      anshan: kgToTon(cell(row, ix.anshan)),
      finishedStock: kgToTon(cell(row, ix.finishedStock)),
      finishedQc: kgToTon(cell(row, ix.finishedQc)),
      freeze: kgToTon(cell(row, ix.freeze)),
      shipQty: kgToTon(cell(row, ix.shipQty)),
      shipTotal: kgToTon(cell(row, ix.shipTotal)),
      blendOccupy: kgToTon(cell(row, ix.blendOccupy)),
      finishedAvail: kgToTon(cell(row, ix.finishedAvail)),
      powder: kgToTon(cell(row, ix.powder)),
      semiTotal: kgToTon(cell(row, ix.semiTotal)),
      semiUnrestricted: kgToTon(cell(row, ix.semiUnrestricted)),
      semiOccupy: kgToTon(cell(row, ix.semiOccupy)),
      semiAvail: kgToTon(cell(row, ix.semiAvail)),
      semiQc: kgToTon(cell(row, ix.semiQc)),
      semiFreeze: kgToTon(cell(row, ix.semiFreeze)),
      qicaiAvail: kgToTon(cell(row, ix.qicaiAvail)),
      shanghai,
      guangzhou,
      tianjin,
      warehouse: roundTon(shanghai + guangzhou + tianjin),
      consign,
      totalStock: totalStockRaw > 0
        ? totalStockRaw
        : roundTon(kgToTon(cell(row, ix.anshan)) + kgToTon(cell(row, ix.powder)) + kgToTon(cell(row, ix.semiTotal)) + shanghai + guangzhou + tianjin + consign)
    };
  }
  return out;
}
/** 从 ZMMR001 明细按旧物料号聚合 8301/4101/4301（吨）
 *  8301+4101+4301：库存总计→鞍山；非限制合计→七彩成品
 *  8301+4101：非限制→匹配库存；可用数量→真正可用（=非限制−SD占用）
 *  4301：计入鞍山/七彩成品，匹配界面踢掉
 */
function parseZmmr001AlignByCode(rows) {
  if (!rows || !rows.length) return null;
  const map = headerIndexMap(rows[0]);
  const iLoc = pickHeaderIdx(map, ['库位']);
  const iCode = pickHeaderIdx(map, ['旧物料号']);
  const iTot = pickHeaderIdx(map, ['库存总计']);
  const iAvail = pickHeaderIdx(map, ['可用数量']);
  const iQi = pickHeaderIdx(map, ['质检库存']);
  const iFr = pickHeaderIdx(map, ['冻结库存']);
  const iUn = pickHeaderIdx(map, ['非限制库存']);
  const iShip = pickHeaderIdx(map, ['船样占用']);
  const iSD1 = pickHeaderIdx(map, ['SD第一次占用']);
  const iSD2 = pickHeaderIdx(map, ['SD二次占用数量', 'SD二次占用']);
  const iGrade = pickHeaderIdx(map, ['产品等级']);
  const iGradeDesc = pickHeaderIdx(map, ['等级描述']);
  if (iLoc < 0 || iCode < 0 || iTot < 0) return null;
  const ALIGN = new Set(['8301', '4101', '4301']);
  const MATCH = new Set(['8301', '4101']);
  const gradeLabel = (g, desc) => {
    const d = String(desc || '').trim();
    if (d) return d;
    const m = { 1: '优等品', 2: '一级品', 3: '二级品', 4: '三级品', 5: '四级品', 6: '五级品', 7: '六级品' };
    return m[g] || ('等级' + g);
  };
  const normGrade = (v) => {
    const n = parseFloat(String(v == null ? '' : v).replace(/\s+/g, ''));
    return (Number.isFinite(n) && n > 0) ? Math.round(n) : 0;
  };
  const out = {};
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const code = String(row[iCode] || '').trim();
    const loc = String(row[iLoc] || '').trim();
    if (!code || !ALIGN.has(loc)) continue;
    if (!out[code]) {
      out[code] = {
        stock8301: 0, stock4101: 0, stock4301: 0, alignStock: 0,
        qiAlign: 0, freezeAlign: 0, unrestrictedAll: 0, unrestricted4301: 0,
        qi8301: 0, freeze8301: 0, unrestricted8301: 0,
        available8301: 0, shipOccupy8301: 0, sdOccupy: 0,
        availPass: 0, availFail: 0, availUnknown: 0, _gradeMap: {}
      };
    }
    const tot = kgToTon(row[iTot]);
    const qi = kgToTon(iQi >= 0 ? row[iQi] : 0);
    const fr = kgToTon(iFr >= 0 ? row[iFr] : 0);
    const un = kgToTon(iUn >= 0 ? row[iUn] : 0);
    const av = kgToTon(iAvail >= 0 ? row[iAvail] : 0);
    const sh = kgToTon(iShip >= 0 ? row[iShip] : 0);
    const sd = kgToTon((iSD1 >= 0 ? row[iSD1] : 0) + (iSD2 >= 0 ? row[iSD2] : 0));
    const gNum = iGrade >= 0 ? normGrade(row[iGrade]) : 0;
    const gDesc = iGradeDesc >= 0 ? row[iGradeDesc] : '';
    out[code].alignStock = roundTon(out[code].alignStock + tot);
    out[code].qiAlign = roundTon(out[code].qiAlign + qi);
    out[code].freezeAlign = roundTon(out[code].freezeAlign + fr);
    out[code].unrestrictedAll = roundTon(out[code].unrestrictedAll + un);
    if (loc === '8301') out[code].stock8301 = roundTon(out[code].stock8301 + tot);
    else if (loc === '4101') out[code].stock4101 = roundTon(out[code].stock4101 + tot);
    else if (loc === '4301') {
      out[code].stock4301 = roundTon(out[code].stock4301 + tot);
      out[code].unrestricted4301 = roundTon(out[code].unrestricted4301 + un);
    }
    if (MATCH.has(loc)) {
      out[code].qi8301 = roundTon(out[code].qi8301 + qi);
      out[code].freeze8301 = roundTon(out[code].freeze8301 + fr);
      out[code].unrestricted8301 = roundTon(out[code].unrestricted8301 + un);
      out[code].available8301 = roundTon(out[code].available8301 + av);
      out[code].shipOccupy8301 = roundTon(out[code].shipOccupy8301 + sh);
      out[code].sdOccupy = roundTon(out[code].sdOccupy + sd);
      if (gNum >= 4) out[code].availFail = roundTon(out[code].availFail + av);
      else if (gNum >= 1) out[code].availPass = roundTon(out[code].availPass + av);
      else out[code].availUnknown = roundTon(out[code].availUnknown + av);
      if (Math.abs(av) > 1e-9) {
        const gk = gNum > 0 ? String(gNum) : '0';
        if (!out[code]._gradeMap[gk]) {
          out[code]._gradeMap[gk] = { grade: gNum, label: gradeLabel(gNum, gDesc), available: 0 };
        }
        out[code]._gradeMap[gk].available = roundTon(out[code]._gradeMap[gk].available + av);
        if (gDesc) out[code]._gradeMap[gk].label = gradeLabel(gNum, gDesc);
      }
    }
  }
  Object.keys(out).forEach(code => {
    const z = out[code];
    z.matchVisible = z.unrestricted8301 > 0
      ? z.unrestricted8301
      : roundTon(z.unrestrictedAll - (z.unrestricted4301 || 0));
    if (!(z.sdOccupy > 0) && z.matchVisible != null && z.available8301 != null) {
      const gap = roundTon(z.matchVisible - z.available8301);
      z.sdOccupy = gap > 0 ? gap : 0;
    }
    z.availByGrade = Object.keys(z._gradeMap).map(k => z._gradeMap[k])
      .sort((a, b) => (a.grade || 99) - (b.grade || 99));
    delete z._gradeMap;
  });
  return out;
}
function isZppr013LegacyHeader(headerRow) {
  const map = headerIndexMap(headerRow);
  return pickHeaderIdx(map, ['鞍山成品总和']) >= 0
    && pickHeaderIdx(map, ['七彩成品可用库存']) >= 0
    && pickHeaderIdx(map, ['七彩成品库存']) < 0;
}
/** 旧版 KUCUN 布局（无船样/成品库存拆列）→ 吨 */
function parseZppr013LegacyRows(rows) {
  if (!rows || !rows.length || !isZppr013LegacyHeader(rows[0])) return null;
  const map = headerIndexMap(rows[0]);
  const ix = {
    code: pickHeaderIdx(map, ['旧物料号']),
    anshan: pickHeaderIdx(map, ['鞍山成品总和']),
    finishedAvail: pickHeaderIdx(map, ['七彩成品可用库存']),
    powder: pickHeaderIdx(map, ['粉料在产库存']),
    semiTotal: pickHeaderIdx(map, ['半成品总库存']),
    semiOccupy: pickHeaderIdx(map, ['半成品占用量']),
    semiAvail: pickHeaderIdx(map, ['半成品可用库存']),
    qicaiAvail: pickHeaderIdx(map, ['七彩可用库存']),
    shanghai: pickHeaderIdx(map, ['上海库']),
    guangzhou: pickHeaderIdx(map, ['广州库']),
    tianjin: pickHeaderIdx(map, ['天津库']),
    consignPlw: pickHeaderIdx(map, ['寄售仓库（普立万）', '寄售仓库(普立万)']),
    consignWs: pickHeaderIdx(map, ['寄售仓库（威士伯上海）', '寄售仓库(威士伯上海)']),
    consignWg: pickHeaderIdx(map, ['寄售仓库（威士伯广州）', '寄售仓库(威士伯广州)']),
    semiQc: pickHeaderIdx(map, ['半成品质检库存']),
    semiFreeze: pickHeaderIdx(map, ['半成品冻结库存'])
  };
  if (ix.code < 0 || ix.anshan < 0) return null;
  const cell = (row, i) => (i >= 0 ? Number(row[i]) || 0 : 0);
  const out = {};
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const code = String(row[ix.code] || '').trim();
    if (!code) continue;
    const shanghai = kgToTon(cell(row, ix.shanghai));
    const guangzhou = kgToTon(cell(row, ix.guangzhou));
    const tianjin = kgToTon(cell(row, ix.tianjin));
    const consign = kgToTon(cell(row, ix.consignPlw) + cell(row, ix.consignWs) + cell(row, ix.consignWg));
    const anshan = kgToTon(cell(row, ix.anshan));
    const powder = kgToTon(cell(row, ix.powder));
    const semiTotal = kgToTon(cell(row, ix.semiTotal));
    out[code] = {
      anshan,
      finishedAvail: kgToTon(cell(row, ix.finishedAvail)),
      powder,
      semiTotal,
      semiOccupy: kgToTon(cell(row, ix.semiOccupy)),
      semiAvail: kgToTon(cell(row, ix.semiAvail)),
      semiQc: kgToTon(cell(row, ix.semiQc)),
      semiFreeze: kgToTon(cell(row, ix.semiFreeze)),
      qicaiAvail: kgToTon(cell(row, ix.qicaiAvail)),
      shanghai,
      guangzhou,
      tianjin,
      warehouse: roundTon(shanghai + guangzhou + tianjin),
      consign,
      totalStock: roundTon(anshan + powder + semiTotal + shanghai + guangzhou + tianjin + consign)
    };
  }
  return out;
}
function listSapExportCandidates() {
  const dir = path.join(SRC, 'SAP导出');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(f => /\.xlsx?$/i.test(f) && !f.startsWith('~$'))
    .map(name => ({
      name,
      fullPath: path.join(dir, name),
      rank: extractDateRankFromName(name),
      mtime: fs.statSync(path.join(dir, name)).mtimeMs
    }))
    .sort((a, b) => (b.rank - a.rank) || (b.mtime - a.mtime));
}
function loadZppr013Maps(invWb) {
  let deep = null;
  let legacy = null;
  // sheet（二）
  if (invWb) {
    const detailSheet = invWb.SheetNames.find(s => s && s.indexOf('（二）') >= 0 && s.indexOf('ZPPR013') >= 0);
    if (detailSheet) {
      const rows = XLSX.utils.sheet_to_json(invWb.Sheets[detailSheet], { header: 1, defval: null });
      const d = parseZppr013DeepRows(rows);
      const l = parseZppr013LegacyRows(rows);
      if (d) deep = { map: d, source: detailSheet };
      if (l) legacy = { map: l, source: detailSheet };
    }
  }
  // SAP 导出：分别找最新深布局 / 最新旧布局 KUCUN
  for (const c of listSapExportCandidates().slice(0, 50)) {
    if (deep && legacy) break;
    try {
      const wb = XLSX.readFile(c.fullPath);
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null });
      if (!deep) {
        const d = parseZppr013DeepRows(rows);
        if (d) deep = { map: d, source: c.name };
      }
      if (!legacy && (/^KUCUN_/i.test(c.name) || isZppr013LegacyHeader(rows[0]))) {
        const l = parseZppr013LegacyRows(rows);
        if (l) legacy = { map: l, source: c.name };
      }
    } catch (e) { /* skip */ }
  }
  return { deep, legacy };
}
function loadZmmr001AlignMap(invWb) {
  // 1) 库存报表 sheet（四）Z400 — 需有实际数据行
  if (invWb) {
    const sheet4 = invWb.SheetNames.find(s => s && /ZMMR001/i.test(s) && /Z400|Z500|产成品|半成品/.test(s));
    if (sheet4) {
      const rows = XLSX.utils.sheet_to_json(invWb.Sheets[sheet4], { header: 1, defval: null });
      const parsed = parseZmmr001AlignByCode(rows);
      if (parsed && Object.keys(parsed).length) return { map: parsed, source: sheet4 };
    }
  }
  // 2) SAP ZHONGJT_Z400_* + ZHONGJT_Z500_*（真正可用；评估类已分开导出）
  const zFiles = [];
  const z400 = findLatestSapExportFile([(name) => /^ZHONGJT_Z400_/i.test(name)]);
  const z500 = findLatestSapExportFile([(name) => /^ZHONGJT_Z500_/i.test(name)]);
  if (z400) zFiles.push(z400);
  if (z500) zFiles.push(z500);
  if (zFiles.length) {
    try {
      let allRows = null;
      const sources = [];
      for (const fp of zFiles) {
        const wb = XLSX.readFile(fp);
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null });
        if (!rows || !rows.length) continue;
        sources.push(path.basename(fp));
        if (!allRows) allRows = rows.slice();
        else allRows = allRows.concat(rows.slice(1));
      }
      if (allRows) {
        const parsed = parseZmmr001AlignByCode(allRows);
        if (parsed) return { map: parsed, source: sources.join('+') };
      }
    } catch (e) { /* ignore */ }
  }
  return null;
}
function enrichInvDeepStructure(result, invWb) {
  const zpprMaps = loadZppr013Maps(invWb);
  const zmmr = loadZmmr001AlignMap(invWb);
  const deepMap = (zpprMaps.deep && zpprMaps.deep.map) || {};
  const legacyMap = (zpprMaps.legacy && zpprMaps.legacy.map) || {};
  const zmmrMap = (zmmr && zmmr.map) || {};
  result.deepMeta = {
    zpprSource: zpprMaps.deep ? zpprMaps.deep.source : (zpprMaps.legacy ? zpprMaps.legacy.source : null),
    zpprLegacySource: zpprMaps.legacy ? zpprMaps.legacy.source : null,
    zmmrSource: zmmr ? zmmr.source : null,
    alignLocs: ['8301', '4101']
  };
  if (!Object.keys(deepMap).length && !Object.keys(legacyMap).length && !Object.keys(zmmrMap).length) {
    return result;
  }
  const ALIGN_TOL = 0.05; // 吨
  const all = (result.dyeProducts || []).concat(result.interProducts || []);
  let deepCount = 0;
  for (const p of all) {
    const d0 = deepMap[p.code];
    const l0 = legacyMap[p.code];
    const z = zmmrMap[p.code];
    if (!d0 && !l0 && !z) continue;
    // 合并：深布局提供船样/成品库存拆解；旧 KUCUN 提供当天下午更新的鞍山/仓/粉料；ZMMR 提供真正可用
    const deep = Object.assign({}, d0 || {}, l0 || {});
    if (z) {
      // 鞍山=库存总计；七彩成品=非限制全量；质检/冻结用对齐库位合计（非限制可为 0）
      if (z.alignStock > 0) deep.anshan = z.alignStock;
      deep.finishedStock = z.unrestrictedAll > 0 ? z.unrestrictedAll : (z.unrestricted8301 || 0);
      const zQi = z.qiAlign != null ? z.qiAlign : z.qi8301;
      const zFr = z.freezeAlign != null ? z.freezeAlign : z.freeze8301;
      deep.freeze = zFr;
      deep.finishedQc = zQi;
      if (deep.finishedAvail != null && (deep.finishedStock || 0) > 0) {
        const estShip = roundTon(deep.finishedStock - (deep.finishedAvail || 0) - (deep.blendOccupy || 0));
        deep.shipQty = estShip > 0 ? estShip : 0;
      } else if (d0 && d0.shipQty > 0) {
        deep.shipQty = d0.shipQty;
      }
      if (!(deep.anshan > 0)) {
        deep.anshan = roundTon((deep.finishedStock || 0) + (deep.freeze || 0) + (deep.finishedQc || 0));
      }
      deep.zmmr = {
        alignStock: z.alignStock,
        unrestrictedAll: z.unrestrictedAll,
        unrestricted4301: z.unrestricted4301 || 0,
        stock8301: z.stock8301,
        stock4101: z.stock4101,
        stock4301: z.stock4301,
        qi: zQi,
        freeze: zFr,
        matchVisible: z.matchVisible,
        available: z.available8301,
        sdOccupy: z.sdOccupy || 0,
        shipOccupy: z.shipOccupy8301,
        availPass: z.availPass || 0,
        availFail: z.availFail || 0,
        availUnknown: z.availUnknown || 0,
        availByGrade: z.availByGrade || [],
        aligned: true
      };
    } else if (d0) {
      // 无 ZMMR 时保留深布局拆解
      ['finishedStock', 'finishedQc', 'freeze', 'shipQty', 'shipTotal', 'blendOccupy'].forEach(k => {
        if (d0[k] != null) deep[k] = d0[k];
      });
    }
    // 页签（二）拆列为空时，用页签（一）权威数回填（总库存=col22）
    if (!(deep.powder > 0) && (p.powder > 0)) deep.powder = p.powder;
    if (!(deep.semiTotal > 0) && (p.semi > 0)) deep.semiTotal = p.semi;
    if (!(deep.consign > 0) && (p.consign > 0)) deep.consign = p.consign;
    const pWh = roundTon((p.shanghai || 0) + (p.guangzhou || 0) + (p.tianjin || 0));
    if (!(deep.warehouse > 0) && pWh > 0) {
      deep.warehouse = pWh;
      deep.shanghai = p.shanghai || 0;
      deep.guangzhou = p.guangzhou || 0;
      deep.tianjin = p.tianjin || 0;
    }
    if (!(deep.anshan > 0) && (p.finished > 0)) deep.anshan = p.finished;
    if (!(deep.totalStock > 0)) {
      deep.totalStock = roundTon(
        (deep.anshan || 0) + (deep.powder || 0) + (deep.semiTotal || 0) +
        (deep.warehouse || 0) + (deep.consign || 0)
      );
    }
    // 总库存权威口径：KUCUN/ZPPR「总库存」，不用页签（一）合计（模板含手工 ± 修正）
    if (deep.totalStock > 0) {
      p.stock = roundTon(deep.totalStock);
      p.warnTotal = p.stock;
    } else if (p.stock > 0) {
      deep.totalStock = roundTon(p.stock);
      p.warnTotal = p.stock;
    }
    p.deep = deep;
    deepCount++;
  }
  const sumKeys = [
    'anshan', 'finishedStock', 'finishedQc', 'freeze', 'shipQty', 'shipTotal',
    'blendOccupy', 'finishedAvail', 'powder', 'semiTotal', 'warehouse', 'consign', 'totalStock'
  ];
  const deepSummary = { count: deepCount };
  sumKeys.forEach(k => { deepSummary[k] = 0; });
  deepSummary.zmmrAlign = 0;
  deepSummary.zmmrMatchVisible = 0;
  deepSummary.zmmrAvailable = 0;
  deepSummary.zmmrShipOccupy = 0;
  deepSummary.zmmrSdOccupy = 0;
  deepSummary.zmmrUnrestricted4301 = 0;
  deepSummary.zmmrUnrestrictedAll = 0;
  deepSummary.zmmrAvailPass = 0;
  deepSummary.zmmrAvailFail = 0;
  deepSummary.zmmrAvailUnknown = 0;
  for (const p of all) {
    if (!p.deep) continue;
    sumKeys.forEach(k => { deepSummary[k] = roundTon(deepSummary[k] + (p.deep[k] || 0)); });
    if (p.deep.zmmr) {
      deepSummary.zmmrAlign = roundTon(deepSummary.zmmrAlign + (p.deep.zmmr.alignStock || 0));
      deepSummary.zmmrMatchVisible = roundTon(deepSummary.zmmrMatchVisible + (p.deep.zmmr.matchVisible || 0));
      deepSummary.zmmrAvailable = roundTon(deepSummary.zmmrAvailable + (p.deep.zmmr.available || 0));
      deepSummary.zmmrShipOccupy = roundTon(deepSummary.zmmrShipOccupy + (p.deep.zmmr.shipOccupy || 0));
      deepSummary.zmmrSdOccupy = roundTon(deepSummary.zmmrSdOccupy + (p.deep.zmmr.sdOccupy || 0));
      deepSummary.zmmrUnrestricted4301 = roundTon(deepSummary.zmmrUnrestricted4301 + (p.deep.zmmr.unrestricted4301 || 0));
      deepSummary.zmmrUnrestrictedAll = roundTon(deepSummary.zmmrUnrestrictedAll + (p.deep.zmmr.unrestrictedAll || 0));
      deepSummary.zmmrAvailPass = roundTon(deepSummary.zmmrAvailPass + (p.deep.zmmr.availPass || 0));
      deepSummary.zmmrAvailFail = roundTon(deepSummary.zmmrAvailFail + (p.deep.zmmr.availFail || 0));
      deepSummary.zmmrAvailUnknown = roundTon(deepSummary.zmmrAvailUnknown + (p.deep.zmmr.availUnknown || 0));
    }
  }
  result.deepSummary = deepSummary;
  console.log('  库存深挖: ZPPR深=', result.deepMeta.zpprSource || '-',
    'ZPPR旧=', result.deepMeta.zpprLegacySource || '-',
    'ZMMR001=', result.deepMeta.zmmrSource || '-',
    '产品数=', deepCount,
    '真正可用合计=', deepSummary.zmmrAvailable, '吨');
  return result;
}

// keep findLatestSapExportFile used above — stub removed duplicate loadZppr013DeepMap
function findLatestSapExportFile(predicates) {
  const dir = path.join(SRC, 'SAP导出');
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir).filter(f => /\.xlsx?$/i.test(f) && !f.startsWith('~$'));
  const scored = [];
  for (const name of files) {
    const fullPath = path.join(dir, name);
    let ok = true;
    for (const pred of predicates) {
      if (!pred(name, fullPath)) { ok = false; break; }
    }
    if (!ok) continue;
    scored.push({
      name,
      fullPath,
      rank: extractDateRankFromName(name),
      mtime: fs.statSync(fullPath).mtimeMs
    });
  }
  scored.sort((a, b) => (b.rank - a.rank) || (b.mtime - a.mtime));
  return scored.length ? scored[0].fullPath : null;
}
function findLatestKucunExport() {
  return findLatestSapExportFile([(name) => /^KUCUN_/i.test(name)]);
}
function sumInvProductFields(products) {
  const sub = { finished: 0, powder: 0, semi: 0, shanghai: 0, guangzhou: 0, tianjin: 0, consign: 0, stock: 0 };
  (products || []).forEach(p => {
    sub.finished = roundTon(sub.finished + (p.finished || 0));
    sub.powder = roundTon(sub.powder + (p.powder || 0));
    sub.semi = roundTon(sub.semi + (p.semi || 0));
    sub.shanghai = roundTon(sub.shanghai + (p.shanghai || 0));
    sub.guangzhou = roundTon(sub.guangzhou + (p.guangzhou || 0));
    sub.tianjin = roundTon(sub.tianjin + (p.tianjin || 0));
    sub.consign = roundTon(sub.consign + (p.consign || 0));
    sub.stock = roundTon(sub.stock + (p.stock || 0));
  });
  return sub;
}
function buildInvProductFromZpprDeep(code, deep) {
  const stock = deep.totalStock > 0
    ? deep.totalStock
    : roundTon((deep.anshan || 0) + (deep.powder || 0) + (deep.semiTotal || 0) + (deep.warehouse || 0) + (deep.consign || 0));
  return {
    code,
    finished: deep.anshan || 0,
    powder: deep.powder || 0,
    semi: deep.semiTotal || 0,
    shanghai: deep.shanghai || 0,
    guangzhou: deep.guangzhou || 0,
    tianjin: deep.tianjin || 0,
    consign: deep.consign || 0,
    stock,
    category: '',
    name: code,
    change: 0,
    daily: 0,
    warnTotal: stock
  };
}
function loadZppr013DeepMapFromFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const wb = XLSX.readFile(filePath);
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null });
    return parseZppr013DeepRows(rows) || parseZppr013LegacyRows(rows);
  } catch (e) {
    return null;
  }
}
/** 从 SAP KUCUN 汇总导出直读库存（替代 26年库存报表 auto） */
function parseInvFromSapExports(kucunFile) {
  const deepMap = loadZppr013DeepMapFromFile(kucunFile);
  if (!deepMap || !Object.keys(deepMap).length) return null;
  const dyeProducts = [];
  const interProducts = [];
  Object.keys(deepMap).forEach(code => {
    const product = buildInvProductFromZpprDeep(code, deepMap[code]);
    if (/^(PP|APP|PS[A-Z])/.test(code)) dyeProducts.push(product);
    else if (/^(PZ|APZ|PAX)/.test(code)) interProducts.push(product);
  });
  const filterZero = (arr) => arr.filter(p => p.stock !== 0 || p.finished > 0 || p.semi > 0 || p.powder > 0);
  const dyeFiltered = filterZero(dyeProducts);
  const interFiltered = filterZero(interProducts);
  const dyeSubtotal = sumInvProductFields(dyeFiltered);
  const interSubtotal = sumInvProductFields(interFiltered);
  const grandTotal = sumInvProductFields(dyeFiltered.concat(interFiltered));
  const result = {
    loaded: true,
    fileName: path.basename(kucunFile),
    sourceType: 'sap_kucun',
    kucunFileName: path.basename(kucunFile),
    summary: {
      '七彩产成品': grandTotal.finished,
      '半成品': grandTotal.semi,
      '粉料在产': grandTotal.powder,
      '上海库': grandTotal.shanghai,
      '广州库': grandTotal.guangzhou,
      '天津库': grandTotal.tianjin
    },
    dyeSubtotal,
    interSubtotal,
    grandTotal,
    dyeProducts: dyeFiltered,
    interProducts: interFiltered,
    products: dyeFiltered.concat(interFiltered)
  };
  enrichInvDeepStructure(result, null);
  result.products = result.dyeProducts.concat(result.interProducts);
  return result;
}

// ============================================================
// Parse inventory report
// Columns (from row 12 header):
//   col[0]=成品编码, col[1]=七彩成品库存, col[2]=七彩成品剩余库存
//   col[3]=半成品编码, col[4]=粉料在产库存(整体), col[5]=粉料在产已粉, col[6]=粉料在产待粉
//   col[7]=半成品总库存, col[8]=半成品冻结, col[9]=半成品质检, col[10]=半成品占用量, col[11]=半成品可用库存
//   col[12]=七彩可用库存, col[13]=上海库, col[14]=广州库, col[15]=天津库
//   col[16]=寄售仓库(普立万), col[17]=寄售仓库(威士伯), col[18]=待交订单
//   col[19]=半成品质检2, col[20]=半成品冻结2, col[21]=类别, col[22]=合计(公式加和), col[23]=产品名
// ============================================================
function parseInvFile(filePath) {
  const wb = XLSX.readFile(filePath);
  const result = { loaded: true, fileName: path.basename(filePath) };

  const summarySheet = wb.SheetNames.find(s => s && s.indexOf('库存报表') >= 0 && s.indexOf('（一）') >= 0);
  if (!summarySheet) return result;

  const data = XLSX.utils.sheet_to_json(wb.Sheets[summarySheet], { header: 1, defval: null });

  // 1. Parse top summary rows (2-7): 七彩产成品, 半成品, 粉料在产, 上海库, 广州库, 天津库
  const summary = {};
  for (let i = 2; i < Math.min(data.length, 8); i++) {
    const row = data[i];
    if (!row || !row[0]) continue;
    const name = String(row[0] || '').trim();
    const val = Number(row[1]) || 0;
    if (name && val > 0) summary[name] = Math.round(val * 100) / 100;
  }

  // 2. Parse product rows (from row 13, after header row 12)
  //    Classify by code prefix: PP/APP/PS → dye, PZ/APZ/PAX → intermediate
  const dyeProducts = [];
  const interProducts = [];
  let dyeSubtotal = null;
  let interSubtotal = null;
  let grandTotal = null;

  for (let i = 13; i < data.length; i++) {
    const row = data[i];
    if (!row || !row[0]) continue;
    const code = String(row[0] || '').trim();
    if (!code) continue;

    // Subtotal / total rows
    if (code === '染颜料合计') {
      dyeSubtotal = {
        finished: Math.round((Number(row[1]) || 0) * 100) / 100,
        powder: Math.round((Number(row[4]) || 0) * 100) / 100,
        semi: Math.round((Number(row[7]) || 0) * 100) / 100,
        shanghai: Math.round((Number(row[13]) || 0) * 100) / 100,
        guangzhou: Math.round((Number(row[14]) || 0) * 100) / 100,
        tianjin: Math.round((Number(row[15]) || 0) * 100) / 100,
        consign: Math.round(((Number(row[16]) || 0) + (Number(row[17]) || 0)) * 100) / 100,
        stock: Math.round((Number(row[22]) || 0) * 100) / 100
      };
      continue;
    }
    if (code === '中间体合计') {
      interSubtotal = {
        finished: Math.round((Number(row[1]) || 0) * 100) / 100,
        powder: Math.round((Number(row[4]) || 0) * 100) / 100,
        semi: Math.round((Number(row[7]) || 0) * 100) / 100,
        shanghai: Math.round((Number(row[13]) || 0) * 100) / 100,
        guangzhou: Math.round((Number(row[14]) || 0) * 100) / 100,
        tianjin: Math.round((Number(row[15]) || 0) * 100) / 100,
        consign: Math.round(((Number(row[16]) || 0) + (Number(row[17]) || 0)) * 100) / 100,
        stock: Math.round((Number(row[22]) || 0) * 100) / 100
      };
      continue;
    }
    if (code === '总合计') {
      grandTotal = {
        finished: Math.round((Number(row[1]) || 0) * 100) / 100,
        powder: Math.round((Number(row[4]) || 0) * 100) / 100,
        semi: Math.round((Number(row[7]) || 0) * 100) / 100,
        shanghai: Math.round((Number(row[13]) || 0) * 100) / 100,
        guangzhou: Math.round((Number(row[14]) || 0) * 100) / 100,
        tianjin: Math.round((Number(row[15]) || 0) * 100) / 100,
        consign: Math.round(((Number(row[16]) || 0) + (Number(row[17]) || 0)) * 100) / 100,
        stock: Math.round((Number(row[22]) || 0) * 100) / 100
      };
      continue;
    }

    // Product row — component fields from Sheet 1 (col[22]=stock is authoritative)
    const stock = Number(row[22]) || 0;
    const category = String(row[21] || '').trim();
    const productName = String(row[23] || '').trim();

    const product = {
      code: code,
      finished: Math.round((Number(row[1]) || 0) * 100) / 100,
      powder: Math.round((Number(row[4]) || 0) * 100) / 100,
      semi: Math.round((Number(row[7]) || 0) * 100) / 100,
      shanghai: Math.round((Number(row[13]) || 0) * 100) / 100,
      guangzhou: Math.round((Number(row[14]) || 0) * 100) / 100,
      tianjin: Math.round((Number(row[15]) || 0) * 100) / 100,
      consign: Math.round(((Number(row[16]) || 0) + (Number(row[17]) || 0)) * 100) / 100,
      stock: Math.round(stock * 100) / 100,
      category: category,
      name: productName || category,
      change: 0,
      daily: 0
    };

    // Classify by prefix
    if (/^(PP|APP|PS[A-Z])/.test(code)) {
      dyeProducts.push(product);
    } else if (/^(PZ|APZ|PAX)/.test(code)) {
      interProducts.push(product);
    }
    // Skip classification rows (named rows like "名称", numbers, etc.)
  }

  // 3. Parse （二）ZPPR013 detail for per-product component breakdown
  const detailSheet = wb.SheetNames.find(s => s && s.indexOf('（二）') >= 0 && s.indexOf('ZPPR013') >= 0);
  if (detailSheet) {
    const ddata = XLSX.utils.sheet_to_json(wb.Sheets[detailSheet], { header: 1, defval: null });
    // Col mapping (all values in KG → converted to 吨 by /1000):
    // A=旧物料号, C=七彩成品可用库存, E=粉料在产库存, F=半成品总库存, H=半成品可用库存,
    // J=上海库, L=广州库, N=天津库, P=寄售仓库（普立万）
    const detailMap = {};
    for (let i = 1; i < ddata.length; i++) {
      const row = ddata[i];
      if (!row || !row[0]) continue;
      const code = String(row[0]).trim();
      if (!code) continue;
      detailMap[code] = {
        finished: Math.round((Number(row[2]) || 0) / 1000 * 100) / 100,
        powder:   Math.round((Number(row[4]) || 0) / 1000 * 100) / 100,
        semiTotal: Math.round((Number(row[5]) || 0) / 1000 * 100) / 100,
        semiAvail: Math.round((Number(row[7]) || 0) / 1000 * 100) / 100,
        shanghai:  Math.round((Number(row[9]) || 0) / 1000 * 100) / 100,
        guangzhou: Math.round((Number(row[11]) || 0) / 1000 * 100) / 100,
        tianjin:   Math.round((Number(row[13]) || 0) / 1000 * 100) / 100,
        consign:   Math.round((Number(row[15]) || 0) / 1000 * 100) / 100
      };
    }

    // Set warnTotal = stock (Sheet 1 col[22] is the authoritative total)
    const allProducts = dyeProducts.concat(interProducts);
    for (const p of allProducts) {
      p.warnTotal = p.stock;
    }
  }

  // Remove products with zero stock (and no detail data)
  const filterZero = (arr) => arr.filter(p => p.stock !== 0 || p.finished > 0 || p.semi > 0 || p.powder > 0);

  result.summary = summary;
  result.dyeSubtotal = dyeSubtotal;
  result.interSubtotal = interSubtotal;
  result.grandTotal = grandTotal;
  result.dyeProducts = filterZero(dyeProducts);
  result.interProducts = filterZero(interProducts);
  result.products = result.dyeProducts.concat(result.interProducts);
  enrichInvDeepStructure(result, wb);
  result.products = result.dyeProducts.concat(result.interProducts);
  return result;
}

/** 轻量读取 KUCUN 汇总总库存（吨），供多期历史周转计算 */
function parseKucunStockSnapshot(filePath) {
  const base = path.basename(filePath);
  const parts = extractDatePartsFromName(base);
  if (!parts) return null;
  const year = parts.year;
  const mm = parts.month;
  const dd = parts.day;
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const rank = year * 10000 + mm * 100 + dd;
  const deepMap = loadZppr013DeepMapFromFile(filePath);
  if (!deepMap) return null;
  let stock = 0;
  let finished = 0;
  const byCode = {};
  Object.keys(deepMap).forEach(code => {
    const d = deepMap[code];
    const codeStock = roundTon(d.totalStock || 0);
    stock = roundTon(stock + codeStock);
    if (/^(PP|APP|PS[A-Z])/.test(code)) finished = roundTon(finished + (d.anshan || 0));
    if (codeStock > 0 || (d.anshan || 0) > 0 || (d.finishedStock || 0) > 0) {
      byCode[code] = codeStock;
    }
  });
  if (!(stock > 0)) return null;
  const date = year + '-' + String(mm).padStart(2, '0') + '-' + String(dd).padStart(2, '0');
  return {
    date,
    year,
    month: mm,
    day: dd,
    rank,
    fileName: base,
    stock,
    finished,
    byCode
  };
}
/** @deprecated 回退：旧库存报表页签（一）总合计（含模板手工修正，勿作权威口径） */
function parseInvStockSnapshot(filePath) {
  const base = path.basename(filePath);
  const parts = extractDatePartsFromName(base);
  if (!parts) return null;
  const year = parts.year;
  const mm = parts.month;
  const dd = parts.day;
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const rank = year * 10000 + mm * 100 + dd;
  const wb = XLSX.readFile(filePath);
  const detailSheet = wb.SheetNames.find(s => s && s.indexOf('（二）') >= 0 && s.indexOf('ZPPR013') >= 0);
  if (detailSheet) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[detailSheet], { header: 1, defval: null });
    const deepMap = parseZppr013DeepRows(rows) || parseZppr013LegacyRows(rows);
    if (deepMap) {
      let stock = 0;
      let finished = 0;
      const byCode = {};
      Object.keys(deepMap).forEach(code => {
        const d = deepMap[code];
        const codeStock = roundTon(d.totalStock || 0);
        stock = roundTon(stock + codeStock);
        if (/^(PP|APP|PS[A-Z])/.test(code)) finished = roundTon(finished + (d.anshan || 0));
        if (codeStock > 0 || (d.anshan || 0) > 0 || (d.finishedStock || 0) > 0) {
          byCode[code] = codeStock;
        }
      });
      if (stock > 0) {
        return {
          date: year + '-' + String(mm).padStart(2, '0') + '-' + String(dd).padStart(2, '0'),
          year, month: mm, day: dd, rank, fileName: base, stock, finished, byCode
        };
      }
    }
  }
  const summarySheet = wb.SheetNames.find(s => s && s.indexOf('库存报表') >= 0 && s.indexOf('（一）') >= 0);
  if (!summarySheet) return null;
  const data = XLSX.utils.sheet_to_json(wb.Sheets[summarySheet], { header: 1, defval: null });
  let stock = 0;
  let finished = 0;
  for (let i = 2; i < Math.min(data.length, 8); i++) {
    const row = data[i];
    if (!row || !row[0]) continue;
    const name = String(row[0] || '').trim();
    if (name.indexOf('七彩产成品') >= 0 || name === '产成品') {
      finished = Math.round((Number(row[1]) || 0) * 100) / 100;
    }
  }
  for (let i = 13; i < data.length; i++) {
    const row = data[i];
    if (!row || !row[0]) continue;
    if (String(row[0]).trim() === '总合计') {
      stock = Math.round((Number(row[22]) || 0) * 100) / 100;
      break;
    }
  }
  if (!(stock > 0)) return null;
  const date = year + '-' + String(mm).padStart(2, '0') + '-' + String(dd).padStart(2, '0');
  return {
    date,
    year,
    month: mm,
    day: dd,
    rank,
    fileName: base,
    stock,
    finished
  };
}

function collectInvHistorySnapshots() {
  const byRank = new Map();
  const kucunDir = path.join(SRC, 'SAP导出');
  if (fs.existsSync(kucunDir)) {
    fs.readdirSync(kucunDir).forEach(name => {
      if (!/^KUCUN_/i.test(name) || !/\.xlsx?$/i.test(name) || name.startsWith('~$')) return;
      const rank = extractDateRankFromName(name);
      if (!rank) return;
      byRank.set(rank, { name, fullPath: path.join(kucunDir, name), fromKucun: true, rank });
    });
  }
  const dir = path.join(SRC, '制造一部');
  const autoDir = path.join(dir, 'auto');
  [dir, autoDir].forEach(scanDir => {
    if (!fs.existsSync(scanDir)) return;
    const fromAuto = scanDir === autoDir;
    fs.readdirSync(scanDir).forEach(name => {
      if (!/库存报表/.test(name) || !/\.xlsx?$/i.test(name) || name.startsWith('~$')) return;
      const rank = extractDateRankFromName(name);
      if (!rank) return;
      const prev = byRank.get(rank);
      if (prev && prev.fromKucun) return;
      const fullPath = path.join(scanDir, name);
      if (!prev || (fromAuto && !prev.fromAuto)) {
        byRank.set(rank, { name, fullPath, fromAuto, rank });
      }
    });
  });
  const snaps = [];
  const productHistory = {};
  Array.from(byRank.values())
    .sort((a, b) => a.rank - b.rank)
    .forEach(m => {
      try {
        const snap = m.fromKucun
          ? parseKucunStockSnapshot(m.fullPath)
          : parseInvStockSnapshot(m.fullPath);
        if (!snap) return;
        const byCode = snap.byCode || null;
        if (byCode) {
          Object.keys(byCode).forEach(code => {
            if (!productHistory[code]) productHistory[code] = [];
            productHistory[code].push({ date: snap.date, stock: byCode[code] });
          });
          delete snap.byCode;
        }
        snaps.push(snap);
      } catch (e) {
        console.warn('  [WARN] 库存快照解析失败:', m.name, e.message);
      }
    });
  snaps.productHistory = productHistory;
  return snaps;
}

function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

function pickMonthEndInvSnap(history, year, month) {
  const y = Number(year) || new Date().getFullYear();
  const m = Number(month) || 0;
  const startRank = y * 10000 + m * 100 + 1;
  const endRank = y * 10000 + m * 100 + daysInMonth(y, m);
  const inMonth = (history || []).filter(h => {
    const hr = Number(h && h.rank) || 0;
    if (hr >= 10000101) return hr >= startRank && hr <= endRank;
    return Number(h && h.year) === y && hr >= (m * 100 + 1) && hr <= (m * 100 + daysInMonth(y, m));
  });
  if (!inMonth.length) return null;
  return inMonth[inMonth.length - 1];
}

/** 数量口径库存周转：出库=厂区发货(吨)，库存=报表总合计(吨) */
function buildQtyInventoryTurnover(history, sc) {
  const snaps = (history || []).slice().sort((a, b) => (a.year - b.year) || (a.rank - b.rank));
  const empty = {
    loaded: false,
    unit: '吨',
    outboundMetric: '厂区发货',
    formula: '月周转次数=当月厂区发货÷平均库存；平均库存=(月初+月末)/2；周转天数=当月天数÷月周转次数',
    history: snaps,
    months: [],
    latest: null
  };
  if (!snaps.length) return empty;

  const monthEnds = new Map(); // key year-month -> snap
  snaps.forEach(s => {
    const key = s.year + '-' + s.month;
    const prev = monthEnds.get(key);
    if (!prev || s.rank >= prev.rank) monthEnds.set(key, s);
  });

  const scMonths = (sc && sc.allMonths) || [];
  const months = [];
  const dataYear = (snaps.length ? Number(snaps[snaps.length - 1].year) : 0) || new Date().getFullYear();
  scMonths.forEach(entry => {
    const month = Number(entry.month) || 0;
    if (month < 1 || month > 12) return;
    const year = dataYear;
    const ship = Number((((entry.metrics || {})['厂区发货'] || {}).monthly)) || 0;
    if (!(ship > 0)) return;
    const end = pickMonthEndInvSnap(snaps, year, month);
    if (!end) return;
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    let begin = monthEnds.get(prevYear + '-' + prevMonth) || null;
    let beginApprox = false;
    if (!begin) {
      const startRank = year * 10000 + month * 100 + 1;
      const endRank = year * 10000 + month * 100 + daysInMonth(year, month);
      const inMonth = snaps.filter(h => {
        const hr = Number(h && h.rank) || 0;
        if (hr >= 10000101) return hr >= startRank && hr <= endRank;
        return Number(h && h.year) === year && hr >= (month * 100 + 1) && hr <= (month * 100 + daysInMonth(year, month));
      });
      if (inMonth.length >= 2) {
        begin = inMonth[0];
        beginApprox = true;
      } else {
        return;
      }
    }
    const avgStock = Math.round(((Number(begin.stock) || 0) + (Number(end.stock) || 0)) / 2 * 100) / 100;
    if (!(avgStock > 0)) return;
    const dim = daysInMonth(year, month);
    const monthTimes = Math.round((ship / avgStock) * 1000) / 1000;
    const annualTimes = Math.round((monthTimes * 12) * 100) / 100;
    const turnoverDays = Math.round((avgStock / (ship / dim)) * 10) / 10;
    const monthEndDay = daysInMonth(year, month);
    const partial = end.day < monthEndDay;
    months.push({
      year,
      month,
      label: month + '月',
      ship: Math.round(ship * 100) / 100,
      beginStock: begin.stock,
      beginDate: begin.date,
      beginFile: begin.fileName,
      beginApprox,
      endStock: end.stock,
      endDate: end.date,
      endFile: end.fileName,
      avgStock,
      monthTimes,
      annualTimes,
      turnoverDays,
      daysInMonth: dim,
      partial
    });
  });

  months.sort((a, b) => (a.year - b.year) || (a.month - b.month));
  const complete = months.filter(m => !m.partial);
  const latest = (complete.length ? complete[complete.length - 1] : (months.length ? months[months.length - 1] : null));

  return {
    loaded: months.length > 0,
    unit: '吨',
    outboundMetric: '厂区发货',
    formula: '月周转次数=当月厂区发货÷平均库存；平均库存=(月初+月末)/2；周转天数=当月天数÷月周转次数；年化次数≈月次数×12',
    history: snaps.map(s => ({
      date: s.date,
      month: s.month,
      day: s.day,
      fileName: s.fileName,
      stock: s.stock,
      finished: s.finished
    })),
    months,
    latest
  };
}

// ============================================================
// Parse SC efficiency file
// ============================================================
function parseSCFile(filePath, preferredCurrentMonth) {
  const wb = XLSX.readFile(filePath);
  const result = { loaded: true, fileName: path.basename(filePath) };
  const workbookSheets = (wb && wb.Workbook && Array.isArray(wb.Workbook.Sheets)) ? wb.Workbook.Sheets : [];
  function isVisibleSheet(name) {
    const idx = (wb.SheetNames || []).indexOf(name);
    if (idx < 0) return false;
    const meta = workbookSheets[idx];
    return !meta || Number(meta.Hidden || 0) === 0;
  }

  // Normalize metric names to standard keys
  // 内贸+外贸 → combined total
  const metricAlias = {
    '销售订单': '销售订单', '内贸销售订单': '销售订单', '外贸销售订单': '销售订单',
    '销售额': '销售额', '内贸销售额': '销售额', '外贸销售额': '销售额',
    '销售数量': '销售数量', '内贸销售数量': '销售数量', '外贸销售数量': '销售数量',
    '厂区发货': '厂区发货',
    '包装': '包装',
    '粉碎': '粉碎', '一部粉碎': '粉碎', '二部粉碎': '粉碎',
    '拼混下单': '半成品下单', '拼混单': '半成品下单', '半成品下单': '半成品下单',
    '一部拼混下单': '半成品下单', '二部拼混下单': '半成品下单',
    '生产入库': '半成品入库', '半成品入库': '半成品入库',
    '一部生产入库': '半成品入库', '二部生产入库': '半成品入库',
    '一部厂区发货': '厂区发货', '二部厂区发货': '厂区发货',
    '一部包装': '包装', '二部包装': '包装',
    '库存数据': '库存数据'
  };

  // 物流表常见笔误：「11月看版.」；2026 稿多带尾点，且旧「11月看板」常被 Hidden
  function findScMonthSheet(monthNum) {
    const names = wb.SheetNames || [];
    const reDot = new RegExp('^' + monthNum + '月看[板版]\\.?$');
    const rePlain = new RegExp('^' + monthNum + '月看[板版]$');
    const norm = (s) => String(s || '').trim();
    let sheet = names.find((s) => /\.$/.test(norm(s)) && reDot.test(norm(s)) && isVisibleSheet(s));
    if (!sheet) sheet = names.find((s) => reDot.test(norm(s)) && isVisibleSheet(s));
    if (!sheet) sheet = names.find((s) => rePlain.test(norm(s)) && isVisibleSheet(s));
    if (!sheet) sheet = names.find((s) => /\.$/.test(norm(s)) && reDot.test(norm(s)));
    if (!sheet) sheet = names.find((s) => reDot.test(norm(s)) || rePlain.test(norm(s)));
    return sheet || null;
  }

  const allMonths = [];

  for (let mi = 0; mi < 12; mi++) {
    const monthNum = mi + 1;
    const sheet = findScMonthSheet(monthNum);
    if (!sheet) continue;

    const data = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: null });
    if (!data || data.length < 2) continue;

    // Determine number of daily data columns from row 0 date headers
    const daysInMonth = new Date(new Date().getFullYear(), monthNum, 0).getDate(); // 28-31
    const row0 = data[0] || [];
    let numDailyCols = 0;
    for (let j = 2; j < row0.length; j++) {
      const v = row0[j];
      if (v === null || v === undefined || v === '') continue;
      if (typeof v === 'number' && v > 40000 && v < 50000) { numDailyCols++; continue; }
      if (typeof v === 'string' && /^\d{4}\.\d{2}\.\d{2}$/.test(v)) { numDailyCols++; continue; }
      if (numDailyCols > 0) break; // stop at first non-date
    }
    numDailyCols = Math.min(numDailyCols, daysInMonth);
    if (numDailyCols < 1) numDailyCols = daysInMonth;
    let colPlan = -1;
    let colRate = -1;
    for (let hi = 0; hi < Math.min(data.length, 20); hi++) {
      const headerRow = data[hi] || [];
      for (let ci = 0; ci < headerRow.length; ci++) {
        const headerText = String(headerRow[ci] || '').replace(/\s+/g, '');
        if (colPlan < 0 && (headerText.includes('月计划情况') || headerText.includes('本月计划') || (headerText.includes('月计划') && !headerText.includes('应完成比例')))) {
          colPlan = ci;
        }
        if (colRate < 0 && headerText.includes('完成率') && !headerText.includes('应完成比例')) {
          colRate = ci;
        }
      }
    }

    // Identify the metric for each row
    const metricRows = {}; // key -> { unit, daily: [] }
    const col0Metrics = ['销售订单','销售额','销售数量','厂区发货','包装','粉碎','库存数据'];

    for (let i = 2; i < data.length; i++) {
      const row = data[i];
      if (!row) continue;

      // Determine metric name from col 0 or col 1
      let rawName = null;
      let unit = '吨';

      // Check col 0 first
      const c0 = String(row[0] || '').trim();
      const c1 = String(row[1] || '').trim();

      // Try exact matches from col0Metrics
      if (col0Metrics.includes(c0)) {
        rawName = c0;
      } else if (c0 === '拼混下单' || c0 === '半成品下单' || c0 === '生产入库' || c0 === '半成品入库') {
        rawName = c0;
      }
      // Try col 1 for 内贸/外贸 split or other names
      if (!rawName && c1) {
        const c1lower = c1;
        if (c1lower.includes('销售订单') || c1lower.includes('销售额') || c1lower.includes('销售数量') ||
            c1lower.includes('拼混下单') || c1lower.includes('半成品下单') || c1lower.includes('生产入库') ||
            c1lower.includes('半成品入库') || c1lower.includes('厂区发货') || c1lower.includes('包装') ||
            c1lower.includes('粉碎') || c1lower.includes('库存数据')) {
          rawName = c1;
        }
      }
      // Try c0 as "销售" → check c1
      if (!rawName && c0 === '销售') {
        if (c1 === '内贸销售订单' || c1 === '外贸销售订单') rawName = c1;
        else rawName = '销售订单';
      }
      if (!rawName && (c0 === '制造' || c0 === '' || !c0) && c1) {
        if (c1.includes('拼混') || c1.includes('半成品下单')) rawName = c1;
      }

      if (!rawName) continue;

      const key = metricAlias[rawName];
      if (!key) continue;

      // Determine unit
      if (key === '销售额') unit = '万元';
      else if (key === '库存数据') unit = '吨';
      else unit = '吨';

      // Sum daily values: only first numDailyCols columns (col index 2 to 2+numDailyCols)
      const daily = [];
      let monthlySum = 0;
      for (let j = 2; j < 2 + numDailyCols && j < row.length; j++) {
        const v = Number(row[j]) || 0;
        daily.push(v);
        monthlySum += v;
      }
      const plan = colPlan >= 0 ? (Number(row[colPlan]) || 0) : 0;
      const rate = colRate >= 0 ? (Number(row[colRate]) || 0) : 0;

      if (monthlySum <= 0 && daily.every(d => d === 0)) continue;

      // Aggregate: if key already exists (e.g., 内贸+外贸), add to it
      if (metricRows[key]) {
        metricRows[key].monthly += monthlySum;
        if (metricRows[key].plan <= 0 && plan > 0) metricRows[key].plan = plan;
        if (metricRows[key].rate <= 0 && rate > 0) metricRows[key].rate = rate;
        for (let d = 0; d < Math.max(metricRows[key].daily.length, daily.length); d++) {
          metricRows[key].daily[d] = (metricRows[key].daily[d] || 0) + (daily[d] || 0);
        }
      } else {
        // Group daily into weeks (7 days per week)
        const weeks = [0, 0, 0, 0];
        for (let d = 0; d < daily.length; d++) {
          const wi = Math.min(Math.floor(d / 7), 3);
          weeks[wi] += daily[d];
        }
        metricRows[key] = { unit, monthly: Math.round(monthlySum * 100) / 100, plan, rate, weeks, daily };
      }
    }

    // Build metrics object
    const metrics = {};
    for (const [k, v] of Object.entries(metricRows)) {
      // Round weekly values
      v.weeks = v.weeks.map(w => Math.round(w * 100) / 100);
      metrics[k] = { unit: v.unit, monthly: v.monthly, plan: v.plan || 0, rate: v.rate || 0, weeks: v.weeks };
    }

    if (Object.keys(metrics).length > 0) {
      allMonths.push({ month: monthNum, metrics });
    }
  }

  // Now read plan/rate data from 对比 sheet (has 月计划 and 完成率)
  const compSheet = wb.SheetNames.find(s => s === '对比' && isVisibleSheet(s));
  if (compSheet) {
    const data = XLSX.utils.sheet_to_json(wb.Sheets[compSheet], { header: 1, defval: null });
    // Find sections and their month
    let currentSectionMonth = null;
    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      if (!row) continue;
      // Check if header row
      let isHeader = false;
      for (let j = 1; j < Math.min(row.length, 9); j++) {
        const v = String(row[j] || '');
        if (v.includes('月累计')) { isHeader = true; break; }
      }
      if (isHeader) {
        let headerMonth = null;
        for (let j = 0; j < row.length; j++) {
          const m = parseMonthFromText(row[j]);
          if (m) { headerMonth = m; break; }
        }
        if (headerMonth) {
          currentSectionMonth = headerMonth;
        } else if (currentSectionMonth === null) {
          currentSectionMonth = preferredCurrentMonth || (new Date().getMonth() + 1);
        } else {
          currentSectionMonth--;
        }
        continue;
      }
      if (currentSectionMonth === null) continue;
      // Parse metric rows
      const name = String(row[0] || '').trim();
      const key = metricAlias[name];
      if (!key) continue;
      const plan = Number(row[7]) || 0;
      const rate = Number(row[8]) || 0;
      if (plan > 0 || rate > 0) {
        // Find the month entry and update plan/rate
        const monthEntry = allMonths.find(m => m.month === currentSectionMonth);
        if (monthEntry && monthEntry.metrics[key]) {
          if ((monthEntry.metrics[key].plan || 0) <= 0 && plan > 0) monthEntry.metrics[key].plan = plan;
          if ((monthEntry.metrics[key].rate || 0) <= 0 && rate > 0) monthEntry.metrics[key].rate = rate;
        }
      }
    }
  }

  // Sort months
  allMonths.sort((a, b) => a.month - b.month);

  // Set current month reference
  const todayMonth = new Date().getMonth() + 1;
  const desired = allMonths.find(m => m.month === preferredCurrentMonth) ? preferredCurrentMonth
    : (allMonths.find(m => m.month === todayMonth) ? todayMonth : (allMonths.length > 0 ? allMonths[allMonths.length - 1].month : (preferredCurrentMonth || todayMonth)));
  const cur = allMonths.find(m => m.month === desired);
  result.allMonths = allMonths;
  result.current = cur || (allMonths.length > 0 ? allMonths[allMonths.length - 1] : { month: desired, metrics: {} });

  return result;
}
function mergeSCFiles(filePaths, preferredCurrentMonth) {
  const result = {
    loaded: filePaths.length > 0,
    fileName: '',
    fileNames: [],
    allMonths: [],
    current: { month: preferredCurrentMonth || 0, metrics: {} }
  };
  const monthMap = new Map();
  for (const filePath of (filePaths || [])) {
    const parsed = parseSCFile(filePath, preferredCurrentMonth);
    result.fileName = path.basename(filePath);
    result.fileNames.push(path.basename(filePath));
    (parsed.allMonths || []).forEach(entry => {
      if (!entry || !entry.month || !entry.metrics || Object.keys(entry.metrics).length === 0) return;
      monthMap.set(entry.month, entry);
    });
  }
  const allMonths = Array.from(monthMap.values()).sort((a, b) => a.month - b.month);
  const todayMonth = new Date().getMonth() + 1;
  const desired = allMonths.find(m => m.month === preferredCurrentMonth) ? preferredCurrentMonth
    : (allMonths.find(m => m.month === todayMonth) ? todayMonth
      : (allMonths.length > 0 ? allMonths[allMonths.length - 1].month : (preferredCurrentMonth || todayMonth)));
  result.allMonths = allMonths;
  result.current = allMonths.find(m => m.month === desired)
    || (allMonths.length > 0 ? allMonths[allMonths.length - 1] : { month: desired, metrics: {} });
  return result;
}

// ============================================================
// Parse production plan (6月生产计划第一稿)
// ============================================================
function parsePlanFile(filePath, month) {
  const wb = XLSX.readFile(filePath);
  const result = { loaded: true, fileName: path.basename(filePath), month: month };
  const sheet = wb.SheetNames[0];
  const data = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: null });
  const plans = [];
  let currentWorkshop = '';
  for (let i = 2; i < data.length; i++) {
    const row = data[i];
    if (!row || (!row[0] && !row[1])) continue;
    // Workshop header row: col 0 is numeric workshop ID
    if (row[0] && typeof row[0] === 'number') {
      currentWorkshop = String(row[0]);
      continue;
    }
    // Product row: col 1 is product code
    if (!row[1]) continue;
    const code = String(row[1]).trim();
    if (!code) continue;
    const plan1 = Number(row[23]) || 0; // 6月生产计划第1稿
    const plan2 = Number(row[24]) || 0; // 6月生产计划第2稿
    if (plan1 > 0 || plan2 > 0) {
      plans.push({
        month: month,
        workshop: currentWorkshop,
        code: code,
        category1: String(row[2] || '').trim(),
        category2: String(row[3] || '').trim(),
        semiStock: Number(row[4]) || 0,
        powderStock: Number(row[5]) || 0,
        factoryStock: Number(row[6]) || 0,
        shipSample: Number(row[7]) || 0,
        availStock: Number(row[8]) || 0,
        pendingOrder: Number(row[9]) || 0,
        regionWarehouse: Number(row[10]) || 0,
        totalStock: Number(row[11]) || 0,
        minStock: Number(row[12]) || 0,
        reasonableStock: Number(row[13]) || 0,
        maxStock: Number(row[14]) || 0,
        exceededMax: String(row[15] || '').trim() === '√',
        demandDomestic: Number(row[16]) || 0,
        demandExport: Number(row[17]) || 0,
        shipDomestic: Number(row[18]) || 0,
        shipExport: Number(row[19]) || 0,
        totalDemand: Number(row[20]) || 0,
        gap: Number(row[21]) || 0,
        plan1: Math.round(plan1 * 100) / 100,
        plan2: Math.round(plan2 * 100) / 100
      });
    }
  }
  result.plans = plans;
  return result;
}

// ============================================================
// Parse raw material procurement data
// ============================================================
function round2(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}
function kgToTon(val) {
  return round2((Number(val) || 0) / 1000);
}
function normalizeMaterialKey(oldCode, materialCode) {
  const oldVal = String(oldCode == null ? '' : oldCode).trim().toUpperCase();
  const matVal = String(materialCode == null ? '' : materialCode).trim().toUpperCase();
  return oldVal || matVal;
}
function isRawMaterialSummaryKey(key) {
  const text = String(key == null ? '' : key).trim().toUpperCase();
  return /^(总计|合计|小计|TOTAL)$/.test(text);
}
function addNonEmpty(set, value) {
  const text = String(value == null ? '' : value).trim();
  if (text) set.add(text);
}
function makeMaterialAccumulator(key) {
  return {
    key,
    materialCodes: new Set(),
    names: new Set(),
    plants: new Set(),
    locations: new Set(),
    suppliers: new Set(),
    units: new Set(),
    locMap: {},
    availableKg: 0,
    totalKg: 0,
    safeStockKg: 0,
    minSafeStockKg: 0,
    price: 0,
    purchaseLeadDays: 0,
    rowCount: 0
  };
}
function finalizeMaterialAccumulator(acc) {
  const locDetails = Object.keys(acc.locMap || {}).map(k => {
    const r = acc.locMap[k];
    return {
      plant: r.plant || '',
      loc: r.loc || '',
      locDesc: r.locDesc || '',
      grade: r.grade || null,
      gradeLabel: r.gradeLabel || '',
      availableKg: round2(r.availableKg || 0),
      totalKg: round2(r.totalKg || 0),
      available: kgToTon(r.availableKg || 0),
      total: kgToTon(r.totalKg || 0)
    };
  }).sort((a, b) => (b.available || 0) - (a.available || 0) || (b.total || 0) - (a.total || 0));
  return {
    key: acc.key,
    materialCodes: Array.from(acc.materialCodes),
    materialCode: Array.from(acc.materialCodes)[0] || '',
    name: Array.from(acc.names)[0] || acc.key,
    names: Array.from(acc.names),
    plants: Array.from(acc.plants),
    locations: Array.from(acc.locations),
    suppliers: Array.from(acc.suppliers),
    units: Array.from(acc.units),
    locDetails,
    availableKg: round2(acc.availableKg),
    totalKg: round2(acc.totalKg),
    available: kgToTon(acc.availableKg),
    total: kgToTon(acc.totalKg),
    safeStockKg: round2(acc.safeStockKg),
    safeStock: kgToTon(acc.safeStockKg),
    minSafeStockKg: round2(acc.minSafeStockKg),
    minSafeStock: kgToTon(acc.minSafeStockKg),
    price: round2(acc.price),
    purchaseLeadDays: round2(acc.purchaseLeadDays),
    rowCount: acc.rowCount
  };
}
function aggregateMaterialRows(rows, cfg) {
  const map = new Map();
  for (let i = cfg.startRow || 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const materialCode = String(row[cfg.materialCodeCol] || '').trim();
    const oldCode = String(row[cfg.oldCodeCol] || '').trim();
    const key = normalizeMaterialKey(oldCode, materialCode);
    if (!key) continue;
    let acc = map.get(key);
    if (!acc) {
      acc = makeMaterialAccumulator(key);
      map.set(key, acc);
    }
    const plant = String(cfg.plantCol >= 0 ? (row[cfg.plantCol] || '') : '').trim();
    const loc = String(cfg.locationCol >= 0 ? (row[cfg.locationCol] || '') : '').trim();
    const locDesc = String(cfg.locDescCol >= 0 ? (row[cfg.locDescCol] || '') : '').trim();
    const gNum = cfg.gradeCol >= 0 ? keyInterNormGrade(row[cfg.gradeCol]) : 0;
    const gDesc = cfg.gradeDescCol >= 0 ? row[cfg.gradeDescCol] : '';
    const gLabel = keyInterGradeLabel(gNum, gDesc);
    const availKg = Number(row[cfg.availableCol]) || 0;
    const totKg = Number(row[cfg.totalCol]) || 0;
    addNonEmpty(acc.materialCodes, materialCode);
    addNonEmpty(acc.names, row[cfg.nameCol]);
    addNonEmpty(acc.plants, plant);
    addNonEmpty(acc.locations, loc);
    addNonEmpty(acc.suppliers, row[cfg.supplierCol]);
    addNonEmpty(acc.units, row[cfg.unitCol]);
    acc.availableKg += availKg;
    acc.totalKg += totKg;
    acc.safeStockKg = Math.max(acc.safeStockKg, Number(row[cfg.safeStockCol]) || 0);
    acc.minSafeStockKg = Math.max(acc.minSafeStockKg, Number(row[cfg.minSafeStockCol]) || 0);
    acc.price = Math.max(acc.price, Number(row[cfg.priceCol]) || 0);
    acc.purchaseLeadDays = Math.max(acc.purchaseLeadDays, Number(row[cfg.leadTimeCol]) || 0);
    acc.rowCount += 1;
    const lk = (plant || '-') + '/' + (loc || '-') + '/' + (gNum || 0);
    if (!acc.locMap[lk]) {
      acc.locMap[lk] = {
        plant, loc, locDesc, grade: gNum || null, gradeLabel: gLabel,
        availableKg: 0, totalKg: 0
      };
    }
    acc.locMap[lk].availableKg += availKg;
    acc.locMap[lk].totalKg += totKg;
    if (locDesc && !acc.locMap[lk].locDesc) acc.locMap[lk].locDesc = locDesc;
    if (gLabel) acc.locMap[lk].gradeLabel = gLabel;
    if (gNum) acc.locMap[lk].grade = gNum;
  }
  return map;
}
function parseRawMaterialStockFile(filePath) {
  const wb = XLSX.readFile(filePath);
  const sheet = wb.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: null });
  // 原料监控库位：与 sap_export.ZMMR001_Z100_LGORTS / 安全库存表「原料库存」列一致
  const monitorLgorts = new Set(['1101', '1102', '1103', '1104', '1105', '1201', '1302', '1303', '2101', '8301', '8302']);
  const header = (rows[0] || []).map(v => String(v == null ? '' : v).trim());
  const col = (names) => {
    for (const n of names) {
      const i = header.findIndex(h => h === n || h.indexOf(n) >= 0);
      if (i >= 0) return i;
    }
    return -1;
  };
  // 兼容旧「原料.xlsx」固定列，以及 YUANLIAO_Z100_* / ZMMR001 导出
  const materialCodeCol = col(['物料编码']) >= 0 ? col(['物料编码']) : 0;
  const nameCol = col(['物料描述']) >= 0 ? col(['物料描述']) : 1;
  const locationCol = col(['库位', '库存地点']) >= 0 ? col(['库位', '库存地点']) : 5;
  const availableCol = col(['可用数量', '非限制库存']) >= 0 ? col(['可用数量', '非限制库存']) : 6;
  const totalCol = col(['库存总计', '非限制库存合计']) >= 0 ? col(['库存总计', '非限制库存合计']) : 7;
  const unitCol = col(['单位']) >= 0 ? col(['单位']) : 10;
  const oldCodeCol = col(['旧物料号']) >= 0 ? col(['旧物料号']) : 19;
  const plantCol = col(['工厂']) >= 0 ? col(['工厂']) : 27;
  const locDescCol = col(['库位描述']);
  const gradeCol = col(['产品等级']);
  const gradeDescCol = col(['等级描述']);
  const evalCol = col(['评估类']);
  const supplierCol = col(['供应商']) >= 0 ? col(['供应商']) : 103;
  const priceCol = col(['单价', '移动平均价']) >= 0 ? col(['单价', '移动平均价']) : 44;
  const safeStockCol = col(['安全库存']) >= 0 ? col(['安全库存']) : 46;
  const minSafeStockCol = col(['最小安全库存']) >= 0 ? col(['最小安全库存']) : 47;
  const leadTimeCol = col(['采购提前期', '采购天数']) >= 0 ? col(['采购提前期', '采购天数']) : 49;

  const isZ100Export = /YUANLIAO_Z100|Z100/i.test(path.basename(filePath));
  const filtered = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const loc = String(row[locationCol] == null ? '' : row[locationCol]).trim();
    if (monitorLgorts.size && loc && !monitorLgorts.has(loc)) continue;
    if (evalCol >= 0) {
      const bklas = String(row[evalCol] == null ? '' : row[evalCol]).trim().toUpperCase();
      if (bklas && bklas !== 'Z100') continue;
    } else if (isZ100Export) {
      // 文件名已标明 Z100
    }
    filtered.push(row);
  }
  const aggregateMap = aggregateMaterialRows([header].concat(filtered), {
    startRow: 1,
    materialCodeCol,
    nameCol,
    locationCol,
    locDescCol,
    gradeCol,
    gradeDescCol,
    availableCol,
    totalCol,
    unitCol,
    oldCodeCol,
    plantCol,
    supplierCol,
    priceCol,
    safeStockCol,
    minSafeStockCol,
    leadTimeCol
  });
  const items = Array.from(aggregateMap.values()).map(finalizeMaterialAccumulator);
  const map = new Map(items.map(item => [item.key, item]));
  return {
    loaded: true,
    fileName: path.basename(filePath),
    sheetName: sheet,
    itemCount: items.length,
    items,
    map,
    monitorLgorts: Array.from(monitorLgorts)
  };
}
function parseRawMaterialSafeStockFile(filePath) {
  const wb = XLSX.readFile(filePath);
  const sheet = wb.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: null });
  const items = [];
  const map = new Map();
  const lgorts = new Set();
  // Sheet1「原料库存」列：监控库位清单；右侧「旧物料编码 + N月需求/采购计划」为采购跟进
  let monthFollow = null;
  for (let si = 1; si < wb.SheetNames.length; si++) {
    const locRows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[si]], { header: 1, defval: null });
    for (let i = 1; i < locRows.length; i++) {
      const v = locRows[i] && locRows[i][4];
      if (v != null && String(v).trim()) lgorts.add(String(v).trim());
    }
    if (!monthFollow) {
      monthFollow = parseRawMonthFollowSheetRows(locRows, path.basename(filePath));
    }
  }
  // 若跟进列写在首表也尝试解析
  if (!monthFollow) monthFollow = parseRawMonthFollowSheetRows(rows, path.basename(filePath));
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const key = normalizeMaterialKey(row[0], '');
    if (!key || isRawMaterialSummaryKey(key)) continue;
    const leadRaw = row[1];
    let purchaseLeadDays = 0;
    if (typeof leadRaw === 'number') purchaseLeadDays = leadRaw;
    else {
      const m = String(leadRaw || '').match(/(\d+(?:\.\d+)?)/);
      purchaseLeadDays = m ? Number(m[1]) : 0;
    }
    const item = {
      key,
      purchaseLeadDays: round2(purchaseLeadDays),
      supplier: String(row[2] || '').replace(/\s+/g, ' ').trim(),
      minOrderKg: round2(row[3]),
      minOrder: kgToTon(row[3]),
      yearDemandKg: round2(row[4]),
      yearDemand: kgToTon(row[4]),
      monthDemandKg: round2(row[5]),
      monthDemand: kgToTon(row[5]),
      safeStockKg: round2(row[6]),
      safeStock: kgToTon(row[6]),
      price: round2(row[7]),
      oilLinked: /是|Y|YES/i.test(String(row[8] || '').trim()),
      exclusive: /是|Y|YES/i.test(String(row[9] || '').trim()),
      packaging: String(row[10] || '').replace(/\s+/g, ' ').trim(),
      spec: String(row[12] || '').replace(/\s+/g, ' ').trim(),
      storagePlace: String(row[13] || '').replace(/\s+/g, ' ').trim(),
      remark: String(row[14] || '').replace(/\s+/g, ' ').trim()
    };
    items.push(item);
    map.set(key, item);
  }
  return {
    loaded: true,
    fileName: path.basename(filePath),
    sheetName: sheet,
    itemCount: items.length,
    items,
    map,
    monitorLgorts: Array.from(lgorts),
    monthFollow: monthFollow || null
  };
}

/** Sheet1：旧物料编码 + N月需求 + N月采购计划（数值已是吨） */
function parseRawMonthFollowSheetRows(rows, fileName) {
  if (!rows || !rows.length) return null;
  const header = (rows[0] || []).map(v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim());
  let codeCol = -1;
  let demandCol = -1;
  let planCol = -1;
  let month = 0;
  header.forEach((h, i) => {
    if (/旧物料编码/.test(h)) codeCol = i;
    const dm = h.match(/(\d{1,2})\s*月(?:份)?\s*需求/);
    if (dm) {
      demandCol = i;
      month = Number(dm[1]) || month;
    }
    const pm = h.match(/(\d{1,2})\s*月(?:份)?\s*采购计划/);
    if (pm) {
      planCol = i;
      month = Number(pm[1]) || month;
    }
  });
  if (codeCol < 0 || demandCol < 0 || planCol < 0 || !month) return null;
  const items = {};
  let count = 0;
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const key = normalizeMaterialKey(row[codeCol], '');
    if (!key || isRawMaterialSummaryKey(key)) continue;
    items[key] = {
      demand: round2(row[demandCol]),
      purchasePlan: round2(row[planCol])
    };
    count += 1;
  }
  if (!count) return null;
  return {
    month,
    fileName: fileName || '',
    itemCount: count,
    items,
    updatedAt: new Date().toISOString()
  };
}
function parseRawMaterialReportFile(filePath) {
  const wb = XLSX.readFile(filePath);
  const sheet = wb.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: null });
  const aggregateMap = aggregateMaterialRows(rows, {
    startRow: 1,
    materialCodeCol: 0,
    nameCol: 1,
    locationCol: 8,
    availableCol: 4,
    totalCol: 6,
    unitCol: 10,
    oldCodeCol: 19,
    plantCol: 7,
    supplierCol: 100,
    priceCol: 41,
    safeStockCol: 43,
    minSafeStockCol: 44,
    leadTimeCol: 46
  });
  const items = Array.from(aggregateMap.values()).map(finalizeMaterialAccumulator);
  const map = new Map(items.map(item => [item.key, item]));
  return {
    loaded: true,
    fileName: path.basename(filePath),
    sheetName: sheet,
    itemCount: items.length,
    items,
    map
  };
}
function parseRawMaterialPlanFile(filePath) {
  const wb = XLSX.readFile(filePath);
  const sheet = wb.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: null });
  const items = [];
  const map = new Map();
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const key = normalizeMaterialKey(row[0], '');
    if (!key) continue;
    if (isRawMaterialSummaryKey(key)) continue;
    const item = {
      key,
      needKg: round2(row[1]),
      need: kgToTon(row[1]),
      planInventoryKg: round2(row[2]),
      planInventory: kgToTon(row[2]),
      safeStockKg: round2(row[3]),
      safeStock: kgToTon(row[3]),
      formulaKg: round2(row[4]),
      formula: kgToTon(row[4]),
      purchasePlan: round2(row[5]),
      remark: String(row[6] || '').trim()
    };
    items.push(item);
    map.set(key, item);
  }
  return {
    loaded: true,
    fileName: path.basename(filePath),
    sheetName: sheet,
    month: parseMonthFromFileName(filePath),
    itemCount: items.length,
    items,
    map
  };
}
function deriveProcurementStatus(item) {
  const safeGap = item.safeGap == null ? null : Number(item.safeGap || 0);
  const compareGap = Number(item.compareGap || 0);
  // 原料监控优先看安全库存；采购计划缺口降为次级
  if (safeGap != null && safeGap < 0) return '低于安全库存';
  if (item.planMatched && compareGap < 0) return '缺口';
  if (item.planMatched && compareGap > 0) return '超储';
  if (item.constraintMatched && Number(item.safeStockKg || 0) === 0) return '不备安全库存';
  return '正常';
}
function buildRawMaterialData(stockFile, reportFile, planFile, safeStockFile) {
  const stock = stockFile ? parseRawMaterialStockFile(stockFile) : { loaded: false, fileName: '', items: [], map: new Map() };
  const report = reportFile ? parseRawMaterialReportFile(reportFile) : { loaded: false, fileName: '', items: [], map: new Map() };
  const plan = planFile ? parseRawMaterialPlanFile(planFile) : { loaded: false, fileName: '', month: 0, items: [], map: new Map() };
  const constraint = safeStockFile ? parseRawMaterialSafeStockFile(safeStockFile) : { loaded: false, fileName: '', items: [], map: new Map(), monitorLgorts: [] };

  // 有安全库存约束表时，以其为监控主清单；否则退回旧「库存∪计划」并集
  const allKeys = new Set(
    constraint.loaded
      ? Array.from(constraint.map.keys())
      : [
          ...Array.from(stock.map.keys()),
          ...Array.from(report.map.keys()),
          ...Array.from(plan.map.keys())
        ]
  );
  if (constraint.loaded) {
    // 仍把仅出现在库存里、约束表没有的料附上（便于发现新料）
    Array.from(stock.map.keys()).forEach(k => allKeys.add(k));
  }

  const items = Array.from(allKeys).map(key => {
    const stockItem = stock.map.get(key) || null;
    const reportItem = report.map.get(key) || null;
    const planItem = plan.map.get(key) || null;
    const cItem = constraint.map.get(key) || null;
    const live = stockItem || reportItem || { availableKg: 0, totalKg: 0, available: 0, total: 0, name: key, price: 0, purchaseLeadDays: 0, materialCodes: [], plants: [], locations: [], suppliers: [], units: [], locDetails: [] };
    const safeStockKg = Math.max(
      Number(cItem && cItem.safeStockKg) || 0,
      Number(planItem && planItem.safeStockKg) || 0,
      Number(stockItem && stockItem.safeStockKg) || 0,
      Number(reportItem && reportItem.safeStockKg) || 0
    );
    const safeStock = kgToTon(safeStockKg);
    let compareStatus = 'single_source';
    if (report.loaded && stockItem && reportItem) {
      compareStatus = (round2(stockItem.availableKg - reportItem.availableKg) === 0 && round2(stockItem.totalKg - reportItem.totalKg) === 0) ? 'exact' : 'diff';
    } else if (report.loaded && stockItem) {
      compareStatus = 'only_stock';
    } else if (report.loaded && reportItem) {
      compareStatus = 'only_report';
    }
    const compareGapKg = planItem ? round2((live.availableKg || 0) - (planItem.planInventoryKg || 0)) : null;
    const safeGapKg = (cItem || safeStockKg > 0) ? round2((live.availableKg || 0) - safeStockKg) : null;
    const diffAvailableKg = (stockItem && reportItem) ? round2((stockItem.availableKg || 0) - (reportItem.availableKg || 0)) : null;
    const diffTotalKg = (stockItem && reportItem) ? round2((stockItem.totalKg || 0) - (reportItem.totalKg || 0)) : null;
    const nameFromStock = live.name && live.name !== key ? live.name : '';
    const item = {
      key,
      materialCode: live.materialCode || key,
      materialCodes: live.materialCodes || [],
      name: nameFromStock || key,
      availableKg: round2(live.availableKg || 0),
      totalKg: round2(live.totalKg || 0),
      available: kgToTon(live.availableKg || 0),
      total: kgToTon(live.totalKg || 0),
      unit: (live.units && live.units[0]) || 'KG',
      safeStockKg,
      safeStock,
      planInventoryKg: round2(planItem && planItem.planInventoryKg),
      planInventory: kgToTon(planItem && planItem.planInventoryKg),
      needKg: round2((cItem && cItem.monthDemandKg) || (planItem && planItem.needKg)),
      need: kgToTon((cItem && cItem.monthDemandKg) || (planItem && planItem.needKg)),
      yearDemandKg: round2(cItem && cItem.yearDemandKg),
      yearDemand: kgToTon(cItem && cItem.yearDemandKg),
      formulaKg: round2(planItem && planItem.formulaKg),
      formula: kgToTon(planItem && planItem.formulaKg),
      purchasePlan: round2(planItem && planItem.purchasePlan),
      price: round2((cItem && cItem.price) || live.price || 0),
      purchaseLeadDays: round2((cItem && cItem.purchaseLeadDays) || live.purchaseLeadDays || 0),
      plants: live.plants || [],
      locations: live.locations || [],
      locDetails: (stockItem && stockItem.locDetails) || live.locDetails || [],
      suppliers: cItem && cItem.supplier ? [cItem.supplier] : (live.suppliers || []),
      exclusive: !!(cItem && cItem.exclusive),
      oilLinked: !!(cItem && cItem.oilLinked),
      packaging: (cItem && cItem.packaging) || '',
      spec: (cItem && cItem.spec) || '',
      storagePlace: (cItem && cItem.storagePlace) || '',
      minOrderKg: round2(cItem && cItem.minOrderKg),
      minOrder: kgToTon(cItem && cItem.minOrderKg),
      planMatched: !!planItem,
      constraintMatched: !!cItem,
      compareStatus,
      diffAvailableKg,
      diffAvailable: kgToTon(diffAvailableKg),
      diffTotalKg,
      diffTotal: kgToTon(diffTotalKg),
      reportAvailableKg: round2(reportItem && reportItem.availableKg),
      reportAvailable: kgToTon(reportItem && reportItem.availableKg),
      reportTotalKg: round2(reportItem && reportItem.totalKg),
      reportTotal: kgToTon(reportItem && reportItem.totalKg),
      compareGapKg,
      compareGap: kgToTon(compareGapKg),
      safeGapKg,
      safeGap: kgToTon(safeGapKg),
      remark: String((cItem && cItem.remark) || (planItem && planItem.remark) || '').trim()
    };
    item.status = deriveProcurementStatus(item);
    return item;
  }).sort((a, b) => {
    const riskA = (a.safeGap != null && a.safeGap < 0 ? 200000 : 0) + (a.exclusive && a.safeGap != null && a.safeGap < 0 ? 50000 : 0) + (a.compareGap != null && a.compareGap < 0 ? 10000 : 0) + Math.abs(Number(a.safeGap || 0)) + Math.abs(Number(a.compareGap || 0));
    const riskB = (b.safeGap != null && b.safeGap < 0 ? 200000 : 0) + (b.exclusive && b.safeGap != null && b.safeGap < 0 ? 50000 : 0) + (b.compareGap != null && b.compareGap < 0 ? 10000 : 0) + Math.abs(Number(b.safeGap || 0)) + Math.abs(Number(b.compareGap || 0));
    return riskB - riskA;
  });

  const summary = {
    totalAvailable: round2(items.reduce((s, item) => s + (Number(item.available) || 0), 0)),
    totalPlanInventory: round2(items.reduce((s, item) => s + (Number(item.planInventory) || 0), 0)),
    totalNeed: round2(items.reduce((s, item) => s + (Number(item.need) || 0), 0)),
    totalPurchasePlan: round2(items.reduce((s, item) => s + (Number(item.purchasePlan) || 0), 0)),
    totalSafeStock: round2(items.reduce((s, item) => s + (Number(item.safeStock) || 0), 0)),
    matchedPlanCount: items.filter(item => item.planMatched).length,
    constraintCount: items.filter(item => item.constraintMatched).length,
    shortageCount: items.filter(item => item.planMatched && Number(item.compareGap || 0) < 0).length,
    safeRiskCount: items.filter(item => item.safeGap != null && Number(item.safeGap || 0) < 0).length,
    exclusiveRiskCount: items.filter(item => item.exclusive && item.safeGap != null && Number(item.safeGap || 0) < 0).length,
    exclusiveCount: items.filter(item => item.exclusive).length,
    zeroSafeCount: items.filter(item => item.constraintMatched && Number(item.safeStockKg || 0) === 0).length,
    watchedCount: items.filter(item => item.constraintMatched && Number(item.safeStockKg || 0) > 0).length,
    safeOkCount: items.filter(item => item.constraintMatched && Number(item.safeStockKg || 0) > 0 && !(item.safeGap != null && Number(item.safeGap) < 0)).length,
    coverPct: (() => {
      const watched = items.filter(item => item.constraintMatched && Number(item.safeStockKg || 0) > 0).length;
      const ok = items.filter(item => item.constraintMatched && Number(item.safeStockKg || 0) > 0 && !(item.safeGap != null && Number(item.safeGap) < 0)).length;
      return watched ? round2(ok / watched * 100) : null;
    })(),
    overStockCount: items.filter(item => item.planMatched && Number(item.compareGap || 0) > 0).length,
    compareExactCount: report.loaded ? items.filter(item => item.compareStatus === 'exact').length : 0,
    compareDiffCount: report.loaded ? items.filter(item => item.compareStatus === 'diff').length : 0,
    onlyStockCount: report.loaded ? items.filter(item => item.compareStatus === 'only_stock').length : 0,
    onlyReportCount: report.loaded ? items.filter(item => item.compareStatus === 'only_report').length : 0
  };

  return {
    loaded: stock.loaded || report.loaded || plan.loaded || constraint.loaded,
    stockFileName: stock.fileName,
    reportFileName: report.fileName,
    planFileName: plan.fileName,
    safeStockFileName: constraint.fileName || '',
    planMonth: plan.month || 0,
    monitorLgorts: (constraint.monitorLgorts && constraint.monitorLgorts.length) ? constraint.monitorLgorts : (stock.monitorLgorts || []),
    followByMonth: (function(){
      const pack = constraint.monthFollow;
      if (!pack || !pack.month) return {};
      const out = {};
      out[String(pack.month)] = {
        month: pack.month,
        fileName: pack.fileName || constraint.fileName || '',
        updatedAt: pack.updatedAt || '',
        itemCount: pack.itemCount || Object.keys(pack.items || {}).length,
        items: pack.items || {}
      };
      return out;
    })(),
    productHistory: {},
    summary,
    items
  };
}

/** 从 YUANLIAO_Z100_* 日导汇总原料单品可用库存曲线（与监控库位口径一致） */
function collectRawMaterialProductHistory(limitNewest) {
  const files = listSapExportMatches(name => /^YUANLIAO_Z100_/i.test(name), limitNewest || 60);
  const productHistory = {};
  let snapCount = 0;
  files.forEach(f => {
    try {
      if (!(f.rank > 0)) return;
      const ymd = ymdFromDateRank(f.rank) || extractDatePartsFromName(f.name);
      if (!ymd) return;
      const mm = ymd.month;
      const dd = ymd.day;
      if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return;
      const parsed = parseRawMaterialStockFile(f.fullPath);
      if (!parsed || !parsed.loaded) return;
      const date = ymd.year + '-' + String(mm).padStart(2, '0') + '-' + String(dd).padStart(2, '0');
      (parsed.items || []).forEach(item => {
        const key = String((item && item.key) || '').trim();
        if (!key) return;
        const stock = Number(item.available);
        if (!isFinite(stock)) return;
        if (!productHistory[key]) productHistory[key] = [];
        productHistory[key].push({ date, stock: round2(stock) });
      });
      snapCount += 1;
    } catch (e) {
      console.warn('  [WARN] 原料库存快照失败:', f.name, e.message);
    }
  });
  return { productHistory, snapCount, fileCount: files.length };
}

// ============================================================
// 呆滞品库存（评估类 + 库龄区间）
// ============================================================
const STAGNANT_AGE_BUCKETS = [
  { key: 'lt30', label: '小于30天', qtyCol: 17, amountCol: 18, stagnant: false },
  { key: 'd30_60', label: '30天至60天', qtyCol: 19, amountCol: 20, stagnant: false },
  { key: 'd60_90', label: '60天至90天', qtyCol: 21, amountCol: 22, stagnant: false },
  { key: 'd90_180', label: '90天至180天', qtyCol: 23, amountCol: 24, stagnant: false },
  { key: 'd180_365', label: '180天至一年', qtyCol: 25, amountCol: 26, stagnant: true },
  { key: 'y1_2', label: '一年至二年', qtyCol: 27, amountCol: 28, stagnant: true },
  { key: 'y2_3', label: '二年至三年', qtyCol: 29, amountCol: 30, stagnant: true },
  { key: 'y3p', label: '三年以上', qtyCol: 31, amountCol: 32, stagnant: true }
];
const STAGNANT_AGE_KEYS = { d180_365: 1, y1_2: 1, y2_3: 1, y3p: 1 };

function emptyStagnantAgeBuckets() {
  return STAGNANT_AGE_BUCKETS.map(b => ({
    key: b.key,
    label: b.label,
    stagnant: !!b.stagnant,
    qty: 0,
    amount: 0,
    rows: 0
  }));
}

function sumBucketsByKeys(buckets, keys) {
  return (buckets || []).reduce(function(acc, b) {
    if (!keys[b.key]) return acc;
    acc.qty += Number(b.qty) || 0;
    acc.amount += Number(b.amount) || 0;
    acc.rows += Number(b.rows) || 0;
    return acc;
  }, { qty: 0, amount: 0, rows: 0 });
}

function extractStagnantFamily(desc) {
  const text = String(desc || '').trim();
  if (!text) return '其他';
  const codeMatch = text.match(/\b((?:APP|APZ|PAX|PPY|PPC|PPR|PPS|PSR|PSG|PSB|PSY|PP|PS|PZ|MXD)[A-Z0-9]*)/i);
  if (codeMatch) {
    const code = codeMatch[1].toUpperCase();
    const prefix = code.match(/^([A-Z]+)/);
    return prefix ? prefix[1] : code;
  }
  const chem = text.match(/\|([^|]+)\|/);
  if (chem) return String(chem[1]).trim().slice(0, 24) || '其他';
  const pigment = text.match(/(颜料[红黄蓝绿橙紫黑白]+[A-Za-z0-9]*|荧光[^拼\s\|]{0,10}|溶剂[^拼\s\|]{0,10})/);
  if (pigment) return pigment[1];
  const head = text.split(/[\s\|\-\/]/)[0];
  return (head && head.length <= 16 ? head : '其他') || '其他';
}

function parseStagnantFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    return { loaded: false, fileName: '', summary: {}, ageBuckets: emptyStagnantAgeBuckets(), categories: [], materials: [] };
  }
  console.log(`Parsing stagnant: ${path.basename(filePath)}`);
  const wb = XLSX.readFile(filePath);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  const ageTotals = emptyStagnantAgeBuckets();
  const catMap = new Map();
  const matMap = new Map();

  function ensureCat(name, evalClass) {
    if (!catMap.has(name)) {
      catMap.set(name, {
        name,
        evalClass: evalClass || '',
        amount: 0,
        qty: 0,
        stockAmount: 0,
        stockQty: 0,
        rows: 0,
        materialKeys: new Set(),
        ageBuckets: emptyStagnantAgeBuckets(),
        families: new Map()
      });
    }
    return catMap.get(name);
  }

  function ensureFamily(cat, family) {
    if (!cat.families.has(family)) {
      cat.families.set(family, {
        name: family,
        amount: 0,
        qty: 0,
        stockAmount: 0,
        stockQty: 0,
        rows: 0,
        materialCount: 0,
        materialKeys: new Set()
      });
    }
    return cat.families.get(family);
  }

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const code = String(r[2] || '').trim();
    if (!code) continue;
    const name = String(r[3] || '').trim();
    const unit = String(r[4] || '').trim();
    const evalClass = String(r[5] || '').trim();
    const category = String(r[6] || '').trim() || '未分类';
    const qty = Number(r[10]) || 0;
    const amount = Number(r[13]) || 0;
    const ageDays = Number(r[15]) || 0;
    const ageDesc = String(r[16] || '').trim();
    const family = extractStagnantFamily(name);
    const matKey = category + '|' + code;

    const cat = ensureCat(category, evalClass);
    cat.stockAmount += amount;
    cat.stockQty += qty;
    cat.rows += 1;
    cat.materialKeys.add(code);
    if (!cat.evalClass && evalClass) cat.evalClass = evalClass;

    const fam = ensureFamily(cat, family);
    fam.stockAmount += amount;
    fam.stockQty += qty;
    fam.rows += 1;
    fam.materialKeys.add(code);

    if (!matMap.has(matKey)) {
      matMap.set(matKey, {
        code,
        name,
        category,
        family,
        unit,
        evalClass,
        stockAmount: 0,
        stockQty: 0,
        amount: 0,
        qty: 0,
        rows: 0,
        maxAge: 0,
        ageBuckets: emptyStagnantAgeBuckets()
      });
    }
    const mat = matMap.get(matKey);
    mat.stockAmount += amount;
    mat.stockQty += qty;
    mat.rows += 1;
    if (ageDays > mat.maxAge) mat.maxAge = ageDays;
    if (!mat.name && name) mat.name = name;
    if (!mat.family) mat.family = family;

    STAGNANT_AGE_BUCKETS.forEach((b, idx) => {
      const bQty = Number(r[b.qtyCol]) || 0;
      const bAmt = Number(r[b.amountCol]) || 0;
      if (bQty === 0 && bAmt === 0) return;
      ageTotals[idx].qty += bQty;
      ageTotals[idx].amount += bAmt;
      ageTotals[idx].rows += 1;
      cat.ageBuckets[idx].qty += bQty;
      cat.ageBuckets[idx].amount += bAmt;
      cat.ageBuckets[idx].rows += 1;
      mat.ageBuckets[idx].qty += bQty;
      mat.ageBuckets[idx].amount += bAmt;
      mat.ageBuckets[idx].rows += 1;
      if (b.stagnant) {
        mat.amount += bAmt;
        mat.qty += bQty;
        cat.amount += bAmt;
        cat.qty += bQty;
        fam.amount += bAmt;
        fam.qty += bQty;
      }
    });

    // 若分桶金额全为 0，则按库龄描述落到对应桶（兜底）
    const bucketSum = mat.ageBuckets.reduce((s, x) => s + (x.amount || 0), 0);
    if (amount && bucketSum === 0 && ageDesc) {
      const hit = STAGNANT_AGE_BUCKETS.findIndex(b => b.label === ageDesc);
      if (hit >= 0) {
        const b = STAGNANT_AGE_BUCKETS[hit];
        ageTotals[hit].qty += qty;
        ageTotals[hit].amount += amount;
        ageTotals[hit].rows += 1;
        cat.ageBuckets[hit].qty += qty;
        cat.ageBuckets[hit].amount += amount;
        cat.ageBuckets[hit].rows += 1;
        mat.ageBuckets[hit].qty += qty;
        mat.ageBuckets[hit].amount += amount;
        mat.ageBuckets[hit].rows += 1;
        if (b.stagnant) {
          mat.amount += amount;
          mat.qty += qty;
          cat.amount += amount;
          cat.qty += qty;
          fam.amount += amount;
          fam.qty += qty;
        }
      }
    }
  }

  const materials = Array.from(matMap.values())
    .filter(m => (m.amount || 0) > 0 || (m.qty || 0) > 0)
    .map(m => ({
      code: m.code,
      name: m.name,
      category: m.category,
      family: m.family,
      unit: m.unit,
      evalClass: m.evalClass,
      amount: round2(m.amount),
      qty: round2(m.qty),
      stockAmount: round2(m.stockAmount),
      stockQty: round2(m.stockQty),
      rows: m.rows,
      maxAge: m.maxAge,
      // 仅保留非零库龄桶，控制 data.js 体积
      ageBuckets: m.ageBuckets
        .filter(b => (b.amount || 0) > 0 || (b.qty || 0) > 0)
        .map(b => ({
          key: b.key,
          label: b.label,
          stagnant: !!b.stagnant,
          qty: round2(b.qty),
          amount: round2(b.amount),
          rows: b.rows
        }))
    })).sort((a, b) => (b.amount || 0) - (a.amount || 0));

  const categories = Array.from(catMap.values())
    .filter(c => (c.amount || 0) > 0 || (c.qty || 0) > 0)
    .map(c => {
      const families = Array.from(c.families.values())
        .filter(f => (f.amount || 0) > 0 || (f.qty || 0) > 0)
        .map(f => ({
          name: f.name,
          amount: round2(f.amount),
          qty: round2(f.qty),
          stockAmount: round2(f.stockAmount),
          stockQty: round2(f.stockQty),
          rows: f.rows,
          materialCount: f.materialKeys.size
        })).sort((a, b) => (b.amount || 0) - (a.amount || 0));
      return {
        name: c.name,
        evalClass: c.evalClass,
        amount: round2(c.amount),
        qty: round2(c.qty),
        stockAmount: round2(c.stockAmount),
        stockQty: round2(c.stockQty),
        rows: c.rows,
        materialCount: materials.filter(m => m.category === c.name).length,
        ageBuckets: c.ageBuckets.map(b => ({
          key: b.key,
          label: b.label,
          stagnant: !!b.stagnant,
          qty: round2(b.qty),
          amount: round2(b.amount),
          rows: b.rows
        })),
        families
      };
    }).sort((a, b) => (b.amount || 0) - (a.amount || 0));

  const ageBuckets = ageTotals.map(b => ({
    key: b.key,
    label: b.label,
    stagnant: !!b.stagnant,
    qty: round2(b.qty),
    amount: round2(b.amount),
    rows: b.rows
  }));

  const stagnantSum = sumBucketsByKeys(ageBuckets, STAGNANT_AGE_KEYS);
  const over365Keys = { y1_2: 1, y2_3: 1, y3p: 1 };
  const over365 = sumBucketsByKeys(ageBuckets, over365Keys);
  const allAmount = round2(ageBuckets.reduce((s, b) => s + (b.amount || 0), 0));
  const allQty = round2(ageBuckets.reduce((s, b) => s + (b.qty || 0), 0));

  return {
    loaded: true,
    fileName: path.basename(filePath),
    rule: { stagnantDays: 180, note: '库龄≥180天计入呆滞' },
    summary: {
      totalAmount: round2(stagnantSum.amount),
      totalQty: round2(stagnantSum.qty),
      allAmount,
      allQty,
      rowCount: materials.reduce((s, m) => s + (m.rows || 0), 0),
      materialCount: materials.length,
      categoryCount: categories.length,
      over180Amount: round2(stagnantSum.amount),
      over365Amount: round2(over365.amount),
      over365Qty: round2(over365.qty)
    },
    ageBuckets,
    categories,
    materials
  };
}

// ============================================================
// 染颜料关键中间体（AABI / BI / AMBI / 邻苯二腈）
// 库存：AABI_*（评估类*，含七彩/新利/天正；缺则回退 AABI_Z100_+AABI_Z500_ 或采购数据/原料.xlsx）
//       ZHONGJT_*（Z300：MAX0900 / MZ90330 / MZ30012/MZ30010）
// 入库：CHANLIANG_INTER_*（工厂 1010~1040 的中间体入库，不回退日常 CHANLIANG）
// ============================================================
const KEY_INTER_KEYS = ['AX0900', 'AX0903', 'AXH6401', 'MAX0900', 'MZ90330', 'MZ30012', 'MZ30010'];

function emptyKeyInterBucket() {
  return { stock: 0, avail: 0, qi: 0, freeze: 0, inbound: 0, rows: 0, plants: {}, xinliStock: 0, tianzhengStock: 0, tianzhengPlants: {}, hydroStock: 0 };
}

function classifyKeyInter(matnr, oldCode, desc) {
  const mat = String(matnr || '').trim();
  const old = String(oldCode || '').trim().toUpperCase();
  const d = String(desc || '').toUpperCase();
  if (mat === '1200000000880' || old === 'AX0900') return 'AX0900';
  if (mat === '1200000000886' || old === 'AX0903') return 'AX0903';
  if (mat === '2200000040520' || old === 'AXH6401') return 'AXH6401';
  if (mat === '1200000000885' || old === 'MAX0900') return 'MAX0900';
  if (mat === '1200000020720' || mat === '1200000020721' || old === 'MZ90330') return 'MZ90330';
  if (mat === '2100000020110' || old === 'MZ30012') return 'MZ30012';
  if (mat === '2100000020020' || old === 'MZ30010') return 'MZ30010';
  return '';
}

function excelDateParts(v) {
  if (v instanceof Date && !isNaN(v.getTime())) {
    return { y: v.getFullYear(), m: v.getMonth() + 1, d: v.getDate() };
  }
  if (typeof v === 'number' && isFinite(v)) {
    const epoch = Date.UTC(1899, 11, 30);
    const dt = new Date(epoch + Math.round(v) * 86400000);
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
  }
  const s = String(v || '');
  const m = s.match(/(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
  if (m) return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  return null;
}

function readFirstSheetRows(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return [];
  const wb = XLSX.readFile(filePath);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true });
}

function isXinliText() {
  const s = Array.prototype.slice.call(arguments).map(function (x) { return String(x || ''); }).join(' ');
  return s.indexOf('新利') >= 0;
}
function isTianzhengText() {
  const s = Array.prototype.slice.call(arguments).map(function (x) { return String(x || ''); }).join(' ');
  return s.indexOf('天正') >= 0;
}
function isXinliPlant(plant) {
  const p = String(plant || '').trim();
  return p === '1899' || /^18\d{2}$/.test(p);
}
/** 天正外厂（AABI 统一导出里 Z500 行：工厂 1400 / 库位描述含天正） */
function isTianzhengPlant(plant) {
  return String(plant || '').trim() === '1400';
}
/** 6 开头库位为车间线边仓，明细保留、表内统计不计入 */
function isWorkshopLoc(loc) {
  return /^6/.test(String(loc || '').trim());
}

function keyInterGradeLabel(g, desc) {
  const d = String(desc || '').trim();
  if (d) return d;
  const m = { 1: '优等品', 2: '一级品', 3: '二级品', 4: '三级品', 5: '四级品', 6: '五级品', 7: '六级品' };
  return m[g] || (g > 0 ? ('等级' + g) : '');
}
function keyInterNormGrade(v) {
  const n = parseFloat(String(v == null ? '' : v).replace(/\s+/g, ''));
  return (Number.isFinite(n) && n > 0) ? Math.round(n) : 0;
}
function ensureKeyInterPlantRow(bag, pk, base) {
  if (!bag[pk]) bag[pk] = Object.assign({ stock: 0, avail: 0 }, base);
  return bag[pk];
}
function accumulateKeyInterStock(rows, buckets, extra) {
  extra = extra || {};
  const allow = extra.keys && extra.keys.length ? extra.keys : null;
  if (!rows || rows.length < 2) return;
  const map = headerIndexMap(rows[0]);
  const iMat = pickHeaderIdx(map, ['物料编码', '物料编号']);
  const iOld = pickHeaderIdx(map, ['旧物料号', '旧物料编号']);
  const iDesc = pickHeaderIdx(map, ['物料描述']);
  const iPlant = pickHeaderIdx(map, ['工厂']);
  const iLoc = pickHeaderIdx(map, ['库位']);
  const iLocDesc = pickHeaderIdx(map, ['库位描述']);
  const iStock = pickHeaderIdx(map, ['库存总计']);
  const iAvail = pickHeaderIdx(map, ['可用数量']);
  const iQi = pickHeaderIdx(map, ['质检库存']);
  const iFr = pickHeaderIdx(map, ['冻结库存']);
  const iVendor = pickHeaderIdx(map, ['供应商名称']);
  const iVendor2 = pickHeaderIdx(map, ['供应商']);
  const iGrade = pickHeaderIdx(map, ['产品等级']);
  const iGradeDesc = pickHeaderIdx(map, ['等级描述']);
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const key = classifyKeyInter(
      iMat >= 0 ? row[iMat] : '',
      iOld >= 0 ? row[iOld] : '',
      iDesc >= 0 ? row[iDesc] : ''
    );
    if (!key || !buckets[key]) continue;
    if (allow && allow.indexOf(key) < 0) continue;
    const b = buckets[key];
    const stock = kgToTon(iStock >= 0 ? row[iStock] : 0);
    const avail = kgToTon(iAvail >= 0 ? row[iAvail] : 0);
    const qi = kgToTon(iQi >= 0 ? row[iQi] : 0);
    const fr = kgToTon(iFr >= 0 ? row[iFr] : 0);
    const plant = String(iPlant >= 0 ? row[iPlant] : '').trim();
    const loc = String(iLoc >= 0 ? row[iLoc] : '').trim();
    const locDesc = String(iLocDesc >= 0 ? row[iLocDesc] : '').trim();
    const gNum = iGrade >= 0 ? keyInterNormGrade(row[iGrade]) : 0;
    const gDesc = iGradeDesc >= 0 ? row[iGradeDesc] : '';
    const gLabel = keyInterGradeLabel(gNum, gDesc);
    const vendor = String(iVendor >= 0 ? row[iVendor] : (iVendor2 >= 0 ? row[iVendor2] : '')).trim();
    const workshop = isWorkshopLoc(loc);
    const pk = (plant || '-') + '/' + (loc || '-') + '/' + (gNum || 0);
    const tianzheng = !!(extra.asTianzheng || isTianzhengText(vendor, locDesc, extra.hint) || isTianzhengPlant(plant));
    if (tianzheng) {
      if (!workshop) b.tianzhengStock = roundTon(b.tianzhengStock + stock);
      b.rows += 1;
      const rowTz = ensureKeyInterPlantRow(b.tianzhengPlants, pk, {
        plant: plant, loc: loc, locDesc: locDesc, workshop: workshop, grade: gNum || null, gradeLabel: gLabel
      });
      rowTz.stock = roundTon(rowTz.stock + stock);
      rowTz.avail = roundTon(rowTz.avail + avail);
      if (workshop) rowTz.workshop = true;
      if (gLabel) rowTz.gradeLabel = gLabel;
      if (gNum) rowTz.grade = gNum;
      continue;
    }
    const xinli = isXinliText(vendor, locDesc, extra.hint) || isXinliPlant(plant);
    // 新利厂（18xx）只进「新利库存量」，不并进上方鞍山库存（否则与 47.17+18.35 重计）
    if (xinli) {
      if (!workshop) b.xinliStock = roundTon(b.xinliStock + stock);
      b.rows += 1;
      const rowXl = ensureKeyInterPlantRow(b.plants, pk, {
        plant: plant, loc: loc, locDesc: locDesc, xinli: true, workshop: workshop, grade: gNum || null, gradeLabel: gLabel
      });
      rowXl.stock = roundTon(rowXl.stock + stock);
      rowXl.avail = roundTon(rowXl.avail + avail);
      if (workshop) rowXl.workshop = true;
      if (gLabel) rowXl.gradeLabel = gLabel;
      if (gNum) rowXl.grade = gNum;
      continue;
    }
    const hydro = /加氢/.test(locDesc);
    if (!workshop) {
      b.stock = roundTon(b.stock + stock);
      b.avail = roundTon(b.avail + avail);
      b.qi = roundTon(b.qi + qi);
      b.freeze = roundTon(b.freeze + fr);
      if (hydro) b.hydroStock = roundTon((b.hydroStock || 0) + stock);
    }
    b.rows += 1;
    const rowP = ensureKeyInterPlantRow(b.plants, pk, {
      plant: plant, loc: loc, locDesc: locDesc, workshop: workshop, hydro: hydro, grade: gNum || null, gradeLabel: gLabel
    });
    rowP.stock = roundTon(rowP.stock + stock);
    rowP.avail = roundTon(rowP.avail + avail);
    if (workshop) rowP.workshop = true;
    if (hydro) rowP.hydro = true;
    if (gLabel) rowP.gradeLabel = gLabel;
    if (gNum) rowP.grade = gNum;
  }
}

function accumulateKeyInterInbound(rows, byMonth, inboundLocs, byDay) {
  if (!rows || rows.length < 2) return;
  const map = headerIndexMap(rows[0]);
  const iMat = pickHeaderIdx(map, ['物料编码', '物料编号']);
  const iOld = pickHeaderIdx(map, ['旧物料号', '旧物料编号']);
  const iDesc = pickHeaderIdx(map, ['物料描述']);
  const iQty = pickHeaderIdx(map, ['以录入项单位表示的数量', '数量']);
  const iDate = pickHeaderIdx(map, ['凭证中的过账日期', '过账日期']);
  const iPlant = pickHeaderIdx(map, ['工厂']);
  const iLoc = pickHeaderIdx(map, ['库存地点', '库位']);
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const key = classifyKeyInter(
      iMat >= 0 ? row[iMat] : '',
      iOld >= 0 ? row[iOld] : '',
      iDesc >= 0 ? row[iDesc] : ''
    );
    if (!key) continue;
    const parts = excelDateParts(iDate >= 0 ? row[iDate] : null);
    const month = parts ? parts.m : 0;
    if (!month) continue;
    if (!byMonth[month]) {
      byMonth[month] = {};
      KEY_INTER_KEYS.forEach(k => { byMonth[month][k] = 0; });
    }
    const qtyTon = kgToTon(iQty >= 0 ? row[iQty] : 0);
    byMonth[month][key] = roundTon(byMonth[month][key] + qtyTon);
    if (byDay && parts && parts.d >= 1 && parts.d <= 31) {
      if (!byDay[month]) byDay[month] = {};
      if (!byDay[month][key]) byDay[month][key] = {};
      const d = parts.d;
      byDay[month][key][d] = roundTon((byDay[month][key][d] || 0) + qtyTon);
    }
    if (inboundLocs) {
      if (!inboundLocs[month]) inboundLocs[month] = {};
      if (!inboundLocs[month][key]) inboundLocs[month][key] = {};
      const plant = String(iPlant >= 0 ? row[iPlant] : '').trim();
      const loc = String(iLoc >= 0 ? row[iLoc] : '').trim();
      const pk = (plant || '-') + '/' + (loc || '-');
      const bag = inboundLocs[month][key];
      if (!bag[pk]) bag[pk] = { plant: plant, loc: loc, locDesc: '', stock: 0, avail: 0 };
      bag[pk].stock = roundTon(bag[pk].stock + qtyTon);
    }
  }
}

function flattenKeyInterInboundByDay(byDayRaw) {
  const out = {};
  Object.keys(byDayRaw || {}).forEach(month => {
    out[month] = {};
    Object.keys(byDayRaw[month] || {}).forEach(key => {
      const dayMap = byDayRaw[month][key] || {};
      out[month][key] = Object.keys(dayMap).map(Number).filter(d => d >= 1 && d <= 31).sort((a, b) => a - b).map(d => ({
        day: d,
        qty: roundTon(dayMap[d] || 0)
      })).filter(r => Math.abs(r.qty) > 0.00005);
    });
  });
  return out;
}

function listSapExportMatches(pred, limitNewest) {
  const dir = path.join(SRC, 'SAP导出');
  if (!fs.existsSync(dir)) return [];
  const scored = [];
  fs.readdirSync(dir).forEach(name => {
    if (!/\.xlsx?$/i.test(name) || name.startsWith('~$')) return;
    if (!pred(name)) return;
    scored.push({
      name,
      fullPath: path.join(dir, name),
      rank: extractDateRankFromName(name),
      mtime: fs.statSync(path.join(dir, name)).mtimeMs
    });
  });
  scored.sort((a, b) => (a.rank - b.rank) || (a.mtime - b.mtime));
  if (limitNewest && scored.length > limitNewest) return scored.slice(-limitNewest);
  return scored;
}

function collectKeyInterHistory() {
  const byRank = {};
  function ensure(rank) {
    const mm = String(rank || 0).padStart(4, '0');
    const label = mm.slice(0, 2) + '-' + mm.slice(2);
    if (!byRank[rank]) {
      byRank[rank] = { date: label, AX0900: null, AX0903: null, AXH6401: null, MAX0900: null, MZ90330: null, phthal: null };
    }
    return byRank[rank];
  }
  // Z300 日导：MAX0900 潮品 / AMBI / 邻苯（与当前表同源）
  listSapExportMatches(name => /^ZHONGJT_\d/i.test(name) && !/^ZHONGJT_Z/i.test(name), 20).forEach(f => {
    const items = {};
    KEY_INTER_KEYS.forEach(k => { items[k] = emptyKeyInterBucket(); });
    accumulateKeyInterStock(readFirstSheetRows(f.fullPath), items, { keys: ['MAX0900', 'MZ90330', 'MZ30012', 'MZ30010'] });
    const row = ensure(f.rank);
    row.MAX0900 = items.MAX0900.stock;
    row.MZ90330 = items.MZ90330.stock;
    row.phthal = roundTon((items.MZ30012.stock || 0) + (items.MZ30010.stock || 0));
  });
  // 历史：旧 AABI_Z100_ 补 AX0900/AX0903 多日走势；新统一 AABI_ 覆盖同日并带 AXH6401
  const aabiLegacy = listSapExportMatches(name => /^AABI_Z100_/i.test(name), 20);
  const aabiUnified = listSapExportMatches(name => /^AABI_\d{4}/i.test(name) && !/^AABI_Z/i.test(name), 20);
  aabiLegacy.forEach(f => {
    const items = {};
    KEY_INTER_KEYS.forEach(k => { items[k] = emptyKeyInterBucket(); });
    accumulateKeyInterStock(readFirstSheetRows(f.fullPath), items, { keys: ['AX0900', 'AX0903'] });
    const row = ensure(f.rank);
    row.AX0900 = items.AX0900.stock;
    row.AX0903 = items.AX0903.stock;
  });
  aabiUnified.forEach(f => {
    const items = {};
    KEY_INTER_KEYS.forEach(k => { items[k] = emptyKeyInterBucket(); });
    accumulateKeyInterStock(readFirstSheetRows(f.fullPath), items, { keys: ['AX0900', 'AX0903', 'AXH6401'] });
    const row = ensure(f.rank);
    row.AX0900 = items.AX0900.stock;
    row.AX0903 = items.AX0903.stock;
    row.AXH6401 = items.AXH6401.stock;
  });
  return Object.keys(byRank).map(Number).sort((a, b) => a - b).map(k => byRank[k]);
}

function plantMapToList(plants) {
  return Object.keys(plants || {}).map(k => plants[k]).sort((a, b) => (b.stock || 0) - (a.stock || 0));
}

function findLatestSrcFile(pattern) {
  if (!fs.existsSync(SRC)) return null;
  const matches = fs.readdirSync(SRC)
    .filter(name => pattern.test(name) && /\.xlsx?$/i.test(name) && !name.startsWith('~$'))
    .map(name => ({
      name,
      fullPath: path.join(SRC, name),
      rank: extractDateRankFromName(name),
      mtime: fs.statSync(path.join(SRC, name)).mtimeMs
    }));
  if (!matches.length) return null;
  matches.sort((a, b) => (b.rank - a.rank) || (b.mtime - a.mtime));
  return matches[0].fullPath;
}

function parseSheetNum(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return isFinite(n) ? roundTon(n) : null;
}

function parseMonthColsFromHeader(row) {
  const months = [];
  for (let c = 2; c < (row || []).length; c++) {
    const label = String(row[c] || '').trim();
    const m = label.match(/^(\d{1,2})月$/);
    if (m) months.push({ month: Number(m[1]), col: c });
  }
  return months;
}

/** 解析《26年AABI、BI排产需求》— 需求方 / 天正排产 / 年度额度 */

/** 各月计划产量（吨）— 人工确认；缺口/填报表共用 */
const KI_MONTH_PLANS = {
  8: { hydroAmbi: 35, hydroAmbiEstimate: 24, phthal: 90 },
  // 9月：MZ30010 80 / MZ30012 24 / AMBI 40 / 加氢BI 20 / 加氢AABI 15
  9: {
    hydroAabi: 15,
    hydroBi: 20,
    hydroAmbi: 40,
    phthal12: 24,
    phthal10: 80,
    phthal: 104
  }
};
function parseAabiDemandPlan(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const wb = XLSX.readFile(filePath);
  const sheetName = wb.SheetNames.find(s => /1-5月实际量/.test(s))
    || wb.SheetNames.find(s => /各月生产需求量/.test(s))
    || wb.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: null, raw: true });
  if (!rows.length) return null;

  let annualQuota = null;
  let demandHeader = null;
  let demandMonths = [];
  let demandCustomers = [];
  let supplyHeader = null;
  let supplyMonths = [];
  let tzProduction = null;
  let hydroProduction = null;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] || [];
    const c0 = String(row[0] || '').trim();
    const c1 = String(row[1] || '').trim();
    if (c0 === 'AABI' && (c1 === '' || c1 === '天正' || !isNaN(Number(c1)))) {
      annualQuota = parseSheetNum(row[1]) || annualQuota;
    }
    if (c0 === '需求方' && c1 === '原料') {
      demandHeader = i;
      demandMonths = parseMonthColsFromHeader(row);
    }
    if (demandHeader >= 0 && i > demandHeader + 1 && c1 === 'AABI' && (c0 === '七彩' || c0 === '新利')) {
      const monthly = {};
      demandMonths.forEach(({ month, col }) => { monthly[month] = parseSheetNum(row[col]); });
      demandCustomers.push({ name: c0, monthly, total: parseSheetNum(row[row.length - 3]) || parseSheetNum(row[row.length - 2]) });
    }
    if (c0 === '生产方' && c1 === '原料') {
      supplyHeader = i;
      supplyMonths = parseMonthColsFromHeader(row);
    }
    if (supplyHeader >= 0 && i > supplyHeader + 1 && c0 === '天正' && c1 === 'AABI') {
      const monthly = {};
      supplyMonths.forEach(({ month, col }) => { monthly[month] = parseSheetNum(row[col]); });
      tzProduction = { monthly, total: parseSheetNum(row[row.length - 3]) || parseSheetNum(row[row.length - 2]) };
    }
    if (supplyHeader >= 0 && i > supplyHeader + 1 && c0 === '加氢' && c1 === 'AABI') {
      const monthly = {};
      supplyMonths.forEach(({ month, col }) => { monthly[month] = parseSheetNum(row[col]); });
      hydroProduction = { monthly, total: parseSheetNum(row[row.length - 3]) || parseSheetNum(row[row.length - 2]) };
    }
  }

  if (!demandCustomers.length) return null;
  const monthlyDemand = {};
  demandMonths.forEach(({ month }) => {
    monthlyDemand[month] = roundTon(demandCustomers.reduce((s, c) => s + (c.monthly[month] || 0), 0));
  });
  const annualDemand = roundTon(Object.values(monthlyDemand).reduce((s, v) => s + (v || 0), 0));

  return {
    fileName: path.basename(filePath),
    sheetName,
    annualQuota: annualQuota || 2392,
    demandCustomers,
    monthlyDemand,
    annualDemand,
    tzProduction,
    hydroProduction
  };
}

/** 天正 + 加氢 AABI 供应端：剩余额度 + 干/潮库存 + 剩余月加氢计划 vs 排产需求 → 缺口 */
function resolveAabiAsOfMonth(options) {
  options = options || {};
  if (options.asOfMonth != null && options.asOfMonth !== '') {
    return Math.min(12, Math.max(1, Number(options.asOfMonth) || 1));
  }
  // 默认扣到「上月」：当月天正计划仍留在剩余额度中，与后续月缺口不重复加
  const currentMonth = new Date().getMonth() + 1;
  return Math.max(1, currentMonth - 1);
}

function buildAabiSupplyGap(demandPlan, keyInterTable, options) {
  options = options || {};
  if (!demandPlan) return { loaded: false };
  const table = keyInterTable || {};
  const asOfMonth = resolveAabiAsOfMonth(options);
  const annualQuota = demandPlan.annualQuota || 2392;
  const monthPlans = options.monthPlans || KI_MONTH_PLANS;

  // 额度扣减：排产表「天正 × AABI」1..asOfMonth 计划量累计（不再使用写死的 PBC 完成量）
  let ytdProduced = 0;
  let ytdSource = '无天正AABI计划';
  if (demandPlan.tzProduction && demandPlan.tzProduction.monthly) {
    for (let m = 1; m <= asOfMonth; m++) {
      ytdProduced += demandPlan.tzProduction.monthly[m] || 0;
    }
    ytdProduced = roundTon(ytdProduced);
    ytdSource = '排产表天正AABI计划1-' + asOfMonth + '月累计';
  }

  const remainingQuota = roundTon(Math.max(0, annualQuota - ytdProduced));
  const quotaRate = annualQuota > 0 ? roundTon(ytdProduced / annualQuota * 100) : 0;

  const anshanStock = roundTon((table.aabiStockAx0900 || 0) + (table.aabiStockAx0903 || 0));
  const tzStock = roundTon((table.aabiTianzhengAx0900 || 0) + (table.aabiTianzhengAx0903 || 0));
  const max0900Stock = roundTon(table.max0900Stock || 0);
  const dryInv = roundTon(anshanStock + tzStock);
  const inventoryTotal = roundTon(dryInv + max0900Stock);

  const qicaiCustomers = (demandPlan.demandCustomers || []).filter(c => c.name === '七彩');
  const monthlyDemandQicai = {};
  for (let m = 1; m <= 12; m++) {
    monthlyDemandQicai[m] = roundTon(qicaiCustomers.reduce((s, c) => s + (c.monthly[m] || 0), 0));
  }

  function hydroAabiPlanForMonth(m) {
    const manual = monthPlans[m] || monthPlans[String(m)];
    if (manual && manual.hydroAabi != null && manual.hydroAabi !== '') return Number(manual.hydroAabi) || 0;
    return (demandPlan.hydroProduction && demandPlan.hydroProduction.monthly[m]) || 0;
  }

  const fromMonth = Math.min(Math.max(asOfMonth + 1, 1), 12);
  let remainingDemand = 0;
  let hydroRemainingPlan = 0;
  const monthlyBalance = [];
  // 累计差与预计缺口同口径：期初=库存+剩余额度，每月 +加氢计划 −需求（天正排产已含在剩余额度内，不重复加）
  // 月缺口=当月排产(天正+加氢)−需求，负=缺
  let cumulativeGap = roundTon(inventoryTotal + remainingQuota);
  for (let m = fromMonth; m <= 12; m++) {
    const demand = monthlyDemandQicai[m] || 0;
    const tzSupply = (demandPlan.tzProduction && demandPlan.tzProduction.monthly[m]) || 0;
    const hydroSupply = hydroAabiPlanForMonth(m);
    const supply = roundTon(tzSupply + hydroSupply);
    remainingDemand = roundTon(remainingDemand + demand);
    hydroRemainingPlan = roundTon(hydroRemainingPlan + hydroSupply);
    const monthGap = roundTon(supply - demand);
    cumulativeGap = roundTon(cumulativeGap + hydroSupply - demand);
    monthlyBalance.push({ month: m, demand, tzSupply, hydroSupply, supply, gap: monthGap, cumulativeGap });
  }
  remainingDemand = roundTon(remainingDemand);

  // 可供 = 天正剩余额度 + 干品库存(七彩+天正) + MAX0900潮品库存 + 剩余月加氢AABI计划
  const totalAvailable = roundTon(remainingQuota + inventoryTotal + hydroRemainingPlan);
  const gap = roundTon(totalAvailable - remainingDemand);
  const coverRate = remainingDemand > 0 ? roundTon(Math.min(100, totalAvailable / remainingDemand * 100)) : 100;

  const customerRemaining = qicaiCustomers.map(c => {
    let rem = 0;
    for (let m = fromMonth; m <= 12; m++) rem += c.monthly[m] || 0;
    return { name: c.name, remaining: roundTon(rem) };
  }).filter(c => c.remaining > 0);

  return {
    loaded: true,
    fileName: demandPlan.fileName,
    sheetName: demandPlan.sheetName,
    asOfMonth,
    fromMonth,
    supply: {
      annualQuota,
      ytdProduced,
      ytdSource,
      remainingQuota,
      quotaRate,
      hydroRemainingPlan,
      source: '天正+加氢'
    },
    inventory: {
      qicai: anshanStock,
      anshan: anshanStock,
      tianzheng: tzStock,
      max0900: max0900Stock,
      dry: dryInv,
      total: inventoryTotal
    },
    demand: {
      scope: '七彩',
      annualTotal: roundTon(Object.values(monthlyDemandQicai).reduce((s, v) => s + (v || 0), 0)),
      remainingTotal: remainingDemand,
      customers: customerRemaining
    },
    balance: {
      totalAvailable,
      remainingDemand,
      gap,
      coverRate,
      status: gap < -0.5 ? 'shortage' : gap > 0.5 ? 'surplus' : 'balanced',
      monthly: monthlyBalance
    }
  };
}

function buildKeyIntermediates(aabiFile, z300File, inboundFile, rawFallbackFile, aabiZ500File, aabiDemandFile, aabiGapOptions) {
  const items = {};
  KEY_INTER_KEYS.forEach(k => { items[k] = emptyKeyInterBucket(); });
  const sources = [];
  const aabiKeys = ['AX0900', 'AX0903', 'AXH6401'];
  const z300Keys = ['MAX0900', 'MZ90330', 'MZ30012', 'MZ30010'];

  if (aabiFile) {
    // 统一 AABI_*：行内按工厂/库位拆七彩、新利、天正；旧 AABI_Z100_ 同样适用
    accumulateKeyInterStock(readFirstSheetRows(aabiFile), items, { keys: aabiKeys });
    sources.push({ role: 'aabi', fileName: path.basename(aabiFile) });
  } else if (rawFallbackFile) {
    accumulateKeyInterStock(readFirstSheetRows(rawFallbackFile), items, { keys: aabiKeys });
    sources.push({ role: 'aabiFallback', fileName: path.basename(rawFallbackFile) });
  }
  if (z300File) {
    accumulateKeyInterStock(readFirstSheetRows(z300File), items, { keys: z300Keys });
    sources.push({ role: 'z300', fileName: path.basename(z300File) });
  }
  // 兼容旧日：仅有拆分的 AABI_Z500_ 时补天正
  if (aabiZ500File) {
    accumulateKeyInterStock(readFirstSheetRows(aabiZ500File), items, { keys: aabiKeys, asTianzheng: true });
    sources.push({ role: 'aabiZ500Legacy', fileName: path.basename(aabiZ500File) });
  }

  const inboundByMonth = {};
  const inboundLocs = {};
  const inboundByDayRaw = {};
  if (inboundFile) {
    accumulateKeyInterInbound(readFirstSheetRows(inboundFile), inboundByMonth, inboundLocs, inboundByDayRaw);
    sources.push({ role: 'inbound', fileName: path.basename(inboundFile) });
  }
  const inboundLocLists = {};
  Object.keys(inboundLocs).forEach(month => {
    inboundLocLists[month] = {};
    Object.keys(inboundLocs[month]).forEach(key => {
      inboundLocLists[month][key] = plantMapToList(inboundLocs[month][key]);
    });
  });
  const inboundByDay = flattenKeyInterInboundByDay(inboundByDayRaw);
  const history = collectKeyInterHistory();

  const outItems = {};
  KEY_INTER_KEYS.forEach(k => {
    const b = items[k];
    outItems[k] = {
      key: k,
      stock: b.stock,
      avail: b.avail,
      qi: b.qi,
      freeze: b.freeze,
      xinliStock: b.xinliStock,
      tianzhengStock: b.tianzhengStock,
      hydroStock: b.hydroStock || 0,
      tianzhengPlants: plantMapToList(b.tianzhengPlants),
      rows: b.rows,
      plants: plantMapToList(b.plants)
    };
  });

  const aabi = outItems.AX0900;
  const ax0903 = outItems.AX0903;
  const axh6401 = outItems.AXH6401;
  const max0900 = outItems.MAX0900;
  const ambi = outItems.MZ90330;
  const p12 = outItems.MZ30012;
  const p10 = outItems.MZ30010;

  const table = {
    aabiStockAx0900: aabi.stock,
    aabiStockAx0903: ax0903.stock,
    biStockAxh6401: axh6401.stock,
    biHydroStockAxh6401: axh6401.hydroStock || 0,
    aabiXinliStock: roundTon((aabi.xinliStock || 0) + (ax0903.xinliStock || 0) + (max0900.xinliStock || 0) + (axh6401.xinliStock || 0)),
    aabiTianzhengAx0900: aabi.tianzhengStock,
    aabiTianzhengAx0903: ax0903.tianzhengStock,
    biTianzhengAxh6401: axh6401.tianzhengStock,
    max0900Stock: max0900.stock,
    ambiStock: ambi.stock,
    phthalStockMz30012: p12.stock,
    phthalStockMz30010: p10.stock
  };
  const demandPlan = parseAabiDemandPlan(aabiDemandFile);
  const aabiSupplyGap = buildAabiSupplyGap(demandPlan, table, Object.assign({}, aabiGapOptions, { monthPlans: KI_MONTH_PLANS }));

  return {
    loaded: sources.length > 0,
    unit: '吨',
    sources,
    items: outItems,
    inboundByMonth,
    inboundByDay,
    inboundLocs: inboundLocLists,
    history,
    table,
    monthPlans: KI_MONTH_PLANS,
    aabiDemandPlan: demandPlan,
    aabiSupplyGap
  };
}

// ============================================================
// MAIN
// ============================================================
const BUILD_LOCK_PATH = path.join(__dirname, '.build-data.lock');
try { fs.writeFileSync(BUILD_LOCK_PATH, new Date().toISOString(), 'utf8'); } catch (eLock) {}
process.on('exit', function () { try { fs.unlinkSync(BUILD_LOCK_PATH); } catch (eUnlock) {} });

console.log('=== 自动识别最新数据文件 ===\n');

const dept1File = findLatest('制造一部', '生产中心运营看板', { allowAutoFallback: true, exclude: '制造二部' });
const dept2File = findLatest('制造二部', '生产中心运营看板-制造二部', { allowAutoFallback: true });
const dept1ExceptionManualFile = findLatestManualLike(path.join('手工补充', '制造一部'), '生产中心运营看板', { optional: true, exclude: '制造二部' });
const dept2ExceptionManualFile = findLatestManualLike(path.join('手工补充', '制造二部'), '生产中心运营看板-制造二部', { optional: true });
const dept1RootManualFile = findLatestManualLike('制造一部', '生产中心运营看板', { optional: true, exclude: '制造二部' });
const dept2RootManualFile = findLatestManualLike('制造二部', '生产中心运营看板-制造二部', { optional: true });
const dept1ManualSupplementFile = dept1ExceptionManualFile || dept1RootManualFile;
const dept2ManualSupplementFile = dept2ExceptionManualFile || dept2RootManualFile;
const kucunFile  = findLatestKucunExport();
const invFileFallback = findLatest('制造一部', '26年库存报表', { allowAutoFallback: true, optional: true });
const scFiles    = findMatchingFiles('物流', '事业部供应链各环节效率数据月看板');
const planFile   = findLatestPreferMonthInName('生产计划', /生产计划/, { optional: true });
const rawMaterialStockFile = findLatest('采购数据', /^原料(?!安全库存|采购计划).*\.xlsx$/i, { optional: true });
const rawMaterialReportFile = null;
const rawMaterialPlanFile = findLatest('采购数据', /原料采购计划/i, { optional: true });
const rawMaterialSafeStockFile =
  findLatest('原料安全库存', /原料安全库存/i, { optional: true }) ||
  findLatest('采购数据', /原料安全库存/i, { optional: true });
const rawMaterialZ100File = findLatestSapExportFile([(name) => /^YUANLIAO_Z100_/i.test(name)]);
const stagnantFile = findLatest('呆滞品', /EXPORT|\.xlsx/i, { optional: true }) || findLatest('呆滞品', '', { optional: true });
const aabiUnifiedFile = findLatestSapExportFile([(name) => /^AABI_\d{4}/i.test(name) && !/^AABI_Z/i.test(name)]);
const aabiZ100File = aabiUnifiedFile || findLatestSapExportFile([(name) => /^AABI_Z100_/i.test(name)]);
// 统一导出已含天正；仅当没有统一文件时才读旧 AABI_Z500_
const aabiZ500File = aabiUnifiedFile ? null : findLatestSapExportFile([(name) => /^AABI_Z500_/i.test(name)]);
const z300InterFile = findLatestSapExportFile([(name) => /^ZHONGJT_\d/i.test(name) && !/^ZHONGJT_Z/i.test(name)]);
const chanliangInterFile = findLatestSapExportFile([(name) => /^CHANLIANG_INTER_/i.test(name)]);
const aabiDemandFile = findLatestSrcFile(/AABI.*BI.*排产需求/i);
let dept1ExceptionFile = dept1ExceptionManualFile || findLatest(path.join('手工补充', '制造一部'), '生产中心运营看板', { optional: true, exclude: '制造二部' });
let dept2ExceptionFile = dept2ExceptionManualFile || findLatest(path.join('手工补充', '制造二部'), '生产中心运营看板-制造二部', { optional: true });
if (dept1ExceptionFile && isAutoLikeFileName(path.basename(dept1ExceptionFile))) {
  console.warn('  [WARN] 制造一部手工补充入口只允许手动版看板，已忽略 auto 文件:', path.basename(dept1ExceptionFile));
  dept1ExceptionFile = null;
}
if (dept2ExceptionFile && isAutoLikeFileName(path.basename(dept2ExceptionFile))) {
  console.warn('  [WARN] 制造二部手工补充入口只允许手动版看板，已忽略 auto 文件:', path.basename(dept2ExceptionFile));
  dept2ExceptionFile = null;
}

if (!dept1File || !dept2File || scFiles.length === 0) {
  console.error('\n[ABORT] Some files not found. Check folders above.');
  process.exit(1);
}
if (!kucunFile && !invFileFallback) {
  console.error('\n[ABORT] No KUCUN export or inventory report found.');
  process.exit(1);
}
if (kucunFile) {
  console.log('  库存数据源: ' + path.basename(kucunFile) + ' (SAP KUCUN 直读)');
} else if (invFileFallback) {
  console.log('  库存数据源: ' + path.basename(invFileFallback) + ' (回退库存报表，建议补 KUCUN 导出)');
}

console.log('');

const dept1  = parseProdFile(dept1File);
const dept2  = parseProdFile(dept2File);
harvestHistoricalMonthlyPlans(dept1, '制造一部', '生产中心运营看板', { exclude: '制造二部' });
harvestHistoricalMonthlyPlans(dept2, '制造二部', '生产中心运营看板-制造二部');
const todayMonth = new Date().getMonth() + 1;
const runPlanMonthDirs = listProductionRunPlanMonthDirs();
const latestRunPlanMonth = runPlanMonthDirs.length
  ? Math.max.apply(null, runPlanMonthDirs.map((x) => Number(x.month) || 0))
  : 0;
if (dept1ManualSupplementFile && path.resolve(dept1ManualSupplementFile) !== path.resolve(dept1File)) {
  const manualMonth = parseMonthFromFileName(dept1ManualSupplementFile) || 0;
  const gateMonth = Math.max(todayMonth, latestRunPlanMonth || 0);
  // 一部当月手工表未到时，勿用上月手工看板覆盖 OA/计划（计划改由生产运行计划）
  if (manualMonth > 0 && gateMonth > 0 && manualMonth < gateMonth) {
    console.warn(
      '  [WARN] 制造一部手工补充 ' + path.basename(dept1ManualSupplementFile) +
      ' 归属' + manualMonth + '月，落后于当前' + gateMonth + '月 → 跳过 OA/计划覆盖（保留 auto；计划走生产运行计划）'
    );
  } else {
    console.log(`  制造一部: OA/计划取自手工补充 ${path.basename(dept1ManualSupplementFile)}`);
    applyManualDeptSupplement(dept1, parseProdFile(dept1ManualSupplementFile), dept1ManualSupplementFile);
  }
} else if (!dept1ManualSupplementFile) {
  console.warn('  [WARN] 制造一部未找到手工补充表，OA 入库仍用 auto（手工补充才更新 OA）');
}
// 计划源切换快照：归档 + 当前看板「月度生产计划」（含 auto；呈现框不变，只换填充源）
dept1.monthlyPlanManual = JSON.parse(JSON.stringify(dept1.monthlyPlan || []));
const dept1BoardToggle = parseBoardMonthlyPlanForToggle(dept1File);
if ((dept1BoardToggle.monthlyPlan || []).length) {
  dept1.monthlyPlanManual = replaceMonthlyPlansByMonths(dept1.monthlyPlanManual || [], dept1BoardToggle.monthlyPlan);
  console.log(
    `  制造一部看板计划快照(切换用): ${dept1BoardToggle.planMonthImported}月 ${dept1BoardToggle.monthlyPlan.length} 条 ← ${dept1BoardToggle.fileName}`
  );
}
// 制造一部 A/B/C：有「生产运行计划」月份时，用车间详细计划分解合并该月（支持只交部分工段）
const dept1RunPlanApplied = applyDept1ProductionRunPlans(dept1);
if (dept1RunPlanApplied && dept1RunPlanApplied.length) {
  dept1RunPlanApplied.forEach((item) => {
    console.log(`  制造一部计划分解 ← 生产运行计划 ${item.month}月: ${item.rows} 条 / ${item.ton} 吨（${item.files.length} 个文件）`);
  });
}
if (dept2ManualSupplementFile && path.resolve(dept2ManualSupplementFile) !== path.resolve(dept2File)) {
  console.log(`  制造二部: OA/计划取自手工补充 ${path.basename(dept2ManualSupplementFile)}`);
  applyManualDeptSupplement(dept2, parseProdFile(dept2ManualSupplementFile), dept2ManualSupplementFile);
} else if (!dept2ManualSupplementFile) {
  console.warn('  [WARN] 制造二部未找到手工补充表，OA 入库仍用 auto（手工补充才更新 OA）');
}
// 二部计划源切换快照 + 运行计划目录内的运营看板（格式与一部工段分解不同）
dept2.monthlyPlanManual = JSON.parse(JSON.stringify(dept2.monthlyPlan || []));
const dept2BoardToggle = parseBoardMonthlyPlanForToggle(dept2File);
if ((dept2BoardToggle.monthlyPlan || []).length) {
  dept2.monthlyPlanManual = replaceMonthlyPlansByMonths(dept2.monthlyPlanManual || [], dept2BoardToggle.monthlyPlan);
  console.log(
    `  制造二部看板计划快照(切换用): ${dept2BoardToggle.planMonthImported}月 ${dept2BoardToggle.monthlyPlan.length} 条 ← ${dept2BoardToggle.fileName}`
  );
}
const dept2RunPlanApplied = applyDept2BoardsFromRunPlanDirs(dept2);
if (dept2RunPlanApplied && dept2RunPlanApplied.length) {
  dept2RunPlanApplied.forEach((item) => {
    console.log(`  制造二部计划 ← 生产运行计划 ${item.month}月看板: ${item.rows} 条 / ${item.ton} 吨（${item.files.join(', ')}）`);
  });
}
console.log('  制造一部来源: 实际/SAP=', dept1.actualSourceFileName || dept1.fileName, '| 计划=', dept1.planSourceFileName || dept1.planFileName || '(同实际)');
console.log('  制造二部来源: 实际/SAP=', dept2.actualSourceFileName || dept2.fileName, '| 计划=', dept2.planSourceFileName || dept2.planFileName || '(同实际)');
// 手工补充解析会带上自己的 actualSource*；恢复 auto 为实际来源
dept1.actualSourceFileName = path.basename(dept1File);
dept1.fileName = path.basename(dept1File);
dept2.actualSourceFileName = path.basename(dept2File);
dept2.fileName = path.basename(dept2File);
let inv = kucunFile ? parseInvFromSapExports(kucunFile) : null;
if (!inv && invFileFallback) inv = parseInvFile(invFileFallback);
if (!inv) {
  console.error('\n[ABORT] Failed to parse inventory data.');
  process.exit(1);
}
const materialNameMap = loadMaterialNameMap();
const invNameHits = enrichInvWithMaterialNames(inv, materialNameMap);
console.log('  库存品名已按对照表覆盖:', invNameHits, '项');
const planMonth = planFile ? parseMonthFromFileName(planFile) : null;
const deptMonth = Math.max(detectLatestMonthFromDept(dept1) || 0, detectLatestMonthFromDept(dept2) || 0) || null;
// 必须纳入日历月 / 运行计划月，避免 11 月已开工仍把查看月钉在上月（导致产品 SAP 整月错位）
const preferredCurrentMonth = Math.max(todayMonth, planMonth || 0, deptMonth || 0, latestRunPlanMonth || 0);
overlayChanliangSap(dept1, dept2, {
  currentMonth: preferredCurrentMonth,
  dept1YieldFiles: [dept1ManualSupplementFile, dept1File],
  dept2YieldFiles: [dept2ManualSupplementFile, dept2File]
});
if (dept1.sapChanliangFileName) {
  console.log('  制造一部 SAP 直出:', dept1.sapChanliangFileName, '| 计划仍用手工:', dept1.planSourceFileName || '(同文件)');
  console.log('  制造二部 SAP 直出:', dept2.sapChanliangFileName, '| 计划仍用手工:', dept2.planSourceFileName || '(同文件)');
}
const xiaoshouShipFile = findLatestSapExportFile([(name) => /^XIAOSHOU_/i.test(name)]);
const xiaoshouShipDaily = xiaoshouShipFile ? parseXiaoshouDailyShip(xiaoshouShipFile) : null;
finalizeDailyFromSapSources(dept1, dept2, {
  viewMonth: preferredCurrentMonth,
  dataYear: new Date().getFullYear(),
  shipDaily: xiaoshouShipDaily
});
const sc     = mergeSCFiles(scFiles, preferredCurrentMonth);
const plan6  = planFile ? parsePlanFile(planFile, planMonth || preferredCurrentMonth) : { loaded: false, fileName: '', month: preferredCurrentMonth, plans: [] };
const rawMaterials = buildRawMaterialData(
  rawMaterialZ100File || rawMaterialStockFile,
  rawMaterialReportFile,
  rawMaterialPlanFile,
  rawMaterialSafeStockFile
);
const rawMaterialHistory = collectRawMaterialProductHistory(60);
rawMaterials.productHistory = rawMaterialHistory.productHistory || {};
console.log(
  '  原料库存曲线: 快照', rawMaterialHistory.snapCount,
  '/', rawMaterialHistory.fileCount,
  '单品', Object.keys(rawMaterials.productHistory).length
);
const stagnant = parseStagnantFile(stagnantFile);
// AABI 额度：按排产表天正AABI计划累加扣减；asOfMonth 默认上月（可用 aabiGapOptions.asOfMonth 覆盖）
const aabiGapOptions = {};
const keyIntermediates = buildKeyIntermediates(aabiZ100File, z300InterFile, chanliangInterFile, rawMaterialStockFile, aabiZ500File, aabiDemandFile, aabiGapOptions);
console.log('\n=== 染颜料关键中间体 ===');
console.log('  AABI:', aabiZ100File ? path.basename(aabiZ100File) : (rawMaterialStockFile ? ('回退 ' + path.basename(rawMaterialStockFile)) : '无'));
if (aabiZ500File) console.log('  AABI Z500(旧):', path.basename(aabiZ500File));
console.log('  Z300:', z300InterFile ? path.basename(z300InterFile) : '无');
console.log('  入库:', chanliangInterFile ? path.basename(chanliangInterFile) : '无（待 CHANLIANG_INTER 日导）');
console.log('  排产需求:', aabiDemandFile ? path.basename(aabiDemandFile) : '无');
if (keyIntermediates && keyIntermediates.table) {
  const t = keyIntermediates.table;
  console.log('  AX0900库存', t.aabiStockAx0900, 't / AX0903', t.aabiStockAx0903, 't / BI', t.biStockAxh6401, 't / MAX0900', t.max0900Stock, 't');
  console.log('  库存走势点数:', (keyIntermediates.history || []).length);
}
if (keyIntermediates && keyIntermediates.aabiSupplyGap && keyIntermediates.aabiSupplyGap.loaded) {
  const g = keyIntermediates.aabiSupplyGap;
  console.log(
    '  AABI缺口: 额度', g.supply.remainingQuota,
    '(年度', g.supply.annualQuota, '- 已扣', g.supply.ytdProduced, '/', g.supply.ytdSource + ')',
    '+库存', g.inventory.total, '(含MAX0900', g.inventory.max0900, ')+加氢计划', g.supply.hydroRemainingPlan,
    'vs 需求', g.demand.remainingTotal, '→ 缺口', g.balance.gap, 't',
    '| asOfMonth', g.asOfMonth, 'fromMonth', g.fromMonth
  );
}
console.log('\n=== 库存历史快照（数量周转）===');
const invHistory = collectInvHistorySnapshots();
inv.history = invHistory.map(s => ({
  date: s.date,
  month: s.month,
  day: s.day,
  fileName: s.fileName,
  stock: s.stock,
  finished: s.finished
}));
inv.productHistory = invHistory.productHistory || {};
stagnant.turnover = buildQtyInventoryTurnover(invHistory, sc);
console.log('  库存快照数:', invHistory.length,
  '单品曲线:', Object.keys(inv.productHistory).length,
  '可算周转月数:', ((stagnant.turnover && stagnant.turnover.months) || []).length,
  '展示月:', (stagnant.turnover && stagnant.turnover.latest && stagnant.turnover.latest.label) || '-');
if (dept1ExceptionFile) {
  const dept1ExceptionMap = parseWorkshopReasonOverridesFromWorkbook(dept1ExceptionFile);
  applyWorkshopReasonOverrides(dept1, dept1ExceptionMap);
  if (Object.keys(dept1ExceptionMap).length) dept1.exceptionFileName = path.basename(dept1ExceptionFile);
}
if (dept2ExceptionFile) {
  const dept2ExceptionMap = parseWorkshopReasonOverridesFromWorkbook(dept2ExceptionFile);
  applyWorkshopReasonOverrides(dept2, dept2ExceptionMap);
  if (Object.keys(dept2ExceptionMap).length) dept2.exceptionFileName = path.basename(dept2ExceptionFile);
}

// Build INITIAL_DATA
const initData = { dept1, dept2, inv, sc, plan6, rawMaterials, stagnant, keyIntermediates, materialNameMap, _builtAt: new Date().toISOString() };

// Generate data.js
// 带时刻，避免同一天多次 build 后浏览器仍吃旧 data.js（仅日期会刷不掉）
const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const output = `// 供应链生产预警系统 — 数据文件
// 更新方式：在应用中导入 Excel 数据后，点击"导出"下载新版本
//           用下载的文件替换仓库中的此文件，然后 git commit + push 即可
// Generated: ${ts}
window.INITIAL_DATA = ${JSON.stringify(initData, null, 2)};
`;

const isAutoMode = process.argv.indexOf('--auto') >= 0;
fs.writeFileSync('data.js', output, 'utf-8');
console.log('\ndata.js written successfully (' + (output.length / 1024).toFixed(1) + ' KB)');
if (isAutoMode) {
  fs.writeFileSync('data_auto.js', output, 'utf-8');
  console.log('data_auto.js written (test mode alias)');
}

// Update cache buster in production-assistant.html (data.js + css/js modules)
const htmlPath = 'production-assistant.html';
let html = fs.readFileSync(htmlPath, 'utf-8');
html = html.replace(/data\.js\?v=[^"]+/g, 'data.js?v=' + ts);
html = html.replace(/(css\/app\.css)\?v=[^"]+/g, '$1?v=' + ts);
html = html.replace(/(js\/[A-Za-z0-9_.-]+\.js)\?v=[^"]+/g, '$1?v=' + ts);
fs.writeFileSync(htmlPath, html, 'utf-8');
console.log('Updated cache buster in production-assistant.html to v=' + ts);

// Keep module manifest cache in sync when present
const manifestPath = 'js/module-manifest.json';
if (fs.existsSync(manifestPath)) {
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8').replace(/^\uFEFF/, ''));
    manifest.cache = ts;
    if (manifest.css) manifest.css = String(manifest.css).replace(/\?v=[^"]+$/, '?v=' + ts);
    if (Array.isArray(manifest.scripts)) {
      manifest.scripts = manifest.scripts.map(function(s) {
        return String(s).replace(/\?v=[^"]+$/, '?v=' + ts);
      });
    }
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
  } catch (e) {
    console.warn('Skip module-manifest cache update:', e.message);
  }
}

// Quick summary
console.log('\n=== Data Summary ===');
console.log('制造一部 '+preferredCurrentMonth+'月产量:', (dept1.monthly[preferredCurrentMonth-1]||{}).dye, '吨');
console.log('制造二部 '+preferredCurrentMonth+'月产量:', (dept2.monthly[preferredCurrentMonth-1]||{}).dye, '吨');
console.log('制造一部 工段数:', dept1.workshops.length);
console.log('制造二部 工段数:', dept2.workshops.length);
console.log('库存报表 产品数:', inv.products.length);
console.log('供应链 当月指标数:', Object.keys(sc.current.metrics).length);
console.log('原料监控 项数:', rawMaterials.items.length, '| 约束表:', rawMaterials.safeStockFileName || '-', '| 库存:', rawMaterials.stockFileName || '-');
const _followMonths = Object.keys(rawMaterials.followByMonth || {});
if (_followMonths.length) {
  console.log('原料采购跟进月:', _followMonths.map(m => {
    const p = rawMaterials.followByMonth[m];
    return m + '月(' + (p.itemCount || 0) + '项)';
  }).join(', '));
} else {
  console.log('原料采购跟进月: (无 Sheet1 月度需求/采购计划)');
}
console.log('染颜料关键中间体 已加载:', !!(keyIntermediates && keyIntermediates.loaded));
console.log('呆滞品(≥180天) 物料数:', (stagnant.materials||[]).length, '呆滞金额(万):', ((stagnant.summary&&stagnant.summary.totalAmount)||0)/10000);
if (stagnant.turnover && stagnant.turnover.latest) {
  const t = stagnant.turnover.latest;
  console.log('库存周转('+t.label+'):', '天数', t.turnoverDays, '月次数', t.monthTimes, '年化', t.annualTimes, t.partial ? '(月未完)' : '');
}
