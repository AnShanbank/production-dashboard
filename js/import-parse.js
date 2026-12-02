// ============================================================
// EXCEL IMPORT
// Unified file processing dispatcher
function processPlanFile(file, target) {
  alert('生产计划已并入手动版生产运营看板导入，不再单独导入。');
  return;
  var reader = new FileReader();
  reader.onload = function(e) {
    try {
      var wb = XLSX.read(e.target.result, {type: 'array'});
      var targetStore = target === 'dept1' ? store.dept1 : store.dept2;
      var deptName = target === 'dept1' ? '制造一部' : '制造二部';
      var planSheet = getPlanSheetName(wb);
      if (!planSheet) throw new Error('未找到可见的生产计划 sheet');
      var planMonth = planPeriod.month;
      var planRows = XLSX.utils.sheet_to_json(wb.Sheets[planSheet], {header: 1, defval: null});
      var newPlans = parseMonthlyPlanRows(planRows, planMonth);
      var jdSheet = wb.SheetNames.find(function(s){ return s === '生产进度表'; });
      if (jdSheet) {
        var progressRows = XLSX.utils.sheet_to_json(wb.Sheets[jdSheet], {header: 1, defval: null});
        newPlans = applyProgressRowsToPlans(newPlans, parseProgressPlanRows(progressRows));
      }
      if (!newPlans.length) throw new Error('未读取到有效的月度生产计划数据');
      targetStore.monthlyPlan = upsertMonthlyPlans(targetStore.monthlyPlan || [], newPlans, planMonth);
      targetStore.planFileName = file.name + '（' + planPeriod.label + '）';
      targetStore.planMonthImported = planMonth;
      delete targetStore._empty;
      enrichDeptWorkshopDetails(targetStore);
      saveStore({ publish: true }); showView(activeView); updateSavedBadge();
      alert(deptName + '生产计划导入成功！\n归属月份：' + planPeriod.label + '\n计划条数：' + newPlans.length + ' 条\n历史月份已保留，仅替换当前导入月份的数据。');
    } catch(err) {
      alert('生产计划导入失败: ' + err.message);
      console.error(err);
    }
  };
  reader.readAsArrayBuffer(file);
}
function detectProdDataMonthFromParsed(parsed){
  var daily = (parsed && parsed.daily) || [];
  for (var i = daily.length - 1; i >= 0; i--) {
    var row = daily[i] || {};
    if(Math.abs(Number(row.sapIn) || 0) <= 0 && Math.abs(Number(row.actualIn) || 0) <= 0 && Math.abs(Number(row.planIn) || 0) <= 0) continue;
    var mon = serialToMonth(row.date);
    if(mon >= 1 && mon <= 12) return mon;
  }
  var monthly = (parsed && parsed.monthly) || [];
  for (var j = monthly.length - 1; j >= 0; j--) {
    var item = monthly[j] || {};
    var mon2 = Number(item.month) || (j + 1);
    if(Math.abs(Number(item.dye) || 0) > 0 || Math.abs(Number(item.actual) || 0) > 0 || Math.abs(Number(item.mix) || 0) > 0 || Math.abs(Number(item.powder) || 0) > 0) return mon2;
  }
  return currentMonth;
}
/**
 * 月度生产计划归属月：与 build-data.js inferPlanMonthFromWorkbook 对齐。
 * 优先文件名 MMDD（如 …1018 → 10月）；勿用「生产运营」末条有数日——二部手工表日列常停在上月/更早。
 */
