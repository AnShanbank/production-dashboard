async function importShipDbProductionLink(){
  if(isShipDbOfflineMode()){
    alert('当前是导出离线版，不支持同步拼混/产量。');
    return;
  }
  if(shipDbState.productionImportBusy) return;
  shipDbState.productionImportBusy=true;
  shipDbState.error='';
  shipDbState.productionMetaError='';
  rerenderShipSampleIfActive();
  try{
    var data=await shipApiRequest('/api/ship/import-production', {
      method:'POST',
      headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({})
    });
    var imports=(data.result&&data.result.imports)||[];
    var lines=imports.map(function(item){
      if(item.error) return item.source_type+': '+item.error;
      return item.source_type+': '+(item.source_file_name||'-')+' / '+(item.row_count||0)+' 行';
    });
    shipDbState.productionMeta=(data.result&&data.result.meta)||shipDbState.productionMeta;
    shipDbState.productionAutoTried=true;
    if(!hasShipDbProductionSynced()){
      shipDbState.productionMetaError=lines.join('；')||'同步后仍无数据';
    }
    alert('拼混/产量同步完成\n'+lines.join('\n'));
    await loadShipDbOrders();
  }catch(e){
    shipDbState.error=e.message;
    shipDbState.productionMetaError=e.message;
    alert('拼混/产量同步失败: '+e.message);
  }finally{
    shipDbState.productionImportBusy=false;
    rerenderShipSampleIfActive();
  }
}
async function importShipDbSalesBaseline(){
  if(isShipDbOfflineMode()){
    alert('当前是导出离线版，不支持同步销售订单/交货单。');
    return;
  }
  if(shipDbState.salesBaselineImportBusy) return;
  shipDbState.salesBaselineImportBusy=true;
  shipDbState.error='';
  rerenderShipSampleIfActive();
  try{
    var data=await shipApiRequest('/api/ship/import-sales-baseline', {
      method:'POST',
      headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({ force:true })
    });
    var r=data.result||{};
    var lines=[
      '销售订单: '+(r.sales_path||'-')+' / '+(r.sales_rows||0)+' 行'+(r.sales_imported?' (已入库)':(r.skipped?' (未变更)':'')),
      '交货单: '+(r.delivery_path||'-')+' / '+(r.delivery_rows||0)+' 行'+(r.delivery_imported?' (已入库)':(r.skipped?' (未变更)':''))
    ];
    alert('销售订单/交货单基准同步完成\n'+lines.join('\n'));
    await loadShipDbOrders();
  }catch(e){
    shipDbState.error=e.message;
    alert('销售/交货同步失败: '+e.message);
  }finally{
    shipDbState.salesBaselineImportBusy=false;
    rerenderShipSampleIfActive();
  }
}
async function importShipDbQuality(){
  if(isShipDbOfflineMode()){
    alert('当前是导出离线版，不支持同步品质数据。');
    return;
  }
  if(shipDbState.qualityImportBusy) return;
  rememberShipDbContentScroll();
  shipDbState.qualityImportBusy=true;
  shipDbState.qualityError='';
  // 仅刷新品质区按钮状态，避免整页重绘拖慢
  var syncBtns=document.querySelectorAll('[onclick*="importShipDbQuality"]');
  syncBtns.forEach(function(btn){ btn.disabled=true; btn.textContent='同步中...'; });
  try{
    var data=await shipApiRequest('/api/ship/import-quality', {
      method:'POST',
      headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({})
    });
    var imports=(data.result&&data.result.imports)||[];
    var lines=imports.map(function(item){
      if(item.error) return item.source_type+': '+item.error;
      if(item.skipped) return item.source_type+': '+(item.source_file_name||'-')+' 未变更，已跳过';
      return item.source_type+': '+(item.source_file_name||'-')+' / '+(item.row_count||0)+' 行';
    });
    shipDbState.qualityMeta=(data.result&&data.result.meta)||shipDbState.qualityMeta;
    var skipped=imports.some(function(item){ return item.skipped; });
    if(!skipped){
      alert('品质数据同步完成\n'+lines.join('\n'));
    }
    await loadShipDbQuality(true);
  }catch(e){
    shipDbState.qualityError=e.message;
    alert('品质同步失败: '+e.message);
    rerenderShipSampleIfActive();
  }finally{
    shipDbState.qualityImportBusy=false;
    if(activeView==='shipsample' && !shipDbState.qualityLoading){
      rerenderShipSampleIfActive();
    }
  }
}
function rememberShipDbContentScroll(){
  var el=document.getElementById('contentArea');
  if(!el) return;
  shipDbState._contentScrollTop=el.scrollTop||0;
}
function restoreShipDbContentScroll(){
  var el=document.getElementById('contentArea');
  if(!el || shipDbState._contentScrollTop==null) return;
  var top=shipDbState._contentScrollTop;
  el.scrollTop=top;
  // 重绘后内容高度可能稍后才稳定，再补两次
  requestAnimationFrame(function(){ el.scrollTop=top; });
  setTimeout(function(){ el.scrollTop=top; }, 40);
  setTimeout(function(){ el.scrollTop=top; }, 200);
}
function updateShipDbQualityLoadingUi(loading){
  var root=document.getElementById('shipDbQualityTableRoot');
  var btn=document.querySelector('[onclick*="loadShipDbQuality"]');
  if(btn){
    btn.disabled=!!loading;
    btn.textContent=loading?'加载中...':'刷新';
  }
  if(!root) return;
  var tip=root.querySelector('[data-quality-loading-tip]');
  if(loading){
    if(!tip){
      tip=document.createElement('div');
      tip.setAttribute('data-quality-loading-tip','1');
      tip.className='alert-box';
      tip.style.margin='0 0 10px';
      tip.innerHTML='<h4 style="color:var(--primary);margin:0">正在联查交货品质...</h4>';
      root.insertBefore(tip, root.firstChild);
    }
  }else if(tip){
    tip.remove();
  }
}
async function loadShipDbQuality(force){
  if(isShipDbOfflineMode()) return;
  if(shipDbState.qualityLoading) return;
  if(!force && shipDbState.qualityLoaded && shipDbState.openSections && !shipDbState.openSections.quality) return;
  rememberShipDbContentScroll();
  shipDbState.qualityLoading=true;
  shipDbState.qualityError='';
  // 不整页重绘加载态，避免内容变矮后滚动被压回顶部
  updateShipDbQualityLoadingUi(true);
  try{
    var qs=new URLSearchParams();
    if(shipDbState.qualityKeyword) qs.set('keyword', shipDbState.qualityKeyword);
    if(shipDbState.qualityProduct) qs.set('product', shipDbState.qualityProduct);
    if(shipDbState.qualityCustomer) qs.set('customer', shipDbState.qualityCustomer);
    if(shipDbState.qualityTestingSystem) qs.set('testing_system', shipDbState.qualityTestingSystem);
    if(shipDbState.qualityTone) qs.set('tone', shipDbState.qualityTone);
    // 默认少拉行，环图够用；有筛选再拉多一点
    var qLimit=(shipDbState.qualityCustomer||shipDbState.qualityProduct||shipDbState.qualityKeyword)?3000:800;
    qs.set('limit', String(qLimit));
    var data=await shipApiRequest('/api/ship/quality?'+qs.toString());
    shipDbState.qualityRows=data.rows||[];
    shipDbState.qualitySummary=data.summary||null;
    shipDbState.qualityFilters=data.filters||{products:[],customers:[],testing_systems:[],tones:[]};
    shipDbState.qualityLegend=data.legend||null;
    shipDbState.qualityTone=data.tone||shipDbState.qualityTone||'dilution';
    shipDbState.qualityToneLabel=data.tone_label||shipDbState.qualityToneLabel||'冲淡';
    shipDbState.qualityMeta=data.meta||shipDbState.qualityMeta;
    if(data.error) shipDbState.qualityError=data.error;
    shipDbState.qualityLoaded=true;
  }catch(e){
    shipDbState.qualityError=e.message||String(e);
    shipDbState.qualityRows=[];
    shipDbState.qualitySummary=null;
  }finally{
    shipDbState.qualityLoading=false;
    updateShipDbQualityLoadingUi(false);
    if(activeView==='shipsample'){
      renderShipSample();
      restoreShipDbContentScroll();
      setTimeout(function(){
        restoreShipDbContentScroll();
        renderShipDbQualityRingChart();
      }, 80);
      setTimeout(function(){
        restoreShipDbContentScroll();
        renderShipDbQualityRingChart();
      }, 320);
    }
  }
}
function syncShipDbQualityChartModeButtons(){
  var root=document.getElementById('shipDbQualityTableRoot')||document;
  var mode=shipDbState.qualityChartMode||'auto';
  root.querySelectorAll('[data-quality-chart-mode]').forEach(function(btn){
    var active=(btn.getAttribute('data-quality-chart-mode')||'')===mode;
    btn.style.background=active?'var(--primary)':'';
    btn.style.color=active?'#fff':'';
    btn.style.borderColor=active?'var(--primary)':'';
  });
  var hint=root.querySelector('[data-quality-chart-mode-hint]');
  if(hint){
    var resolved=resolveShipDbQualityChartMode();
    hint.textContent='当前：'+(resolved==='productAvg'?'产品均值点':'批次散点')+(mode==='auto' && shipDbState.qualityCustomer?'（已选客户→自动均值）':'');
  }
}
function setShipDbQualityFilter(field, value){
  if(field==='keyword') shipDbState.qualityKeyword=value||'';
  else if(field==='product') shipDbState.qualityProduct=value||'';
  else if(field==='customer') shipDbState.qualityCustomer=value||'';
  else if(field==='testing') shipDbState.qualityTestingSystem=value||'';
  else if(field==='tone') shipDbState.qualityTone=value||'dilution';
  else if(field==='chartMode'){
    shipDbState.qualityChartMode=value||'auto';
    syncShipDbQualityChartModeButtons();
    if(activeView==='shipsample'){
      setTimeout(renderShipDbQualityRingChart, 40);
    }
    return;
  }
  loadShipDbQuality(true);
}
function resetShipDbQualityRingZoom(){
  var chart=charts.shipQualityRing;
  if(chart && typeof chart.resetZoom==='function'){
    chart.resetZoom();
  }
}
function compareShipDbQualityValue(row, col){
  if(!row) return '';
  if(col==='ring_da' || col==='ring_db' || col==='ring_de' || col==='ring_dl' || col==='product_grade' || col==='strength_dilution'){
    return row[col]==null || row[col]==='' ? '' : Number(row[col]);
  }
  if(col==='de_band') return String(row.de_band_label||row.de_band||'');
  if(col==='ring_tone') return String(row.ring_tone_label||'');
  if(col==='customer') return String(row.customer_name||row.sold_to_party||'');
  if(col==='product') return String(row.old_material_no||row.material_no||'');
  if(col==='sales_document_no') return String(row.sales_document_no||'');
  if(col==='lot_no') return String(row.lot_no||'');
  return String(row[col]==null?'':row[col]);
}
function getShipDbDisplayQualityRowsEx(rows, skipCol){
  var list=(rows||[]).slice();
  var colFilters=shipDbState.qualityColFilters||{};
  list=list.filter(function(row){
    return Object.keys(colFilters).every(function(col){
      if(skipCol && col===skipCol) return true;
      return shipColFilterPass(compareShipDbQualityValue(row, col), colFilters[col]);
    });
  });
  return list;
}
function getShipDbDisplayQualityRows(rows){
  return getShipDbDisplayQualityRowsEx(rows, null);
}
function shipDbQualitySortTh(col, label){
  return '<th><span class="th-with-filter">'+escapeHtml(label)+buildShipExcelFilterBtn('quality', col)+'</span></th>';
}
function clearShipDbQualityColFilters(){
  clearShipExcelFilterScope('quality');
}
function buildShipDbQualityTableBodyHtml(displayRows){
  var h='';
  if(!displayRows.length){
    h+='<tr><td colspan="12" style="text-align:center;padding:24px;color:var(--text-dim)">当前筛选无品质联查结果。请确认已同步交货单与 FAHUO。</td></tr>';
    return h;
  }
  displayRows.slice(0,500).forEach(function(r){
    h+='<tr>';
    h+='<td>'+escapeHtml(r.sales_document_no||'-')+'</td>';
    h+='<td title="'+escapeHtml(r.customer_name||r.sold_to_party||'')+'">'+escapeHtml(String(r.customer_name||r.sold_to_party||'-').slice(0,14))+'</td>';
    h+='<td>'+escapeHtml(r.old_material_no||'-')+'</td>';
    h+='<td>'+escapeHtml(r.lot_no||'-')+'</td>';
    h+='<td>'+escapeHtml(r.ring_tone_label||'-')+(r.ring_fallback?'*':'')+'</td>';
    h+='<td class="num">'+fmtQualityNum(r.ring_da)+'</td>';
    h+='<td class="num">'+fmtQualityNum(r.ring_db)+'</td>';
    h+='<td class="num" style="font-weight:600;color:'+qualityDeBandColor(r.de_band)+'">'+fmtQualityNum(r.ring_de)+'</td>';
    h+='<td class="num">'+fmtQualityNum(r.ring_dl)+'</td>';
    h+='<td style="color:'+qualityDeBandColor(r.de_band)+'">'+escapeHtml((r.de_band_label||'-').replace(/^[^ ]+ /,''))+'</td>';
    h+='<td class="num">'+fmtQualityNum(r.product_grade,1)+'</td>';
    h+='<td class="num">'+fmtQualityNum(r.strength_dilution,2)+'</td>';
    h+='</tr>';
  });
  if(displayRows.length>500){
    h+='<tr><td colspan="12" style="text-align:center;color:var(--text-dim);font-size:11px">表内仅显示前 500 行 / 已加载 '+displayRows.length+' 行</td></tr>';
  }
  return h;
}
function buildShipDbQualityAvgTableBodyHtml(avgRows){
  var h='';
  if(!avgRows.length){
    h+='<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--text-dim)">无产品均值可展示</td></tr>';
    return h;
  }
  avgRows.forEach(function(r){
    var prod=String(r.old_material_no||'').replace(/\\/g,'\\\\').replace(/'/g,"\\'");
    h+='<tr style="cursor:pointer" title="点击筛选该产品明细" onclick="setShipDbQualityFilter(\'product\',\''+prod+'\')">';
    h+='<td>'+escapeHtml(r.old_material_no||'-')+'</td>';
    h+='<td class="num">'+String(r.batch_count||0)+'</td>';
    h+='<td class="num">'+String(r.sales_doc_count||0)+'</td>';
    h+='<td class="num">'+fmtQualityNum(r.ring_da)+'</td>';
    h+='<td class="num">'+fmtQualityNum(r.ring_db)+'</td>';
    h+='<td class="num" style="font-weight:600;color:'+qualityDeBandColor(r.de_band)+'">'+fmtQualityNum(r.ring_de)+'</td>';
    h+='<td style="color:'+qualityDeBandColor(r.de_band)+'">'+escapeHtml((r.de_band_label||'-').replace(/^[^ ]+ /,''))+'</td>';
    h+='<td class="num">'+fmtQualityNum(r.strength_dilution,2)+'</td>';
    h+='</tr>';
  });
  return h;
}
function refreshShipDbQualityTable(){
  rememberShipDbContentScroll();
  var source=window._shipDbQualitySource||shipDbState.qualityRows||[];
  var display=getShipDbDisplayQualityRows(source);
  window._shipDbQualityDisplay=display;
  var root=document.getElementById('shipDbQualityTableRoot');
  if(!root){
    rerenderShipSampleIfActive();
    restoreShipDbContentScroll();
    setTimeout(function(){
      restoreShipDbContentScroll();
      renderShipDbQualityRingChart();
    }, 40);
    return;
  }
  var countEl=root.querySelector('[data-quality-count]');
  if(countEl){
    var matchedTotal=(shipDbState.qualitySummary&&shipDbState.qualitySummary.matched_total)||source.length;
    countEl.innerHTML='当前显示 '+Math.min(display.length,500)+(display.length>500?'+':'')+' / 已加载 '+source.length+' 行（库内命中 '+matchedTotal+'），点 ▾ 可下拉筛选'+(shipColFiltersActive(shipDbState.qualityColFilters)?' <button type="button" class="btn btn-sm col-filter-clear" data-quality-col-clear>清空列筛</button>':'');
  }
  root.querySelectorAll('.col-filter-btn').forEach(function(btn){
    var col=btn.getAttribute('data-excel-filter-col')||'';
    btn.classList.toggle('active', shipColFilterStateActive((shipDbState.qualityColFilters||{})[col]));
  });
  var tbody=root.querySelector('tbody');
  if(tbody) tbody.innerHTML=buildShipDbQualityTableBodyHtml(display);
  setTimeout(renderShipDbQualityRingChart, 40);
}
function bindShipDbQualityTableEvents(){
  var area=document.getElementById('contentArea');
  if(!area||area._shipDbQualityBound) return;
  area._shipDbQualityBound=true;
  area.addEventListener('click',function(e){
    if(e.target.closest('[data-quality-col-clear]')){
      e.preventDefault();
      clearShipDbQualityColFilters();
    }
  });
}
function compareShipDbProductOrderValue(order, col){
  if(!order) return '';
  if(col==='matched_unshipped_qty') return Number(order.matched_unshipped_qty!=null?order.matched_unshipped_qty:order.unshipped_qty)||0;
  if(col==='blend_plan_reserved_qty') return Number(order.blend_plan_reserved_qty)||0;
  if(col==='finished_unshipped_qty') return Number(order.finished_unshipped_qty)||0;
  if(col==='match_age_days') return Number(order.match_age_days)||0;
  if(col==='order_key') return formatShipDbOrderKeyLabel(order);
  if(col==='customer_name') return getShipDbCustomerName(order);
  if(col==='sold_to_party') return String(order.sold_to_party||'');
  if(col==='match_date') return String(order.match_date||'');
  if(col==='stage_name') return String(order.stage_name||'待匹配');
  return String(order[col]==null?'':order[col]);
}
function getShipDbProductDrawerDisplayOrdersEx(orders, skipCol){
  var list=(orders||[]).slice();
  var state=shipDbState.productDrawer||{};
  var kw=String(state.orderKeyword||'').trim().toLowerCase();
  if(kw){
    list=list.filter(function(order){
      return [formatShipDbOrderKeyLabel(order), getShipDbCustomerName(order), order.sold_to_party, order.match_date, order.stage_name, order.sales_document_no, order.order_no].some(function(val){
        return String(val||'').toLowerCase().indexOf(kw)>=0;
      });
    });
  }
  var colFilters=state.orderColFilters||{};
  list=list.filter(function(order){
    return Object.keys(colFilters).every(function(col){
      if(skipCol && col===skipCol) return true;
      return shipColFilterPass(compareShipDbProductOrderValue(order, col), colFilters[col]);
    });
  });
  var col=state.orderSortCol||'default';
  var dir=state.orderSortDir==='asc'?1:-1;
  if(col && col!=='default'){
    var numericCols={ matched_unshipped_qty:1, blend_plan_reserved_qty:1, finished_unshipped_qty:1, match_age_days:1 };
    list.sort(function(a,b){
      var av=compareShipDbProductOrderValue(a, col);
      var bv=compareShipDbProductOrderValue(b, col);
      var cmp=0;
      if(numericCols[col]) cmp=(Number(av)||0)-(Number(bv)||0);
      else cmp=String(av||'').localeCompare(String(bv||''), 'zh-Hans-CN', { numeric:true, sensitivity:'base' });
      return cmp*dir || String(a.order_key||'').localeCompare(String(b.order_key||''));
    });
  }
  return list;
}
function getShipDbProductDrawerDisplayOrders(orders){
  return getShipDbProductDrawerDisplayOrdersEx(orders, null);
}
function compareShipDbSalesLineValue(order, col){
  if(!order) return '';
  if(col==='shipped_qty') return Number(order.posted_shipped_qty||order.shipped_qty)||0;
  if(col==='unshipped_qty' || col==='first_match_second_unmatch_qty') return Number(order[col])||0;
  if(col==='tank_qty'){
    var s=getShipDbProductionSummary(order);
    return Number((s&&(s.blend_tank_qty!=null?s.blend_tank_qty:s.blend_plan_qty))||0)||0;
  }
  if(col==='prod_qty'){
    var ps=getShipDbProductionSummary(order);
    return Number((ps&&ps.production_qty)||0)||0;
  }
  if(col==='order_key') return formatShipDbOrderKeyLabel(order);
  if(col==='old_material_no') return String(order.old_material_no||pickShipDbMaterialCode(order)||'');
  if(col==='match_date') return String(order.match_date||'');
  if(col==='stage_name') return String(order.stage_name||'待匹配');
  return String(order[col]==null?'':order[col]);
}
function getShipDbSalesLineDisplayOrdersEx(orders, skipCol){
  var list=(orders||[]).slice();
  var state=shipDbState.salesOrderDrawer||{};
  var kw=String(state.orderKeyword||'').trim().toLowerCase();
  if(kw){
    list=list.filter(function(order){
      return [formatShipDbOrderKeyLabel(order), order.old_material_no, pickShipDbMaterialCode(order), order.match_date, order.stage_name, order.sales_document_no, order.order_no].some(function(val){
        return String(val||'').toLowerCase().indexOf(kw)>=0;
      });
    });
  }
  var colFilters=state.orderColFilters||{};
  list=list.filter(function(order){
    return Object.keys(colFilters).every(function(col){
      if(skipCol && col===skipCol) return true;
      return shipColFilterPass(compareShipDbSalesLineValue(order, col), colFilters[col]);
    });
  });
  var col=state.orderSortCol||'default';
  var dir=state.orderSortDir==='asc'?1:-1;
  if(col && col!=='default'){
    var numericCols={ shipped_qty:1, unshipped_qty:1, first_match_second_unmatch_qty:1, tank_qty:1, prod_qty:1 };
    list.sort(function(a,b){
      var av=compareShipDbSalesLineValue(a, col);
      var bv=compareShipDbSalesLineValue(b, col);
      var cmp=0;
      if(numericCols[col]) cmp=(Number(av)||0)-(Number(bv)||0);
      else cmp=String(av||'').localeCompare(String(bv||''), 'zh-Hans-CN', { numeric:true, sensitivity:'base' });
      return cmp*dir || String(a.order_key||'').localeCompare(String(b.order_key||''));
    });
  }
  return list;
}
function getShipDbSalesLineDisplayOrders(orders){
  return getShipDbSalesLineDisplayOrdersEx(orders, null);
}
function fmtQualityNum(v, digits){
  if(v==null || v==='') return '-';
  var n=Number(v);
  if(!isFinite(n)) return '-';
  return n.toFixed(digits==null?3:digits);
}
function resolveShipDbQualityChartMode(){
  var mode=shipDbState.qualityChartMode||'auto';
  if(mode==='auto'){
    return shipDbState.qualityCustomer ? 'productAvg' : 'batch';
  }
  return mode;
}
/** 按产品聚合平均 Δa/Δb/ΔE（选客户后看该客户各产品在环上的分布） */
function buildShipDbQualityProductAverages(rows){
  var map={};
  (rows||[]).forEach(function(r){
    if(r.ring_da==null && r.ring_db==null) return;
    var key=String(r.old_material_no||r.material_no||'未知');
    if(!map[key]){
      map[key]={
        old_material_no:key,
        customer_name:r.customer_name||r.sold_to_party||'',
        n:0, sumDa:0, sumDb:0, sumDe:0, nDe:0,
        sumGrade:0, nGrade:0, sumStr:0, nStr:0,
        salesDocs:{}, lots:{}
      };
    }
    var g=map[key];
    g.n+=1;
    g.sumDa+=Number(r.ring_da)||0;
    g.sumDb+=Number(r.ring_db)||0;
    if(r.ring_de!=null && isFinite(Number(r.ring_de))){
      g.sumDe+=Number(r.ring_de);
      g.nDe+=1;
    }
    if(r.product_grade!=null && isFinite(Number(r.product_grade))){
      g.sumGrade+=Number(r.product_grade);
      g.nGrade+=1;
    }
    if(r.strength_dilution!=null && isFinite(Number(r.strength_dilution))){
      g.sumStr+=Number(r.strength_dilution);
      g.nStr+=1;
    }
    if(r.sales_document_no) g.salesDocs[r.sales_document_no]=1;
    if(r.lot_no) g.lots[r.lot_no]=1;
  });
  return Object.keys(map).map(function(key){
    var g=map[key];
    var avgDa=g.sumDa/g.n;
    var avgDb=g.sumDb/g.n;
    var avgDe=g.nDe? (g.sumDe/g.nDe) : Math.sqrt(avgDa*avgDa+avgDb*avgDb);
    var band=null;
    var bandLabel='';
    var ade=Math.abs(avgDe);
    if(ade<=0.5){ band='excellent'; bandLabel='优 ΔE≤0.5'; }
    else if(ade<=1.0){ band='good'; bandLabel='良 0.5<ΔE≤1.0'; }
    else if(ade<=1.5){ band='fair'; bandLabel='可 1.0<ΔE≤1.5'; }
    else if(ade<=2.0){ band='watch'; bandLabel='关注 1.5<ΔE≤2.0'; }
    else { band='risk'; bandLabel='偏超 ΔE>2.0'; }
    return {
      old_material_no:g.old_material_no,
      customer_name:g.customer_name,
      batch_count:g.n,
      sales_doc_count:Object.keys(g.salesDocs).length,
      lot_count:Object.keys(g.lots).length,
      ring_da:avgDa,
      ring_db:avgDb,
      ring_de:avgDe,
      product_grade:g.nGrade? g.sumGrade/g.nGrade : null,
      strength_dilution:g.nStr? g.sumStr/g.nStr : null,
      de_band:band,
      de_band_label:bandLabel,
      _isAvg:true
    };
  }).sort(function(a,b){ return (b.batch_count||0)-(a.batch_count||0); });
}
function buildShipDbQualityToolbarHtml(filters){
  filters=filters||{};
  var tones=filters.tones||[
    {key:'dilution',label:'冲淡'},
    {key:'isodepth',label:'等深冲淡'},
    {key:'mass',label:'本色'}
  ];
  var chartMode=shipDbState.qualityChartMode||'auto';
  var resolved=resolveShipDbQualityChartMode();
  var h='';
  h+='<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:4px 16px 8px">';
  h+='<span style="font-size:11px;color:var(--text-dim)">色调工况</span>';
  tones.forEach(function(t){
    var active=(shipDbState.qualityTone||'dilution')===t.key;
    h+='<button class="btn btn-sm" style="'+(active?'background:var(--primary);color:#fff;border-color:var(--primary)':'')+'" onclick="setShipDbQualityFilter(\'tone\',\''+escapeHtml(t.key)+'\')">'+escapeHtml(t.label)+'</button>';
  });
  h+='<span style="width:1px;height:18px;background:var(--border);margin:0 4px"></span>';
  h+='<span style="font-size:11px;color:var(--text-dim)">环图</span>';
  [
    {key:'auto',label:'自动'},
    {key:'batch',label:'按批次'},
    {key:'productAvg',label:'按产品均值'}
  ].forEach(function(m){
    var active=chartMode===m.key;
    h+='<button type="button" class="btn btn-sm" data-quality-chart-mode="'+m.key+'" style="'+(active?'background:var(--primary);color:#fff;border-color:var(--primary)':'')+'" onclick="setShipDbQualityFilter(\'chartMode\',\''+m.key+'\')">'+m.label+'</button>';
  });
  h+='<span data-quality-chart-mode-hint style="font-size:11px;color:var(--text-dim)">当前：'+(resolved==='productAvg'?'产品均值点':'批次散点')+(chartMode==='auto' && shipDbState.qualityCustomer?'（已选客户→自动均值）':'')+'</span>';
  h+='</div>';
  h+='<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:0 16px 8px">';
  h+='<input id="shipDbQualityKeyword" type="text" value="'+escapeHtml(shipDbState.qualityKeyword||'')+'" onkeydown="if(event.key===\'Enter\'){setShipDbQualityFilter(\'keyword\',this.value);}" placeholder="销售单 / 客户 / 产品 / 批次" style="width:min(220px,100%);padding:7px 10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
  h+='<select onchange="setShipDbQualityFilter(\'product\',this.value)" style="padding:7px 10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px;max-width:160px">';
  h+='<option value="">全部产品</option>';
  (filters.products||[]).forEach(function(p){
    h+='<option value="'+escapeHtml(p)+'" '+(shipDbState.qualityProduct===p?'selected':'')+'>'+escapeHtml(p)+'</option>';
  });
  h+='</select>';
  h+='<select onchange="setShipDbQualityFilter(\'customer\',this.value)" style="padding:7px 10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px;max-width:220px">';
  h+='<option value="">全部客户（选后环图→产品均值）</option>';
  (filters.customers||[]).slice(0,200).forEach(function(c){
    h+='<option value="'+escapeHtml(c)+'" '+(shipDbState.qualityCustomer===c?'selected':'')+'>'+escapeHtml(c)+'</option>';
  });
  h+='</select>';
  h+='<select onchange="setShipDbQualityFilter(\'testing\',this.value)" style="padding:7px 10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px;max-width:160px">';
  h+='<option value="">全部检测体系</option>';
  (filters.testing_systems||[]).forEach(function(t){
    h+='<option value="'+escapeHtml(t)+'" '+(shipDbState.qualityTestingSystem===t?'selected':'')+'>'+escapeHtml(t)+'</option>';
  });
  h+='</select>';
  h+='<button class="btn btn-sm" onclick="(function(){var el=document.getElementById(\'shipDbQualityKeyword\');setShipDbQualityFilter(\'keyword\',el?el.value:\'\');})()">查询</button>';
  h+='<button class="btn btn-sm" onclick="shipDbState.qualityKeyword=\'\';shipDbState.qualityProduct=\'\';shipDbState.qualityCustomer=\'\';shipDbState.qualityTestingSystem=\'\';shipDbState.qualityTone=\'dilution\';shipDbState.qualityChartMode=\'auto\';shipDbState.qualityColFilters={};loadShipDbQuality(true)">清空</button>';
  h+='</div>';
  return h;
}
function qualityDeBandColor(band){
  if(band==='excellent') return 'var(--success)';
  if(band==='good') return '#65a30d';
  if(band==='fair') return 'var(--warning)';
  if(band==='watch') return '#ea580c';
  if(band==='risk') return 'var(--danger)';
  return 'var(--text-dim)';
}
function qualityStrengthRadius(strength, opts){
  opts=opts||{};
  var isAvg=!!opts.isAvg;
  var minR=isAvg?6:4;
  var maxR=isAvg?18:15;
  var s=Number(strength);
  if(!isFinite(s)) return minR;
  var lo=opts.lo;
  var hi=opts.hi;
  if(lo==null || hi==null || !(hi>lo)){
    // 颜料冲淡强度常见落在 85~115；无样本范围时用该默认
    lo=85; hi=115;
  }
  var t=(s-lo)/(hi-lo);
  t=Math.max(0, Math.min(1, t));
  return minR+t*(maxR-minR);
}
function qualityStrengthRange(rows){
  var vals=[];
  (rows||[]).forEach(function(r){
    var s=Number(r.strength_dilution);
    if(isFinite(s)) vals.push(s);
  });
  if(!vals.length) return { lo:85, hi:115, hasData:false };
  var lo=Math.min.apply(null, vals);
  var hi=Math.max.apply(null, vals);
  // 拉开一点，避免全挤在同一尺寸
  if(hi-lo<4){
    var mid=(lo+hi)/2;
    lo=mid-2; hi=mid+2;
  }
  return { lo:lo, hi:hi, hasData:true };
}
function renderShipDbQualityRingChart(){
  var canvas=document.getElementById('chartShipQualityRing');
  if(!canvas || typeof Chart==='undefined') return;
  var host=canvas.parentElement;
  var emptyEl=document.getElementById('chartShipQualityRingEmpty');
  var source=window._shipDbQualityDisplay||getShipDbDisplayQualityRows(window._shipDbQualitySource||shipDbState.qualityRows||[]);
  var mode=resolveShipDbQualityChartMode();
  var plotRows;
  var titleExtra;
  if(mode==='productAvg'){
    plotRows=buildShipDbQualityProductAverages(source);
    titleExtra='产品均值点 · 点大小=均强度';
  }else{
    plotRows=(source||[]).filter(function(r){ return r.ring_da!=null || r.ring_db!=null; }).slice(0, 600);
    titleExtra='每点=1 批次 · 点大小=强度（冲淡）';
  }
  if(emptyEl){
    emptyEl.style.display=plotRows.length?'none':'flex';
    emptyEl.textContent=plotRows.length?'':'当前筛选无可画点。请先选客户/产品，或确认 FAHUO 有 Δa*/Δb*。';
  }
  if(!plotRows.length){
    destroyChart('shipQualityRing');
    return;
  }
  var strengthRange=qualityStrengthRange(plotRows);
  var palette=['#2563eb','#dc2626','#059669','#d97706','#7c3aed','#0891b2','#be185d','#94a3b8','#65a30d','#ea580c'];
  var datasets;
  if(mode==='productAvg'){
    datasets=[{
      label:(shipDbState.qualityCustomer||'全部客户')+' · 产品均值',
      data:plotRows.map(function(r){
        return {
          x: Number(r.ring_da)||0,
          y: Number(r.ring_db)||0,
          r: qualityStrengthRadius(r.strength_dilution, { isAvg:true, lo:strengthRange.lo, hi:strengthRange.hi }),
          _meta:r
        };
      }),
      backgroundColor:plotRows.map(function(_, idx){ return palette[idx%palette.length]+'cc'; }),
      borderColor:plotRows.map(function(_, idx){ return palette[idx%palette.length]; }),
      borderWidth:1
    }];
  }else{
    var byProduct={};
    plotRows.forEach(function(r){
      var key=String(r.old_material_no||r.material_no||'未知');
      if(!byProduct[key]) byProduct[key]=[];
      byProduct[key].push(r);
    });
    datasets=Object.keys(byProduct).slice(0,14).map(function(key, idx){
      return {
        label:key,
        data:byProduct[key].map(function(r){
          return {
            x: Number(r.ring_da)||0,
            y: Number(r.ring_db)||0,
            r: qualityStrengthRadius(r.strength_dilution, { isAvg:false, lo:strengthRange.lo, hi:strengthRange.hi }),
            _meta:r
          };
        }),
        backgroundColor:palette[idx%palette.length]+'cc',
        borderColor:palette[idx%palette.length],
        borderWidth:1
      };
    });
  }
  var toneLabel=shipDbState.qualityToneLabel||'冲淡';
  var textDim=getComputedStyle(document.body).getPropertyValue('--text-dim').trim()||'#94a3b8';
  var borderCol=getComputedStyle(document.body).getPropertyValue('--border').trim()||'rgba(148,163,184,0.25)';
  var sizeLegend=strengthRange.hasData
    ? ('强度 '+fmtQualityNum(strengthRange.lo,1)+'→小 · '+fmtQualityNum(strengthRange.hi,1)+'→大')
    : '无强度数据时点大小固定';
  destroyChart('shipQualityRing');
  if(host){
    host.style.position='relative';
    host.style.minHeight='480px';
    host.style.height='min(56vh, 560px)';
  }
  // 缩放时阻止页面跟着滚到顶部
  if(host && !host._qualityWheelBound){
    host._qualityWheelBound=true;
    host.addEventListener('wheel', function(e){
      e.preventDefault();
    }, { passive:false });
  }
  var sizeHintEl=document.getElementById('chartShipQualityRingSizeHint');
  if(sizeHintEl) sizeHintEl.textContent=sizeLegend;
  charts.shipQualityRing=new Chart(canvas,{
    type:'bubble',
    data:{ datasets:datasets },
    options:{
      responsive:true,
      maintainAspectRatio:false,
      animation:false,
      layout:{ padding:{ top:28, right:8, bottom:4, left:4 } },
      plugins:{
        legend:{
          position:'bottom',
          labels:{ boxWidth:10, font:{ size:10 }, color:textDim }
        },
        title:{
          display:true,
          text:'CIELAB 色差环 · '+toneLabel+' · '+titleExtra,
          color:textDim,
          font:{ size:12 }
        },
        subtitle:{
          display:true,
          text:'位置=Δa*/Δb*（离圆心≈色差）· 颜色=产品 · '+sizeLegend,
          color:textDim,
          font:{ size:10 },
          padding:{ bottom:4 }
        },
        tooltip:{
          callbacks:{
            label:function(ctx){
              var m=(ctx.raw&&ctx.raw._meta)||{};
              if(m._isAvg || m.batch_count!=null){
                return [
                  '产品 '+(m.old_material_no||'-'),
                  '客户 '+(m.customer_name||shipDbState.qualityCustomer||'-'),
                  '均强度 '+fmtQualityNum(m.strength_dilution,2)+' · 均等级 '+fmtQualityNum(m.product_grade,1),
                  '均值 Δa* '+fmtQualityNum(m.ring_da)+'  Δb* '+fmtQualityNum(m.ring_db)+'  ΔE* '+fmtQualityNum(m.ring_de),
                  '批次数 '+(m.batch_count||0)+' · 销售单 '+(m.sales_doc_count||0)+' · 唯一批次 '+(m.lot_count||0),
                  (m.de_band_label||'')
                ];
              }
              return [
                (m.old_material_no||ctx.dataset.label)+' / '+(m.sales_document_no||'-'),
                '客户 '+(m.customer_name||m.sold_to_party||'-'),
                '强度 '+fmtQualityNum(m.strength_dilution,2)+' · 等级 '+fmtQualityNum(m.product_grade,1),
                '批次 '+(m.lot_no||'-')+' · '+(m.ring_tone_label||m.ring_metric_source||'')+(m.ring_fallback?'（回退）':''),
                'Δa* '+fmtQualityNum(m.ring_da)+'  Δb* '+fmtQualityNum(m.ring_db)+'  ΔE* '+fmtQualityNum(m.ring_de),
                (m.de_band_label||'')
              ];
            }
          }
        },
        zoom:{
          limits:{
            x:{ min:-8, max:8, minRange:0.2 },
            y:{ min:-8, max:8, minRange:0.2 }
          },
          pan:{
            enabled:true,
            mode:'xy',
            modifierKey:null
          },
          zoom:{
            wheel:{ enabled:true, speed:0.12 },
            pinch:{ enabled:true },
            mode:'xy',
            drag:{
              enabled:false
            }
          }
        }
      },
      scales:{
        x:{
          type:'linear',
          title:{ display:true, text:'Δa*（绿 ← → 红）', color:textDim, font:{ size:11 } },
          ticks:{ color:textDim },
          grid:{ color:borderCol },
          border:{ color:borderCol }
        },
        y:{
          type:'linear',
          title:{ display:true, text:'Δb*（蓝 ← → 黄）', color:textDim, font:{ size:11 } },
          ticks:{ color:textDim },
          grid:{ color:borderCol },
          border:{ color:borderCol }
        }
      }
    },
    plugins:[{
      id:'deRings',
      afterDraw:function(chart){
        var xScale=chart.scales.x, yScale=chart.scales.y;
        if(!xScale || !yScale) return;
        var ctx=chart.ctx;
        var originX=xScale.getPixelForValue(0);
        var originY=yScale.getPixelForValue(0);
        if(!isFinite(originX) || !isFinite(originY)) return;
        var radii=[0.5, 1.0, 1.5, 2.0];
        var colors=['rgba(34,197,94,0.55)','rgba(132,204,22,0.50)','rgba(234,179,8,0.50)','rgba(239,68,68,0.45)'];
        radii.forEach(function(de, i){
          var px=Math.abs(xScale.getPixelForValue(de)-originX);
          var py=Math.abs(yScale.getPixelForValue(de)-originY);
          var r=Math.sqrt((px*px+py*py)/2);
          if(!isFinite(r) || r<2) return;
          ctx.save();
          ctx.beginPath();
          ctx.strokeStyle=colors[i];
          ctx.setLineDash([4,3]);
          ctx.lineWidth=1;
          ctx.arc(originX, originY, r, 0, Math.PI*2);
          ctx.stroke();
          ctx.fillStyle=colors[i];
          ctx.font='10px sans-serif';
          ctx.fillText('ΔE≈'+de, originX+r*0.71, originY-r*0.71);
          ctx.restore();
        });
        ctx.save();
        ctx.strokeStyle='rgba(148,163,184,0.45)';
        ctx.beginPath();
        ctx.moveTo(xScale.left, originY); ctx.lineTo(xScale.right, originY);
        ctx.moveTo(originX, yScale.top); ctx.lineTo(originX, yScale.bottom);
        ctx.stroke();
        ctx.restore();
      }
    }]
  });
  requestAnimationFrame(function(){
    if(charts.shipQualityRing) charts.shipQualityRing.resize();
  });
}
function shipDbOtdLimitDays(channelType, channelName){
  var type=String(channelType||'');
  if(!type){
    type=String(channelName||'').indexOf('外贸')>=0?'外贸':'内贸';
  }
  return type==='外贸'?45:30;
}
function shipDbComputeOtdMeta(createdDate, endDate, channelType, channelName, opts){
  opts=opts||{};
  var created=String(createdDate||'').trim().slice(0,10);
  var end=String(endDate||'').trim().slice(0,10);
  var limit=shipDbOtdLimitDays(channelType, channelName);
  var age=shipDbDaysBetween(end||formatIsoDate(new Date()), created);
  if(!created || age==null){
    return { status:'unknown', label:'缺创建日', color:'var(--text-dim)', ageDays:null, limitDays:limit, onTime:null };
  }
  var shipped=!!opts.shipped;
  var onTime=age<=limit;
  if(shipped){
    return {
      status:onTime?'otd_ok':'otd_late_ship',
      label:onTime?'OTD达成':'超时发货',
      color:onTime?'var(--success)':'var(--danger)',
      ageDays:age,
      limitDays:limit,
      onTime:onTime
    };
  }
  return {
    status:onTime?'otd_in_window':'otd_overdue',
    label:onTime?'窗口内':'OTD超时',
    color:onTime?'var(--primary)':'var(--danger)',
    ageDays:age,
    limitDays:limit,
    onTime:onTime
  };
}
function resolveShipDbOrderCreatedDate(order, link){
  var created=String((order&&order.order_created_date)||(link&&link.summary&&link.summary.order_created_date)||'').trim().slice(0,10);
  if(created) return created;
  var snaps=(order&&order.snapshots)||[];
  for(var i=0;i<snaps.length;i++){
    created=String((snaps[i]&&snaps[i].order_created_date)||'').trim().slice(0,10);
    if(created) return created;
  }
  return '';
}
function ensureShipDbLifecycleOrderCreate(link, order){
  if(!link) return link;
  var created=resolveShipDbOrderCreatedDate(order, link);
  if(!created) return link;
  if(!link.summary) link.summary={};
  link.summary.order_created_date=created;
  var qty=Number(order&&(order.sales_order_qty||order.matched_unshipped_qty||order.unshipped_qty))||0;
  var createEv={
    key:'order_create',
    label:'销售订单创建',
    date:created,
    qty:qty>0?qty:null,
    detail:'船样「订单创建日期」· OTD 起点'
  };
  var lives=link.batch_lifecycles||[];
  if(!lives.length){
    link.batch_lifecycles=[{
      blend_order_no:'',
      blend_batch_no:'',
      old_material_no:(order&&(order.old_material_no||pickShipDbMaterialCode(order)))||'',
      tank_qty:qty,
      events:[createEv],
      spans:[],
      cycles:{ create_to_occupy_days:null, create_to_inbound_days:null, create_to_outcome_days:null },
      match_check:{ status:'-', linked:false, note:'仅展示订单创建起点' },
      occupy_path:[],
      notes:['暂无拼混/产量批号链路，先展示销售订单创建']
    }];
    return link;
  }
  lives.forEach(function(life){
    var events=(life.events||[]).slice();
    var hasCreate=events.some(function(ev){ return ev&&ev.key==='order_create'; });
    if(!hasCreate){
      events.push(createEv);
      events.sort(function(a,b){
        var da=String(a.date||'9999');
        var db=String(b.date||'9999');
        if(da!==db) return da<db?-1:1;
        var rank={ order_create:5, sap_inbound:10, blend:20, occupy_blend_plan:30, occupy_stock:38, occupy_finished:40, shipped:50, released:55 };
        return (rank[a.key]||99)-(rank[b.key]||99);
      });
      life.events=events;
      var spans=[];
      for(var i=1;i<events.length;i++){
        spans.push({
          from_key:events[i-1].key,
          to_key:events[i].key,
          days:shipDbDaysBetween(events[i].date, events[i-1].date)
        });
      }
      life.spans=spans;
    }
    if(!life.cycles) life.cycles={};
    var occupyEv=events.filter(function(ev){
      return ev&&(ev.key==='occupy_stock'||ev.key==='occupy_finished'||ev.key==='occupy_blend_plan'||ev.key==='matched_to_order');
    })[0];
    var inboundEv=events.filter(function(ev){ return ev&&ev.key==='sap_inbound'; })[0];
    var outcomeEv=events.filter(function(ev){ return ev&&(ev.key==='shipped'||ev.key==='released'); })[0];
    if(life.cycles.create_to_occupy_days==null && occupyEv){
      life.cycles.create_to_occupy_days=shipDbDaysBetween(occupyEv.date, created);
    }
    if(life.cycles.create_to_inbound_days==null && inboundEv){
      life.cycles.create_to_inbound_days=shipDbDaysBetween(inboundEv.date, created);
    }
    if(life.cycles.create_to_outcome_days==null && outcomeEv){
      life.cycles.create_to_outcome_days=shipDbDaysBetween(outcomeEv.date, created);
    }
  });
  return link;
}
function buildShipDbBatchLifecycleHtml(link){
  var lifecycles=(link&&link.batch_lifecycles)||[];
  var lifeSum=(link&&link.summary&&link.summary.lifecycle_summary)||{};
  if(!lifecycles.length){
    return '<div style="margin-top:12px;padding:10px;border:1px dashed var(--border);border-radius:8px;font-size:12px;color:var(--text-dim)">暂无批号级对照。纯「占用成品库」也可能没有拼混单；会用历史快照批号/批次回查 CHANLIANG。若仍空白，多半是产量报表未写入该批，或船样自始至终没有批号。</div>';
  }
  var h='';
  h+='<div style="margin-top:12px;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:12px">';
  h+='<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;margin-bottom:8px">';
  h+='<div><div style="font-weight:700;font-size:13px">生产跟踪时间轴：销售订单创建 → 入库 ↔ 粉碎 · 占用 · 发货/释放</div>';
  h+='<div style="font-size:11px;color:var(--text-dim);margin-top:2px">左侧从船样「订单创建日期」起算，再看产量入库与拼混粉碎是否对上，然后占用与发货/释放。</div></div>';
  h+='</div>';
  var axisCreated=String((link.summary&&link.summary.order_created_date)||'').trim().slice(0,10);
  if(axisCreated){
    h+='<div style="font-size:11px;color:var(--text-dim);margin:-2px 0 10px">本单创建日期 <strong style="color:var(--accent,#06B6D4)">'+escapeHtml(axisCreated)+'</strong>；轴上第一节点应为「销售订单创建」，与入库之间的天数即创建→生产等待。</div>';
  }
  h+='<div style="display:grid;grid-template-columns:repeat(4,minmax(100px,1fr));gap:8px;margin-bottom:10px">';
  h+='<div style="background:var(--bg-lighter);border:1px solid var(--border);border-radius:8px;padding:8px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">入库↔粉碎 匹配</div><div style="font-weight:700;color:var(--success)">'+(lifeSum.qty_matched_count!=null?lifeSum.qty_matched_count:0)+'</div></div>';
  h+='<div style="background:var(--bg-lighter);border:1px solid var(--border);border-radius:8px;padding:8px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">数量偏差</div><div style="font-weight:700;color:var(--warning)">'+(lifeSum.qty_gap_count!=null?lifeSum.qty_gap_count:0)+'</div></div>';
  h+='<div style="background:var(--bg-lighter);border:1px solid var(--border);border-radius:8px;padding:8px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">已发货</div><div style="font-weight:700;color:var(--success)">'+(lifeSum.shipped_count!=null?lifeSum.shipped_count:0)+'</div></div>';
  h+='<div style="background:var(--bg-lighter);border:1px solid var(--border);border-radius:8px;padding:8px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">释放重匹配</div><div style="font-weight:700;color:var(--purple, #a78bfa)">'+(lifeSum.released_count!=null?lifeSum.released_count:0)+'</div></div>';
  h+='</div>';
  lifecycles.slice(0,8).forEach(function(life, idx){
    var cycles=life.cycles||{};
    var check=life.match_check||{};
    var checkColor=check.qty_ok?'var(--success)':(check.linked?'var(--warning)':'var(--text-dim)');
    h+='<div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:'+(idx===Math.min(lifecycles.length,8)-1?'0':'8px')+';background:var(--bg-lighter)">';
    h+='<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;margin-bottom:6px">';
    h+='<div style="font-size:12px;font-weight:600">';
    h+=escapeHtml(life.old_material_no||'-');
    if(life.blend_batch_no) h+=' · 拼混批 '+escapeHtml(life.blend_batch_no);
    if(life.blend_order_no) h+=' · 拼混单 '+escapeHtml(life.blend_order_no);
    h+=' <span style="font-weight:400;color:var(--text-dim)">单罐 '+fmt(life.tank_qty,1)+' kg</span>';
    h+='</div>';
    h+='<div style="display:flex;gap:6px;flex-wrap:wrap;font-size:11px">';
    h+='<span style="padding:2px 8px;border-radius:999px;background:rgba(255,255,255,0.04);border:1px solid var(--border);color:'+checkColor+'">入库↔粉碎：'+escapeHtml(check.status||'-')+'</span>';
    if((life.occupy_path||[]).length){
      h+='<span style="padding:2px 8px;border-radius:999px;background:rgba(255,255,255,0.04);border:1px solid var(--border);color:var(--primary)">占用：'+escapeHtml((life.occupy_path||[]).join(' / '))+'</span>';
    }
    if(life.outcome==='shipped'){
      h+='<span style="padding:2px 8px;border-radius:999px;background:var(--success-bg);color:var(--success)">已发货</span>';
    }else if(life.outcome==='released'){
      h+='<span style="padding:2px 8px;border-radius:999px;background:var(--purple-bg,#2a2040);color:var(--purple,#a78bfa)">释放重匹配</span>';
    }
    h+='</div></div>';
    if(check.note){
      h+='<div style="font-size:11px;color:'+checkColor+';margin-bottom:6px">对照：入库 '+fmt(life.inbound_qty,1)+' kg vs 粉碎 '+fmt(life.tank_qty,1)+' kg · '+escapeHtml(check.note)+'</div>';
    }
    if((life.notes||life.warnings||[]).length && !(check.note && (life.notes||life.warnings||[]).indexOf(check.note)>=0)){
      h+='<div style="font-size:11px;color:var(--text-dim);margin-bottom:6px">'+escapeHtml((life.notes||life.warnings||[]).join('；'))+'</div>';
    }
    h+='<div style="display:flex;gap:0;overflow-x:auto;padding:8px 0 4px">';
    (life.events||[]).forEach(function(ev, eidx){
      var color='var(--text-dim)';
      if(ev.key==='order_create') color='var(--accent,#06B6D4)';
      else if(ev.key==='sap_inbound'||ev.key==='shipped'||ev.key==='primary_finished_wait_ship') color='var(--success)';
      else if(ev.key==='released') color='var(--purple,#a78bfa)';
      else if(ev.key==='occupy_finished'||ev.key==='occupy_stock') color='var(--primary)';
      else if(ev.key==='occupy_blend_plan') color='#5b8def';
      else if(ev.key==='primary_gap'||ev.key==='primary_pending'||ev.key==='blend'||ev.key==='blend_start'||ev.key==='blend_finish') color='var(--warning)';
      h+='<div style="min-width:140px;max-width:180px;flex:1">';
      h+='<div style="display:flex;align-items:center;gap:0;margin-bottom:6px">';
      h+='<div style="width:12px;height:12px;border-radius:50%;background:'+color+';flex-shrink:0"></div>';
      if(eidx<(life.events||[]).length-1){
        var spanDays=null;
        (life.spans||[]).forEach(function(sp){ if(sp.from_key===ev.key) spanDays=sp.days; });
        h+='<div style="flex:1;height:2px;background:var(--border);position:relative">';
        if(spanDays!=null){
          h+='<div style="position:absolute;top:-12px;left:50%;transform:translateX(-50%);font-size:10px;color:var(--text-dim);white-space:nowrap">'+spanDays+'天</div>';
        }
        h+='</div>';
      }
      h+='</div>';
      h+='<div style="font-size:11px;font-weight:600;color:'+color+'">'+escapeHtml(ev.label||'-')+'</div>';
      h+='<div style="font-size:12px;font-weight:700;margin:2px 0">'+escapeHtml(ev.date||'-')+'</div>';
      if(ev.qty!=null && Number(ev.qty)>0) h+='<div style="font-size:10px;color:var(--text-dim)">'+fmt(ev.qty,1)+' kg</div>';
      if(ev.detail) h+='<div style="font-size:10px;color:var(--text-muted);margin-top:2px">'+escapeHtml(ev.detail)+'</div>';
      h+='</div>';
    });
    h+='</div>';
    h+='<div style="display:flex;gap:10px;flex-wrap:wrap;font-size:11px;color:var(--text-dim);margin-top:6px">';
    if(cycles.create_to_inbound_days!=null){
      if(cycles.create_to_inbound_days<0){
        h+='<span>入库早于创建：<strong style="color:var(--warning)">'+Math.abs(cycles.create_to_inbound_days)+' 天</strong>（先入库存，后挂销售单）</span>';
      }else{
        h+='<span>创建→入库：<strong style="color:var(--text)">'+cycles.create_to_inbound_days+' 天</strong></span>';
      }
    }
    if(cycles.create_to_occupy_days!=null){
      h+='<span>创建→占用：<strong style="color:var(--text)">'+cycles.create_to_occupy_days+' 天</strong></span>';
    }
    if(cycles.create_to_outcome_days!=null){
      h+='<span>创建→发货/释放：<strong style="color:var(--text)">'+cycles.create_to_outcome_days+' 天</strong></span>';
    }
    if(cycles.inbound_to_blend_days!=null){
      h+='<span>入库↔粉碎间隔：<strong style="color:var(--text)">'+cycles.inbound_to_blend_days+' 天</strong></span>';
    }
    if(cycles.blend_to_occupy_days!=null || cycles.inbound_to_occupy_days!=null){
      h+='<span>到占用：<strong style="color:var(--text)">'+(cycles.blend_to_occupy_days!=null?cycles.blend_to_occupy_days:(cycles.inbound_to_occupy_days!=null?cycles.inbound_to_occupy_days:'-'))+' 天</strong></span>';
    }
    if(cycles.occupy_to_outcome_days!=null){
      h+='<span>占用→发货/释放：<strong style="color:var(--text)">'+cycles.occupy_to_outcome_days+' 天</strong></span>';
    }
    h+='</div></div>';
  });
  if(lifecycles.length>8){
    h+='<div style="font-size:11px;color:var(--text-dim);margin-top:6px">另有 '+(lifecycles.length-8)+' 条批号链路未展开</div>';
  }
  h+='</div>';
  return h;
}
function buildShipDbProductionLinkHtml(link, order, opts){
  opts=opts||{};
  link=ensureShipDbLifecycleOrderCreate(link, order);
  if(!link || !link.summary){
    return '<div style="margin-top:14px;padding:12px;border:1px dashed var(--border);border-radius:8px;font-size:12px;color:var(--text-dim)">尚未同步拼混/产量数据。可在船样页点击「同步拼混/产量」。</div>';
  }
  var summary=link.summary||{};
  var blends=link.blends||[];
  var production=link.production||[];
  if(!summary.data_ready && !summary.has_blend_link && !summary.has_production_link){
    return '<div style="margin-top:14px;padding:12px;border:1px dashed var(--border);border-radius:8px;font-size:12px;color:var(--text-dim)">尚未同步拼混/产量数据。可在船样页点击「同步拼混/产量」。</div>';
  }
  var created=resolveShipDbOrderCreatedDate(order, link)||String(summary.order_created_date||'').trim().slice(0,10);
  var channelName=String((order&&order.distribution_channel_name)||'').trim();
  var channelType=channelName.indexOf('外贸')>=0?'外贸':'内贸';
  var otdMeta=created ? shipDbComputeOtdMeta(created, '', channelType, channelName, { shipped:false }) : null;
  var h='';
  h+='<div style="margin-top:14px;background:var(--bg-lighter);border:1px solid var(--border);border-radius:8px;padding:12px">';
  h+='<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">';
  h+='<div style="font-weight:700;font-size:13px">生产跟踪：订单创建 → 入库↔粉碎 · 占用与发货</div>';
  h+='<div style="font-size:11px;color:var(--text-dim)">关联路径：'+escapeHtml(summary.link_path||'none')+'</div>';
  h+='</div>';
  if(otdMeta){
    h+='<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:10px;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface)">';
    h+='<span style="font-size:11px;color:var(--text-dim)">OTD 起点</span><strong style="font-size:12px">'+escapeHtml(created)+'</strong>';
    h+='<span style="font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(255,255,255,0.04);border:1px solid var(--border);color:'+(otdMeta.color||'var(--text)')+'">'+escapeHtml(otdMeta.label)+(otdMeta.ageDays!=null?(' · '+otdMeta.ageDays+'/'+otdMeta.limitDays+'天'):'')+'</span>';
    h+='<span style="font-size:11px;color:var(--text-dim)">规则：'+(channelType==='外贸'?'外贸45天':'内贸30天')+'（从创建日起算；整体OTD见「04 销售订单跟踪」KPI）</span>';
    h+='</div>';
  }
  h+='<div style="display:grid;grid-template-columns:repeat(4,minmax(110px,1fr));gap:8px;margin-bottom:10px">';
  h+='<div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:8px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">订单需求</div><div style="font-weight:700">'+fmt(summary.demand_qty,1)+' kg</div></div>';
  h+='<div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:8px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">挂接单罐合计</div><div style="font-weight:700;color:var(--primary)">'+fmt(summary.blend_tank_qty!=null?summary.blend_tank_qty:summary.blend_plan_qty,1)+' kg</div></div>';
  h+='<div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:8px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">已产数量</div><div style="font-weight:700;color:var(--success)">'+fmt(summary.production_qty,1)+' kg</div></div>';
  h+='<div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:8px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">一次缺口</div><div style="font-weight:700;color:var(--warning)">'+fmt(summary.first_gap_qty,1)+' kg</div></div>';
  h+='</div>';
  if(summary.blend_campaign_plan_qty!=null && Number(summary.blend_campaign_plan_qty)>0){
    h+='<div style="font-size:11px;color:var(--text-dim);margin-bottom:6px">整票拼混目标（总计划量去重）'+fmt(summary.blend_campaign_plan_qty,1)+' kg；对照已产用单罐合计，避免把总计划量按罐数翻倍。</div>';
  }
  if(summary.qty_gap_plan_vs_prod!=null && Number(summary.qty_gap_plan_vs_prod)>1){
    h+='<div style="font-size:12px;color:var(--danger);margin-bottom:8px">挂接单罐比已产多 '+fmt(summary.qty_gap_plan_vs_prod,1)+' kg，建议核对 PINHUN 单罐与 CHANLIANG 过账。</div>';
  }
  if(!summary.has_blend_link && !summary.has_production_link && !(link.batch_lifecycles||[]).length){
    h+='<div style="font-size:12px;color:var(--text-dim)">当前订单未命中拼混单或产量记录。';
    if(summary.identity_from_history){
      h+='已用历史快照批号回查，仍无结果。';
    }else{
      h+='可能无拼混单号/批号，或最后一天消失后关键键为空，或批次尚未写入 CHANLIANG。';
    }
    h+='</div>';
    h+='</div>';
    if(!opts.omitLifecycle) h+=buildShipDbBatchLifecycleHtml(link);
    return h;
  }
  if(blends.length){
    h+='<div style="font-size:12px;font-weight:600;margin:4px 0 6px">拼混单（PINHUN）</div>';
    h+='<div class="table-wrap" style="margin-bottom:10px"><table><thead><tr><th>拼混单号</th><th>旧物料</th><th>批号</th><th>生产订单</th><th>单罐</th><th>总计划</th><th>占用</th><th>剩余</th><th>工段</th></tr></thead><tbody>';
    blends.forEach(function(row){
      h+='<tr>';
      h+='<td>'+escapeHtml(row.blend_order_no||'-')+'</td>';
      h+='<td>'+escapeHtml(row.old_material_no||'-')+'</td>';
      h+='<td>'+escapeHtml(row.batch_no||'-')+'</td>';
      h+='<td>'+escapeHtml(row.prod_order_no||'-')+'</td>';
      h+='<td class="num">'+fmt(row.tank_qty,1)+'</td>';
      h+='<td class="num">'+fmt(row.plan_qty,1)+'</td>';
      h+='<td class="num">'+fmt(row.occupied_qty,1)+'</td>';
      h+='<td class="num">'+fmt(row.remaining_qty,1)+'</td>';
      h+='<td>'+escapeHtml(row.workshop||'-')+'</td>';
      h+='</tr>';
    });
    h+='</tbody></table></div>';
  }
  if(production.length){
    h+='<div style="font-size:12px;font-weight:600;margin:4px 0 6px">近期产量（CHANLIANG）</div>';
    h+='<div class="table-wrap"><table><thead><tr><th>过账日期</th><th>旧物料</th><th>批号</th><th>数量</th><th>生产订单</th><th>工段</th><th>库位</th></tr></thead><tbody>';
    production.slice(0,12).forEach(function(row){
      h+='<tr>';
      h+='<td>'+escapeHtml(row.posting_date||'-')+'</td>';
      h+='<td>'+escapeHtml(row.old_material_no||'-')+'</td>';
      h+='<td>'+escapeHtml(row.batch_no||'-')+'</td>';
      h+='<td class="num">'+fmt(row.qty,1)+'</td>';
      h+='<td>'+escapeHtml(row.prod_order_no||'-')+'</td>';
      h+='<td>'+escapeHtml(row.workshop||'-')+'</td>';
      h+='<td>'+escapeHtml(row.warehouse||'-')+'</td>';
      h+='</tr>';
    });
    h+='</tbody></table></div>';
    if(production.length>12){
      h+='<div style="font-size:11px;color:var(--text-dim);margin-top:6px">另有 '+(production.length-12)+' 条产量记录未展开</div>';
    }
  }else if(summary.has_blend_link){
    h+='<div style="font-size:12px;color:var(--warning)">已关联拼混单，但尚未查到对应 CHANLIANG 产量。</div>';
  }
  h+='</div>';
  if(!opts.omitLifecycle) h+=buildShipDbBatchLifecycleHtml(link);
  else h+='<div style="font-size:11px;color:var(--text-dim);margin-top:8px">生产批号轴已并入上方「全程时间轴」；此处仅保留拼混/产量明细表。</div>';
  return h;
}
async function analyzeShipDbSnapshots(){
  if(isShipDbOfflineMode()){
    alert('当前是导出离线版，不支持重新运行变化分析。');
    return;
  }
  if(shipDbState.loadingAnalysis) return;
  if(!shipDbState.compareFrom || !shipDbState.compareTo){
    alert('请选择对比的起始日期和结束日期');
    return;
  }
  shipDbState.loadingAnalysis=true;
  shipDbState.error='';
  rerenderShipSampleIfActive();
  try{
    var data=await shipApiRequest('/api/ship/analyze', {
      method:'POST',
      headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({ from_date:shipDbState.compareFrom, to_date:shipDbState.compareTo })
    });
    shipDbState.analysisSummary=data.result||null;
    shipDbState.analysisCsv=data.csv_content||'';
    shipDbState.analysisRows=parseShipDbAnalysisRows(shipDbState.analysisCsv);
  }catch(e){
    shipDbState.error=e.message;
    alert('变化分析失败: '+e.message);
  }finally{
    shipDbState.loadingAnalysis=false;
    rerenderShipSampleIfActive();
  }
}
function showShipDbOrderDrawer(idx){
  var orders=window._shipDbFilteredOrders||[];
  var order=orders[idx];
  if(!order) return;
  var locations=parseShipDbJsonArray(order.inventory_locations);
  var blends=parseShipDbJsonArray(order.blend_order_nos);
  var batchNos=parseShipDbJsonArray(order.batch_nos);
  var lotNos=parseShipDbJsonArray(order.lot_nos);
  var customerName=getShipDbCustomerName(order);
  var routeMeta=shipDbRouteMeta(order.fulfillment_route_key, order.fulfillment_route_label);
  var readyAgeText=formatShipDbReadyAge(order);
  var cycleText=(Number(order.shipping_cycle_limit_days)||0)>0 ? String(order.shipping_channel_type||'-')+' '+String(order.shipping_cycle_limit_days)+' 天' : '-';
  var overdueText=(Number(order.is_shipping_overdue)||0) ? '是' : '否';
  var salesDoc=String(order.sales_document_no||'').trim();
  var siblingCount=(shipDbState.allOrders||[]).filter(function(o){
    return String(o.sales_document_no||'').trim()===salesDoc && salesDoc;
  }).length;
  if(!siblingCount) siblingCount=1;
  var h='';
  h+=buildShipDbSalesSummaryKpiHtml({
    cols:4,
    items:[
      { label:'销售订单量', value:fmt(shipDbResolveLineSalesQty(order),1)+' kg' },
      { label:'本销售单匹配行', value:String(siblingCount)+' 行', color:'var(--primary)', sub:salesDoc||'-' },
      { label:'已匹配未发货', value:fmt(order.matched_unshipped_qty,1)+' kg', color:'var(--primary)' },
      { label:'未发货总量', value:fmt(order.unshipped_qty,1)+' kg' }
    ]
  });
  h+='<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;gap:12px;flex-wrap:wrap">';
  h+='<div style="font-size:13px;color:var(--text-dim)">旧物料号 '+escapeHtml(order.old_material_no||pickShipDbMaterialCode(order)||'-')+(order.material_no?(' &nbsp;|&nbsp; 物料编号 '+escapeHtml(order.material_no)):'')+' &nbsp;|&nbsp; '+escapeHtml(order.material_desc||'-')+'</div>';
  h+='<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;align-items:flex-start">'+shipDbRouteBadge(routeMeta.key, routeMeta.label)+buildShipDbStageConfirmControlsHtml(order, { compact:false, align:'right' })+'</div>';
  h+='</div>';
  h+='<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px 16px;font-size:13px">';
  h+='<div><span style="color:var(--text-dim)">订单主线</span><br><strong title="'+escapeHtml(formatShipDbOrderKeyTitle(order))+'">'+escapeHtml(formatShipDbOrderKeyLabel(order))+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">售达方</span><br><strong>'+escapeHtml(order.sold_to_party||'-')+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">客户名称</span><br><strong>'+escapeHtml(customerName||'-')+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">渠道</span><br><strong>'+escapeHtml(order.distribution_channel_name||'-')+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">产品大类</span><br><strong>'+escapeHtml(order.product_category||'-')+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">产品系列</span><br><strong>'+escapeHtml(order.product_series||'-')+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">销售凭证号</span><br><strong>'+escapeHtml(order.sales_document_no||'-')+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">订单号</span><br><strong>'+escapeHtml(order.order_no||'-')+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">匹配日期</span><br><strong>'+escapeHtml(order.match_date||'-')+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">订单创建日期</span><br><strong>'+escapeHtml(order.order_created_date||'-')+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">销售订单量</span><br><strong>'+fmt(order.sales_order_qty,1)+' kg</strong></div>';
  h+='<div><span style="color:var(--text-dim)">已匹配未发货</span><br><strong style="color:var(--primary)">'+fmt(order.matched_unshipped_qty,1)+' kg</strong></div>';
  h+='<div><span style="color:var(--text-dim)" title="一次匹配到成品→等发货；一次匹配到拼混计划→待二次">一次匹配待跟进</span><br><strong style="color:var(--warning)">'+fmt(order.first_match_second_unmatch_qty,1)+' kg</strong></div>';
  h+='<div><span style="color:var(--text-dim)">二次占用数量</span><br><strong style="color:var(--purple)">'+fmt(order.second_reserved_qty,1)+' kg</strong></div>';
  h+='<div><span style="color:var(--text-dim)">成品未发货</span><br><strong style="color:var(--success)">'+fmt(order.finished_unshipped_qty,1)+' kg</strong></div>';
  h+='<div><span style="color:var(--text-dim)">未发货总量</span><br><strong>'+fmt(order.unshipped_qty,1)+' kg</strong></div>';
  h+='<div><span style="color:var(--text-dim)">可发数量</span><br><strong>'+fmt(order.ready_to_ship_qty,1)+' kg</strong></div>';
  h+='<div><span style="color:var(--text-dim)">发货账龄</span><br><strong>'+(escapeHtml(readyAgeText))+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">账龄依据</span><br><strong>'+escapeHtml(order.age_basis||'-')+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">超期口径</span><br><strong>'+escapeHtml(cycleText)+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">是否超期</span><br><strong style="color:'+(Number(order.is_shipping_overdue)||0 ? 'var(--danger)' : 'var(--text)')+'">'+escapeHtml(overdueText)+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">区域</span><br><strong>'+escapeHtml(order.sales_region_name||'-')+'</strong></div>';
  h+='</div>';
  if(order.disappearance_verification || isShipDbStageConfirmable(order.stage_name, order) || getShipDbStageConfirm(order)){
    var verify=order.disappearance_verification||null;
    h+='<div style="margin-top:14px;background:var(--bg-lighter);border:1px solid var(--border);border-radius:8px;padding:12px;font-size:12px">';
    if(verify){
      h+='<div style="font-weight:700;margin-bottom:6px">消失订单出处：'+escapeHtml(verify.verdict||'-')+'</div>';
      h+='<div style="color:var(--text-dim);line-height:1.6;margin-bottom:10px">';
      if(verify.disposition||verify.auto_stage){
        h+='自动判定：'+escapeHtml(verify.auto_stage||'-')+'（'+escapeHtml(verify.disposition||'-')+'）';
        if(verify.match_mode) h+=' · 匹配方式 '+escapeHtml(verify.match_mode);
        h+='<br>';
      }
      h+='销售订单文件：'+escapeHtml(verify.sales_file_name||'-')+'，命中 '+escapeHtml(String(verify.sales_match_count||0))+' 行';
      if(verify.sales_order_lines&&verify.sales_order_lines.length) h+='，订单行 '+escapeHtml(verify.sales_order_lines.join(' / '));
      if(verify.inferred_sales_lines&&verify.inferred_sales_lines.length) h+='，推断订单行 '+escapeHtml(verify.inferred_sales_lines.join(' / '));
      h+='<br>交货单文件：'+escapeHtml(verify.delivery_file_name||'-')+'，命中 '+escapeHtml(String(verify.delivery_match_count||0))+' 行';
      if(verify.shipped_file_name){
        h+='<br>已发货视图：'+escapeHtml(verify.shipped_file_name||'-');
        if(verify.shipped_snapshot_date) h+='（快照 '+escapeHtml(verify.shipped_snapshot_date)+'）';
        h+='，命中 '+escapeHtml(String(verify.export_match_count||0))+' 行';
        if(verify.export_posted_qty) h+='，过账 '+escapeHtml(String(verify.export_posted_qty))+' kg';
      }
      if(verify.dual_verdict) h+='<br>双重验证：'+escapeHtml(verify.dual_verdict);
      if(verify.delivery_nos&&verify.delivery_nos.length) h+='，发货单 '+escapeHtml(verify.delivery_nos.join(' / '));
      if(verify.matched_batch&&verify.matched_batch.length) h+='，批号 '+escapeHtml(verify.matched_batch.join(' / '));
      if(verify.matched_lot&&verify.matched_lot.length) h+='，批次 '+escapeHtml(verify.matched_lot.join(' / '));
      if(verify.other_sales_lines_in_same_doc&&verify.other_sales_lines_in_same_doc.length){
        h+='<br><br><div style="margin-top:4px;font-weight:500">同一销售单号下的其他订单行：</div>';
        h+='<div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:6px">';
        verify.other_sales_lines_in_same_doc.forEach(function(lineInfo){
          var isHighLikely = lineInfo.high_likelihood;
          var badgeColor = isHighLikely ? 'var(--warning)' : 'var(--text-dim)';
          var bgColor = isHighLikely ? 'var(--warning-bg)' : 'transparent';
          var badgeStyle = 'display:inline-block;padding:2px 8px;border-radius:4px;border:1px solid '+badgeColor+';background:'+bgColor+';color:'+badgeColor+';font-size:11px;';
          h+='<span style="'+badgeStyle+'">';
          h+='订单行 '+escapeHtml(lineInfo.sales_line);
          if(lineInfo.old_material_no) h+=' | '+escapeHtml(lineInfo.old_material_no);
          else if(lineInfo.material_no) h+=' | '+escapeHtml(lineInfo.material_no);
          if(lineInfo.shipped_qty) h+=' | 已发 '+escapeHtml(String(lineInfo.shipped_qty));
          if(isHighLikely) h+=' | ⚠️ 高度可疑';
          h+='</span>';
        });
        h+='</div>';
      }
      h+='</div>';
    }else{
      h+='<div style="font-weight:700;margin-bottom:6px">阶段人工确认</div>';
      h+='<div style="color:var(--text-dim);line-height:1.6;margin-bottom:10px">当前阶段为「'+escapeHtml(order.stage_name||'-')+'」。可在下方人工确认该状态。</div>';
    }
    h+=buildShipDbStageConfirmControlsHtml(order, { compact:false });
    h+='</div>';
  }
  h+='<div style="margin-top:14px;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:12px;font-size:12px">';
  h+='<div style="margin-bottom:6px"><span style="color:var(--text-dim)">库存地点</span><br><strong>'+escapeHtml(locations.join(' / ')||'-')+'</strong></div>';
  h+='<div style="margin-bottom:6px"><span style="color:var(--text-dim)">拼混单号</span><br><strong>'+escapeHtml(blends.join(' / ')||'-')+'</strong></div>';
  h+='<div style="margin-bottom:6px"><span style="color:var(--text-dim)">批号</span><br><strong>'+escapeHtml(batchNos.join(' / ')||'-')+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">批次号</span><br><strong>'+escapeHtml(lotNos.join(' / ')||'-')+'</strong></div>';
  h+='</div>';
  h+=buildShipDbProductionLinkHtml(order.production_link, order);
  openDrawer('订单匹配详情', h);
}
function showShipDbProductDrawer(idx){
  var products=window._shipDbProducts||[];
  var product=products[idx];
  if(!product) return;
  if(!shipDbState.productDrawer) shipDbState.productDrawer={ productIdx:-1, expandedOrderKey:'', loading:false, error:'', orderColFilters:{}, orderKeyword:'' };
  var state=shipDbState.productDrawer;
  if(state.productIdx!==idx){
    state.expandedOrderKey='';
    state.loading=false;
    state.error='';
    state.orderColFilters={};
    state.orderKeyword='';
  }
  state.productIdx=idx;
  var cache=shipDbState.drawerTimelineCache||{};
  var expandedOrderKey=String(state.expandedOrderKey||'');
  var expandedGroups=expandedOrderKey && cache[expandedOrderKey] ? cache[expandedOrderKey] : [];
  var prevScroll=0;
  var drawerBody=document.getElementById('drawerBody');
  if(drawerBody) prevScroll=drawerBody.scrollTop||0;
  var meta=shipStatusMeta(product.statusKey);
  var h='';
  h+=buildShipDbSalesSummaryKpiHtml({
    cols:5,
    items:[
      { label:'匹配了几行', value:String(product.orderCount||0)+' 行', color:'var(--primary)' },
      { label:'销售订单量', value:fmt(product.salesOrderQty||0,1)+' kg' },
      { label:'已匹配未发货', value:fmt(product.matchedUnshippedQty,1)+' kg', color:'var(--primary)' },
      { label:'拼混中', value:fmt(product.mixingQty,1)+' kg', color:'var(--warning)' },
      { label:'超周期', value:fmt(product.overdueQty,1)+' kg', color:'var(--danger)' }
    ]
  });
  h+='<div style="margin-bottom:10px;font-size:12px;color:var(--text-dim)">产品名称: '+escapeHtml(product.name||'-')+' | 分类: '+escapeHtml(product.primaryCategory||'-')+' / '+escapeHtml(product.primarySeries||'-')+' | 渠道: '+escapeHtml(product.channelSummary||'-')+' | 最早匹配: '+escapeHtml(product.earliestMatchDateLabel||'-')+' | 最长账龄: '+(product.oldestAgeDays||0)+'天 | '+shipStatusBadge(product.statusKey,product.statusLabel)+'</div>';
  if(!state.orderColFilters) state.orderColFilters={};
  var sourceOrders=product.orders||[];
  var displayOrders=getShipDbProductDrawerDisplayOrders(sourceOrders);
  var expandedOrder=null;
  var expandedOrderIdx=-1;
  var productOrderTh=function(col, label){
    return '<th><span class="th-with-filter">'+escapeHtml(label)+buildShipExcelFilterBtn('productOrder', col)+'</span></th>';
  };
  h+='<div class="table-box" style="margin-bottom:0"><h3>订单明细（点击展开全链路 / 过账过程）</h3>';
  h+='<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px">';
  h+='<input type="text" value="'+escapeHtml(state.orderKeyword||'')+'" oninput="shipDbState.productDrawer.orderKeyword=this.value;showShipDbProductDrawer('+idx+')" placeholder="搜索订单 / 客户 / 阶段" style="width:min(260px,100%);padding:7px 10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
  h+='<span style="font-size:11px;color:var(--text-dim)">显示 '+displayOrders.length+' / '+sourceOrders.length+' 条，点 ▾ 筛选'+(shipColFiltersActive(state.orderColFilters)?' <button type="button" class="btn btn-sm" onclick="clearShipExcelFilterScope(\'productOrder\')">清空列筛</button>':'')+'</span>';
  h+='</div>';
  h+='<div class="table-wrap'+(expandedOrderKey?' shipdb-product-orders-wrap':'')+'"><table><thead><tr>';
  h+=productOrderTh('order_key','订单主线');
  h+=productOrderTh('customer_name','客户名称');
  h+=productOrderTh('sold_to_party','售达方');
  h+=productOrderTh('match_date','匹配日期');
  h+=productOrderTh('matched_unshipped_qty','已匹配未发货');
  h+=productOrderTh('blend_plan_reserved_qty','拼混占用');
  h+=productOrderTh('finished_unshipped_qty','成品待发货');
  h+=productOrderTh('match_age_days','账龄');
  h+=productOrderTh('stage_name','阶段');
  h+='<th>操作</th>';
  h+='</tr></thead><tbody>';
  if(!sourceOrders.length){
    h+='<tr><td colspan="10" style="text-align:center;padding:24px;color:var(--text-dim)">暂无订单</td></tr>';
  }else if(!displayOrders.length){
    h+='<tr><td colspan="10" style="text-align:center;padding:24px;color:var(--text-dim)">当前筛选条件下无匹配订单</td></tr>';
  }
  displayOrders.forEach(function(order){
    var orderIdx=sourceOrders.indexOf(order);
    if(orderIdx<0){
      var key=String(order.order_key||order.sales_document_no||'');
      orderIdx=sourceOrders.findIndex(function(o){ return String(o.order_key||o.sales_document_no||'')===key; });
    }
    var orderKey=String(order.order_key||order.sales_document_no||'');
    var isExpanded=expandedOrderKey && orderKey===expandedOrderKey;
    if(isExpanded){
      expandedOrder=order;
      expandedOrderIdx=orderIdx;
    }
    var ageText=order.match_age_days!=null ? (order.match_age_days+'天') : '-';
    var mixQty=Number(order.blend_plan_reserved_qty)||0;
    h+='<tr data-clickable="1" onclick="toggleShipDbProductOrderTimeline('+idx+','+orderIdx+')" style="'+(isExpanded?'outline:1px solid var(--primary);outline-offset:-1px;':'')+(order._shipDbIsOverdue?'background:rgba(239,68,68,0.06);':'')+'">';
    h+='<td title="'+escapeHtml(formatShipDbOrderKeyTitle(order))+'">'+escapeHtml(formatShipDbOrderKeyLabel(order))+'</td>';
    h+='<td>'+escapeHtml(getShipDbCustomerName(order))+'</td>';
    h+='<td>'+escapeHtml(order.sold_to_party||'-')+'</td>';
    h+='<td>'+escapeHtml(order.match_date||'-')+'</td>';
    h+='<td class="num">'+fmt(order.matched_unshipped_qty!=null?order.matched_unshipped_qty:order.unshipped_qty,1)+'</td>';
    h+='<td class="num '+(mixQty>0||order._shipDbIsMixing?'warning':'')+'">'+fmt(mixQty,1)+'</td>';
    h+='<td class="num">'+fmt(order.finished_unshipped_qty,1)+'</td>';
    h+='<td class="num '+(order._shipDbIsOverdue?'danger':'')+'">'+escapeHtml(ageText)+'</td>';
    h+='<td>'+buildShipDbStageConfirmControlsHtml(order, { compact:true })+'</td>';
    h+='<td><button class="btn btn-sm" onclick="event.stopPropagation();toggleShipDbProductOrderTimeline('+idx+','+orderIdx+')">'+(isExpanded?'收起链路':'展开链路')+'</button></td>';
    h+='</tr>';
  });
  h+='</tbody></table></div></div>';
  if(expandedOrder){
    h+='<div class="shipdb-product-chain-panel shipdb-order-expand" id="shipDbProductChainPanel">';
    h+='<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">';
    h+='<div style="font-size:13px;font-weight:600">全链路 / 过账过程 · <span title="'+escapeHtml(formatShipDbOrderKeyTitle(expandedOrder))+'">'+escapeHtml(formatShipDbOrderKeyLabel(expandedOrder))+'</span></div>';
    h+='<button class="btn btn-sm" onclick="toggleShipDbProductOrderTimeline('+idx+','+expandedOrderIdx+')">收起链路</button>';
    h+='</div>';
    if(isShipDbStageConfirmable(expandedOrder.stage_name, expandedOrder) || getShipDbStageConfirm(expandedOrder)){
      h+='<div style="margin-bottom:10px;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--surface)">';
      h+='<div style="font-size:12px;font-weight:600;margin-bottom:6px">阶段人工确认</div>';
      h+=buildShipDbStageConfirmControlsHtml(expandedOrder, { compact:false });
      h+='</div>';
    }
    if(state.loading){
      h+='<div class="alert-box" style="margin:0"><h4 style="color:var(--primary)">正在拉取订单时间线...</h4><p style="font-size:12px;color:var(--text-dim)">会一并展示快照链路与拼混/产量过账过程。</p></div>';
    }else if(state.error){
      h+='<div class="alert-box" style="margin:0"><h4 style="color:var(--danger)">链路加载失败</h4><p style="font-size:12px;color:var(--text-dim)">'+escapeHtml(state.error)+'</p></div>';
    }else if(!expandedGroups.length){
      h+='<div style="font-size:12px;color:var(--text-dim);margin-bottom:10px">暂无快照时间线，仍展示入库↔粉碎对照、占用路径与发货/释放去向。</div>';
      h+=buildShipDbProductionLinkHtml(expandedOrder.production_link, expandedOrder);
      h+='<div style="margin-top:10px"><button class="btn btn-sm" onclick="showShipDbOrderDrawerFromProduct('+idx+','+expandedOrderIdx+')">打开订单匹配详情</button></div>';
    }else{
      expandedGroups.forEach(function(group){
        h+=buildShipDbTimelineOrderGroupHtml(group, true);
      });
      h+='<div style="margin-top:10px"><button class="btn btn-sm" onclick="showShipDbOrderDrawerFromProduct('+idx+','+expandedOrderIdx+')">打开订单匹配详情</button></div>';
    }
    h+='</div>';
  }
  openDrawer(escapeHtml(product.code)+' <span style="font-size:12px;color:'+meta.fg+'">'+escapeHtml(product.statusLabel||'')+'</span>', h, { scrollTop: prevScroll });
  renderShipDbOrderDonutCharts();
  if(expandedOrderKey){
    setTimeout(function(){
      var panel=document.getElementById('shipDbProductChainPanel');
      if(panel) panel.scrollIntoView({ block:'nearest', behavior:'smooth' });
    }, 0);
  }
}
async function toggleShipDbProductOrderTimeline(productIdx, orderIdx){
  var products=window._shipDbProducts||[];
  var product=products[productIdx];
  if(!product || !product.orders || !product.orders[orderIdx]) return;
  var order=product.orders[orderIdx];
  var targetKey=String(order.order_key||order.sales_document_no||'').trim();
  if(!targetKey) return;
  if(!shipDbState.productDrawer) shipDbState.productDrawer={ productIdx:-1, expandedOrderKey:'', loading:false, error:'' };
  var state=shipDbState.productDrawer;
  state.productIdx=productIdx;
  if(state.expandedOrderKey===targetKey){
    state.expandedOrderKey='';
    state.loading=false;
    state.error='';
    showShipDbProductDrawer(productIdx);
    return;
  }
  state.expandedOrderKey=targetKey;
  state.error='';
  var cache=shipDbState.drawerTimelineCache||(shipDbState.drawerTimelineCache={});
  var cacheKey=String(order.sales_document_no||targetKey);
  if(cache[targetKey] || cache[cacheKey]){
    if(!cache[targetKey] && cache[cacheKey]) cache[targetKey]=cache[cacheKey];
    state.loading=false;
    showShipDbProductDrawer(productIdx);
    return;
  }
  if(isShipDbOfflineMode()){
    state.loading=false;
    state.error='';
    // offline：直接展示当前快照上的生产跟踪内容
    cache[targetKey]=[];
    showShipDbProductDrawer(productIdx);
    return;
  }
  state.loading=true;
  showShipDbProductDrawer(productIdx);
  try{
    var keyword=String(order.sales_document_no||targetKey);
    var url='/api/ship/timeline?snapshot_date='+encodeURIComponent(shipDbState.snapshotDate||'')+'&keyword='+encodeURIComponent(keyword);
    var data=await shipApiRequest(url);
    var tracks=data.tracks||data.timeline||[];
    var salesDoc=String(order.sales_document_no||keyword||'').trim();
    var filteredTracks=tracks.filter(function(track){
      if(salesDoc) return String(track.sales_document_no||'')===salesDoc;
      return String(track.order_key||'')===targetKey;
    });
    if(!filteredTracks.length) filteredTracks=tracks;
    filteredTracks.forEach(function(track){
      track._timelineFocus=String(track.order_key||'')===targetKey;
    });
    var groups=groupShipDbTimelineOrders(filteredTracks);
    cache[targetKey]=groups;
    cache[cacheKey]=groups;
    state.loading=false;
    state.error='';
  }catch(e){
    state.loading=false;
    state.error=e.message||'查询失败';
  }
  showShipDbProductDrawer(productIdx);
}
function showShipDbCustomerDrawer(idx){
  var customers=window._shipDbCustomers||[];
  var customer=customers[idx];
  if(!customer) return;
  var h='';
  h+=buildShipDbSalesSummaryKpiHtml({
    cols:4,
    items:[
      { label:'匹配了几行', value:String(customer.orderCount||0)+' 行', color:'var(--primary)' },
      { label:'销售订单量', value:fmt(customer.salesOrderQty,1)+' kg' },
      { label:'已匹配未发货', value:fmt(customer.matchedUnshippedQty,1)+' kg', color:'var(--primary)' },
      { label:'成品待发货', value:fmt(customer.finishedUnshippedQty,1)+' kg', color:'var(--success)' }
    ]
  });
  h+='<div style="margin-bottom:10px;font-size:12px;color:var(--text-dim)">客户名称: '+escapeHtml(customer.customerName)+' | 售达方: '+escapeHtml(customer.soldToParty)+' | 分类: '+escapeHtml(customer.categorySummary||'-')+' | 渠道: '+escapeHtml(customer.channelSummary||'-')+'</div>';
  h+='<div style="margin-bottom:12px;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:12px;font-size:12px">';
  h+='<div style="margin-bottom:6px"><span style="color:var(--text-dim)">客户拿货</span><br><strong>'+escapeHtml(formatShipDbList(customer.products, 12))+'</strong></div>';
  h+='<div style="margin-bottom:6px"><span style="color:var(--text-dim)">批号</span><br><strong>'+escapeHtml(formatShipDbList(customer.batchNos, 12))+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">批次号</span><br><strong>'+escapeHtml(formatShipDbList(customer.lotNos, 12))+'</strong></div>';
  h+='</div>';
  h+='<div class="table-box" style="margin-bottom:0"><h3>客户订单主线</h3><div class="table-wrap"><table><thead><tr>';
  h+='<th>订单主线</th><th>产品</th><th>批号</th><th>批次号</th><th>订单量</th><th>已匹配未发货</th><th>成品待发货</th><th>阶段</th>';
  h+='</tr></thead><tbody>';
  customer.orders.forEach(function(order){
    var batchSummary=formatShipDbList(parseShipDbJsonArray(order.batch_nos), 3);
    var lotSummary=formatShipDbList(parseShipDbJsonArray(order.lot_nos), 3);
    h+='<tr>';
    h+='<td title="'+escapeHtml(formatShipDbOrderKeyTitle(order))+'">'+escapeHtml(formatShipDbOrderKeyLabel(order))+'</td>';
    h+='<td>'+escapeHtml((pickShipDbMaterialCode(order)||'-')+' / '+(order.material_desc||'-'))+'</td>';
    h+='<td title="'+escapeHtml(formatShipDbList(parseShipDbJsonArray(order.batch_nos), 10))+'">'+escapeHtml(batchSummary)+'</td>';
    h+='<td title="'+escapeHtml(formatShipDbList(parseShipDbJsonArray(order.lot_nos), 10))+'">'+escapeHtml(lotSummary)+'</td>';
    h+='<td class="num">'+fmt(order.sales_order_qty,1)+'</td>';
    h+='<td class="num">'+fmt(order.matched_unshipped_qty,1)+'</td>';
    h+='<td class="num">'+fmt(order.finished_unshipped_qty,1)+'</td>';
    h+='<td>'+shipDbStageBadge(order.stage_name)+'</td>';
    h+='</tr>';
  });
  h+='</tbody></table></div></div>';
  openDrawer('客户拿货视图', h);
}
function showShipDbOrderDrawerFromProduct(productIdx, orderIdx){
  var products=window._shipDbProducts||[];
  var product=products[productIdx];
  if(!product || !product.orders || !product.orders[orderIdx]) return;
  var idx=(window._shipDbFilteredOrders||[]).findIndex(function(order){
    return order.order_key===product.orders[orderIdx].order_key;
  });
  if(idx>=0){
    showShipDbOrderDrawer(idx);
    return;
  }
  var orders=product.orders;
  window._shipDbFilteredOrders=orders;
  showShipDbOrderDrawer(orderIdx);
}

var SHIP_PREF_TRADE_LABEL={all:'全部',domestic:'内贸',export:'外贸',other:'其他'};
var SHIP_PREF_NEED_ORDER=['both','color_stable','color','strength_high','strength_low'];
var SHIP_PREF_NEED_LABEL={
  both:'色相+强度',
  color_stable:'色相稳定特殊',
  color:'色相偏离',
  strength_high:'强度偏高',
  strength_low:'强度偏低'
};

function shipPrefNeedColor(needClass){
  if(needClass==='both') return 'var(--danger)';
  if(needClass==='color_stable') return 'var(--danger)';
  if(needClass==='color') return 'var(--warning)';
  if(needClass==='strength_high'||needClass==='strength_low') return 'var(--warning)';
  return 'var(--text-dim)';
}

async function loadShipDbCustomerPrefs(force){
  if(isShipDbOfflineMode()){
    shipDbState.prefsError='离线导出版不支持实时客户需求清单';
    shipDbState.prefsLoaded=true;
    shipDbState.prefsRows=[];
    if(activeView==='shipsample') rerenderShipSampleIfActive();
    return;
  }
  if(shipDbState.prefsLoading) return;
  if(!force && shipDbState.prefsLoaded && shipDbState.openSections && !shipDbState.openSections.prefs) return;
  shipDbState.prefsLoading=true;
  shipDbState.prefsError='';
  if(activeView==='shipsample') rerenderShipSampleIfActive();
  try{
    var qs=new URLSearchParams();
    if(shipDbState.prefsKeyword) qs.set('keyword', shipDbState.prefsKeyword);
    if(shipDbState.prefsProduct) qs.set('product', shipDbState.prefsProduct);
    if(shipDbState.prefsCustomer) qs.set('customer', shipDbState.prefsCustomer);
    if(shipDbState.prefsTrade && shipDbState.prefsTrade!=='all') qs.set('trade', shipDbState.prefsTrade);
    if(shipDbState.prefsSalesGroup) qs.set('sales_group', shipDbState.prefsSalesGroup);
    if(shipDbState.prefsTestingSystem) qs.set('testing_system', shipDbState.prefsTestingSystem);
    if(shipDbState.prefsFlag && shipDbState.prefsFlag!=='all') qs.set('flag', shipDbState.prefsFlag);
    qs.set('limit', '5000');
    var data=await shipApiRequest('/api/ship/customer-prefs?'+qs.toString());
    shipDbState.prefsRows=data.rows||[];
    shipDbState.prefsSummary=data.summary||null;
    shipDbState.prefsFilters=data.filters||{products:[],customers:[],sales_groups:[],testing_systems:[],trades:[],flags:[]};
    shipDbState.prefsLegend=data.legend||null;
    shipDbState.prefsMeta=data.meta||shipDbState.prefsMeta;
    if(data.error) shipDbState.prefsError=data.error;
    shipDbState.prefsLoaded=true;
    if(!shipDbState.prefsFocusKey && (shipDbState.prefsRows||[]).length){
      var mode=shipDbState.prefsViewMode||'need';
      if(mode==='customer') shipDbState.prefsFocusKey=String(shipDbState.prefsRows[0].customer||'');
      else shipDbState.prefsFocusKey=String(shipDbState.prefsRows[0].product||'');
    }
  }catch(e){
    shipDbState.prefsError=e.message||String(e);
    shipDbState.prefsRows=[];
    shipDbState.prefsSummary=null;
  }finally{
    shipDbState.prefsLoading=false;
    if(activeView==='shipsample') rerenderShipSampleIfActive();
  }
}

function setShipDbPrefsFilter(field, value){
  if(field==='keyword') shipDbState.prefsKeyword=value||'';
  else if(field==='product') shipDbState.prefsProduct=value||'';
  else if(field==='customer') shipDbState.prefsCustomer=value||'';
  else if(field==='trade') shipDbState.prefsTrade=value||'all';
  else if(field==='salesGroup') shipDbState.prefsSalesGroup=value||'';
  else if(field==='testing') shipDbState.prefsTestingSystem=value||'';
  else if(field==='flag') shipDbState.prefsFlag=value||'all';
  else if(field==='view'){
    shipDbState.prefsViewMode=(value==='customer'||value==='need')?value:'product';
    shipDbState.prefsFocusKey='';
    shipDbState.prefsColFilters={};
    if(shipDbState.prefsViewMode==='need' && (!shipDbState.prefsFlag || shipDbState.prefsFlag==='all')){
      shipDbState.prefsFlag='special';
      loadShipDbCustomerPrefs(true);
      return;
    }
    refreshShipDbPrefsTable();
    return;
  }
  loadShipDbCustomerPrefs(true);
}

function clearShipDbPrefsFilters(){
  shipDbState.prefsKeyword='';
  shipDbState.prefsProduct='';
  shipDbState.prefsCustomer='';
  shipDbState.prefsTrade='all';
  shipDbState.prefsSalesGroup='';
  shipDbState.prefsTestingSystem='';
  shipDbState.prefsFlag='special';
  shipDbState.prefsColFilters={};
  loadShipDbCustomerPrefs(true);
}

function shipPrefFlagColor(flag){
  if(flag==='high') return 'var(--danger)';
  if(flag==='special') return 'var(--warning)';
  if(flag==='compare') return 'var(--primary)';
  return 'var(--text-dim)';
}

function buildShipDbPrefsAggRows(pairRows){
  var mode=shipDbState.prefsViewMode||'product';
  var map={};
  (pairRows||[]).forEach(function(r){
    var key=mode==='customer'?String(r.customer||''):String(r.product||'');
    if(!key) return;
    if(!map[key]){
      map[key]={
        key:key,
        product:mode==='product'?r.product:'',
        customer:mode==='customer'?r.customer:'',
        desc:r.desc||'',
        pair_count:0,
        special_count:0,
        high_count:0,
        strength_special_count:0,
        color_special_count:0,
        n_lots:0,
        qty:0,
        max_offset:0,
        max_strength_delta:0,
        max_sep:0,
        max_strength_span:0,
        trades:{},
        sales_groups:{},
        testing_systems:{},
        dirs:{},
        peers:[]
      };
    }
    var g=map[key];
    g.pair_count+=1;
    g.n_lots+=Number(r.n_lots)||0;
    g.qty+=Number(r.qty)||0;
    if(r.flag==='high') g.high_count+=1;
    if(r.flag==='high'||r.flag==='special') g.special_count+=1;
    var reasons=r.flag_reasons||[];
    if((r.flag==='high'||r.flag==='special') && reasons.indexOf('强度')>=0) g.strength_special_count+=1;
    if((r.flag==='high'||r.flag==='special') && reasons.indexOf('色相')>=0) g.color_special_count+=1;
    if(r.offset!=null && Number(r.offset)>g.max_offset) g.max_offset=Number(r.offset);
    var sd=r.strength_delta!=null?Math.abs(Number(r.strength_delta)):0;
    if(sd>g.max_strength_delta) g.max_strength_delta=sd;
    if(r.product_max_sep!=null && Number(r.product_max_sep)>g.max_sep) g.max_sep=Number(r.product_max_sep);
    if(r.product_strength_span!=null && Number(r.product_strength_span)>g.max_strength_span) g.max_strength_span=Number(r.product_strength_span);
    if(r.trade) g.trades[r.trade]=1;
    if(r.sales_group) g.sales_groups[r.sales_group]=1;
    if(r.testing_system) g.testing_systems[r.testing_system]=1;
    if(r.dir) g.dirs[r.dir]=(g.dirs[r.dir]||0)+1;
    if(!g.desc && r.desc) g.desc=r.desc;
    g.peers.push(r);
  });
  return Object.keys(map).map(function(k){
    var g=map[k];
    var tradeKeys=Object.keys(g.trades);
    var sgKeys=Object.keys(g.sales_groups);
    var tsKeys=Object.keys(g.testing_systems);
    var topDir='-';
    var topN=-1;
    Object.keys(g.dirs).forEach(function(d){
      if(g.dirs[d]>topN){ topN=g.dirs[d]; topDir=d; }
    });
    g.trade_label=tradeKeys.length===1?(SHIP_PREF_TRADE_LABEL[tradeKeys[0]]||tradeKeys[0]):(tradeKeys.length?'混合':'-');
    g.sales_group_label=sgKeys.length<=1?(sgKeys[0]||'-'):(sgKeys.length+' 组');
    g.testing_label=tsKeys.length<=1?(tsKeys[0]||'-'):(tsKeys.length+' 种');
    g.dir_summary=topDir;
    g.flag=g.high_count>0?'high':(g.special_count>0?'special':'normal');
    var reasonBits=[];
    if(g.color_special_count) reasonBits.push('色相'+g.color_special_count);
    if(g.strength_special_count) reasonBits.push('强度'+g.strength_special_count);
    g.flag_label=g.high_count>0
      ? ('高 '+g.high_count+(reasonBits.length?' · '+reasonBits.join('+'):''))
      : (g.special_count>0
        ? ('特殊 '+g.special_count+(reasonBits.length?' · '+reasonBits.join('+'):''))
        : '常规');
    g.child_count=mode==='customer'?g.pair_count:g.pair_count;
    g.child_label=mode==='customer'?'产品数':'客户数';
    return g;
  }).sort(function(a,b){
    if(b.special_count!==a.special_count) return b.special_count-a.special_count;
    if(b.max_strength_delta!==a.max_strength_delta) return b.max_strength_delta-a.max_strength_delta;
    if(b.max_offset!==a.max_offset) return b.max_offset-a.max_offset;
    return (b.qty||0)-(a.qty||0);
  });
}

function compareShipDbPrefsValue(item, col){
  if(col==='flag'||col==='flag_label') return item.flag_label||item.flag||'';
  if(col==='key'||col==='name') return item.key||item.product||item.customer||'';
  if(col==='product') return item.product||'';
  if(col==='customer') return item.customer||'';
  if(col==='desc') return item.desc||'';
  if(col==='trade') return item.trade_label||'';
  if(col==='sales_group') return item.sales_group_label||'';
  if(col==='testing_system') return item.testing_label||'';
  if(col==='dir'||col==='dir_summary') return item.dir_summary||'';
  if(col==='child_count'||col==='pair_count') return Number(item.pair_count)||0;
  if(col==='special_count') return Number(item.special_count)||0;
  if(col==='n_lots') return Number(item.n_lots)||0;
  if(col==='qty') return Number(item.qty)||0;
  if(col==='max_offset') return Number(item.max_offset)||0;
  if(col==='max_strength_delta') return Number(item.max_strength_delta)||0;
  if(col==='max_strength_span') return Number(item.max_strength_span)||0;
  if(col==='max_sep') return Number(item.max_sep)||0;
  return item[col]!=null?item[col]:'';
}

function getShipDbDisplayPrefsAggEx(rows, skipCol){
  var list=(rows||[]).slice();
  var colFilters=shipDbState.prefsColFilters||{};
  Object.keys(colFilters).forEach(function(col){
    if(skipCol && col===skipCol) return;
    list=list.filter(function(row){
      return shipColFilterPass(compareShipDbPrefsValue(row, col), colFilters[col]);
    });
  });
  return list;
}

function getShipDbDisplayPrefsAgg(rows){
  return getShipDbDisplayPrefsAggEx(rows, null);
}

function getShipDbPrefsFocusPeers(){
  var mode=shipDbState.prefsViewMode||'need';
  var focus=String(shipDbState.prefsFocusKey||'');
  var pairs=shipDbState.prefsRows||[];
  if(!focus) return pairs.slice(0, 80);
  if(mode==='customer'){
    return pairs.filter(function(r){ return String(r.customer||'')===focus; });
  }
  // need / product：按产品对照
  return pairs.filter(function(r){ return String(r.product||'')===focus; });
}

function buildShipDbPrefsFilterBarHtml(){
  var filters=shipDbState.prefsFilters||{};
  var trade=shipDbState.prefsTrade||'all';
  var mode=shipDbState.prefsViewMode||'need';
  var h='<div class="pack-filter-bar" style="padding:10px 16px 6px;display:flex;flex-wrap:wrap;gap:8px;align-items:center">';
  h+='<span class="pack-filter-label">视图</span>';
  [{key:'need',label:'特殊需求清单'},{key:'product',label:'产品聚合'},{key:'customer',label:'客户聚合'}].forEach(function(v){
    h+='<button type="button" class="btn btn-sm'+(mode===v.key?' btn-primary':'')+'" onclick="setShipDbPrefsFilter(\'view\',\''+v.key+'\')">'+v.label+'</button>';
  });
  h+='<span class="pack-filter-label">渠道</span>';
  ['all','domestic','export'].forEach(function(k){
    h+='<button type="button" class="btn btn-sm'+(trade===k?' btn-primary':'')+'" onclick="setShipDbPrefsFilter(\'trade\',\''+k+'\')">'+SHIP_PREF_TRADE_LABEL[k]+'</button>';
  });
  h+='<span class="pack-filter-label">监测体系</span>';
  h+='<select onchange="setShipDbPrefsFilter(\'testing\',this.value)" style="min-width:130px;padding:6px 8px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
  h+='<option value="">全部体系</option>';
  (filters.testing_systems||[]).forEach(function(t){
    h+='<option value="'+escapeHtml(t)+'" '+(shipDbState.prefsTestingSystem===t?'selected':'')+'>'+escapeHtml(t)+'</option>';
  });
  h+='</select>';
  h+='<span class="pack-filter-label">销售组</span>';
  h+='<select onchange="setShipDbPrefsFilter(\'salesGroup\',this.value)" style="min-width:110px;padding:6px 8px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
  h+='<option value="">全部销售</option>';
  (filters.sales_groups||[]).forEach(function(sg){
    h+='<option value="'+escapeHtml(sg)+'" '+(shipDbState.prefsSalesGroup===sg?'selected':'')+'>'+escapeHtml(sg)+'</option>';
  });
  h+='</select>';
  h+='<span class="pack-filter-label">分类</span>';
  var flagOpts=[{key:'special',label:'全部特殊'},{key:'high',label:'高优先'},{key:'both',label:'色相+强度'},{key:'color_stable',label:'色相稳定'},{key:'color',label:'色相偏离'},{key:'strength_high',label:'强度偏高'},{key:'strength_low',label:'强度偏低'},{key:'all',label:'含常规'}];
  flagOpts.forEach(function(f){
    var active=(shipDbState.prefsFlag||'special')===f.key;
    h+='<button type="button" class="btn btn-sm'+(active?' btn-primary':'')+'" onclick="setShipDbPrefsFilter(\'flag\',\''+f.key+'\')">'+f.label+'</button>';
  });
  h+='<input type="text" value="'+escapeHtml(shipDbState.prefsKeyword||'')+'" onkeydown="if(event.key===\'Enter\'){setShipDbPrefsFilter(\'keyword\',this.value);}" placeholder="客户 / 产品 / 分类" style="width:min(160px,100%);padding:6px 10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
  h+='<button type="button" class="btn btn-sm" onclick="copyShipDbPrefsNeedList()">复制清单</button>';
  if(shipDbState.prefsKeyword || shipDbState.prefsProduct || shipDbState.prefsCustomer || shipDbState.prefsSalesGroup || shipDbState.prefsTestingSystem || (shipDbState.prefsTrade&&shipDbState.prefsTrade!=='all') || (shipDbState.prefsFlag&&shipDbState.prefsFlag!=='special') || shipColFiltersActive(shipDbState.prefsColFilters)){
    h+='<button type="button" class="btn btn-sm" onclick="clearShipDbPrefsFilters()">重置</button>';
  }
  h+='</div>';
  return h;
}

function shipDbPrefsSortTh(col, label){
  return '<th><span class="th-with-filter">'+escapeHtml(label)+buildShipExcelFilterBtn('prefs', col)+'</span></th>';
}

function getShipDbPrefsNeedRows(){
  var rows=(shipDbState.prefsRows||[]).slice();
  var colFilters=shipDbState.prefsColFilters||{};
  Object.keys(colFilters).forEach(function(col){
    rows=rows.filter(function(row){
      return shipColFilterPass(compareShipDbPrefsNeedValue(row, col), colFilters[col]);
    });
  });
  return rows;
}

function compareShipDbPrefsNeedValue(item, col){
  if(col==='need_class'||col==='need_class_label') return item.need_class_label||item.need_class||'';
  if(col==='flag'||col==='flag_label') return item.flag_label||item.flag||'';
  if(col==='product') return item.product||'';
  if(col==='desc') return item.desc||'';
  if(col==='customer') return item.customer||'';
  if(col==='need_summary'||col==='dir') return item.need_summary||item.dir||'';
  if(col==='testing_system') return item.testing_system||'';
  if(col==='trade') return SHIP_PREF_TRADE_LABEL[item.trade]||item.trade||'';
  if(col==='sales_group') return item.sales_group||'';
  if(col==='n_lots') return Number(item.n_lots)||0;
  if(col==='qty') return Number(item.qty)||0;
  if(col==='avg_strength') return Number(item.avg_strength)||0;
  if(col==='strength_delta') return Number(item.strength_delta)||0;
  if(col==='offset') return Number(item.offset)||0;
  return item[col]!=null?item[col]:'';
}

function buildShipDbPrefsNeedTableBodyHtml(rows){
  var h='';
  if(!rows || !rows.length){
    h+='<tr><td colspan="12" style="text-align:center;padding:24px;color:var(--text-dim)">当前无特殊需求候选。请确认已同步交货/FAHUO，或放宽筛选。</td></tr>';
    return h;
  }
  var lastClass='';
  rows.slice(0,500).forEach(function(r, idx){
    var cls=r.need_class||'color';
    if(cls!==lastClass){
      lastClass=cls;
      h+='<tr class="pack-group-row"><td colspan="12" style="background:var(--bg);font-weight:600;color:'+shipPrefNeedColor(cls)+';padding:8px 10px">'
        +escapeHtml(SHIP_PREF_NEED_LABEL[cls]||r.need_class_label||cls)
        +' · 下列为该分类候选</td></tr>';
    }
    var stHi=r.strength_delta!=null && Math.abs(Number(r.strength_delta))>=4;
    var colorHi=r.offset!=null && Number(r.offset)>=0.35;
    h+='<tr data-clickable="1" data-pref-need="'+idx+'" style="cursor:pointer" title="点击查看对照明细">';
    h+='<td style="color:'+shipPrefNeedColor(cls)+';font-weight:600;white-space:nowrap">'+escapeHtml(r.need_class_label||'-')+'</td>';
    h+='<td style="color:'+shipPrefFlagColor(r.flag)+';white-space:nowrap">'+escapeHtml(r.flag_label||'-')+'</td>';
    h+='<td class="pack-code">'+escapeHtml(r.product||'-')+'</td>';
    h+='<td style="max-width:140px;overflow:hidden;text-overflow:ellipsis" title="'+escapeHtml(r.customer||'')+'">'+escapeHtml(r.customer||'-')+'</td>';
    h+='<td style="max-width:260px;overflow:hidden;text-overflow:ellipsis" title="'+escapeHtml(r.need_summary||r.dir||'')+'">'+escapeHtml(r.need_summary||r.dir||'-')+'</td>';
    h+='<td class="num">'+String(r.n_lots||0)+'</td>';
    h+='<td class="num" style="color:'+(stHi?'var(--danger)':'inherit')+';font-weight:'+(stHi?'600':'400')+'">'+(r.avg_strength!=null?fmt(r.avg_strength,1):'-')+'</td>';
    h+='<td class="num" style="color:'+(stHi?'var(--danger)':'inherit')+';font-weight:'+(stHi?'600':'400')+'">'+(r.strength_delta!=null?((Number(r.strength_delta)>0?'+':'')+fmt(r.strength_delta,1)):'-')+'</td>';
    h+='<td class="num" style="color:'+(colorHi?'var(--warning)':'inherit')+'">'+(r.offset!=null?fmt(r.offset,2):'-')+'</td>';
    h+='<td>'+escapeHtml(SHIP_PREF_TRADE_LABEL[r.trade]||r.trade||'-')+'</td>';
    h+='<td>'+escapeHtml(r.sales_group||'-')+'</td>';
    h+='<td class="pack-row-action">明细 ›</td>';
    h+='</tr>';
  });
  return h;
}

function copyShipDbPrefsNeedList(){
  var rows=getShipDbPrefsNeedRows();
  if(!rows.length){
    alert('当前没有可复制的特殊需求行');
    return;
  }
  var lines=['分类\t优先级\t产品\t客户\t特殊点\t批次\t强度\t强度Δ\t离多数区\t渠道\t销售组\t监测体系'];
  rows.forEach(function(r){
    lines.push([
      r.need_class_label||'',
      r.flag_label||'',
      r.product||'',
      r.customer||'',
      r.need_summary||r.dir||'',
      r.n_lots||0,
      r.avg_strength!=null?r.avg_strength:'',
      r.strength_delta!=null?r.strength_delta:'',
      r.offset!=null?r.offset:'',
      SHIP_PREF_TRADE_LABEL[r.trade]||r.trade||'',
      r.sales_group||'',
      r.testing_system||''
    ].join('\t'));
  });
  var text=lines.join('\n');
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(function(){
      alert('已复制 '+rows.length+' 条特殊需求候选到剪贴板（可粘贴到 Excel）');
    }).catch(function(){
      window.prompt('复制以下内容', text);
    });
  }else{
    window.prompt('复制以下内容', text);
  }
}

