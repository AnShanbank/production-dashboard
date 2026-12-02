'use strict';
/**
 * CHANLIANG 产量明细 → 按工段白名单拆一部/二部，再汇总日/月/工段产品 SAP（吨）。
 * 数量单位：Excel 为 kg，看板为吨（/1000）。
 */
const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');

function round2(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

function normalizeStage(val) {
  let s = String(val == null ? '' : val).trim().replace(/工段/g, '').trim();
  if (!s) return '';
  if (/^\d+(\.0+)?$/.test(s)) return String(parseInt(s, 10)).padStart(3, '0');
  return s;
}

function normalizeMaterialCode(code) {
  return String(code || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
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

function extractDatePartsFromName(fileName) {
  const s = String(fileName || '');
  let m = s.match(/(20\d{2})[.\-_]?((0[1-9]|1[0-2]))[.\-_]?([0-3]\d)/);
  if (m) return { year: Number(m[1]), month: Number(m[2]), day: Number(m[4]) };
  m = s.match(/(?:^|[^\d])(\d{2})(0[1-9]|1[0-2])([0-3]\d)(?:[^\d]|$)/);
  if (m) {
    const yy = Number(m[1]);
    return { year: yy >= 70 ? 1900 + yy : 2000 + yy, month: Number(m[2]), day: Number(m[3]) };
  }
  m = s.match(/(?:^|[^\d])(0[1-9]|1[0-2])([0-3]\d)(?:[^\d]|$)/);
  if (m) {
    return { year: new Date().getFullYear(), month: Number(m[1]), day: Number(m[2]) };
  }
  return null;
}
function extractDateRankFromName(fileName) {
  const p = extractDatePartsFromName(fileName);
  return p ? (p.year * 10000 + p.month * 100 + p.day) : 0;
}

function isChanliangYieldName(name) {
  const n = String(name || '');
  if (!/^CHANLIANG_/i.test(n)) return false;
  if (/^CHANLIANG_INTER_/i.test(n)) return false;
  return /\.xlsx?$/i.test(n) && !n.startsWith('~$');
}

function findLatestChanliangFile(srcDir) {
  const dir = path.join(srcDir, 'SAP导出');
  if (!fs.existsSync(dir)) return null;
  const scored = [];
  for (const name of fs.readdirSync(dir)) {
    if (!isChanliangYieldName(name)) continue;
    const fullPath = path.join(dir, name);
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

function toExcelSerial(v) {
  if (typeof v === 'number' && v > 30000 && v < 60000) return Math.floor(v);
  if (v instanceof Date && !isNaN(v.getTime())) {
    const p = { y: v.getFullYear(), m: v.getMonth() + 1, d: v.getDate() };
    return Math.round((Date.UTC(p.y, p.m - 1, p.d) - Date.UTC(1899, 11, 30)) / 86400000);
  }
  const s = String(v == null ? '' : v).trim();
  if (!s) return null;
  const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    return Math.round((Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - Date.UTC(1899, 11, 30)) / 86400000);
  }
  return null;
}

function serialMonth(serial) {
  if (!(serial > 0)) return 0;
  const p = XLSX.SSF.parse_date_code(serial);
  if (!p || !(p.m >= 1 && p.m <= 12)) return 0;
  return p.m;
}

/** 染颜料成品 KPI：剔除偶合料/步料等中间体。工段明细仍保留。勿用「未拼混」（成品描述里也有）。 */
function isIntermediateMaterial(row) {
  const code = normalizeMaterialCode(row && (row.code || row));
  const desc = String((row && row.desc) || '').trim();
  if (/^MZ[0-9]/.test(code)) return true;
  if (/偶合料|一步料|二步料|三步料|中间体|中间染料|半成品|滤饼|缩合物/.test(desc)) return true;
  return false;
}

function inferSeriesKey(desc, code, codeToSeries) {
  const fromMap = codeToSeries && codeToSeries[normalizeMaterialCode(code)];
  if (fromMap) {
    const s = String(fromMap).trim();
    if (/^\d+(\.0+)?$/.test(s)) return String(Number(s));
    const digit = s.match(/(\d{2,4})/);
    if (digit && /黄|橙|红|溶剂|荧光|颜料/.test(s)) return String(Number(digit[1]));
    return s;
  }
  const text = String(desc || '');
  const m = text.match(/(?:颜料黄|颜料橙|溶剂黄|溶剂橙|溶剂红|荧光)\s*(\d+[A-Z]*)/i);
  if (m) {
    const raw = String(m[1]).toUpperCase();
    const num = raw.match(/^(\d+)/);
    return num ? String(Number(num[1])) : raw;
  }
  return '';
}

function parseChanliangFile(filePath) {
  const wb = XLSX.readFile(filePath);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const data = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true });
  const header = data[0] || [];
  const map = headerIndexMap(header);
  const colLgort = pickHeaderIdx(map, ['库存地点']);
  const colDate = pickHeaderIdx(map, ['凭证中的过账日期', '过账日期', '过帐日期']);
  const colStage = pickHeaderIdx(map, ['工段']);
  const colCode = pickHeaderIdx(map, ['旧物料号', '物料号', '物料编码']);
  const colQty = pickHeaderIdx(map, ['以录入项单位表示的数量', '数量']);
  const colDesc = pickHeaderIdx(map, ['物料描述']);
  if (colDate < 0 || colStage < 0 || colQty < 0) {
    throw new Error('CHANLIANG 表头缺少过账日期/工段/数量: ' + path.basename(filePath));
  }
  const rows = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (!row) continue;
    const serial = toExcelSerial(row[colDate]);
    if (!(serial > 0)) continue;
    const kg = Number(row[colQty]);
    if (!isFinite(kg) || kg === 0) continue;
    const stage = normalizeStage(row[colStage]);
    if (!stage) continue;
    rows.push({
      lgort: String(colLgort >= 0 ? (row[colLgort] || '') : '').trim(),
      serial,
      month: serialMonth(serial),
      stage,
      code: normalizeMaterialCode(row[colCode]),
      kg,
      tons: kg / 1000,
      desc: String(colDesc >= 0 ? (row[colDesc] || '') : '').trim()
    });
  }
  return { fileName: path.basename(filePath), filePath, rows };
}

function emptyAgg() {
  return {
    monthly: {},
    daily: {},
    byProduct: {},
    byWorkshopDaily: {},
    series: {},
    skippedTons: 0,
    skippedByStage: {},
    rowCount: 0
  };
}

function addTons(obj, key, tons) {
  obj[key] = (obj[key] || 0) + tons;
}

function aggregateRows(rows, codeToSeries, options) {
  const kpiOnly = !!(options && options.kpiFinished);
  const agg = emptyAgg();
  (rows || []).forEach(r => {
    if (!(r.month >= 1 && r.month <= 12)) return;
    if (kpiOnly && isIntermediateMaterial(r)) return;
    agg.rowCount += 1;
    addTons(agg.monthly, r.month, r.tons);
    addTons(agg.daily, r.serial, r.tons);
    if (r.stage) {
      if (!agg.byWorkshopDaily[r.month]) agg.byWorkshopDaily[r.month] = {};
      if (!agg.byWorkshopDaily[r.month][r.stage]) agg.byWorkshopDaily[r.month][r.stage] = {};
      addTons(agg.byWorkshopDaily[r.month][r.stage], r.serial, r.tons);
    }
    if (r.code) {
      if (!agg.byProduct[r.month]) agg.byProduct[r.month] = {};
      const pk = r.stage + '|' + r.code;
      addTons(agg.byProduct[r.month], pk, r.tons);
    }
    const series = inferSeriesKey(r.desc, r.code, codeToSeries);
    if (series) {
      if (!agg.series[series]) agg.series[series] = {};
      addTons(agg.series[series], r.month, r.tons);
    }
  });
  return agg;
}

function roundAgg(agg) {
  const monthly = {};
  Object.keys(agg.monthly).forEach(m => { monthly[m] = round2(agg.monthly[m]); });
  const daily = {};
  Object.keys(agg.daily).forEach(d => { daily[d] = round2(agg.daily[d]); });
  const byProduct = {};
  Object.keys(agg.byProduct).forEach(m => {
    byProduct[m] = {};
    Object.keys(agg.byProduct[m]).forEach(k => { byProduct[m][k] = round2(agg.byProduct[m][k]); });
  });
  const byWorkshopDaily = {};
  Object.keys(agg.byWorkshopDaily || {}).forEach(m => {
    byWorkshopDaily[m] = {};
    Object.keys(agg.byWorkshopDaily[m] || {}).forEach(stage => {
      byWorkshopDaily[m][stage] = {};
      Object.keys(agg.byWorkshopDaily[m][stage] || {}).forEach(serial => {
        byWorkshopDaily[m][stage][serial] = round2(agg.byWorkshopDaily[m][stage][serial]);
      });
    });
  });
  const seriesInbound = Object.keys(agg.series).sort().map(series => {
    const months = [];
    let total = 0;
    for (let i = 1; i <= 12; i++) {
      const v = round2(agg.series[series][i] || 0);
      months.push(v);
      total += v;
    }
    return { series, months, total: round2(total) };
  }).filter(row => Math.abs(row.total) > 0.0001);
  return {
    monthly,
    daily,
    byProduct,
    byWorkshopDaily,
    seriesInbound,
    rowCount: agg.rowCount,
    skippedTons: round2(agg.skippedTons || 0),
    skippedByStage: Object.keys(agg.skippedByStage || {}).sort().map(stage => ({
      stage,
      tons: round2(agg.skippedByStage[stage])
    }))
  };
}

function splitByDeptStages(parsed, stages1, stages2) {
  const set1 = stages1 instanceof Set ? stages1 : new Set(stages1 || []);
  const set2 = stages2 instanceof Set ? stages2 : new Set(stages2 || []);
  const dept1 = [];
  const dept2 = [];
  const skipped = emptyAgg();
  (parsed.rows || []).forEach(r => {
    const in1 = set1.has(r.stage);
    const in2 = set2.has(r.stage);
    if (in1 && !in2) dept1.push(r);
    else if (in2 && !in1) dept2.push(r);
    else {
      skipped.skippedTons += r.tons;
      addTons(skipped.skippedByStage, r.stage, r.tons);
    }
  });
  return { dept1, dept2, skipped };
}

function buildDeptMetrics(rows, codeToSeries, extraSkipped) {
  const allAgg = aggregateRows(rows, codeToSeries);
  const kpiAgg = aggregateRows(rows, codeToSeries, { kpiFinished: true });
  if (extraSkipped) {
    allAgg.skippedTons = extraSkipped.skippedTons || 0;
    allAgg.skippedByStage = extraSkipped.skippedByStage || {};
  }
  const all = roundAgg(allAgg);
  const kpi = roundAgg(kpiAgg);
  all.monthly = kpi.monthly;
  all.daily = kpi.daily;
  all.seriesInbound = kpi.seriesInbound;
  // 工段日入库保留含中间体口径（与工段卡 SAP 产品合计一致）
  all.byWorkshopDaily = all.byWorkshopDaily;
  all.monthlyAll = roundAgg(allAgg).monthly;
  all.kpiRowCount = kpi.rowCount;
  return all;
}

function isFahuoName(name) {
  const n = String(name || '');
  return /^FAHUO_/i.test(n) && /\.xlsx?$/i.test(n) && !n.startsWith('~$');
}

function findLatestFahuoFile(srcDir) {
  const dir = path.join(srcDir, 'SAP导出');
  if (!fs.existsSync(dir)) return null;
  const scored = [];
  for (const name of fs.readdirSync(dir)) {
    if (!isFahuoName(name)) continue;
    const fullPath = path.join(dir, name);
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

function normProductGradeNum(v) {
  const n = parseFloat(String(v == null ? '' : v).replace(/\s+/g, ''));
  return (isFinite(n) && n > 0) ? Math.round(n) : 0;
}

/** 1–3 合格（优等/一级/二级），≥4 不合格；0=未出等级 */
function isPassGrade(grade) {
  return grade >= 1 && grade <= 3;
}

function emptyGradeCell() {
  return { tons: 0, gradedTons: 0, passTons: 0, failTons: 0, unknownTons: 0, byGrade: {} };
}

/**
 * FAHUO 产品等级 → 按月+工段+旧物料汇总（吨）。
 * 过账日=入库批次基准；与生产监控 SAP 入库同工段/物料对齐。
 */
function parseFahuoGradeByProduct(filePath) {
  const wb = XLSX.readFile(filePath);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const data = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true });
  const header = data[0] || [];
  const map = headerIndexMap(header);
  const colDate = pickHeaderIdx(map, ['凭证中的过账日期', '过账日期', '过帐日期']);
  const colStage = pickHeaderIdx(map, ['工段']);
  const colCode = pickHeaderIdx(map, ['旧物料号', '旧物料编号', '物料号', '物料编码']);
  const colQty = pickHeaderIdx(map, ['以录入项单位表示的数量', '数量']);
  const colGrade = pickHeaderIdx(map, ['产品等级']);
  if (colDate < 0 || colStage < 0 || colQty < 0 || colGrade < 0) {
    throw new Error('FAHUO 表头缺少过账日期/工段/数量/产品等级: ' + path.basename(filePath));
  }
  const byProduct = {};
  let rowCount = 0;
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (!row) continue;
    const serial = toExcelSerial(row[colDate]);
    if (!(serial > 0)) continue;
    const month = serialMonth(serial);
    if (!(month >= 1 && month <= 12)) continue;
    const kg = Number(row[colQty]);
    if (!isFinite(kg) || kg === 0) continue;
    const stage = normalizeStage(row[colStage]);
    const code = normalizeMaterialCode(row[colCode]);
    if (!stage || !code) continue;
    const tons = kg / 1000;
    const grade = normProductGradeNum(row[colGrade]);
    if (!byProduct[month]) byProduct[month] = {};
    const pk = stage + '|' + code;
    if (!byProduct[month][pk]) byProduct[month][pk] = emptyGradeCell();
    const cell = byProduct[month][pk];
    cell.tons += tons;
    if (grade > 0) {
      cell.gradedTons += tons;
      cell.byGrade[grade] = (cell.byGrade[grade] || 0) + tons;
      if (isPassGrade(grade)) cell.passTons += tons;
      else cell.failTons += tons;
    } else {
      cell.unknownTons += tons;
    }
    rowCount += 1;
  }
  Object.keys(byProduct).forEach(m => {
    Object.keys(byProduct[m]).forEach(pk => {
      const c = byProduct[m][pk];
      c.tons = round2(c.tons);
      c.gradedTons = round2(c.gradedTons);
      c.passTons = round2(c.passTons);
      c.failTons = round2(c.failTons);
      c.unknownTons = round2(c.unknownTons);
      const rounded = {};
      Object.keys(c.byGrade).forEach(g => { rounded[g] = round2(c.byGrade[g]); });
      c.byGrade = rounded;
      c.passRate = c.gradedTons > 0.00005 ? round2(c.passTons / c.gradedTons * 100) : null;
    });
  });
  return { fileName: path.basename(filePath), filePath, byProduct, rowCount };
}