function inferPlanMonthFromWorkbook(wb, planSheetName, fileName){
  var fromFile = typeof parseMonthFromFileName === 'function' ? parseMonthFromFileName(fileName) : null;
  if (fromFile) return fromFile;
  var names = (wb && wb.SheetNames) || [];
  for (var i = 0; i < names.length; i++) {
    var fromSheet = typeof parseMonthFromText === 'function' ? parseMonthFromText(names[i]) : null;
    if (fromSheet) return fromSheet;
  }
  var progressSheet = names.find(function(s){ return s === '生产进度表'; });
  if (progressSheet) {
    var progressRows = XLSX.utils.sheet_to_json(wb.Sheets[progressSheet], { header: 1, defval: null, raw: true });
    var maxScan = Math.min((progressRows || []).length, 3);
    for (var ri = 0; ri < maxScan; ri++) {
      var row = progressRows[ri] || [];
      for (var ci = 0; ci < Math.min(row.length, 8); ci++) {
        var fromCell = typeof parseMonthFromText === 'function' ? parseMonthFromText(row[ci]) : null;
        if (fromCell) return fromCell;
      }
    }
  }
  if (planSheetName) {
    var planRows = XLSX.utils.sheet_to_json(wb.Sheets[planSheetName], { header: 1, defval: null, raw: true });
    var maxPlan = Math.min((planRows || []).length, 12);
    for (var pri = 0; pri < maxPlan; pri++) {
      var prow = planRows[pri] || [];
      for (var pci = 0; pci < Math.min(prow.length, 40); pci++) {
        var fromPlan = typeof parseMonthFromText === 'function' ? parseMonthFromText(prow[pci]) : null;
        if (fromPlan) return fromPlan;
      }
    }
  }
  return null;
}
function parseProdWorkbookData(wb, importMode, fileName){
  var parsed = buildEmptyDeptData();
  function computeRawDailyMap(workbook) {
    var dailyMap = {};
    function addToMap(date, key, qty) {
      if (typeof date !== 'number' || date < 40000 || date > 60000) return;
      if (!dailyMap[date]) dailyMap[date] = { sapIn: 0, ship: 0 };
      dailyMap[date][key] += qty;
    }
    var clName = (typeof resolveDailySheetName === 'function')
      ? resolveDailySheetName(workbook.SheetNames, '产量')
      : workbook.SheetNames.find(function(s) { return /产量/.test(String(s||'')) && /日更/.test(String(s||'')); });
    if (clName) {
      var clData = XLSX.utils.sheet_to_json(workbook.Sheets[clName], { header: 1, defval: null });
      for (var r = 1; r < clData.length; r++) {
        var row = clData[r];
        if (!row || !row[1]) continue;
        addToMap(row[1], 'sapIn', Number(row[5]) || 0);
      }
    }
    var fhName = (typeof resolveDailySheetName === 'function')
      ? resolveDailySheetName(workbook.SheetNames, '发货')
      : workbook.SheetNames.find(function(s) { return /发货/.test(String(s||'')) && /日更/.test(String(s||'')); });
    if (fhName) {
      var fhData = XLSX.utils.sheet_to_json(workbook.Sheets[fhName], { header: 1, defval: null });
      for (var r2 = 1; r2 < fhData.length; r2++) {
        var row2 = fhData[r2];
        if (!row2 || !row2[1]) continue;
        addToMap(row2[1], 'ship', Number(row2[6]) || 0);
      }
    }
    return dailyMap;
  }
  var rawDailyMap = computeRawDailyMap(wb);
  var prodSheet = wb.SheetNames.find(function(s){ return s === '生产运营'; });
  if (prodSheet) {
    var data = XLSX.utils.sheet_to_json(wb.Sheets[prodSheet], {header: 1, defval: null});
    var newMonthly = buildEmptyMonthly();
    for (var i = 0; i < data.length; i++) {
      var row = data[i];
      if (row && row[0] && typeof row[0] === 'number' && row[0] >= 1 && row[0] <= 12) {
        var mi = row[0] - 1;
        newMonthly[mi].dye = Number(row[1]) || 0;
        newMonthly[mi].mix = Number(row[2]) || 0;
        newMonthly[mi].powder = Number(row[3]) || 0;
        newMonthly[mi].logistics = Number(row[4]) || 0;
        newMonthly[mi].sales = Number(row[5]) || 0;
      }
    }
    var newDaily = [];
    for (var i2 = 0; i2 < data.length; i2++) {
      var row3 = data[i2];
      if (row3 && row3[0] && typeof row3[0] === 'number' && row3[0] > 46000 && row3[0] < 47000) {
        var sapIn = Number(row3[2]) || 0;
        var ship = Number(row3[9]) || 0;
        if (importMode === 'raw') {
          var rawRow = rawDailyMap[row3[0]] || { sapIn: 0, ship: 0 };
          sapIn = Math.round((Number(rawRow.sapIn) || 0) / 10) / 100;
          ship = Math.round((Number(rawRow.ship) || 0) / 10) / 100;
        }
        newDaily.push({
          date: row3[0],
          sapIn: sapIn,
          actualIn: Number(row3[3]) || 0,
          planIn: Number(row3[4]) || 0,
          ship: ship,
          cumActual: Number(row3[6]) || 0,
          cumPlan: Number(row3[7]) || 0,
          diff: Number(row3[8]) || 0
        });
      }
    }
    var dyeActual = {};
    var dyeSap = {};
    var dyeShip = {};
    newDaily.forEach(function(d){
      var mon = serialToMonth(d.date);
      if(mon < 1 || mon > 12) return;
      dyeActual[mon] = (dyeActual[mon] || 0) + (d.actualIn || 0);
      if(importMode === 'raw'){
        dyeSap[mon] = (dyeSap[mon] || 0) + (d.sapIn || 0);
        dyeShip[mon] = (dyeShip[mon] || 0) + (d.ship || 0);
      }
    });
    for (var mi2 = 0; mi2 < 12; mi2++) {
      newMonthly[mi2].actual = round2(dyeActual[mi2 + 1] || 0);
      if(importMode === 'raw'){
        newMonthly[mi2].dye = round2(dyeSap[mi2 + 1] || 0);
        newMonthly[mi2].logistics = round2(dyeShip[mi2 + 1] || 0);
        newMonthly[mi2].sales = round2(dyeShip[mi2 + 1] || 0);
      }
    }
    var regions = [];
    var regionStart = -1;
    for (var pr = 0; pr < data.length; pr++) {
      var prodRow = data[pr];
      if (prodRow && String(prodRow[0] || '').trim() === '区域') { regionStart = pr; break; }
    }
    if (regionStart >= 0) {
      for (var pr2 = regionStart + 1; pr2 < data.length; pr2++) {
        var regionRow = data[pr2];
        if (!regionRow || !regionRow[0]) break;
        var regionName = String(regionRow[0] || '').trim();
        if (!regionName || regionName.indexOf('区') < 0) break;
        if (regionName.indexOf('合计') >= 0) continue;
        var regionPlan = round2(Number(regionRow[1]) || 0);
        var regionActual = round2(Number(regionRow[2]) || 0);
        var regionSap = round2(Number(regionRow[3]) || 0);
        // 跳过全 0 占位行（制造二部 Excel 模板里的 A/B/C 区）
        if (regionPlan === 0 && regionActual === 0 && regionSap === 0) continue;
        regions.push({
          name: regionName,
          plan: regionPlan,
          actual: regionActual,
          sap: regionSap,
          diff: round2(Number(regionRow[4]) || 0),
          reason: String(regionRow[5] || '').trim()
        });
      }
    }
    parsed.monthly = newMonthly;
    parsed.daily = newDaily;
    parsed.regions = regions;
  }
  var jdSheet = wb.SheetNames.find(function(s){ return s === '生产进度表'; });
  if (jdSheet) {
    var progressData = XLSX.utils.sheet_to_json(wb.Sheets[jdSheet], {header: 1, defval: null});
    function normHead(v){
      return String(v == null ? '' : v).replace(/\s+/g,'').toLowerCase().replace(/[（）()\[\]【】]/g,'');
    }
    function detectHeaderRowIdx(){
      var bestIdx = 1, bestScore = -1;
      var maxScan = Math.min(progressData.length, 12);
      for (var ri = 0; ri < maxScan; ri++) {
        var row = progressData[ri] || [];
        var s = row.map(normHead).join('|');
        var score = 0;
        if (s.indexOf('工段') >= 0) score += 3;
        if (s.indexOf('计划') >= 0) score += 2;
        if (s.indexOf('入库') >= 0) score += 2;
        if (s.indexOf('sap') >= 0) score += 1;
        if (s.indexOf('原因') >= 0 || s.indexOf('备注') >= 0) score += 1;
        if (score > bestScore) { bestScore = score; bestIdx = ri; }
      }
      return bestIdx;
    }
    var headerRowIdx = detectHeaderRowIdx();
    var header = progressData[headerRowIdx] || [];
    function findCol(keys, fallback){
      var ks = keys.map(function(x){ return normHead(x); });
      for(var ci=0; ci<header.length; ci++){
        var t = header[ci];
        if(t == null) continue;
        var s = normHead(t);
        if(!s) continue;
        var ok = true;
        for(var k=0; k<ks.length; k++){
          if(s.indexOf(ks[k]) < 0){ ok=false; break; }
        }
        if(ok) return ci;
      }
      return fallback;
    }
    var colWorkshop = findCol(['工段'], -1);
    if (colWorkshop < 0) colWorkshop = 0;
    var colProduct = findCol(['产品'], -1);
    if (colProduct < 0) colProduct = findCol(['物料'], 1);
    var colCategory = findCol(['类别'], -1);
    if (colCategory < 0) colCategory = findCol(['系列'], -1);
    if (colCategory < 0) colCategory = findCol(['分类'], -1);
    if (colCategory < 0) colCategory = findCol(['大类'], -1);
    var colZone = findCol(['部门'], -1);
    if (colZone < 0) colZone = findCol(['区域'], -1);
    if (colZone < 0) colZone = findCol(['车间'], -1);
    if (colZone < 0) colZone = 3;
    var colPlanned = findCol(['计划'], -1);
    if (colPlanned < 0) colPlanned = 4;
    var colOaActual = findCol(['实际','入库'], -1);
    if (colOaActual < 0) colOaActual = findCol(['实际入库'], 5);
    // SAP 列：支持多种表头变体，避免漏识别
    function findSapCol(){
      var variants = [
        ['sap','入库'],
        ['sap入库'],
        ['sap'],
        ['过账量'],
        ['过账'],
        ['sap完成'],
        ['sap实际'],
        ['入库sap']
      ];
      for (var vi = 0; vi < variants.length; vi++) {
        var hit = findCol(variants[vi], -1);
        if (hit >= 0) return hit;
      }
      // 单列表头精确包含
      for (var ci = 0; ci < header.length; ci++) {
        var s = normHead(header[ci]);
        if (!s) continue;
        if (s === 'sap' || s.indexOf('sap入库') >= 0 || s.indexOf('入库sap') >= 0) return ci;
        if (s.indexOf('过账') >= 0 && s.indexOf('量') >= 0) return ci;
      }
      return -1;
    }
    var colSap = findSapCol();
    try {
      console.debug('[SAP列识别]', {
        sheet: jdSheet,
        headerRow: headerRowIdx,
        sapColumn: colSap,
        header: colSap >= 0 ? header[colSap] : null,
        allHeaders: header
      });
    } catch (eSapLog) {}
    var colDeviation = findCol(['偏差'], -1);
    if (colDeviation < 0) colDeviation = 6;
    var colReason = findCol(['异常','原因'], -1);
    if (colReason < 0) colReason = findCol(['偏差','原因'], -1);
    if (colReason < 0) colReason = findCol(['原因'], -1);
    if (colReason < 0) colReason = findCol(['备注'], -1);
    var wsMap = {};
    for (var i3 = headerRowIdx + 1; i3 < progressData.length; i3++) {
      var row4 = progressData[i3];
      if (!row4) continue;
      var widRaw = row4[colWorkshop];
      if (widRaw == null || String(widRaw).trim() === '') continue;
      var wid = String(widRaw).trim().replace(/工段/g,'').trim();
      var zone = String(row4[colZone] || '').trim();
      var cat = colCategory >= 0 ? String(row4[colCategory] || '').trim() : '';
      var product = String(row4[colProduct] || '').trim();
      var planned = Number(row4[colPlanned]) || 0;
      var oaActual = Number(row4[colOaActual]) || 0;
      var sapActual = colSap >= 0 ? (Number(row4[colSap]) || 0) : 0;
      var deviation = Number(row4[colDeviation]);
      if(isNaN(deviation)) deviation = preferSapValue(sapActual, oaActual) - planned;
      var reason = colReason >= 0 ? String(row4[colReason] || '').trim() : '';
      if (!wsMap[wid]) {
        wsMap[wid] = {
          planned: 0,
          actual: 0,
          sap: 0,
          deviation: 0,
          category: cat,
          categories: [],
          details: [],
          products: [],
          zone: zone,
          id: wid,
          reason: '',
          _catMap: {}
        };
      }
      var w = wsMap[wid];
      w.zone = w.zone || zone;
      if (cat && w.categories.indexOf(cat) < 0) w.categories.push(cat);
      if (!w.category && cat) w.category = cat;
      w.planned += planned;
      w.actual += oaActual;
      w.sap += sapActual;
      w.deviation += deviation;
      if (cat) {
        if (!w._catMap[cat]) w._catMap[cat] = { category: cat, planned: 0, actual: 0, sap: 0, deviation: 0 };
        w._catMap[cat].planned += planned;
        w._catMap[cat].actual += oaActual;
        w._catMap[cat].sap += sapActual;
        w._catMap[cat].deviation += deviation;
      }
      if (product || cat) {
        w.products.push({
          code: product || '',
          category: cat,
          planned: round2(planned),
          actual: round2(oaActual),
          sap: round2(sapActual),
          deviation: round2(deviation)
        });
      }
      if (reason && w.reason.indexOf(reason) < 0) {
        w.reason += (w.reason ? '；' : '') + reason;
      }
    }
    parsed.workshops = Object.values(wsMap).map(function(w) {
      w.details = Object.values(w._catMap || {}).map(function(d){
        d.planned = round2(d.planned);
        d.actual = round2(d.actual);
        d.sap = round2(d.sap);
        d.deviation = round2(d.deviation);
        return d;
      }).filter(hasWorkshopBreakdownValue).sort(function(a,b){ return (b.planned||0) - (a.planned||0); });
      delete w._catMap;
      if (w.products && w.products.length > 0) {
        var keepProduct = typeof keepWorkshopProductRow === 'function' ? keepWorkshopProductRow : hasWorkshopBreakdownValue;
        w.products = w.products.filter(keepProduct).sort(function(a,b){ return (b.planned||0) - (a.planned||0); });
      }
      w.planned = round2(w.planned);
      w.actual = round2(w.actual);
      w.sap = round2(w.sap);
      w.deviation = round2(w.deviation);
      var used = preferSapValue(w.sap, w.actual);
      w.deviation = round2(used - w.planned);
      w.deviationRate = w.planned > 0 ? round2(w.deviation / w.planned * 100) : 0;
      if (w.details && w.details.length > 0) {
        w.categories = w.details.map(function(d){ return d.category; }).filter(Boolean);
        if (!w.category) w.category = w.categories[0] || '';
      } else if (w.products && w.products.length > 0) {
        w.categories = Array.from(new Set(w.products.map(function(p){ return p.category; }).filter(Boolean)));
        if (!w.category) w.category = w.categories[0] || '';
      }
      return w;
    });
  }
  var effSheet = wb.SheetNames.find(function(s){ return s === '预期人效'; });
  if (effSheet) {
    var effData = XLSX.utils.sheet_to_json(wb.Sheets[effSheet], {header: 1, defval: null});
    var eff = { yearlyTarget: 18.26, cumulativeActual: 0, monthly: [] };
    if (effData[0]) eff.yearlyTarget = Number(effData[0][1]) || eff.yearlyTarget;
    if (effData[1]) eff.cumulativeActual = Number(effData[1][3]) || eff.cumulativeActual;
    for (var eIdx = 4; eIdx < Math.min(effData.length, 16); eIdx++) {
      var effRow = effData[eIdx];
      if (!effRow || !effRow[0]) continue;
      var mth = parseInt(String(effRow[0]).replace(/[^0-9]/g, ''));
      if (!mth || mth < 1 || mth > 12) continue;
      eff.monthly.push({ month: mth, headcount: Number(effRow[1]) || 0, target: Number(effRow[2]) || 1.52, output: Number(effRow[4]) || 0, actual: Number(effRow[6]) || 0 });
    }
    parsed.efficiency = eff;
  }
  var planSheet = getPlanSheetName(wb);
  if (planSheet) {
    var planRows = XLSX.utils.sheet_to_json(wb.Sheets[planSheet], {header: 1, defval: null});
    // 手工/auto 看板：文件名日期优先；生产运营末条常滞后，不能决定计划归属月
    var planMonth = inferPlanMonthFromWorkbook(wb, planSheet, fileName)
      || detectProdDataMonthFromParsed(parsed);
    var newPlans = parseMonthlyPlanRows(planRows, planMonth);
    if (jdSheet) {
      var progressRows = XLSX.utils.sheet_to_json(wb.Sheets[jdSheet], {header: 1, defval: null});
      newPlans = applyProgressRowsToPlans(newPlans, parseProgressPlanRows(progressRows));
    }
    if (newPlans.length > 0) {
      parsed.monthlyPlan = upsertMonthlyPlans([], newPlans, planMonth);
      parsed.planMonthImported = planMonth;
    }
  }
  var invSheet = wb.SheetNames.find(function(s){ return s && s.indexOf('ZPPR013') >= 0; });
  if (invSheet) {
    var invData = XLSX.utils.sheet_to_json(wb.Sheets[invSheet], {header: 1, defval: null});
    var newInv = [];
    var seen = {};
    for (var invIdx = 1; invIdx < invData.length; invIdx++) {
      var invRow = invData[invIdx];
      if (!invRow || !invRow[0]) continue;
      var code = String(invRow[0]).trim();
      if (!code || seen[code]) continue;
      var stock = Number(invRow[22]) || 0;
      if (stock > 0) {
        seen[code] = true;
        newInv.push({ code: code, stock: stock, change: 0, daily: 0 });
      }
    }
    if (newInv.length > 0) parsed.inventory = newInv;
  }
  // 产品月度入库明细（系列/品名 × 1-12月 SAP 入库）
  var seriesSheet = wb.SheetNames.find(function(s){ return s === '产品月度入库明细'; });
  if (seriesSheet) {
    var seriesRows = XLSX.utils.sheet_to_json(wb.Sheets[seriesSheet], {header: 1, defval: null});
    var seriesInbound = [];
    for (var si = 1; si < seriesRows.length; si++) {
      var srow = seriesRows[si];
      if (!srow || srow[0] == null || String(srow[0]).trim() === '') continue;
      var seriesName = String(srow[0]).trim();
      if (!seriesName || seriesName.indexOf('汇总') >= 0 || seriesName.indexOf('合计') >= 0) continue;
      var months = [];
      for (var sm = 1; sm <= 12; sm++) months.push(round2(Number(srow[sm]) || 0));
      var total = round2(Number(srow[13]) || months.reduce(function(a,b){ return a + b; }, 0));
      if (Math.abs(total) < 0.0001 && months.every(function(v){ return Math.abs(v) < 0.0001; })) continue;
      seriesInbound.push({ series: seriesName, months: months, total: total });
    }
    if (seriesInbound.length) parsed.seriesInbound = seriesInbound;
  }
  parsed.loaded = true;
  delete parsed._empty;
  return parsed;
}
function applyParsedProdData(targetStore, parsed, fileName, options){
  if(!targetStore || !parsed) return;
  options = options || {};
  var sourceType = options.sourceType || 'both'; // actual | plan | both
  var nowIso = new Date().toISOString();
  var applyActual = sourceType === 'actual' || sourceType === 'both';
  var applyPlan = sourceType === 'plan' || sourceType === 'both';

  if(applyActual){
    // 有有效 SAP 业务值时必须覆盖；不能只看数组是否存在
    var incomingHasDye = hasMeaningfulRows(parsed.monthly, ['dye']);
    var incomingHasSapIn = hasMeaningfulRows(parsed.daily, ['sapIn']);
    var incomingHasWsSap = hasMeaningfulRows(parsed.workshops, ['sap']);
    if((parsed.monthly || []).length){
      if(incomingHasDye || !hasMeaningfulRows(targetStore.monthly, ['dye'])){
        targetStore.monthly = cloneData(parsed.monthly);
      } else {
        // 保留已有 dye，但允许回填其它月度字段中的空值（不覆盖 dye）
        targetStore.monthly = (targetStore.monthly || []).map(function(item, idx){
          var next = Object.assign({}, item);
          var inc = (parsed.monthly || [])[idx] || {};
          ['mix','powder','logistics','sales'].forEach(function(k){
            if(Math.abs(Number(next[k]) || 0) <= 0 && Math.abs(Number(inc[k]) || 0) > 0) next[k] = Number(inc[k]) || 0;
          });
          if(Math.abs(Number(next.actual) || 0) <= 0 && Math.abs(Number(inc.actual) || 0) > 0) next.actual = Number(inc.actual) || 0;
          return next;
        });
      }
    } else if(!targetStore.monthly) targetStore.monthly = buildEmptyMonthly();
    if((parsed.daily || []).length || sourceType === 'actual'){
      if(incomingHasSapIn || sourceType === 'actual' || !hasMeaningfulRows(targetStore.daily, ['sapIn'])){
        targetStore.daily = cloneData(parsed.daily || []);
      }
    }
    if((parsed.workshops || []).length || sourceType === 'actual'){
      if(incomingHasWsSap || sourceType === 'actual' || !hasMeaningfulRows(targetStore.workshops, ['sap'])){
        targetStore.workshops = cloneData(parsed.workshops || []);
      }
    }
    if((parsed.regions || []).length || sourceType === 'actual') targetStore.regions = cloneData(parsed.regions || []);
    if(parsed.efficiency) targetStore.efficiency = cloneData(parsed.efficiency);
    if((parsed.inventory || []).length) targetStore.inventory = cloneData(parsed.inventory);
    if((parsed.seriesInbound || []).length) targetStore.seriesInbound = cloneData(parsed.seriesInbound);
    targetStore.fileName = fileName;
    targetStore.actualSourceFileName = fileName;
    targetStore.actualSourceUpdatedAt = nowIso;
    // 日表实际入库为空时，用进度表工段 OA 回填当月 monthly.actual（与 build-data 一致）
    try {
      var wsOaFill = (targetStore.workshops || []).reduce(function(s, w){ return s + (Number(w && w.actual) || 0); }, 0);
      if (wsOaFill > 0.0001 && (targetStore.monthly || []).length) {
        var fillMon = 0;
        (targetStore.daily || []).forEach(function(d){
          if ((Number(d.sapIn) || 0) <= 0 && (Number(d.actualIn) || 0) <= 0) return;
          var mon = (typeof serialToMonth === 'function') ? serialToMonth(d.date) : 0;
          if (mon >= 1 && mon <= 12) fillMon = mon;
        });
        if (!fillMon) fillMon = (typeof currentMonth === 'number' && currentMonth) ? currentMonth : (new Date().getMonth() + 1);
        var mRow = targetStore.monthly[fillMon - 1];
        if (mRow && !(Number(mRow.actual) > 0.0001)) {
          mRow.actual = Math.round(wsOaFill * 100) / 100;
        }
      }
    } catch (eFillOa) {}
    try {
      var dyeSum = (targetStore.monthly || []).reduce(function(s, m){ return s + (Number(m && m.dye) || 0); }, 0);
      var sapInSum = (targetStore.daily || []).reduce(function(s, d){ return s + (Number(d && d.sapIn) || 0); }, 0);
      var wsSapSum = (targetStore.workshops || []).reduce(function(s, w){ return s + (Number(w && w.sap) || 0); }, 0);
      console.debug('[SAP写入store]', {
        file: fileName,
        sourceType: sourceType,
        monthlyDyeSum: Math.round(dyeSum * 100) / 100,
        dailySapInSum: Math.round(sapInSum * 100) / 100,
        workshopsSapSum: Math.round(wsSapSum * 100) / 100
      });
    } catch (eSapStore) {}
  }

  // 计划：手工优先。auto 实际导入时，若已有手工计划来源则不覆盖 monthlyPlan
  var hasIncomingPlan = (parsed.monthlyPlan || []).length > 0;
  var hasManualPlanSource = !!(targetStore.planSourceFileName || (targetStore.planFileName && String(targetStore.planFileName).indexOf('手工') >= 0) || targetStore.manualSupplementFileName);
  if(hasIncomingPlan && (applyPlan || (applyActual && !hasManualPlanSource))){
    var mergeFn = (typeof mergeMonthlyPlanHistory === 'function')
      ? mergeMonthlyPlanHistory
      : (typeof replaceMonthlyPlansByMonths === 'function' ? replaceMonthlyPlansByMonths : null);
    targetStore.monthlyPlan = mergeFn
      ? mergeFn(targetStore.monthlyPlan || [], parsed.monthlyPlan || [])
      : cloneData(parsed.monthlyPlan || []);
    if(parsed.planMonthImported) targetStore.planMonthImported = parsed.planMonthImported;
    if(applyPlan){
      targetStore.planSourceFileName = fileName;
      targetStore.planSourceUpdatedAt = nowIso;
      targetStore.planFileName = fileName + '（手工补充）';
    }
  }

  targetStore.loaded = true;
  delete targetStore._empty;
  normalizeDeptMonthlyPlans(targetStore);
  enrichDeptWorkshopDetails(targetStore);
  applyDeptExceptionOverrides(targetStore);
}
function processProdExceptionFile(file, target) {
  var reader = new FileReader();
  reader.onload = function(e) {
    try {
      if (isAutoLikeFileName(file && file.name)) {
        throw new Error('手工补充（OA+异常）入口仅允许上传手动版生产运营看板，不能上传 auto 文件');
      }
      var wb = XLSX.read(e.target.result, {type: 'array'});
      var targetStore = target === 'dept1' ? store.dept1 : store.dept2;
      var deptName = target === 'dept1' ? '制造一部' : '制造二部';
      var importMode = (store.settings && store.settings.prodImportMode) ? store.settings.prodImportMode : 'summary';
      var parsed = { overrides:{}, nonEmptyReasonCount:0, matchedWorkshopCount:0 };
      try {
        parsed = parseWorkshopReasonOverridesFromWorkbook(wb);
      } catch(reasonErr) {
        console.warn('未读取到异常原因列，继续仅补充 OA/工段数据:', reasonErr);
      }
      var parsedDept = parseProdWorkbookData(wb, importMode, file && file.name);
      var overrides = parsed.overrides || {};
      var overrideKeys = Object.keys(overrides);
      // 手工版即使没有完整生产进度表，也必须读取月度生产计划
      var hasPlanOnly = (parsedDept.monthlyPlan || []).length > 0;
      var hasSupplementData = (parsedDept.workshops || []).length > 0 || (parsedDept.daily || []).length > 0 || hasPlanOnly;
      if (!hasSupplementData && !parsed.nonEmptyReasonCount) {
        throw new Error('未识别到可补充的 OA/工段/月度计划数据，也未识别到异常备注');
      }
      var gateMonth = typeof resolveManualSupplementGateMonth === 'function'
        ? resolveManualSupplementGateMonth(targetStore)
        : ((new Date()).getMonth() + 1);
      var manualMonth = typeof resolveManualSupplementMonth === 'function'
        ? resolveManualSupplementMonth(parsedDept, file && file.name)
        : (parsedDept.planMonthImported || 0);
      var staleManual = typeof isStaleManualDeptSupplement === 'function'
        && isStaleManualDeptSupplement(parsedDept, file && file.name, gateMonth);
      var skippedStale = false;
      if (staleManual) {
        // 与 build-data 一致：上月手工表只可挂异常备注，不得覆盖当月 OA/计划
        skippedStale = true;
      } else if (!targetStore.loaded || targetStore._empty) {
        applyParsedProdData(targetStore, parsedDept, file.name, { sourceType: 'both' });
        targetStore.planSourceFileName = file.name;
        targetStore.planSourceUpdatedAt = new Date().toISOString();
        targetStore.planFileName = file.name + '（手工补充）';
        targetStore.planSourceKind = 'manual_board';
      } else if (hasSupplementData) {
        applyManualDeptSupplement(targetStore, parsedDept, file.name, { gateMonth: gateMonth });
        normalizeDeptMonthlyPlans(targetStore);
        enrichDeptWorkshopDetails(targetStore);
      } else if (hasPlanOnly) {
        applyParsedProdData(targetStore, { monthlyPlan: parsedDept.monthlyPlan, planMonthImported: parsedDept.planMonthImported }, file.name, { sourceType: 'plan' });
      }
      targetStore.manualExceptionMap = overrides;
      targetStore.exceptionFileName = file.name;
      targetStore.exceptionUpdatedAt = new Date().toISOString();
      applyDeptExceptionOverrides(targetStore);
      saveStore({ publish: true }); showView(activeView); updateSavedBadge();
      if (skippedStale) {
        importAlert(
          deptName + '手工表已跳过 OA/计划覆盖\n' +
          '文件：' + (file && file.name ? file.name : '') + '\n' +
          '归属' + (manualMonth || '-') + '月，落后于当前' + gateMonth + '月\n' +
          '异常备注仍已挂上（' + overrideKeys.length + ' 个工段）\n' +
          '请放入当月手工补充看板后再刷新；计划继续用生产运行计划/已有当月计划'
        );
      } else {
        importAlert(
          deptName + '手工表导入成功！\n' +
          '文件：' + (file && file.name ? file.name : '') + '\n' +
          '计划归属月：' + (parsedDept.planMonthImported || '-') + '月\n' +
          '月度计划：' + ((parsedDept.monthlyPlan || []).length) + ' 条\n' +
          'OA/工段补充：' + ((parsedDept.workshops || []).length) + ' 个工段\n' +
          '异常列非空记录：' + parsed.nonEmptyReasonCount + ' 条\n' +
          '覆盖工段：' + overrideKeys.length + ' 个\n' +
          '口径：OA入库←手工补充；计划←手工补充；SAP←auto（不被覆盖）'
        );
      }
    } catch(err) {
      importAlert('手工补充（OA+异常）导入失败: ' + err.message);
      console.error(err);
    } finally {
      finishImportJob();
    }
  };
  reader.onerror = function() { finishImportJob(); };
  reader.readAsArrayBuffer(file);
}
function handleFileInp(idx, e) {
  var f = e.target.files[0];
  if (f) processFile(idx, f);
}