function buildShipDbPrefsTableBodyHtml(rows){
  var mode=shipDbState.prefsViewMode||'need';
  if(mode==='need') return buildShipDbPrefsNeedTableBodyHtml(rows);
  var focus=String(shipDbState.prefsFocusKey||'');
  var h='';
  if(!rows || !rows.length){
    h+='<tr><td colspan="12" style="text-align:center;padding:24px;color:var(--text-dim)">当前筛选无结果。请确认已同步交货/FAHUO，或放宽筛选。</td></tr>';
    return h;
  }
  rows.slice(0,300).forEach(function(r, idx){
    var active=focus && focus===String(r.key||'');
    var strengthHi=Number(r.max_strength_delta||0)>=4;
    h+='<tr data-clickable="1" data-pref-agg="'+idx+'" style="cursor:pointer'+(active?';background:var(--surface-hover)':'')+'" title="点击查看色差环与明细">';
    h+='<td style="color:'+shipPrefFlagColor(r.flag)+';font-weight:600">'+escapeHtml(r.flag_label||'-')+'</td>';
    if(mode==='product'){
      h+='<td class="pack-code">'+escapeHtml(r.product||'-')+'</td>';
      h+='<td style="max-width:160px;overflow:hidden;text-overflow:ellipsis" title="'+escapeHtml(r.desc||'')+'">'+escapeHtml((r.desc||'-').slice(0,28))+'</td>';
    }else{
      h+='<td>'+escapeHtml(r.customer||'-')+'</td>';
    }
    h+='<td class="num">'+String(r.pair_count||0)+'</td>';
    h+='<td class="num" style="color:'+(r.special_count?'var(--warning)':'inherit')+'">'+String(r.special_count||0)+'</td>';
    h+='<td>'+escapeHtml(r.testing_label||'-')+'</td>';
    h+='<td>'+escapeHtml(r.trade_label||'-')+'</td>';
    h+='<td style="max-width:180px;overflow:hidden;text-overflow:ellipsis" title="'+escapeHtml(r.dir_summary||'')+'">'+escapeHtml(r.dir_summary||'-')+'</td>';
    h+='<td class="num">'+fmt(r.qty,0)+'</td>';
    h+='<td class="num">'+(r.max_offset?fmt(r.max_offset,2):'-')+'</td>';
    h+='<td class="num" style="color:'+(strengthHi?'var(--danger)':'inherit')+';font-weight:'+(strengthHi?'600':'400')+'">'+(r.max_strength_delta?fmt(r.max_strength_delta,1):'-')+'</td>';
    h+='<td class="pack-row-action">明细 ›</td>';
    h+='</tr>';
  });
  return h;
}

