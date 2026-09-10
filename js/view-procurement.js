function procurementStatusMeta(status){
  switch(String(status||'')){
    case '缺口': return { color:'var(--danger)', bg:'rgba(247,94,94,0.12)' };
    case '低于安全库存': return { color:'var(--warning)', bg:'rgba(247,185,79,0.12)' };
    case '超储': return { color:'var(--success)', bg:'rgba(62,207,142,0.12)' };
    case '不备安全库存': return { color:'var(--text-dim)', bg:'rgba(148,163,184,0.12)' };
    case '缺对账快照':
    case '缺SAP明细': return { color:'var(--purple)', bg:'rgba(168,85,247,0.12)' };
    default: return { color:'var(--primary)', bg:'rgba(79,110,247,0.12)' };
  }
}
function ensureArray(val){
  if(Array.isArray(val)) return val;
  if(val == null || val === '') return [];
  if(typeof val === 'object') return Object.values(val);
  return [val];
}
function normalizeMaterialKey(oldCode, materialCode){
  var oldVal=String(oldCode == null ? '' : oldCode).trim().toUpperCase();
  var matVal=String(materialCode == null ? '' : materialCode).trim().toUpperCase();
  return oldVal || matVal;
}
function isRawMaterialSummaryKey(key){
  var text=String(key == null ? '' : key).trim().toUpperCase();
  return /^(总计|合计|小计|TOTAL)$/.test(text);
}
function addNonEmptySet(set, value){
  var text=String(value == null ? '' : value).trim();
  if(text) set.add(text);
}
function makeMaterialAccumulator(key){
  return {
    key:key,
    materialCodes:new Set(),
    names:new Set(),
    plants:new Set(),
    locations:new Set(),
    suppliers:new Set(),
    units:new Set(),
    availableKg:0,
    totalKg:0,
    safeStockKg:0,
    minSafeStockKg:0,
    price:0,
    purchaseLeadDays:0,
    rowCount:0
  };
}
function finalizeMaterialAccumulator(acc){
  var materialCodes=Array.from(acc.materialCodes);
  return {
    key:acc.key,
    materialCodes:materialCodes,
    materialCode:materialCodes[0] || '',
    name:Array.from(acc.names)[0] || acc.key,
    names:Array.from(acc.names),
    plants:Array.from(acc.plants),
    locations:Array.from(acc.locations),
    suppliers:Array.from(acc.suppliers),
    units:Array.from(acc.units),
    availableKg:round2(acc.availableKg),
    totalKg:round2(acc.totalKg),
    available:round2((Number(acc.availableKg) || 0) / 1000),
    total:round2((Number(acc.totalKg) || 0) / 1000),
    safeStockKg:round2(acc.safeStockKg),
    safeStock:round2((Number(acc.safeStockKg) || 0) / 1000),
    minSafeStockKg:round2(acc.minSafeStockKg),
    minSafeStock:round2((Number(acc.minSafeStockKg) || 0) / 1000),
    price:round2(acc.price),
    purchaseLeadDays:round2(acc.purchaseLeadDays),
    rowCount:acc.rowCount
  };
}
function aggregateMaterialRows(rows, cfg){
  var map=new Map();
  for(var i=cfg.startRow || 1; i<rows.length; i++){
    var row=rows[i] || [];
    var materialCode=String(row[cfg.materialCodeCol] || '').trim();
    var oldCode=String(row[cfg.oldCodeCol] || '').trim();
    var key=normalizeMaterialKey(oldCode, materialCode);
    if(!key) continue;
    var acc=map.get(key);
    if(!acc){
      acc=makeMaterialAccumulator(key);
      map.set(key, acc);
    }
    addNonEmptySet(acc.materialCodes, materialCode);
    addNonEmptySet(acc.names, row[cfg.nameCol]);
    addNonEmptySet(acc.plants, row[cfg.plantCol]);
    addNonEmptySet(acc.locations, row[cfg.locationCol]);
    addNonEmptySet(acc.suppliers, row[cfg.supplierCol]);
    addNonEmptySet(acc.units, row[cfg.unitCol]);
    acc.availableKg += Number(row[cfg.availableCol]) || 0;
    acc.totalKg += Number(row[cfg.totalCol]) || 0;
    acc.safeStockKg = Math.max(acc.safeStockKg, Number(row[cfg.safeStockCol]) || 0);
    acc.minSafeStockKg = Math.max(acc.minSafeStockKg, Number(row[cfg.minSafeStockCol]) || 0);
    acc.price = Math.max(acc.price, Number(row[cfg.priceCol]) || 0);
    acc.purchaseLeadDays = Math.max(acc.purchaseLeadDays, Number(row[cfg.leadTimeCol]) || 0);
    acc.rowCount += 1;
  }
  var items=Array.from(map.values()).map(finalizeMaterialAccumulator);
  return { items:items, map:new Map(items.map(function(item){ return [item.key, item]; })) };
}
function emptyRawMaterialSource(kind){
  return { kind:kind, loaded:false, fileName:'', sheetName:'', month:0, items:[], monitorLgorts:[], monthFollow:null, updatedAt:'' };
}
function getRawFollowMonth(){
  var m=Number(typeof activeMonth==='number'?activeMonth:(typeof currentMonth==='number'?currentMonth:0))||0;
  return m>0?m:((new Date()).getMonth()+1);
}
function getRawFollowPack(month){
  var m=month!=null?Number(month):getRawFollowMonth();
  var bag=((store.rawMaterials||{}).followByMonth)||{};
  return bag[String(m)] || bag[m] || null;
}
function getRawFollowSummary(month){
  var pack=getRawFollowPack(month);
  if(!pack || !pack.items){
    return { month:getRawFollowMonth(), loaded:false, itemCount:0, totalDemand:0, totalPlan:0, fileName:'' };
  }
  var totalDemand=0, totalPlan=0, n=0;
  Object.keys(pack.items).forEach(function(k){
    var f=pack.items[k]||{};
    totalDemand+=Number(f.demand)||0;
    totalPlan+=Number(f.purchasePlan)||0;
    n+=1;
  });
  return {
    month:Number(pack.month)||getRawFollowMonth(),
    loaded:true,
    itemCount:n,
    totalDemand:round2(totalDemand),
    totalPlan:round2(totalPlan),
    fileName:pack.fileName||'',
    updatedAt:pack.updatedAt||''
  };
}
function attachRawFollowFields(item, month){
  var pack=getRawFollowPack(month);
  var f=pack && pack.items ? (pack.items[item.key] || pack.items[String(item.key||'').toUpperCase()] || null) : null;
  item.followDemand=f ? Number(f.demand) : null;
  item.followPlan=f ? Number(f.purchasePlan) : null;
  item.followMatched=!!f;
  return item;
}
function getRawMaterialSources(){
  store.rawMaterials = store.rawMaterials || { loaded:false, stockFileName:'', reportFileName:'', planFileName:'', safeStockFileName:'', summary:{}, items:[] };
  if(!store.rawMaterials.sources){
    store.rawMaterials.sources = {
      stock: emptyRawMaterialSource('stock'),
      report: emptyRawMaterialSource('report'),
      plan: emptyRawMaterialSource('plan'),
      constraint: emptyRawMaterialSource('constraint')
    };
  }
  ['stock','report','plan','constraint'].forEach(function(key){
    var src=store.rawMaterials.sources[key];
    if(!src || typeof src !== 'object'){
      store.rawMaterials.sources[key] = emptyRawMaterialSource(key);
    } else {
      src.kind = key;
      if(!Array.isArray(src.items)) src.items = [];
      if(typeof src.loaded !== 'boolean') src.loaded = !!src.fileName || src.items.length > 0;
      if(src.month == null) src.month = 0;
      if(!src.sheetName) src.sheetName = '';
      if(!src.fileName) src.fileName = '';
      if(!Array.isArray(src.monitorLgorts)) src.monitorLgorts = [];
      if(!src.updatedAt) src.updatedAt = '';
    }
  });
  return store.rawMaterials.sources;
}
function deriveProcurementStatus(item){
  var safeGap = item.safeGap == null ? null : Number(item.safeGap || 0);
  var compareGap = Number(item.compareGap || 0);
  if(safeGap != null && safeGap < 0) return '低于安全库存';
  if(item.planMatched && compareGap < 0) return '缺口';
  if(item.planMatched && compareGap > 0) return '超储';
  if(item.constraintMatched && Number(item.safeStockKg || 0) === 0) return '不备安全库存';
  return '正常';
}
function parseRawMaterialStockWorkbook(wb, fileName){
  var sheet=wb.SheetNames[0];
  var rows=XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header:1, defval:null });
  var result=aggregateMaterialRows(rows, {
    startRow:1,
    materialCodeCol:0,
    nameCol:1,
    locationCol:5,
    availableCol:6,
    totalCol:7,
    unitCol:10,
    oldCodeCol:19,
    plantCol:27,
    supplierCol:103,
    priceCol:44,
    safeStockCol:46,
    minSafeStockCol:47,
    leadTimeCol:49
  });
  return {
    kind:'stock',
    loaded:true,
    fileName:fileName,
    sheetName:sheet,
    itemCount:result.items.length,
    items:result.items
  };
}
function parseRawMaterialReportWorkbook(wb, fileName){
  var sheet=wb.SheetNames[0];
  var rows=XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header:1, defval:null });
  var result=aggregateMaterialRows(rows, {
    startRow:1,
    materialCodeCol:0,
    nameCol:1,
    locationCol:8,
    availableCol:4,
    totalCol:6,
    unitCol:10,
    oldCodeCol:19,
    plantCol:7,
    supplierCol:100,
    priceCol:41,
    safeStockCol:43,
    minSafeStockCol:44,
    leadTimeCol:46
  });
  return {
    kind:'report',
    loaded:true,
    fileName:fileName,
    sheetName:sheet,
    itemCount:result.items.length,
    items:result.items
  };
}
function parseRawMaterialPlanWorkbook(wb, fileName){
  var sheet=wb.SheetNames[0];
  var rows=XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header:1, defval:null });
  var items=[];
  for(var i=1; i<rows.length; i++){
    var row=rows[i] || [];
    var key=normalizeMaterialKey(row[0], '');
    if(!key || isRawMaterialSummaryKey(key)) continue;
    items.push({
      key:key,
      needKg:round2(row[1]),
      need:round2((Number(row[1]) || 0) / 1000),
      planInventoryKg:round2(row[2]),
      planInventory:round2((Number(row[2]) || 0) / 1000),
      safeStockKg:round2(row[3]),
      safeStock:round2((Number(row[3]) || 0) / 1000),
      formulaKg:round2(row[4]),
      formula:round2((Number(row[4]) || 0) / 1000),
      purchasePlan:round2(row[5]),
      remark:String(row[6] || '').trim()
    });
  }
  return {
    kind:'plan',
    loaded:true,
    fileName:fileName,
    sheetName:sheet,
    month:(function(){
      var m=String(fileName || '').match(/(1[0-2]|[1-9])月/);
      return m ? Number(m[1]) : 0;
    })(),
    itemCount:items.length,
    items:items
  };
}
function parseRawMonthFollowSheetRows(rows, fileName){
  if(!rows || !rows.length) return null;
  var header=(rows[0]||[]).map(function(v){ return String(v==null?'':v).replace(/\s+/g,' ').trim(); });
  var codeCol=-1, demandCol=-1, planCol=-1, month=0;
  header.forEach(function(h, i){
    if(/旧物料编码/.test(h)) codeCol=i;
    var dm=h.match(/(\d{1,2})\s*月(?:份)?\s*需求/);
    if(dm){ demandCol=i; month=Number(dm[1])||month; }
    var pm=h.match(/(\d{1,2})\s*月(?:份)?\s*采购计划/);
    if(pm){ planCol=i; month=Number(pm[1])||month; }
  });
  if(codeCol<0 || demandCol<0 || planCol<0 || !month) return null;
  var items={};
  var count=0;
  for(var i=1;i<rows.length;i++){
    var row=rows[i]||[];
    var key=normalizeMaterialKey(row[codeCol], '');
    if(!key || isRawMaterialSummaryKey(key)) continue;
    items[key]={ demand:round2(row[demandCol]), purchasePlan:round2(row[planCol]) };
    count+=1;
  }
  if(!count) return null;
  return {
    month:month,
    fileName:fileName||'',
    itemCount:count,
    items:items,
    updatedAt:new Date().toISOString()
  };
}
function parseRawMaterialSafeStockWorkbook(wb, fileName){
  var sheet=wb.SheetNames[0];
  var rows=XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header:1, defval:null });
  var items=[];
  var lgorts=[];
  var lgortSet={};
  var monthFollow=null;
  for(var si=1; si<wb.SheetNames.length; si++){
    var locRows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[si]], { header:1, defval:null });
    for(var li=1; li<locRows.length; li++){
      var lv=locRows[li] && locRows[li][4];
      var loc=lv!=null ? String(lv).trim() : '';
      if(loc && !lgortSet[loc]){ lgortSet[loc]=1; lgorts.push(loc); }
    }
    if(!monthFollow) monthFollow=parseRawMonthFollowSheetRows(locRows, fileName);
  }
  if(!monthFollow) monthFollow=parseRawMonthFollowSheetRows(rows, fileName);
  for(var i=1; i<rows.length; i++){
    var row=rows[i] || [];
    var key=normalizeMaterialKey(row[0], '');
    if(!key || isRawMaterialSummaryKey(key)) continue;
    var leadRaw=row[1];
    var purchaseLeadDays=0;
    if(typeof leadRaw==='number') purchaseLeadDays=leadRaw;
    else {
      var m=String(leadRaw||'').match(/(\d+(?:\.\d+)?)/);
      purchaseLeadDays=m ? Number(m[1]) : 0;
    }
    items.push({
      key:key,
      purchaseLeadDays:round2(purchaseLeadDays),
      supplier:String(row[2]||'').replace(/\s+/g,' ').trim(),
      minOrderKg:round2(row[3]),
      minOrder:round2((Number(row[3])||0)/1000),
      yearDemandKg:round2(row[4]),
      yearDemand:round2((Number(row[4])||0)/1000),
      monthDemandKg:round2(row[5]),
      monthDemand:round2((Number(row[5])||0)/1000),
      safeStockKg:round2(row[6]),
      safeStock:round2((Number(row[6])||0)/1000),
      price:round2(row[7]),
      oilLinked:/是|Y|YES/i.test(String(row[8]||'').trim()),
      exclusive:/是|Y|YES/i.test(String(row[9]||'').trim()),
      packaging:String(row[10]||'').replace(/\s+/g,' ').trim(),
      spec:String(row[12]||'').replace(/\s+/g,' ').trim(),
      storagePlace:String(row[13]||'').replace(/\s+/g,' ').trim(),
      remark:String(row[14]||'').replace(/\s+/g,' ').trim()
    });
  }
  return {
    kind:'constraint',
    loaded:true,
    fileName:fileName,
    sheetName:sheet,
    itemCount:items.length,
    items:items,
    monitorLgorts:lgorts,
    monthFollow:monthFollow||null,
    updatedAt:new Date().toISOString()
  };
}
function buildRawMaterialDataFromSources(stock, report, plan, constraint){
  stock = stock && stock.loaded ? stock : emptyRawMaterialSource('stock');
  report = report && report.loaded ? report : emptyRawMaterialSource('report');
  plan = plan && plan.loaded ? plan : emptyRawMaterialSource('plan');
  constraint = constraint && constraint.loaded ? constraint : emptyRawMaterialSource('constraint');
  var stockMap=new Map((stock.items || []).map(function(item){ return [item.key, item]; }));
  var reportMap=new Map((report.items || []).map(function(item){ return [item.key, item]; }));
  var planMap=new Map((plan.items || []).map(function(item){ return [item.key, item]; }));
  var constraintMap=new Map((constraint.items || []).map(function(item){ return [item.key, item]; }));
  var allKeys=new Set();
  if(constraint.loaded){
    constraintMap.forEach(function(_v,k){ allKeys.add(k); });
    stockMap.forEach(function(_v,k){ allKeys.add(k); });
  } else {
    stockMap.forEach(function(_v,k){ allKeys.add(k); });
    reportMap.forEach(function(_v,k){ allKeys.add(k); });
    planMap.forEach(function(_v,k){ allKeys.add(k); });
  }
  var items=Array.from(allKeys).map(function(key){
    var stockItem=stockMap.get(key) || null;
    var reportItem=reportMap.get(key) || null;
    var planItem=planMap.get(key) || null;
    var cItem=constraintMap.get(key) || null;
    var live=stockItem || reportItem || { availableKg:0, totalKg:0, available:0, total:0, name:key, price:0, purchaseLeadDays:0, materialCodes:[], plants:[], locations:[], suppliers:[], units:[] };
    var safeStockKg=Math.max(
      Number(cItem && cItem.safeStockKg) || 0,
      Number(planItem && planItem.safeStockKg) || 0,
      Number(stockItem && stockItem.safeStockKg) || 0,
      Number(reportItem && reportItem.safeStockKg) || 0
    );
    var compareStatus='single_source';
    if(report.loaded && stockItem && reportItem){
      compareStatus = (round2((stockItem.availableKg || 0) - (reportItem.availableKg || 0)) === 0 && round2((stockItem.totalKg || 0) - (reportItem.totalKg || 0)) === 0) ? 'exact' : 'diff';
    } else if(report.loaded && stockItem){
      compareStatus='only_stock';
    } else if(report.loaded && reportItem){
      compareStatus='only_report';
    }
    var compareGapKg=planItem ? round2((live.availableKg || 0) - (planItem.planInventoryKg || 0)) : null;
    var safeGapKg=(cItem || safeStockKg > 0) ? round2((live.availableKg || 0) - safeStockKg) : null;
    var diffAvailableKg=(stockItem && reportItem) ? round2((stockItem.availableKg || 0) - (reportItem.availableKg || 0)) : null;
    var diffTotalKg=(stockItem && reportItem) ? round2((stockItem.totalKg || 0) - (reportItem.totalKg || 0)) : null;
    var nameFromStock=live.name && live.name !== key ? live.name : '';
    var item={
      key:key,
      materialCode:live.materialCode || key,
      materialCodes:live.materialCodes || [],
      name:nameFromStock || key,
      availableKg:round2(live.availableKg || 0),
      totalKg:round2(live.totalKg || 0),
      available:round2((Number(live.availableKg) || 0) / 1000),
      total:round2((Number(live.totalKg) || 0) / 1000),
      unit:(live.units && live.units[0]) || 'KG',
      safeStockKg:safeStockKg,
      safeStock:round2(safeStockKg / 1000),
      planInventoryKg:round2(planItem && planItem.planInventoryKg),
      planInventory:round2((Number(planItem && planItem.planInventoryKg) || 0) / 1000),
      needKg:round2((cItem && cItem.monthDemandKg) || (planItem && planItem.needKg)),
      need:round2(((Number(cItem && cItem.monthDemandKg) || Number(planItem && planItem.needKg) || 0)) / 1000),
      yearDemandKg:round2(cItem && cItem.yearDemandKg),
      yearDemand:round2((Number(cItem && cItem.yearDemandKg) || 0) / 1000),
      formulaKg:round2(planItem && planItem.formulaKg),
      formula:round2((Number(planItem && planItem.formulaKg) || 0) / 1000),
      purchasePlan:round2(planItem && planItem.purchasePlan),
      price:round2((cItem && cItem.price) || live.price || 0),
      purchaseLeadDays:round2((cItem && cItem.purchaseLeadDays) || live.purchaseLeadDays || 0),
      plants:live.plants || [],
      locations:live.locations || [],
      suppliers:cItem && cItem.supplier ? [cItem.supplier] : (live.suppliers || []),
      exclusive:!!(cItem && cItem.exclusive),
      oilLinked:!!(cItem && cItem.oilLinked),
      packaging:(cItem && cItem.packaging) || '',
      spec:(cItem && cItem.spec) || '',
      storagePlace:(cItem && cItem.storagePlace) || '',
      minOrderKg:round2(cItem && cItem.minOrderKg),
      minOrder:round2((Number(cItem && cItem.minOrderKg) || 0) / 1000),
      planMatched:!!planItem,
      constraintMatched:!!cItem,
      compareStatus:compareStatus,
      diffAvailableKg:diffAvailableKg,
      diffAvailable:round2((Number(diffAvailableKg) || 0) / 1000),
      diffTotalKg:diffTotalKg,
      diffTotal:round2((Number(diffTotalKg) || 0) / 1000),
      reportAvailableKg:round2(reportItem && reportItem.availableKg),
      reportAvailable:round2((Number(reportItem && reportItem.availableKg) || 0) / 1000),
      reportTotalKg:round2(reportItem && reportItem.totalKg),
      reportTotal:round2((Number(reportItem && reportItem.totalKg) || 0) / 1000),
      compareGapKg:compareGapKg,
      compareGap:compareGapKg==null?null:round2((Number(compareGapKg) || 0) / 1000),
      safeGapKg:safeGapKg,
      safeGap:safeGapKg==null?null:round2((Number(safeGapKg) || 0) / 1000),
      remark:String((cItem && cItem.remark) || (planItem && planItem.remark) || '').trim()
    };
    item.status = deriveProcurementStatus(item);
    return item;
  }).sort(function(a, b){
    var riskA=(a.safeGap != null && a.safeGap < 0 ? 200000 : 0) + (a.exclusive && a.safeGap != null && a.safeGap < 0 ? 50000 : 0) + (a.compareGap != null && a.compareGap < 0 ? 10000 : 0) + Math.abs(Number(a.safeGap || 0)) + Math.abs(Number(a.compareGap || 0));
    var riskB=(b.safeGap != null && b.safeGap < 0 ? 200000 : 0) + (b.exclusive && b.safeGap != null && b.safeGap < 0 ? 50000 : 0) + (b.compareGap != null && b.compareGap < 0 ? 10000 : 0) + Math.abs(Number(b.safeGap || 0)) + Math.abs(Number(b.compareGap || 0));
    return riskB - riskA;
  });
  var watchedCount=items.filter(function(item){ return item.constraintMatched && Number(item.safeStockKg || 0) > 0; }).length;
  var safeOkCount=items.filter(function(item){ return item.constraintMatched && Number(item.safeStockKg || 0) > 0 && !(item.safeGap != null && Number(item.safeGap) < 0); }).length;
  var followByMonth={};
  if(constraint.monthFollow && constraint.monthFollow.month){
    var pack=constraint.monthFollow;
    followByMonth[String(pack.month)]={
      month:pack.month,
      fileName:pack.fileName || constraint.fileName || '',
      updatedAt:pack.updatedAt || constraint.updatedAt || '',
      itemCount:pack.itemCount || Object.keys(pack.items || {}).length,
      items:pack.items || {}
    };
  }
  return {
    loaded:stock.loaded || report.loaded || plan.loaded || constraint.loaded,
    stockFileName:stock.fileName || '',
    reportFileName:report.fileName || '',
    planFileName:plan.fileName || '',
    safeStockFileName:constraint.fileName || '',
    planMonth:plan.month || 0,
    monitorLgorts:(constraint.monitorLgorts && constraint.monitorLgorts.length) ? constraint.monitorLgorts.slice() : [],
    constraintUpdatedAt:constraint.updatedAt || '',
    followByMonth:followByMonth,
    summary:{
      totalAvailable:round2(items.reduce(function(s, item){ return s + (Number(item.available) || 0); }, 0)),
      totalPlanInventory:round2(items.reduce(function(s, item){ return s + (Number(item.planInventory) || 0); }, 0)),
      totalNeed:round2(items.reduce(function(s, item){ return s + (Number(item.need) || 0); }, 0)),
      totalPurchasePlan:round2(items.reduce(function(s, item){ return s + (Number(item.purchasePlan) || 0); }, 0)),
      totalSafeStock:round2(items.reduce(function(s, item){ return s + (Number(item.safeStock) || 0); }, 0)),
      matchedPlanCount:items.filter(function(item){ return item.planMatched; }).length,
      constraintCount:items.filter(function(item){ return item.constraintMatched; }).length,
      shortageCount:items.filter(function(item){ return item.planMatched && Number(item.compareGap || 0) < 0; }).length,
      safeRiskCount:items.filter(function(item){ return item.safeGap != null && Number(item.safeGap || 0) < 0; }).length,
      exclusiveRiskCount:items.filter(function(item){ return item.exclusive && item.safeGap != null && Number(item.safeGap || 0) < 0; }).length,
      exclusiveCount:items.filter(function(item){ return item.exclusive; }).length,
      zeroSafeCount:items.filter(function(item){ return item.constraintMatched && Number(item.safeStockKg || 0) === 0; }).length,
      watchedCount:watchedCount,
      safeOkCount:safeOkCount,
      coverPct:watchedCount ? round2(safeOkCount / watchedCount * 100) : null,
      overStockCount:items.filter(function(item){ return item.planMatched && Number(item.compareGap || 0) > 0; }).length,
      compareExactCount:report.loaded ? items.filter(function(item){ return item.compareStatus === 'exact'; }).length : 0,
      compareDiffCount:report.loaded ? items.filter(function(item){ return item.compareStatus === 'diff'; }).length : 0,
      onlyStockCount:report.loaded ? items.filter(function(item){ return item.compareStatus === 'only_stock'; }).length : 0,
      onlyReportCount:report.loaded ? items.filter(function(item){ return item.compareStatus === 'only_report'; }).length : 0
    },
    items:items
  };
}
function rebuildRawMaterialStoreFromSources(){
  var raw=store.rawMaterials || {};
  var sources=getRawMaterialSources();
  var built=buildRawMaterialDataFromSources(sources.stock, sources.report, sources.plan, sources.constraint);
  var prevFollow=raw.followByMonth && typeof raw.followByMonth==='object' ? raw.followByMonth : {};
  var nextFollow={};
  Object.keys(prevFollow).forEach(function(k){ nextFollow[k]=prevFollow[k]; });
  Object.keys(built.followByMonth || {}).forEach(function(k){ nextFollow[k]=built.followByMonth[k]; });
  raw.loaded=built.loaded;
  raw.stockFileName=built.stockFileName;
  raw.reportFileName=built.reportFileName;
  raw.planFileName=built.planFileName;
  raw.safeStockFileName=built.safeStockFileName;
  raw.planMonth=built.planMonth;
  raw.monitorLgorts=built.monitorLgorts || [];
  raw.constraintUpdatedAt=built.constraintUpdatedAt || '';
  raw.followByMonth=nextFollow;
  raw.summary=built.summary;
  raw.items=built.items;
  raw.sources=sources;
  store.rawMaterials=raw;
  saveStore({ publish: true });
  showView(activeView);
  updateSavedBadge();
  return built;
}
function processRawMaterialFile(file, targetKey){
  var reader=new FileReader();
  reader.onload=function(e){
    try{
      var wb=XLSX.read(e.target.result, { type:'array' });
      var parsed=null;
      var label='';
      if(targetKey === 'rawStock'){
        parsed=parseRawMaterialStockWorkbook(wb, file.name);
        label='原料库存明细';
      } else if(targetKey === 'rawPlan'){
        parsed=parseRawMaterialPlanWorkbook(wb, file.name);
        label='原料采购计划';
      } else if(targetKey === 'rawSafeStock'){
        parsed=parseRawMaterialSafeStockWorkbook(wb, file.name);
        label='原料安全库存约束';
      } else {
        throw new Error('未知的原料文件类型');
      }
      var sources=getRawMaterialSources();
      if(targetKey === 'rawStock') sources.stock = parsed;
      if(targetKey === 'rawPlan') sources.plan = parsed;
      if(targetKey === 'rawSafeStock') sources.constraint = parsed;
      var built=rebuildRawMaterialStoreFromSources();
      if(targetKey === 'rawSafeStock'){
        var followMsg='';
        if(parsed.monthFollow && parsed.monthFollow.month){
          followMsg='\n采购跟进：'+parsed.monthFollow.month+'月 '+parsed.monthFollow.itemCount+' 项（需求/采购计划）';
        }
        importAlert(label + '导入成功！\n文件：' + file.name + '\n约束项：' + (parsed.itemCount || 0) + ' 项\n安全库存合计：' + fmt((built.summary && built.summary.totalSafeStock) || 0, 2) + ' 吨\n独家标记：' + ((built.summary && built.summary.exclusiveCount) || 0) + ' 项'+followMsg);
      } else {
        importAlert(label + '导入成功！\n文件：' + file.name + '\n物料数：' + (parsed.itemCount || 0) + ' 项\n当前计划汇总：' + fmt((built.summary && built.summary.totalPurchasePlan) || 0, 2) + ' 吨');
      }
    }catch(err){
      importAlert('原料文件解析失败: ' + err.message);
      console.error(err);
    }
  };
  reader.readAsArrayBuffer(file);
}