function processFile(idx, file) {
  if (idx === 9) { processRawMaterialFile(file, 'rawSafeStock'); return; }
  if (idx === 8) { processRawMaterialFile(file, 'rawPlan'); return; }
  if (idx === 7) { processRawMaterialFile(file, 'rawStock'); return; }
  if (idx === 6) { processShipSampleFile(file); return; }
  if (idx === 5) { processSCFile(file); return; }
  if (idx === 4) { processInvFile(file); return; }
  if (idx === 3) { processProdExceptionFile(file, 'dept2'); return; }
  if (idx === 2) { processProdExceptionFile(file, 'dept1'); return; }
  processProdFile(file, idx === 0 ? 'dept1' : 'dept2');
}

function processProdFile(file, target) {
  var reader = new FileReader();
  reader.onload = function(e) {
    try {
      var wb = XLSX.read(e.target.result, {type: 'array'});
      var targetStore = target === 'dept1' ? store.dept1 : store.dept2;
      var importMode = (store.settings && store.settings.prodImportMode) ? store.settings.prodImportMode : 'summary';
      var parsed = parseProdWorkbookData(wb, importMode, file && file.name);
      // auto/主看板：写入实际与SAP；若尚无手工计划则同时写入计划
      applyParsedProdData(targetStore, parsed, file.name, { sourceType: 'actual' });
      var deptName = target === 'dept1' ? '制造一部' : '制造二部';
      importAlert(deptName + '数据导入成功！\n产量：' + (targetStore.monthly||[]).length + '个月\n工段：' + (targetStore.workshops||[]).length + '个\n产品库存：' + (targetStore.inventory||[]).length + '项\n实际来源：' + (targetStore.actualSourceFileName||file.name));
      saveStore({ publish: true }); showView(activeView); updateSavedBadge();
    } catch(err) { importAlert('解析失败: ' + err.message); console.error(err); }
    finally { finishImportJob(); }
  };
  reader.onerror = function() { finishImportJob(); };
  reader.readAsArrayBuffer(file);
}

