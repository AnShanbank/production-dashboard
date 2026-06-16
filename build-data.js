// Build data.js — auto-detect latest files in each folder
const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');

const SRC = '1.数据源';
const CURRENT_MONTH = 6; // Current reporting month

// ============================================================
// Auto-detect latest file matching pattern in folder
// ============================================================
function findLatest(folder, patternOrPrefix) {
  const dir = path.join(SRC, folder);
  if (!fs.existsSync(dir)) {
    console.error(`  [ERROR] Folder not found: ${dir}`);
    return null;
  }
  const files = fs.readdirSync(dir);
  let matches;
  if (typeof patternOrPrefix === 'string') {
    // Prefix match
    matches = files.filter(f => f.startsWith(patternOrPrefix) && f.match(/\.xlsx?$/i));
  } else {
    // Regex match
    matches = files.filter(f => patternOrPrefix.test(f));
  }
  if (matches.length === 0) {
    console.error(`  [ERROR] No matching file in ${dir} (pattern: ${patternOrPrefix})`);
    return null;
  }
  // Sort by modification time, newest first
  matches.sort((a, b) => {
    return fs.statSync(path.join(dir, b)).mtimeMs - fs.statSync(path.join(dir, a)).mtimeMs;
  });
  const found = path.join(dir, matches[0]);
  console.log(`  ${folder}: ${matches[0]}`);
  if (matches.length > 1) {
    console.log(`    (${matches.length} candidates, picked latest)`);
  }
  return found;
}

// ============================================================
// Parse a production file (dept1 or dept2)
// ============================================================
function parseProdFile(filePath) {
  const wb = XLSX.readFile(filePath);
  const result = { loaded: true, fileName: path.basename(filePath) };

  // 1. 生产运营 → monthly + daily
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
        regions.push({
          name: name,
          plan: Math.round((Number(row[1]) || 0) * 100) / 100,
          actual: Math.round((Number(row[2]) || 0) * 100) / 100,
          sap: Math.round((Number(row[3]) || 0) * 100) / 100,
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
    const wsMap = {};
    for (let i = 2; i < data.length; i++) {
      const row = data[i];
      if (!row || !row[0]) continue;
      const wid = String(row[0]).trim();
      if (!wid) continue;
      const zone = String(row[3] || '').trim();
      const reason = String(row[9] || '').trim();
      if (!wsMap[wid]) wsMap[wid] = { planned: 0, actual: 0, deviation: 0, category: String(row[2] || '').trim(), zone: zone, id: wid, reason: '' };
      wsMap[wid].planned += Number(row[4]) || 0;
      wsMap[wid].actual += Number(row[5]) || 0;
      wsMap[wid].deviation += Number(row[6]) || 0;
      // Collect unique reasons
      if (reason && wsMap[wid].reason.indexOf(reason) < 0) {
        wsMap[wid].reason += (wsMap[wid].reason ? '；' : '') + reason;
      }
    }
    const workshops = Object.values(wsMap);
    workshops.forEach(w => {
      w.planned = Math.round(w.planned * 100) / 100;
      w.actual = Math.round(w.actual * 100) / 100;
      w.deviation = Math.round(w.deviation * 100) / 100;
      w.deviationRate = w.planned > 0 ? Math.round(w.deviation / w.planned * 1000) / 10 : 0;
    });
    if (workshops.length > 0) result.workshops = workshops;
  }

  // Compute regions from workshops only if not already parsed from Excel
  if (result.workshops && (!result.regions || result.regions.length === 0)) {
    const regionMap = {};
    result.workshops.forEach(w => {
      const r = w.category;
      if (!r) return;
      if (!regionMap[r]) regionMap[r] = { name: r, plan: 0, actual: 0 };
      regionMap[r].plan += w.planned;
      regionMap[r].actual += w.actual;
    });
    result.regions = Object.values(regionMap).map(r => ({
      name: r.name, plan: Math.round(r.plan * 100) / 100,
      actual: Math.round(r.actual * 100) / 100,
      sap: Math.round(r.actual * 100) / 100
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

  // 4. 月度生产计划 → monthlyPlan
  const planSheet = wb.SheetNames.find(s => s === '月度生产计划');
  if (planSheet) {
    const data = XLSX.utils.sheet_to_json(wb.Sheets[planSheet], { header: 1, defval: null });
    const plans = [];
    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      if (!row || !row[0]) continue;
      const code = String(row[0]).trim();
      if (!code) continue;
      const mp = Number(row[4]) || 0;
      if (mp <= 0) continue;
      const daily = [];
      const startCol = 8;
      for (let j = startCol; j < Math.min(row.length, startCol + 31); j++) daily.push(Number(row[j]) || 0);
      plans.push({
        code: code,
        workshop: String(row[1] || '').trim(),
        area: String(row[2] || '').trim(),
        category: String(row[3] || '').trim(),
        monthPlan: mp,
        decomposed: Number(row[5]) || 0,
        completed: Number(row[7]) || 0,
        daily: daily
      });
    }
    if (plans.length > 0) result.monthlyPlan = plans;
  }

  // 5. ZPPR013 → inventory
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

  result.dataDate = '2026-05-20';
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
  return result;
}

// ============================================================
// Parse SC efficiency file
// ============================================================
function parseSCFile(filePath) {
  const wb = XLSX.readFile(filePath);
  const result = { loaded: true, fileName: path.basename(filePath) };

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

  const monthSheets = ['1月看板','2月看板','3月看板','4月看板','5月看板','6月看板',
    '7月看板','8月看板','9月看板','10月看板','11月看板','12月看板'];

  const allMonths = [];

  for (let mi = 0; mi < monthSheets.length; mi++) {
    const sheetName = monthSheets[mi];
    const monthNum = mi + 1;
    // Prefer 2026 version (with trailing dot) over 2025 version
    let sheet = wb.SheetNames.find(s => s === sheetName + '.');
    if (!sheet) sheet = wb.SheetNames.find(s => s === sheetName);
    if (!sheet) continue;

    const data = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: null });
    if (!data || data.length < 2) continue;

    // Determine number of daily data columns from row 0 date headers
    const daysInMonth = new Date(2026, monthNum, 0).getDate(); // 28-31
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

      if (monthlySum <= 0 && daily.every(d => d === 0)) continue;

      // Aggregate: if key already exists (e.g., 内贸+外贸), add to it
      if (metricRows[key]) {
        metricRows[key].monthly += monthlySum;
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
        metricRows[key] = { unit, monthly: Math.round(monthlySum * 100) / 100, weeks, daily };
      }
    }

    // Build metrics object
    const metrics = {};
    for (const [k, v] of Object.entries(metricRows)) {
      // Round weekly values
      v.weeks = v.weeks.map(w => Math.round(w * 100) / 100);
      metrics[k] = { unit: v.unit, monthly: v.monthly, plan: 0, rate: 0, weeks: v.weeks };
    }

    if (Object.keys(metrics).length > 0) {
      allMonths.push({ month: monthNum, metrics });
    }
  }

  // Now read plan/rate data from 对比 sheet (has 月计划 and 完成率)
  const compSheet = wb.SheetNames.find(s => s === '对比');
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
        // Determine month: sections are in reverse chronological order
        // First section = current month, second = previous month, etc.
        if (currentSectionMonth === null) currentSectionMonth = CURRENT_MONTH;
        else currentSectionMonth--;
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
          monthEntry.metrics[key].plan = plan;
          monthEntry.metrics[key].rate = rate;
        }
      }
    }
  }

  // Sort months
  allMonths.sort((a, b) => a.month - b.month);

  // Set current month reference
  const cur = allMonths.find(m => m.month === CURRENT_MONTH);
  result.allMonths = allMonths;
  result.current = cur || (allMonths.length > 0 ? allMonths[allMonths.length - 1] : { month: CURRENT_MONTH, metrics: {} });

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
// MAIN
// ============================================================
console.log('=== 自动识别最新数据文件 ===\n');