// --- Raw material monitoring View ---
function rmDashIcon(tone, glyph){
  if(typeof ordersDashIcon==='function') return ordersDashIcon(tone, glyph);
  if(typeof kiDashIcon==='function') return kiDashIcon(tone, glyph);
  return '<span class="om-dash-ico om-dash-ico-'+(tone||'info')+'" aria-hidden="true">'+(glyph||'·')+'</span>';
}
function rmProgressBar(pct, tone){
  if(typeof ordersProgressBar==='function') return ordersProgressBar(pct, tone);
  if(typeof kiProgressBar==='function') return kiProgressBar(pct, tone);
  var p=Math.max(0, Math.min(100, Number(pct)||0));
  return '<div class="om-progress"><div class="om-progress-track"><i class="om-progress-fill om-progress-'+(tone||'info')+'" style="width:'+p.toFixed(1)+'%"></i></div><span class="om-progress-val">'+p.toFixed(1)+'%</span></div>';
}
function rmCoverPct(item){
  var safe=Number(item.safeStock)||0;
  var avail=Number(item.available)||0;
  if(safe<=0) return null;
  return Math.round(Math.min(200, avail/safe*1000))/10;
}
function rmCardTone(item){
  if(item.safeGap!=null && Number(item.safeGap)<0) return 'amber';
  if(item.status==='正常') return 'green';
  if(item.status==='不备安全库存') return 'blue';
  if(item.status==='超储') return 'teal';
  return 'indigo';
}
function rmFmtUpdatedAt(iso){
  if(!iso) return '';
  try{
    var d=new Date(iso);
    if(isNaN(d.getTime())) return String(iso);
    var pad=function(n){ return n<10?'0'+n:String(n); };
    return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+' '+pad(d.getHours())+':'+pad(d.getMinutes());
  }catch(e){ return String(iso); }
}
/** 原料卡片搜索词：仅会话内有效，不进 localStorage，刷新即清空 */
var rawMonSearchKeyword = '';