function processInvFile(file) {
  var reader = new FileReader();
  reader.onload = function(e) {
    try {
      var wb = XLSX.read(e.target.result, {type: 'array'});

      // 1. Parse summary sheet (（一） 库存报表)
      var summarySheet = wb.SheetNames.find(function(s){ return s && s.indexOf('库存报表') >= 0 && s.indexOf('（一）') >= 0; });
      var summary = {};
      var dyeProducts = [];
      var interProducts = [];
      var dyeSubtotal = null;
      var interSubtotal = null;
      var grandTotal = null;

      if (summarySheet) {
        var data = XLSX.utils.sheet_to_json(wb.Sheets[summarySheet], {header: 1, defval: null});

        // Top summary rows (rows 2-7): 七彩产成品, 半成品, 粉料在产, 上海库, 广州库, 天津库
        for (var si = 2; si < Math.min(data.length, 8); si++) {
          var srow = data[si];
          if (!srow || !srow[0]) continue;
          var sname = String(srow[0] || '').trim();
          var sval = Number(srow[1]) || 0;
          if (sname && sval > 0) summary[sname] = Math.round(sval * 100) / 100;
        }

        // Product rows from row 13
        for (var i = 13; i < data.length; i++) {
          var row = data[i];
          if (!row || !row[0]) continue;
          var code = String(row[0] || '').trim();
          if (!code) continue;

          if (code === '染颜料合计') {
            dyeSubtotal = {
              stock: Math.round((Number(row[22]) || 0) * 100) / 100,
              finished: Math.round((Number(row[1]) || 0) * 100) / 100,
              powder: Math.round((Number(row[4]) || 0) * 100) / 100,
              semi: Math.round((Number(row[7]) || 0) * 100) / 100,
              shanghai: Math.round((Number(row[13]) || 0) * 100) / 100,
              guangzhou: Math.round((Number(row[14]) || 0) * 100) / 100,
              tianjin: Math.round((Number(row[15]) || 0) * 100) / 100,
              consign: Math.round(((Number(row[16]) || 0) + (Number(row[17]) || 0)) * 100) / 100
            };
            continue;
          }
          if (code === '中间体合计') {
            interSubtotal = {
              stock: Math.round((Number(row[22]) || 0) * 100) / 100,
              finished: Math.round((Number(row[1]) || 0) * 100) / 100,
              powder: Math.round((Number(row[4]) || 0) * 100) / 100,
              semi: Math.round((Number(row[7]) || 0) * 100) / 100,
              shanghai: Math.round((Number(row[13]) || 0) * 100) / 100,
              guangzhou: Math.round((Number(row[14]) || 0) * 100) / 100,
              tianjin: Math.round((Number(row[15]) || 0) * 100) / 100,
              consign: Math.round(((Number(row[16]) || 0) + (Number(row[17]) || 0)) * 100) / 100
            };
            continue;
          }
          if (code === '总合计') {
            grandTotal = {
              stock: Math.round((Number(row[22]) || 0) * 100) / 100,
              finished: Math.round((Number(row[1]) || 0) * 100) / 100,
              powder: Math.round((Number(row[4]) || 0) * 100) / 100,
              semi: Math.round((Number(row[7]) || 0) * 100) / 100,
              shanghai: Math.round((Number(row[13]) || 0) * 100) / 100,
              guangzhou: Math.round((Number(row[14]) || 0) * 100) / 100,
              tianjin: Math.round((Number(row[15]) || 0) * 100) / 100,
              consign: Math.round(((Number(row[16]) || 0) + (Number(row[17]) || 0)) * 100) / 100
            };
            continue;
          }

          var stock = Number(row[22]) || 0;
          var category = String(row[21] || '').trim();
          var pname = String(row[23] || '').trim();
          // Read component columns from summary sheet (一 库存报表)
          // col[1]=七彩成品(B), col[4]=粉料在产(E), col[7]=半成品总库存(H)
          // col[13]=上海库(N), col[14]=广州库(O), col[15]=天津库(P)
          // col[16]=寄售普立万(Q), col[17]=寄售威士伯(R)
          var product = {
            code: code,
            stock: Math.round(stock * 100) / 100,
            finished: Math.round((Number(row[1]) || 0) * 100) / 100,
            powder: Math.round((Number(row[4]) || 0) * 100) / 100,
            semi: Math.round((Number(row[7]) || 0) * 100) / 100,
            shanghai: Math.round((Number(row[13]) || 0) * 100) / 100,
            guangzhou: Math.round((Number(row[14]) || 0) * 100) / 100,
            tianjin: Math.round((Number(row[15]) || 0) * 100) / 100,
            consign: Math.round(((Number(row[16]) || 0) + (Number(row[17]) || 0)) * 100) / 100,
            category: category,
            name: pname || category,
            change: 0,
            daily: 0
          };

          if (/^(PP|APP|PS[A-Z])/.test(code)) {
            dyeProducts.push(product);
          } else if (/^(PZ|APZ|PAX)/.test(code)) {
            interProducts.push(product);
          }
        }
      }

      // 2. Parse (二）ZPPR013 detail as fallback for products missing summary component data
      var detailSheet = wb.SheetNames.find(function(s){ return s && s.indexOf('（二）') >= 0 && s.indexOf('ZPPR013') >= 0; });
      if (detailSheet) {
        var ddata = XLSX.utils.sheet_to_json(wb.Sheets[detailSheet], {header: 1, defval: null});
        var detailMap = {};
        for (var di = 1; di < ddata.length; di++) {
          var drow = ddata[di];
          if (!drow || !drow[0]) continue;
          var dcode = String(drow[0]).trim();
          if (!dcode) continue;
          // Detail sheet columns (different layout from summary sheet, values in KG)
          detailMap[dcode] = {
            finished: Math.round((Number(drow[2]) || 0) / 1000 * 100) / 100,
            powder:   Math.round((Number(drow[4]) || 0) / 1000 * 100) / 100,
            semi:     Math.round((Number(drow[7]) || 0) / 1000 * 100) / 100,
            shanghai:  Math.round((Number(drow[9]) || 0) / 1000 * 100) / 100,
            guangzhou: Math.round((Number(drow[11]) || 0) / 1000 * 100) / 100,
            tianjin:   Math.round((Number(drow[13]) || 0) / 1000 * 100) / 100,
            consign:   Math.round((Number(drow[15]) || 0) / 1000 * 100) / 100
          };
        }
        var allProds = dyeProducts.concat(interProducts);
        for (var pi = 0; pi < allProds.length; pi++) {
          var p = allProds[pi];
          // Only override if summary sheet component data is all zero (fallback)
          var sumComponents = (p.finished||0) + (p.semi||0) + (p.powder||0) + (p.shanghai||0) + (p.guangzhou||0) + (p.tianjin||0) + (p.consign||0);
          if (sumComponents > 0) continue;
          var matched = null;
          if (detailMap[p.code]) { matched = p.code; }
          if (!matched) {
            var dkeys = Object.keys(detailMap);
            for (var dk = 0; dk < dkeys.length; dk++) {
              if (p.code.indexOf(dkeys[dk] + '-') === 0) { matched = dkeys[dk]; break; }
            }
          }
          if (matched) {
            var d = detailMap[matched];
            p.finished = d.finished;
            p.semi = d.semi;
            p.powder = d.powder;
            p.shanghai = d.shanghai;
            p.guangzhou = d.guangzhou;
            p.tianjin = d.tianjin;
            p.consign = d.consign;
          }
        }
      }

      // Remove zero-stock products (that have no detail data either)
      var filterZero = function(arr){ return arr.filter(function(p){ return p.stock !== 0 || p.finished > 0 || p.semi > 0 || p.powder > 0; }); };
      dyeProducts = filterZero(dyeProducts);
      interProducts = filterZero(interProducts);

      store.inv.summary = summary;
      store.inv.dyeSubtotal = dyeSubtotal;
      store.inv.interSubtotal = interSubtotal;
      store.inv.grandTotal = grandTotal;
      store.inv.dyeProducts = dyeProducts;
      store.inv.interProducts = interProducts;
      store.inv.products = dyeProducts.concat(interProducts);
      if (typeof enrichInvProductsWithMaterialNames === 'function') {
        enrichInvProductsWithMaterialNames(store.inv);
      }
      enrichInvDeepFromWorkbook(wb, store.inv);
      store.inv.products = store.inv.dyeProducts.concat(store.inv.interProducts);
      store.inv.loaded = true;
      store.inv.fileName = file.name;
      delete store.inv._empty;
      var deepN = (store.inv.deepSummary && store.inv.deepSummary.count) || 0;
      importAlert('库存报表导入成功！\n汇总：' + Object.keys(summary).length + '项\n染颜料产品：' + dyeProducts.length + '项\n中间体产品：' + interProducts.length + '项\n总计产品：' + store.inv.products.length + '项' + (deepN ? ('\n结构深挖：' + deepN + ' 项') : ''));
      saveStore({ publish: true }); showView(activeView); updateSavedBadge();
    } catch(err) { importAlert('解析失败: ' + err.message); console.error(err); }
    finally { finishImportJob(); }
  };
  reader.onerror = function() { finishImportJob(); };
  reader.readAsArrayBuffer(file);
}