const dept1File = findLatest('制造一部', '生产中心运营看板');
const dept2File = findLatest('制造二部', '生产中心运营看板-制造二部');
const invFile    = findLatest('制造一部', '26年库存报表');
const scFile     = findLatest('物流', '事业部供应链各环节效率数据月看板');
const planFile   = findLatest('生产计划', /生产计划/);

if (!dept1File || !dept2File || !invFile || !scFile || !planFile) {
  console.error('\n[ABORT] Some files not found. Check folders above.');
  process.exit(1);
}

console.log('');

const dept1  = parseProdFile(dept1File);
const dept2  = parseProdFile(dept2File);
const inv    = parseInvFile(invFile);
const sc     = parseSCFile(scFile);
const plan6  = parsePlanFile(planFile, CURRENT_MONTH);

// Build INITIAL_DATA
const initData = { dept1, dept2, inv, sc, plan6, _builtAt: new Date().toISOString() };

// Generate data.js
const ts = new Date().toISOString().split('T')[0];
const output = `// 供应链生产预警系统 — 数据文件
// 更新方式：在应用中导入 Excel 数据后，点击"导出"下载新版本
//           用下载的文件替换仓库中的此文件，然后 git commit + push 即可
// Generated: ${ts}
window.INITIAL_DATA = ${JSON.stringify(initData, null, 2)};
`;

fs.writeFileSync('data.js', output, 'utf-8');
console.log('\ndata.js written successfully (' + (output.length / 1024).toFixed(1) + ' KB)');

// Update cache buster in production-assistant.html
const htmlPath = 'production-assistant.html';
let html = fs.readFileSync(htmlPath, 'utf-8');
html = html.replace(/data\.js\?v=[^"]+/g, 'data.js?v=' + ts);
fs.writeFileSync(htmlPath, html, 'utf-8');
console.log('Updated cache buster in production-assistant.html to v=' + ts);

// Quick summary
console.log('\n=== Data Summary ===');
console.log('制造一部 5月产量:', dept1.monthly[4].dye, '吨');
console.log('制造二部 5月产量:', dept2.monthly[4].dye, '吨');
console.log('制造一部 工段数:', dept1.workshops.length);
console.log('制造二部 工段数:', dept2.workshops.length);
console.log('库存报表 产品数:', inv.products.length);
console.log('供应链 当月指标数:', Object.keys(sc.current.metrics).length);
