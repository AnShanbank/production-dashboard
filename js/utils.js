function serialToDate(s) { if(!s||s<40000)return''; const d=new Date((s-25569)*86400*1000); return (d.getMonth()+1)+'/'+d.getDate(); }
function serialToMonth(s) { if(!s||s<40000)return 0; const d=new Date((s-25569)*86400*1000); return d.getMonth()+1; }
function filterDailyByMonth(daily, month) { return (daily||[]).filter(function(d){return serialToMonth(d.date)===month;}); }
function updateSavedBadge(){
  var el=document.getElementById('savedBadge');
  if(!el)return;
  var t=store._savedAt;
  if(t){ var d=new Date(t); el.textContent='上次导入: '+d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')+' '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); el.style.display=''; }
  else { el.style.display='none'; }
}
function fmt(n,d=1){return Number(n||0).toFixed(d);}
function pct(n){return (n*100).toFixed(1)+'%';}
function escapeHtml(text){
  return String(text==null?'':text)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&#39;');
}
function importAlert(msg){
  if (typeof window !== 'undefined' && Date.now() < Number(window._importQuietUntil || 0)) {
    console.log('[import]', msg);
    return;
  }
  alert(msg);
}
/** 旧物料编码规范化，便于对照《制造产品物料对照》 */
function normalizeMaterialCode(code){
  return String(code||'').trim().toUpperCase().replace(/[^A-Z0-9-]/g,'');
}
function getMaterialNameMap(){
  if(store && store.materialNameMap && typeof store.materialNameMap==='object') return store.materialNameMap;
  if(window.INITIAL_DATA && window.INITIAL_DATA.materialNameMap) return window.INITIAL_DATA.materialNameMap;
  return {};
}
/** 按旧物料编码取正式品名（颜料黄180F3T 等）；无对照则返回空串 */
function lookupMaterialProductName(code){
  var map=getMaterialNameMap();
  var key=normalizeMaterialCode(code);
  if(!key) return '';
  var v=map[key];
  if(v==null) return '';
  if(typeof v==='string') return String(v).trim();
  return String(v.product_name||v.name||'').trim();
}
/** 用对照表覆盖库存产品 name（导入 / 刷新后） */
function enrichInvProductsWithMaterialNames(inv){
  if(!inv) return 0;
  var map=getMaterialNameMap();
  if(!map||!Object.keys(map).length) return 0;
  var hit=0;
  var seen={};
  function apply(list){
    (list||[]).forEach(function(p){
      if(!p) return;
      var code=normalizeMaterialCode(p.code);
      if(!code||seen[code]) return;
      seen[code]=true;
      var wiki=lookupMaterialProductName(p.code);
      if(!wiki) return;
      if(!p.excelName) p.excelName=p.name||p.category||'';
      p.name=wiki;
      p.nameSource='material_overview';
      hit++;
    });
  }
  apply(inv.dyeProducts);
  apply(inv.interProducts);
  apply(inv.products);
  return hit;
}
function normalizeWorkshopId(val){
  return String(val == null ? '' : val).trim().replace(/工段/g,'').trim();
}
function hasWorkshopBreakdownValue(row){
  if(!row) return false;
  return Math.abs(Number(row.planned)||0)>0
    || Math.abs(Number(row.actual)||0)>0
    || Math.abs(Number(row.sap)||0)>0
    || Math.abs(Number(row.deviation)||0)>0;
}
/** 进度表产品行：有编码即保留（即使计划/入库为 0），避免 SAP 仅在系列明细时无法挂到工段 */
function keepWorkshopProductRow(row){
  if(!row) return false;
  if(String(row.code == null ? '' : row.code).trim()) return true;
  return hasWorkshopBreakdownValue(row);
}
function appendUniqueReasonText(base, reason){
  var text = String(base || '').trim();
  var next = String(reason || '').trim();
  if(!next) return text;
  if(!text) return next;
  var items = text.split('；').map(function(x){ return String(x || '').trim(); }).filter(Boolean);
  if(items.indexOf(next) >= 0) return text;
  items.push(next);
  return items.join('；');
}
function isAutoLikeFileName(name){
  return /(?:^|[_\-\s])auto(?:[_\-\s.]|$)/i.test(String(name || ''));
}
function getVisibleSheetNames(wb){
  if (!wb || !Array.isArray(wb.SheetNames)) return [];
  var meta = (wb.Workbook && Array.isArray(wb.Workbook.Sheets)) ? wb.Workbook.Sheets : [];
  return wb.SheetNames.filter(function(name, idx){
    var sheetMeta = meta[idx];
    return !sheetMeta || Number(sheetMeta.Hidden || 0) === 0;
  });
}
function parseWorkshopReasonOverridesFromSheetData(data, sheetName){
  if (!Array.isArray(data) || data.length <= 0) {
    return { sheetName: sheetName || '', overrides: {}, nonEmptyReasonCount: 0, matchedWorkshopCount: 0 };
  }
  function normalizeReasonText(value){
    var text = String(value == null ? '' : value).trim();
    return /[\u4e00-\u9fa5A-Za-z]/.test(text) ? text : '';
  }
  function normHead(v){
    return String(v == null ? '' : v).replace(/\s+/g,'').toLowerCase().replace(/[（）()\[\]【】]/g,'');
  }
  function detectHeaderRowIdx(){
    var bestIdx = -1;
    var bestScore = -1;
    var maxScan = Math.min(data.length, 40);
    for (var ri = 0; ri < maxScan; ri++) {
      var row = data[ri] || [];
      var s = row.map(normHead).join('|');
      var score = 0;
      if (s.indexOf('工段') >= 0) score += 3;
      if (s.indexOf('原因') >= 0 || s.indexOf('备注') >= 0) score += 2;
      if (s.indexOf('异常') >= 0 || s.indexOf('偏差') >= 0) score += 1;
      if (s.indexOf('分析') >= 0) score += 1;
      if (score > bestScore) { bestScore = score; bestIdx = ri; }
    }
    return bestScore > 0 ? bestIdx : -1;
  }
  var headerRowIdx = detectHeaderRowIdx();
  if (headerRowIdx < 0) {
    return { sheetName: sheetName || '', overrides: {}, nonEmptyReasonCount: 0, matchedWorkshopCount: 0 };
  }
  var header = data[headerRowIdx] || [];
  function findCol(keys, fallback){
    var ks = keys.map(function(x){ return normHead(x); });
    for (var ci = 0; ci < header.length; ci++) {
      var t = header[ci];
      if (t == null) continue;
      var s = normHead(t);
      if (!s) continue;
      var ok = true;
      for (var k = 0; k < ks.length; k++) {
        if (s.indexOf(ks[k]) < 0) { ok = false; break; }
      }
      if (ok) return ci;
    }
    return fallback;
  }
  var colWorkshop = findCol(['工段'], -1);
  if (colWorkshop < 0) colWorkshop = 0;
  var colReason = findCol(['异常','原因'], -1);
  if (colReason < 0) colReason = findCol(['偏差','原因'], -1);
  if (colReason < 0) colReason = findCol(['原因','分析'], -1);
  if (colReason < 0) colReason = findCol(['原因'], -1);
  if (colReason < 0) colReason = findCol(['备注'], -1);
  if (colReason < 0) {
    return { sheetName: sheetName || '', overrides: {}, nonEmptyReasonCount: 0, matchedWorkshopCount: 0 };
  }
  var overrides = {};
  var nonEmptyReasonCount = 0;
  for (var i = headerRowIdx + 1; i < data.length; i++) {
    var row = data[i];
    if (!row) continue;
    var wid = normalizeWorkshopId(row[colWorkshop]);
    var reason = normalizeReasonText(row[colReason]);
    if (reason) nonEmptyReasonCount++;
    if (!wid || !reason) continue;
    overrides[wid] = appendUniqueReasonText(overrides[wid], reason);
  }
  return {
    sheetName: sheetName || '',
    overrides: overrides,
    nonEmptyReasonCount: nonEmptyReasonCount,
    matchedWorkshopCount: Object.keys(overrides).length
  };
}
function parseWorkshopReasonOverridesFromWorkbook(wb){
  var sheetNames = wb && Array.isArray(wb.SheetNames) ? wb.SheetNames : [];
  var targetSheets = sheetNames.filter(function(name){
    var text = String(name || '');
    return text === '生产进度表' || text.indexOf('差异分析') >= 0;
  });
  if (targetSheets.length <= 0) throw new Error('未找到生产进度表/差异分析 sheet');
  var overrides = {};
  var nonEmptyReasonCount = 0;
  targetSheets.forEach(function(sheetName){
    var data = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {header: 1, defval: null});
    var parsed = parseWorkshopReasonOverridesFromSheetData(data, sheetName);
    nonEmptyReasonCount += parsed.nonEmptyReasonCount || 0;
    Object.keys(parsed.overrides || {}).forEach(function(wid){
      overrides[wid] = appendUniqueReasonText(overrides[wid], parsed.overrides[wid]);
    });
  });
  return {
    sheetName: targetSheets.join(' + '),
    overrides: overrides,
    nonEmptyReasonCount: nonEmptyReasonCount,
    matchedWorkshopCount: Object.keys(overrides).length
  };
}
function applyDeptExceptionOverrides(dept){
  if(!dept) return;
  var overrides = dept.manualExceptionMap || {};
  var workshops = dept.workshops || [];
  var map = {};
  workshops.forEach(function(w){
    var wid = normalizeWorkshopId(w && w.id);
    if(wid) map[wid] = w;
  });
  Object.keys(overrides).forEach(function(wid){
    if(map[wid] && overrides[wid]) map[wid].reason = String(overrides[wid] || '').trim();
  });
}
function parseExcelNumber(val){
  if(val===null||val===undefined||val==='') return 0;
  var n=Number(String(val).replace(/,/g,''));
  return isNaN(n)?0:n;
}
function parseExcelDate(val){
  if(!val) return null;
  if(val instanceof Date && !isNaN(val.getTime())) return val;
  if(typeof val==='number' && val>30000 && val<60000){
    var p=XLSX.SSF.parse_date_code(val);
    if(!p) return null;
    return new Date(p.y,p.m-1,p.d);
  }
  if(typeof val==='string'){
    var t=val.trim();
    var m=t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if(m){
      var y=Number(m[3]);
      if(y<100) y+=2000;
      return new Date(y,Number(m[1])-1,Number(m[2]));
    }
    var d=new Date(t);
    if(!isNaN(d.getTime())) return d;
  }
  return null;
}
function formatIsoDate(date){
  if(!(date instanceof Date) || isNaN(date.getTime())) return '';
  return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
}
function formatShortDate(date){
  if(!(date instanceof Date) || isNaN(date.getTime())) return '';
  return (date.getMonth()+1)+'/'+date.getDate();
}
function round2(n){ return Math.round((Number(n)||0)*100)/100; }
function preferSapValue(sapValue, oaValue){
  var sap = Number(sapValue) || 0;
  var oa = Number(oaValue) || 0;
  return Math.abs(sap) > 0 ? sap : oa;
}
function recalcMonthlyActualFromDaily(monthly, daily){
  var next = cloneData((monthly && monthly.length) ? monthly : buildEmptyMonthly());
  if(!next.length) next = buildEmptyMonthly();
  var actualMap = {};
  (daily || []).forEach(function(row){
    var mon = serialToMonth(row && row.date);
    if(mon < 1 || mon > 12) return;
    actualMap[mon] = round2((actualMap[mon] || 0) + (Number(row.actualIn) || 0));
  });
  next.forEach(function(item, idx){
    var mon = Number(item && item.month) || (idx + 1);
    item.month = mon;
    item.actual = round2(actualMap[mon] || 0);
  });
  return next;
}
function mergeDailySupplement(baseDaily, supplementDaily){
  var map = {};
  (baseDaily || []).forEach(function(row){
    var key = Number(row && row.date) || 0;
    if(!key) return;
    map[key] = cloneData(row);
  });
  (supplementDaily || []).forEach(function(row){
    var key = Number(row && row.date) || 0;
    if(!key) return;
    if(!map[key]){
      map[key] = cloneData(row);
      return;
    }
    var base = map[key];
    ['sapIn','actualIn','planIn','ship','cumActual','cumPlan'].forEach(function(field){
      var baseVal = Number(base && base[field]) || 0;
      var nextVal = Number(row && row[field]) || 0;
      if(Math.abs(baseVal) <= 0 && Math.abs(nextVal) > 0){
        base[field] = round2(nextVal);
      }
    });
  });
  return Object.values(map).sort(function(a,b){ return (Number(a && a.date) || 0) - (Number(b && b.date) || 0); }).map(function(row){
    var next = cloneData(row);
    next.sapIn = round2(Number(next.sapIn) || 0);
    next.actualIn = round2(Number(next.actualIn) || 0);
    next.planIn = round2(Number(next.planIn) || 0);
    next.ship = round2(Number(next.ship) || 0);
    next.cumActual = round2(Number(next.cumActual) || 0);
    next.cumPlan = round2(Number(next.cumPlan) || 0);
    next.diff = round2((Number(next.actualIn) || 0) - (Number(next.planIn) || 0));
    return next;
  });
}
function cloneBreakdownRows(rows){
  return (rows || []).map(function(row){ return Object.assign({}, row); });
}
function sumBreakdownField(rows, field){
  return round2((rows || []).reduce(function(sum, row){
    return sum + (Number(row && row[field]) || 0);
  }, 0));
}
function backfillBreakdownSap(rows, totalSap){
  var list = cloneBreakdownRows(rows);
  var sapTotal = round2(Number(totalSap) || 0);
  if(!list.length || sapTotal <= 0) return list;
  if(sumBreakdownField(list, 'sap') > 0) return list;
  var actualTotal = sumBreakdownField(list, 'actual');
  var plannedTotal = sumBreakdownField(list, 'planned');
  var weightField = actualTotal > 0 ? 'actual' : (plannedTotal > 0 ? 'planned' : '');
  var denominator = weightField ? sumBreakdownField(list, weightField) : 0;
  if(denominator <= 0) return list;
  var allocated = 0;
  return list.map(function(row, idx){
    var next = Object.assign({}, row);
    var isLast = idx === list.length - 1;
    var weight = (Number(next && next[weightField]) || 0) / denominator;
    var sap = isLast ? round2(sapTotal - allocated) : round2(sapTotal * weight);
    allocated = round2(allocated + sap);
    next.sap = sap;
    return next;
  });
}
/** 手工补充只回填 OA actual，绝不覆盖 auto 的 sap */
function mergeBreakdownActualOnly(baseRows, supplementRows, getKey){
  var baseList = cloneBreakdownRows(baseRows);
  var supplementMap = {};
  (supplementRows || []).forEach(function(row){
    var key = getKey(row);
    if(!key) return;
    supplementMap[key] = row;
  });
  return baseList.map(function(row){
    var key = getKey(row);
    var supplement = key ? supplementMap[key] : null;
    var next = Object.assign({}, row);
    var baseActual = Number(next && next.actual) || 0;
    var manualActual = Number(supplement && supplement.actual) || 0;
    if(Math.abs(baseActual) <= 0 && Math.abs(manualActual) > 0){
      next.actual = round2(manualActual);
    }
    // 保留 base.sap；若 base 无 sap 而手工有，才补
    var baseSap = Number(next && next.sap) || 0;
    var manualSap = Number(supplement && supplement.sap) || 0;
    if(Math.abs(baseSap) <= 0 && Math.abs(manualSap) > 0){
      next.sap = round2(manualSap);
    }
    var used = preferSapValue(next.sap, next.actual);
    next.deviation = round2(used - (Number(next.planned) || 0));
    return next;
  });
}
function replaceMonthlyPlansByMonths(existingPlans, incomingPlans){
  var months = Array.from(new Set((incomingPlans || []).map(function(p){ return Number(p && p.month) || 0; }).filter(function(m){ return m > 0; })));
  if(!months.length) return (existingPlans || []).slice();
  var keep = (existingPlans || []).filter(function(p){ return months.indexOf(Number(p && p.month) || 0) < 0; });
  return keep.concat((incomingPlans || []).map(function(p){ return Object.assign({}, p); }));
}
function mergeWorkshopSupplement(baseWorkshops, supplementWorkshops){
  var mergedMap = {};
  (baseWorkshops || []).forEach(function(w){
    var wid = normalizeWorkshopId(w && w.id);
    if(!wid) return;
    mergedMap[wid] = Object.assign({}, w, {
      categories: (w && w.categories || []).slice(),
      details: cloneBreakdownRows(w && w.details),
      products: cloneBreakdownRows(w && w.products)
    });
  });
  (supplementWorkshops || []).forEach(function(sw){
    var wid = normalizeWorkshopId(sw && sw.id);
    if(!wid) return;
    var base = mergedMap[wid];
    if(!base){
      // 仅手工有的工段：可新增，但 sap 仍按手工（通常为 0）
      mergedMap[wid] = Object.assign({}, sw, {
        id: wid,
        categories: (sw && sw.categories || []).slice(),
        details: cloneBreakdownRows(sw && sw.details),
        products: cloneBreakdownRows(sw && sw.products)
      });
      return;
    }
    var manualActual = Number(sw && sw.actual) || 0;
    var baseActual = Number(base && base.actual) || 0;
    var baseSap = Number(base && base.sap) || 0;
    var next = Object.assign({}, base, {
      id: wid,
      category: String(base.category || (sw && sw.category) || '').trim(),
      zone: String(base.zone || (sw && sw.zone) || '').trim(),
      // 计划以手工月度生产计划为准，工段级 planned 不在这里被手工进度表覆盖
      planned: round2(Number(base.planned) || 0),
      reason: appendUniqueReasonText(sw && sw.reason, base && base.reason)
    });
    next.details = mergeBreakdownActualOnly(base && base.details, sw && sw.details, function(row){
      return String(row && row.category || '').trim();
    });
    next.products = mergeBreakdownActualOnly(base && base.products, sw && sw.products, function(row){
      var code = String(row && row.code || '').trim();
      var category = String(row && row.category || '').trim();
      return code ? (code + '|' + category) : '';
    });
    if(!(next.categories && next.categories.length) && (sw && sw.categories || []).length > 0){
      next.categories = (sw.categories || []).slice();
    }
    var detailActual = sumBreakdownField(next.details, 'actual');
    var productActual = sumBreakdownField(next.products, 'actual');
    var actual = Math.abs(productActual) > 0 ? productActual
      : Math.abs(detailActual) > 0 ? detailActual
      : (Math.abs(baseActual) <= 0 && Math.abs(manualActual) > 0 ? manualActual : baseActual);
    // SAP 永远优先保留 auto/base
    var sap = baseSap;
    if(Math.abs(sap) <= 0){
      sap = sumBreakdownField(next.products, 'sap') || sumBreakdownField(next.details, 'sap') || (Number(sw && sw.sap) || 0);
    }
    next.actual = round2(actual);
    next.sap = round2(sap);
    next.details = backfillBreakdownSap(next.details, next.sap);
    next.products = backfillBreakdownSap(next.products, next.sap);
    var used = preferSapValue(next.sap, next.actual);
    next.deviation = round2(used - (Number(next.planned) || 0));
    next.deviationRate = next.planned > 0 ? round2(next.deviation / next.planned * 100) : 0;
    mergedMap[wid] = next;
  });
  return Object.values(mergedMap).sort(function(a,b){
    return String(a.id || '').localeCompare(String(b.id || ''), 'zh-Hans-CN', { numeric: true });
  });
}
function applyManualDeptSupplement(baseDept, manualDept, manualFileName){
  if(!baseDept || !manualDept) return;
  var nowIso = new Date().toISOString();
  if((manualDept.daily || []).length > 0){
    baseDept.daily = mergeDailySupplement(baseDept.daily || [], manualDept.daily || []);
  }
  if((manualDept.monthly || []).length > 0){
    if(!(baseDept.monthly || []).length){
      baseDept.monthly = cloneData(manualDept.monthly);
    } else if((manualDept.daily || []).length > 0 || (baseDept.daily || []).length > 0){
      // 只回填 OA actual，绝不覆盖 dye(SAP)
      baseDept.monthly = recalcMonthlyActualFromDaily(baseDept.monthly || manualDept.monthly, baseDept.daily || []);
    } else {
      baseDept.monthly = (baseDept.monthly || []).map(function(item, idx){
        var manualItem = (manualDept.monthly || [])[idx] || {};
        var next = Object.assign({}, item);
        if(Math.abs(Number(next.actual) || 0) <= 0 && Math.abs(Number(manualItem.actual) || 0) > 0){
          next.actual = round2(Number(manualItem.actual) || 0);
        }
        return next;
      });
    }
  } else if((baseDept.daily || []).length > 0) {
    baseDept.monthly = recalcMonthlyActualFromDaily(baseDept.monthly || buildEmptyMonthly(), baseDept.daily || []);
  }
  // 手工补充版：按月替换月度生产计划（即使没有生产进度表也要写）
  if((manualDept.monthlyPlan || []).length > 0){
    baseDept.monthlyPlan = replaceMonthlyPlansByMonths(baseDept.monthlyPlan || [], manualDept.monthlyPlan || []);
    baseDept.planFileName = String(manualFileName || '') + '（手工补充）';
    baseDept.planSourceFileName = String(manualFileName || '');
    baseDept.planSourceUpdatedAt = nowIso;
    var months = (manualDept.monthlyPlan || []).map(function(p){ return Number(p && p.month) || 0; }).filter(Boolean);
    if(months.length) baseDept.planMonthImported = Math.max.apply(null, months);
  }
  if((manualDept.workshops || []).length > 0){
    // 合并工段时保留 base 的 SAP，手工只补 OA/计划/原因
    baseDept.workshops = mergeWorkshopSupplement(baseDept.workshops || [], manualDept.workshops || []);
  }
  if(manualFileName) baseDept.manualSupplementFileName = manualFileName;
}