/** 浏览器端：从库存工作簿 sheet（二）/（四）尝试填充深挖结构 */
function enrichInvDeepFromWorkbook(wb, inv){
  function roundTon(v){ return Math.round((Number(v)||0)*100)/100; }
  function kgToTon(v){ return roundTon((Number(v)||0)/1000); }
  function headerMap(row){
    var m={};
    (row||[]).forEach(function(h,i){
      var k=String(h||'').replace(/\s+/g,'').replace(/\r?\n/g,'');
      if(k && m[k]==null) m[k]=i;
    });
    return m;
  }
  function idxOf(m, names){
    for(var i=0;i<names.length;i++){
      var k=String(names[i]).replace(/\s+/g,'');
      if(m[k]!=null) return m[k];
    }
    return -1;
  }
  var zpprMap=null, zpprSource=null, zmmrMap=null, zmmrSource=null;
  var detailSheet=(wb.SheetNames||[]).find(function(s){ return s && s.indexOf('（二）')>=0 && s.indexOf('ZPPR013')>=0; });
  if(detailSheet){
    var drows=XLSX.utils.sheet_to_json(wb.Sheets[detailSheet],{header:1,defval:null});
    var dm=headerMap(drows[0]);
    function cell(r,i){ return i>=0 ? (Number(r[i])||0) : 0; }
    // 新布局：含七彩成品库存 + 船样数量
    if(idxOf(dm,['七彩成品库存'])>=0 && idxOf(dm,['船样数量'])>=0){
      zpprMap={}; zpprSource=detailSheet;
      var ix={
        code:idxOf(dm,['旧物料号']), finishedStock:idxOf(dm,['七彩成品库存']), finishedQc:idxOf(dm,['成品质检库存']),
        shipTotal:idxOf(dm,['七彩总船样']), shipQty:idxOf(dm,['船样数量']), finishedAvail:idxOf(dm,['七彩成品可用库存']),
        freeze:idxOf(dm,['冻结库存']), powder:idxOf(dm,['粉料在产库存']),
        semiUnrestricted:idxOf(dm,['半成品非限制库存']), semiOccupy:idxOf(dm,['半成品占用量']),
        semiAvail:idxOf(dm,['半成品可用库存']), shanghai:idxOf(dm,['上海库']), guangzhou:idxOf(dm,['广州库']),
        tianjin:idxOf(dm,['天津库']), consignPlw:idxOf(dm,['寄售仓库（普立万）','寄售仓库(普立万)']),
        consignWs:idxOf(dm,['寄售仓库（威士伯上海）']), consignWg:idxOf(dm,['寄售仓库（威士伯广州）']),
        consignUs:idxOf(dm,['美国寄售库']), blendOccupy:idxOf(dm,['拼混计划占用成品数量']),
        anshan:idxOf(dm,['鞍山成品总和']), semiQc:idxOf(dm,['半成品质检库存']),
        semiFreeze:idxOf(dm,['半成品冻结库存']), semiTotal:idxOf(dm,['半成品总库存']), totalStock:idxOf(dm,['总库存'])
      };
      for(var di=1; di<drows.length; di++){
        var r=drows[di]; if(!r) continue;
        var code=String(r[ix.code]||'').trim(); if(!code) continue;
        var sh=kgToTon(cell(r,ix.shanghai)), gz=kgToTon(cell(r,ix.guangzhou)), tj=kgToTon(cell(r,ix.tianjin));
        var cs=kgToTon(cell(r,ix.consignPlw)+cell(r,ix.consignWs)+cell(r,ix.consignWg)+cell(r,ix.consignUs));
        var dAnshan=kgToTon(cell(r,ix.anshan)), dPowder=kgToTon(cell(r,ix.powder)), dSemi=kgToTon(cell(r,ix.semiTotal));
        var dTotal=ix.totalStock>=0?kgToTon(cell(r,ix.totalStock)):0;
        if(!(dTotal>0)) dTotal=roundTon(dAnshan+dPowder+dSemi+sh+gz+tj+cs);
        zpprMap[code]={
          anshan:dAnshan, finishedStock:kgToTon(cell(r,ix.finishedStock)),
          finishedQc:kgToTon(cell(r,ix.finishedQc)), freeze:kgToTon(cell(r,ix.freeze)),
          shipQty:kgToTon(cell(r,ix.shipQty)), shipTotal:kgToTon(cell(r,ix.shipTotal)),
          blendOccupy:kgToTon(cell(r,ix.blendOccupy)), finishedAvail:kgToTon(cell(r,ix.finishedAvail)),
          powder:dPowder, semiTotal:dSemi,
          semiUnrestricted:kgToTon(cell(r,ix.semiUnrestricted)), semiOccupy:kgToTon(cell(r,ix.semiOccupy)),
          semiAvail:kgToTon(cell(r,ix.semiAvail)), shanghai:sh, guangzhou:gz, tianjin:tj,
          warehouse:roundTon(sh+gz+tj), consign:cs, totalStock:dTotal
        };
      }
    }
    // 旧布局（今日 KUCUN/页签二常见）：鞍山成品总和 + 七彩成品可用，无船样拆列
    else if(idxOf(dm,['鞍山成品总和'])>=0 && idxOf(dm,['七彩成品可用库存'])>=0){
      zpprMap={}; zpprSource=detailSheet;
      var lx={
        code:idxOf(dm,['旧物料号']), anshan:idxOf(dm,['鞍山成品总和']),
        finishedAvail:idxOf(dm,['七彩成品可用库存']), powder:idxOf(dm,['粉料在产库存']),
        semiTotal:idxOf(dm,['半成品总库存']), semiOccupy:idxOf(dm,['半成品占用量']),
        semiAvail:idxOf(dm,['半成品可用库存']), qicaiAvail:idxOf(dm,['七彩可用库存']),
        shanghai:idxOf(dm,['上海库']), guangzhou:idxOf(dm,['广州库']), tianjin:idxOf(dm,['天津库']),
        consignPlw:idxOf(dm,['寄售仓库（普立万）','寄售仓库(普立万)']),
        consignWs:idxOf(dm,['寄售仓库（威士伯上海）','寄售仓库(威士伯上海)']),
        consignWg:idxOf(dm,['寄售仓库（威士伯广州）','寄售仓库(威士伯广州)']),
        semiQc:idxOf(dm,['半成品质检库存']), semiFreeze:idxOf(dm,['半成品冻结库存'])
      };
      for(var li=1; li<drows.length; li++){
        var lr=drows[li]; if(!lr) continue;
        var lcode=String(lr[lx.code]||'').trim(); if(!lcode) continue;
        var lsh=kgToTon(cell(lr,lx.shanghai)), lgz=kgToTon(cell(lr,lx.guangzhou)), ltj=kgToTon(cell(lr,lx.tianjin));
        var lcs=kgToTon(cell(lr,lx.consignPlw)+cell(lr,lx.consignWs)+cell(lr,lx.consignWg));
        var lanshan=kgToTon(cell(lr,lx.anshan));
        var lpowder=kgToTon(cell(lr,lx.powder));
        var lsemi=kgToTon(cell(lr,lx.semiTotal));
        zpprMap[lcode]={
          anshan:lanshan,
          finishedAvail:kgToTon(cell(lr,lx.finishedAvail)),
          finishedStock:lanshan, // 旧布局无成品库存列时，先用鞍山近似；有 ZMMR 会对齐覆盖
          powder:lpowder, semiTotal:lsemi,
          semiOccupy:kgToTon(cell(lr,lx.semiOccupy)), semiAvail:kgToTon(cell(lr,lx.semiAvail)),
          qicaiAvail:kgToTon(cell(lr,lx.qicaiAvail)),
          shanghai:lsh, guangzhou:lgz, tianjin:ltj,
          warehouse:roundTon(lsh+lgz+ltj), consign:lcs,
          totalStock:roundTon(lanshan+lpowder+lsemi+lsh+lgz+ltj+lcs),
          shipQty:0, blendOccupy:0, freeze:0, finishedQc:0
        };
      }
    }
  }
  var sheet4=(wb.SheetNames||[]).find(function(s){ return s && /ZMMR001/i.test(s) && /Z400|Z500|产成品|半成品/.test(s); });
  if(sheet4){
    var zrows=XLSX.utils.sheet_to_json(wb.Sheets[sheet4],{header:1,defval:null});
    var zm=headerMap(zrows[0]);
    var iLoc=idxOf(zm,['库位']), iCode=idxOf(zm,['旧物料号']), iTot=idxOf(zm,['库存总计']);
    var iAvail=idxOf(zm,['可用数量']), iQi=idxOf(zm,['质检库存']), iFr=idxOf(zm,['冻结库存']);
    var iUn=idxOf(zm,['非限制库存']), iShip=idxOf(zm,['船样占用']);
    var iSD1=idxOf(zm,['SD第一次占用']), iSD2=idxOf(zm,['SD二次占用数量','SD二次占用']);
    var iGrade=idxOf(zm,['产品等级']), iGradeDesc=idxOf(zm,['等级描述']);
    function normGrade(v){
      var n=parseFloat(String(v==null?'':v).replace(/\s+/g,''));
      return (isFinite(n) && n>0) ? Math.round(n) : 0;
    }
    function gradeLabel(g, desc){
      var d=String(desc||'').trim();
      if(d) return d;
      var map={1:'优等品',2:'一级品',3:'二级品',4:'三级品',5:'四级品',6:'五级品',7:'六级品'};
      return map[g]||('等级'+g);
    }
    if(iLoc>=0 && iCode>=0 && iTot>=0){
      var tmpZ={};
      var ALIGN={8301:1,4101:1,4301:1};
      var MATCH={8301:1,4101:1};
      for(var zi=1; zi<zrows.length; zi++){
        var zr=zrows[zi]; if(!zr) continue;
        var zcode=String(zr[iCode]||'').trim();
        var loc=String(zr[iLoc]||'').trim();
        if(!zcode || !ALIGN[loc]) continue;
        if(!tmpZ[zcode]) tmpZ[zcode]={
          stock8301:0,stock4101:0,stock4301:0,alignStock:0,
          qiAlign:0,freezeAlign:0,unrestrictedAll:0,unrestricted4301:0,
          qi8301:0,freeze8301:0,unrestricted8301:0,available8301:0,shipOccupy8301:0,sdOccupy:0,
          availPass:0,availFail:0,availUnknown:0,_gradeMap:{}
        };
        var tot=kgToTon(zr[iTot]), qi=kgToTon(iQi>=0?zr[iQi]:0), fr=kgToTon(iFr>=0?zr[iFr]:0);
        var un=kgToTon(iUn>=0?zr[iUn]:0), av=kgToTon(iAvail>=0?zr[iAvail]:0), sh2=kgToTon(iShip>=0?zr[iShip]:0);
        var sd=kgToTon((iSD1>=0?zr[iSD1]:0)+(iSD2>=0?zr[iSD2]:0));
        var gNum=iGrade>=0?normGrade(zr[iGrade]):0;
        var gDesc=iGradeDesc>=0?zr[iGradeDesc]:'';
        // 鞍山成品 = 库存总计(8301+4101+4301)
        tmpZ[zcode].alignStock=roundTon(tmpZ[zcode].alignStock+tot);
        tmpZ[zcode].qiAlign=roundTon(tmpZ[zcode].qiAlign+qi);
        tmpZ[zcode].freezeAlign=roundTon(tmpZ[zcode].freezeAlign+fr);
        tmpZ[zcode].unrestrictedAll=roundTon(tmpZ[zcode].unrestrictedAll+un);
        if(loc==='8301') tmpZ[zcode].stock8301=roundTon(tmpZ[zcode].stock8301+tot);
        else if(loc==='4101') tmpZ[zcode].stock4101=roundTon(tmpZ[zcode].stock4101+tot);
        else {
          tmpZ[zcode].stock4301=roundTon(tmpZ[zcode].stock4301+tot);
          tmpZ[zcode].unrestricted4301=roundTon(tmpZ[zcode].unrestricted4301+un);
        }
        // 匹配库位 8301+4101：非限制→匹配库存；可用数量→真正可用
        if(MATCH[loc]){
          tmpZ[zcode].qi8301=roundTon(tmpZ[zcode].qi8301+qi);
          tmpZ[zcode].freeze8301=roundTon(tmpZ[zcode].freeze8301+fr);
          tmpZ[zcode].unrestricted8301=roundTon(tmpZ[zcode].unrestricted8301+un);
          tmpZ[zcode].available8301=roundTon(tmpZ[zcode].available8301+av);
          tmpZ[zcode].shipOccupy8301=roundTon(tmpZ[zcode].shipOccupy8301+sh2);
          tmpZ[zcode].sdOccupy=roundTon(tmpZ[zcode].sdOccupy+sd);
          // 真正可用按产品等级：≥4 不合格，1–3 合格
          if(gNum>=4) tmpZ[zcode].availFail=roundTon(tmpZ[zcode].availFail+av);
          else if(gNum>=1) tmpZ[zcode].availPass=roundTon(tmpZ[zcode].availPass+av);
          else tmpZ[zcode].availUnknown=roundTon(tmpZ[zcode].availUnknown+av);
          if(Math.abs(av)>0.0000001){
            var gk=gNum>0?String(gNum):'0';
            if(!tmpZ[zcode]._gradeMap[gk]) tmpZ[zcode]._gradeMap[gk]={grade:gNum,label:gradeLabel(gNum,gDesc),available:0};
            tmpZ[zcode]._gradeMap[gk].available=roundTon(tmpZ[zcode]._gradeMap[gk].available+av);
            if(gDesc) tmpZ[zcode]._gradeMap[gk].label=gradeLabel(gNum,gDesc);
          }
        }
      }
      Object.keys(tmpZ).forEach(function(c){
        var z=tmpZ[c];
        z.matchVisible=z.unrestricted8301>0?z.unrestricted8301:roundTon(z.unrestrictedAll-(z.unrestricted4301||0));
        if(!(z.sdOccupy>0) && z.matchVisible!=null && z.available8301!=null){
          var gap=roundTon(z.matchVisible-z.available8301);
          z.sdOccupy=gap>0?gap:0;
        }
        z.availByGrade=Object.keys(z._gradeMap).map(function(k){ return z._gradeMap[k]; })
          .sort(function(a,b){ return (a.grade||99)-(b.grade||99); });
        delete z._gradeMap;
      });
      if(Object.keys(tmpZ).length){
        zmmrMap=tmpZ;
        zmmrSource=sheet4;
      }
    }
  }
  inv.deepMeta={zpprSource:zpprSource, zmmrSource:zmmrSource, alignLocs:['8301','4101']};
  if(!zpprMap && !zmmrMap){ inv.deepSummary=null; return; }
  var all=(inv.dyeProducts||[]).concat(inv.interProducts||[]);
  var deepCount=0;
  var sumKeys=['anshan','finishedStock','finishedQc','freeze','shipQty','shipTotal','blendOccupy','finishedAvail','powder','semiTotal','warehouse','consign','totalStock'];
  var deepSummary={count:0, zmmrAlign:0, zmmrMatchVisible:0, zmmrAvailable:0, zmmrShipOccupy:0, zmmrSdOccupy:0, zmmrUnrestricted4301:0, zmmrUnrestrictedAll:0, zmmrAvailPass:0, zmmrAvailFail:0, zmmrAvailUnknown:0};
  sumKeys.forEach(function(k){ deepSummary[k]=0; });
  all.forEach(function(p){
    var d=zpprMap&&zpprMap[p.code];
    var z=zmmrMap&&zmmrMap[p.code];
    if(!d && !z) return;
    var deep=d?Object.assign({},d):{};
    if(z){
      // 口径：鞍山=库存总计；七彩成品=非限制；匹配库存=非限制剔4301；真正可用=可用数量（非限制可为 0）
      if(z.alignStock>0) deep.anshan=z.alignStock;
      deep.finishedStock=z.unrestrictedAll>0?z.unrestrictedAll:(z.unrestricted8301||0);
      var zQi=z.qiAlign!=null?z.qiAlign:z.qi8301;
      var zFr=z.freezeAlign!=null?z.freezeAlign:z.freeze8301;
      deep.freeze=zFr;
      deep.finishedQc=zQi;
      if(deep.finishedAvail!=null && (deep.finishedStock||0)>0){
        var estShip=roundTon((deep.finishedStock||0)-(deep.finishedAvail||0)-(deep.blendOccupy||0));
        deep.shipQty=estShip>0?estShip:0;
      }
      if(!(deep.anshan>0)){
        deep.anshan=roundTon((deep.finishedStock||0)+(deep.freeze||0)+(deep.finishedQc||0));
      }
      deep.zmmr={
        alignStock:z.alignStock,
        unrestrictedAll:z.unrestrictedAll,
        unrestricted4301:z.unrestricted4301||0,
        stock8301:z.stock8301, stock4101:z.stock4101, stock4301:z.stock4301,
        qi:zQi, freeze:zFr,
        matchVisible:z.matchVisible,
        available:z.available8301,
        sdOccupy:z.sdOccupy||0,
        shipOccupy:z.shipOccupy8301,
        availPass:z.availPass||0,
        availFail:z.availFail||0,
        availUnknown:z.availUnknown||0,
        availByGrade:z.availByGrade||[],
        aligned:true
      };
    }
    // 页签（二）为空/中间体无拆列时，用页签（一）权威数回填，避免深挖总库存全 0
    if(!(deep.powder>0) && (p.powder>0)) deep.powder=p.powder;
    if(!(deep.semiTotal>0) && (p.semi>0)) deep.semiTotal=p.semi;
    if(!(deep.consign>0) && (p.consign>0)) deep.consign=p.consign;
    var pWh=roundTon((p.shanghai||0)+(p.guangzhou||0)+(p.tianjin||0));
    if(!(deep.warehouse>0) && pWh>0){
      deep.warehouse=pWh;
      deep.shanghai=p.shanghai||0;
      deep.guangzhou=p.guangzhou||0;
      deep.tianjin=p.tianjin||0;
    }
    if(!(deep.anshan>0) && (p.finished>0)) deep.anshan=p.finished;
    if(!(deep.totalStock>0)){
      deep.totalStock=roundTon((deep.anshan||0)+(deep.powder||0)+(deep.semiTotal||0)+(deep.warehouse||0)+(deep.consign||0));
    }
    if(deep.totalStock>0){
      p.stock=roundTon(deep.totalStock);
      p.warnTotal=p.stock;
    }else if(p.stock>0){
      deep.totalStock=roundTon(p.stock);
      p.warnTotal=p.stock;
    }
    p.deep=deep; deepCount++;
    sumKeys.forEach(function(k){ deepSummary[k]=roundTon(deepSummary[k]+(deep[k]||0)); });
    if(deep.zmmr){
      deepSummary.zmmrAlign=roundTon(deepSummary.zmmrAlign+(deep.zmmr.alignStock||0));
      deepSummary.zmmrMatchVisible=roundTon(deepSummary.zmmrMatchVisible+(deep.zmmr.matchVisible||0));
      deepSummary.zmmrAvailable=roundTon(deepSummary.zmmrAvailable+(deep.zmmr.available||0));
      deepSummary.zmmrShipOccupy=roundTon(deepSummary.zmmrShipOccupy+(deep.zmmr.shipOccupy||0));
      deepSummary.zmmrSdOccupy=roundTon(deepSummary.zmmrSdOccupy+(deep.zmmr.sdOccupy||0));
      deepSummary.zmmrUnrestricted4301=roundTon(deepSummary.zmmrUnrestricted4301+(deep.zmmr.unrestricted4301||0));
      deepSummary.zmmrUnrestrictedAll=roundTon(deepSummary.zmmrUnrestrictedAll+(deep.zmmr.unrestrictedAll||0));
      deepSummary.zmmrAvailPass=roundTon(deepSummary.zmmrAvailPass+(deep.zmmr.availPass||0));
      deepSummary.zmmrAvailFail=roundTon(deepSummary.zmmrAvailFail+(deep.zmmr.availFail||0));
      deepSummary.zmmrAvailUnknown=roundTon(deepSummary.zmmrAvailUnknown+(deep.zmmr.availUnknown||0));
    }
  });
  deepSummary.count=deepCount;
  inv.deepSummary=deepSummary;
}

