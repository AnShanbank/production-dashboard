function procurementStatusMeta(status){
  switch(String(status||'')){
    case '缺口': return { color:'var(--danger)', bg:'rgba(247,94,94,0.12)' };
    case '低于安全库存': return { color:'var(--warning)', bg:'rgba(247,185,79,0.12)' };
    case '超储': return { color:'var(--success)', bg:'rgba(62,207,142,0.12)' };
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
  return { kind:kind, loaded:false, fileName:'', sheetName:'', month:0, items:[] };
}
function getRawMaterialSources(){
  store.rawMaterials = store.rawMaterials || { loaded:false, stockFileName:'', reportFileName:'', planFileName:'', summary:{}, items:[] };
  if(!store.rawMaterials.sources){
    store.rawMaterials.sources = {
      stock: emptyRawMaterialSource('stock'),
      report: emptyRawMaterialSource('report'),
      plan: emptyRawMaterialSource('plan')
    };
  }
  ['stock','report','plan'].forEach(function(key){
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
    }
  });
  return store.rawMaterials.sources;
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
function buildRawMaterialDataFromSources(stock, report, plan){
  stock = stock && stock.loaded ? stock : emptyRawMaterialSource('stock');
  report = report && report.loaded ? report : emptyRawMaterialSource('report');
  plan = plan && plan.loaded ? plan : emptyRawMaterialSource('plan');
  var stockMap=new Map((stock.items || []).map(function(item){ return [item.key, item]; }));
  var reportMap=new Map((report.items || []).map(function(item){ return [item.key, item]; }));
  var planMap=new Map((plan.items || []).map(function(item){ return [item.key, item]; }));
  var allKeys=new Set([].concat(Array.from(stockMap.keys()), Array.from(reportMap.keys()), Array.from(planMap.keys())));
  var items=Array.from(allKeys).map(function(key){
    var stockItem=stockMap.get(key) || null;
    var reportItem=reportMap.get(key) || null;
    var planItem=planMap.get(key) || null;
    var live=stockItem || reportItem || { availableKg:0, totalKg:0, available:0, total:0, name:key, price:0, purchaseLeadDays:0, materialCodes:[], plants:[], locations:[], suppliers:[], units:[] };
    var safeStockKg=Math.max(Number(planItem && planItem.safeStockKg) || 0, Number(stockItem && stockItem.safeStockKg) || 0, Number(reportItem && reportItem.safeStockKg) || 0);
    var compareStatus='single_source';
    if(report.loaded && stockItem && reportItem){
      compareStatus = (round2((stockItem.availableKg || 0) - (reportItem.availableKg || 0)) === 0 && round2((stockItem.totalKg || 0) - (reportItem.totalKg || 0)) === 0) ? 'exact' : 'diff';
    } else if(report.loaded && stockItem){
      compareStatus='only_stock';
    } else if(report.loaded && reportItem){
      compareStatus='only_report';
    }
    var compareGapKg=planItem ? round2((live.availableKg || 0) - (planItem.planInventoryKg || 0)) : null;
    var safeGapKg=safeStockKg > 0 ? round2((live.availableKg || 0) - safeStockKg) : null;
    var diffAvailableKg=(stockItem && reportItem) ? round2((stockItem.availableKg || 0) - (reportItem.availableKg || 0)) : null;
    var diffTotalKg=(stockItem && reportItem) ? round2((stockItem.totalKg || 0) - (reportItem.totalKg || 0)) : null;
    var item={
      key:key,
      materialCode:live.materialCode || key,
      materialCodes:live.materialCodes || [],
      name:live.name || key,
      availableKg:round2(live.availableKg || 0),
      totalKg:round2(live.totalKg || 0),
      available:round2((Number(live.availableKg) || 0) / 1000),
      total:round2((Number(live.totalKg) || 0) / 1000),
      unit:(live.units && live.units[0]) || 'KG',
      safeStockKg:safeStockKg,
      safeStock:round2(safeStockKg / 1000),
      planInventoryKg:round2(planItem && planItem.planInventoryKg),
      planInventory:round2((Number(planItem && planItem.planInventoryKg) || 0) / 1000),
      needKg:round2(planItem && planItem.needKg),
      need:round2((Number(planItem && planItem.needKg) || 0) / 1000),
      formulaKg:round2(planItem && planItem.formulaKg),
      formula:round2((Number(planItem && planItem.formulaKg) || 0) / 1000),
      purchasePlan:round2(planItem && planItem.purchasePlan),
      price:round2(live.price || 0),
      purchaseLeadDays:round2(live.purchaseLeadDays || 0),
      plants:live.plants || [],
      locations:live.locations || [],
      suppliers:live.suppliers || [],
      planMatched:!!planItem,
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
      compareGap:round2((Number(compareGapKg) || 0) / 1000),
      safeGapKg:safeGapKg,
      safeGap:round2((Number(safeGapKg) || 0) / 1000),
      remark:String((planItem && planItem.remark) || '').trim()
    };
    item.status = deriveProcurementStatus(item);
    return item;
  }).sort(function(a, b){
    var riskA=(a.compareGap != null && a.compareGap < 0 ? 100000 : 0) + Math.abs(Number(a.compareGap || 0)) + Math.abs(Number(a.diffAvailable || 0));
    var riskB=(b.compareGap != null && b.compareGap < 0 ? 100000 : 0) + Math.abs(Number(b.compareGap || 0)) + Math.abs(Number(b.diffAvailable || 0));
    return riskB - riskA;
  });
  return {
    loaded:stock.loaded || report.loaded || plan.loaded,
    stockFileName:stock.fileName || '',
    reportFileName:report.fileName || '',
    planFileName:plan.fileName || '',
    planMonth:plan.month || 0,
    summary:{
      totalAvailable:round2(items.reduce(function(s, item){ return s + (Number(item.available) || 0); }, 0)),
      totalPlanInventory:round2(items.reduce(function(s, item){ return s + (Number(item.planInventory) || 0); }, 0)),
      totalNeed:round2(items.reduce(function(s, item){ return s + (Number(item.need) || 0); }, 0)),
      totalPurchasePlan:round2(items.reduce(function(s, item){ return s + (Number(item.purchasePlan) || 0); }, 0)),
      matchedPlanCount:items.filter(function(item){ return item.planMatched; }).length,
      shortageCount:items.filter(function(item){ return item.planMatched && Number(item.compareGap || 0) < 0; }).length,
      safeRiskCount:items.filter(function(item){ return item.safeGap != null && Number(item.safeGap || 0) < 0; }).length,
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
  var built=buildRawMaterialDataFromSources(sources.stock, sources.report, sources.plan);
  raw.loaded=built.loaded;
  raw.stockFileName=built.stockFileName;
  raw.reportFileName=built.reportFileName;
  raw.planFileName=built.planFileName;
  raw.planMonth=built.planMonth;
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
      } else {
        throw new Error('未知的原料文件类型');
      }
      var sources=getRawMaterialSources();
      if(targetKey === 'rawStock') sources.stock = parsed;
      if(targetKey === 'rawPlan') sources.plan = parsed;
      var built=rebuildRawMaterialStoreFromSources();
      importAlert(label + '导入成功！\n文件：' + file.name + '\n物料数：' + (parsed.itemCount || 0) + ' 项\n当前计划汇总：' + fmt((built.summary && built.summary.totalPurchasePlan) || 0, 2) + ' 吨');
    }catch(err){
      importAlert('原料文件解析失败: ' + err.message);
      console.error(err);
    }
  };
  reader.readAsArrayBuffer(file);
}