function refreshShipDbPrefsTable(){
  var root=document.getElementById('shipDbPrefsTableRoot');
  if(!root){
    if(activeView==='shipsample') rerenderShipSampleIfActive();
    return;
  }
  var mode=shipDbState.prefsViewMode||'need';
  var thead=root.querySelector('thead tr');
  var wantNeed=mode==='need';
  var hasNeedHeader=!!(thead && thead.innerHTML.indexOf('特殊点')>=0);
  // 视图切换导致表头结构不同时整段重绘
  if(wantNeed!==hasNeedHeader){
    if(activeView==='shipsample'){
      rerenderShipSampleIfActive();
      return;
    }
  }
  var display;
  if(mode==='need'){
    display=getShipDbPrefsNeedRows();
    window._shipDbPrefsDisplay=display;
    window._shipDbPrefsAggSource=null;
    if(!shipDbState.prefsFocusKey && display.length){
      shipDbState.prefsFocusKey=String(display[0].product||'');
    }
  }else{
    var agg=buildShipDbPrefsAggRows(shipDbState.prefsRows||[]);
    window._shipDbPrefsAggSource=agg;
    display=getShipDbDisplayPrefsAgg(agg);
    window._shipDbPrefsDisplay=display;
    if(!shipDbState.prefsFocusKey && display.length){
      shipDbState.prefsFocusKey=String(display[0].key||'');
    }
  }
  var countEl=root.querySelector('[data-prefs-count]');
  if(countEl){
    if(mode==='need'){
      countEl.innerHTML='特殊需求候选 '+display.length+' 条（已按分类分组）'
        +(shipColFiltersActive(shipDbState.prefsColFilters)?' <button type="button" class="btn btn-sm col-filter-clear" data-prefs-col-clear>清空列筛</button>':'');
    }else{
      var aggLen=(window._shipDbPrefsAggSource||[]).length;
      countEl.innerHTML='当前显示 '+display.length+' / '+aggLen+' 个'+(mode==='customer'?'客户':'产品')
        +'（明细对 '+(shipDbState.prefsSummary&&shipDbState.prefsSummary.matched_total||(shipDbState.prefsRows||[]).length)+'）'
        +(shipColFiltersActive(shipDbState.prefsColFilters)?' <button type="button" class="btn btn-sm col-filter-clear" data-prefs-col-clear>清空列筛</button>':'');
    }
  }
  var tbody=root.querySelector('tbody');
  if(tbody) tbody.innerHTML=buildShipDbPrefsTableBodyHtml(display);
  var titleEl=document.querySelector('[data-prefs-chart-title]');
  if(titleEl){
    titleEl.textContent=(mode==='customer'?'客户 ':'产品 ')+(shipDbState.prefsFocusKey||'（点行查看）')+' · 同品客户色差环';
  }
  setTimeout(renderShipDbPrefsRingChart, 40);
}