function processSCFile(file){
  const reader=new FileReader();
  reader.onload=function(e){
    try{
      const wb=XLSX.read(e.target.result,{type:'array'});
      const workbookSheets=(wb&&wb.Workbook&&Array.isArray(wb.Workbook.Sheets))?wb.Workbook.Sheets:[];
      function isVisibleSheet(name){
        var idx=(wb.SheetNames||[]).indexOf(name);
        if(idx<0) return false;
        var meta=workbookSheets[idx];
        return !meta || Number(meta.Hidden||0)===0;
      }
      function parseSCWorkbook(workbook, preferredCurrentMonth){
        const metricAlias={
          '销售订单':'销售订单','内贸销售订单':'销售订单','外贸销售订单':'销售订单',
          '销售额':'销售额','内贸销售额':'销售额','外贸销售额':'销售额',
          '销售数量':'销售数量','内贸销售数量':'销售数量','外贸销售数量':'销售数量',
          '厂区发货':'厂区发货','一部厂区发货':'厂区发货','二部厂区发货':'厂区发货',
          '包装':'包装','一部包装':'包装','二部包装':'包装',
          '粉碎':'粉碎','一部粉碎':'粉碎','二部粉碎':'粉碎',
          '半成品下单':'半成品下单','拼混单':'半成品下单','拼混下单':'半成品下单',
          '一部拼混下单':'半成品下单','二部拼混下单':'半成品下单',
          '半成品入库':'半成品入库','生产入库':'半成品入库',
          '一部生产入库':'半成品入库','二部生产入库':'半成品入库',
          '库存数据':'库存数据'
        };
        // 兼容「11月看版.」笔误；优先可见的带点 2026 稿
        function findScMonthSheet(monthNum){
          var names=workbook.SheetNames||[];
          var reDot=new RegExp('^'+monthNum+'月看[板版]\\.?\u0024');
          var rePlain=new RegExp('^'+monthNum+'月看[板版]\u0024');
          var norm=function(s){ return String(s||'').trim(); };
          var sheet=names.find(function(s){ return /\.$/.test(norm(s)) && reDot.test(norm(s)) && isVisibleSheet(s); });
          if(!sheet) sheet=names.find(function(s){ return reDot.test(norm(s)) && isVisibleSheet(s); });
          if(!sheet) sheet=names.find(function(s){ return rePlain.test(norm(s)) && isVisibleSheet(s); });
          if(!sheet) sheet=names.find(function(s){ return /\.$/.test(norm(s)) && reDot.test(norm(s)); });
          if(!sheet) sheet=names.find(function(s){ return reDot.test(norm(s)) || rePlain.test(norm(s)); });
          return sheet||null;
        }
        const allMonths=[];
        for(let mi=0;mi<12;mi++){
          const monthNum=mi+1;
          let sheet=findScMonthSheet(monthNum);
          if(!sheet) continue;
          const data=XLSX.utils.sheet_to_json(workbook.Sheets[sheet],{header:1,defval:null});
          if(!data||data.length<2) continue;
          const daysInMonth=new Date(new Date().getFullYear(),monthNum,0).getDate();
          const row0=data[0]||[];
          let numDailyCols=0;
          for(let j=2;j<row0.length;j++){
            const v=row0[j];
            if(v===null||v===undefined||v==='') continue;
            if(typeof v==='number'&&v>40000&&v<50000){ numDailyCols++; continue; }
            if(typeof v==='string'&&/^\d{4}\.\d{2}\.\d{2}$/.test(v)){ numDailyCols++; continue; }
            if(numDailyCols>0) break;
          }
          numDailyCols=Math.min(numDailyCols,daysInMonth);
          if(numDailyCols<1) numDailyCols=daysInMonth;
          var colPlan=-1, colRate=-1;
          for(let hi=0;hi<Math.min(data.length,20);hi++){
            const headerRow=data[hi]||[];
            for(let ci=0;ci<headerRow.length;ci++){
              const headerText=String(headerRow[ci]||'').replace(/\s+/g,'');
              if(colPlan<0&&(headerText.includes('月计划情况')||headerText.includes('本月计划')||(headerText.includes('月计划')&&!headerText.includes('应完成比例')))) colPlan=ci;
              if(colRate<0&&headerText.includes('完成率')&&!headerText.includes('应完成比例')) colRate=ci;
            }
          }
          const metricRows={};
          const col0Metrics=['销售订单','销售额','销售数量','厂区发货','包装','粉碎','库存数据'];
          for(let i=2;i<data.length;i++){
            const row=data[i];
            if(!row) continue;
            let rawName=null;
            let unit='吨';
            const c0=String(row[0]||'').trim();
            const c1=String(row[1]||'').trim();
            if(col0Metrics.includes(c0)) rawName=c0;
            else if(c0==='拼混下单'||c0==='半成品下单'||c0==='生产入库'||c0==='半成品入库') rawName=c0;
            if(!rawName&&c1){
              if(c1.includes('销售订单')||c1.includes('销售额')||c1.includes('销售数量')||c1.includes('拼混下单')||c1.includes('半成品下单')||c1.includes('生产入库')||c1.includes('半成品入库')||c1.includes('厂区发货')||c1.includes('包装')||c1.includes('粉碎')||c1.includes('库存数据')) rawName=c1;
            }
            if(!rawName&&c0==='销售'){
              if(c1==='内贸销售订单'||c1==='外贸销售订单') rawName=c1;
              else rawName='销售订单';
            }
            if(!rawName&&(c0==='制造'||c0===''||!c0)&&c1){
              if(c1.includes('拼混')||c1.includes('半成品下单')) rawName=c1;
            }
            if(!rawName) continue;
            const key=metricAlias[rawName];
            if(!key) continue;
            if(key==='销售额') unit='万元';
            const daily=[];
            let monthlySum=0;
            for(let j=2;j<2+numDailyCols&&j<row.length;j++){
              const v=Number(row[j])||0;
              daily.push(v);
              monthlySum+=v;
            }
            const plan=colPlan>=0?(Number(row[colPlan])||0):0;
            const rate=colRate>=0?(Number(row[colRate])||0):0;
            if(monthlySum<=0&&daily.every(function(v){ return v===0; })) continue;
            if(metricRows[key]){
              metricRows[key].monthly+=monthlySum;
              if((metricRows[key].plan||0)<=0&&plan>0) metricRows[key].plan=plan;
              if((metricRows[key].rate||0)<=0&&rate>0) metricRows[key].rate=rate;
              for(let d=0;d<Math.max(metricRows[key].daily.length,daily.length);d++){
                metricRows[key].daily[d]=(metricRows[key].daily[d]||0)+(daily[d]||0);
              }
            }else{
              const weeks=[0,0,0,0];
              for(let d=0;d<daily.length;d++) weeks[Math.min(Math.floor(d/7),3)]+=daily[d];
              metricRows[key]={unit:unit,monthly:Math.round(monthlySum*100)/100,plan:plan,rate:rate,weeks:weeks,daily:daily};
            }
          }
          const metrics={};
          Object.keys(metricRows).forEach(function(key){
            var row=metricRows[key];
            metrics[key]={unit:row.unit,monthly:row.monthly,plan:row.plan||0,rate:row.rate||0,weeks:row.weeks.map(function(v){ return Math.round(v*100)/100; })};
          });
          if(Object.keys(metrics).length>0) allMonths.push(normalizeSCEntry({month:monthNum,metrics:metrics}));
        }
        const compSheet=workbook.SheetNames.find(function(s){ return s==='对比' && isVisibleSheet(s); });
        if(compSheet){
          const data=XLSX.utils.sheet_to_json(workbook.Sheets[compSheet],{header:1,defval:null});
          let currentSectionMonth=null;
          for(let i=0;i<data.length;i++){
            const row=data[i];
            if(!row) continue;
            let isHeader=false;
            for(let j=1;j<Math.min(row.length,9);j++){
              const v=String(row[j]||'');
              if(v.includes('月累计')){ isHeader=true; break; }
            }
            if(isHeader){
              let headerMonth=null;
              for(let j=0;j<row.length;j++){
                headerMonth=parseMonthFromText(row[j]);
                if(headerMonth) break;
              }
              if(headerMonth) currentSectionMonth=headerMonth;
              else if(currentSectionMonth===null) currentSectionMonth=preferredCurrentMonth || ((new Date()).getMonth()+1);
              else currentSectionMonth--;
              continue;
            }
            if(currentSectionMonth===null) continue;
            const key=metricAlias[String(row[0]||'').trim()];
            if(!key) continue;
            const plan=Number(row[7])||0;
            const rate=Number(row[8])||0;
            if(plan<=0&&rate<=0) continue;
            const monthEntry=allMonths.find(function(item){ return item.month===currentSectionMonth; });
            if(monthEntry&&monthEntry.metrics[key]){
              if((monthEntry.metrics[key].plan||0)<=0&&plan>0) monthEntry.metrics[key].plan=plan;
              if((monthEntry.metrics[key].rate||0)<=0&&rate>0) monthEntry.metrics[key].rate=rate;
            }
          }
        }
        allMonths.sort(function(a,b){ return a.month-b.month; });
        const todayMonth=(new Date()).getMonth()+1;
        const desired=allMonths.some(function(item){ return item.month===preferredCurrentMonth; }) ? preferredCurrentMonth
          : (allMonths.some(function(item){ return item.month===todayMonth; }) ? todayMonth
            : (allMonths.length>0 ? allMonths[allMonths.length-1].month : (preferredCurrentMonth||todayMonth)));
        const current=allMonths.find(function(item){ return item.month===desired; }) || createEmptySCEntry(desired);
        const comparison=allMonths.filter(function(item){ return item.month!==current.month; }).map(function(item){ return cloneData(item); }).sort(function(a,b){ return b.month-a.month; });
        return {current:cloneData(current),allMonths:allMonths.map(function(item){ return cloneData(item); }),comparison:comparison};
      }

      const parsed=parseSCWorkbook(wb,currentMonth);
      store.sc.current=parsed.current;
      store.sc.allMonths=parsed.allMonths;
      store.sc.comparison=parsed.comparison;
      store.sc.loaded=true;store.sc.fileName=file.name;
      normalizeSCStore();
      var mks=Object.keys(store.sc.current.metrics);
      var info=mks.map(function(k){return k+':'+store.sc.current.metrics[k].monthly;}).join('\n');
      console.log('SC import: month='+store.sc.current.month+' metrics='+mks.length+'\n'+info);
      importAlert('供应链效率看板导入成功！当前月份：'+store.sc.current.month+'月\n指标数：'+mks.length+'\n'+info);
      saveStore({ publish: true }); showView(activeView); updateSavedBadge();
    }catch(err){importAlert('解析失败: '+err.message);console.error(err);}
    finally { finishImportJob(); }
  };
  reader.onerror = function() { finishImportJob(); };
  reader.readAsArrayBuffer(file);
}