// --- Procurement View ---
function renderProcurement(){
  var raw=store.rawMaterials||{};
  var items=[].concat(raw.items||[]);
  if(!raw.loaded || !items.length){
    document.getElementById('contentArea').innerHTML='<div class="alert-box"><h4 style="color:var(--warning)">暂无原料采购数据</h4><p style="font-size:12px;color:var(--text-dim)">请先运行 build-data.js，确认已识别采购数据目录中的原料 SAP 明细和采购计划文件，并重新生成 data.js。</p></div>';
    return;
  }
  var summary=raw.summary||{};
  var shortage=items.filter(function(x){ return x.planMatched && Number(x.compareGap||0) < 0; }).sort(function(a,b){ return Number(a.compareGap||0) - Number(b.compareGap||0); });
  var safeRisk=items.filter(function(x){ return x.safeGap != null && Number(x.safeGap||0) < 0; }).sort(function(a,b){ return Number(a.safeGap||0) - Number(b.safeGap||0); });
  var topShortage=shortage.slice(0,15);
  var cardSeen={};
  var focusCards=[];
  function pushCard(list, maxCount){
    for(var ci=0; ci<list.length && focusCards.length<12 && ci<maxCount; ci++){
      var cur=list[ci];
      if(!cur || cardSeen[cur.key]) continue;
      cardSeen[cur.key]=true;
      focusCards.push(cur);
    }
  }
  pushCard(shortage, 6);
  pushCard(safeRisk, 4);
  pushCard(items, 12);
  var h='<h2 style="margin-bottom:14px;font-size:17px">原料采购 <span style="font-size:11px;color:var(--text-muted)">库存/需求单位: 吨 | 采购计划单位: 吨</span></h2>';
  h+='<div style="font-size:11px;color:var(--text-dim);margin:-6px 0 12px">SAP明细: '+escapeHtml(raw.stockFileName||'未识别')+' | 采购计划: '+escapeHtml(raw.planFileName||'未识别')+'</div>';

  h+='<div class="kpi-row" style="grid-template-columns:repeat(5,1fr)">';
  h+=kpiCard('当前库存',fmt(summary.totalAvailable,2),'吨','primary','原料 SAP 明细口径');
  h+=kpiCard('计划库存',fmt(summary.totalPlanInventory,2),'吨','primary','采购计划表库存列');
  h+=kpiCard('月度需求',fmt(summary.totalNeed,2),'吨','warning','采购计划需求列');
  h+=kpiCard('采购计划',fmt(summary.totalPurchasePlan,2),'吨','success','采购计划列');
  h+=kpiCard('缺口物料',String(summary.shortageCount||0),'项','danger','库存低于计划库存');
  h+='</div>';
  h+='<div class="kpi-row" style="grid-template-columns:repeat(3,1fr);margin-top:8px">';
  h+=kpiCard('安全库存风险',String(summary.safeRiskCount||0),'项','warning','低于安全库存');
  h+=kpiCard('计划已匹配',String(summary.matchedPlanCount||0),'项','primary','可直接做计划比对');
  h+=kpiCard('超储物料',String(summary.overStockCount||0),'项','success','库存高于计划库存');
  h+='</div>';

  h+='<div class="alert-row" style="margin-top:14px">';
  h+='<div class="alert-box"><h4 style="color:var(--danger)">重点缺口</h4>';
  if(!topShortage.length) h+='<div style="font-size:12px;color:var(--text-dim)">暂无低于计划库存的物料</div>';
  topShortage.slice(0,8).forEach(function(item){
    h+='<div class="alert-item"><span>'+escapeHtml(item.key)+' '+escapeHtml(item.name||'')+'</span><span class="alert-badge red">'+fmt(Math.abs(item.compareGap||0),2)+' 吨</span></div>';
  });
  h+='</div>';
  h+='<div class="alert-box"><h4 style="color:var(--warning)">安全库存风险</h4>';
  if(!safeRisk.length) h+='<div style="font-size:12px;color:var(--text-dim)">暂无低于安全库存的物料</div>';
  safeRisk.slice(0,8).forEach(function(item){
    h+='<div class="alert-item"><span>'+escapeHtml(item.key)+' '+escapeHtml(item.name||'')+'</span><span class="alert-badge yellow">'+fmt(Math.abs(item.safeGap||0),2)+' 吨</span></div>';
  });
  h+='</div></div>';

  h+='<div class="charts-row">';
  h+='<div class="chart-box"><h3>采购缺口 TOP15</h3><div class="chart-wrap"><canvas id="chartProcGap"></canvas></div></div>';
  h+='<div class="chart-box"><h3>安全库存风险 TOP15</h3><div class="chart-wrap"><canvas id="chartProcSafe"></canvas></div></div>';
  h+='</div>';

  h+='<div class="table-box"><h3>重点原料卡片</h3><div style="font-size:11px;color:var(--text-dim);margin-bottom:8px;padding:0 16px">小矩形保留风险排序，点击可看单个原料详情；下方明细表继续保留。</div><div class="inv-grid" onclick="handleInvClick(event)" style="padding:0 16px 16px">';
  focusCards.forEach(function(item){
    var statusMeta=procurementStatusMeta(item.status);
    var gapLabel=item.planMatched ? ('计划差额 ' + fmt(item.compareGap,2) + ' 吨') : (item.safeGap != null ? ('安全差额 ' + fmt(item.safeGap,2) + ' 吨') : '未匹配计划');
    var detail=JSON.stringify({ t:'proc_item', key:item.key });
    h+='<div class="inv-card'+((Number(item.compareGap||0)<0 || Number(item.safeGap||0)<0)?' low':'')+'" data-detail="'+detail.replace(/"/g,'&quot;')+'">';
    h+='<div class="inv-name">'+escapeHtml(item.key)+'<span style="display:block;font-size:10px;color:var(--text-dim);font-weight:400;margin-top:2px">'+escapeHtml(item.name||'')+'</span></div>';
    h+='<div class="inv-stock">'+fmt(item.available,2)+'<span style="font-size:10px;font-weight:400"> 吨</span></div>';
    h+='<div style="font-size:11px;color:var(--text-dim);margin-top:4px">'+escapeHtml(gapLabel)+'</div>';
    h+='<div style="margin-top:8px"><span style="display:inline-block;padding:2px 8px;border-radius:999px;background:'+statusMeta.bg+';color:'+statusMeta.color+';font-size:11px;font-weight:600">'+escapeHtml(item.status)+'</span></div>';
    h+='</div>';
  });
  h+='</div></div>';

  h+='<div class="table-box"><h3>原料采购明细</h3><div style="font-size:11px;color:var(--text-dim);margin-bottom:8px">当前按风险排序，优先显示缺口和安全库存风险大的料号</div><div class="table-wrap"><table><thead><tr>';
  h+='<th>旧物料号</th><th>物料描述</th><th>SAP库存</th><th>计划库存</th><th>安全库存</th><th>月需求</th><th>采购计划</th><th>计划差额</th><th>安全差额</th><th>状态</th><th>库位/工厂</th>';
  h+='</tr></thead><tbody>';
  items.forEach(function(item){
    var meta=procurementStatusMeta(item.status);
    var loc=ensureArray(item.locations).slice(0,2).join(' / ');
    var plant=ensureArray(item.plants).slice(0,2).join(' / ');
    var place=[loc,plant].filter(function(x){ return !!x; }).join(' | ');
    h+='<tr>';
    h+='<td style="font-weight:600">'+escapeHtml(item.key)+'</td>';
    h+='<td>'+escapeHtml(item.name||'')+'</td>';
    h+='<td class="num">'+fmt(item.available,2)+'</td>';
    h+='<td class="num">'+(item.planMatched?fmt(item.planInventory,2):'-')+'</td>';
    h+='<td class="num">'+(item.safeStockKg>0?fmt(item.safeStock,2):'-')+'</td>';
    h+='<td class="num">'+(item.planMatched?fmt(item.need,2):'-')+'</td>';
    h+='<td class="num">'+(item.planMatched?fmt(item.purchasePlan,2):'-')+'</td>';
    h+='<td class="num" style="color:'+(Number(item.compareGap||0)<0?'var(--danger)':'var(--success)')+'">'+(item.planMatched?fmt(item.compareGap,2):'-')+'</td>';
    h+='<td class="num" style="color:'+(Number(item.safeGap||0)<0?'var(--warning)':'var(--success)')+'">'+(item.safeGap!=null?fmt(item.safeGap,2):'-')+'</td>';
    h+='<td><span style="display:inline-block;padding:2px 8px;border-radius:999px;background:'+meta.bg+';color:'+meta.color+';font-size:11px;font-weight:600">'+escapeHtml(item.status)+'</span></td>';
    h+='<td style="font-size:11px;color:var(--text-dim)">'+escapeHtml(place||'-')+'</td>';
    h+='</tr>';
  });
  h+='</tbody></table></div></div>';
  document.getElementById('contentArea').innerHTML=h;

  createChart('procGap','chartProcGap',function(c){return new Chart(c,{
    type:'bar',
    data:{
      labels:topShortage.map(function(x){ return x.key; }),
      datasets:[{label:'缺口(吨)',data:topShortage.map(function(x){ return Math.abs(Number(x.compareGap)||0); }),backgroundColor:'rgba(247,94,94,0.6)',borderColor:'#F75E5E',borderWidth:1}]
    },
    options:{indexAxis:'y',responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{x:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'}},y:{ticks:{color:'#9CA3AF',font:{size:9}},grid:{color:'rgba(255,255,255,0.04)'}}}}
  });});
  createChart('procSafe','chartProcSafe',function(c){return new Chart(c,{
    type:'bar',
    data:{
      labels:safeRisk.slice(0,15).map(function(x){ return x.key; }),
      datasets:[{label:'安全库存缺口(吨)',data:safeRisk.slice(0,15).map(function(x){ return Math.abs(Number(x.safeGap)||0); }),backgroundColor:'rgba(247,185,79,0.6)',borderColor:'#F7B94F',borderWidth:1}]
    },
    options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{x:{ticks:{color:'#6B7280',font:{size:9}},grid:{color:'rgba(255,255,255,0.04)'}},y:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'},title:{display:true,text:'吨',color:'#6B7280'}}}}
  });});
}