function bindShipDbPrefsTableEvents(){
  var root=document.getElementById('shipDbPrefsTableRoot');
  if(!root || root._prefsBound) return;
  root._prefsBound=true;
  root.addEventListener('click', function(e){
    if(e.target.closest('[data-prefs-col-clear]')){
      clearShipExcelFilterScope('prefs');
      return;
    }
    var needTr=e.target.closest('[data-pref-need]');
    if(needTr){
      var nidx=parseInt(needTr.getAttribute('data-pref-need'),10);
      var nrows=window._shipDbPrefsDisplay||[];
      if(nrows[nidx]){
        shipDbState.prefsFocusKey=String(nrows[nidx].product||'');
        openShipDbPrefsPairDrawer(nrows[nidx]);
        setTimeout(renderShipDbPrefsRingChart, 40);
      }
      return;
    }
    var tr=e.target.closest('[data-pref-agg]');
    if(!tr) return;
    var idx=parseInt(tr.getAttribute('data-pref-agg'),10);
    if(isNaN(idx)) return;
    var rows=window._shipDbPrefsDisplay||[];
    var row=rows[idx];
    if(!row) return;
    shipDbState.prefsFocusKey=String(row.key||'');
    refreshShipDbPrefsTable();
    openShipDbPrefsDrawer(idx);
  });
}