/** 按工段白名单把 FAHUO 等级明细拆到一部/二部 */
function splitGradeByDeptStages(parsed, stages1, stages2) {
  const set1 = stages1 instanceof Set ? stages1 : new Set(stages1 || []);
  const set2 = stages2 instanceof Set ? stages2 : new Set(stages2 || []);
  const dept1 = {};
  const dept2 = {};
  Object.keys((parsed && parsed.byProduct) || {}).forEach(m => {
    Object.keys(parsed.byProduct[m] || {}).forEach(pk => {
      const stage = String(pk.split('|')[0] || '');
      const in1 = set1.has(stage);
      const in2 = set2.has(stage);
      let target = null;
      if (in1 && !in2) target = dept1;
      else if (in2 && !in1) target = dept2;
      if (!target) return;
      if (!target[m]) target[m] = {};
      target[m][pk] = parsed.byProduct[m][pk];
    });
  });
  return { dept1, dept2, fileName: parsed && parsed.fileName };
}

module.exports = {
  normalizeStage,
  normalizeMaterialCode,
  isIntermediateMaterial,
  findLatestChanliangFile,
  parseChanliangFile,
  splitByDeptStages,
  buildDeptMetrics,
  findLatestFahuoFile,
  parseFahuoGradeByProduct,
  splitGradeByDeptStages,
  isPassGrade,
  round2
};