function processShipSampleFile(file){
  var reader=new FileReader();
  reader.onload=function(e){
    try{
      var wb=XLSX.read(e.target.result,{type:'array',cellDates:true});
      var sheetName=pickShipSampleSheet(wb);
      var rows=XLSX.utils.sheet_to_json(wb.Sheets[sheetName],{header:1,defval:null,raw:true});
      var exportDate=file.lastModified ? new Date(file.lastModified) : new Date();
      store.shipSample=buildShipSampleData(rows, exportDate, file.name, sheetName);
      store.shipSample.loaded=true;
      store.shipSample.fileName=file.name;
      // #region debug-point E:legacy-import-finish
      reportLegacyShipDebug('E','production-assistant.html:processShipSampleFile','[DEBUG] legacy ship import finished',{
        fileName:file.name||'',
        sheetName:sheetName||'',
        rowCount:(rows||[]).length,
        totalProducts:((store.shipSample.summary&&store.shipSample.summary.totalProducts)||0),
        totalOrders:((store.shipSample.summary&&store.shipSample.summary.totalOrders)||0)
      });
      // #endregion
      importAlert('船样数据导入成功！\n产品数：'+((store.shipSample.summary&&store.shipSample.summary.totalProducts)||0)+'项\n订单数：'+((store.shipSample.summary&&store.shipSample.summary.totalOrders)||0)+'条\n超周期订单：'+((store.shipSample.summary&&store.shipSample.summary.overdueOrders)||0)+'条');
      saveStore({ publish: true }); showView(activeView); updateSavedBadge();
    }catch(err){ importAlert('解析失败: '+err.message); console.error(err); }
    finally { finishImportJob(); }
  };
  reader.onerror = function() { finishImportJob(); };
  reader.readAsArrayBuffer(file);
}