function renderShipDbPrefsRingChart(){
  var canvas=document.getElementById('chartShipPrefsRing');
  if(!canvas || typeof Chart==='undefined') return;
  var peers=getShipDbPrefsFocusPeers().filter(function(r){ return r.avg_da!=null || r.avg_db!=null; }).slice(0,80);
  var emptyEl=document.getElementById('chartShipPrefsRingEmpty');
  if(emptyEl){
    emptyEl.style.display=peers.length?'none':'flex';
    emptyEl.textContent=peers.length?'':'点左侧行查看色差环；需有 Δa*/Δb*。';
  }
  if(!peers.length){
    destroyChart('shipPrefsRing');
    return;
  }
  var mode=shipDbState.prefsViewMode||'need';
  var palette=['#2563eb','#dc2626','#059669','#d97706','#7c3aed','#0891b2','#be185d','#65a30d','#ea580c','#94a3b8'];
  var textDim=getComputedStyle(document.body).getPropertyValue('--text-dim').trim()||'#94a3b8';
  var borderCol=getComputedStyle(document.body).getPropertyValue('--border').trim()||'rgba(148,163,184,0.25)';
  destroyChart('shipPrefsRing');
  charts.shipPrefsRing=new Chart(canvas,{
    type:'bubble',
    data:{
      datasets:[{
        label:mode==='customer'?'该客户各产品':'该产品各客户',
        data:peers.map(function(r, idx){
          return {
            x:Number(r.avg_da)||0,
            y:Number(r.avg_db)||0,
            r: Math.max(4, Math.min(14, 4+(Number(r.n_lots)||1))),
            _meta:r,
            _color:palette[idx%palette.length]
          };
        }),
        backgroundColor:peers.map(function(_, idx){ return palette[idx%palette.length]+'cc'; }),
        borderColor:peers.map(function(_, idx){ return palette[idx%palette.length]; }),
        borderWidth:1
      }]
    },
    options:{
      responsive:true,
      maintainAspectRatio:false,
      animation:false,
      onClick:function(evt, elements){
        if(!elements || !elements.length) return;
        var el=elements[0];
        var pt=charts.shipPrefsRing.data.datasets[el.datasetIndex].data[el.index];
        var m=pt&&pt._meta;
        if(!m) return;
        openShipDbPrefsPairDrawer(m);
      },
      plugins:{
        legend:{ display:false },
        title:{
          display:true,
          text:(mode==='customer'?'客户 ':'产品 ')+(shipDbState.prefsFocusKey||'')+' · 点击圆点看明细',
          color:textDim,
          font:{ size:12 }
        },
        tooltip:{
          callbacks:{
            label:function(ctx){
              var m=(ctx.raw&&ctx.raw._meta)||{};
              var st=fmtQualityNum(m.avg_strength,1);
              if(m.strength_delta!=null){
                var d=Number(m.strength_delta);
                st+=' ('+(d>0?'+':'')+fmt(d,1)+' vs中位)';
              }
              return [
                (mode==='customer'?('产品 '+(m.product||'-')):('客户 '+(m.customer||'-'))),
                (m.need_class_label||m.flag_label||'')+' · '+(m.need_summary||m.dir||'-'),
                'Δa* '+fmtQualityNum(m.avg_da)+'  Δb* '+fmtQualityNum(m.avg_db)+'  ΔE* '+fmtQualityNum(m.avg_de),
                '强度 '+st+' · 批次 '+(m.n_lots||0),
                '监测 '+(m.testing_system||'-')
              ];
            }
          }
        }
      },
      scales:{
        x:{ type:'linear', title:{ display:true, text:'Δa*（绿←→红）', color:textDim, font:{ size:11 } }, ticks:{ color:textDim }, grid:{ color:borderCol }, min:-2.5, max:2.5 },
        y:{ type:'linear', title:{ display:true, text:'Δb*（蓝←→黄）', color:textDim, font:{ size:11 } }, ticks:{ color:textDim }, grid:{ color:borderCol }, min:-2.5, max:2.5 }
      }
    },
    plugins:[{
      id:'prefsDeRings',
      afterDraw:function(chart){
        var xScale=chart.scales.x, yScale=chart.scales.y;
        if(!xScale||!yScale) return;
        var ctx=chart.ctx;
        var ox=xScale.getPixelForValue(0), oy=yScale.getPixelForValue(0);
        [0.5,1.0,1.5,2.0].forEach(function(de, i){
          var px=Math.abs(xScale.getPixelForValue(de)-ox);
          var py=Math.abs(yScale.getPixelForValue(de)-oy);
          var rr=Math.sqrt((px*px+py*py)/2);
          if(!isFinite(rr)||rr<2) return;
          ctx.save();
          ctx.beginPath();
          ctx.arc(ox, oy, rr, 0, Math.PI*2);
          ctx.strokeStyle=['rgba(34,197,94,0.55)','rgba(132,204,22,0.5)','rgba(234,179,8,0.5)','rgba(239,68,68,0.45)'][i];
          ctx.setLineDash([4,4]);
          ctx.lineWidth=1;
          ctx.stroke();
          ctx.restore();
        });
      }
    }]
  });
}

function openShipDbPrefsPairDrawer(pair){
  if(!pair) return;
  var mode=shipDbState.prefsViewMode||'need';
  var peers=mode==='customer'
    ? (shipDbState.prefsRows||[]).filter(function(r){ return r.customer===pair.customer; })
    : (shipDbState.prefsRows||[]).filter(function(r){ return r.product===pair.product; });
  peers=peers.slice().sort(function(a,b){
    var as=Math.max(Number(a.offset)||0, Math.abs(Number(a.strength_delta)||0)/10);
    var bs=Math.max(Number(b.offset)||0, Math.abs(Number(b.strength_delta)||0)/10);
    return bs-as;
  });
  var h='';
  h+=buildShipDbPrefsFilterBarHtml();
  h+='<div style="margin:8px 0 10px;font-size:12px;color:var(--text-dim);line-height:1.55">';
  h+='产品 <strong style="color:var(--text)">'+escapeHtml(pair.product||'')+'</strong> · 客户 <strong style="color:var(--text)">'+escapeHtml(pair.customer||'')+'</strong><br>';
  h+='分类 <strong style="color:'+shipPrefNeedColor(pair.need_class)+'">'+escapeHtml(pair.need_class_label||'-')+'</strong> · '+escapeHtml(pair.flag_label||'')+' · 销售组 '+escapeHtml(pair.sales_group||'-')+' · 渠道 '+(SHIP_PREF_TRADE_LABEL[pair.trade]||pair.trade||'-')+'<br>';
  h+='特殊点 <span style="color:'+shipPrefFlagColor(pair.flag)+';font-weight:600">'+escapeHtml(pair.need_summary||pair.dir||'-')+'</span>';
  h+=' · 离同品多数区 '+(pair.offset!=null?fmt(pair.offset,2):'-');
  if(pair.center_da!=null || pair.center_db!=null){
    h+='（多数区 Δa* '+(pair.center_da!=null?fmtQualityNum(pair.center_da):'-')+' / Δb* '+(pair.center_db!=null?fmtQualityNum(pair.center_db):'-')+'）';
  }
  h+=' · 本客户 Δa* '+(pair.avg_da!=null?fmtQualityNum(pair.avg_da):'-')+' / Δb* '+(pair.avg_db!=null?fmtQualityNum(pair.avg_db):'-')+' / ΔE* '+(pair.avg_de!=null?fmtQualityNum(pair.avg_de):'-');
  if(pair.color_scatter!=null){
    h+=' · 批次散度 '+fmt(pair.color_scatter,2)+(pair.color_stable?' <span style="color:var(--danger);font-weight:600">稳定特殊</span>':'');
  }
  h+='<br>强度 '+(pair.avg_strength!=null?fmt(pair.avg_strength,1):'-');
  if(pair.center_strength!=null) h+=' · 同品中位 '+fmt(pair.center_strength,1);
  if(pair.strength_delta!=null){
    var sd=Number(pair.strength_delta);
    h+=' · <span style="color:'+(Math.abs(sd)>=4?'var(--danger)':'inherit')+';font-weight:600">偏离 '+(sd>0?'+':'')+fmt(sd,1)+'</span>';
  }
  h+='</div>';
  h+='<div class="alert-box" style="margin-bottom:12px"><h4 style="color:var(--primary)">销售确认</h4>';
  h+='<p style="font-size:12px;color:var(--text-dim);margin:0">对照的是同品其他客户的多数区（中位数），不是标样零点。色相离多数区 ≥0.35（中）/ ≥0.7 且≥3批（高）；多批散度低会标「稳定特殊」。强度相对中位 ≥4 / ≥7。请确认是真实要求还是碰巧。</p></div>';
  h+='<div style="font-weight:600;font-size:13px;margin-bottom:6px">'+(mode==='customer'?'该客户 · 产品对照':'同产品 · 客户对照')+'（'+peers.length+'）</div>';
  h+='<div class="table-wrap pack-drawer-table-wrap"><table class="pack-drawer-table"><thead><tr>';
  h+='<th>标记</th><th>'+(mode==='customer'?'产品':'客户')+'</th><th>监测体系</th><th class="num">批次</th><th>方向</th><th class="num">Δa*</th><th class="num">Δb*</th><th class="num">ΔE*</th><th class="num">强度</th><th class="num">强度Δ</th><th class="num">离多数区</th><th class="num">散度</th>';
  h+='</tr></thead><tbody>';
  peers.forEach(function(r){
    var hi=(r.product===pair.product && r.customer===pair.customer);
    var stHi=r.strength_delta!=null && Math.abs(Number(r.strength_delta))>=4;
    var colorHi=r.offset!=null && Number(r.offset)>=0.35;
    h+='<tr'+(hi?' style="background:var(--surface-hover)"':'')+'>';
    h+='<td style="color:'+shipPrefFlagColor(r.flag)+'">'+escapeHtml(r.flag_label||'-')+'</td>';
    h+='<td>'+escapeHtml(mode==='customer'?(r.product||'-'):(r.customer||'-'))+(hi?' <span style="color:var(--primary)">←当前</span>':'')+'</td>';
    h+='<td>'+escapeHtml(r.testing_system||'-')+'</td>';
    h+='<td class="num">'+String(r.n_lots||0)+'</td>';
    h+='<td>'+escapeHtml(r.dir||'-')+'</td>';
    h+='<td class="num">'+(r.avg_da!=null?fmtQualityNum(r.avg_da):'-')+'</td>';
    h+='<td class="num">'+(r.avg_db!=null?fmtQualityNum(r.avg_db):'-')+'</td>';
    h+='<td class="num">'+(r.avg_de!=null?fmtQualityNum(r.avg_de):'-')+'</td>';
    h+='<td class="num" style="color:'+(stHi?'var(--danger)':'inherit')+';font-weight:'+(stHi?'600':'400')+'">'+(r.avg_strength!=null?fmt(r.avg_strength,1):'-')+'</td>';
    h+='<td class="num" style="color:'+(stHi?'var(--danger)':'inherit')+';font-weight:'+(stHi?'600':'400')+'">'+(r.strength_delta!=null?((Number(r.strength_delta)>0?'+':'')+fmt(r.strength_delta,1)):'-')+'</td>';
    h+='<td class="num" style="color:'+(colorHi?'var(--warning)':'inherit')+';font-weight:'+(colorHi?'600':'400')+'">'+(r.offset!=null?fmt(r.offset,2):'-')+'</td>';
    h+='<td class="num">'+(r.color_scatter!=null?fmt(r.color_scatter,2):'-')+(r.color_stable?'*':'')+'</td>';
    h+='</tr>';
  });
  h+='</tbody></table></div>';
  openDrawer('客户需求 · '+escapeHtml(pair.product||'')+' / '+escapeHtml(String(pair.customer||'').slice(0,16)), h);
}

