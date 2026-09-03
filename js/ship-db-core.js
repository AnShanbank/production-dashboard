// --- Ship Sample View ---
function shipDbStageMeta(stageName){
  var stage=String(stageName||'').trim();
  if(stage==='待匹配') return { color:'var(--danger)', bg:'var(--danger-bg)' };
  if(stage==='库存占用待匹配') return { color:'var(--warning)', bg:'rgba(247,185,79,0.14)' };
  if(stage==='已匹配待落库') return { color:'var(--primary)', bg:'var(--primary-bg)' };
  if(stage==='一次匹配未完成') return { color:'var(--warning)', bg:'var(--warning-bg)' };
  if(stage==='已二次匹配') return { color:'var(--purple)', bg:'var(--purple-bg)' };
  if(stage==='成品待发货') return { color:'var(--success)', bg:'var(--success-bg)' };
  if(stage==='已通知发货') return { color:'#06B6D4', bg:'rgba(6,182,212,0.12)' };
  if(stage==='已发货' || stage==='已确认已发货') return { color:'var(--success)', bg:'var(--success-bg)' };
  if(stage==='部分发货') return { color:'var(--warning)', bg:'var(--warning-bg)' };
  if(stage==='释放重匹配') return { color:'var(--purple)', bg:'var(--purple-bg)' };
  if(stage==='快照消失待确认') return { color:'var(--warning)', bg:'var(--warning-bg)' };
  if(stage==='已确认重新匹配') return { color:'var(--purple)', bg:'var(--purple-bg)' };
  if(stage.indexOf('已确认')===0) return { color:'var(--primary)', bg:'var(--primary-bg)' };
  return { color:'var(--text)', bg:'var(--surface)' };
}
function shipDbStageBadge(stageName){
  var meta=shipDbStageMeta(stageName);
  return '<span style="display:inline-block;padding:2px 8px;border-radius:10px;font-size:10px;color:'+meta.color+';background:'+meta.bg+'">'+escapeHtml(stageName||'未分类')+'</span>';
}
var SHIP_DB_STAGE_CONFIRM_KEY='scm_ship_stage_confirms_v1';
var SHIP_DB_STAGE_CONFIRM_LABELS={
  shipped:'确认已发货',
  rematch:'确认重新匹配',
  other:'确认其他'
};
function loadShipDbStageConfirms(){
  try{
    var raw=localStorage.getItem(SHIP_DB_STAGE_CONFIRM_KEY);
    var map=raw?JSON.parse(raw):{};
    return map&&typeof map==='object'?map:{};
  }catch(e){
    return {};
  }
}
function saveShipDbStageConfirms(map){
  try{
    localStorage.setItem(SHIP_DB_STAGE_CONFIRM_KEY, JSON.stringify(map||{}));
  }catch(e){
    alert('本地确认记录保存失败，可能是浏览器存储已满');
  }
}
function getShipDbStageConfirmStorageKey(orderOrKey){
  var orderKey='';
  var snapshot='';
  if(typeof orderOrKey==='string'){
    orderKey=String(orderOrKey||'').trim();
    snapshot=String(shipDbState.snapshotDate||'').trim();
  }else{
    orderKey=String((orderOrKey&&orderOrKey.order_key)||(orderOrKey&&orderOrKey.sales_document_no)||'').trim();
    snapshot=String((orderOrKey&&orderOrKey._confirmSnapshot)||shipDbState.snapshotDate||'').trim();
  }
  if(!orderKey) return '';
  return snapshot+'__'+orderKey;
}
function getShipDbStageConfirm(orderOrKey){
  var key=getShipDbStageConfirmStorageKey(orderOrKey);
  if(!key) return null;
  return loadShipDbStageConfirms()[key]||null;
}
function isShipDbStageConfirmable(stageName, order){
  var stage=String(stageName||(order&&order.stage_name)||'').trim();
  if(stage==='快照消失待确认') return true;
  if(stage==='已发货' || stage==='释放重匹配') return true;
  if(order && order.disappearance_verification){
    var disp=String((order.disappearance_verification.disposition)||'');
    if(disp==='needs_confirm' || disp==='shipped' || disp==='rematch') return true;
  }
  var tags=((order&&order.event_tags)||[]).join(',');
  if(tags.indexOf('后续快照消失')>=0 || tags.indexOf('判定已发货')>=0 || tags.indexOf('判定释放重匹配')>=0 || tags.indexOf('待人工确认')>=0) return true;
  return false;
}
function resolveShipDbStageConfirmLabel(result, note){
  if(result==='shipped') return '已确认已发货';
  if(result==='rematch') return '已确认重新匹配';
  if(result==='other'){
    var text=String(note||'').trim();
    return text ? ('已确认·'+text.slice(0,18)) : '已确认其他';
  }
  return '已确认';
}
function resolveShipDbDisplayStage(order){
  var baseStage=String((order&&order.stage_name)||'待匹配').trim()||'待匹配';
  var confirm=getShipDbStageConfirm(order);
  if(confirm && confirm.result){
    return {
      stage:resolveShipDbStageConfirmLabel(confirm.result, confirm.note),
      baseStage:baseStage,
      confirmed:true,
      confirmable:false,
      result:confirm.result,
      note:confirm.note||'',
      confirmedAt:confirm.at||''
    };
  }
  return {
    stage:baseStage,
    baseStage:baseStage,
    confirmed:false,
    confirmable:isShipDbStageConfirmable(baseStage, order),
    result:'',
    note:'',
    confirmedAt:''
  };
}
function buildShipDbStageConfirmControlsHtml(order, opts){
  opts=opts||{};
  var orderKey=String((order&&order.order_key)||(order&&order.sales_document_no)||'').trim();
  if(!orderKey) return '';
  var encoded=encodeURIComponent(orderKey);
  var resolved=resolveShipDbDisplayStage(order);
  var compact=!!opts.compact;
  var h='';
  h+='<div class="shipdb-stage-confirm" style="display:flex;flex-direction:column;align-items:'+(opts.align==='right'?'flex-end':'flex-start')+';gap:4px;min-width:'+(compact?'100px':'140px')+'" onclick="event.stopPropagation()">';
  h+=shipDbStageBadge(resolved.stage);
  if(resolved.confirmed){
    h+='<div style="font-size:10px;color:var(--text-dim);line-height:1.4">人工已确认'+(resolved.confirmedAt?(' · '+escapeHtml(String(resolved.confirmedAt).slice(0,16).replace('T',' '))):'')+(resolved.baseStage && resolved.baseStage!==resolved.stage?(' · 原：'+escapeHtml(resolved.baseStage)):'')+'</div>';
    h+='<button type="button" class="btn btn-sm" onclick="clearShipDbStageConfirm(\''+encoded+'\')">撤销确认</button>';
  }else if(resolved.confirmable){
    var hint='快照消失后对照交货单存在歧义，请人工确认出处';
    if(resolved.baseStage==='已发货'){
      hint='系统已按交货单批号/批次命中判定已发货，可人工复核';
    }else if(resolved.baseStage==='释放重匹配'){
      hint='系统未在交货单找到对应批号/批次，判定为释放重匹配，可人工复核';
    }
    if(!compact){
      h+='<div style="font-size:10px;color:var(--text-dim);line-height:1.4;max-width:220px">'+hint+'</div>';
    }
    h+='<div style="display:flex;flex-wrap:wrap;gap:4px;'+(opts.align==='right'?'justify-content:flex-end;':'')+'">';
    h+='<button type="button" class="btn btn-sm btn-primary" title="确认该订单已完成发货（交货单批号/批次命中）" onclick="confirmShipDbOrderStage(\''+encoded+'\',\'shipped\')">确认已发货</button>';
    h+='<button type="button" class="btn btn-sm" title="确认已释放并转到其他订单行/重新匹配" onclick="confirmShipDbOrderStage(\''+encoded+'\',\'rematch\')">确认重匹配</button>';
    h+='<button type="button" class="btn btn-sm" title="其他情况，可填写说明" onclick="confirmShipDbOrderStage(\''+encoded+'\',\'other\')">其他</button>';
    h+='</div>';
  }
  h+='</div>';
  return h;
}
function confirmShipDbOrderStage(encodedOrderKey, result){
  var orderKey='';
  try{ orderKey=decodeURIComponent(String(encodedOrderKey||'')); }catch(e){ orderKey=String(encodedOrderKey||''); }
  orderKey=String(orderKey||'').trim();
  if(!orderKey) return;
  var note='';
  if(result==='other'){
    note=window.prompt('请填写确认说明（例如：客户取消 / 数据调整 / 其他）','')||'';
    note=String(note).trim();
    if(!note){
      if(!window.confirm('未填写说明，仍按「确认其他」保存吗？')) return;
    }
  }else if(!SHIP_DB_STAGE_CONFIRM_LABELS[result]){
    return;
  }else{
    var label=SHIP_DB_STAGE_CONFIRM_LABELS[result];
    if(!window.confirm('确认将该订单标记为「'+label+'」？')) return;
  }
  var map=loadShipDbStageConfirms();
  var storageKey=getShipDbStageConfirmStorageKey(orderKey);
  if(!storageKey) return;
  map[storageKey]={
    orderKey:orderKey,
    snapshotDate:String(shipDbState.snapshotDate||''),
    result:result,
    note:note,
    at:new Date().toISOString()
  };
  saveShipDbStageConfirms(map);
  refreshShipDbStageConfirmUi(orderKey);
}
function clearShipDbStageConfirm(encodedOrderKey){
  var orderKey='';
  try{ orderKey=decodeURIComponent(String(encodedOrderKey||'')); }catch(e){ orderKey=String(encodedOrderKey||''); }
  orderKey=String(orderKey||'').trim();
  if(!orderKey) return;
  if(!window.confirm('撤销该订单的人工确认？')) return;
  var map=loadShipDbStageConfirms();
  var storageKey=getShipDbStageConfirmStorageKey(orderKey);
  if(storageKey && map[storageKey]){
    delete map[storageKey];
    saveShipDbStageConfirms(map);
  }
  refreshShipDbStageConfirmUi(orderKey);
}
function refreshShipDbStageConfirmUi(orderKey){
  var productState=shipDbState.productDrawer||{};
  if(productState.productIdx!=null && productState.productIdx>=0 && document.getElementById('drawerBody')){
    var products=window._shipDbProducts||[];
    if(products[productState.productIdx]){
      showShipDbProductDrawer(productState.productIdx);
      return;
    }
  }
  var customerState=shipDbState.customerDrawer||{};
  if(customerState.customerIdx!=null && customerState.customerIdx>=0 && document.getElementById('drawerBody')){
    var customers=window._shipDbCustomerBlocks||[];
    if(customers[customerState.customerIdx]){
      renderShipDbCustomerBlockDrawer();
      return;
    }
  }
  var orders=window._shipDbFilteredOrders||shipDbState.allOrders||[];
  var idx=orders.findIndex(function(order){
    return String(order.order_key||'')===String(orderKey||'') || String(order.sales_document_no||'')===String(orderKey||'');
  });
  if(idx>=0){
    showShipDbOrderDrawer(idx);
    return;
  }
  if(activeView==='shipsample') rerenderShipSampleIfActive();
}
function shipDbRouteMeta(routeKey, routeLabel){
  var key=String(routeKey||'unmatched').trim()||'unmatched';
  var label=String(routeLabel||'').trim();
  if(key==='primary_pending') return { key:key, label:label||'拼混一次匹配待二次', color:'var(--warning)', bg:'var(--warning-bg)' };
  if(key==='secondary_ready') return { key:key, label:label||'二次占用可发', color:'var(--purple)', bg:'var(--purple-bg)' };
  if(key==='stock_ready') return { key:key, label:label||'现货直发可发', color:'var(--primary)', bg:'var(--primary-bg)' };
  if(key==='finished_ready') return { key:key, label:label||'成品待发', color:'var(--success)', bg:'var(--success-bg)' };
  if(key==='delivery_notified') return { key:key, label:label||'已通知发货', color:'#06B6D4', bg:'rgba(6,182,212,0.12)' };
  if(key==='blending') return { key:key, label:label||'拼混生产中', color:'var(--primary)', bg:'rgba(56,189,248,0.12)' };
  return { key:key, label:label||'待匹配', color:'var(--danger)', bg:'var(--danger-bg)' };
}
function getShipDbRouteDefinitions(){
  return [
    shipDbRouteMeta('primary_pending'),
    shipDbRouteMeta('secondary_ready'),
    shipDbRouteMeta('stock_ready'),
    shipDbRouteMeta('finished_ready'),
    shipDbRouteMeta('delivery_notified'),
    shipDbRouteMeta('blending'),
    shipDbRouteMeta('unmatched')
  ];
}
function shipDbRouteBadge(routeKey, routeLabel){
  var meta=shipDbRouteMeta(routeKey, routeLabel);
  return '<span style="display:inline-block;padding:2px 8px;border-radius:10px;font-size:10px;color:'+meta.color+';background:'+meta.bg+'">'+escapeHtml(meta.label)+'</span>';
}
function shipDbCategoryMeta(categoryName){
  var category=String(categoryName||'其他').trim()||'其他';
  if(category==='染颜料') return { color:'var(--primary)', bg:'var(--primary-bg)', label:'染颜料' };
  if(category==='中间体') return { color:'var(--purple)', bg:'var(--purple-bg)', label:'中间体' };
  return { color:'var(--text-dim)', bg:'rgba(148,163,184,0.14)', label:category };
}
function shipDbCategoryBadge(categoryName){
  var meta=shipDbCategoryMeta(categoryName);
  return '<span style="display:inline-block;padding:2px 8px;border-radius:10px;font-size:10px;color:'+meta.color+';background:'+meta.bg+'">'+escapeHtml(meta.label)+'</span>';
}
function getShipDbCategoryOptions(orders){
  var counts={};
  (orders||[]).forEach(function(order){
    var category=String(order.product_category||'其他').trim()||'其他';
    counts[category]=(counts[category]||0)+1;
  });
  var baseOrder=['染颜料','中间体','其他'];
  var extras=Object.keys(counts).filter(function(name){ return baseOrder.indexOf(name)<0; }).sort(function(a,b){
    return a.localeCompare(b, 'zh-Hans-CN', { numeric:true });
  });
  return baseOrder.concat(extras).filter(function(name){ return counts[name]; }).map(function(name){
    return { name:name, count:counts[name]||0 };
  });
}
function getShipDbSeriesOptions(orders, categoryFilter){
  var counts={};
  (orders||[]).forEach(function(order){
    var category=String(order.product_category||'其他').trim()||'其他';
    if(categoryFilter && categoryFilter!=='all' && category!==categoryFilter) return;
    var series=String(order.product_series||'未归类系列').trim()||'未归类系列';
    counts[series]=(counts[series]||0)+1;
  });
  return Object.keys(counts).sort(function(a,b){
    return a.localeCompare(b, 'zh-Hans-CN', { numeric:true });
  }).map(function(name){
    return { name:name, count:counts[name]||0 };
  });
}
function formatShipDbReadyAge(order){
  var ready=Number(order&&order.is_ready_to_ship)||0;
  var days=order&&order.ready_age_days!=null ? Number(order.ready_age_days) : null;
  if(!ready || days==null || !isFinite(days)) return '-';
  return String(days)+' 天';
}
function parseShipDbJsonArray(text){
  if(!text) return [];
  if(Array.isArray(text)) return text;
  try{
    var parsed=JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [];
  }catch(e){
    return [];
  }
}
function resolveCssVarColor(color){
  var text=String(color||'').trim();
  var m=text.match(/^var\((--[^)]+)\)$/);
  if(!m) return text;
  try{
    var value=getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim();
    return value || text;
  }catch(e){
    return text;
  }
}
function shipDbHasAlpha(text){
  return /[A-Za-z]/.test(String(text||''));
}
function pickShipDbMaterialCode(order){
  var oldCode=String(order&&order.old_material_no||'').trim();
  var matCode=String(order&&order.material_no||'').trim();
  if(oldCode) return oldCode;
  if(matCode && shipDbHasAlpha(matCode)) return matCode;
  return oldCode || matCode || '';
}
function normalizeShipDbProductFamily(order){
  var desc=String(order&&order.material_desc||'').trim();
  if(!desc) return '';
  var text=desc.replace(/\s+/g,' ').trim();
  text=text.replace(/^[A-Z0-9-]{3,}\s*[-_]\s*/,'');
  var splitKeys=['拼混','dried','blended'];
  splitKeys.some(function(key){
    var idx=text.toLowerCase().indexOf(String(key).toLowerCase());
    if(idx>0){
      text=text.slice(0, idx).trim();
      return true;
    }
    return false;
  });
  var hashIdx=text.indexOf('#');
  if(hashIdx>0) text=text.slice(0, hashIdx).trim();
  return text;
}
async function loadShipDbDefaultSourceFile(force){
  if(isShipDbOfflineMode()) return;
  if(!force && String(shipDbState.importFile||'').trim() && String(shipDbState.importFile||'').trim()!=='1.数据源/船样/船样.xlsx') return;
  try{
    var data=await shipApiRequest('/api/ship/default-source');
    if(data && data.file){
      shipDbState.importFile=String(data.file||'').trim() || shipDbState.importFile;
      rerenderShipSampleIfActive();
    }
  }catch(e){}
}
function rerenderShipSampleIfActive(){
  if(activeView==='shipsample') renderShipSample();
}
function bindShipDbCustomerDrawerEvents(){
  var body=document.getElementById('drawerBody');
  if(!body||body._shipDbCustomerBound) return;
  body._shipDbCustomerBound=true;
  body.addEventListener('click',function(e){
    var filterBtn=e.target.closest('[data-customer-order-filter]');
    if(filterBtn){
      e.preventDefault();
      setShipDbCustomerOrderFilter(filterBtn.getAttribute('data-customer-order-filter')||'all');
      return;
    }
    if(e.target.closest('[data-excel-filter-scope]')) return;
    var sortHead=e.target.closest('[data-customer-order-sort]');
    if(sortHead){
      e.preventDefault();
      toggleShipDbCustomerOrderSort(sortHead.getAttribute('data-customer-order-sort')||'');
      return;
    }
    var clearBtn=e.target.closest('[data-customer-order-clear]');
    if(clearBtn){
      e.preventDefault();
      setShipDbCustomerOrderKeyword('', true);
      return;
    }
    if(e.target.closest('[data-customer-order-col-clear]')){
      e.preventDefault();
      clearShipDbCustomerOrderColFilters();
    }
  });
  body.addEventListener('input',function(e){
    if(e.target&&e.target.id==='shipDbCustomerOrderKeywordInput'){
      setShipDbCustomerOrderKeyword(e.target.value||'');
    }
  });
}
function compareShipDbCustomerOrderValue(order, col){
  if(col==='orderId') return String(order.orderId||'');
  if(col==='orderKeyCount' || col==='unshippedQty' || col==='maxMatchAgeDays' || col==='salesOrderQty'){
    return Number(order[col])||0;
  }
  if(col==='isOverdue') return order.isOverdue?1:0;
  if(col==='productSummary') return String(order.productSummary||'');
  if(col==='stageSummary') return String(order.stageSummary||'');
  if(col==='cycleStatus'){
    if(order.isOverdue) return '超 '+String(order.overdueDaysOver||0)+' 天 匹配 '+String(order.maxMatchAgeDays||0)+' 天';
    if((Number(order.unshippedQty)||0)<=0) return '-';
    return '正常';
  }
  return String(order[col]||'');
}
function getShipDbCustomerDrawerDisplayOrdersEx(orders, skipCol){
  var state=shipDbState.customerDrawer||{};
  var items=(orders||[]).slice();
  var filter=state.orderFilter||'all';
  var kw=String(state.orderKeyword||'').trim().toLowerCase();
  var colFilters=state.orderColFilters||{};
  items=items.filter(function(order){
    if(filter==='overdue' && !order.isOverdue) return false;
    if(filter==='open' && (Number(order.unshippedQty)||0)<=0) return false;
    if(kw){
      var hit=[
        order.orderId,
        order.productSummary,
        order.stageSummary
      ].some(function(val){
        return String(val||'').toLowerCase().indexOf(kw)>=0;
      });
      if(!hit) return false;
    }
    return Object.keys(colFilters).every(function(col){
      if(skipCol && col===skipCol) return true;
      return shipColFilterPass(compareShipDbCustomerOrderValue(order, col), colFilters[col]);
    });
  });
  var col=state.orderSortCol||'default';
  var dir=state.orderSortDir==='asc'?1:-1;
  var numericCols={ orderKeyCount:1, unshippedQty:1, maxMatchAgeDays:1, salesOrderQty:1, isOverdue:1 };
  items.sort(function(a,b){
    var cmp=0;
    if(col==='default'){
      cmp=(Number(b.isOverdue)-Number(a.isOverdue))
        || (Number(b.maxMatchAgeDays)||0)-(Number(a.maxMatchAgeDays)||0)
        || (Number(b.unshippedQty)||0)-(Number(a.unshippedQty)||0);
    }else{
      var av=compareShipDbCustomerOrderValue(a, col);
      var bv=compareShipDbCustomerOrderValue(b, col);
      if(numericCols[col]) cmp=(Number(av)||0)-(Number(bv)||0);
      else cmp=String(av).localeCompare(String(bv), 'zh-Hans-CN', { numeric:true, sensitivity:'base' });
    }
    return cmp*dir;
  });
  return items;
}
function getShipDbCustomerDrawerDisplayOrders(orders){
  return getShipDbCustomerDrawerDisplayOrdersEx(orders, null);
}
function buildShipDbCustomerOrderListHtml(customer, state, expandedOrderId, expandedGroups){
  var sourceOrders=customer.orders||[];
  var displayOrders=getShipDbCustomerDrawerDisplayOrders(sourceOrders);
  var h='';
  var drawerFilterBtn=function(key,label,count,color){
    var active=(state.orderFilter||'all')===key;
    var bg=active?'var(--'+color+')':'var(--surface)';
    var bd=active?'var(--'+color+')':'var(--border)';
    var fg=active?'#fff':'var(--text)';
    return '<button type="button" class="btn btn-sm" data-customer-order-filter="'+escapeHtml(key)+'" style="background:'+bg+';border-color:'+bd+';color:'+fg+'">'+label+' ('+count+')</button>';
  };
  var overdueCount=sourceOrders.filter(function(order){ return order.isOverdue; }).length;
  var openCount=sourceOrders.filter(function(order){ return (Number(order.unshippedQty)||0)>0; }).length;
  h+='<div class="table-toolbar" style="padding:0 0 10px">';
  h+='<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">';
  h+=drawerFilterBtn('all','全部',sourceOrders.length,'primary');
  h+=drawerFilterBtn('overdue','仅超期',overdueCount,'danger');
  h+=drawerFilterBtn('open','未发货',openCount,'warning');
  h+='</div>';
  h+='<div style="display:flex;align-items:center;gap:8px;min-width:220px;flex:1;justify-content:flex-end">';
  h+='<input id="shipDbCustomerOrderKeywordInput" type="text" value="'+escapeHtml(state.orderKeyword||'')+'" placeholder="搜索订单号 / 产品 / 阶段" style="width:min(280px,100%);padding:7px 12px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px;font-family:var(--font)">';
  h+='<button type="button" class="btn btn-sm" data-customer-order-clear style="display:'+(state.orderKeyword?'inline-flex':'none')+'">清空</button>';
  h+='</div></div>';
  h+='<div data-customer-order-count style="font-size:11px;color:var(--text-dim);margin-bottom:8px">当前显示 '+displayOrders.length+' / '+sourceOrders.length+' 条，点击表头可排序，点 ▾ 可下拉筛选</div>';
  h+='<div class="shipdb-order-list" id="shipDbCustomerOrderListRoot">';
  h+=buildShipDbCustomerOrderListInnerHtml(customer, state, expandedOrderId, expandedGroups);
  h+='</div>';
  return h;
}
function buildShipDbCustomerOrderListInnerHtml(customer, state, expandedOrderId, expandedGroups){
  var displayOrders=getShipDbCustomerDrawerDisplayOrders(customer.orders||[]);
  var h='';
  var customerSortTh=function(col, label, alignRight){
    var active=(state.orderSortCol||'default')===col;
    var dir=state.orderSortDir||'desc';
    var arrow=active?(dir==='asc'?'▲':'▼'):'↕';
    return '<div class="shipdb-order-sort'+(active?' active':'')+'" data-customer-order-sort="'+escapeHtml(col)+'" style="'+(alignRight?'text-align:right;':'')+'cursor:pointer;user-select:none"><span class="th-with-filter">'+label+'<span class="sort-ind">'+arrow+'</span>'+buildShipExcelFilterBtn('customer', col)+'</span></div>';
  };
  h+='<div class="shipdb-order-list-head">';
  h+=customerSortTh('orderId','订单');
  h+=customerSortTh('productSummary','产品 / 主线');
  h+=customerSortTh('salesOrderQty','数量', true);
  h+=customerSortTh('cycleStatus','状态');
  h+='<div class="shipdb-order-head-actions">'+(shipColFiltersActive(state.orderColFilters)?'<button type="button" class="btn btn-sm col-filter-clear" data-customer-order-col-clear>清空列筛</button>':'操作')+'</div>';
  h+='</div>';
  h+='<div id="shipDbCustomerOrderRowsHost">';
  h+=buildShipDbCustomerOrderRowsHtml(displayOrders, state, expandedOrderId, expandedGroups);
  h+='</div>';
  return h;
}
function buildShipDbCustomerOrderRowsHtml(displayOrders, state, expandedOrderId, expandedGroups){
  var h='';
  if(!displayOrders.length){
    h+='<div class="shipdb-order-empty">当前筛选条件下无匹配订单</div>';
    return h;
  }
  displayOrders.forEach(function(order){
    var isExpanded=expandedOrderId===String(order.orderId||'');
    var salesQty=Number(order.salesOrderQty)||0;
    var openQty=Number(order.unshippedQty)||0;
    var qtyKnown=salesQty>0 || openQty>0;
    var isShipped=qtyKnown && openQty<=0;
    var stageText='';
    if(order.isOverdue) stageText='超期';
    else if(isShipped) stageText='已发货';
    else if(!qtyKnown) stageText='数量缺失';
    else stageText=String(order.stageSummary||'在途').split(' / ')[0]||'在途';
    var rowClass='shipdb-order-card';
    if(order.isOverdue) rowClass+=' is-overdue';
    else if(isShipped) rowClass+=' is-shipped';
    else if(!qtyKnown) rowClass+=' is-missing-qty';
    h+='<div class="'+rowClass+'">';
    h+='<div class="shipdb-order-card-main">';
    h+='<div class="shipdb-order-id">'+escapeHtml(order.orderId||'-');
    if(order.isOverdue) h+=' <span class="shipdb-order-pill danger">超 '+String(order.overdueDaysOver||0)+' 天</span>';
    h+='</div>';
    h+='<div class="shipdb-order-product">'+escapeHtml(order.productSummary||'-');
    h+='<span class="shipdb-order-sub">主线 '+String(order.orderKeyCount||0)+(order.isOverdue && order.overdueKeyCount && order.overdueKeyCount<order.orderKeyCount ? (' · 超期 '+order.overdueKeyCount) : '')+'</span></div>';
    h+='<div class="shipdb-order-qty">';
    h+='<div class="shipdb-order-qty-row"><span>销售</span><strong>'+(qtyKnown?fmt(salesQty,1):'-')+'</strong></div>';
    h+='<div class="shipdb-order-qty-row'+(order.isOverdue?' is-danger':'')+'"><span>未发</span><strong>'+fmt(openQty,1)+'</strong></div>';
    h+='</div>';
    h+='<div class="shipdb-order-stage"><span class="shipdb-order-stage-pill">'+escapeHtml(stageText)+'</span>';
    if(order.isOverdue) h+='<div class="shipdb-order-sub">匹配 '+String(order.maxMatchAgeDays||'-')+' 天</div>';
    else if(!qtyKnown) h+='<div class="shipdb-order-sub">销售订单量未导入</div>';
    h+='</div>';
    h+='<div class="shipdb-order-actions"><button class="btn btn-sm btn-primary" onclick="event.stopPropagation();toggleShipDbCustomerOrderTimeline(\''+String(order.orderId||'').replace(/'/g,'\\\'')+'\')">'+(isExpanded?'收起全链路':'查看全链路')+'</button></div>';
    h+='</div>';
    if(isExpanded){
      h+='<div class="shipdb-order-expand">';
      if(state.loading){
        h+='<div class="alert-box" style="margin-bottom:0"><h4 style="color:var(--primary)">正在加载订单全链路...</h4><p style="font-size:12px;color:var(--text-dim)">会在当前抽屉内直接展开。</p></div>';
      }else if(state.error){
        h+='<div class="alert-box" style="margin-bottom:0"><h4 style="color:var(--danger)">订单全链路加载失败</h4><p style="font-size:12px;color:var(--text-dim)">'+escapeHtml(state.error)+'</p></div>';
      }else if(!expandedGroups.length){
        h+='<div class="alert-box" style="margin-bottom:0"><h4 style="color:var(--warning)">没有找到该订单的时间线</h4><p style="font-size:12px;color:var(--text-dim)">可稍后重试，或到「订单跟踪 → 单订单全链条」再查。</p></div>';
      }else{
        expandedGroups.forEach(function(group){
          h+=buildShipDbTimelineOrderGroupHtml(group, true);
        });
      }
      h+='</div>';
    }
    h+='</div>';
  });
  return h;
}
function refreshShipDbCustomerOrderList(){
  var state=shipDbState.customerDrawer||{};
  var customers=window._shipDbCustomerBlocks||[];
  var customer=customers[state.customerIdx];
  var host=document.getElementById('shipDbCustomerOrderListHost');
  var listRoot=document.getElementById('shipDbCustomerOrderListRoot');
  var rowsHost=document.getElementById('shipDbCustomerOrderRowsHost');
  if(!customer||!host||!listRoot){
    renderShipDbCustomerBlockDrawer();
    return;
  }
  var sourceOrders=customer.orders||[];
  var displayOrders=getShipDbCustomerDrawerDisplayOrders(sourceOrders);
  var cache=shipDbState.drawerTimelineCache||{};
  var expandedOrderId=String(state.expandedOrderId||'');
  var expandedGroups=expandedOrderId && cache[expandedOrderId] ? cache[expandedOrderId] : [];
  var countEl=host.querySelector('[data-customer-order-count]');
  if(countEl){
    countEl.textContent='当前显示 '+displayOrders.length+' / '+sourceOrders.length+' 条，点击表头可排序，点 ▾ 可下拉筛选';
  }
  host.querySelectorAll('[data-customer-order-filter]').forEach(function(btn){
    var key=btn.getAttribute('data-customer-order-filter')||'all';
    var active=(state.orderFilter||'all')===key;
    var color=key==='overdue'?'danger':(key==='open'?'warning':'primary');
    btn.style.background=active?'var(--'+color+')':'var(--surface)';
    btn.style.borderColor=active?'var(--'+color+')':'var(--border)';
    btn.style.color=active?'#fff':'var(--text)';
  });
  var clearBtn=host.querySelector('[data-customer-order-clear]');
  if(clearBtn) clearBtn.style.display=state.orderKeyword?'inline-flex':'none';
  listRoot.querySelectorAll('[data-customer-order-sort]').forEach(function(el){
    var col=el.getAttribute('data-customer-order-sort')||'';
    var active=(state.orderSortCol||'default')===col;
    var dir=state.orderSortDir||'desc';
    var arrow=active?(dir==='asc'?'▲':'▼'):'↕';
    el.classList.toggle('active', active);
    var ind=el.querySelector('.sort-ind');
    if(ind){
      ind.textContent=arrow;
      ind.style.opacity=active?'1':'0.45';
    }
    var filterBtn=el.querySelector('.col-filter-btn');
    if(filterBtn){
      filterBtn.classList.toggle('active', shipColFilterStateActive((state.orderColFilters||{})[col]));
    }
  });
  var opHead=listRoot.querySelector('.shipdb-order-list-head > div:last-child');
  if(opHead){
    opHead.innerHTML=shipColFiltersActive(state.orderColFilters)?'<button type="button" class="btn btn-sm col-filter-clear" data-customer-order-col-clear>清空列筛</button>':'操作';
    opHead.style.textAlign='right';
  }
  if(rowsHost){
    rowsHost.innerHTML=buildShipDbCustomerOrderRowsHtml(displayOrders, state, expandedOrderId, expandedGroups);
  }else{
    listRoot.innerHTML=buildShipDbCustomerOrderListInnerHtml(customer, state, expandedOrderId, expandedGroups);
  }
  renderShipDbOrderDonutCharts();
  if(expandedOrderId){
    setTimeout(function(){
      var body=document.getElementById('drawerBody');
      if(!body) return;
      var panel=body.querySelector('.shipdb-order-expand');
      if(panel) panel.scrollIntoView({ block:'nearest', behavior:'smooth' });
    }, 0);
  }
}
function setShipDbCustomerOrderFilter(val){
  if(!shipDbState.customerDrawer) shipDbState.customerDrawer={};
  shipDbState.customerDrawer.orderFilter=val||'all';
  refreshShipDbCustomerOrderList();
}
function toggleShipDbCustomerOrderSort(col){
  if(!shipDbState.customerDrawer) shipDbState.customerDrawer={};
  var state=shipDbState.customerDrawer;
  if(state.orderSortCol===col){
    state.orderSortDir=state.orderSortDir==='asc'?'desc':'asc';
  }else{
    state.orderSortCol=col;
    state.orderSortDir=(col==='orderId' || col==='productSummary' || col==='stageSummary' || col==='cycleStatus')?'asc':'desc';
  }
  refreshShipDbCustomerOrderList();
}
function setShipDbCustomerOrderKeyword(val, immediate){
  if(!shipDbState.customerDrawer) shipDbState.customerDrawer={};
  shipDbState.customerDrawer.orderKeyword=val||'';
  if(window._shipDbCustomerOrderFilterTimer) clearTimeout(window._shipDbCustomerOrderFilterTimer);
  if(immediate){
    refreshShipDbCustomerOrderList();
    return;
  }
  window._shipDbCustomerOrderFilterTimer=setTimeout(refreshShipDbCustomerOrderList, 180);
}
function setShipDbCustomerOrderColFilter(col, val){
  if(!shipDbState.customerDrawer) shipDbState.customerDrawer={};
  if(!shipDbState.customerDrawer.orderColFilters) shipDbState.customerDrawer.orderColFilters={};
  if(val && typeof val==='object') shipDbState.customerDrawer.orderColFilters[col]=val;
  else if(!String(val||'').trim()) delete shipDbState.customerDrawer.orderColFilters[col];
  else shipDbState.customerDrawer.orderColFilters[col]={ text:String(val), selected:null };
  refreshShipDbCustomerOrderList();
}
function clearShipDbCustomerOrderColFilters(){
  clearShipExcelFilterScope('customer');
}
function bindShipDbOverdueTableEvents(){
  var area=document.getElementById('contentArea');
  if(!area||area._shipDbOverdueBound) return;
  area._shipDbOverdueBound=true;
  area.addEventListener('click',function(e){
    var filterBtn=e.target.closest('[data-overdue-filter]');
    if(filterBtn){
      e.preventDefault();
      setShipDbOverdueChannelFilter(filterBtn.getAttribute('data-overdue-filter')||'all');
      return;
    }
    if(e.target.closest('[data-excel-filter-scope]')) return;
    var sortTh=e.target.closest('[data-overdue-sort]');
    if(sortTh){
      e.preventDefault();
      toggleShipDbOverdueSort(sortTh.getAttribute('data-overdue-sort')||'');
      return;
    }
    var clearBtn=e.target.closest('[data-overdue-clear]');
    if(clearBtn){
      e.preventDefault();
      setShipDbOverdueKeyword('', true);
      return;
    }
    if(e.target.closest('[data-overdue-col-clear]')){
      e.preventDefault();
      clearShipDbOverdueColFilters();
    }
  });
  area.addEventListener('change',function(e){
    if(e.target&&e.target.id==='shipDbOverdueStageFilter'){
      setShipDbOverdueStageFilter(e.target.value||'all');
    }
  });
  area.addEventListener('input',function(e){
    if(e.target&&e.target.id==='shipDbOverdueKeywordInput'){
      setShipDbOverdueKeyword(e.target.value||'');
    }
  });
}
function buildShipDbOverdueTableBodyHtml(displayOrders){
  var h='';
  if(!displayOrders.length){
    h+='<tr><td colspan="10" style="text-align:center;padding:24px;color:var(--text-dim)">当前筛选条件下无匹配订单</td></tr>';
    return h;
  }
  displayOrders.slice(0,120).forEach(function(item, idx){
    h+='<tr style="cursor:pointer" onclick="showShipDbOverdueDrawer('+idx+')">';
    h+='<td style="font-weight:600" title="'+escapeHtml(formatShipDbOrderKeyTitle(item))+'">'+escapeHtml(formatShipDbOrderKeyLabel(item))+'</td>';
    h+='<td>'+escapeHtml(item.customer_name||'-')+'</td>';
    h+='<td title="'+escapeHtml(item.material_desc||'')+'">'+escapeHtml((item.material_desc||'-').slice(0,28)) + ((item.material_desc||'').length>28?'...':'') + '</td>';
    h+='<td>'+escapeHtml(item.shipping_channel_type||'-')+'</td>';
    h+='<td>'+escapeHtml(item.match_date||'-')+'</td>';
    h+='<td class="num danger">'+escapeHtml(String(item.match_age_days||0))+' 天</td>';
    h+='<td>'+escapeHtml(String(item.shipping_cycle_limit_days||'-'))+' 天</td>';
    h+='<td class="num">'+fmt(item.unshipped_qty,1)+'</td>';
    h+='<td>'+shipDbStageBadge(item.stage_name||'待匹配')+'</td>';
    h+='<td><button class="btn btn-sm btn-primary" onclick="event.stopPropagation();showShipDbOverdueDrawer('+idx+')">查看全链路</button></td>';
    h+='</tr>';
  });
  return h;
}
function buildShipDbOverdueToolbarHtml(sourceOrders, displayOrders, stageOptions){
  var h='';
  if(!sourceOrders.length) return h;
  var overdueFilterBtn=function(key,label,count,color){
    var active=(shipDbState.overdueChannelFilter||'all')===key;
    var bg=active?'var(--'+color+')':'var(--surface)';
    var bd=active?'var(--'+color+')':'var(--border)';
    var fg=active?'#fff':'var(--text)';
    return '<button type="button" class="btn btn-sm" data-overdue-filter="'+escapeHtml(key)+'" style="background:'+bg+';border-color:'+bd+';color:'+fg+'">'+label+' ('+count+')</button>';
  };
  var overdueDomesticCount=sourceOrders.filter(function(item){ return String(item.shipping_channel_type||'')==='内贸'; }).length;
  var overdueForeignCount=sourceOrders.filter(function(item){ return String(item.shipping_channel_type||'')==='外贸'; }).length;
  h+='<div class="table-toolbar" data-overdue-toolbar>';
  h+='<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">';
  h+=overdueFilterBtn('all','全部',sourceOrders.length,'primary');
  h+=overdueFilterBtn('内贸','内贸',overdueDomesticCount,'primary');
  h+=overdueFilterBtn('外贸','外贸',overdueForeignCount,'purple');
  h+='<select id="shipDbOverdueStageFilter" style="padding:6px 10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
  h+='<option value="all"'+(shipDbState.overdueStageFilter==='all'?' selected':'')+'>全部阶段</option>';
  (stageOptions||[]).forEach(function(stage){
    h+='<option value="'+escapeHtml(stage)+'" '+(shipDbState.overdueStageFilter===stage?'selected':'')+'>'+escapeHtml(stage)+'</option>';
  });
  h+='</select>';
  h+='</div>';
  h+='<div style="display:flex;align-items:center;gap:8px;min-width:260px;flex:1;justify-content:flex-end">';
  h+='<input id="shipDbOverdueKeywordInput" type="text" value="'+escapeHtml(shipDbState.overdueKeyword||'')+'" placeholder="搜索订单主线 / 客户 / 产品" style="width:min(320px,100%);padding:7px 12px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px;font-family:var(--font)">';
  if(shipDbState.overdueKeyword){
    h+='<button type="button" class="btn btn-sm" data-overdue-clear style="display:inline-flex">清空</button>';
  }else{
    h+='<button type="button" class="btn btn-sm" data-overdue-clear style="display:none">清空</button>';
  }
  h+='</div></div>';
  h+='<div data-overdue-count style="font-size:11px;color:var(--text-dim);padding:0 16px 10px">当前显示 '+displayOrders.length+' / '+sourceOrders.length+' 条，点击表头可排序，点 ▾ 可下拉筛选（支持勾选 + 输入，如 &gt;30）'+(shipColFiltersActive(shipDbState.overdueColFilters)?' <button type="button" class="btn btn-sm col-filter-clear" data-overdue-col-clear>清空列筛</button>':'')+'</div>';
  return h;
}
function refreshShipDbOverdueTable(){
  var source=window._shipDbOverdueSourceOrders||[];
  var display=getShipDbOverdueDisplayOrders(source);
  window._shipDbOverdueOrders=display;
  var root=document.getElementById('shipDbOverdueTableRoot');
  if(!root){
    rerenderShipSampleIfActive();
    return;
  }
  var countEl=root.querySelector('[data-overdue-count]');
  if(countEl){
    countEl.innerHTML='当前显示 '+display.length+' / '+source.length+' 条，点击表头可排序，点 ▾ 可下拉筛选（支持勾选 + 输入，如 &gt;30）'+(shipColFiltersActive(shipDbState.overdueColFilters)?' <button type="button" class="btn btn-sm col-filter-clear" data-overdue-col-clear>清空列筛</button>':'');
  }
  root.querySelectorAll('[data-overdue-filter]').forEach(function(btn){
    var key=btn.getAttribute('data-overdue-filter')||'all';
    var active=(shipDbState.overdueChannelFilter||'all')===key;
    var color=key==='外贸'?'purple':'primary';
    btn.style.background=active?'var(--'+color+')':'var(--surface)';
    btn.style.borderColor=active?'var(--'+color+')':'var(--border)';
    btn.style.color=active?'#fff':'var(--text)';
  });
  var stageSelect=document.getElementById('shipDbOverdueStageFilter');
  if(stageSelect) stageSelect.value=String(shipDbState.overdueStageFilter||'all');
  var clearBtn=root.querySelector('[data-overdue-clear]');
  if(clearBtn) clearBtn.style.display=shipDbState.overdueKeyword?'inline-flex':'none';
  root.querySelectorAll('[data-overdue-sort]').forEach(function(th){
    var col=th.getAttribute('data-overdue-sort')||'';
    var active=shipDbState.overdueSortCol===col;
    var dir=shipDbState.overdueSortDir||'desc';
    var arrow=active?(dir==='asc'?'▲':'▼'):'↕';
    th.classList.toggle('active', active);
    var ind=th.querySelector('.sort-ind');
    if(ind) ind.textContent=arrow;
    var filterBtn=th.querySelector('.col-filter-btn');
    if(filterBtn) filterBtn.classList.toggle('active', shipColFilterStateActive((shipDbState.overdueColFilters||{})[col]));
  });
  var tbody=root.querySelector('tbody');
  if(tbody) tbody.innerHTML=buildShipDbOverdueTableBodyHtml(display);
}
function setShipDbOverdueKeyword(val, immediate){
  shipDbState.overdueKeyword=val||'';
  if(window._shipDbOverdueFilterTimer) clearTimeout(window._shipDbOverdueFilterTimer);
  if(immediate){
    refreshShipDbOverdueTable();
    return;
  }
  window._shipDbOverdueFilterTimer=setTimeout(refreshShipDbOverdueTable, 180);
}
function setShipDbOverdueColFilter(col, val){
  if(!shipDbState.overdueColFilters) shipDbState.overdueColFilters={};
  if(val && typeof val==='object') shipDbState.overdueColFilters[col]=val;
  else if(!String(val||'').trim()) delete shipDbState.overdueColFilters[col];
  else shipDbState.overdueColFilters[col]={ text:String(val), selected:null };
  refreshShipDbOverdueTable();
}
function clearShipDbOverdueColFilters(){
  clearShipExcelFilterScope('overdue');
}
function switchShipSampleMode(mode){
  shipDbState.useLegacy = mode === 'legacy';
  if(typeof ordersState!=='undefined'){
    ordersState.preferLegacyExcel = mode === 'legacy';
  }
  if(mode!=='legacy' && typeof switchOrdersToNewShell==='function'){
    return switchOrdersToNewShell();
  }
  rerenderShipSampleIfActive();
}
function formatShipApiNetworkError(err, url){
  var msg=String((err&&err.message)||err||'');
  var proto=String((location&&location.protocol)||'');
  if(proto==='file:'){
    return '当前用本地文件打开页面，无法调用 /api。请运行 node server.js 后访问 http://localhost:5500';
  }
  if(/failed to fetch|networkerror|load failed|网络|ERR_CONNECTION|ECONNREFUSED/i.test(msg)){
    return '无法连接本地服务（'+url+'）。请确认已在项目目录运行 node server.js，并用 http://localhost:5500 打开本页。';
  }
  return msg||'网络请求失败';
}
async function shipApiRequest(url, options){
  var resp;
  try{
    resp=await fetch(url, options||{});
  }catch(e){
    throw new Error(formatShipApiNetworkError(e, url));
  }
  var text=await resp.text();
  var data={};
  try{ data=text?JSON.parse(text):{}; }
  catch(e){
    throw new Error('接口返回不是合法 JSON（状态 '+resp.status+'）。请确认访问的是 node server.js 启动的页面，而不是静态预览。');
  }
  if(!resp.ok || data.ok===false){
    throw new Error((data&&data.error)||('请求失败: '+resp.status));
  }
  return data;
}
async function loadShipDbOrders(){
  if(isShipDbOfflineMode()){
    shipDbState.allOrders=cloneData(shipDbState.ordersBySnapshot[shipDbState.snapshotDate]||[]);
    shipDbState.loadedSnapshotDate=String(shipDbState.snapshotDate||'');
    shipDbState.error='';
    if(!shipDbState.timelineKeyword){
      shipDbState.timelineTracks=[];
      shipDbState.timelineSummary=null;
    }
    rerenderShipSampleIfActive();
    return;
  }
  if(!shipDbState.snapshotDate){
    shipDbState.allOrders=[];
    shipDbState.loadedSnapshotDate='';
    shipDbState.timelineTracks=[];
    shipDbState.timelineSummary=null;
    rerenderShipSampleIfActive();
    return;
  }
  shipDbState.loadingOrders=true;
  shipDbState.error='';
  rerenderShipSampleIfActive();
  try{
    var url='/api/ship/orders?snapshot_date='+encodeURIComponent(shipDbState.snapshotDate)+'&limit=1000';
    var data=await shipApiRequest(url);
    shipDbState.allOrders=data.orders||[];
    shipDbState.baselineClosedOrders=data.baseline_closed||[];
    shipDbState.loadedSnapshotDate=shipDbState.snapshotDate;
    if(String(shipDbState.timelineKeyword||'').trim()){
      await loadShipDbTimeline();
      return;
    }
  }catch(e){
    shipDbState.error=e.message;
  }finally{
    shipDbState.loadingOrders=false;
    rerenderShipSampleIfActive();
  }
}
async function loadShipDbSnapshots(force){
  if(hydrateShipDbStateFromExported()){
    if(force || shipDbState.loadedSnapshotDate!==shipDbState.snapshotDate){
      await loadShipDbOrders();
    }else{
      rerenderShipSampleIfActive();
    }
    return;
  }
  if(shipDbState.loadingSnapshots) return;
  shipDbState.loadingSnapshots=true;
  shipDbState.error='';
  rerenderShipSampleIfActive();
  try{
    var data=await shipApiRequest('/api/ship/snapshots');
    shipDbState.snapshots=data.snapshots||[];
    shipDbState.initialized=true;
    await ensureShipDbProductionData();
    if(shipDbState.snapshots.length){
      var snapshotDates=shipDbState.snapshots.map(function(s){ return s.snapshot_date; });
      if(snapshotDates.indexOf(shipDbState.snapshotDate)<0){
        shipDbState.snapshotDate=shipDbState.snapshots[0].snapshot_date;
      }
      if(snapshotDates.indexOf(shipDbState.compareTo)<0){
        shipDbState.compareTo=shipDbState.snapshots[0].snapshot_date;
      }
      if(snapshotDates.indexOf(shipDbState.compareFrom)<0){
        shipDbState.compareFrom=shipDbState.snapshots[Math.min(1, shipDbState.snapshots.length-1)].snapshot_date;
      }
      if(force || shipDbState.loadedSnapshotDate!==shipDbState.snapshotDate){
        await loadShipDbOrders();
      }else if(hasShipDbProductionSynced()){
        var needProdEnrich=!(shipDbState.allOrders||[]).some(function(order){
          return order&&order.production_link&&order.production_link.summary&&order.production_link.summary.data_ready;
        });
        if(needProdEnrich) await loadShipDbOrders();
      }
    } else {
      shipDbState.snapshotDate='';
      shipDbState.compareFrom='';
      shipDbState.compareTo='';
      shipDbState.allOrders=[];
      shipDbState.loadedSnapshotDate='';
      shipDbState.analysisSummary=null;
      shipDbState.analysisRows=[];
      shipDbState.analysisCsv='';
      shipDbState.timelineTracks=[];
      shipDbState.timelineSummary=null;
    }
  }catch(e){
    shipDbState.initialized=true;
    shipDbState.error=e.message;
  }finally{
    shipDbState.loadingSnapshots=false;
    rerenderShipSampleIfActive();
  }
}
function getShipDbCustomerName(order){
  var customer=String((order&&order.customer_masked)||'').trim();
  if(customer) return customer;
  return String((order&&order.sold_to_party)||'未识别客户').trim()||'未识别客户';
}
function formatShipDbList(values, limit){
  var list=(values||[]).filter(function(item){ return !!String(item||'').trim(); });
  if(!list.length) return '-';
  if(limit && list.length>limit){
    return list.slice(0, limit).join(' / ')+' 等'+list.length+'项';
  }
  return list.join(' / ');
}
function getShipDbFilteredOrders(){
  var kw=String(shipDbState.keyword||'').trim().toLowerCase();
  return (shipDbState.allOrders||[]).filter(function(order){
    if(shipDbState.stageFilter && shipDbState.stageFilter!=='all' && String(order.stage_name||'')!==shipDbState.stageFilter){
      return false;
    }
    if(shipDbState.routeFilter && shipDbState.routeFilter!=='all' && String(order.fulfillment_route_key||'')!==shipDbState.routeFilter){
      return false;
    }
    if(shipDbState.delayFilter==='aged' && (!(Number(order.is_ready_to_ship)||0) || (Number(order.ready_age_days)||0)<7)){
      return false;
    }
    if(shipDbState.delayFilter==='overdue' && !(Number(order.is_shipping_overdue)||0)){
      return false;
    }
    if(shipDbState.categoryFilter && shipDbState.categoryFilter!=='all' && String(order.product_category||'其他')!==shipDbState.categoryFilter){
      return false;
    }
    if(shipDbState.seriesFilter && shipDbState.seriesFilter!=='all' && String(order.product_series||'未归类系列')!==shipDbState.seriesFilter){
      return false;
    }
    if(!kw) return true;
    return [
      order.order_key,
      order.sales_document_no,
      order.order_no,
      order.sold_to_party,
      order.material_no,
      order.old_material_no,
      order.material_desc,
      order.customer_masked,
      getShipDbCustomerName(order),
      order.distribution_channel_name,
      order.product_category,
      order.product_series
    ].some(function(val){
      return String(val||'').toLowerCase().indexOf(kw)>=0;
    });
  });
}
function buildShipDbSummary(orders){
  var summary={
    totalOrders:0,
    openOrders:0,
    salesOrderQty:0,
    matchedUnshippedQty:0,
    firstMatchSecondUnmatchQty:0,
    secondReservedQty:0,
    finishedUnshippedQty:0,
    unshippedQty:0,
    inventoryReservedQty:0,
    blendPlanReservedQty:0,
    readyToShipQty:0,
    agedReadyQty:0,
    agedReadyOrders:0,
    overdueQty:0,
    overdueOrders:0,
    stageCounts:{},
    routeCounts:{},
    routeQty:{},
    categoryCounts:{},
    seriesCounts:{}
  };
  (orders||[]).forEach(function(order){
    summary.totalOrders+=1;
    var unshipped=Number(order.unshipped_qty)||0;
    if(unshipped>0) summary.openOrders+=1;
    summary.salesOrderQty=round2(summary.salesOrderQty+(Number(order.sales_order_qty)||0));
    summary.matchedUnshippedQty=round2(summary.matchedUnshippedQty+(Number(order.matched_unshipped_qty)||0));
    summary.firstMatchSecondUnmatchQty=round2(summary.firstMatchSecondUnmatchQty+(Number(order.first_match_second_unmatch_qty)||0));
    summary.secondReservedQty=round2(summary.secondReservedQty+(Number(order.second_reserved_qty)||0));
    summary.finishedUnshippedQty=round2(summary.finishedUnshippedQty+(Number(order.finished_unshipped_qty)||0));
    summary.unshippedQty=round2(summary.unshippedQty+unshipped);
    summary.inventoryReservedQty=round2(summary.inventoryReservedQty+(Number(order.inventory_reserved_qty)||0));
    summary.blendPlanReservedQty=round2(summary.blendPlanReservedQty+(Number(order.blend_plan_reserved_qty)||0));
    var readyQty=Number(order.ready_to_ship_qty)||0;
    summary.readyToShipQty=round2(summary.readyToShipQty+readyQty);
    if((Number(order.is_ready_to_ship)||0) && (Number(order.ready_age_days)||0)>=7){
      summary.agedReadyOrders+=1;
      summary.agedReadyQty=round2(summary.agedReadyQty+readyQty);
    }
    if(Number(order.is_shipping_overdue)||0){
      summary.overdueOrders+=1;
      summary.overdueQty=round2(summary.overdueQty+readyQty);
    }
    var stage=String(order.stage_name||'未分类');
    summary.stageCounts[stage]=(summary.stageCounts[stage]||0)+1;
    var route=String(order.fulfillment_route_key||'unmatched');
    summary.routeCounts[route]=(summary.routeCounts[route]||0)+1;
    summary.routeQty[route]=round2((summary.routeQty[route]||0)+readyQty);
    var category=String(order.product_category||'其他');
    var series=String(order.product_series||'未归类系列');
    summary.categoryCounts[category]=(summary.categoryCounts[category]||0)+1;
    summary.seriesCounts[series]=(summary.seriesCounts[series]||0)+1;
  });
  return summary;
}
/** 船样报表数量 vs 库存 ZPPR013 船样列 / ZMMR001 SD 占用（吨→kg） */
function tonToKg(ton){
  var n=Number(ton);
  if(!isFinite(n) || !n) return 0;
  return round2(n*1000);
}
function buildShipQtyInvSide(){
  var inv=store&&store.inv;
  var deep=inv&&inv.deepSummary;
  var meta=(inv&&inv.deepMeta)||{};
  var products=((inv&&inv.dyeProducts)||[]).concat((inv&&inv.interProducts)||[]);
  var byCode={};
  products.forEach(function(p){
    if(!p||!p.code) return;
    var d=p.deep||{};
    var z=d.zmmr||null;
    byCode[String(p.code)]={
      code:String(p.code),
      name:p.name||'',
      shipQtyKg:tonToKg(d.shipQty),
      shipTotalKg:tonToKg(d.shipTotal),
      shipOccupyKg:tonToKg(z&&z.shipOccupy),
      sdOccupyKg:tonToKg(z&&z.sdOccupy),
      finishedAvailKg:tonToKg(d.finishedAvail),
      finishedStockKg:tonToKg(d.finishedStock)
    };
  });
  return {
    hasInv:!!inv,
    hasDeep:!!deep,
    zpprSource:meta.zpprSource||'',
    zmmrSource:meta.zmmrSource||'',
    shipQtyKg:tonToKg(deep&&deep.shipQty),
    shipTotalKg:tonToKg(deep&&deep.shipTotal),
    shipOccupyKg:tonToKg(deep&&deep.zmmrShipOccupy),
    sdOccupyKg:tonToKg(deep&&deep.zmmrSdOccupy),
    byCode:byCode
  };
}
function buildShipQtyReconcile(orders){
  var ship=buildShipDbSummary(orders||[]);
  var invSide=buildShipQtyInvSide();
  var byShip={};
  (orders||[]).forEach(function(order){
    var code=String(order.old_material_no||order.material_no||'').trim();
    if(!code) return;
    if(!byShip[code]){
      byShip[code]={
        code:code,
        name:order.material_desc||'',
        unship:0,
        matched:0,
        finished:0,
        sd2:0,
        gap:0,
        n:0
      };
    }
    var item=byShip[code];
    var u=Number(order.unshipped_qty)||0;
    if(u<=0) return;
    item.unship=round2(item.unship+u);
    item.matched=round2(item.matched+(Number(order.matched_unshipped_qty)||0));
    item.finished=round2(item.finished+(Number(order.finished_unshipped_qty)||0));
    item.sd2=round2(item.sd2+(Number(order.second_reserved_qty)||0));
    item.gap=round2(item.gap+(Number(order.first_match_second_unmatch_qty)||0));
    item.n+=1;
    if(!item.name && order.material_desc) item.name=order.material_desc;
  });
  var rows=[];
  Object.keys(byShip).forEach(function(code){
    var s=byShip[code];
    var i=invSide.byCode[code]||{};
    var shipOcc=Number(i.shipOccupyKg)||0;
    var zpprShip=Number(i.shipQtyKg)||0;
    var sd=Number(i.sdOccupyKg)||0;
    rows.push({
      code:code,
      name:s.name||i.name||'',
      unship:s.unship,
      matched:s.matched,
      finished:s.finished,
      sd2:s.sd2,
      gap:s.gap,
      shipSd:round2(s.sd2+s.gap),
      zpprShip:zpprShip,
      zmmrShipOcc:shipOcc,
      zmmrSd:sd,
      diffUnshipZppr:round2(s.unship-zpprShip),
      diffSd:round2((s.sd2+s.gap)-sd),
      n:s.n
    });
  });
  rows.sort(function(a,b){
    return Math.abs(b.diffSd)-Math.abs(a.diffSd)
      || Math.abs(b.diffUnshipZppr)-Math.abs(a.diffUnshipZppr)
      || b.unship-a.unship;
  });
  var notes=[];
  if(!invSide.hasDeep){
    notes.push('库存深挖未加载：无法对照 ZPPR013 / ZMMR001，请先导入库存报表或运行 build-data。');
  }else{
    if(!(invSide.shipQtyKg>0)){
      notes.push('ZPPR013「船样数量」合计为 0：今日 KUCUN/库存报表（二）多为旧布局，无船样列。');
    }
    if(!(invSide.shipOccupyKg>0)){
      notes.push('ZMMR001「船样占用」合计为 0：导出列存在但数值空，不能当作船样库存占用。');
    }
    if(invSide.sdOccupyKg>0){
      notes.push('ZMMR SD一次+二次是全部销售订单占用，口径宽于船样报表；与「二次占用+一次匹配二次未匹配」接近但不完全相等。');
    }
  }
  notes.push('船样「未发完/未发货数量」来自船样报表原值，含已匹配未发与过程占用；不等于库存里的船样列。');
  return {
    ship:ship,
    inv:invSide,
    rows:rows,
    topDiffs:rows.slice(0,12),
    notes:notes
  };
}
function buildShipDbReadyAgeBuckets(orders){
  var buckets=[
    { label:'0-6 天', min:0, max:6 },
    { label:'7-14 天', min:7, max:14 },
    { label:'15-30 天', min:15, max:30 },
    { label:'31-45 天', min:31, max:45 },
    { label:'46 天+', min:46, max:99999 }
  ];
  var result={
    labels:buckets.map(function(b){ return b.label; }),
    counts:buckets.map(function(){ return 0; }),
    overdueCounts:buckets.map(function(){ return 0; }),
    qty:buckets.map(function(){ return 0; }),
    overdueQty:buckets.map(function(){ return 0; }),
    totalReadyOrders:0,
    totalReadyQty:0,
    totalOverdueOrders:0,
    totalOverdueQty:0
  };
  (orders||[]).forEach(function(order){
    if(!(Number(order.is_ready_to_ship)||0)) return;
    var days=order&&order.ready_age_days!=null ? Number(order.ready_age_days) : null;
    if(days==null || !isFinite(days)) return;
    var qty=Number(order.ready_to_ship_qty)||0;
    var idx=-1;
    for(var i=0;i<buckets.length;i++){
      if(days>=buckets[i].min && days<=buckets[i].max){ idx=i; break; }
    }
    if(idx<0) idx=buckets.length-1;
    result.counts[idx]+=1;
    result.qty[idx]=round2(result.qty[idx]+qty);
    result.totalReadyOrders+=1;
    result.totalReadyQty=round2(result.totalReadyQty+qty);
    if(Number(order.is_shipping_overdue)||0){
      result.overdueCounts[idx]+=1;
      result.overdueQty[idx]=round2(result.overdueQty[idx]+qty);
      result.totalOverdueOrders+=1;
      result.totalOverdueQty=round2(result.totalOverdueQty+qty);
    }
  });
  return result;
}
function isShipDbOrderMixing(order){
  if(!order) return false;
  var route=String(order.fulfillment_route_key||'');
  if(route==='blending' || route==='primary_pending') return true;
  var stage=String(order.stage_name||'');
  if(stage.indexOf('一次匹配')>=0 || stage.indexOf('拼混')>=0) return true;
  var finished=Number(order.finished_unshipped_qty)||0;
  var blend=Number(order.blend_plan_reserved_qty)||0;
  return finished<=0 && blend>0;
}
function buildShipDbProductList(orders){
  var stageRank={
    '待匹配':1,
    '库存占用待匹配':2,
    '已匹配待落库':3,
    '一次匹配未完成':4,
    '已二次匹配':5,
    '成品待发货':6,
    '已通知发货':7
  };
  var map={};
  (orders||[]).forEach(function(order){
    var code=String(pickShipDbMaterialCode(order)||order.material_desc||order.order_key||'').trim();
    if(!code) code='未识别产品';
    if(!map[code]){
      map[code]={
        code:code,
        name:String(order.material_desc||order.old_material_no||code).trim(),
        orderCount:0,
        salesOrderQty:0,
        matchedUnshippedQty:0,
        firstMatchSecondUnmatchQty:0,
        secondReservedQty:0,
        finishedUnshippedQty:0,
        mixingQty:0,
        readyQty:0,
        overdueQty:0,
        overdueOrders:0,
        oldestAgeDays:0,
        earliestMatchDate:'',
        earliestMatchDateLabel:'',
        channels:{},
        categories:{},
        serieses:{},
        stages:{},
        orders:[]
      };
    }
    var item=map[code];
    item.orderCount+=1;
    var matchedQty=Number(order.matched_unshipped_qty);
    if(!(matchedQty>0)) matchedQty=Number(order.unshipped_qty)||0;
    var finishedQty=Number(order.finished_unshipped_qty)||0;
    var mixPlanQty=Number(order.blend_plan_reserved_qty)||0;
    var isMixing=isShipDbOrderMixing(order);
    var cycleMeta=getShipDbCycleOverdueMeta(order);
    var isOverdue=!!cycleMeta.overdue || !!(Number(order.is_shipping_overdue)||0);
    var readyQty=Number(order.ready_to_ship_qty);
    if(!(readyQty>0)) readyQty=isMixing?0:Math.max(0, matchedQty);
    item.salesOrderQty=round2(item.salesOrderQty+(Number(order.sales_order_qty)||0));
    item.matchedUnshippedQty=round2(item.matchedUnshippedQty+matchedQty);
    item.firstMatchSecondUnmatchQty=round2(item.firstMatchSecondUnmatchQty+(Number(order.first_match_second_unmatch_qty)||0));
    item.secondReservedQty=round2(item.secondReservedQty+(Number(order.second_reserved_qty)||0));
    item.finishedUnshippedQty=round2(item.finishedUnshippedQty+finishedQty);
    item.mixingQty=round2(item.mixingQty+(isMixing?matchedQty:mixPlanQty>0&&finishedQty<=0?matchedQty:0));
    item.readyQty=round2(item.readyQty+readyQty);
    if(isOverdue){
      item.overdueQty=round2(item.overdueQty+(Number(order.unshipped_qty)||matchedQty||0));
      item.overdueOrders+=1;
    }
    var ageDays=order.match_age_days!=null ? Number(order.match_age_days) : null;
    if(ageDays!=null && isFinite(ageDays) && ageDays>item.oldestAgeDays){
      item.oldestAgeDays=ageDays;
    }
    var matchDate=String(order.match_date||'').trim();
    if(matchDate && (!item.earliestMatchDate || matchDate<item.earliestMatchDate)){
      item.earliestMatchDate=matchDate;
      item.earliestMatchDateLabel=matchDate;
    }
    var channel=String(order.distribution_channel_name||'未分类');
    item.channels[channel]=(item.channels[channel]||0)+1;
    var category=String(order.product_category||'其他');
    var series=String(order.product_series||'未归类系列');
    item.categories[category]=(item.categories[category]||0)+1;
    item.serieses[series]=(item.serieses[series]||0)+1;
    var stage=String(order.stage_name||'未分类');
    item.stages[stage]=(item.stages[stage]||0)+1;
    order._shipDbIsMixing=isMixing;
    order._shipDbIsOverdue=isOverdue;
    order._shipDbReadyQty=readyQty;
    order._shipDbCycleMeta=cycleMeta;
    item.orders.push(order);
  });
  return Object.keys(map).map(function(key){
    var item=map[key];
    var bestStage='未分类';
    var bestRank=-1;
    var bestCount=-1;
    Object.keys(item.stages).forEach(function(stage){
      var rank=stageRank[stage]||0;
      var count=item.stages[stage]||0;
      if(rank>bestRank || (rank===bestRank && count>bestCount)){
        bestStage=stage;
        bestRank=rank;
        bestCount=count;
      }
    });
    item.primaryStage=bestStage;
    item.primaryCategory=Object.keys(item.categories).sort(function(a,b){
      var diff=(item.categories[b]||0)-(item.categories[a]||0);
      return diff || a.localeCompare(b, 'zh-Hans-CN', { numeric:true });
    })[0]||'其他';
    item.primarySeries=Object.keys(item.serieses).sort(function(a,b){
      var diff=(item.serieses[b]||0)-(item.serieses[a]||0);
      return diff || a.localeCompare(b, 'zh-Hans-CN', { numeric:true });
    })[0]||'未归类系列';
    item.channelSummary=Object.keys(item.channels).map(function(name){
      return name+' '+item.channels[name]+'单';
    }).join(' | ');
    item.statusKey=item.overdueQty>0?'overdue':item.mixingQty>0?'mixing':item.readyQty>0?'ready':'pending';
    item.statusLabel=item.statusKey==='overdue'?'超周期':item.statusKey==='mixing'?'拼混中':item.statusKey==='ready'?'待发货':(item.primaryStage||'跟进中');
    item.orders.sort(function(a,b){
      return (Number(b._shipDbIsOverdue)-Number(a._shipDbIsOverdue))
        || (Number(b.match_age_days)||0)-(Number(a.match_age_days)||0)
        || (Number(b.finished_unshipped_qty)||0)-(Number(a.finished_unshipped_qty)||0)
        || (Number(b.first_match_second_unmatch_qty)||0)-(Number(a.first_match_second_unmatch_qty)||0)
        || String(a.order_key||'').localeCompare(String(b.order_key||''));
    });
    return item;
  }).sort(function(a,b){
    return (b.overdueQty-a.overdueQty)
      || (b.mixingQty-a.mixingQty)
      || (b.matchedUnshippedQty-a.matchedUnshippedQty)
      || (b.firstMatchSecondUnmatchQty-a.firstMatchSecondUnmatchQty)
      || (b.finishedUnshippedQty-a.finishedUnshippedQty)
      || String(a.code||'').localeCompare(String(b.code||''), 'zh-Hans-CN', { numeric:true });
  });
}
function getShipDbDisplayProductsEx(products, skipCol){
  var list=(products||[]).slice();
  var kw=String(shipDbState.productKeyword||'').trim().toLowerCase();
  if(kw){
    list=list.filter(function(p){
      return [p.code,p.name,p.channelSummary,p.statusLabel,p.primaryStage].some(function(val){
        return String(val||'').toLowerCase().indexOf(kw)>=0;
      }) || (p.orders||[]).some(function(order){
        return [order.sales_document_no, order.order_no, getShipDbCustomerName(order), order.sold_to_party].some(function(val){
          return String(val||'').toLowerCase().indexOf(kw)>=0;
        });
      });
    });
  }
  var colFilters=shipDbState.productColFilters||{};
  list=list.filter(function(p){
    return Object.keys(colFilters).every(function(col){
      if(skipCol && col===skipCol) return true;
      return shipColFilterPass(compareShipDbProductValue(p, col), colFilters[col]);
    });
  });
  var col=shipDbState.productSortCol||'default';
  var dir=shipDbState.productSortDir==='asc'?1:-1;
  if(col && col!=='default'){
    var numericCols={ orderCount:1, matchedUnshippedQty:1, mixingQty:1, readyQty:1, overdueQty:1, oldestAgeDays:1 };
    list.sort(function(a,b){
      var av=compareShipDbProductValue(a, col);
      var bv=compareShipDbProductValue(b, col);
      var cmp=0;
      if(numericCols[col]) cmp=(Number(av)||0)-(Number(bv)||0);
      else cmp=String(av||'').localeCompare(String(bv||''), 'zh-Hans-CN', { numeric:true, sensitivity:'base' });
      if(cmp) return cmp*dir;
      return String(a.code||'').localeCompare(String(b.code||''), 'zh-Hans-CN', { numeric:true });
    });
  }
  return list;
}
function getShipDbDisplayProducts(products){
  return getShipDbDisplayProductsEx(products, null);
}
function compareShipDbProductValue(p, col){
  if(!p) return '';
  if(col==='orderCount' || col==='matchedUnshippedQty' || col==='mixingQty' || col==='readyQty' || col==='overdueQty' || col==='oldestAgeDays'){
    return Number(p[col])||0;
  }
  if(col==='earliestMatchDate') return String(p.earliestMatchDateLabel||'');
  if(col==='code') return String(p.code||'');
  if(col==='name') return String(p.name||'');
  if(col==='channelSummary') return String(p.channelSummary||'');
  if(col==='statusLabel') return String(p.statusLabel||'');
  return String(p[col]==null?'':p[col]);
}
function shipDbProductSortTh(col, label){
  var active=shipDbState.productSortCol===col;
  var dir=shipDbState.productSortDir||'desc';
  var arrow=active?(dir==='asc'?'▲':'▼'):'↕';
  return '<th class="sortable'+(active?' active':'')+'" data-product-sort="'+escapeHtml(col)+'"><span class="th-with-filter">'+escapeHtml(label)+'<span class="sort-ind">'+arrow+'</span>'+buildShipExcelFilterBtn('product', col)+'</span></th>';
}
function toggleShipDbProductSort(col){
  if(shipDbState.productSortCol===col){
    shipDbState.productSortDir=shipDbState.productSortDir==='asc'?'desc':'asc';
  }else{
    shipDbState.productSortCol=col||'default';
    shipDbState.productSortDir=(col==='code'||col==='name'||col==='channelSummary'||col==='statusLabel'||col==='earliestMatchDate')?'asc':'desc';
  }
  refreshShipDbProductTable();
}
function setShipDbProductKeyword(val){
  shipDbState.productKeyword=val||'';
  clearTimeout(window._shipDbProductFilterTimer);
  if(!String(val||'').trim()){
    rerenderShipSampleIfActive();
    return;
  }
  window._shipDbProductFilterTimer=setTimeout(function(){
    refreshShipDbProductTable();
  }, 180);
}
function clearShipDbProductColFilters(){
  clearShipExcelFilterScope('product');
}
function buildShipDbProductTableBodyHtml(displayProducts){
  var h='';
  if(!displayProducts.length){
    h+='<tr><td colspan="11" style="text-align:center;padding:28px;color:var(--text-dim)">当前筛选条件下无匹配产品</td></tr>';
    return h;
  }
  displayProducts.forEach(function(p, idx){
    h+='<tr data-clickable="1" onclick="showShipDbProductDrawer('+idx+')">';
    h+='<td style="font-weight:600">'+escapeHtml(p.code)+'</td>';
    h+='<td title="'+escapeHtml(p.name||'')+'">'+escapeHtml((p.name||'').slice(0,32)||'-')+(p.name&&p.name.length>32?'...':'')+'</td>';
    h+='<td class="num">'+p.orderCount+'</td>';
    h+='<td class="num">'+fmt(p.matchedUnshippedQty,1)+'</td>';
    h+='<td class="num '+((p.mixingQty||0)>0?'warning':'')+'">'+fmt(p.mixingQty,1)+'</td>';
    h+='<td class="num '+((p.readyQty||0)>0?'success':'')+'">'+fmt(p.readyQty,1)+'</td>';
    h+='<td class="num '+((p.overdueQty||0)>0?'danger':'')+'">'+fmt(p.overdueQty,1)+'</td>';
    h+='<td>'+(p.earliestMatchDateLabel||'-')+'</td>';
    h+='<td class="num">'+(p.oldestAgeDays||0)+'天</td>';
    h+='<td>'+escapeHtml(p.channelSummary||'-')+'</td>';
    h+='<td>'+shipStatusBadge(p.statusKey,p.statusLabel)+'</td>';
    h+='</tr>';
  });
  return h;
}
function refreshShipDbProductTable(){
  var source=window._shipDbProductSource||[];
  var display=getShipDbDisplayProducts(source);
  window._shipDbProducts=display;
  var root=document.getElementById('shipDbProductTableRoot');
  if(!root){
    rerenderShipSampleIfActive();
    return;
  }
  var countEl=root.querySelector('[data-product-count]');
  if(countEl){
    countEl.innerHTML='当前显示 '+display.length+' / '+source.length+' 个产品，点击表头可排序，点 ▾ 可下拉筛选'+(shipColFiltersActive(shipDbState.productColFilters)?' <button type="button" class="btn btn-sm col-filter-clear" data-product-col-clear>清空列筛</button>':'');
  }
  root.querySelectorAll('[data-product-sort]').forEach(function(th){
    var col=th.getAttribute('data-product-sort')||'';
    var active=shipDbState.productSortCol===col;
    var dir=shipDbState.productSortDir||'desc';
    var arrow=active?(dir==='asc'?'▲':'▼'):'↕';
    th.classList.toggle('active', active);
    var ind=th.querySelector('.sort-ind');
    if(ind) ind.textContent=arrow;
    var filterBtn=th.querySelector('.col-filter-btn');
    if(filterBtn) filterBtn.classList.toggle('active', shipColFilterStateActive((shipDbState.productColFilters||{})[col]));
  });
  var tbody=root.querySelector('tbody');
  if(tbody) tbody.innerHTML=buildShipDbProductTableBodyHtml(display);
}
function bindShipDbProductTableEvents(){
  var area=document.getElementById('contentArea');
  if(!area||area._shipDbProductBound) return;
  area._shipDbProductBound=true;
  area.addEventListener('click',function(e){
    if(e.target.closest('[data-excel-filter-scope]')) return;
    var sortTh=e.target.closest('[data-product-sort]');
    if(sortTh){
      e.preventDefault();
      toggleShipDbProductSort(sortTh.getAttribute('data-product-sort')||'');
      return;
    }
    if(e.target.closest('[data-product-col-clear]')){
      e.preventDefault();
      clearShipDbProductColFilters();
    }
  });
}
function buildShipDbCustomerList(orders){
  var map={};
  (orders||[]).forEach(function(order){
    var soldToParty=String(order.sold_to_party||'').trim()||'未识别客户';
    var customerName=getShipDbCustomerName(order);
    var customerKey=soldToParty+'__'+customerName;
    if(!map[customerKey]){
      map[customerKey]={
        key:customerKey,
        soldToParty:soldToParty,
        customerName:customerName,
        orderCount:0,
        salesOrderQty:0,
        matchedUnshippedQty:0,
        finishedUnshippedQty:0,
        readyToShipQty:0,
        agedReadyOrders:0,
        overdueOrders:0,
        overdueReadyQty:0,
        channels:{},
        categoryMap:{},
        productMap:{},
        batchMap:{},
        lotMap:{},
        orders:[]
      };
    }
    var item=map[customerKey];
    item.orderCount+=1;
    item.salesOrderQty=round2(item.salesOrderQty+(Number(order.sales_order_qty)||0));
    item.matchedUnshippedQty=round2(item.matchedUnshippedQty+(Number(order.matched_unshipped_qty)||0));
    item.finishedUnshippedQty=round2(item.finishedUnshippedQty+(Number(order.finished_unshipped_qty)||0));
    var readyQty=Number(order.ready_to_ship_qty)||0;
    if(Number(order.is_ready_to_ship)||0){
      item.readyToShipQty=round2(item.readyToShipQty+readyQty);
      if((Number(order.ready_age_days)||0)>=7) item.agedReadyOrders+=1;
      if(Number(order.is_shipping_overdue)||0){
        item.overdueOrders+=1;
        item.overdueReadyQty=round2(item.overdueReadyQty+readyQty);
      }
    }
    var channel=String(order.distribution_channel_name||'未分类').trim()||'未分类';
    item.channels[channel]=(item.channels[channel]||0)+1;
    var productCode=String(pickShipDbMaterialCode(order)||order.material_desc||'未识别产品').trim()||'未识别产品';
    var family=normalizeShipDbProductFamily(order) || String(order.material_desc||productCode).trim() || productCode;
    var productLabel=family;
    item.categoryMap[String(order.product_category||'其他')]=1;
    item.productMap[productLabel]=(item.productMap[productLabel]||0)+1;
    parseShipDbJsonArray(order.batch_nos).forEach(function(batch){ item.batchMap[String(batch)] = 1; });
    parseShipDbJsonArray(order.lot_nos).forEach(function(lot){ item.lotMap[String(lot)] = 1; });
    item.orders.push(order);
  });
  return Object.keys(map).map(function(key){
    var item=map[key];
    item.products=Object.keys(item.productMap).sort(function(a,b){
      var diff=(item.productMap[b]||0)-(item.productMap[a]||0);
      return diff || a.localeCompare(b, 'zh-Hans-CN', { numeric:true });
    });
    item.productTop=item.products.slice(0, 12).map(function(name){
      return { name:name, count:item.productMap[name]||0 };
    });
    item.batchNos=Object.keys(item.batchMap).sort(function(a,b){
      return a.localeCompare(b, 'zh-Hans-CN', { numeric:true });
    });
    item.lotNos=Object.keys(item.lotMap).sort(function(a,b){
      return a.localeCompare(b, 'zh-Hans-CN', { numeric:true });
    });
    item.channelSummary=Object.keys(item.channels).map(function(name){
      return name+' '+item.channels[name]+'单';
    }).join(' | ');
    item.categorySummary=formatShipDbList(Object.keys(item.categoryMap).sort(function(a,b){
      return a.localeCompare(b, 'zh-Hans-CN', { numeric:true });
    }), 3);
    item.productSummary=formatShipDbList(item.products, 3);
    item.batchSummary=formatShipDbList(item.batchNos, 3);
    item.lotSummary=formatShipDbList(item.lotNos, 3);
    item.orders.sort(function(a,b){
      return (Number(b.finished_unshipped_qty)||0)-(Number(a.finished_unshipped_qty)||0)
        || (Number(b.sales_order_qty)||0)-(Number(a.sales_order_qty)||0)
        || String(a.order_key||'').localeCompare(String(b.order_key||''), 'zh-Hans-CN', { numeric:true });
    });
    return item;
  }).sort(function(a,b){
    return (b.overdueReadyQty-a.overdueReadyQty)
      || (b.overdueOrders-a.overdueOrders)
      || (b.readyToShipQty-a.readyToShipQty)
      || (b.finishedUnshippedQty-a.finishedUnshippedQty)
      || (b.matchedUnshippedQty-a.matchedUnshippedQty)
      || (b.salesOrderQty-a.salesOrderQty)
      || String(a.customerName||'').localeCompare(String(b.customerName||''), 'zh-Hans-CN', { numeric:true });
  });
}
function parseShipDbAnalysisRows(csvContent){
  if(!csvContent) return [];
  try{
    var wb=XLSX.read(csvContent, { type:'string' });
    var sheet=wb.Sheets[wb.SheetNames[0]];
    var rows=XLSX.utils.sheet_to_json(sheet, { header:1, defval:'' });
    if(rows.length<=1) return [];
    var header=rows[0];
    return rows.slice(1).map(function(row){
      var obj={};
      header.forEach(function(key, idx){ obj[key]=row[idx]; });
      return obj;
    });
  }catch(e){
    console.warn('解析分析 CSV 失败', e);
    return [];
  }
}
function buildShipDbCycleMonitor(orders){
  var summary={
    openOrders:0,
    openQty:0,
    domesticOverdueOrders:0,
    domesticOverdueQty:0,
    foreignOverdueOrders:0,
    foreignOverdueQty:0,
    overdueOrders:[]
  };
  (orders||[]).forEach(function(order){
    var unshippedQty=Number(order.unshipped_qty)||0;
    if(unshippedQty<=0) return;
    summary.openOrders+=1;
    summary.openQty=round2(summary.openQty+unshippedQty);
    var channelType=String(order.shipping_channel_type||((String(order.distribution_channel_name||'').indexOf('外贸')>=0)?'外贸':'内贸'));
    var limitDays=channelType==='外贸' ? 45 : 30;
    var matchAge=order&&order.match_age_days!=null ? Number(order.match_age_days) : null;
    var isOverdue=matchAge!=null && isFinite(matchAge) && matchAge>limitDays;
    if(isOverdue){
      if(channelType==='外贸'){
        summary.foreignOverdueOrders+=1;
        summary.foreignOverdueQty=round2(summary.foreignOverdueQty+unshippedQty);
      }else{
        summary.domesticOverdueOrders+=1;
        summary.domesticOverdueQty=round2(summary.domesticOverdueQty+unshippedQty);
      }
      summary.overdueOrders.push({
        order_key:order.order_key,
        sales_document_no:order.sales_document_no,
        customer_name:getShipDbCustomerName(order),
        material_desc:order.material_desc,
        shipping_channel_type:channelType,
        shipping_cycle_limit_days:limitDays,
        match_age_days:matchAge,
        unshipped_qty:unshippedQty,
        stage_name:order.stage_name,
        match_date:order.match_date
      });
    }
  });
  summary.overdueOrders.sort(function(a,b){
    return (Number(b.match_age_days)||0)-(Number(a.match_age_days)||0)
      || (Number(b.unshipped_qty)||0)-(Number(a.unshipped_qty)||0)
      || String(a.order_key||'').localeCompare(String(b.order_key||''), 'zh-Hans-CN', { numeric:true });
  });
  return summary;
}
function compareShipDbOverdueValue(item, col){
  if(!item) return '';
  if(col==='match_age_days' || col==='shipping_cycle_limit_days' || col==='unshipped_qty'){
    return Number(item[col])||0;
  }
  if(col==='match_date'){
    return String(item.match_date||'');
  }
  if(col==='order_key'){
    return String(formatShipDbOrderKeyLabel(item)||'');
  }
  return String(item[col]||'');
}
function getShipDbOverdueDisplayOrdersEx(sourceOrders, skipCol){
  var items=(sourceOrders||[]).slice();
  var kw=String(shipDbState.overdueKeyword||'').trim().toLowerCase();
  var channel=shipDbState.overdueChannelFilter||'all';
  var stage=shipDbState.overdueStageFilter||'all';
  var colFilters=shipDbState.overdueColFilters||{};
  items=items.filter(function(item){
    if(channel!=='all' && String(item.shipping_channel_type||'')!==channel) return false;
    if(stage!=='all' && String(item.stage_name||'待匹配')!==stage) return false;
    if(kw){
      var hit=[
        item.order_key,
        item.sales_document_no,
        item.customer_name,
        item.material_desc,
        item.stage_name,
        formatShipDbOrderKeyLabel(item)
      ].some(function(val){
        return String(val||'').toLowerCase().indexOf(kw)>=0;
      });
      if(!hit) return false;
    }
    return Object.keys(colFilters).every(function(col){
      if(skipCol && col===skipCol) return true;
      var raw=col==='stage_name' ? String(item.stage_name||'待匹配') : compareShipDbOverdueValue(item, col);
      return shipColFilterPass(raw, colFilters[col]);
    });
  });
  var col=shipDbState.overdueSortCol||'match_age_days';
  var dir=shipDbState.overdueSortDir==='asc'?1:-1;
  var numericCols={ match_age_days:1, shipping_cycle_limit_days:1, unshipped_qty:1 };
  items.sort(function(a,b){
    var av=compareShipDbOverdueValue(a, col);
    var bv=compareShipDbOverdueValue(b, col);
    var cmp=0;
    if(numericCols[col]){
      cmp=(Number(av)||0)-(Number(bv)||0);
    }else{
      cmp=String(av).localeCompare(String(bv), 'zh-Hans-CN', { numeric:true, sensitivity:'base' });
    }
    if(!cmp){
      cmp=(Number(b.match_age_days)||0)-(Number(a.match_age_days)||0);
    }
    return cmp*dir;
  });
  return items;
}
function getShipDbOverdueDisplayOrders(sourceOrders){
  return getShipDbOverdueDisplayOrdersEx(sourceOrders, null);
}
function shipDbOverdueSortTh(col, label){
  var active=shipDbState.overdueSortCol===col;
  var dir=shipDbState.overdueSortDir||'desc';
  var arrow=active?(dir==='asc'?'▲':'▼'):'↕';
  return '<th class="sortable'+(active?' active':'')+'" data-overdue-sort="'+escapeHtml(col)+'"><span class="th-with-filter">'+label+'<span class="sort-ind">'+arrow+'</span>'+buildShipExcelFilterBtn('overdue', col)+'</span></th>';
}
function toggleShipDbOverdueSort(col){
  if(shipDbState.overdueSortCol===col){
    shipDbState.overdueSortDir=shipDbState.overdueSortDir==='asc'?'desc':'asc';
  }else{
    shipDbState.overdueSortCol=col;
    shipDbState.overdueSortDir=(col==='match_age_days' || col==='unshipped_qty')?'desc':'asc';
  }
  refreshShipDbOverdueTable();
}
function setShipDbOverdueChannelFilter(val){
  shipDbState.overdueChannelFilter=val||'all';
  refreshShipDbOverdueTable();
}
function setShipDbOverdueStageFilter(val){
  shipDbState.overdueStageFilter=val||'all';
  refreshShipDbOverdueTable();
}
async function loadShipDbTimeline(){
  if(isShipDbOfflineMode()){
    shipDbState.timelineTracks=[];
    shipDbState.timelineSummary=null;
    rerenderShipSampleIfActive();
    return;
  }
  var keyword=String(shipDbState.timelineKeyword||'').trim();
  if(!keyword){
    shipDbState.timelineTracks=[];
    shipDbState.timelineSummary=null;
    rerenderShipSampleIfActive();
    return;
  }
  shipDbState.loadingTimeline=true;
  shipDbState.error='';
  rerenderShipSampleIfActive();
  try{
    var url='/api/ship/timeline?snapshot_date='+encodeURIComponent(shipDbState.snapshotDate||'')+'&keyword='+encodeURIComponent(keyword);
    var data=await shipApiRequest(url);
    shipDbState.timelineTracks=data.tracks||[];
    shipDbState.timelineSummary=data.summary||null;
    shipDbState.timelineExpandedTracks={};
    shipDbState.timelineGroupsExpanded={};
    shipDbState.timelineProcessExpanded={};
  }catch(e){
    shipDbState.error=e.message;
  }finally{
    shipDbState.loadingTimeline=false;
    rerenderShipSampleIfActive();
  }
}
