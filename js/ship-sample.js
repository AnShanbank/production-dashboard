function pickShipSampleSheet(wb){
  if(wb.SheetNames.indexOf('Sheet1')>=0) return 'Sheet1';
  var best=wb.SheetNames[0], bestCols=0;
  wb.SheetNames.forEach(function(name){
    var rows=XLSX.utils.sheet_to_json(wb.Sheets[name], {header:1, defval:null, raw:true});
    var cols=0;
    rows.forEach(function(r){ cols=Math.max(cols, r ? r.length : 0); });
    if(cols>bestCols){ bestCols=cols; best=name; }
  });
  return best;
}
function buildShipSampleData(rows, exportDate, fileName, sheetName){
  var channelMap={
    domestic:{key:'domestic',label:'内贸',orderCount:0,matchedQty:0,mixingQty:0,readyQty:0,overdueQty:0,nearDueQty:0,overdueOrders:0},
    export:{key:'export',label:'外贸',orderCount:0,matchedQty:0,mixingQty:0,readyQty:0,overdueQty:0,nearDueQty:0,overdueOrders:0},
    other:{key:'other',label:'其他',orderCount:0,matchedQty:0,mixingQty:0,readyQty:0,overdueQty:0,nearDueQty:0,overdueOrders:0}
  };
  var productMap={};
  var summary={totalOrders:0,totalProducts:0,matchedQty:0,finishedUnshippedQty:0,mixingQty:0,readyQty:0,overdueQty:0,nearDueQty:0,overdueOrders:0};
  var shipSampleColumns=[
    {field:'seq', headers:['序列号'], fallback:[0]},
    {field:'inventory_location', headers:['库存地点'], fallback:[2]},
    {field:'match_date', headers:['匹配日期'], fallback:[4]},
    {field:'sales_document_no', headers:['销售和分销凭证号'], fallback:[6]},
    {field:'customer', headers:['客户脱敏','客户名称'], fallback:[8]},
    {field:'old_material_no', headers:['旧物料号'], fallback:[9]},
    {field:'batch_no', headers:['批号'], fallback:[10]},
    {field:'lot_no', headers:['批次号'], fallback:[11]},
    {field:'sales_order_qty', headers:['销售订单数量(3)'], fallback:[12]},
    {field:'blend_plan_reserved_qty', headers:['拼混计划占用数量'], fallback:[14]},
    {field:'blend_plan_available_qty', headers:['拼混计划可用数量'], fallback:[15]},
    {field:'inventory_reserved_qty', headers:['库存占用数量'], fallback:[16]},
    {field:'finished_unshipped_qty', headers:['成品未发货数量'], fallback:[20]},
    {field:'matched_unshipped_qty', headers:['已匹配未发货数量'], fallback:[21]},
    {field:'material_desc', headers:['物料描述'], fallback:[22]},
    {field:'distribution_channel_name', headers:['分销渠道名称'], fallback:[30,29]},
    {field:'order_no', headers:['订单号'], fallback:[31,6]},
    {field:'english_material_name', headers:['英文品名'], fallback:[42]},
    {field:'sold_to_party', headers:['售达方'], fallback:[45]},
    {field:'material_no', headers:['物料编号'], fallback:[46]}
  ];
  function shipSampleNormalizeHeader(value){
    return String(value||'').replace(/\s+/g,'').trim();
  }
  function detectShipSampleHeaderRow(){
    var expected={
      '匹配日期':1,
      '销售和分销凭证号':1,
      '订单号':1,
      '已匹配未发货数量':1,
      '成品未发货数量':1,
      '分销渠道名称':1,
      '售达方':1,
      '物料编号':1,
      '旧物料号':1
    };
    var bestIdx=0;
    var bestScore=-1;
    for(var ri=0;ri<Math.min(rows.length,8);ri++){
      var row=rows[ri]||[];
      var score=0;
      for(var ci=0;ci<row.length;ci++){
        if(expected[shipSampleNormalizeHeader(row[ci])]) score+=1;
      }
      if(score>bestScore){
        bestScore=score;
        bestIdx=ri;
      }
    }
    return bestScore>=4 ? bestIdx : 0;
  }
  function resolveShipSampleColumns(headerRow){
    var positions={};
    (headerRow||[]).forEach(function(cell, idx){
      var key=shipSampleNormalizeHeader(cell);
      if(!key) return;
      if(!positions[key]) positions[key]=[];
      positions[key].push(idx);
    });
    var resolved={};
    var missing=[];
    shipSampleColumns.forEach(function(spec){
      var idx=null;
      for(var hi=0;hi<spec.headers.length;hi++){
        var headerKey=shipSampleNormalizeHeader(spec.headers[hi]);
        var list=positions[headerKey];
        if(list && list.length){
          idx=list[0];
          break;
        }
      }
      if(idx===null || idx===undefined){
        for(var fi=0;fi<spec.fallback.length;fi++){
          if(spec.fallback[fi]!==null && spec.fallback[fi]!==undefined){
            idx=spec.fallback[fi];
            break;
          }
        }
      }
      if(idx===null || idx===undefined) missing.push(spec.field);
      resolved[spec.field]=idx;
    });
    return {resolved:resolved, missing:missing};
  }
  var headerRowIdx=detectShipSampleHeaderRow();
  var headerRow=rows[headerRowIdx]||[];
  var resolvedColumnsInfo=resolveShipSampleColumns(headerRow);
  var columnIndexMap=resolvedColumnsInfo.resolved;
  function rowValue(row, field){
    var idx=columnIndexMap[field];
    if(idx===null || idx===undefined || idx<0 || idx>=row.length) return null;
    return row[idx];
  }
  for(var i=headerRowIdx+1;i<rows.length;i++){
    var row=rows[i];
    if(!row||!row.length) continue;
    var productCode=String(rowValue(row,'old_material_no')||rowValue(row,'material_no')||'').trim();
    var orderNo=String(rowValue(row,'order_no')||rowValue(row,'sales_document_no')||'').trim();
    var salesDoc=String(rowValue(row,'sales_document_no')||'').trim();
    var matchedQty=parseExcelNumber(rowValue(row,'matched_unshipped_qty'));
    var finishedUnshippedQty=parseExcelNumber(rowValue(row,'finished_unshipped_qty'));
    var mixPlanQty=parseExcelNumber(rowValue(row,'blend_plan_reserved_qty'));
    var orderQty=parseExcelNumber(rowValue(row,'sales_order_qty'));
    if(!productCode || (!orderNo && !salesDoc)) continue;
    if(matchedQty<=0 && finishedUnshippedQty<=0 && mixPlanQty<=0 && orderQty<=0) continue;
    var matchDateObj=parseExcelDate(rowValue(row,'match_date'));
    var channel=String(rowValue(row,'distribution_channel_name')||'').trim()||'其他';
    var channelKey=channel==='内贸'?'domestic':channel==='外贸'?'export':'other';
    var cycleLimitDays=channel==='内贸'?30:channel==='外贸'?45:0;
    var ageDays=matchDateObj?Math.floor((exportDate-matchDateObj)/86400000):null;
    var isMixing=finishedUnshippedQty===0 && mixPlanQty>0;
    var isOverdue=matchedQty>0 && cycleLimitDays>0 && ageDays!==null && ageDays>cycleLimitDays;
    var nearDueLine=cycleLimitDays>0?Math.max(cycleLimitDays-7,Math.floor(cycleLimitDays*0.8)):0;
    var isNearDue=matchedQty>0 && !isOverdue && cycleLimitDays>0 && ageDays!==null && ageDays>=nearDueLine;
    var readyQty=Math.max(matchedQty-(isMixing?matchedQty:0),0);
    var statusKey=isOverdue?'overdue':isMixing?'mixing':isNearDue?'near_due':'ready';
    var statusLabel=isOverdue?'超周期未发货':isMixing?'拼混中':isNearDue?'临近预警':'待发货';
    var order={
      seq:String(rowValue(row,'seq')||'').trim(),
      orderNo:orderNo,
      salesDoc:salesDoc,
      matchDate:formatIsoDate(matchDateObj),
      matchDateLabel:formatShortDate(matchDateObj),
      customer:String(rowValue(row,'customer')||rowValue(row,'sold_to_party')||'').trim(),
      productCode:productCode,
      materialNo:String(rowValue(row,'material_no')||'').trim(),
      productName:String(rowValue(row,'material_desc')||'').trim(),
      englishName:String(rowValue(row,'english_material_name')||'').trim(),
      batch:String(rowValue(row,'batch_no')||rowValue(row,'lot_no')||'').trim(),
      location:String(rowValue(row,'inventory_location')||'').trim(),
      channel:channel,
      orderQty:round2(orderQty),
      matchedQty:round2(matchedQty),
      finishedUnshippedQty:round2(finishedUnshippedQty),
      mixPlanQty:round2(mixPlanQty),
      mixPlanAvailQty:round2(parseExcelNumber(rowValue(row,'blend_plan_available_qty'))),
      stockOccupiedQty:round2(parseExcelNumber(rowValue(row,'inventory_reserved_qty'))),
      ageDays:ageDays,
      cycleLimitDays:cycleLimitDays,
      isMixing:isMixing,
      isOverdue:isOverdue,
      isNearDue:isNearDue,
      statusKey:statusKey,
      statusLabel:statusLabel
    };
    if(!productMap[productCode]){
      productMap[productCode]={
        code:productCode,
        name:order.productName||order.englishName||productCode,
        materialNo:order.materialNo,
        orderCount:0,
        matchedQty:0,
        finishedUnshippedQty:0,
        mixingQty:0,
        readyQty:0,
        overdueQty:0,
        nearDueQty:0,
        overdueOrders:0,
        oldestAgeDays:0,
        earliestMatchDate:'',
        earliestMatchDateLabel:'',
        channelMix:{domestic:0,export:0,other:0},
        orders:[]
      };
    }
    var product=productMap[productCode];
    product.orderCount+=1;
    product.matchedQty=round2(product.matchedQty+matchedQty);
    product.finishedUnshippedQty=round2(product.finishedUnshippedQty+finishedUnshippedQty);
    product.mixingQty=round2(product.mixingQty+(isMixing?matchedQty:0));
    product.readyQty=round2(product.readyQty+readyQty);
    product.overdueQty=round2(product.overdueQty+(isOverdue?matchedQty:0));
    product.nearDueQty=round2(product.nearDueQty+(isNearDue?matchedQty:0));
    if(isOverdue) product.overdueOrders+=1;
    if(ageDays!==null && ageDays>product.oldestAgeDays) product.oldestAgeDays=ageDays;
    if(matchDateObj){
      var matchIso=formatIsoDate(matchDateObj);
      if(!product.earliestMatchDate || matchIso<product.earliestMatchDate){
        product.earliestMatchDate=matchIso;
        product.earliestMatchDateLabel=formatShortDate(matchDateObj);
      }
    }
    product.channelMix[channelKey]+=matchedQty;
    product.orders.push(order);
    channelMap[channelKey].orderCount+=1;
    channelMap[channelKey].matchedQty=round2(channelMap[channelKey].matchedQty+matchedQty);
    channelMap[channelKey].mixingQty=round2(channelMap[channelKey].mixingQty+(isMixing?matchedQty:0));
    channelMap[channelKey].readyQty=round2(channelMap[channelKey].readyQty+readyQty);
    channelMap[channelKey].overdueQty=round2(channelMap[channelKey].overdueQty+(isOverdue?matchedQty:0));
    channelMap[channelKey].nearDueQty=round2(channelMap[channelKey].nearDueQty+(isNearDue?matchedQty:0));
    if(isOverdue) channelMap[channelKey].overdueOrders+=1;
    summary.totalOrders+=1;
    summary.matchedQty=round2(summary.matchedQty+matchedQty);
    summary.finishedUnshippedQty=round2(summary.finishedUnshippedQty+finishedUnshippedQty);
    summary.mixingQty=round2(summary.mixingQty+(isMixing?matchedQty:0));
    summary.readyQty=round2(summary.readyQty+readyQty);
    summary.overdueQty=round2(summary.overdueQty+(isOverdue?matchedQty:0));
    summary.nearDueQty=round2(summary.nearDueQty+(isNearDue?matchedQty:0));
    if(isOverdue) summary.overdueOrders+=1;
  }
  var statusRank={overdue:4,mixing:3,near_due:2,ready:1};
  var products=Object.values(productMap).map(function(product){
    product.orders.sort(function(a,b){
      var diff=(statusRank[b.statusKey]||0)-(statusRank[a.statusKey]||0);
      if(diff!==0) return diff;
      return (b.ageDays||0)-(a.ageDays||0);
    });
    product.statusKey=product.overdueQty>0?'overdue':product.mixingQty>0?'mixing':product.nearDueQty>0?'near_due':'ready';
    product.statusLabel=product.statusKey==='overdue'?'超周期':product.statusKey==='mixing'?'拼混中':product.statusKey==='near_due'?'临近预警':'待发货';
    product.channelSummary=[
      product.channelMix.domestic>0?'内贸 '+fmt(product.channelMix.domestic,1):'',
      product.channelMix.export>0?'外贸 '+fmt(product.channelMix.export,1):'',
      product.channelMix.other>0?'其他 '+fmt(product.channelMix.other,1):''
    ].filter(Boolean).join(' | ');
    return product;
  }).sort(function(a,b){
    return (b.overdueQty-a.overdueQty) || (b.mixingQty-a.mixingQty) || (b.matchedQty-a.matchedQty) || a.code.localeCompare(b.code);
  });
  summary.totalProducts=products.length;
  // #region debug-point B:legacy-build-result
  reportLegacyShipDebug('B','production-assistant.html:buildShipSampleData','[DEBUG] legacy ship parse result',{
    fileName:fileName||'',
    sheetName:sheetName||'',
    rowCount:(rows||[]).length,
    headerRowIdx:headerRowIdx,
    missingColumns:resolvedColumnsInfo.missing||[],
    totalProducts:summary.totalProducts||0,
    totalOrders:summary.totalOrders||0,
    topProductCode:(products[0]&&products[0].code)||'',
    topProductOrders:(products[0]&&products[0].orderCount)||0
  });
  // #endregion
  return {
    loaded:true,
    fileName:fileName||'船样.xlsx',
    sheetName:sheetName||'Sheet1',
    exportedAt:exportDate.toISOString(),
    exportedDate:formatIsoDate(exportDate),
    products:products,
    channels:channelMap,
    summary:summary
  };
}
function shipStatusMeta(statusKey){
  if(statusKey==='overdue') return {fg:'var(--danger)',bg:'var(--danger-bg)',label:'超周期'};
  if(statusKey==='mixing') return {fg:'var(--warning)',bg:'var(--warning-bg)',label:'拼混中'};
  if(statusKey==='near_due') return {fg:'var(--purple)',bg:'var(--purple-bg)',label:'临近预警'};
  return {fg:'var(--success)',bg:'var(--success-bg)',label:'待发货'};
}
function shipStatusBadge(statusKey,label){
  var meta=shipStatusMeta(statusKey);
  return '<span style="display:inline-block;padding:2px 8px;border-radius:10px;font-size:10px;color:'+meta.fg+';background:'+meta.bg+'">'+escapeHtml(label||meta.label)+'</span>';
}
function matchShipSampleProduct(product, filterKey, keyword){
  var passFilter = filterKey === 'all'
    || (filterKey === 'domestic' && (product.channelMix && product.channelMix.domestic > 0))
    || (filterKey === 'export' && (product.channelMix && product.channelMix.export > 0))
    || (filterKey === 'mixing' && (product.mixingQty || 0) > 0)
    || (filterKey === 'overdue' && (product.overdueQty || 0) > 0);
  if (!passFilter) return false;
  var kw = String(keyword || '').trim().toLowerCase();
  if (!kw) return true;
  if (String(product.code || '').toLowerCase().indexOf(kw) >= 0) return true;
  if (String(product.name || '').toLowerCase().indexOf(kw) >= 0) return true;
  return (product.orders || []).some(function(order) {
    return String(order.customer || '').toLowerCase().indexOf(kw) >= 0;
  });
}
function setShipSampleFilter(filterKey){
  activeShipSampleFilter = filterKey || 'all';
  renderShipSample();
}
function setShipSampleSearch(val){
  shipSampleSearch = val || '';
  renderShipSample();
}
function shipColFilterTextMatch(value, filterText){
  var kw=String(filterText||'').trim();
  if(!kw) return true;
  var text=String(value==null?'':value).trim();
  var m=kw.match(/^(>=|<=|>|<|=)\s*(.+)$/);
  if(m){
    var op=m[1];
    var rhsRaw=String(m[2]).replace(/,/g,'').replace(/[^\d.\-]/g,'');
    var lhsRaw=String(text).replace(/,/g,'').replace(/[^\d.\-]/g,'');
    var rhs=Number(rhsRaw);
    var lhs=Number(lhsRaw);
    if(isFinite(lhs) && isFinite(rhs) && rhsRaw!==''){
      if(op==='>=') return lhs>=rhs;
      if(op==='<=') return lhs<=rhs;
      if(op==='>') return lhs>rhs;
      if(op==='<') return lhs<rhs;
      return lhs===rhs;
    }
  }
  return text.toLowerCase().indexOf(kw.toLowerCase())>=0;
}
function normalizeShipColFilterState(raw){
  if(!raw) return null;
  if(typeof raw==='string'){
    var t=String(raw).trim();
    return t?{ text:t, selected:null }:null;
  }
  var text=String(raw.text||'').trim();
  var selected=Array.isArray(raw.selected)?raw.selected.map(function(v){ return String(v); }):null;
  if(!text && (!selected || selected===null)) return null;
  return { text:text, selected:selected };
}
function shipColFilterStateActive(state){
  var s=normalizeShipColFilterState(state);
  if(!s) return false;
  if(s.text) return true;
  return Array.isArray(s.selected);
}
function shipColFiltersActive(filters){
  if(!filters) return false;
  return Object.keys(filters).some(function(k){ return shipColFilterStateActive(filters[k]); });
}
function shipColDisplayValue(value){
  if(value==null || value==='') return '(空白)';
  return String(value);
}
function shipColFilterPass(value, state){
  var s=normalizeShipColFilterState(state);
  if(!s) return true;
  var text=shipColDisplayValue(value);
  if(Array.isArray(s.selected) && s.selected.indexOf(text)<0) return false;
  if(s.text && !shipColFilterTextMatch(text==='(空白)'?'':text, s.text)) return false;
  return true;
}
var shipExcelFilterUi={
  open:false,
  scope:'',
  col:'',
  label:'',
  listSearch:'',
  draftText:'',
  draftSelected:null,
  allValues:[]
};
function getShipExcelFilterBag(scope){
  if(scope==='overdue') return shipDbState.overdueColFilters||(shipDbState.overdueColFilters={});
  if(scope==='salesOrder') return shipDbState.salesOrderColFilters||(shipDbState.salesOrderColFilters={});
  if(scope==='product') return shipDbState.productColFilters||(shipDbState.productColFilters={});
  if(scope==='quality') return shipDbState.qualityColFilters||(shipDbState.qualityColFilters={});
  if(scope==='prefs') return shipDbState.prefsColFilters||(shipDbState.prefsColFilters={});
  if(scope==='qihold') return qiHoldState.colFilters||(qiHoldState.colFilters={});
  if(scope==='procRisk') return procRiskState.colFilters||(procRiskState.colFilters={});
  if(scope==='procFollow') return procFollowState.colFilters||(procFollowState.colFilters={});
  if(scope==='factoryShip') return factoryShipState.colFilters||(factoryShipState.colFilters={});
  if(scope==='factoryShipCust') return factoryShipState.custColFilters||(factoryShipState.custColFilters={});
  if(scope==='customer'){
    if(!shipDbState.customerDrawer) shipDbState.customerDrawer={};
    return shipDbState.customerDrawer.orderColFilters||(shipDbState.customerDrawer.orderColFilters={});
  }
  if(scope==='productOrder'){
    if(!shipDbState.productDrawer) shipDbState.productDrawer={};
    return shipDbState.productDrawer.orderColFilters||(shipDbState.productDrawer.orderColFilters={});
  }
  if(scope==='salesLine'){
    if(!shipDbState.salesOrderDrawer) shipDbState.salesOrderDrawer={};
    return shipDbState.salesOrderDrawer.orderColFilters||(shipDbState.salesOrderDrawer.orderColFilters={});
  }
  if(scope==='legacyProduct') return shipSampleColFilters||(shipSampleColFilters={});
  if(scope==='legacyOrder') return shipSampleOrderColFilters||(shipSampleOrderColFilters={});
  return {};
}
function getShipExcelFilterValue(scope, item, col){
  if(scope==='overdue'){
    if(col==='stage_name') return String(item.stage_name||'待匹配');
    return compareShipDbOverdueValue(item, col);
  }
  if(scope==='salesOrder') return compareShipDbSalesOrderValue(item, col);
  if(scope==='product') return compareShipDbProductValue(item, col);
  if(scope==='quality') return compareShipDbQualityValue(item, col);
  if(scope==='prefs') return compareShipDbPrefsValue(item, col);
  if(scope==='qihold') return compareQiHoldValue(item, col);
  if(scope==='procRisk') return compareProcRiskValue(item, col);
  if(scope==='procFollow') return compareProcRiskValue(item, col);
  if(scope==='factoryShip') return compareFactoryShipValue(item, col);
  if(scope==='factoryShipCust') return compareFactoryShipCustValue(item, col);
  if(scope==='customer') return compareShipDbCustomerOrderValue(item, col);
  if(scope==='productOrder') return compareShipDbProductOrderValue(item, col);
  if(scope==='salesLine') return compareShipDbSalesLineValue(item, col);
  if(scope==='legacyProduct') return compareShipSampleProductValue(item, col);
  if(scope==='legacyOrder') return compareShipSampleOrderValue(item, col);
  return '';
}
function getShipExcelFilterSourceRows(scope, skipCol){
  if(scope==='overdue'){
    return getShipDbOverdueDisplayOrdersEx(window._shipDbOverdueSourceOrders||[], skipCol);
  }
  if(scope==='salesOrder'){
    return getShipDbDisplaySalesOrdersEx(window._shipDbSalesOrderSource||[], skipCol);
  }
  if(scope==='product'){
    return getShipDbDisplayProductsEx(window._shipDbProductSource||[], skipCol);
  }
  if(scope==='quality'){
    return getShipDbDisplayQualityRowsEx(window._shipDbQualitySource||shipDbState.qualityRows||[], skipCol);
  }
  if(scope==='prefs'){
    return getShipDbDisplayPrefsAggEx(window._shipDbPrefsAggSource||[], skipCol);
  }
  if(scope==='qihold'){
    return getQiHoldDisplayRowsEx(window._qiHoldSourceRows||((qiHoldState.data&&qiHoldState.data.rows)||[]), skipCol);
  }
  if(scope==='procRisk'){
    return getProcRiskDisplayRowsEx(window._procRiskSource||getProcRiskSourceRows(), skipCol);
  }
  if(scope==='procFollow'){
    return getProcFollowDisplayRowsEx(window._procFollowSource||getProcFollowSourceRows(), skipCol);
  }
  if(scope==='factoryShip'){
    return getFactoryShipDisplayProductsEx(window._factoryShipSource||((factoryShipState.data&&factoryShipState.data.products)||[]), skipCol);
  }
  if(scope==='factoryShipCust'){
    return getFactoryShipCustDisplayRowsEx(window._factoryShipCustSource||[], skipCol);
  }
  if(scope==='customer'){
    var customers=window._shipDbCustomerBlocks||[];
    var customer=customers[(shipDbState.customerDrawer&&shipDbState.customerDrawer.customerIdx)||-1];
    return getShipDbCustomerDrawerDisplayOrdersEx((customer&&customer.orders)||[], skipCol);
  }
  if(scope==='productOrder'){
    var products=window._shipDbProducts||[];
    var product=products[(shipDbState.productDrawer&&shipDbState.productDrawer.productIdx)||-1];
    return getShipDbProductDrawerDisplayOrdersEx((product&&product.orders)||[], skipCol);
  }
  if(scope==='salesLine'){
    var salesOrders=window._shipDbSalesOrders||[];
    var sales=salesOrders[(shipDbState.salesOrderDrawer&&shipDbState.salesOrderDrawer.salesIdx)||-1];
    return getShipDbSalesLineDisplayOrdersEx((sales&&sales.orders)||[], skipCol);
  }
  if(scope==='legacyProduct'){
    var legacyProducts=(store.shipSample&&store.shipSample.products)||[];
    return getShipSampleDisplayProductsEx(legacyProducts, skipCol);
  }
  if(scope==='legacyOrder'){
    var list=window._shipSampleProducts||((store.shipSample&&store.shipSample.products)||[]);
    var p=list[shipSampleDrawerProductIdx];
    return getShipSampleDisplayOrdersEx((p&&p.orders)||[], skipCol);
  }
  return [];
}
function applyShipExcelFilterBag(scope, nextBag){
  if(scope==='overdue'){
    shipDbState.overdueColFilters=nextBag;
    refreshShipDbOverdueTable();
    return;
  }
  if(scope==='salesOrder'){
    shipDbState.salesOrderColFilters=nextBag;
    refreshShipDbSalesOrderTable();
    return;
  }
  if(scope==='product'){
    shipDbState.productColFilters=nextBag;
    refreshShipDbProductTable();
    return;
  }
  if(scope==='quality'){
    shipDbState.qualityColFilters=nextBag;
    refreshShipDbQualityTable();
    return;
  }
  if(scope==='prefs'){
    shipDbState.prefsColFilters=nextBag;
    refreshShipDbPrefsTable();
    return;
  }
  if(scope==='qihold'){
    qiHoldState.colFilters=nextBag||{};
    refreshQiHoldTable();
    return;
  }
  if(scope==='procRisk'){
    procRiskState.colFilters=nextBag||{};
    refreshProcRiskDrawer();
    return;
  }
  if(scope==='procFollow'){
    procFollowState.colFilters=nextBag||{};
    refreshProcFollowDrawer();
    return;
  }
  if(scope==='factoryShip'){
    factoryShipState.colFilters=nextBag||{};
    renderFactoryShipBody();
    return;
  }
  if(scope==='factoryShipCust'){
    factoryShipState.custColFilters=nextBag||{};
    renderFactoryShipProductCustTable();
    return;
  }
  if(scope==='customer'){
    if(!shipDbState.customerDrawer) shipDbState.customerDrawer={};
    shipDbState.customerDrawer.orderColFilters=nextBag;
    refreshShipDbCustomerOrderList();
    return;
  }
  if(scope==='productOrder'){
    if(!shipDbState.productDrawer) shipDbState.productDrawer={};
    shipDbState.productDrawer.orderColFilters=nextBag;
    var pIdx=shipDbState.productDrawer.productIdx;
    if(pIdx!=null && pIdx>=0) showShipDbProductDrawer(pIdx);
    return;
  }
  if(scope==='salesLine'){
    if(!shipDbState.salesOrderDrawer) shipDbState.salesOrderDrawer={};
    shipDbState.salesOrderDrawer.orderColFilters=nextBag;
    var sIdx=shipDbState.salesOrderDrawer.salesIdx;
    if(sIdx!=null && sIdx>=0) showShipDbSalesOrderDrawer(sIdx);
    return;
  }
  if(scope==='legacyProduct'){
    shipSampleColFilters=nextBag;
    renderShipSample();
    return;
  }
  if(scope==='legacyOrder'){
    shipSampleOrderColFilters=nextBag;
    if(shipSampleDrawerProductIdx>=0) showShipSampleProductDrawer(shipSampleDrawerProductIdx);
  }
}
function clearShipExcelFilterScope(scope){
  applyShipExcelFilterBag(scope, {});
  closeShipExcelFilterPopup();
}
function buildShipExcelFilterBtn(scope, col){
  var bag=getShipExcelFilterBag(scope);
  var active=shipColFilterStateActive(bag[col]);
  return '<button type="button" class="col-filter-btn'+(active?' active':'')+'" data-excel-filter-scope="'+escapeHtml(scope)+'" data-excel-filter-col="'+escapeHtml(col)+'" title="筛选" onclick="event.stopPropagation();openShipExcelFilterPopup(this)">▾</button>';
}
function getShipExcelFilterColumnHelp(scope, col){
  if(scope==='overdue' || scope==='customer' || scope==='salesOrder' || scope==='productOrder' || scope==='salesLine'){
    if(col==='order_key' || col==='orderId' || col==='salesDocumentNo' || col==='sales_document_no'){
      return '口径：取自船样订单快照（`船样.xlsx` / SAP 船样报表）。'+
        '<br><strong>销售单</strong>＝报表「销售和分销凭证号」；<strong>订单号</strong>＝报表「订单号」（SAP 订单行）。'+
        '<br>同一销售单常拆成多行，订单主线用「销售单 + 订单号」定位一行。';
    }
  }
  return '';
}
function destroyShipExcelFilterPopup(){
  var old=document.getElementById('shipExcelFilterPopup');
  if(old) old.remove();
}
function ensureShipExcelFilterPopup(){
  var el=document.getElementById('shipExcelFilterPopup');
  if(el && el.getAttribute('data-ef-ver')==='3') return el;
  if(el) el.remove();
  el=document.createElement('div');
  el.id='shipExcelFilterPopup';
  el.className='excel-filter-popup';
  el.setAttribute('data-ef-ver','3');
  el.innerHTML='<div class="ef-title" data-ef-title></div>'+
    '<div class="ef-source" data-ef-source style="display:none"></div>'+
    '<input class="ef-search" data-ef-search type="text" placeholder="搜索列表，点「完成筛选」后只保留匹配项">'+
    '<input class="ef-search" data-ef-text type="text" placeholder="输入条件（可选），如销售单号片段或 &gt;30">'+
    '<div class="ef-hint">勾选要保留的值；也可在上方搜索框输入后直接点「完成筛选」。输入条件支持比较符，如 &gt;30。</div>'+
    '<div class="ef-status" data-ef-status></div>'+
    '<div class="ef-actions-top">'+
      '<button type="button" data-ef-all>全选</button>'+
      '<button type="button" data-ef-none>全不选</button>'+
      '<button type="button" data-ef-clear-col>清除本列</button>'+
    '</div>'+
    '<div class="ef-list" data-ef-list></div>'+
    '<div class="ef-footer">'+
      '<button type="button" class="btn" data-ef-cancel>取消</button>'+
      '<button type="button" class="btn btn-primary" data-ef-ok>完成筛选</button>'+
    '</div>';
  document.body.appendChild(el);
  el.addEventListener('mousedown', function(e){ e.stopPropagation(); });
  el.addEventListener('click', function(e){ e.stopPropagation(); });
  el.querySelector('[data-ef-search]').addEventListener('input', function(e){
    shipExcelFilterUi.listSearch=e.target.value||'';
    renderShipExcelFilterChecklist();
  });
  el.querySelector('[data-ef-text]').addEventListener('input', function(e){
    shipExcelFilterUi.draftText=e.target.value||'';
    updateShipExcelFilterStatus(shipExcelFilterUi.draftText
      ? '条件已输入，下方列表会预览匹配项；点「完成筛选」后生效'
      : '');
    renderShipExcelFilterChecklist();
  });
  el.querySelector('[data-ef-all]').addEventListener('click', function(e){
    e.preventDefault();
    e.stopPropagation();
    shipExcelFilterUi.draftSelected=shipExcelFilterUi.allValues.slice();
    updateShipExcelFilterStatus('已全选 '+shipExcelFilterUi.draftSelected.length+' 项');
    renderShipExcelFilterChecklist();
  });
  el.querySelector('[data-ef-none]').addEventListener('click', function(e){
    e.preventDefault();
    e.stopPropagation();
    shipExcelFilterUi.draftSelected=[];
    updateShipExcelFilterStatus('已全不选（当前 0 项勾选）。点「完成筛选」后列表会变空；若只想清除筛选用「清除本列」。');
    renderShipExcelFilterChecklist();
  });
  el.querySelector('[data-ef-clear-col]').addEventListener('click', function(e){
    e.preventDefault();
    e.stopPropagation();
    var bag=getShipExcelFilterBag(shipExcelFilterUi.scope);
    delete bag[shipExcelFilterUi.col];
    applyShipExcelFilterBag(shipExcelFilterUi.scope, bag);
    closeShipExcelFilterPopup();
  });
  el.querySelector('[data-ef-cancel]').addEventListener('click', function(e){
    e.preventDefault();
    e.stopPropagation();
    closeShipExcelFilterPopup();
  });
  el.querySelector('[data-ef-ok]').addEventListener('click', function(e){
    e.preventDefault();
    e.stopPropagation();
    applyShipExcelFilterPopup();
  });
  el.querySelector('[data-ef-list]').addEventListener('click', function(e){
    var label=e.target.closest('label.ef-item');
    if(!label) return;
    var input=label.querySelector('input[type="checkbox"]');
    if(!input) return;
    // 用 index，避免属性转义导致勾选不同步
    if(e.target!==input){
      e.preventDefault();
      input.checked=!input.checked;
    }
    var idx=Number(input.getAttribute('data-ef-idx'));
    var val=shipExcelFilterUi.allValues[idx];
    if(val==null) return;
    if(!Array.isArray(shipExcelFilterUi.draftSelected)){
      shipExcelFilterUi.draftSelected=shipExcelFilterUi.allValues.slice();
    }
    var pos=shipExcelFilterUi.draftSelected.indexOf(val);
    if(input.checked && pos<0) shipExcelFilterUi.draftSelected.push(val);
    if(!input.checked && pos>=0) shipExcelFilterUi.draftSelected.splice(pos,1);
    updateShipExcelFilterStatus('已勾选 '+shipExcelFilterUi.draftSelected.length+' / '+shipExcelFilterUi.allValues.length+' 项');
  });
  if(!document.body._shipExcelFilterDocBound){
    document.body._shipExcelFilterDocBound=true;
    document.addEventListener('mousedown', function(e){
      if(!shipExcelFilterUi.open) return;
      if(e.target.closest('#shipExcelFilterPopup')) return;
      if(e.target.closest('[data-excel-filter-scope]')) return;
      closeShipExcelFilterPopup();
    });
    document.addEventListener('keydown', function(e){
      if(e.key==='Escape') closeShipExcelFilterPopup();
    });
  }
  return el;
}
function updateShipExcelFilterStatus(msg){
  var el=document.getElementById('shipExcelFilterPopup');
  if(!el) return;
  var status=el.querySelector('[data-ef-status]');
  if(status) status.textContent=msg||'';
}
function renderShipExcelFilterChecklist(){
  var el=ensureShipExcelFilterPopup();
  var list=el.querySelector('[data-ef-list]');
  var search=String(shipExcelFilterUi.listSearch||'').trim();
  var cond=String(shipExcelFilterUi.draftText||'').trim();
  var visibleIdx=[];
  shipExcelFilterUi.allValues.forEach(function(v, idx){
    var raw=v==='(空白)'?'':v;
    if(search && String(v).toLowerCase().indexOf(search.toLowerCase())<0 && !shipColFilterTextMatch(raw, search)) return;
    if(cond && !shipColFilterTextMatch(raw, cond) && String(v).toLowerCase().indexOf(cond.toLowerCase())<0) return;
    visibleIdx.push(idx);
  });
  if(!visibleIdx.length){
    list.innerHTML='<div class="ef-empty">无匹配项</div>';
    return;
  }
  var selected=shipExcelFilterUi.draftSelected;
  var h='';
  visibleIdx.forEach(function(idx){
    var v=shipExcelFilterUi.allValues[idx];
    var checked=!Array.isArray(selected) || selected.indexOf(v)>=0;
    h+='<label class="ef-item"><input type="checkbox" data-ef-idx="'+idx+'" '+(checked?'checked':'')+'><span>'+escapeHtml(v)+'</span></label>';
  });
  list.innerHTML=h;
}
function openShipExcelFilterPopup(btn){
  var scope=btn.getAttribute('data-excel-filter-scope')||'';
  var col=btn.getAttribute('data-excel-filter-col')||'';
  if(!scope||!col) return;
  // 再次点击同一列 ▾：关闭
  if(shipExcelFilterUi.open && shipExcelFilterUi.scope===scope && shipExcelFilterUi.col===col){
    closeShipExcelFilterPopup();
    return;
  }
  var labelText=col;
  var head=btn.parentElement;
  if(head){
    var clone=head.cloneNode(true);
    var removeBtn=clone.querySelector('.col-filter-btn,.sort-ind');
    while(removeBtn){ removeBtn.remove(); removeBtn=clone.querySelector('.col-filter-btn,.sort-ind'); }
    labelText=String(clone.textContent||col).trim()||col;
  }
  var bag=getShipExcelFilterBag(scope);
  var current=normalizeShipColFilterState(bag[col])||{ text:'', selected:null };
  var rows=getShipExcelFilterSourceRows(scope, col);
  var map={};
  var allValues=[];
  rows.forEach(function(item){
    var v=shipColDisplayValue(getShipExcelFilterValue(scope, item, col));
    if(!map[v]){ map[v]=1; allValues.push(v); }
  });
  allValues.sort(function(a,b){
    return String(a).localeCompare(String(b), 'zh-Hans-CN', { numeric:true, sensitivity:'base' });
  });
  shipExcelFilterUi.open=true;
  shipExcelFilterUi.scope=scope;
  shipExcelFilterUi.col=col;
  shipExcelFilterUi.label=labelText;
  shipExcelFilterUi.listSearch='';
  shipExcelFilterUi.draftText=current.text||'';
  shipExcelFilterUi.draftSelected=Array.isArray(current.selected)?current.selected.slice():null;
  shipExcelFilterUi.allValues=allValues;
  var el=ensureShipExcelFilterPopup();
  el.querySelector('[data-ef-title]').textContent='筛选：'+labelText;
  var help=getShipExcelFilterColumnHelp(scope, col);
  var sourceEl=el.querySelector('[data-ef-source]');
  if(sourceEl){
    if(help){
      sourceEl.style.display='block';
      sourceEl.innerHTML=help;
    }else{
      sourceEl.style.display='none';
      sourceEl.innerHTML='';
    }
  }
  el.querySelector('[data-ef-search]').value='';
  el.querySelector('[data-ef-text]').value=shipExcelFilterUi.draftText;
  updateShipExcelFilterStatus(Array.isArray(shipExcelFilterUi.draftSelected)
    ?('当前勾选 '+shipExcelFilterUi.draftSelected.length+' / '+allValues.length+' 项')
    :('共 '+allValues.length+' 项可选，默认全选'));
  renderShipExcelFilterChecklist();
  el.classList.add('open');
  el.style.display='';
  el.style.visibility='';
  var rect=btn.getBoundingClientRect();
  var top=rect.bottom+4;
  var left=rect.left;
  // 先确保已显示再量尺寸，避免被旧 inline display 卡住
  var pw=el.offsetWidth||340;
  var ph=el.offsetHeight||360;
  if(left+pw>window.innerWidth-8) left=Math.max(8, window.innerWidth-pw-8);
  if(top+ph>window.innerHeight-8) top=Math.max(8, rect.top-ph-4);
  el.style.left=left+'px';
  el.style.top=top+'px';
  setTimeout(function(){
    var input=el.querySelector('[data-ef-search]');
    if(input) input.focus();
  }, 0);
}
function closeShipExcelFilterPopup(){
  shipExcelFilterUi.open=false;
  var el=document.getElementById('shipExcelFilterPopup');
  if(!el) return;
  el.classList.remove('open');
  el.style.display='';
  el.style.visibility='';
  el.style.left='';
  el.style.top='';
}
function applyShipExcelFilterPopup(){
  var bag=getShipExcelFilterBag(shipExcelFilterUi.scope);
  var text=String(shipExcelFilterUi.draftText||'').trim();
  var listSearch=String(shipExcelFilterUi.listSearch||'').trim();
  var selected=shipExcelFilterUi.draftSelected;
  var all=shipExcelFilterUi.allValues||[];
  var next=null;
  function collectVisible(search, cond){
    var out=[];
    all.forEach(function(v){
      var raw=v==='(空白)'?'':v;
      if(search && String(v).toLowerCase().indexOf(search.toLowerCase())<0 && !shipColFilterTextMatch(raw, search)) return;
      if(cond && !shipColFilterTextMatch(raw, cond) && String(v).toLowerCase().indexOf(cond.toLowerCase())<0) return;
      out.push(v);
    });
    return out;
  }
  // 兼容：用户常在上方「搜索列表」输入后点完成筛选；此前只改预览、不写筛选条件
  if(!Array.isArray(selected) && !text && listSearch){
    var visibleOnly=collectVisible(listSearch, '');
    if(visibleOnly.length===all.length){
      next=null;
    }else{
      next={ text:'', selected:visibleOnly.slice() };
    }
  }else if(Array.isArray(selected)){
    if(selected.length===all.length && !text){
      next=null;
    }else{
      next={ text:text, selected:selected.slice() };
    }
  }else if(text){
    next={ text:text, selected:null };
  }
  if(next) bag[shipExcelFilterUi.col]=next;
  else delete bag[shipExcelFilterUi.col];
  applyShipExcelFilterBag(shipExcelFilterUi.scope, bag);
  closeShipExcelFilterPopup();
}
function compareShipSampleProductValue(p, col){
  if(!p) return '';
  if(col==='orderCount' || col==='matchedQty' || col==='mixingQty' || col==='readyQty' || col==='overdueQty' || col==='oldestAgeDays'){
    return Number(p[col])||0;
  }
  if(col==='code') return String(p.code||'');
  if(col==='name') return String(p.name||'');
  if(col==='earliestMatchDate') return String(p.earliestMatchDateLabel||'');
  if(col==='channelSummary') return String(p.channelSummary||'');
  if(col==='statusLabel') return String(p.statusLabel||'');
  return String(p[col]||'');
}
function getShipSampleDisplayProductsEx(products, skipCol){
  var items=(products||[]).filter(function(p){ return matchShipSampleProduct(p, activeShipSampleFilter, shipSampleSearch); });
  var colFilters=shipSampleColFilters||{};
  items=items.filter(function(p){
    return Object.keys(colFilters).every(function(col){
      if(skipCol && col===skipCol) return true;
      return shipColFilterPass(compareShipSampleProductValue(p, col), colFilters[col]);
    });
  });
  var col=shipSampleSortCol||'default';
  var dir=shipSampleSortDir==='asc'?1:-1;
  var numericCols={ orderCount:1, matchedQty:1, mixingQty:1, readyQty:1, overdueQty:1, oldestAgeDays:1 };
  items.sort(function(a,b){
    var cmp=0;
    if(col==='default'){
      cmp=(Number(b.overdueQty)||0)-(Number(a.overdueQty)||0)
        || (Number(b.mixingQty)||0)-(Number(a.mixingQty)||0)
        || (Number(b.matchedQty)||0)-(Number(a.matchedQty)||0)
        || String(a.code||'').localeCompare(String(b.code||''), 'zh-Hans-CN', { numeric:true });
    }else{
      var av=compareShipSampleProductValue(a, col);
      var bv=compareShipSampleProductValue(b, col);
      if(numericCols[col]) cmp=(Number(av)||0)-(Number(bv)||0);
      else cmp=String(av).localeCompare(String(bv), 'zh-Hans-CN', { numeric:true, sensitivity:'base' });
    }
    return cmp*dir;
  });
  return items;
}
function getShipSampleDisplayProducts(products){
  return getShipSampleDisplayProductsEx(products, null);
}
function shipSampleSortTh(col, label){
  var active=shipSampleSortCol===col;
  var dir=shipSampleSortDir||'desc';
  var arrow=active?(dir==='asc'?'▲':'▼'):'↕';
  return '<th class="sortable'+(active?' active':'')+'" data-ship-sample-sort="'+escapeHtml(col)+'"><span class="th-with-filter">'+label+'<span class="sort-ind">'+arrow+'</span>'+buildShipExcelFilterBtn('legacyProduct', col)+'</span></th>';
}
function toggleShipSampleSort(col){
  if(shipSampleSortCol===col){
    shipSampleSortDir=shipSampleSortDir==='asc'?'desc':'asc';
  }else{
    shipSampleSortCol=col;
    var textCols={ code:1, name:1, earliestMatchDate:1, channelSummary:1, statusLabel:1 };
    shipSampleSortDir=textCols[col]?'asc':'desc';
  }
  renderShipSample();
}
function clearShipSampleColFilters(){
  clearShipExcelFilterScope('legacyProduct');
}
function compareShipSampleOrderValue(o, col){
  if(!o) return '';
  if(col==='matchedQty' || col==='finishedUnshippedQty' || col==='mixPlanQty' || col==='ageDays' || col==='cycleLimitDays'){
    return Number(o[col])||0;
  }
  if(col==='orderNo') return String(o.orderNo||o.salesDoc||'');
  if(col==='customer') return String(o.customer||'');
  if(col==='matchDate') return String(o.matchDateLabel||o.matchDate||'');
  if(col==='channel') return String(o.channel||'');
  if(col==='statusLabel') return String(o.statusLabel||'');
  return String(o[col]||'');
}
function getShipSampleDisplayOrdersEx(orders, skipCol){
  var items=(orders||[]).slice();
  var colFilters=shipSampleOrderColFilters||{};
  items=items.filter(function(o){
    return Object.keys(colFilters).every(function(col){
      if(skipCol && col===skipCol) return true;
      return shipColFilterPass(compareShipSampleOrderValue(o, col), colFilters[col]);
    });
  });
  var col=shipSampleOrderSortCol||'default';
  var dir=shipSampleOrderSortDir==='asc'?1:-1;
  var numericCols={ matchedQty:1, finishedUnshippedQty:1, mixPlanQty:1, ageDays:1, cycleLimitDays:1 };
  items.sort(function(a,b){
    var cmp=0;
    if(col==='default'){
      var rank={ overdue:0, near_due:1, mixing:2, pending:3 };
      cmp=(rank[a.statusKey]!=null?rank[a.statusKey]:9)-(rank[b.statusKey]!=null?rank[b.statusKey]:9)
        || (Number(b.ageDays)||0)-(Number(a.ageDays)||0);
    }else{
      var av=compareShipSampleOrderValue(a, col);
      var bv=compareShipSampleOrderValue(b, col);
      if(numericCols[col]) cmp=(Number(av)||0)-(Number(bv)||0);
      else cmp=String(av).localeCompare(String(bv), 'zh-Hans-CN', { numeric:true, sensitivity:'base' });
    }
    return cmp*dir;
  });
  return items;
}
function getShipSampleDisplayOrders(orders){
  return getShipSampleDisplayOrdersEx(orders, null);
}
function shipSampleOrderSortTh(col, label){
  var active=shipSampleOrderSortCol===col;
  var dir=shipSampleOrderSortDir||'desc';
  var arrow=active?(dir==='asc'?'▲':'▼'):'↕';
  return '<th class="sortable'+(active?' active':'')+'" data-ship-sample-order-sort="'+escapeHtml(col)+'"><span class="th-with-filter">'+label+'<span class="sort-ind">'+arrow+'</span>'+buildShipExcelFilterBtn('legacyOrder', col)+'</span></th>';
}
function toggleShipSampleOrderSort(col){
  if(shipSampleOrderSortCol===col){
    shipSampleOrderSortDir=shipSampleOrderSortDir==='asc'?'desc':'asc';
  }else{
    shipSampleOrderSortCol=col;
    var textCols={ orderNo:1, customer:1, matchDate:1, channel:1, statusLabel:1 };
    shipSampleOrderSortDir=textCols[col]?'asc':'desc';
  }
  if(shipSampleDrawerProductIdx>=0) showShipSampleProductDrawer(shipSampleDrawerProductIdx);
}
function clearShipSampleOrderColFilters(){
  clearShipExcelFilterScope('legacyOrder');
}
function bindShipSampleTableEvents(){
  var area=document.getElementById('contentArea');
  if(area && !area._shipSampleTableBound){
    area._shipSampleTableBound=true;
    area.addEventListener('click', function(e){
      if(e.target.closest('[data-excel-filter-scope]')) return;
      var sortTh=e.target.closest('[data-ship-sample-sort]');
      if(sortTh){
        e.preventDefault();
        toggleShipSampleSort(sortTh.getAttribute('data-ship-sample-sort')||'');
        return;
      }
      if(e.target.closest('[data-ship-sample-col-clear]')){
        e.preventDefault();
        clearShipSampleColFilters();
      }
    });
  }
  var body=document.getElementById('drawerBody');
  if(body && !body._shipSampleOrderTableBound){
    body._shipSampleOrderTableBound=true;
    body.addEventListener('click', function(e){
      if(e.target.closest('[data-excel-filter-scope]')) return;
      var sortTh=e.target.closest('[data-ship-sample-order-sort]');
      if(sortTh){
        e.preventDefault();
        toggleShipSampleOrderSort(sortTh.getAttribute('data-ship-sample-order-sort')||'');
        return;
      }
      if(e.target.closest('[data-ship-sample-order-col-clear]')){
        e.preventDefault();
        clearShipSampleOrderColFilters();
      }
    });
  }
}