function setRawMonitorSearch(val){
  rawMonSearchKeyword = val || '';
  applyRawMonitorCardSearch();
}

function applyRawMonitorCardSearch(){
  var kw = String(rawMonSearchKeyword || '').trim().toUpperCase();
  var shown = 0, total = 0;
  document.querySelectorAll('#rmCardsGrid .rm-card[data-search]').forEach(function(card){
    total++;
    var ok = !kw || String(card.getAttribute('data-search') || '').indexOf(kw) >= 0;
    card.classList.toggle('inv-hidden', !ok);
    if(ok) shown++;
  });
  var countEl = document.getElementById('rmCardsCount');
  if(countEl){
    var all = Number(countEl.getAttribute('data-all') || total) || total;
    countEl.textContent = kw
      ? ('显示 ' + shown + ' / ' + total + ' · 共 ' + all)
      : ('显示 ' + total + ' / ' + all + ' · 按缺口吨排序');
  }
  var empty = document.getElementById('rmCardsSearchEmpty');
  if(empty) empty.style.display = (total > 0 && shown === 0) ? '' : 'none';
}

function renderProcurement(){
  if(typeof ensureRawMaterialsFromInitial==='function' && ensureRawMaterialsFromInitial(store)){
    try{ saveStore({ publish: typeof isLocalDevHost==='function' && isLocalDevHost() }); }catch(eSave){}
  }
  var raw=store.rawMaterials||{};
  var items=[].concat(raw.items||[]);
  if(!raw.loaded || !items.length){
    document.getElementById('contentArea').innerHTML='<div class="alert-box"><h4 style="color:var(--warning)">暂无原料监控数据</h4><p style="font-size:12px;color:var(--text-dim)">请放入《原料安全库存》约束表，并导出 ZMMR001 评估类 Z100（YUANLIAO_Z100_*.XLSX）后运行 build-data.js / 一键导出SAP数据。也可在本页底部直接上传安全库存 Excel。</p></div>';
    return;
  }
  var summary=raw.summary||{};
  var filter=store._rawMonitorFilter||{status:'all',exclusive:'all',place:'all'};
  // 旧版把搜索词写进 store → 刷新后仍卡在搜索态；搜索改会话变量，并清掉遗留 q
  if(filter.q != null) delete filter.q;
  store._rawMonitorFilter=filter;
  var places={};
  items.forEach(function(it){ if(it.storagePlace) places[it.storagePlace]=1; });
  var placeList=Object.keys(places).sort();
  function passFilter(it){
    if(filter.status==='safe' && !(it.safeGap!=null && Number(it.safeGap)<0)) return false;
    if(filter.status==='ok' && it.status!=='正常') return false;
    if(filter.status==='zero' && !(it.constraintMatched && Number(it.safeStockKg||0)===0)) return false;
    if(filter.status==='exclusive_risk' && !(it.exclusive && it.safeGap!=null && Number(it.safeGap)<0)) return false;
    if(filter.status==='watched' && !(it.constraintMatched && Number(it.safeStockKg||0)>0)) return false;
    if(filter.exclusive==='yes' && !it.exclusive) return false;
    if(filter.exclusive==='no' && it.exclusive) return false;
    if(filter.place!=='all' && String(it.storagePlace||'')!==filter.place) return false;
    return true;
  }
  function rmGapKg(it){
    if(it.safeGapKg!=null && it.safeGapKg!=='') return Number(it.safeGapKg);
    if(it.safeGap!=null && it.safeGap!=='') return Number(it.safeGap)*1000;
    return null;
  }
  function sortByGapKg(a,b){
    var ga=rmGapKg(a), gb=rmGapKg(b);
    var ha=ga==null?1:0, hb=gb==null?1:0;
    if(ha!==hb) return ha-hb;
    if(ga==null && gb==null) return String(a.key||'').localeCompare(String(b.key||''));
    if(ga!==gb) return ga-gb;
    return String(a.key||'').localeCompare(String(b.key||''));
  }
  var viewItems=items.filter(passFilter).sort(sortByGapKg);
  var safeRisk=items.filter(function(x){ return x.safeGap!=null && Number(x.safeGap||0)<0; }).sort(sortByGapKg);
  var exclusiveRisk=items.filter(function(x){ return x.exclusive && x.safeGap!=null && Number(x.safeGap||0)<0; });
  var watched=items.filter(function(x){ return x.constraintMatched && Number(x.safeStockKg||0)>0; });
  var safeOk=items.filter(function(x){ return x.constraintMatched && Number(x.safeStockKg||0)>0 && !(x.safeGap!=null && Number(x.safeGap)<0); });
  var totalSafeGap=safeRisk.reduce(function(s,x){ return s+Math.abs(Number(x.safeGap)||0); },0);
  var coverPct=summary.coverPct!=null ? Number(summary.coverPct) : (watched.length ? round2(safeOk.length/watched.length*100) : null);
  var coverTone=(coverPct!=null && coverPct<85)?'warn':'ok';
  var riskTone=(summary.safeRiskCount||0)>0?'danger':'ok';
  var lgorts=raw.monitorLgorts||[];
  var lgortText=lgorts.length ? lgorts.join(' / ') : '未配置';
  var followSum=getRawFollowSummary();
  var h='';
  h+='<div class="ki-block rm-block">';
  h+='<div class="ki-head rm-head">';
  h+='<div class="rm-title-wrap">';
  h+='<h2 class="rm-page-title">原料监控</h2>';
  h+='<div class="rm-head-sub">安全库存预警速览 · Z100 · 单位吨 · 库存 '+escapeHtml(raw.stockFileName||'-')+' · 约束 '+escapeHtml(raw.safeStockFileName||'-')+'</div>';
  h+='</div>';
  h+='<div class="ki-head-actions rm-filter-bar">';
  [
    {k:'all',label:'全部'},
    {k:'safe',label:'低于安全库存'},
    {k:'exclusive_risk',label:'独家偏低'},
    {k:'watched',label:'有安全库存'},
    {k:'zero',label:'不备安全库存'},
    {k:'ok',label:'正常'}
  ].forEach(function(chip){
    h+='<button type="button" class="rm-chip'+(filter.status===chip.k?' active':'')+'" onclick="setRawMonitorFilter(\'status\',\''+chip.k+'\')">'+chip.label+'</button>';
  });
  h+='</div></div>';

  h+='<div class="om-dash rm-dash">';
  h+='<div class="om-dash-kpi-row" style="grid-template-columns:repeat(4,minmax(0,1fr))">';
  h+='<div class="om-dash-kpi">'+rmDashIcon('info','◎')+'<div><div class="om-dash-kpi-label">监控料数</div><div class="om-dash-kpi-value">'+(summary.constraintCount||items.length)+'<span class="om-muted"> 项</span></div><div class="om-dash-kpi-sub">约束表 '+escapeHtml(raw.safeStockFileName||'未上传')+'</div></div></div>';
  h+='<div class="om-dash-kpi">'+rmDashIcon('warn','▣')+'<div><div class="om-dash-kpi-label">当前库存</div><div class="om-dash-kpi-value">'+fmt(summary.totalAvailable,2)+'<span class="om-muted"> t</span></div><div class="om-dash-kpi-sub">安全库存合计 '+fmt(summary.totalSafeStock,2)+' t</div></div></div>';
  h+='<div class="om-dash-kpi" role="button" tabindex="0" style="cursor:pointer" onclick="openRawMonitorRiskDrawer()" title="点击查看风险明细">'+rmDashIcon(riskTone,'!')+'<div><div class="om-dash-kpi-label">低于安全库存</div><div class="om-dash-kpi-value'+(summary.safeRiskCount?' om-text-danger':'')+'">'+(summary.safeRiskCount||0)+'<span class="om-muted"> 项</span></div><div class="om-dash-kpi-sub">缺口合计 '+fmt(totalSafeGap,2)+' t · 点开明细</div></div></div>';
  h+='<div class="om-dash-kpi">'+rmDashIcon('warn','◆')+'<div><div class="om-dash-kpi-label">独家且偏低</div><div class="om-dash-kpi-value'+(summary.exclusiveRiskCount?' om-text-warn':'')+'">'+(summary.exclusiveRiskCount||0)+'<span class="om-muted"> 项</span></div><div class="om-dash-kpi-sub">独家供应共 '+(summary.exclusiveCount||0)+' 项</div></div></div>';
  h+='</div>';

  h+='<div class="om-dash-body" style="margin-top:12px">';
  h+='<div class="om-dash-main">';
  h+='<div class="om-dash-row2">';
  h+='<div class="om-dash-card rm-cover-card">';
  h+='<div class="om-dash-card-head"><h3>安全库存覆盖</h3>'+(summary.safeRiskCount?'<span class="om-tag om-tag-danger">有风险</span>':'<span class="om-tag om-tag-ok">正常</span>')+'</div>';
  if(coverPct==null){
    h+='<div class="om-alert om-alert-muted"><div class="om-alert-title">暂无安全库存目标</div><div class="om-alert-meta">请上传页底《原料安全库存》约束表</div></div>';
  } else {
    h+='<div class="rm-cover-hero"><div class="rm-cover-pct '+(coverTone==='warn'?'om-text-warn':'om-text-ok')+'">'+fmt(coverPct,1)+'<small>%</small></div>';
    h+='<div class="rm-cover-desc">有安全库存目标的产品中，<strong>'+safeOk.length+'</strong> / <strong>'+watched.length+'</strong> 项达标</div></div>';
    h+=rmProgressBar(coverPct, coverTone);
  }
  h+='<div class="om-dash-metric-pair" style="margin-top:12px"><div><span class="om-muted">有安全库存</span><strong>'+watched.length+'</strong></div><div><span class="om-muted">不备安全库存</span><strong>'+(summary.zeroSafeCount||0)+'</strong></div></div>';
  h+='<div class="om-dash-metric-pair"><div><span class="om-muted">未达标</span><strong class="'+(safeRisk.length?'om-text-danger':'')+'">'+safeRisk.length+'</strong></div><div><span class="om-muted">安全库存合计</span><strong>'+fmt(summary.totalSafeStock,2)+' t</strong></div></div>';
  h+='<div class="rm-lgort-line"><span class="om-muted">监控库位</span><strong title="'+escapeHtml(lgortText)+'">'+escapeHtml(lgortText)+'</strong></div>';
  h+='</div>';
  h+='<div class="om-dash-card">';
  h+='<div class="om-dash-card-head"><h3>风险速览 TOP</h3><span class="om-muted">按缺口吨</span></div>';
  if(!safeRisk.length){
    h+='<div class="om-alert om-alert-muted"><div class="om-alert-title">暂无低于安全库存</div></div>';
  } else {
    h+='<div class="rm-top-list">';
    safeRisk.slice(0,6).forEach(function(it){
      h+='<button type="button" class="rm-top-item" onclick="openRawMonitorItem(\''+String(it.key).replace(/'/g,"\\'")+'\')">';
      h+='<span class="rm-top-code">'+escapeHtml(it.key)+(it.exclusive?' <em>独家</em>':'')+'</span>';
      h+='<span class="rm-top-gap">'+fmt(Number(it.safeGap)||0,2)+' t</span>';
      h+='</button>';
    });
    h+='</div>';
    h+='<button type="button" class="rm-link-btn" onclick="openRawMonitorRiskDrawer()">查看全部 '+(summary.safeRiskCount||safeRisk.length)+' 项风险 ›</button>';
  }
  h+='</div></div></div>';

  h+='<div class="om-dash-aside">';
  h+='<div class="om-dash-card om-dash-aside-hero'+(summary.safeRiskCount?' rm-hero-danger':' rm-hero-ok')+' rm-risk-hit" role="button" tabindex="0" onclick="openRawMonitorRiskDrawer()" title="点击展开风险项明细">';
  h+='<div class="om-dash-aside-label">安全库存风险项</div>';
  h+='<div class="om-dash-aside-big'+(summary.safeRiskCount?' om-text-danger':' om-text-ok')+'">'+(summary.safeRiskCount||0)+'<small>项</small></div>';
  h+='<div class="om-dash-aside-sub">缺口合计 '+fmt(totalSafeGap,2)+' t · 点击展开明细表</div>';
  h+='</div>';
  if(exclusiveRisk.length){
    h+='<div class="om-alert-list"><div class="om-alert om-alert-danger"><div class="om-alert-title">独家供应偏低 '+exclusiveRisk.length+' 项</div><div class="om-alert-meta">'+exclusiveRisk.slice(0,3).map(function(x){return escapeHtml(x.key);}).join(' · ')+(exclusiveRisk.length>3?' …':'')+'</div></div></div>';
  } else {
    h+='<div class="om-alert-list"><div class="om-alert om-alert-muted"><div class="om-alert-title">独家供应暂无偏低</div><div class="om-alert-meta">独家共 '+(summary.exclusiveCount||0)+' 项（来自约束表「是否独家供应」列）</div></div></div>';
  }
  var availMonths=Object.keys(raw.followByMonth||{}).filter(function(m){ return Number(m)!==Number(followSum.month); }).sort(function(a,b){return Number(a)-Number(b);});
  h+='<div class="om-dash-card om-dash-aside-hero'+(followSum.loaded?' rm-hero-follow':' rm-hero-follow-empty')+' rm-follow-hit" role="button" tabindex="0" onclick="openProcFollowDrawer()" title="点击展开采购跟进明细">';
  h+='<div class="om-dash-aside-label">采购跟进 · '+followSum.month+'月</div>';
  if(!followSum.loaded){
    h+='<div class="om-dash-aside-big om-text-warn">未上传<small></small></div>';
    h+='<div class="om-dash-aside-sub">Sheet1 维护「'+followSum.month+'月份需求 / 采购计划」后于页底上传'+(availMonths.length?' · 已有 '+availMonths.join('/')+' 月':'')+'</div>';
  } else {
    h+='<div class="om-dash-aside-big" style="color:var(--primary)">'+fmt(followSum.totalDemand,2)+'<small>t 需求</small></div>';
    h+='<div class="om-dash-aside-sub">采购计划 '+fmt(followSum.totalPlan,2)+' t · '+followSum.itemCount+' 项 · 点击展开明细</div>';
  }
  h+='</div>';
  h+='</div></div></div>';

  h+='<div class="rm-cards-toolbar">';
  h+='<div class="rm-cards-toolbar-left">';
  h+='<strong>原料卡片</strong><span id="rmCardsCount" class="om-muted" data-all="'+items.length+'">显示 '+viewItems.length+' / '+items.length+' · 按缺口吨排序</span>';
  h+='</div>';
  h+='<div class="rm-cards-toolbar-right">';
  h+='<select onchange="setRawMonitorFilter(\'exclusive\',this.value)">';
  h+='<option value="all"'+(filter.exclusive==='all'?' selected':'')+'>供应类型</option>';
  h+='<option value="yes"'+(filter.exclusive==='yes'?' selected':'')+'>独家</option>';
  h+='<option value="no"'+(filter.exclusive==='no'?' selected':'')+'>非独家</option>';
  h+='</select>';
  h+='<select onchange="setRawMonitorFilter(\'place\',this.value)">';
  h+='<option value="all"'+(filter.place==='all'?' selected':'')+'>存放位置</option>';
  placeList.forEach(function(p){ h+='<option value="'+escapeHtml(p)+'"'+(filter.place===p?' selected':'')+'>'+escapeHtml(p)+'</option>'; });
  h+='</select>';
  h+='<input id="rawMonQ" type="search" value="'+escapeHtml(rawMonSearchKeyword||'')+'" placeholder="搜索编码/名称/供应商" oninput="setRawMonitorSearch(this.value)" autocomplete="off">';
  h+='</div></div>';

  h+='<div class="rm-cards-grid" id="rmCardsGrid">';
  if(!viewItems.length){
    h+='<div class="rm-empty">无匹配原料，试试切换筛选</div>';
  }
  h+='<div id="rmCardsSearchEmpty" class="rm-empty" style="display:none;grid-column:1/-1">未找到匹配原料，请清空搜索或换关键词</div>';
  viewItems.forEach(function(item){
    attachRawFollowFields(item, followSum.month);
    var meta=procurementStatusMeta(item.status);
    var tone=rmCardTone(item);
    var cover=rmCoverPct(item);
    var nameShort=String(item.name||'').split('|')[0];
    var gap=item.safeGap;
    var barPct=cover==null?0:Math.min(100, cover);
    var barTone=(cover!=null && cover<100)?'warn':(cover!=null?'ok':'info');
    if(gap!=null && Number(gap)<0) barTone='warn';
    var searchBlob=(item.key+' '+(item.name||'')+' '+(ensureArray(item.suppliers).join(' '))).toUpperCase();
    h+='<div class="inv-card ki-card ki-card-tone-'+tone+' rm-card" data-search="'+escapeHtml(searchBlob)+'" role="button" tabindex="0" onclick="openRawMonitorItem(\''+String(item.key).replace(/'/g,"\\'")+'\')">';
    h+='<div class="ki-card-top"><span class="ki-card-badge">'+escapeHtml(item.key)+'</span><span class="ki-card-unit">'+(item.exclusive?'独家':'')+'</span></div>';
    h+='<div class="inv-name rm-card-name" title="'+escapeHtml(item.name||'')+'">'+escapeHtml(nameShort||item.key)+'</div>';
    h+='<div class="inv-stock">'+fmt(item.available,2)+'<span class="ki-card-u"> 吨</span></div>';
    h+='<div class="rm-card-safe">';
    if(item.constraintMatched && Number(item.safeStockKg||0)>0){
      h+='安全 '+fmt(item.safeStock,2)+' t';
      if(gap!=null) h+=' · <span style="color:'+(Number(gap)<0?'var(--danger)':'var(--success)')+'">差额 '+fmt(Number(gap),2)+' t</span>';
    } else if(item.constraintMatched){
      h+='不备安全库存';
    } else {
      h+='安全 -';
    }
    h+='</div>';
    if(followSum.loaded && item.followMatched){
      h+='<div class="rm-card-follow">'+followSum.month+'月 需求 '+fmt(item.followDemand,2)+' t · 计划 '+fmt(item.followPlan,2)+' t</div>';
    }
    if(cover!=null){
      h+='<div class="ki-card-bar" title="覆盖 '+fmt(cover,1)+'%"><i class="om-progress-fill om-progress-'+barTone+'" style="width:'+barPct+'%;background:'+(barTone==='warn'?'#F59E0B':barTone==='ok'?'#3ECF8E':'#4F6EF7')+'"></i></div>';
    } else {
      h+='<div class="rm-card-bar-skip" aria-hidden="true"></div>';
    }
    h+='<div class="ki-card-legend">';
    h+='<span><i style="background:'+meta.color+'"></i><b>'+escapeHtml(item.status)+'</b></span>';
    if(item.storagePlace) h+='<span>'+escapeHtml(item.storagePlace)+'</span>';
    if(item.purchaseLeadDays) h+='<span>'+fmt(item.purchaseLeadDays,0)+' 天</span>';
    h+='</div>';
    h+='<div class="ki-card-foot">'+escapeHtml(ensureArray(item.suppliers)[0]||'点击查看详情')+' ›</div>';
    h+='</div>';
  });
  h+='</div>';

  h+='<div class="rm-upload-card">';
  h+='<div class="rm-upload-head"><strong>更新安全库存约束表</strong><span class="om-muted">季度调安全库存 · 每月可更新 Sheet1 需求/采购计划</span></div>';
  h+='<div class="rm-upload-meta">当前：'+(raw.safeStockFileName?escapeHtml(raw.safeStockFileName):'<em>未上传</em>');
  h+=' · 约束 '+(summary.constraintCount||0)+' 项';
  if(raw.constraintUpdatedAt) h+=' · 更新于 '+escapeHtml(rmFmtUpdatedAt(raw.constraintUpdatedAt));
  var followMonths=Object.keys(raw.followByMonth||{}).sort(function(a,b){return Number(a)-Number(b);});
  if(followMonths.length) h+=' · 已有跟进月 '+followMonths.join('/')+'';
  h+='</div>';
  h+='<div class="rm-upload-drop" id="rmSafeStockDrop" onclick="document.getElementById(\'rmSafeStockFile\').click()">';
  h+='<div>点击或拖放上传《原料安全库存*.xlsx》</div>';
  h+='<div class="om-muted">首表：存货编码、安全库存、独家、存放、供应商、采购天数；Sheet1：监控库位 + 旧物料编码 + N月需求/采购计划（吨）</div>';
  h+='</div>';
  h+='<input type="file" id="rmSafeStockFile" accept=".xlsx,.xls" style="display:none" onchange="if(this.files&&this.files[0])processRawMaterialFile(this.files[0],\'rawSafeStock\')">';
  h+='</div></div>';

  document.getElementById('contentArea').innerHTML=h;
  applyRawMonitorCardSearch();
  var drop=document.getElementById('rmSafeStockDrop');
  if(drop){
    drop.addEventListener('dragover', function(e){ e.preventDefault(); drop.classList.add('dragover'); });
    drop.addEventListener('dragleave', function(){ drop.classList.remove('dragover'); });
    drop.addEventListener('drop', function(e){
      e.preventDefault(); drop.classList.remove('dragover');
      var f=e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if(f) processRawMaterialFile(f, 'rawSafeStock');
    });
  }
}
function setRawMonitorFilter(key, value){
  if(key==='q'){
    setRawMonitorSearch(value);
    var el=document.getElementById('rawMonQ');
    if(el) el.value=value||'';
    return;
  }
  store._rawMonitorFilter=store._rawMonitorFilter||{status:'all',exclusive:'all',place:'all'};
  store._rawMonitorFilter[key]=value;
  if(store._rawMonitorFilter.q != null) delete store._rawMonitorFilter.q;
  renderProcurement();
}
function openRawMonitorItem(key, from){
  if(typeof procRiskState!=='undefined'){
    if(from==='risk' || from==='follow'){
      procRiskState.fromRisk=from;
      var body=document.getElementById('drawerBody');
      procRiskState._listScrollTop=body?body.scrollTop:0;
    }else{
      procRiskState.fromRisk=false;
    }
  }
  var detail=JSON.stringify({ t:'proc_item', key:key });
  var content=buildDrawerDetail('', detail);
  openDrawer(String(key||'')+' — 原料监控详情', content);
}

function backToProcRiskList(){
  var from=(typeof procRiskState!=='undefined') ? procRiskState.fromRisk : '';
  if(typeof procRiskState!=='undefined') procRiskState.fromRisk=false;
  if(from==='follow') openProcFollowDrawer();
  else openRawMonitorRiskDrawer();
  var body=document.getElementById('drawerBody');
  if(body && typeof procRiskState!=='undefined' && procRiskState._listScrollTop!=null){
    body.scrollTop=procRiskState._listScrollTop||0;
  }
}

/** 安全库存风险明细：Excel 式排序/筛选（会话内） */
var procRiskState={
  sortCol:'safeGap',
  sortDir:'asc',
  colFilters:{},
  fromRisk:false,
  _listScrollTop:0
};

function getProcRiskSourceRows(){
  var items=((store.rawMaterials||{}).items)||[];
  return items.filter(function(x){ return x.safeGap!=null && Number(x.safeGap||0)<0; });
}

function compareProcRiskValue(item, col){
  if(!item) return '';
  if(col==='key') return String(item.key||'');
  if(col==='name') return String(item.name||'').split('|')[0] || '';
  if(col==='available') return Number(item.available)||0;
  if(col==='safeStock') return Number(item.safeStock)||0;
  if(col==='followDemand') return item.followDemand!=null ? Number(item.followDemand) : '';
  if(col==='followPlan') return item.followPlan!=null ? Number(item.followPlan) : '';
  if(col==='safeGap') return Number(item.safeGap)||0;
  if(col==='supplier') return String(ensureArray(item.suppliers)[0]||'');
  if(col==='purchaseLeadDays') return item.purchaseLeadDays ? Number(item.purchaseLeadDays) : '';
  if(col==='storagePlace') return String(item.storagePlace||'');
  if(col==='exclusive') return item.exclusive ? '是' : '-';
  return '';
}

function getProcRiskDisplayRowsEx(sourceRows, skipCol){
  var colFilters=procRiskState.colFilters||{};
  var month=getRawFollowMonth();
  var items=(sourceRows||[]).map(function(r){ return attachRawFollowFields(Object.assign({}, r), month); }).filter(function(r){
    return Object.keys(colFilters).every(function(col){
      if(skipCol && col===skipCol) return true;
      return typeof shipColFilterPass==='function'
        ? shipColFilterPass(compareProcRiskValue(r, col), colFilters[col])
        : true;
    });
  });
  var col=procRiskState.sortCol||'safeGap';
  var dir=procRiskState.sortDir==='desc'?-1:1;
  var numeric={ available:1, safeStock:1, safeGap:1, purchaseLeadDays:1, followDemand:1, followPlan:1 };
  items.sort(function(a,b){
    var av=compareProcRiskValue(a, col);
    var bv=compareProcRiskValue(b, col);
    var cmp=0;
    if(numeric[col]){
      var an=av===''||av==null?null:Number(av);
      var bn=bv===''||bv==null?null:Number(bv);
      if(an==null && bn==null) cmp=0;
      else if(an==null) cmp=1;
      else if(bn==null) cmp=-1;
      else cmp=an-bn;
    } else cmp=String(av).localeCompare(String(bv), 'zh-Hans-CN', { numeric:true, sensitivity:'base' });
    if(!cmp) cmp=(Number(a.safeGap)||0)-(Number(b.safeGap)||0);
    if(!cmp) cmp=String(a.key||'').localeCompare(String(b.key||''));
    return cmp*dir;
  });
  return items;
}

function getProcRiskDisplayRows(sourceRows){
  return getProcRiskDisplayRowsEx(sourceRows, null);
}

function procRiskSortTh(col, label, num){
  var active=procRiskState.sortCol===col;
  var dir=procRiskState.sortDir||'asc';
  var arrow=active?(dir==='asc'?'▲':'▼'):'↕';
  var btn=typeof buildShipExcelFilterBtn==='function'?buildShipExcelFilterBtn('procRisk', col):'';
  return '<th class="sortable'+(active?' active':'')+(num?' num':'')+'" data-proc-risk-sort="'+escapeHtml(col)+'" onclick="toggleProcRiskSort(\''+col+'\')"><span class="th-with-filter"><span class="th-label">'+label+'</span><span class="sort-ind">'+arrow+'</span>'+btn+'</span></th>';
}

function toggleProcRiskSort(col){
  if(!col) return;
  if(procRiskState.sortCol===col){
    procRiskState.sortDir=procRiskState.sortDir==='asc'?'desc':'asc';
  }else{
    procRiskState.sortCol=col;
    // 库存类默认从大到小；差额默认最缺在前；文本升序
    if(col==='available'||col==='safeStock'||col==='purchaseLeadDays'||col==='followDemand'||col==='followPlan') procRiskState.sortDir='desc';
    else if(col==='safeGap') procRiskState.sortDir='asc';
    else procRiskState.sortDir='asc';
  }
  refreshProcRiskDrawer();
}

function buildProcRiskListHtml(){
  var source=getProcRiskSourceRows();
  window._procRiskSource=source;
  if(!procRiskState.colFilters) procRiskState.colFilters={};
  var rows=getProcRiskDisplayRows(source);
  var followM=getRawFollowMonth();
  var followSum=getRawFollowSummary(followM);
  var h='';
  h+='<h4>低于安全库存（'+source.length+' 项）</h4>';
  h+='<p style="font-size:12px;color:var(--text-dim);margin:0 0 8px">差额=当前库存−安全库存（负=偏低，单位吨）。'+followM+'月需求/采购计划来自约束表 Sheet1'+(followSum.loaded?'':'（本月尚未上传）')+'。点击行看单料详情；点表头排序，点 ▾ 筛选。</p>';
  h+='<div style="font-size:11px;color:var(--text-dim);margin:0 0 10px" data-proc-risk-count>当前显示 '+rows.length+' / '+source.length+' 条';
  if(typeof shipColFiltersActive==='function' && shipColFiltersActive(procRiskState.colFilters)){
    h+=' <button type="button" class="btn btn-sm" onclick="clearShipExcelFilterScope(\'procRisk\')">清空列筛</button>';
  }
  h+='</div>';
  if(!source.length){
    h+='<div class="om-alert om-alert-muted"><div class="om-alert-title">暂无风险项</div></div>';
    return h;
  }
  h+='<div class="table-wrap pack-drawer-table-wrap"><table class="pack-drawer-table rm-risk-table"><thead><tr>';
  h+=procRiskSortTh('key','编码');
  h+=procRiskSortTh('name','名称');
  h+=procRiskSortTh('available','当前库存(t)', true);
  h+=procRiskSortTh('safeStock','安全库存(t)', true);
  h+=procRiskSortTh('followDemand',followM+'月需求(t)', true);
  h+=procRiskSortTh('followPlan',followM+'月采购计划(t)', true);
  h+=procRiskSortTh('safeGap','差额(t)', true);
  h+=procRiskSortTh('supplier','供应商');
  h+=procRiskSortTh('purchaseLeadDays','采购天', true);
  h+=procRiskSortTh('storagePlace','存放');
  h+=procRiskSortTh('exclusive','独家');
  h+='</tr></thead><tbody>';
  if(!rows.length){
    h+='<tr><td colspan="11" style="text-align:center;color:var(--text-dim);padding:20px">当前筛选无数据</td></tr>';
  } else {
    rows.forEach(function(it){
      var nameShort=String(it.name||'').split('|')[0];
      h+='<tr class="rm-risk-row" data-clickable="1" onclick="openRawMonitorItem(\''+String(it.key).replace(/'/g,"\\'")+'\',\'risk\')">';
      h+='<td class="pack-code">'+escapeHtml(it.key)+'</td>';
      h+='<td title="'+escapeHtml(it.name||'')+'">'+escapeHtml(nameShort||'-')+'</td>';
      h+='<td class="num">'+fmt(it.available,2)+'</td>';
      h+='<td class="num">'+fmt(it.safeStock,2)+'</td>';
      h+='<td class="num">'+(it.followDemand!=null?fmt(it.followDemand,2):'-')+'</td>';
      h+='<td class="num">'+(it.followPlan!=null?fmt(it.followPlan,2):'-')+'</td>';
      h+='<td class="num" style="color:var(--danger)">'+fmt(Number(it.safeGap)||0,2)+'</td>';
      h+='<td>'+escapeHtml(ensureArray(it.suppliers)[0]||'-')+'</td>';
      h+='<td class="num">'+(it.purchaseLeadDays?fmt(it.purchaseLeadDays,0):'-')+'</td>';
      h+='<td>'+escapeHtml(it.storagePlace||'-')+'</td>';
      h+='<td>'+(it.exclusive?'是':'-')+'</td>';
      h+='</tr>';
    });
  }
  h+='</tbody></table></div>';
  return h;
}

function refreshProcRiskDrawer(){
  var body=document.getElementById('drawerBody');
  var title=document.getElementById('drawerTitle');
  if(!body || !document.getElementById('drawerOverlay') || !document.getElementById('drawerOverlay').classList.contains('open')) return;
  var scrollTop=body.scrollTop||0;
  var n=getProcRiskSourceRows().length;
  if(title) title.innerHTML='安全库存风险项（'+n+'）';
  body.innerHTML=buildProcRiskListHtml();
  body.scrollTop=scrollTop;
}

function openRawMonitorRiskDrawer(){
  var n=getProcRiskSourceRows().length;
  openDrawer('安全库存风险项（'+n+'）', buildProcRiskListHtml());
}

var procFollowState={
  sortCol:'followDemand',
  sortDir:'desc',
  colFilters:{}
};

function getProcFollowSourceRows(){
  var month=getRawFollowMonth();
  var pack=getRawFollowPack(month);
  if(!pack || !pack.items) return [];
  var map={};
  (((store.rawMaterials||{}).items)||[]).forEach(function(it){ map[it.key]=it; });
  return Object.keys(pack.items).map(function(key){
    var base=map[key] || { key:key, name:key, available:null, safeStock:null, safeGap:null, suppliers:[], purchaseLeadDays:0, storagePlace:'', exclusive:false };
    var row=Object.assign({}, base, { key:key });
    return attachRawFollowFields(row, month);
  });
}

function getProcFollowDisplayRowsEx(sourceRows, skipCol){
  var colFilters=procFollowState.colFilters||{};
  var items=(sourceRows||[]).filter(function(r){
    return Object.keys(colFilters).every(function(col){
      if(skipCol && col===skipCol) return true;
      return typeof shipColFilterPass==='function'
        ? shipColFilterPass(compareProcRiskValue(r, col), colFilters[col])
        : true;
    });
  });
  var col=procFollowState.sortCol||'followDemand';
  var dir=procFollowState.sortDir==='asc'?1:-1;
  var numeric={ available:1, safeStock:1, safeGap:1, followDemand:1, followPlan:1, purchaseLeadDays:1 };
  items.sort(function(a,b){
    var av=compareProcRiskValue(a, col);
    var bv=compareProcRiskValue(b, col);
    var cmp=0;
    if(numeric[col]){
      var an=av===''||av==null?null:Number(av);
      var bn=bv===''||bv==null?null:Number(bv);
      if(an==null && bn==null) cmp=0;
      else if(an==null) cmp=1;
      else if(bn==null) cmp=-1;
      else cmp=an-bn;
    } else cmp=String(av).localeCompare(String(bv), 'zh-Hans-CN', { numeric:true, sensitivity:'base' });
    if(!cmp) cmp=(Number(b.followDemand)||0)-(Number(a.followDemand)||0);
    if(!cmp) cmp=String(a.key||'').localeCompare(String(b.key||''));
    return cmp*dir;
  });
  return items;
}

function getProcFollowDisplayRows(sourceRows){
  return getProcFollowDisplayRowsEx(sourceRows, null);
}

function procFollowSortTh(col, label, num){
  var active=procFollowState.sortCol===col;
  var dir=procFollowState.sortDir||'desc';
  var arrow=active?(dir==='asc'?'▲':'▼'):'↕';
  var btn=typeof buildShipExcelFilterBtn==='function'?buildShipExcelFilterBtn('procFollow', col):'';
  return '<th class="sortable'+(active?' active':'')+(num?' num':'')+'" data-proc-follow-sort="'+escapeHtml(col)+'" onclick="toggleProcFollowSort(\''+col+'\')"><span class="th-with-filter"><span class="th-label">'+label+'</span><span class="sort-ind">'+arrow+'</span>'+btn+'</span></th>';
}

function toggleProcFollowSort(col){
  if(!col) return;
  if(procFollowState.sortCol===col){
    procFollowState.sortDir=procFollowState.sortDir==='asc'?'desc':'asc';
  }else{
    procFollowState.sortCol=col;
    procFollowState.sortDir=(col==='key'||col==='name'||col==='supplier'||col==='storagePlace')?'asc':'desc';
  }
  refreshProcFollowDrawer();
}

function buildProcFollowListHtml(){
  var followM=getRawFollowMonth();
  var followSum=getRawFollowSummary(followM);
  var source=getProcFollowSourceRows();
  window._procFollowSource=source;
  if(!procFollowState.colFilters) procFollowState.colFilters={};
  var rows=getProcFollowDisplayRows(source);
  var h='';
  h+='<h4>采购跟进 · '+followM+'月（'+source.length+' 项）</h4>';
  if(!followSum.loaded){
    h+='<div class="om-alert om-alert-muted"><div class="om-alert-title">本月尚未上传采购跟进</div><div class="om-alert-meta">请在约束表 Sheet1 维护「'+followM+'月份需求 / '+followM+'月份采购计划」后，于页底上传</div></div>';
    return h;
  }
  h+='<p style="font-size:12px;color:var(--text-dim);margin:0 0 8px">单位吨 · 需求合计 '+fmt(followSum.totalDemand,2)+' t · 采购计划合计 '+fmt(followSum.totalPlan,2)+' t · 来源 '+escapeHtml(followSum.fileName||'-')+'。点表头排序，点 ▾ 筛选。</p>';
  h+='<div style="font-size:11px;color:var(--text-dim);margin:0 0 10px">当前显示 '+rows.length+' / '+source.length+' 条';
  if(typeof shipColFiltersActive==='function' && shipColFiltersActive(procFollowState.colFilters)){
    h+=' <button type="button" class="btn btn-sm" onclick="clearShipExcelFilterScope(\'procFollow\')">清空列筛</button>';
  }
  h+='</div>';
  h+='<div class="table-wrap pack-drawer-table-wrap"><table class="pack-drawer-table rm-risk-table"><thead><tr>';
  h+=procFollowSortTh('key','编码');
  h+=procFollowSortTh('name','名称');
  h+=procFollowSortTh('available','当前库存(t)', true);
  h+=procFollowSortTh('safeStock','安全库存(t)', true);
  h+=procFollowSortTh('followDemand',followM+'月需求(t)', true);
  h+=procFollowSortTh('followPlan',followM+'月采购计划(t)', true);
  h+=procFollowSortTh('safeGap','差额(t)', true);
  h+=procFollowSortTh('supplier','供应商');
  h+=procFollowSortTh('storagePlace','存放');
  h+='</tr></thead><tbody>';
  if(!rows.length){
    h+='<tr><td colspan="9" style="text-align:center;color:var(--text-dim);padding:20px">当前筛选无数据</td></tr>';
  } else {
    rows.forEach(function(it){
      var nameShort=String(it.name||'').split('|')[0];
      var gap=it.safeGap;
      h+='<tr class="rm-risk-row" data-clickable="1" onclick="openRawMonitorItem(\''+String(it.key).replace(/'/g,"\\'")+'\',\'follow\')">';
      h+='<td class="pack-code">'+escapeHtml(it.key)+'</td>';
      h+='<td title="'+escapeHtml(it.name||'')+'">'+escapeHtml(nameShort||'-')+'</td>';
      h+='<td class="num">'+(it.available!=null?fmt(it.available,2):'-')+'</td>';
      h+='<td class="num">'+(it.safeStock!=null?fmt(it.safeStock,2):'-')+'</td>';
      h+='<td class="num">'+(it.followDemand!=null?fmt(it.followDemand,2):'-')+'</td>';
      h+='<td class="num">'+(it.followPlan!=null?fmt(it.followPlan,2):'-')+'</td>';
      h+='<td class="num" style="color:'+(gap!=null && Number(gap)<0?'var(--danger)':'var(--text)')+'">'+(gap!=null?fmt(Number(gap),2):'-')+'</td>';
      h+='<td>'+escapeHtml(ensureArray(it.suppliers)[0]||'-')+'</td>';
      h+='<td>'+escapeHtml(it.storagePlace||'-')+'</td>';
      h+='</tr>';
    });
  }
  h+='</tbody></table></div>';
  return h;
}

function refreshProcFollowDrawer(){
  var body=document.getElementById('drawerBody');
  var title=document.getElementById('drawerTitle');
  if(!body || !document.getElementById('drawerOverlay') || !document.getElementById('drawerOverlay').classList.contains('open')) return;
  var scrollTop=body.scrollTop||0;
  var followM=getRawFollowMonth();
  var n=getProcFollowSourceRows().length;
  if(title) title.innerHTML='采购跟进 · '+followM+'月（'+n+'）';
  body.innerHTML=buildProcFollowListHtml();
  body.scrollTop=scrollTop;
}

function openProcFollowDrawer(){
  var followM=getRawFollowMonth();
  var n=getProcFollowSourceRows().length;
  openDrawer('采购跟进 · '+followM+'月（'+n+'）', buildProcFollowListHtml());
}
