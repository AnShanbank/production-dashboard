// --- Inventory View ---
function invProductDisplayName(p){
  var wiki=typeof lookupMaterialProductName==='function'?lookupMaterialProductName(p&&p.code):'';
  if(wiki) return wiki;
  var n=String((p&&p.name)||'').trim();
  var c=String((p&&p.category)||'').trim();
  if(n) return n;
  return c;
}
/** 搜索字段与展示品名对齐：含对照表正式名、Excel 原名、编码 */
function invProductSearchText(p){
  var wiki=typeof lookupMaterialProductName==='function'?lookupMaterialProductName(p&&p.code):'';
  var display=invProductDisplayName(p);
  return [p.code,p.name,p.category,p.excelName,wiki,display].filter(Boolean).join(' ').toLowerCase();
}
function setInvSearchKeyword(val){
  invSearchKeyword=val||'';
  applyInvSearchFilter();
}
function applyInvSearchFilter(){
  var kw=String(invSearchKeyword||'').trim().toLowerCase();
  var dyeShown=0,interShown=0,dyeTotal=0,interTotal=0;
  document.querySelectorAll('#invDyeGrid .inv-card[data-search]').forEach(function(card){
    dyeTotal++;
    var ok=!kw||String(card.getAttribute('data-search')||'').indexOf(kw)>=0;
    card.classList.toggle('inv-hidden',!ok);
    if(ok) dyeShown++;
  });
  document.querySelectorAll('#invInterGrid .inv-card[data-search]').forEach(function(card){
    interTotal++;
    var ok=!kw||String(card.getAttribute('data-search')||'').indexOf(kw)>=0;
    card.classList.toggle('inv-hidden',!ok);
    if(ok) interShown++;
  });
  var dyeCountEl=document.getElementById('invDyeCount');
  if(dyeCountEl){
    dyeCountEl.textContent=kw?('显示 '+dyeShown+' / '+dyeTotal+' 项'):('共 '+dyeTotal+' 项');
  }
  var interCountEl=document.getElementById('invInterCount');
  if(interCountEl){
    interCountEl.textContent=kw?('显示 '+interShown+' / '+interTotal+' 项'):('共 '+interTotal+' 项');
  }
  var emptyEl=document.getElementById('invSearchEmpty');
  if(emptyEl){
    emptyEl.style.display=(kw&&dyeShown===0&&interShown===0)?'block':'none';
  }
}
function renderInventory(){
  var isum=store.inv.summary||{};
  var dyeProds=store.inv.dyeProducts||store.inv.products||[];
  var interProds=store.inv.interProducts||[];
  var prods=store.inv.products||[];
  var dyeSub=store.inv.dyeSubtotal||{};
  var interSub=store.inv.interSubtotal||{};
  var gTotal=store.inv.grandTotal||{};

  // Totals from Excel summary rows (authoritative), fallback to product sums
  var totalStock=gTotal.stock||(prods.reduce(function(s,x){return s+(x.stock||0);},0));
  var totalFinished=isum['七彩产成品']||dyeSub.finished||0;
  var totalSemi=isum['半成品']||dyeSub.semi||0;
  var totalPowder=isum['粉料在产']||dyeSub.powder||0;
  var totalShanghai=isum['上海库']||dyeSub.shanghai||0;
  var totalGuangzhou=isum['广州库']||dyeSub.guangzhou||0;
  var totalTianjin=isum['天津库']||dyeSub.tianjin||0;
  var totalConsign=dyeSub.consign||0;

  var sorted=[].concat(prods).sort(function(a,b){return (b.stock||0)-(a.stock||0);});
  var top3=sorted.slice(0,3);
  var bottom3=sorted.slice(-3).reverse();

  var h='<h2 style="margin-bottom:14px;font-size:17px">库存预警 <span style="font-size:11px;color:var(--text-muted)">点击产品查看结构深挖</span></h2>';

  // Summary KPI row: 库存合计 + 3 components
  h+='<div class="kpi-row" style="grid-template-columns:repeat(4,1fr)" onclick="handleKpiClick(event)">';
  h+=kpiCard('库存合计',fmt(totalStock),'吨','danger','所有库存汇总（总合计）','{"t":"inv_warn_total","f":'+fmt(totalFinished)+',"p":'+fmt(totalPowder)+',"sm":'+fmt(totalSemi)+',"sh":'+fmt(totalShanghai)+',"gz":'+fmt(totalGuangzhou)+',"tj":'+fmt(totalTianjin)+',"cs":'+fmt(totalConsign)+'}');
  h+=kpiCard('七彩产成品',fmt(totalFinished),'吨','primary','成品库存合计','{"t":"inv_summary","k":"finished"}');
  h+=kpiCard('半成品库存',fmt(totalSemi),'吨','purple','半成品库存合计','{"t":"inv_summary","k":"semi"}');
  h+=kpiCard('在产粉料',fmt(totalPowder),'吨','warning','粉料在产中','{"t":"inv_summary","k":"powder"}');
  h+='</div>';
  h+='<div class="kpi-row" style="grid-template-columns:repeat(4,1fr);margin-top:8px" onclick="handleKpiClick(event)">';
  h+=kpiCard('上海库',fmt(totalShanghai),'吨','primary','上海仓库','{"t":"inv_summary","k":"shanghai"}');
  h+=kpiCard('广州库',fmt(totalGuangzhou),'吨','primary','广州仓库','{"t":"inv_summary","k":"guangzhou"}');
  h+=kpiCard('天津库',fmt(totalTianjin),'吨','primary','天津仓库','{"t":"inv_summary","k":"tianjin"}');
  h+=kpiCard('寄售仓库',fmt(totalConsign),'吨','primary','普立万寄售','{"t":"inv_summary","k":"consign"}');
  h+='</div>';

  if (typeof renderKeyIntermediatesBlock === 'function') {
    h += renderKeyIntermediatesBlock(typeof kiMonthNum === 'function' ? kiMonthNum() : (typeof activeMonth === 'number' ? activeMonth : 0));
  }

  // Helper: render one product card
  function productCard(i){
    var st=i.stock||0;
    var cls=st<10&&st!==0?' low':'';
    var detail='{"t":"inv_product","c":"'+String(i.code||'').replace(/"/g,'')+'","s":'+fmt(i.stock)+',"f":'+fmt(i.finished||0)+',"sm":'+fmt(i.semi||0)+',"p":'+fmt(i.powder||0)+',"sh":'+fmt(i.shanghai||0)+',"gz":'+fmt(i.guangzhou||0)+',"tj":'+fmt(i.tianjin||0)+',"cs":'+fmt(i.consign||0)+',"wt":'+fmt(i.stock)+'}';
    var sub='';
    var hasDetail=i.finished>0||i.semi>0||i.powder>0;
    if(hasDetail) sub='<div class="inv-sub">成品 '+fmt(i.finished||0)+' | 半 '+fmt(i.semi||0)+' | 粉 '+fmt(i.powder||0)+'</div>';
    else if(st===0) sub='<div class="inv-sub" style="color:var(--text-muted)">无库存</div>';
    if(i.deep && i.deep.zmmr && (i.deep.zmmr.available!=null)){
      var shipHint=(i.deep.shipQty>0)?(' · 船样 '+fmt(i.deep.shipQty)):'';
      sub+='<div class="inv-sub" style="color:var(--danger)">真正可用 '+fmt(i.deep.zmmr.available)+shipHint+'</div>';
    } else if(i.deep && i.deep.finishedAvail!=null && i.deep.shipQty>0){
      sub+='<div class="inv-sub" style="color:var(--warning)">成品可用 '+fmt(i.deep.finishedAvail)+' · 船样 '+fmt(i.deep.shipQty)+'</div>';
    }
    var pname=invProductDisplayName(i);
    var nameHtml='<div class="inv-name"><span class="inv-code">'+escapeHtml(i.code||'')+'</span>'+(pname?'<span class="inv-pname">'+escapeHtml(pname)+'</span>':'')+'</div>';
    return '<div class="inv-card'+cls+'" data-search="'+escapeHtml(invProductSearchText(i))+'" data-detail="'+detail.replace(/"/g,'&quot;')+'">'+nameHtml+'<div class="inv-stock">'+fmt(st)+'<span style="font-size:10px;font-weight:400"> 吨</span></div>'+sub+'</div>';
  }

  // Helper: subtotal row
  function subtotalRow(label, sub, cols){
    if(!sub) return '';
    var parts=[];
    if(cols.indexOf('finished')>=0) parts.push('成品 '+fmt(sub.finished||0));
    if(cols.indexOf('semi')>=0) parts.push('半成品 '+fmt(sub.semi||0));
    if(cols.indexOf('powder')>=0) parts.push('粉料 '+fmt(sub.powder||0));
    if(cols.indexOf('shanghai')>=0) parts.push('上海 '+fmt(sub.shanghai||0));
    if(cols.indexOf('guangzhou')>=0) parts.push('广州 '+fmt(sub.guangzhou||0));
    if(cols.indexOf('tianjin')>=0) parts.push('天津 '+fmt(sub.tianjin||0));
    return '<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 14px;margin-top:8px;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-sm);font-size:12px"><strong>'+label+'</strong><span style="font-family:var(--font-mono);font-size:14px;font-weight:600">'+fmt(sub.stock||0)+' <span style="font-size:10px;font-weight:400;color:var(--text-muted)">吨</span></span><span style="font-size:10px;color:var(--text-dim)">'+parts.join(' | ')+'</span></div>';
  }

  // Search bar (filters dye + intermediate cards)
  h+='<div style="display:flex;align-items:center;gap:12px;margin-top:16px;margin-bottom:8px;flex-wrap:wrap">';
  h+='<h3 style="font-size:14px;margin:0">染颜料产品</h3>';
  h+='<span id="invDyeCount" style="font-size:11px;color:var(--text-dim)">共 '+dyeProds.length+' 项</span>';
  h+='<div class="inv-search-wrap"><input id="invSearchInput" type="text" value="'+escapeHtml(invSearchKeyword)+'" oninput="setInvSearchKeyword(this.value)" placeholder="搜索旧物料编码 / 品名（如 181黄、PPY005）"></div>';
  h+='</div>';
  h+='<div id="invSearchEmpty" style="display:none;padding:14px;margin-bottom:8px;background:var(--surface);border:1px dashed var(--border);border-radius:var(--radius-sm);font-size:12px;color:var(--text-dim)">未找到匹配产品，请尝试编码或品名关键词</div>';
  h+='<div id="invDyeGrid" class="inv-grid" onclick="handleInvClick(event)">';
  var dyeSorted=[].concat(dyeProds).sort(function(a,b){return (b.stock||0)-(a.stock||0);});
  dyeSorted.forEach(function(i){ h+=productCard(i); });
  h+='</div>';
  h+=subtotalRow('染颜料合计', dyeSub, ['finished','semi','powder','shanghai','guangzhou','tianjin']);

  // ========== 中间体 Section ==========
  if(interProds.length>0){
    h+='<div style="display:flex;align-items:center;gap:12px;margin-top:20px;margin-bottom:8px"><h3 style="font-size:14px;margin:0">中间体产品</h3><span id="invInterCount" style="font-size:11px;color:var(--text-dim)">共 '+interProds.length+' 项</span></div>';
    h+='<div id="invInterGrid" class="inv-grid" onclick="handleInvClick(event)">';
    var interSorted=[].concat(interProds).sort(function(a,b){return (b.stock||0)-(a.stock||0);});
    interSorted.forEach(function(i){ h+=productCard(i); });
    h+='</div>';
    h+=subtotalRow('中间体合计', interSub, ['finished','semi']);
  }

  // ========== 总合计 ==========
  if(gTotal){
    h+='<div style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;margin-top:12px;background:var(--primary);color:#fff;border-radius:var(--radius-sm);font-size:13px"><strong>总计</strong><span style="font-family:var(--font-mono);font-size:16px;font-weight:700">'+fmt(gTotal.stock||0)+' <span style="font-size:11px;font-weight:400">吨</span></span><span style="font-size:11px;opacity:0.85">七彩成品 '+fmt(gTotal.finished||0)+' | 半成品 '+fmt(gTotal.semi||0)+' | 粉料 '+fmt(gTotal.powder||0)+' | 上海 '+fmt(gTotal.shanghai||0)+' | 广州 '+fmt(gTotal.guangzhou||0)+' | 天津 '+fmt(gTotal.tianjin||0)+'</span></div>';
  }

  // Top / Bottom products
  h+='<div style="display:flex;gap:10px;margin-top:14px">';
  h+='<div style="flex:1;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-sm);padding:12px"><h4 style="font-size:12px;margin:0 0 8px;color:var(--success)">库存最高 TOP3</h4>';
  top3.forEach(function(x){
    var pn=invProductDisplayName(x);
    h+='<div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:4px;gap:8px"><span>'+escapeHtml(x.code)+(pn?' <span style="color:var(--text-dim)">'+escapeHtml(pn)+'</span>':'')+'</span><span style="font-family:var(--font-mono);flex-shrink:0">'+fmt(x.stock||0)+' <span style="font-size:10px;color:var(--text-muted)">吨</span></span></div>';
  });
  h+='</div>';
  h+='<div style="flex:1;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-sm);padding:12px"><h4 style="font-size:12px;margin:0 0 8px;color:var(--danger)">库存最低 BOTTOM3</h4>';
  bottom3.forEach(function(x){
    var st=x.stock||0;
    var pn=invProductDisplayName(x);
    h+='<div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:4px;gap:8px"><span>'+escapeHtml(x.code)+(pn?' <span style="color:var(--text-dim)">'+escapeHtml(pn)+'</span>':'')+'</span><span style="font-family:var(--font-mono);flex-shrink:0;color:'+(st<10?'var(--danger)':'var(--text)')+'">'+fmt(st)+' <span style="font-size:10px;color:var(--text-muted)">吨</span></span></div>';
  });
  h+='</div>';
  h+='</div>';

  // Charts
  h+='<div class="charts-row" style="margin-top:14px">';
  h+='<div class="chart-box"><h3>产品库存分布（前30）</h3><div class="chart-wrap"><canvas id="chartInv"></canvas></div></div>';
  h+='<div class="chart-box"><h3>成品 vs 半成品占比（前15）</h3><div class="chart-wrap"><canvas id="chartInvStack"></canvas></div></div>';
  h+='</div>';
  document.getElementById('contentArea').innerHTML=h;
  applyInvSearchFilter();
  if (typeof paintKeyInterChart === 'function') paintKeyInterChart();
  if (typeof paintKiAabiGapChart === 'function') paintKiAabiGapChart();

  // Chart 1: Top 30 stock
  var top30=sorted.slice(0,30);
  createChart('inv','chartInv',c=>new Chart(c,{
    type:'bar',data:{labels:top30.map(function(x){return x.code;}),datasets:[{label:'库存(吨)',data:top30.map(function(x){return x.stock;}),backgroundColor:top30.map(function(x){return x.stock<10?'rgba(247,94,94,0.6)':'rgba(79,110,247,0.5)';})}]},
    options:{indexAxis:'y',responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{x:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'}},y:{ticks:{color:'#9CA3AF',font:{size:9}},grid:{color:'rgba(255,255,255,0.04)'}}}}
  }));

  // Chart 2: Stacked finished vs semi (top 15)
  var top15=sorted.slice(0,15);
  createChart('invStack','chartInvStack',c=>new Chart(c,{
    type:'bar',data:{labels:top15.map(function(x){return x.code;}),datasets:[{label:'成品',data:top15.map(function(x){return x.finished;}),backgroundColor:'#4F6EF7'},{label:'半成品',data:top15.map(function(x){return x.semi;}),backgroundColor:'#A855F7'}]},
    options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{labels:{color:'#9CA3AF',font:{size:10}}}},scales:{x:{ticks:{color:'#6B7280',font:{size:9}},grid:{color:'rgba(255,255,255,0.04)',stacked:true},stacked:true},y:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'},title:{display:true,text:'吨',color:'#6B7280'},stacked:true}}}
  }));
}