function openShipDbPrefsDrawer(idx){
  var rows=window._shipDbPrefsDisplay||[];
  var row=rows[idx];
  if(!row) return;
  var peers=(row.peers||[]).slice().sort(function(a,b){
    var as=Math.max(Number(a.offset)||0, Math.abs(Number(a.strength_delta)||0)/10);
    var bs=Math.max(Number(b.offset)||0, Math.abs(Number(b.strength_delta)||0)/10);
    return bs-as;
  });
  var focusPair=peers[0]||null;
  if(focusPair) openShipDbPrefsPairDrawer(focusPair);
}

function getShipDbWorkspace(){
  var ws=String(shipDbState.workspace||'sales').trim();
  /* 旧四工作台键兼容 */
  if(ws==='track') ws='sales';
  if(ws==='overdue') ws='ship';
  if(typeof normalizeOrdersModule==='function') ws=normalizeOrdersModule(ws);
  if(ws==='sales' || ws==='ship' || ws==='quality' || ws==='tools') return ws;
  return 'sales';
}
/** 模块下全部 section（不含 Tab 裁剪） */
function shipDbWorkspaceSections(ws){
  var key=String(ws!=null?ws:getShipDbWorkspace()).trim();
  if(key==='track') key='sales';
  if(key==='overdue') key='ship';
  if(key==='ship') return ['shipqty','cycle','overdue','timeline'];
  if(key==='quality') return ['prefs','quality'];
  if(key==='tools') return ['tools'];
  return ['sales','customer','product','timeline'];
}
/** 当前 L3 Tab 可见 section；无 orders 壳时退回模块全量 */
function shipDbActiveVisibleSections(){
  if(typeof getOrdersVisibleSections==='function' && typeof ordersState!=='undefined'){
    return getOrdersVisibleSections(ordersState.module, ordersState.tab);
  }
  return shipDbWorkspaceSections(getShipDbWorkspace());
}
function shipDbWorkspaceSectionIndexMap(ws){
  var map={};
  shipDbActiveVisibleSections().forEach(function(key, idx){
    map[key]=String(idx+1).padStart(2,'0');
  });
  return map;
}
function setShipDbWorkspace(ws){
  var next=String(ws||'sales').trim();
  if(next==='track') next='sales';
  if(next==='overdue') next='ship';
  if(['sales','ship','quality','tools'].indexOf(next)<0) next='sales';
  shipDbState.workspace=next;
  if(typeof ordersState!=='undefined'){
    ordersState.module=next;
    if(typeof normalizeOrdersTab==='function'){
      ordersState.tab=normalizeOrdersTab(ordersState.tab||'overview');
    }else{
      ordersState.tab=ordersState.tab||'overview';
    }
    if(typeof syncOrdersStateToShipDb==='function') syncOrdersStateToShipDb();
  }else{
    if(!shipDbState.openSections) shipDbState.openSections={};
    shipDbWorkspaceSections(next).forEach(function(key){ shipDbState.openSections[key]=true; });
    if(next==='quality'){
      if(!shipDbState.prefsLoaded && !shipDbState.prefsLoading) loadShipDbCustomerPrefs(true);
      if(!shipDbState.qualityLoaded && !shipDbState.qualityLoading) loadShipDbQuality(true);
    }
  }
  try{
    var area=document.getElementById('contentArea');
    if(area) area.scrollTop=0;
    shipDbState._contentScrollTop=0;
  }catch(e){}
  rerenderShipSampleIfActive();
}
function buildShipDbWorkspaceTabsHtml(meta){
  meta=meta||{};
  /* 新三级壳导航（view-orders.js）；保留函数名供旧调用点兼容 */
  if(typeof buildOrdersShellNavHtml==='function'){
    return buildOrdersShellNavHtml({
      salesBadge: meta.salesBadge || meta.trackBadge || '',
      shipBadge: meta.shipBadge || meta.overdueBadge || '',
      qualityBadge: meta.qualityBadge || '',
      toolsBadge: meta.toolsBadge || ''
    });
  }
  var cur=getShipDbWorkspace();
  var tabs=[
    { key:'sales', label:'销售订单', hint:'发货状态 · OTD', badge:meta.salesBadge||meta.trackBadge||'', badgeClass:meta.trackBadgeClass||'' },
    { key:'ship', label:'船样管理', hint:'数量 · 超周期', badge:meta.shipBadge||meta.overdueBadge||'', badgeClass:meta.overdueBadgeClass||'danger' },
    { key:'quality', label:'交货品质', hint:'测色 · 特殊需求', badge:meta.qualityBadge||'', badgeClass:meta.qualityBadgeClass||'warn' },
    { key:'tools', label:'数据工具', hint:'快照入库', badge:meta.toolsBadge||'', badgeClass:'muted' }
  ];
  var h='<div class="shipdb-workspace-tabs" role="tablist" aria-label="订单管理功能区">';
  tabs.forEach(function(tab){
    var active=cur===tab.key;
    h+='<button type="button" class="shipdb-workspace-tab'+(active?' active':'')+'" role="tab" aria-selected="'+(active?'true':'false')+'" onclick="setShipDbWorkspace(\''+tab.key+'\')">';
    h+='<span class="shipdb-workspace-tab-main">';
    h+='<span class="shipdb-workspace-tab-label">'+escapeHtml(tab.label)+'</span>';
    if(tab.badge) h+='<span class="ship-section-badge'+(tab.badgeClass?' '+tab.badgeClass:'')+'">'+escapeHtml(String(tab.badge))+'</span>';
    h+='</span>';
    h+='<span class="shipdb-workspace-tab-hint">'+escapeHtml(tab.hint)+'</span>';
    h+='</button>';
  });
  h+='</div>';
  return h;
}
function shipDbSectionIsOpen(key){
  if(!shipDbState.openSections) shipDbState.openSections={};
  return !!shipDbState.openSections[key];
}
function toggleShipDbSection(key, evt){
  if(evt){
    var t=evt.target;
    if(t && t.closest && (t.closest('button') || t.closest('input') || t.closest('select') || t.closest('a') || t.closest('.ship-section-tools'))){
      return;
    }
  }
  if(!shipDbState.openSections) shipDbState.openSections={};
  shipDbState.openSections[key]=!shipDbState.openSections[key];
  var section=document.querySelector('.ship-section[data-section="'+key+'"]');
  if(section){
    section.classList.toggle('collapsed', !shipDbState.openSections[key]);
    if(shipDbState.openSections[key]){
      setTimeout(function(){ renderShipDbOrderDonutCharts(); }, 0);
      if(key==='quality'){
        if(!shipDbState.qualityLoaded && !shipDbState.qualityLoading) loadShipDbQuality(true);
        else setTimeout(renderShipDbQualityRingChart, 40);
      }
      if(key==='prefs'){
        if(!shipDbState.prefsLoaded && !shipDbState.prefsLoading) loadShipDbCustomerPrefs(true);
        else setTimeout(renderShipDbPrefsRingChart, 40);
      }
    }
    return;
  }
  rerenderShipSampleIfActive();
}
function shipDbSectionOpen(key, idx, title, subtitle, extras){
  extras=extras||{};
  var isOpen=shipDbSectionIsOpen(key);
  var h='<section class="ship-section'+(isOpen?'':' collapsed')+'" data-section="'+escapeHtml(key)+'">';
  h+='<div class="ship-section-head" onclick="toggleShipDbSection(\''+escapeHtml(key)+'\',event)" role="button" tabindex="0" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();toggleShipDbSection(\''+escapeHtml(key)+'\',event);}">';
  h+='<span class="ship-section-chevron" aria-hidden="true">▶</span>';
  if(idx) h+='<div class="ship-section-idx">'+escapeHtml(String(idx))+'</div>';
  h+='<div style="min-width:0;flex:1">';
  h+='<h3 class="ship-section-title">'+escapeHtml(title||'');
  if(extras.badge) h+='<span class="ship-section-badge'+(extras.badgeClass?' '+extras.badgeClass:'')+'">'+extras.badge+'</span>';
  h+='</h3>';
  if(subtitle) h+='<p class="ship-section-sub">'+subtitle+'</p>';
  h+='</div>';
  if(extras.toolsHtml) h+='<div class="ship-section-tools" onclick="event.stopPropagation()">'+extras.toolsHtml+'</div>';
  h+='</div>';
  h+='<div class="ship-section-body'+(extras.tight?' tight':'')+'">';
  return h;
}
function shipDbSectionClose(){
  return '</div></section>';
}
function renderShipDbView(){
  var contentArea=document.getElementById('contentArea');
  var prevScrollTop=0;
  if(shipDbState._contentScrollTop!=null){
    prevScrollTop=shipDbState._contentScrollTop;
  }else if(contentArea){
    prevScrollTop=contentArea.scrollTop||0;
  }
  var offline=isShipDbOfflineMode();
  var snapshots=shipDbState.snapshots||[];
  var currentOrders=shipDbState.allOrders||[];
  var salesSourceOrders=(currentOrders||[]).concat(shipDbState.baselineClosedOrders||[]);
  var cycleMonitor=buildShipDbCycleMonitor(currentOrders);
  var productionMonitor=buildShipDbProductionMonitor(currentOrders);
  var salesOrderList=buildShipDbSalesOrderList(salesSourceOrders);
  var displaySalesOrders=getShipDbDisplaySalesOrders(salesOrderList);
  var customerBlocks=buildShipDbCustomerBlocks(currentOrders);
  var productList=buildShipDbProductList(currentOrders);
  var displayProducts=getShipDbDisplayProducts(productList);
  var timelineOrders=groupShipDbTimelineOrders(shipDbState.timelineTracks||[]);
  var currentSnapshot=snapshots.find(function(item){ return item.snapshot_date===shipDbState.snapshotDate; }) || null;
  window._shipDbCustomerBlocks=customerBlocks;
  window._shipDbProductionMonitor=productionMonitor;
  window._shipDbSalesOrders=displaySalesOrders;
  window._shipDbSalesOrderSource=salesOrderList;
  window._shipDbProducts=displayProducts;
  window._shipDbProductSource=productList;
  var overdueSourceOrders=cycleMonitor.overdueOrders||[];
  var overdueDisplayOrders=getShipDbOverdueDisplayOrders(overdueSourceOrders);
  window._shipDbOverdueOrders=overdueDisplayOrders;
  window._shipDbOverdueSourceOrders=overdueSourceOrders;
  var overdueStageOptions=[];
  overdueSourceOrders.forEach(function(item){
    var stage=String(item.stage_name||'待匹配');
    if(overdueStageOptions.indexOf(stage)<0) overdueStageOptions.push(stage);
  });
  overdueStageOptions.sort(function(a,b){ return a.localeCompare(b, 'zh-Hans-CN'); });
  window._shipDbOverdueStageOptions=overdueStageOptions;

  var overdueTotal=(cycleMonitor.domesticOverdueOrders||0)+(cycleMonitor.foreignOverdueOrders||0);
  var openSalesCount=salesOrderList.filter(function(item){ return !item.isClosed; }).length;
  var shippedSalesCount=salesOrderList.filter(function(item){ return !!item.isClosed; }).length;
  var partialSalesCount=salesOrderList.filter(function(item){ return !item.isClosed && !!item.isPartial; }).length;
  var bottleneckSalesCount=salesOrderList.filter(function(item){ return !item.isClosed && item.isBottleneck; }).length;
  var otdSummary=summarizeShipDbSalesOrderOtd(salesOrderList);
  var specialCount=(shipDbState.prefsSummary&&shipDbState.prefsSummary.special_count)||0;
  var shipQtySummary=buildShipDbSummary(currentOrders);

  /* 无快照时自动落到数据工具 */
  if(!snapshots.length && !offline){
    if(!shipDbState.openSections) shipDbState.openSections={};
    shipDbState.openSections.tools=true;
    shipDbState.workspace='tools';
    if(typeof ordersState!=='undefined'){
      ordersState.module='tools';
      ordersState.tab='overview';
    }
  }
  if(typeof syncOrdersStateToShipDb==='function') syncOrdersStateToShipDb();
  var shipWs=getShipDbWorkspace();
  var shipSecIdx=shipDbWorkspaceSectionIndexMap(shipWs);
  function shipWsOn(key){ return !!shipSecIdx[key]; }
  function shipWsIdx(key){ return shipSecIdx[key]||''; }

  var h='<div class="om-page shipdb-page">';
  h+='<div class="shipdb-page-head om-page-head">';
  h+='<div class="shipdb-page-head-main">';
  h+='<h2 class="shipdb-page-title om-page-title">订单管理</h2>';
  h+='<div class="shipdb-page-meta om-page-meta">当前快照：'+escapeHtml(shipDbState.snapshotDate||'-')+(currentSnapshot?(' · '+escapeHtml(currentSnapshot.source_file_name||'-')):'')+(offline?' · 离线快照':'')+'</div>';
  h+='</div>';
  h+='<div class="shipdb-page-actions om-page-actions">';
  if(!offline){
    h+='<button class="btn btn-sm btn-primary" onclick="refreshShipDbView()" '+(shipDbState.loadingSnapshots?'disabled':'')+'>'+(shipDbState.loadingSnapshots?'刷新中...':'刷新快照')+'</button>';
  }
  if((store.shipSample&&store.shipSample.loaded)||snapshots.length===0){
    h+='<button class="btn btn-sm" onclick="switchOrdersToLegacyExcel()" title="仅产品聚合的 Excel 船样页">Excel 船样原版</button>';
  }
  h+='</div></div>';
  if(offline){
    h+='<div class="alert-box" style="margin-bottom:14px"><h4 style="color:var(--primary)">当前是离线导出版</h4><p style="font-size:12px;color:var(--text-dim)">离线版仅保留当前快照浏览，不支持实时拉取订单全链路时间线。</p></div>';
  }
  if(shipDbState.error){
    h+='<div class="alert-box" style="margin-bottom:14px"><h4 style="color:var(--danger)">数据库接口异常</h4><p style="font-size:12px;color:var(--text-dim)">'+escapeHtml(shipDbState.error)+'</p></div>';
  }
  if(shipDbState.loadingSnapshots && !shipDbState.initialized){
    h+='<div class="om-skeleton"><div class="om-skel-line w60"></div><div class="om-skel-cards"><i></i><i></i><i></i><i></i></div><div class="om-skel-line"></div><p class="om-muted" style="margin-top:8px">正在读取本地订单快照（ship_tracking.db）…</p></div></div>';
    document.getElementById('contentArea').innerHTML=h;
    return;
  }
  if(shipDbState.loadingOrders){
    h+='<div class="alert-box" style="margin-bottom:14px"><h4 style="color:var(--primary)">正在加载订单…</h4><p style="font-size:12px;color:var(--text-dim)">快照 '+escapeHtml(shipDbState.snapshotDate||'')+'</p></div>';
  }

  h+=buildShipDbWorkspaceTabsHtml({
    salesBadge: openSalesCount? (openSalesCount+' 未闭环') : '',
    trackBadge: openSalesCount? (openSalesCount+' 未闭环') : '',
    shipBadge: overdueTotal? (overdueTotal+' 超期') : '',
    overdueBadge: overdueTotal? (overdueTotal+' 超期') : '',
    overdueBadgeClass: overdueTotal>0?'danger':'muted',
    qualityBadge: specialCount? ('特殊 '+specialCount) : '',
    qualityBadgeClass: specialCount>0?'warn':'muted',
    toolsBadge: snapshots.length? (snapshots.length+' 快照') : '待入库'
  });

  if(!snapshots.length){
    h+='<div class="alert-box" style="margin-bottom:14px"><h4 style="color:var(--warning)">本地还没有船样快照</h4><p style="font-size:12px;color:var(--text-dim)">请先到「数据工具」导入船样报表；导入后即可做销售订单、超周期预警与品质清单。</p>';
    if(shipWs!=='tools'){
      h+='<p style="margin-top:8px"><button class="btn btn-sm btn-primary" onclick="setOrdersModule(\'tools\')">前往数据工具</button></p>';
    }
    h+='</div>';
  }

  if(typeof buildOrdersDeferredPanelHtml==='function'){
    h+=buildOrdersDeferredPanelHtml();
  }

  /* 总览仪表盘：销售/船样/品质（正式版入口，替代堆叠 section） */
  if(snapshots.length && typeof isOrdersOverviewDashboard==='function' && isOrdersOverviewDashboard() && typeof buildOrdersOverviewDashboardHtml==='function'){
    var dashCtx={
      openSalesCount:openSalesCount,
      shippedSalesCount:shippedSalesCount,
      partialSalesCount:partialSalesCount,
      bottleneckSalesCount:bottleneckSalesCount,
      otdSummary:otdSummary,
      salesOrderList:salesOrderList,
      productList:productList,
      customerBlocks:customerBlocks,
      cycleMonitor:cycleMonitor,
      overdueTotal:overdueTotal,
      overdueOrders:overdueSourceOrders,
      shipQtySummary:shipQtySummary,
      specialCount:specialCount,
      snapshotDate:shipDbState.snapshotDate||''
    };
    window._omDashChannel=typeof buildOrdersChannelAgg==='function'?buildOrdersChannelAgg(salesOrderList):null;
    h+=buildOrdersOverviewDashboardHtml(dashCtx);
  }

  if(snapshots.length && shipWsOn('sales_year')){
    h+=buildShipDbSalesYearSectionHtml();
  }

  if(snapshots.length && shipWsOn('shipqty')){
  var qtyRec=buildShipQtyReconcile(currentOrders);
  var qtyShip=qtyRec.ship||{};
  var qtyInv=qtyRec.inv||{};
  window._shipQtyReconcile=qtyRec;
  h+=shipDbSectionOpen('shipqty',shipWsIdx('shipqty'),'船样数量总览与对照','船样报表未发完 / 已匹配 / 二次占用，对照库存 ZPPR013 船样列与 ZMMR001 SD 一次·二次占用。',{
    badge:'未发完 '+fmt(qtyShip.unshippedQty||0,0)+' kg',
    badgeClass:(qtyShip.unshippedQty||0)>0?'warn':''
  });
  h+='<div class="kpi-row" style="grid-template-columns:repeat(6,1fr)">';
  h+=kpiCard('未发完数量',fmt(qtyShip.unshippedQty||0,1),'kg','primary','船样报表「未发货数量」合计（原值，非估算）');
  h+=kpiCard('已匹配未发货',fmt(qtyShip.matchedUnshippedQty||0,1),'kg','warning','已匹配未发货数量');
  h+=kpiCard('成品未发货',fmt(qtyShip.finishedUnshippedQty||0,1),'kg','warning','成品未发货数量');
  h+=kpiCard('二次占用',fmt(qtyShip.secondReservedQty||0,1),'kg','purple','船样报表二次占用数量');
  h+=kpiCard('一次匹配二次未匹配',fmt(qtyShip.firstMatchSecondUnmatchQty||0,1),'kg','purple','一次匹配二次未匹配数量');
  h+=kpiCard('未发完行数',String(qtyShip.openOrders||0),'行','primary','unshipped_qty > 0 的订单行');
  h+='</div>';
  h+='<div class="kpi-row" style="grid-template-columns:repeat(4,1fr)">';
  h+=kpiCard('ZPPR 船样数量',fmt(qtyInv.shipQtyKg||0,1),'kg',(qtyInv.shipQtyKg||0)>0?'success':'warning',qtyInv.zpprSource?('来源 '+qtyInv.zpprSource):'库存深挖未加载或报表无船样列');
  h+=kpiCard('ZMMR 船样占用',fmt(qtyInv.shipOccupyKg||0,1),'kg',(qtyInv.shipOccupyKg||0)>0?'success':'warning',qtyInv.zmmrSource?('来源 '+qtyInv.zmmrSource):'无 Z400/Z500 深挖');
  h+=kpiCard('ZMMR SD一次+二次',fmt(qtyInv.sdOccupyKg||0,1),'kg','primary','8301+4101 库位 SD 占用合计');
  h+=kpiCard('船样 二次+一次缺口',fmt(round2((qtyShip.secondReservedQty||0)+(qtyShip.firstMatchSecondUnmatchQty||0)),1),'kg','purple','对照 SD 占用的船样侧近似');
  h+='</div>';
  h+='<div class="alert-box" style="margin:4px 0 12px">';
  h+='<h4 style="color:var(--primary);margin-bottom:6px">口径说明</h4>';
  h+='<ul style="margin:0;padding-left:18px;font-size:12px;color:var(--text-dim);line-height:1.7">';
  h+='<li><b>未发完</b> = 船样报表「未发货数量」，与 SAP 导出一致；今日快照合计约 '+fmt(qtyShip.unshippedQty||0,0)+' kg，不是页面算大的。</li>';
  h+='<li><b>ZPPR013 船样列</b> 看库存结构占用；当前日常 KUCUN 多为旧布局（无「船样数量」列）时这里会是 0。</li>';
  h+='<li><b>ZMMR001 船样占用</b> 若导出列为空则也为 0；真正有数的是 <b>SD 第一次占用 + SD 二次占用</b>（全部销售订单，不单船样）。</li>';
  h+='</ul>';
  if((qtyRec.notes||[]).length){
    h+='<div style="margin-top:8px;font-size:12px;color:var(--warning)">';
    qtyRec.notes.forEach(function(note){ h+='<div>· '+escapeHtml(note)+'</div>'; });
    h+='</div>';
  }
  h+='</div>';
  h+='<div class="table-box" style="margin:0;border:none;box-shadow:none"><h3 style="font-size:13px;margin:0 0 8px">产品级差额（优先看 SD 对照差）</h3>';
  h+='<div class="table-wrap pack-drawer-table-wrap"><table style="border-collapse:separate"><thead><tr>';
  h+='<th>旧物料号</th><th>品名</th><th class="num">船样未发完</th><th class="num">二次+一次缺口</th><th class="num">ZPPR船样</th><th class="num">ZMMR船样占</th><th class="num">ZMMR SD</th><th class="num">未发−ZPPR</th><th class="num">船样缺口−SD</th>';
  h+='</tr></thead><tbody>';
  if(!(qtyRec.topDiffs||[]).length){
    h+='<tr><td colspan="9" style="text-align:center;padding:20px;color:var(--text-dim)">暂无对照行</td></tr>';
  }else{
    qtyRec.topDiffs.forEach(function(row){
      var dSd=Number(row.diffSd)||0;
      var dZp=Number(row.diffUnshipZppr)||0;
      h+='<tr>';
      h+='<td style="font-weight:600;white-space:nowrap">'+escapeHtml(row.code)+'</td>';
      h+='<td title="'+escapeHtml(row.name||'')+'" style="white-space:nowrap">'+escapeHtml((row.name||'').slice(0,28))+((row.name||'').length>28?'…':'')+'</td>';
      h+='<td class="num" style="white-space:nowrap">'+fmt(row.unship,1)+'</td>';
      h+='<td class="num" style="white-space:nowrap">'+fmt(row.shipSd,1)+'</td>';
      h+='<td class="num" style="white-space:nowrap">'+fmt(row.zpprShip,1)+'</td>';
      h+='<td class="num" style="white-space:nowrap">'+fmt(row.zmmrShipOcc,1)+'</td>';
      h+='<td class="num" style="white-space:nowrap">'+fmt(row.zmmrSd,1)+'</td>';
      h+='<td class="num" style="white-space:nowrap;color:'+(Math.abs(dZp)>50?'var(--warning)':'inherit')+'">'+fmt(dZp,1)+'</td>';
      h+='<td class="num" style="white-space:nowrap;color:'+(Math.abs(dSd)>50?'var(--danger)':'inherit')+'">'+fmt(dSd,1)+'</td>';
      h+='</tr>';
    });
  }
  h+='</tbody></table></div>';
  h+='<div style="font-size:11px;color:var(--text-dim);margin-top:8px">单位均为 kg。库存侧由吨×1000 换算。若 ZPPR/ZMMR 列全 0，先确认库存报表已导入且含（二）/（四）页签。</div>';
  h+='</div>';
  h+=shipDbSectionClose();
  }

  if(snapshots.length && shipWsOn('cycle')){
  h+=shipDbSectionOpen('cycle',shipWsIdx('cycle'),'周期监控总览','未发完订单从匹配日起计龄；内贸超 30 天、外贸超 45 天进入预警。',{
    badge:'未发完 '+(cycleMonitor.openOrders||0)+' 单',
    badgeClass:overdueTotal>0?'danger':''
  });
  h+='<div class="kpi-row" style="grid-template-columns:repeat(4,1fr)">';
  h+=kpiCard('未发完订单',String(cycleMonitor.openOrders||0),'单','primary','当前快照中未发货数量仍大于 0');
  h+=kpiCard('未发完数量',fmt(cycleMonitor.openQty||0,1),'kg','primary','未发货数量汇总');
  h+=kpiCard('内贸超 30 天',String(cycleMonitor.domesticOverdueOrders||0),'单','danger','按匹配日期持续计龄');
  h+=kpiCard('外贸超 45 天',String(cycleMonitor.foreignOverdueOrders||0),'单','danger','按匹配日期持续计龄');
  h+='</div>';
  h+=shipDbSectionClose();
  }

  if(snapshots.length && shipWsOn('overdue')){
  h+=shipDbSectionOpen('overdue',shipWsIdx('overdue'),'超周期订单清单','点击行或「查看全链路」展开详情；可用筛选栏过滤，点表头排序，点 ▾ 勾选筛选。',{
    tight:true,
    badge:overdueTotal+' 单',
    badgeClass:overdueTotal>0?'danger':'muted'
  });
  h+='<div id="shipDbOverdueTableRoot">';
  h+='<div data-overdue-toolbar-host style="padding-top:12px">';
  if(overdueSourceOrders.length){
    h+=buildShipDbOverdueToolbarHtml(overdueSourceOrders, overdueDisplayOrders, overdueStageOptions);
  }
  h+='</div>';
  h+='<div class="table-wrap"><table><thead><tr>';
  h+=shipDbOverdueSortTh('order_key','订单主线');
  h+=shipDbOverdueSortTh('customer_name','客户');
  h+=shipDbOverdueSortTh('material_desc','产品');
  h+=shipDbOverdueSortTh('shipping_channel_type','渠道');
  h+=shipDbOverdueSortTh('match_date','匹配日期');
  h+=shipDbOverdueSortTh('match_age_days','周期天数');
  h+=shipDbOverdueSortTh('shipping_cycle_limit_days','规则');
  h+=shipDbOverdueSortTh('unshipped_qty','未发货数量');
  h+=shipDbOverdueSortTh('stage_name','当前阶段');
  h+='<th>操作</th>';
  h+='</tr></thead><tbody>';
  if(!overdueSourceOrders.length){
    h+='<tr><td colspan="10" style="text-align:center;padding:24px;color:var(--text-dim)">当前快照下暂无超周期订单</td></tr>';
  }else{
    h+=buildShipDbOverdueTableBodyHtml(overdueDisplayOrders);
  }
  h+='</tbody></table></div></div>';
  h+=shipDbSectionClose();
  }

  if(snapshots.length && shipWsOn('sales')){
  var salesFilterOpts=getShipDbSalesOrderFilterOptions(salesOrderList);
  var salesTools=(!offline)
    ? ('<button class="btn btn-sm" onclick="importShipDbSalesBaseline()" '+(shipDbState.salesBaselineImportBusy?'disabled':'')+'>'+(shipDbState.salesBaselineImportBusy?'同步中...':'同步销售/交货')+'</button>'
      +'<button class="btn btn-sm" onclick="importShipDbProductionLink()" '+(shipDbState.productionImportBusy?'disabled':'')+'>'+(shipDbState.productionImportBusy?'同步中...':'同步拼混/产量')+'</button>')
    : '';
  h+=shipDbSectionOpen('sales',shipWsIdx('sales'),'销售订单跟踪','以销售订单为基准：船样补过程，交货单闭环已发货。默认看「未闭环」；OTD 按订单创建日（内贸30/外贸45）。',{
    toolsHtml:salesTools,
    tight:true,
    badge:openSalesCount+' 未闭环 · '+shippedSalesCount+' 已发 · OTD '+(otdSummary.overallRate!=null?(otdSummary.overallRate+'%'):'-'),
    badgeClass:(otdSummary.overdue||0)>0?'warn':''
  });
  h+='<div id="shipDbSalesOrderTableRoot">';
  if(!hasShipDbProductionSynced() && !productionMonitor.dataReady){
    h+='<div class="alert-box" style="margin:12px 16px 0"><h4 style="color:var(--warning)">'+(shipDbState.productionImportBusy?'正在同步拼混/产量...':'尚未同步拼混/产量')+'</h4>';
    h+='<p style="font-size:12px;color:var(--text-dim)">仍可先筛选销售单；同步 `PINHUN`/`CHANLIANG` 后会填充单罐、已产与生产时间轴。</p>';
    if(shipDbState.productionMetaError){
      h+='<p style="font-size:12px;color:var(--danger);margin-top:8px">原因：'+escapeHtml(shipDbState.productionMetaError)+'</p>';
    }
    h+='</div>';
  }
  h+='<div class="kpi-row" style="grid-template-columns:repeat(5,1fr);margin:12px 16px 10px">';
  h+='<div class="kpi-card primary" onclick="onOrdersSalesKpiFilter(\'all\')" title="筛选未闭环"><div class="kpi-label">未闭环销售单</div><div class="kpi-value">'+String(openSalesCount||0)+'<span style="font-size:12px;font-weight:400"> 单</span></div><div class="kpi-sub">含未发、部分发货</div></div>';
  h+='<div class="kpi-card warning" onclick="onOrdersSalesKpiFilter(\'partial\')" title="筛选部分发货"><div class="kpi-label">部分发货</div><div class="kpi-value">'+String(partialSalesCount||0)+'<span style="font-size:12px;font-weight:400"> 单</span></div><div class="kpi-sub">已发&gt;0 且未发&gt;0</div></div>';
  h+='<div class="kpi-card success" onclick="onOrdersSalesKpiFilter(\'shipped\')" title="筛选已发货"><div class="kpi-label">已发货</div><div class="kpi-value">'+String(shippedSalesCount||0)+'<span style="font-size:12px;font-weight:400"> 单</span></div><div class="kpi-sub">baseline/阶段闭环</div></div>';
  h+='<div class="kpi-card '+(otdSummary.overdue>0?'danger':'success')+'" onclick="onOrdersSalesKpiFilter(\'otd_overdue\')" title="筛选 OTD 超时"><div class="kpi-label">整体OTD</div><div class="kpi-value">'+(otdSummary.overallRate!=null? (otdSummary.overallRate+'%') : '-')+'</div><div class="kpi-sub">超时 '+(otdSummary.overdue||0)+' 单 · 创建日口径</div></div>';
  h+='<div class="kpi-card warning" onclick="onOrdersSalesKpiFilter(\'bottleneck\')" title="筛选生产卡点"><div class="kpi-label">生产卡点</div><div class="kpi-value">'+String(bottleneckSalesCount||0)+'<span style="font-size:12px;font-weight:400"> 单</span></div><div class="kpi-sub">一次缺口 / 待产量</div></div>';
  h+='</div>';
  h+='<div style="font-size:11px;color:var(--text-dim);padding:0 16px 8px">口径：以最新「销售订单」为准；船样补匹配过程；交货单命中则闭环进「已发货」。「未闭环」≠物流在途：指订单尚未发完/未结案；「部分发货」= shippedQty&gt;0 且 openQty&gt;0（posted_shipped_qty/unshipped_qty）。点击 KPI 将跳转明细并带上对应筛选。</div>';
  h+='<div data-sales-toolbar-host style="padding-top:0">';
  if(salesOrderList.length){
    h+=buildShipDbSalesOrderToolbarHtml(salesOrderList, displaySalesOrders, salesFilterOpts);
  }
  h+='</div>';
  h+='<div class="table-wrap"><table><thead><tr>';
  h+=shipDbSalesOrderSortTh('salesDocumentNo','销售凭证号');
  h+=shipDbSalesOrderSortTh('orderCreatedDate','订单创建');
  h+=shipDbSalesOrderSortTh('customerName','客户');
  h+=shipDbSalesOrderSortTh('channelName','渠道');
  h+=shipDbSalesOrderSortTh('salesOrderQty','销售订单量');
  h+=shipDbSalesOrderSortTh('shippedQty','已发货');
  h+=shipDbSalesOrderSortTh('lineCount','匹配行');
  h+=shipDbSalesOrderSortTh('openQty','未发货');
  h+=shipDbSalesOrderSortTh('firstGapQty','一次缺口');
  h+=shipDbSalesOrderSortTh('primaryStage','阶段');
  h+=shipDbSalesOrderSortTh('otdLabel','OTD');
  h+=shipDbSalesOrderSortTh('linkLabel','生产关联');
  h+=shipDbSalesOrderSortTh('attentionLabel','关注');
  h+='<th>操作</th>';
  h+='</tr></thead><tbody>';
  if(!salesOrderList.length){
    h+='<tr><td colspan="14" style="text-align:center;padding:24px;color:var(--text-dim)">当前快照暂无未闭环销售单</td></tr>';
  }else{
    h+=buildShipDbSalesOrderTableBodyHtml(displaySalesOrders);
  }
  h+='</tbody></table></div></div>';
  h+=shipDbSectionClose();
  }

  if(snapshots.length && shipWsOn('product')){
  var productTools='<input type="text" value="'+escapeHtml(shipDbState.productKeyword||'')+'" oninput="setShipDbProductKeyword(this.value)" placeholder="搜索产品 / 客户 / 订单号" style="width:min(280px,100%);padding:8px 12px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px;font-family:var(--font)">';
  if(shipDbState.productKeyword){
    productTools+='<button class="btn btn-sm" onclick="setShipDbProductKeyword(\'\')">清空</button>';
  }
  h+=shipDbSectionOpen('product',shipWsIdx('product'),'产品总览','按产品聚合当前快照订单；点击行可展开订单明细、全链路与拼混→产量。',{
    toolsHtml:productTools,
    tight:true,
    badge:productList.length+' 个产品',
    badgeClass:'muted'
  });
  h+='<div id="shipDbProductTableRoot">';
  h+='<div data-product-count style="font-size:12px;color:var(--text-dim);padding:12px 16px 8px">当前显示 '+displayProducts.length+' / '+productList.length+' 个产品，点击表头可排序，点 ▾ 可下拉筛选'+(shipColFiltersActive(shipDbState.productColFilters)?' <button type="button" class="btn btn-sm col-filter-clear" data-product-col-clear>清空列筛</button>':'')+'</div>';
  h+='<div class="table-wrap"><table><thead><tr>';
  h+=shipDbProductSortTh('code','产品编码');
  h+=shipDbProductSortTh('name','产品名称');
  h+=shipDbProductSortTh('orderCount','订单数');
  h+=shipDbProductSortTh('matchedUnshippedQty','已匹配未发货');
  h+=shipDbProductSortTh('mixingQty','拼混中');
  h+=shipDbProductSortTh('readyQty','可直接发货');
  h+=shipDbProductSortTh('overdueQty','超周期');
  h+=shipDbProductSortTh('earliestMatchDate','最早匹配');
  h+=shipDbProductSortTh('oldestAgeDays','最长账龄');
  h+=shipDbProductSortTh('channelSummary','渠道');
  h+=shipDbProductSortTh('statusLabel','状态');
  h+='</tr></thead><tbody>';
  h+=buildShipDbProductTableBodyHtml(displayProducts);
  h+='</tbody></table></div></div>';
  h+=shipDbSectionClose();
  }

  if(snapshots.length && shipWsOn('customer')){
  h+=shipDbSectionOpen('customer',shipWsIdx('customer'),'客户订单分布','点击客户卡片打开订单详情；超期客户左侧红条加粗，优先处理。',{
    badge:customerBlocks.length+' 家客户',
    badgeClass:'muted'
  });
  h+='<div class="shipdb-customer-grid">';
  if(!customerBlocks.length){
    h+='<div class="shipdb-customer-card is-empty"><div class="shipdb-customer-name">暂无客户数据</div><div class="shipdb-customer-meta">当前快照下没有可展示的客户订单</div></div>';
  }else{
    customerBlocks.forEach(function(item, idx){
      var ovMain=item.overdueOrders||0;
      var ovOrder=item.overdueOrderCount||0;
      var tone=ovMain>=10?'critical':(ovMain>=6?'high':(ovMain>=3?'mid':(ovMain>0?'low':'')));
      h+='<button type="button" class="shipdb-customer-card'+(tone?' is-overdue-'+tone:'')+'" onclick="showShipDbCustomerBlockDrawer('+idx+')">';
      h+='<div class="shipdb-customer-card-top">';
      h+='<div class="shipdb-customer-name">'+escapeHtml(item.customerName||'-')+'</div>';
      if(ovOrder>0) h+='<span class="shipdb-customer-flag">超期 '+ovOrder+'</span>';
      h+='</div>';
      h+='<div class="shipdb-customer-soldto">'+escapeHtml(item.soldToParty||'未识别售达方')+'</div>';
      h+='<div class="shipdb-customer-metrics">';
      h+='<div><span class="shipdb-customer-metric-val">'+String(item.orderCount||0)+'</span><span class="shipdb-customer-metric-lbl">订单</span></div>';
      h+='<div><span class="shipdb-customer-metric-val">'+fmt(item.openQty||0,0)+'</span><span class="shipdb-customer-metric-lbl">未发 kg</span></div>';
      h+='<div><span class="shipdb-customer-metric-val'+(ovMain>0?' is-danger':'')+'">'+String(ovMain)+'</span><span class="shipdb-customer-metric-lbl">超期主线</span></div>';
      h+='</div>';
      h+='</button>';
    });
  }
  h+='</div>';
  h+=shipDbSectionClose();
  }

  if(snapshots.length && shipWsOn('timeline')){
  h+=shipDbSectionOpen('timeline',shipWsIdx('timeline'),'单订单全链条','输入销售单号：优先展示船样过程；历史已发货单按销售创建 + 交货单合成最小链条。',{
    badge:shipDbState.timelineKeyword?(timelineOrders.length+' 条命中'):'按需查询',
    badgeClass:'muted'
  });
  h+='<div style="display:grid;grid-template-columns:minmax(280px,1fr) auto auto;gap:8px;margin-bottom:10px">';
  h+='<input type="text" value="'+escapeHtml(shipDbState.timelineKeyword||'')+'" oninput="setShipDbTimelineKeyword(this.value)" onkeydown="if(event.key===\'Enter\'){searchShipDbTimeline();}" placeholder="例如：1000123991 或完整订单主线" style="padding:9px 12px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
  h+='<button class="btn btn-sm btn-primary" onclick="searchShipDbTimeline()" '+(shipDbState.loadingTimeline?'disabled':'')+'>'+(shipDbState.loadingTimeline?'查询中...':'查询链路')+'</button>';
  h+='<button class="btn btn-sm" onclick="clearShipDbTimeline()">清空</button>';
  h+='</div>';
  if(!shipDbState.timelineKeyword){
    h+='<div class="alert-box"><h4 style="color:var(--primary)">先输入一个订单</h4><p style="font-size:12px;color:var(--text-dim)">建议直接输入销售单号。同一销售单拆成多条主线时会一起展示。</p></div>';
  }else if(shipDbState.loadingTimeline){
    h+='<div class="alert-box"><h4 style="color:var(--primary)">正在拉取订单时间线...</h4><p style="font-size:12px;color:var(--text-dim)">会按快照日期展示占用成品库、拼混计划、二次匹配或已发货。</p></div>';
  }else if(!timelineOrders.length){
    h+='<div class="alert-box"><h4 style="color:var(--warning)">没有找到对应订单</h4><p style="font-size:12px;color:var(--text-dim)">请尝试完整销售单号或订单主线。</p></div>';
  }else{
    if(shipDbState.timelineSummary){
      h+='<div style="font-size:12px;color:var(--text-dim);margin-bottom:12px">命中 '+String(timelineOrders.length||0)+' 个销售单，拆成 '+String(shipDbState.timelineSummary.track_count||0)+' 条匹配主线。最新快照 '+escapeHtml(shipDbState.timelineSummary.latest_snapshot||'-')+'</div>';
    }
    timelineOrders.forEach(function(orderGroup){
      h+=buildShipDbTimelineOrderGroupHtml(orderGroup, false);
    });
  }
  h+=shipDbSectionClose();
  }

  if(snapshots.length && shipWsOn('prefs')){
  var pSum=shipDbState.prefsSummary||{};
  var pTools=(!offline)
    ? ('<button class="btn btn-sm" onclick="importShipDbQuality()" '+(shipDbState.qualityImportBusy?'disabled':'')+'>'+(shipDbState.qualityImportBusy?'同步中...':'同步 FAHUO')+'</button>'
      +'<button class="btn btn-sm" onclick="loadShipDbCustomerPrefs(true)" '+(shipDbState.prefsLoading?'disabled':'')+'>'+(shipDbState.prefsLoading?'加载中...':'刷新')+'</button>')
    : '';
  var pBadge=(pSum.matched_total!=null)
    ? (String(pSum.matched_total)+' 条 · 特殊 '+(pSum.special_count||0))
    : ((pSum.pair_count||0)?('全量 '+(pSum.pair_count||0)+' 对'):'待加载');
  h+=shipDbSectionOpen('prefs',shipWsIdx('prefs'),'特殊客户需求清单','色相稳定 / 色相偏离 / 强度偏高偏低 / 色相+强度。默认只看特殊候选，点行对照色差环，可复制清单给销售。',{
    toolsHtml:pTools,
    tight:true,
    badge:pBadge,
    badgeClass:(pSum.special_count||0)>0?'warn':'muted'
  });
  if(shipDbState.prefsError){
    h+='<div class="alert-box" style="margin:12px 16px 0"><h4 style="color:var(--warning)">提示</h4><p style="font-size:12px;color:var(--text-dim)">'+escapeHtml(shipDbState.prefsError)+'</p></div>';
  }
  if(!shipDbState.prefsLoaded && !shipDbState.prefsLoading){
    h+='<div class="alert-box" style="margin:12px 16px"><h4 style="color:var(--primary)">进入本页后自动加载</h4><p style="font-size:12px;color:var(--text-dim)">基于交货单 × FAHUO，自动分类可能的特殊客户需求。</p></div>';
  }else if(shipDbState.prefsLoading){
    h+='<div class="alert-box" style="margin:12px 16px"><h4 style="color:var(--primary)">正在汇总特殊需求候选...</h4><p style="font-size:12px;color:var(--text-dim)">首次可能稍慢。</p></div>';
  }else{
    var prefsMode=shipDbState.prefsViewMode||'need';
    var byClass=pSum.by_need_class||{};
    var displayList;
    if(prefsMode==='need'){
      displayList=getShipDbPrefsNeedRows();
      window._shipDbPrefsDisplay=displayList;
      window._shipDbPrefsAggSource=null;
      if(!shipDbState.prefsFocusKey && displayList.length) shipDbState.prefsFocusKey=String(displayList[0].product||'');
    }else{
      var aggAll=buildShipDbPrefsAggRows(shipDbState.prefsRows||[]);
      window._shipDbPrefsAggSource=aggAll;
      displayList=getShipDbDisplayPrefsAgg(aggAll);
      window._shipDbPrefsDisplay=displayList;
      if(!shipDbState.prefsFocusKey && displayList.length) shipDbState.prefsFocusKey=String(displayList[0].key||'');
    }
    h+='<div class="kpi-row" style="grid-template-columns:repeat(5,1fr);margin:12px 16px 8px">';
    h+=kpiCard('特殊候选',String(pSum.special_count||0),'条','warning','全部特殊');
    h+=kpiCard('色相稳定',String(byClass.color_stable||0),'条','danger','多批稳特殊区');
    h+=kpiCard('色相偏离',String(byClass.color||0),'条','warning','离多数区');
    h+=kpiCard('强度偏高',String(byClass.strength_high||0),'条','danger','相对中位≥4');
    h+=kpiCard('色相+强度',String(byClass.both||0),'条','danger','双特殊');
    h+='</div>';
    h+=buildShipDbPrefsFilterBarHtml();
    h+='<div id="shipDbPrefsTableRoot">';
    if(prefsMode==='need'){
      h+='<div data-prefs-count style="font-size:11px;color:var(--text-dim);padding:0 16px 6px">特殊需求候选 '+displayList.length+' 条，点行看明细 · 可「复制清单」'+(shipColFiltersActive(shipDbState.prefsColFilters)?' <button type="button" class="btn btn-sm col-filter-clear" data-prefs-col-clear>清空列筛</button>':'')+'</div>';
      h+='<div style="display:grid;grid-template-columns:minmax(520px,1.25fr) minmax(300px,0.85fr);gap:12px;padding:4px 16px 14px">';
      h+='<div class="table-wrap pack-drawer-table-wrap" style="max-height:min(56vh,560px)"><table class="pack-drawer-table"><thead><tr>';
      h+=shipDbPrefsSortTh('need_class_label','分类');
      h+=shipDbPrefsSortTh('flag_label','优先级');
      h+=shipDbPrefsSortTh('product','产品');
      h+=shipDbPrefsSortTh('customer','客户');
      h+=shipDbPrefsSortTh('need_summary','特殊点');
      h+=shipDbPrefsSortTh('n_lots','批次');
      h+=shipDbPrefsSortTh('avg_strength','强度');
      h+=shipDbPrefsSortTh('strength_delta','强度Δ');
      h+=shipDbPrefsSortTh('offset','离多数区');
      h+=shipDbPrefsSortTh('trade','渠道');
      h+=shipDbPrefsSortTh('sales_group','销售组');
      h+='<th></th>';
      h+='</tr></thead><tbody>';
      h+=buildShipDbPrefsNeedTableBodyHtml(displayList);
      h+='</tbody></table></div>';
    }else{
      var modeLabel=prefsMode==='customer'?'客户':'产品';
      h+='<div data-prefs-count style="font-size:11px;color:var(--text-dim);padding:0 16px 6px">当前显示 '+displayList.length+' 个'+modeLabel+'（明细对 '+(pSum.matched_total||0)+'）'+(shipColFiltersActive(shipDbState.prefsColFilters)?' <button type="button" class="btn btn-sm col-filter-clear" data-prefs-col-clear>清空列筛</button>':'')+'</div>';
      h+='<div style="display:grid;grid-template-columns:minmax(420px,1.15fr) minmax(320px,0.95fr);gap:12px;padding:4px 16px 14px">';
      h+='<div class="table-wrap pack-drawer-table-wrap" style="max-height:min(52vh,520px)"><table class="pack-drawer-table"><thead><tr>';
      h+=shipDbPrefsSortTh('flag_label','标记');
      if(prefsMode==='product'){
        h+=shipDbPrefsSortTh('product','产品');
        h+=shipDbPrefsSortTh('desc','品名');
        h+=shipDbPrefsSortTh('pair_count','客户数');
      }else{
        h+=shipDbPrefsSortTh('customer','客户');
        h+=shipDbPrefsSortTh('pair_count','产品数');
      }
      h+=shipDbPrefsSortTh('special_count','特殊');
      h+=shipDbPrefsSortTh('testing_system','监测体系');
      h+=shipDbPrefsSortTh('trade','渠道');
      h+=shipDbPrefsSortTh('dir_summary','主方向');
      h+=shipDbPrefsSortTh('qty','量kg');
      h+=shipDbPrefsSortTh('max_offset','色相偏移');
      h+=shipDbPrefsSortTh('max_strength_delta','强度Δ');
      h+='<th></th>';
      h+='</tr></thead><tbody>';
      h+=buildShipDbPrefsTableBodyHtml(displayList);
      h+='</tbody></table></div>';
    }
    h+='<div style="position:relative;background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:10px;min-height:360px;height:min(56vh,560px)">';
    h+='<div data-prefs-chart-title style="position:absolute;top:10px;left:12px;right:12px;z-index:2;font-size:11px;color:var(--text-dim)">产品 '+(escapeHtml(shipDbState.prefsFocusKey||'（点行查看）'))+' · 同品客户色差环</div>';
    h+='<div id="chartShipPrefsRingEmpty" style="display:none;position:absolute;inset:0;align-items:center;justify-content:center;color:var(--text-dim);font-size:12px;padding:16px;text-align:center;pointer-events:none"></div>';
    h+='<canvas id="chartShipPrefsRing"></canvas></div>';
    h+='</div></div>';
  }
  h+=shipDbSectionClose();
  }

  if(snapshots.length && shipWsOn('quality')){
  var qSum=shipDbState.qualitySummary||{};
  var qMeta=shipDbState.qualityMeta||{};
  var qRows=shipDbState.qualityRows||[];
  var qBands=qSum.de_bands||{};
  var qTools=(!offline)
    ? ('<button class="btn btn-sm" onclick="importShipDbQuality()" '+(shipDbState.qualityImportBusy?'disabled':'')+'>'+(shipDbState.qualityImportBusy?'同步中...':'同步 FAHUO 品质')+'</button>'
      +'<button class="btn btn-sm" onclick="loadShipDbQuality(true)" '+(shipDbState.qualityLoading?'disabled':'')+'>'+(shipDbState.qualityLoading?'加载中...':'刷新')+'</button>')
    : '';
  var qBadge=(qSum.row_count!=null)
    ? ((shipDbState.qualityToneLabel||'冲淡')+' · '+qSum.row_count+' 行 · '+(qSum.with_ring_count||0)+' 可画环')
    : ((qMeta.quality_count||0)?'已入库 '+(qMeta.quality_count||0)+' 批':'待同步');
  h+=shipDbSectionOpen('quality',shipWsIdx('quality'),'交货品质追溯','订单×交货批次联查 FAHUO 测色：以色差平面（Δa–Δb 环）看每单每批相对标样的偏色。',{
    toolsHtml:qTools,
    tight:true,
    badge:qBadge,
    badgeClass:(qSum.with_ring_count||0)>0?'':'muted'
  });
  if(shipDbState.qualityError){
    h+='<div class="alert-box" style="margin:12px 16px 0"><h4 style="color:var(--warning)">品质数据提示</h4><p style="font-size:12px;color:var(--text-dim)">'+escapeHtml(shipDbState.qualityError)+'</p></div>';
  }
  if(!shipDbState.qualityLoaded && !shipDbState.qualityLoading){
    h+='<div class="alert-box" style="margin:12px 16px"><h4 style="color:var(--primary)">进入本页后自动加载，或先同步 FAHUO</h4><p style="font-size:12px;color:var(--text-dim)">数据来自 `FAHUO_*.XLSX`（ZPPR008）；需已同步交货单。</p></div>';
  }else if(shipDbState.qualityLoading){
    h+='<div class="alert-box" style="margin:12px 16px"><h4 style="color:var(--primary)">正在联查交货品质...</h4><p style="font-size:12px;color:var(--text-dim)">一般几秒内完成。</p></div>';
  }else{
    h+='<div class="kpi-row" style="grid-template-columns:repeat(4,1fr);margin:12px 16px 8px">';
    h+=kpiCard('交货测色行',String(qSum.row_count||0),'行','primary','交货批次命中 FAHUO');
    h+=kpiCard('销售订单',String(qSum.sales_doc_count||0),'单','primary','含测色的销售凭证');
    h+=kpiCard('可画环',String(qSum.with_ring_count||0),'批','success','当前色调有 Δa*/Δb*');
    h+=kpiCard('平均 ΔE*', qSum.avg_de!=null?fmtQualityNum(qSum.avg_de):'-','','success','越小越靠近标样');
    h+='</div>';
    h+='<div style="display:flex;flex-wrap:wrap;gap:8px;padding:0 16px 8px;font-size:11px">';
    [
      ['excellent','优 ≤0.5', qBands.excellent||0],
      ['good','良 ≤1.0', qBands.good||0],
      ['fair','可 ≤1.5', qBands.fair||0],
      ['watch','关注 ≤2.0', qBands.watch||0],
      ['risk','偏超 >2.0', qBands.risk||0]
    ].forEach(function(item){
      h+='<span style="padding:4px 8px;border:1px solid var(--border);border-radius:6px;background:var(--bg)"><span style="color:'+qualityDeBandColor(item[0])+';font-weight:600">'+item[1]+'</span> · '+item[2]+'</span>';
    });
    h+='</div>';
    h+='<div style="font-size:11px;color:var(--text-dim);padding:0 16px 6px;line-height:1.55">用法：下拉选<strong>客户</strong>后，环图自动切到「产品均值」——看该客户各产品色差落在哪一带。</div>';
    h+=buildShipDbQualityToolbarHtml(shipDbState.qualityFilters);
    window._shipDbQualitySource=qRows;
    var displayQualityRows=getShipDbDisplayQualityRows(qRows);
    window._shipDbQualityDisplay=displayQualityRows;
    var chartModeNow=resolveShipDbQualityChartMode();
    var avgRows=chartModeNow==='productAvg'?buildShipDbQualityProductAverages(displayQualityRows):[];
    var matchedTotal=qSum.matched_total||qRows.length;
    h+='<div id="shipDbQualityTableRoot">';
    h+='<div data-quality-count style="font-size:11px;color:var(--text-dim);padding:0 16px 6px">当前显示 '+Math.min(displayQualityRows.length,500)+(displayQualityRows.length>500?'+':'')+' / 已加载 '+qRows.length+' 行（库内命中 '+matchedTotal+'）'+(shipColFiltersActive(shipDbState.qualityColFilters)?' <button type="button" class="btn btn-sm col-filter-clear" data-quality-col-clear>清空列筛</button>':'')+'</div>';
    h+='<div style="display:grid;grid-template-columns:minmax(380px,1.2fr) minmax(400px,1fr);gap:12px;padding:4px 16px 12px">';
    h+='<div style="position:relative;background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:10px;height:min(56vh,560px);min-height:480px">';
    h+='<div style="position:absolute;top:10px;right:12px;z-index:3;display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end;max-width:70%">';
    h+='<span id="chartShipQualityRingSizeHint" style="font-size:10px;color:var(--text-dim)">点大小=强度</span>';
    h+='<span style="font-size:10px;color:var(--text-dim)">滚轮缩放 · 拖拽平移</span>';
    h+='<button type="button" class="btn btn-sm" onclick="event.stopPropagation();resetShipDbQualityRingZoom()">复位缩放</button>';
    h+='</div>';
    h+='<div id="chartShipQualityRingEmpty" style="display:none;position:absolute;inset:0;align-items:center;justify-content:center;color:var(--text-dim);font-size:12px;padding:16px;text-align:center;pointer-events:none"></div>';
    h+='<canvas id="chartShipQualityRing"></canvas></div>';
    h+='<div style="display:flex;flex-direction:column;gap:10px;min-height:480px">';
    if(chartModeNow==='productAvg'){
      h+='<div class="table-wrap" style="max-height:220px;overflow:auto;border:1px solid var(--border);border-radius:8px">';
      h+='<table><thead><tr><th>产品（均值）</th><th>批次</th><th>销售单</th><th>均Δa*</th><th>均Δb*</th><th>均ΔE*</th><th>分档</th><th>均强度</th></tr></thead><tbody>';
      h+=buildShipDbQualityAvgTableBodyHtml(avgRows);
      h+='</tbody></table></div>';
      h+='<div style="font-size:11px;color:var(--text-dim);padding:0 2px">下方为对应交货批次明细</div>';
    }
    h+='<div class="table-wrap" style="flex:1;max-height:'+(chartModeNow==='productAvg'?'320px':'min(56vh,560px)')+';overflow:auto;border:1px solid var(--border);border-radius:8px">';
    h+='<table><thead><tr>';
    h+=shipDbQualitySortTh('sales_document_no','销售单');
    h+=shipDbQualitySortTh('customer','客户');
    h+=shipDbQualitySortTh('product','产品');
    h+=shipDbQualitySortTh('lot_no','批次');
    h+=shipDbQualitySortTh('ring_tone','色调');
    h+=shipDbQualitySortTh('ring_da','Δa*');
    h+=shipDbQualitySortTh('ring_db','Δb*');
    h+=shipDbQualitySortTh('ring_de','ΔE*');
    h+=shipDbQualitySortTh('ring_dl','ΔL*');
    h+=shipDbQualitySortTh('de_band','分档');
    h+=shipDbQualitySortTh('product_grade','等级');
    h+=shipDbQualitySortTh('strength_dilution','强度');
    h+='</tr></thead><tbody>';
    h+=buildShipDbQualityTableBodyHtml(displayQualityRows);
    h+='</tbody></table></div></div></div></div>';
  }
  h+=shipDbSectionClose();
  }

  if(!offline && shipWsOn('tools')){
    h+=shipDbSectionOpen('tools',shipWsIdx('tools'),'数据准备与工具','导入船样快照、同步拼混/产量/品质，并做两日事件对比。',{
      badge:snapshots.length?(snapshots.length+' 个快照'):'待入库',
      badgeClass:snapshots.length?'muted':'warn'
    });
    h+='<div style="display:grid;grid-template-columns:1.15fr 1fr;gap:12px">';
    h+='<div style="background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:12px">';
    h+='<div style="font-weight:600;font-size:13px;margin-bottom:8px;color:var(--text)">快照选择与入库</div>';
    h+='<div style="display:grid;grid-template-columns:1fr 1fr auto;gap:8px;margin-bottom:8px">';
    h+='<select onchange="setShipDbSnapshotDate(this.value)" style="padding:8px 10px;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
    if(!snapshots.length) h+='<option value="">暂无快照</option>';
    snapshots.forEach(function(item){
      h+='<option value="'+escapeHtml(item.snapshot_date)+'" '+(item.snapshot_date===shipDbState.snapshotDate?'selected':'')+'>'+escapeHtml(item.snapshot_date)+' | '+escapeHtml(item.source_file_name||'-')+'</option>';
    });
    h+='</select>';
    h+='<input type="text" value="'+escapeHtml(shipDbState.importFile||'')+'" oninput="shipDbState.importFile=this.value" placeholder="报表路径，如 1.数据源/船样/船样.xlsx" style="padding:8px 10px;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
    h+='<input type="date" value="'+escapeHtml(shipDbState.importDate||'')+'" onchange="shipDbState.importDate=this.value" style="padding:8px 10px;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
    h+='</div>';
    h+='<div style="display:flex;gap:8px;flex-wrap:wrap">';
    h+='<button class="btn btn-sm btn-primary" onclick="importShipDbSnapshot()" '+(shipDbState.importBusy?'disabled':'')+'>'+(shipDbState.importBusy?'入库中...':'导入当前报表')+'</button>';
    h+='<button class="btn btn-sm btn-primary" onclick="loadShipDbDefaultSourceFile(true); shipDbState.importDate=formatIsoDate(new Date()); renderShipSample();">识别最新报表</button>';
    h+='<button class="btn btn-sm" onclick="importShipDbProductionLink()" '+(shipDbState.productionImportBusy?'disabled':'')+'>'+(shipDbState.productionImportBusy?'同步中...':'同步拼混/产量')+'</button>';
    h+='<button class="btn btn-sm" onclick="importShipDbQuality()" '+(shipDbState.qualityImportBusy?'disabled':'')+'>'+(shipDbState.qualityImportBusy?'同步中...':'同步 FAHUO 品质')+'</button>';
    h+='<button class="btn btn-sm" onclick="shipDbState.importFile=\'1.数据源/船样/船样.xlsx\'; shipDbState.importDate=formatIsoDate(new Date()); renderShipSample();">恢复 ship.xlsx</button>';
    h+='</div>';
    var prodMeta=shipDbState.productionMeta||{};
    var pinMeta=(prodMeta.sources&&prodMeta.sources.PINHUN)||null;
    var chanMeta=(prodMeta.sources&&prodMeta.sources.CHANLIANG)||null;
    h+='<div class="import-info">同一快照日期再次导入会覆盖该日旧数据，并重建订单日状态。</div>';
    h+='<div class="import-info" style="margin-top:6px">拼混/产量：PINHUN '+(pinMeta?(escapeHtml(pinMeta.source_file_name||'-')+' / '+(pinMeta.row_count||0)+' 行'):'未同步')+'；CHANLIANG '+(chanMeta?(escapeHtml(chanMeta.source_file_name||'-')+' / '+(chanMeta.row_count||0)+' 行'):'未同步')+'</div>';
    h+='</div>';
    h+='<div style="background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:12px">';
    h+='<div style="font-weight:600;font-size:13px;margin-bottom:8px;color:var(--text)">两日事件对比</div>';
    h+='<div class="import-info" style="margin-bottom:10px;font-size:11px;color:var(--text-dim)">新增 / 消失 / 二次匹配完成的对比入口；详细链路见「订单跟踪 → 单订单全链条」。</div>';
    h+='<div style="display:grid;grid-template-columns:1fr 1fr auto;gap:8px;margin-bottom:8px">';
    h+='<select onchange="setShipDbCompareFrom(this.value)" style="padding:8px 10px;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
    snapshots.forEach(function(item){
      h+='<option value="'+escapeHtml(item.snapshot_date)+'" '+(item.snapshot_date===shipDbState.compareFrom?'selected':'')+'>'+escapeHtml(item.snapshot_date)+'</option>';
    });
    h+='</select>';
    h+='<select onchange="setShipDbCompareTo(this.value)" style="padding:8px 10px;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
    snapshots.forEach(function(item){
      h+='<option value="'+escapeHtml(item.snapshot_date)+'" '+(item.snapshot_date===shipDbState.compareTo?'selected':'')+'>'+escapeHtml(item.snapshot_date)+'</option>';
    });
    h+='</select>';
    h+='<button class="btn btn-sm btn-primary" onclick="analyzeShipDbSnapshots()" '+(shipDbState.loadingAnalysis || snapshots.length<2?'disabled':'')+'>'+(shipDbState.loadingAnalysis?'分析中...':'运行对比')+'</button>';
    h+='</div>';
    if(shipDbState.analysisSummary){
      h+='<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">';
      h+='<div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:10px"><div style="font-size:10px;color:var(--text-dim)">新增订单</div><div style="font-weight:700">'+String(shipDbState.analysisSummary.new_orders||0)+'</div></div>';
      h+='<div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:10px"><div style="font-size:10px;color:var(--text-dim)">消失订单</div><div style="font-weight:700;color:var(--danger)">'+String(shipDbState.analysisSummary.missing_orders||0)+'</div></div>';
      h+='<div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:10px"><div style="font-size:10px;color:var(--text-dim)">进入二次匹配</div><div style="font-weight:700;color:var(--purple)">'+String(shipDbState.analysisSummary.entered_second_match||0)+'</div></div>';
      h+='</div>';
    }
    h+='</div></div>';
    h+=shipDbSectionClose();
  }

  document.getElementById('contentArea').innerHTML=h+'</div>';
  if(snapshots.length){
    if(shipWsOn('overdue')) bindShipDbOverdueTableEvents();
    if(shipWsOn('sales')) bindShipDbSalesOrderTableEvents();
    if(shipWsOn('sales_year')) setTimeout(function(){ try{ renderShipDbSalesYearChart(); }catch(e){} }, 40);
    if(typeof isOrdersOverviewDashboard==='function' && isOrdersOverviewDashboard() && typeof renderOrdersDashboardCharts==='function'){
      setTimeout(function(){ try{ renderOrdersDashboardCharts(); }catch(e){} }, 40);
    }
    if(shipWsOn('product')) bindShipDbProductTableEvents();
    if(shipWsOn('quality')){
      bindShipDbQualityTableEvents();
      setTimeout(function(){ try{ renderShipDbQualityRingChart(); }catch(e){} }, 40);
    }
    if(shipWsOn('prefs')){
      bindShipDbPrefsTableEvents();
      if(shipDbState.prefsLoaded) setTimeout(renderShipDbPrefsRingChart, 40);
    }
    renderShipDbOrderDonutCharts();
  }
  if(contentArea){
    contentArea.scrollTop=prevScrollTop;
    shipDbState._contentScrollTop=prevScrollTop;
    requestAnimationFrame(function(){ contentArea.scrollTop=prevScrollTop; });
    setTimeout(function(){ contentArea.scrollTop=prevScrollTop; }, 40);
  }
}
function renderLegacyShipSample(){
  var sample=store.shipSample||{};
  // #region debug-point D:legacy-render-input
  reportLegacyShipDebug('D','production-assistant.html:renderLegacyShipSample','[DEBUG] legacy render input',{
    loaded:!!sample.loaded,
    totalProducts:((sample.products||[]).length)||0,
    totalOrders:((sample.summary&&sample.summary.totalOrders)||0),
    filter:activeShipSampleFilter||'all',
    keywordLength:String(shipSampleSearch||'').length
  });
  // #endregion
  if(!sample.loaded || !(sample.products||[]).length){
    document.getElementById('contentArea').innerHTML='<div class="alert-box"><h4 style="color:var(--warning)">暂无船样数据</h4><p style="font-size:12px;color:var(--text-dim)">请在“数据导入”中导入 `船样.xlsx`，或运行 `build-data.js` 重新生成 `data.js`。</p></div>';
    return;
  }
  var sum=sample.summary||{};
  var products=sample.products||[];
  var channels=sample.channels||{};
  var filteredProducts=getShipSampleDisplayProducts(products);
  var overdueProducts=filteredProducts.filter(function(p){return (p.overdueQty||0)>0;}).slice(0,8);
  var mixingProducts=filteredProducts.filter(function(p){return (p.mixingQty||0)>0;}).slice(0,8);
  var topProducts=filteredProducts.slice(0,12);
  var domestic=channels.domestic||{matchedQty:0,overdueQty:0,nearDueQty:0,mixingQty:0};
  var exportCh=channels.export||{matchedQty:0,overdueQty:0,nearDueQty:0,mixingQty:0};
  var other=channels.other||{matchedQty:0,overdueQty:0,nearDueQty:0,mixingQty:0};
  window._shipSampleProducts=filteredProducts;
  var filterCounts={
    all: products.length,
    domestic: products.filter(function(p){return p.channelMix&&p.channelMix.domestic>0;}).length,
    export: products.filter(function(p){return p.channelMix&&p.channelMix.export>0;}).length,
    mixing: products.filter(function(p){return (p.mixingQty||0)>0;}).length,
    overdue: products.filter(function(p){return (p.overdueQty||0)>0;}).length
  };
  var colFilters=shipSampleColFilters||{};
  var chipFilteredCount=products.filter(function(p){ return matchShipSampleProduct(p, activeShipSampleFilter, shipSampleSearch); }).length;
  var h='<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px"><h2 style="margin:0;font-size:17px">订单管理 <span style="font-size:11px;color:var(--text-muted)">Excel 船样原版 | 导出日期: '+escapeHtml(sample.exportedDate||'-')+' | 文件: '+escapeHtml(sample.fileName||'-')+'</span></h2><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm btn-primary" onclick="switchOrdersToNewShell()">返回正式版</button></div></div>';
  h+='<div class="alert-box" style="margin-bottom:14px"><h4 style="color:var(--primary)">Excel 船样原版（保留）</h4><p style="font-size:12px;color:var(--text-dim)">仅产品聚合视图，数据来自导入的船样 Excel / data.js。正式版含销售订单、OTD、快照库与品质；需要完整能力请点「返回正式版」。</p></div>';
  h+='<div class="kpi-row" style="grid-template-columns:repeat(6,1fr)">';
  h+=kpiCard('产品数',String(sum.totalProducts||0),'','primary','按产品聚合后的船样清单');
  h+=kpiCard('订单数',String(sum.totalOrders||0),'','primary','当前明细订单总数');
  h+=kpiCard('已匹配未发货',fmt(sum.matchedQty,1),'kg','warning','V列口径：已匹配仍未发货');
  h+=kpiCard('拼混中',fmt(sum.mixingQty,1),'kg','warning','U列=0 且 O列>0');
  h+=kpiCard('可直接发货',fmt(sum.readyQty,1),'kg','success','已匹配未发货但不在拼混');
  h+=kpiCard('超周期',fmt(sum.overdueQty,1),'kg','danger','内贸30天 / 外贸45天');
  h+='</div>';
  h+='<div class="kpi-row" style="grid-template-columns:repeat(4,1fr)">';
  h+=kpiCard('内贸未发货',fmt(domestic.matchedQty,1),'kg','primary','超周期 '+fmt(domestic.overdueQty,1)+' kg');
  h+=kpiCard('外贸未发货',fmt(exportCh.matchedQty,1),'kg','primary','超周期 '+fmt(exportCh.overdueQty,1)+' kg');
  h+=kpiCard('临近预警',fmt(sum.nearDueQty,1),'kg','purple','接近渠道周期上限');
  h+=kpiCard('超周期订单',String(sum.overdueOrders||0),'','danger','按订单条数统计');
  h+='</div>';
  var filterBtn=function(key,label,count,color){
    var active=activeShipSampleFilter===key;
    var bg=active?'var(--'+color+')':'var(--surface)';
    var bd=active?'var(--'+color+')':'var(--border)';
    var fg=active?'#fff':'var(--text)';
    return '<button class="btn btn-sm" onclick="setShipSampleFilter(\''+key+'\')" style="background:'+bg+';border-color:'+bd+';color:'+fg+'">'+label+' ('+count+')</button>';
  };
  h+='<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px">';
  h+='<div style="display:flex;gap:8px;flex-wrap:wrap">';
  h+=filterBtn('all','全部',filterCounts.all,'primary');
  h+=filterBtn('domestic','内贸',filterCounts.domestic,'primary');
  h+=filterBtn('export','外贸',filterCounts.export,'purple');
  h+=filterBtn('mixing','拼混中',filterCounts.mixing,'warning');
  h+=filterBtn('overdue','超周期',filterCounts.overdue,'danger');
  h+='</div>';
  h+='<div style="display:flex;align-items:center;gap:8px;min-width:300px;flex:1;justify-content:flex-end">';
  h+='<input type="text" value="'+escapeHtml(shipSampleSearch)+'" oninput="setShipSampleSearch(this.value)" placeholder="搜索产品编码或客户名称" style="width:min(360px,100%);padding:8px 12px;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px;font-family:var(--font)">';
  if(shipSampleSearch){
    h+='<button class="btn btn-sm" onclick="setShipSampleSearch(\'\')">清空</button>';
  }
  h+='</div></div>';
  h+='<div style="font-size:12px;color:var(--text-dim);margin:-6px 0 12px">当前显示 '+filteredProducts.length+' / '+products.length+' 个产品'+(shipColFiltersActive(colFilters)?'（含列筛选，基础筛选 '+chipFilteredCount+'）':'')+'，点击表头可排序，点 ▾ 可下拉筛选'+(shipColFiltersActive(colFilters)?' <button type="button" class="btn btn-sm col-filter-clear" data-ship-sample-col-clear>清空列筛</button>':'')+'</div>';
  h+='<div class="alert-row">';
  h+='<div class="alert-box"><h4 style="color:var(--danger)">超周期产品</h4>';
  if(overdueProducts.length===0) h+='<div style="font-size:12px;color:var(--text-dim)">暂无超周期产品</div>';
  overdueProducts.forEach(function(p){
    var idx=filteredProducts.indexOf(p);
    h+='<div class="alert-item" onclick="showShipSampleProductDrawer('+idx+')" style="cursor:pointer"><span>'+escapeHtml(p.code)+'</span><span class="alert-badge red">'+fmt(p.overdueQty,1)+' kg / '+p.overdueOrders+'单</span></div>';
  });
  h+='</div>';
  h+='<div class="alert-box"><h4 style="color:var(--warning)">拼混中产品</h4>';
  if(mixingProducts.length===0) h+='<div style="font-size:12px;color:var(--text-dim)">暂无拼混中产品</div>';
  mixingProducts.forEach(function(p){
    var idx=filteredProducts.indexOf(p);
    h+='<div class="alert-item" onclick="showShipSampleProductDrawer('+idx+')" style="cursor:pointer"><span>'+escapeHtml(p.code)+'</span><span class="alert-badge yellow">'+fmt(p.mixingQty,1)+' kg / '+p.orderCount+'单</span></div>';
  });
  h+='</div></div>';
  h+='<div class="charts-row">';
  h+='<div class="chart-box"><h3>重点产品未发货结构</h3><div class="chart-wrap"><canvas id="chartShipSampleTop"></canvas></div></div>';
  h+='<div class="chart-box"><h3>渠道周期风险分布</h3><div class="chart-wrap"><canvas id="chartShipSampleChannel"></canvas></div></div>';
  h+='</div>';
  h+='<div class="table-box" id="shipSampleProductTableRoot"><h3>产品总览（点击查看订单明细）</h3><div class="table-wrap"><table><thead><tr>';
  h+=shipSampleSortTh('code','产品编码');
  h+=shipSampleSortTh('name','产品名称');
  h+=shipSampleSortTh('orderCount','订单数');
  h+=shipSampleSortTh('matchedQty','已匹配未发货');
  h+=shipSampleSortTh('mixingQty','拼混中');
  h+=shipSampleSortTh('readyQty','可直接发货');
  h+=shipSampleSortTh('overdueQty','超周期');
  h+=shipSampleSortTh('earliestMatchDate','最早匹配');
  h+=shipSampleSortTh('oldestAgeDays','最长账龄');
  h+=shipSampleSortTh('channelSummary','渠道');
  h+=shipSampleSortTh('statusLabel','状态');
  h+='</tr></thead><tbody>';
  if(filteredProducts.length===0){
    h+='<tr><td colspan="11" style="text-align:center;padding:28px;color:var(--text-dim)">当前筛选条件下无匹配产品</td></tr>';
  }
  filteredProducts.forEach(function(p,idx){
    var meta=shipStatusMeta(p.statusKey);
    h+='<tr data-clickable="1" onclick="showShipSampleProductDrawer('+idx+')">';
    h+='<td style="font-weight:600">'+escapeHtml(p.code)+'</td>';
    h+='<td title="'+escapeHtml(p.name||'')+'">'+escapeHtml((p.name||'').slice(0,32) || '-')
      +(p.name&&p.name.length>32?'...':'')+'</td>';
    h+='<td class="num">'+p.orderCount+'</td>';
    h+='<td class="num">'+fmt(p.matchedQty,1)+'</td>';
    h+='<td class="num '+((p.mixingQty||0)>0?'warning':'')+'">'+fmt(p.mixingQty,1)+'</td>';
    h+='<td class="num '+((p.readyQty||0)>0?'success':'')+'">'+fmt(p.readyQty,1)+'</td>';
    h+='<td class="num '+((p.overdueQty||0)>0?'danger':'')+'">'+fmt(p.overdueQty,1)+'</td>';
    h+='<td>'+(p.earliestMatchDateLabel||'-')+'</td>';
    h+='<td class="num">'+(p.oldestAgeDays||0)+'天</td>';
    h+='<td>'+escapeHtml(p.channelSummary||'-')+'</td>';
    h+='<td>'+shipStatusBadge(p.statusKey,p.statusLabel)+'</td>';
    h+='</tr>';
  });
  h+='</tbody></table></div></div>';
  document.getElementById('contentArea').innerHTML=h;
  bindShipSampleTableEvents();

  if(topProducts.length>0){
    createChart('shipSampleTop','chartShipSampleTop',function(c){return new Chart(c,{
      type:'bar',
      data:{
        labels:topProducts.map(function(p){return p.code;}),
        datasets:[
          {label:'已匹配未发货',data:topProducts.map(function(p){return p.matchedQty||0;}),backgroundColor:'rgba(79,110,247,0.65)'},
          {label:'拼混中',data:topProducts.map(function(p){return p.mixingQty||0;}),backgroundColor:'rgba(247,185,79,0.85)'},
          {label:'超周期',data:topProducts.map(function(p){return p.overdueQty||0;}),backgroundColor:'rgba(247,94,94,0.85)'}
        ]
      },
      options:{
        responsive:true,maintainAspectRatio:false,
        plugins:{legend:{labels:{color:'#9CA3AF',font:{size:10}}}},
        scales:{x:{ticks:{color:'#6B7280',font:{size:9}},grid:{color:'rgba(255,255,255,0.04)'}},y:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'},title:{display:true,text:'kg',color:'#6B7280'}}}
      }
    });});
  }
  createChart('shipSampleChannel','chartShipSampleChannel',function(c){return new Chart(c,{
    type:'bar',
    data:{
      labels:['内贸','外贸','其他'],
      datasets:[
        {label:'已匹配未发货',data:[domestic.matchedQty||0,exportCh.matchedQty||0,other.matchedQty||0],backgroundColor:'rgba(79,110,247,0.65)'},
        {label:'临近预警',data:[domestic.nearDueQty||0,exportCh.nearDueQty||0,other.nearDueQty||0],backgroundColor:'rgba(168,85,247,0.85)'},
        {label:'超周期',data:[domestic.overdueQty||0,exportCh.overdueQty||0,other.overdueQty||0],backgroundColor:'rgba(247,94,94,0.85)'}
      ]
    },
    options:{
      responsive:true,maintainAspectRatio:false,
      plugins:{legend:{labels:{color:'#9CA3AF',font:{size:10}}}},
      scales:{x:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'}},y:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'},title:{display:true,text:'kg',color:'#6B7280'}}}
    }
  });});
}
function renderShipSample(){
  if(typeof renderOrders==='function'){
    return renderOrders();
  }
  var hasLegacySample=!!(store.shipSample && store.shipSample.loaded && (store.shipSample.products||[]).length);
  if(shipDbState.useLegacy && hasLegacySample) return renderLegacyShipSample();
  if(shipDbState.useLegacy && !hasLegacySample){
    shipDbState.useLegacy=false;
  }
  if(!shipDbState.initialized && !shipDbState.loadingSnapshots){
    loadShipDbSnapshots(false);
  }
  renderShipDbView();
}
