// ============================================================
// 在检释放预警（FAHUO / ZPPR008 默认布局）
// 凭证中过账日期=入库基准；在检>0 表示尚未释放到非限制
// ============================================================
function qiHoldLevelMeta(level){
  switch(String(level||'')){
    case 'warn': return { label:'预警', color:'var(--warning)', bg:'rgba(247,185,79,0.16)', solid:'#F7B94F' };
    case 'investigate': return { label:'调查', color:'var(--danger)', bg:'rgba(247,94,94,0.14)', solid:'#F75E5E' };
    case 'urgent': return { label:'加急', color:'#B91C1C', bg:'rgba(185,28,28,0.14)', solid:'#B91C1C' };
    case 'ok': return { label:'正常', color:'var(--success)', bg:'rgba(62,207,142,0.12)', solid:'#3ECF8E' };
    default: return { label:String(level||'-'), color:'var(--text-dim)', bg:'rgba(148,163,184,0.12)', solid:'#94A3B8' };
  }
}
function qiHoldKg(n){
  return fmt((Number(n)||0)/1000, 2);
}
var QI_HOLD_CONFIRM_KEY='scm_qi_hold_confirms_v1';
var QI_HOLD_CONFIRM_OPTIONS=[
  { id:'', label:'待调查' },
  { id:'posted', label:'已协调仓储过账' },
  { id:'qi_follow', label:'质检流程正常跟进' },
  { id:'qi_retest', label:'待质检复检' },
  { id:'qi_fail', label:'不合格处理中' },
  { id:'released', label:'已释放（待系统同步）' },
  { id:'other', label:'其他（自填）' }
];
function loadQiHoldConfirms(){
  try{
    var raw=localStorage.getItem(QI_HOLD_CONFIRM_KEY);
    var map=raw?JSON.parse(raw):{};
    return map&&typeof map==='object'?map:{};
  }catch(e){
    return {};
  }
}
function saveQiHoldConfirms(map){
  try{
    localStorage.setItem(QI_HOLD_CONFIRM_KEY, JSON.stringify(map||{}));
  }catch(e){
    alert('调查确认记录保存失败，可能是浏览器存储已满');
  }
}
function getQiHoldRowKey(row){
  if(!row) return '';
  var lot=String(row.lot_no||'').trim();
  var order=String(row.order_no||'').trim();
  var mat=String(row.old_material_no||row.material_no||'').trim();
  if(!lot && !order && !mat) return '';
  return [lot, order, mat].join('|');
}
function getQiHoldConfirm(row){
  var key=getQiHoldRowKey(row);
  if(!key) return null;
  return loadQiHoldConfirms()[key]||null;
}
function resolveQiHoldConfirmLabel(status, note){
  var hit=null;
  QI_HOLD_CONFIRM_OPTIONS.some(function(opt){
    if(opt.id===status){ hit=opt; return true; }
    return false;
  });
  if(!status) return '待调查';
  if(status==='other'){
    var text=String(note||'').trim();
    return text?('其他·'+text.slice(0,24)):'其他';
  }
  return hit?hit.label:status;
}
function setQiHoldConfirm(rowKey, status, note){
  var key=String(rowKey||'').trim();
  if(!key) return;
  var map=loadQiHoldConfirms();
  var nextStatus=String(status||'').trim();
  var nextNote=String(note||'').trim();
  if(!nextStatus && !nextNote){
    delete map[key];
  }else{
    map[key]={ status:nextStatus, note:nextNote, at:new Date().toISOString() };
  }
  saveQiHoldConfirms(map);
  refreshQiHoldTable();
}
function clearQiHoldConfirm(rowKey){
  setQiHoldConfirm(rowKey, '', '');
}
function buildQiHoldInvestigateCellHtml(row){
  var rowKey=getQiHoldRowKey(row);
  var confirm=getQiHoldConfirm(row)||{};
  var status=String(confirm.status||'');
  var note=String(confirm.note||'');
  var encoded=encodeURIComponent(rowKey);
  var h='<td onclick="event.stopPropagation()"><div class="qh-confirm-cell">';
  h+='<select data-qh-confirm-status data-qh-key="'+escapeHtml(rowKey)+'">';
  QI_HOLD_CONFIRM_OPTIONS.forEach(function(opt){
    h+='<option value="'+escapeHtml(opt.id)+'"'+(status===opt.id?' selected':'')+'>'+escapeHtml(opt.label)+'</option>';
  });
  h+='</select>';
  h+='<input type="text" data-qh-confirm-note data-qh-key="'+escapeHtml(rowKey)+'" value="'+escapeHtml(note)+'" placeholder="补充说明（可自填）" list="qiHoldConfirmNoteList">';
  if(status){
    var label=resolveQiHoldConfirmLabel(status, note);
    h+='<div class="qh-confirm-time" style="color:var(--success)">已记录 · '+escapeHtml(label)+(confirm.at?(' · '+escapeHtml(String(confirm.at).slice(0,16).replace('T',' '))):'')+'</div>';
    h+='<button type="button" class="btn btn-sm qh-confirm-clear" data-qh-confirm-clear="'+escapeHtml(encoded)+'">清空</button>';
  }
  h+='</div></td>';
  return h;
}
function qiHoldReasonsText(r){
  if(!r) return '';
  if(r.reasons&&r.reasons.length) return r.reasons.join('·');
  if(r.qi_done_not_posted) return '质检完未过账';
  return '滞留';
}
function compareQiHoldValue(row, col){
  if(!row) return '';
  if(col==='age_days' || col==='qi_qty' || col==='unrestricted_qty' || col==='qty'){
    return Number(row[col])||0;
  }
  if(col==='product_grade'){
    if(row.product_grade==null || row.product_grade==='') return '';
    var g=Number(row.product_grade);
    return isFinite(g)?g:String(row.product_grade);
  }
  if(col==='level') return String(row.level_label||row.level||'');
  if(col==='level_rank'){
    var rank={ ok:0, warn:1, investigate:2, urgent:3 };
    return rank[row.level]!=null?rank[row.level]:0;
  }
  if(col==='reasons') return qiHoldReasonsText(row);
  if(col==='investigate_status') return resolveQiHoldConfirmLabel(String((getQiHoldConfirm(row)||{}).status||''), String((getQiHoldConfirm(row)||{}).note||''));
  if(col==='investigate_note') return String((getQiHoldConfirm(row)||{}).note||'');
  if(col==='old_material_no') return String(row.old_material_no||row.material_no||'');
  if(col==='qi_done_not_posted') return row.qi_done_not_posted?'是':'否';
  if(col==='legacy') return row.legacy?'是':'否';
  return String(row[col]==null?'':row[col]);
}
function getQiHoldDisplayRowsEx(sourceRows, skipCol){
  var items=(sourceRows||[]).slice();
  var level=String(qiHoldState.filterLevel||'alert');
  var kw=String(qiHoldState.keyword||'').trim().toLowerCase();
  var colFilters=qiHoldState.colFilters||{};
  items=items.filter(function(r){
    if(level==='alert'){
      if(r.level==='ok') return false;
    }else if(level==='legacy'){
      if(!r.legacy) return false;
    }else if(level==='grade_pending'){
      if(!r.qi_done_not_posted) return false;
    }else if(level==='pending_confirm'){
      var cf=getQiHoldConfirm(r)||{};
      if(String(cf.status||'').trim()) return false;
    }else if(level!=='all'){
      if(r.level!==level) return false;
    }
    if(kw){
      var blob=[r.old_material_no,r.material_no,r.lot_no,r.order_no,r.workshop,r.material_desc,r.mrp_controller,r.product_grade,qiHoldReasonsText(r),r.level_label].join(' ').toLowerCase();
      if(blob.indexOf(kw)<0) return false;
    }
    return Object.keys(colFilters).every(function(col){
      if(skipCol && col===skipCol) return true;
      return shipColFilterPass(compareQiHoldValue(r, col), colFilters[col]);
    });
  });
  var col=qiHoldState.sortCol||'age_days';
  var dir=qiHoldState.sortDir==='asc'?1:-1;
  var numericCols={ age_days:1, qi_qty:1, unrestricted_qty:1, qty:1, product_grade:1, level_rank:1 };
  // 点「级别」时按严重度排
  var sortCol=col==='level'?'level_rank':col;
  items.sort(function(a,b){
    var av=compareQiHoldValue(a, sortCol);
    var bv=compareQiHoldValue(b, sortCol);
    var cmp=0;
    if(numericCols[sortCol] || (sortCol==='product_grade' && typeof av==='number' && typeof bv==='number')){
      cmp=(Number(av)||0)-(Number(bv)||0);
    }else{
      cmp=String(av).localeCompare(String(bv), 'zh-Hans-CN', { numeric:true, sensitivity:'base' });
    }
    if(!cmp) cmp=(Number(b.age_days)||0)-(Number(a.age_days)||0);
    if(!cmp) cmp=(Number(b.qi_qty)||0)-(Number(a.qi_qty)||0);
    return cmp*dir;
  });
  return items;
}
function getQiHoldDisplayRows(sourceRows){
  return getQiHoldDisplayRowsEx(sourceRows, null);
}
function qiHoldSortTh(col, label){
  var active=qiHoldState.sortCol===col;
  var dir=qiHoldState.sortDir||'desc';
  var arrow=active?(dir==='asc'?'▲':'▼'):'↕';
  return '<th class="sortable'+(active?' active':'')+'" data-qihold-sort="'+escapeHtml(col)+'"><span class="th-with-filter"><span class="th-label">'+label+'</span><span class="sort-ind">'+arrow+'</span>'+buildShipExcelFilterBtn('qihold', col)+'</span></th>';
}
function toggleQiHoldSort(col){
  if(!col) return;
  if(qiHoldState.sortCol===col){
    qiHoldState.sortDir=qiHoldState.sortDir==='asc'?'desc':'asc';
  }else{
    qiHoldState.sortCol=col;
    qiHoldState.sortDir=(col==='age_days'||col==='qi_qty'||col==='unrestricted_qty'||col==='level'||col==='product_grade')?'desc':'asc';
  }
  refreshQiHoldTable();
}
function setQiHoldFilter(level){
  qiHoldState.filterLevel=level||'alert';
  if(activeView==='qihold'){
    if(document.getElementById('qiHoldTableRoot')) refreshQiHoldTable();
    else renderQiHold(true);
  }
}
function focusQiHoldDetail(level){
  setQiHoldFilter(level||'all');
  var root=document.getElementById('qiHoldTableRoot');
  if(root){
    try{ root.scrollIntoView({behavior:'smooth', block:'start'}); }
    catch(e){ root.scrollIntoView(true); }
  }
}
function qiHoldKpiCard(label,value,unit,color,sub,filter){
  var active=(qiHoldState.filterLevel||'alert')===(filter||'all');
  return '<div class="kpi-card '+color+(active?' kpi-active':'')+'" data-qihold-kpi="'+escapeHtml(filter||'all')+'" title="点击查看明细"><div class="kpi-label">'+label+'</div><div class="kpi-value">'+value+'<span style="font-size:12px;font-weight:400"> '+unit+'</span></div><div class="kpi-sub">'+sub+'</div></div>';
}
function setQiHoldKeyword(val, immediate){
  qiHoldState.keyword=val||'';
  if(window._qiHoldFilterTimer) clearTimeout(window._qiHoldFilterTimer);
  var run=function(){
    if(activeView!=='qihold') return;
    if(document.getElementById('qiHoldTableRoot')) refreshQiHoldTable();
    else renderQiHold(true);
  };
  if(immediate) run();
  else window._qiHoldFilterTimer=setTimeout(run, 180);
}
function clearQiHoldColFilters(){
  clearShipExcelFilterScope('qihold');
}
function buildQiHoldTableBodyHtml(rows){
  var h='';
  if(!rows.length){
    h+='<tr><td colspan="14" style="text-align:center;color:var(--text-dim);padding:20px">当前筛选无数据</td></tr>';
    return h;
  }
  rows.forEach(function(r){
    var meta=qiHoldLevelMeta(r.level);
    var reasons=qiHoldReasonsText(r);
    var confirm=getQiHoldConfirm(r)||{};
    var confirmed=!!String(confirm.status||'').trim();
    h+='<tr class="'+(confirmed?'qh-confirmed':'')+(r.qi_done_not_posted?' qh-grade-pending':'')+'"'+(r.qi_done_not_posted&&!confirmed?' style="background:rgba(185,28,28,0.04)"':'')+'>';
    h+='<td><span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;background:'+meta.bg+';color:'+meta.color+'">'+escapeHtml(meta.label)+(r.legacy?'·遗留':'')+'</span></td>';
    h+='<td style="font-size:11px;color:'+(r.qi_done_not_posted?'var(--danger)':'var(--text-dim)')+'">'+escapeHtml(reasons)+'</td>';
    h+=buildQiHoldInvestigateCellHtml(r);
    h+='<td style="font-weight:600;color:'+meta.color+'">'+r.age_days+'</td>';
    h+='<td>'+escapeHtml(r.post_date||'')+'</td>';
    h+='<td style="font-weight:'+(r.product_grade?'600':'400')+';color:'+(r.product_grade?'var(--danger)':'var(--text-muted)')+'">'+(r.product_grade?escapeHtml(String(r.product_grade)):'—')+'</td>';
    h+='<td>'+escapeHtml(r.old_material_no||r.material_no||'')+'</td>';
    h+='<td>'+escapeHtml(r.lot_no||'')+'</td>';
    h+='<td style="text-align:right">'+fmt(r.qi_qty,1)+'</td>';
    h+='<td style="text-align:right;color:var(--text-dim)">'+fmt(r.unrestricted_qty,1)+'</td>';
    h+='<td>'+escapeHtml(r.workshop||'')+'</td>';
    h+='<td>'+escapeHtml(r.order_no||'')+'</td>';
    h+='<td>'+escapeHtml(r.mrp_controller||'')+'</td>';
    h+='<td style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="'+escapeHtml(r.material_desc||'')+'">'+escapeHtml(r.material_desc||'')+'</td>';
    h+='</tr>';
  });
  return h;
}
function refreshQiHoldTable(){
  var source=window._qiHoldSourceRows||((qiHoldState.data&&qiHoldState.data.rows)||[]);
  var display=getQiHoldDisplayRows(source);
  window._qiHoldDisplayRows=display;
  var root=document.getElementById('qiHoldTableRoot');
  if(!root){
    if(activeView==='qihold') renderQiHold(true);
    return;
  }
  // 顶部快捷筛选按钮高亮
  root.querySelectorAll('[data-qihold-filter]').forEach(function(btn){
    var key=btn.getAttribute('data-qihold-filter')||'';
    var active=qiHoldState.filterLevel===key;
    btn.classList.toggle('btn-primary', active);
  });
  // KPI 卡片与当前筛选同步高亮
  document.querySelectorAll('[data-qihold-kpi]').forEach(function(card){
    card.classList.toggle('kpi-active', (card.getAttribute('data-qihold-kpi')||'')===qiHoldState.filterLevel);
  });
  var countEl=root.querySelector('[data-qihold-count]');
  if(countEl){
    countEl.innerHTML='当前显示 '+display.length+' / '+source.length+' 条，点击表头可排序，点 ▾ 可下拉筛选（支持勾选 + 输入，如 &gt;3）'+(shipColFiltersActive(qiHoldState.colFilters)?' <button type="button" class="btn btn-sm col-filter-clear" data-qihold-col-clear>清空列筛</button>':'');
  }
  var kwInput=document.getElementById('qiHoldKeywordInput');
  if(kwInput && kwInput!==document.activeElement) kwInput.value=String(qiHoldState.keyword||'');
  root.querySelectorAll('[data-qihold-sort]').forEach(function(th){
    var col=th.getAttribute('data-qihold-sort')||'';
    var active=qiHoldState.sortCol===col;
    var dir=qiHoldState.sortDir||'desc';
    var arrow=active?(dir==='asc'?'▲':'▼'):'↕';
    th.classList.toggle('active', active);
    var ind=th.querySelector('.sort-ind');
    if(ind) ind.textContent=arrow;
    var filterBtn=th.querySelector('.col-filter-btn');
    if(filterBtn) filterBtn.classList.toggle('active', shipColFilterStateActive((qiHoldState.colFilters||{})[col]));
  });
  var tbody=root.querySelector('tbody');
  if(tbody){
    if(root.querySelector('[data-qh-confirm-note]:focus, [data-qh-confirm-status]:focus')) return;
    tbody.innerHTML=buildQiHoldTableBodyHtml(display);
  }
  if(!document.getElementById('qiHoldConfirmNoteList')){
    var dl=document.createElement('datalist');
    dl.id='qiHoldConfirmNoteList';
    ['已联系仓储过账','已联系质检部','样品已复检','待下批一起处理','系统未同步，人工已确认'].forEach(function(item){
      var opt=document.createElement('option');
      opt.value=item;
      dl.appendChild(opt);
    });
    document.body.appendChild(dl);
  }
}
function syncQiHoldConfirmFromEl(el){
  if(!el) return;
  var rowKey=el.getAttribute('data-qh-key')||'';
  if(!rowKey) return;
  var cell=el.closest('.qh-confirm-cell');
  if(!cell) return;
  var statusEl=cell.querySelector('[data-qh-confirm-status]');
  var noteEl=cell.querySelector('[data-qh-confirm-note]');
  var status=statusEl?String(statusEl.value||'').trim():'';
  var note=noteEl?String(noteEl.value||'').trim():'';
  if(!status && note) status='other';
  var map=loadQiHoldConfirms();
  if(!status && !note){
    delete map[rowKey];
  }else{
    map[rowKey]={ status:status, note:note, at:new Date().toISOString() };
  }
  saveQiHoldConfirms(map);
  refreshQiHoldTable();
}
function bindQiHoldTableEvents(){
  var area=document.getElementById('contentArea');
  if(!area||area._qiHoldTableBound) return;
  area._qiHoldTableBound=true;
  area.addEventListener('click',function(e){
    if(e.target.closest('.col-filter-btn')) return;
    if(e.target.closest('[data-qh-confirm-clear]')){
      e.preventDefault();
      e.stopPropagation();
      clearQiHoldConfirm(decodeURIComponent(e.target.closest('[data-qh-confirm-clear]').getAttribute('data-qh-confirm-clear')||''));
      return;
    }
    if(e.target.closest('.qh-confirm-cell')) return;
    var sortTh=e.target.closest('[data-qihold-sort]');
    if(sortTh){
      e.preventDefault();
      toggleQiHoldSort(sortTh.getAttribute('data-qihold-sort')||'');
      return;
    }
    var filterBtn=e.target.closest('[data-qihold-filter]');
    if(filterBtn){
      e.preventDefault();
      setQiHoldFilter(filterBtn.getAttribute('data-qihold-filter')||'alert');
      return;
    }
    var kpiCardEl=e.target.closest('[data-qihold-kpi]');
    if(kpiCardEl){
      e.preventDefault();
      focusQiHoldDetail(kpiCardEl.getAttribute('data-qihold-kpi')||'all');
      return;
    }
    if(e.target.closest('[data-qihold-col-clear]')){
      e.preventDefault();
      clearQiHoldColFilters();
    }
  });
  area.addEventListener('change',function(e){
    if(e.target && e.target.matches('[data-qh-confirm-status]')){
      e.stopPropagation();
      syncQiHoldConfirmFromEl(e.target);
    }
  });
  area.addEventListener('input',function(e){
    if(e.target && e.target.id==='qiHoldKeywordInput'){
      setQiHoldKeyword(e.target.value);
      return;
    }
    if(e.target && e.target.matches('[data-qh-confirm-note]')){
      e.stopPropagation();
      var rowKey=e.target.getAttribute('data-qh-key')||'';
      if(window._qiHoldNoteTimer) clearTimeout(window._qiHoldNoteTimer);
      window._qiHoldNoteTimer=setTimeout(function(){
        syncQiHoldConfirmFromEl(e.target);
      }, 400);
    }
  });
  area.addEventListener('blur',function(e){
    if(e.target && e.target.matches('[data-qh-confirm-note]')){
      syncQiHoldConfirmFromEl(e.target);
    }
  }, true);
}
async function loadQiHoldData(force){
  if(qiHoldState.loading) return;
  // 旧缓存无产品等级字段时强制重拉
  var stale=qiHoldState.data && !(qiHoldState.data.summary && ('grade_pending_count' in qiHoldState.data.summary));
  if(qiHoldState.loaded && qiHoldState.data && !force && !stale){
    renderQiHold(true);
    return;
  }
  qiHoldState.loading=true;
  qiHoldState.error='';
  renderQiHold(true);
  try{
    var data=await shipApiRequest('/api/qi-hold');
    qiHoldState.data=data.result||null;
    qiHoldState.loaded=true;
    if(data.result && data.result.ok===false){
      qiHoldState.error=data.result.error||data.error||'加载失败';
    }
  }catch(e){
    qiHoldState.error=e.message||String(e);
    qiHoldState.data=null;
  }finally{
    qiHoldState.loading=false;
    if(activeView==='qihold') renderQiHold(true);
  }
}
function renderQiHoldCharts(payload){
  var chartsData=(payload&&payload.charts)||{};
  var levelRows=chartsData.level||[];
  var ageRows=chartsData.age||[];
  var gradeRows=chartsData.grade_status||[];
  var wsRows=chartsData.workshop_top||[];
  var levelColors=levelRows.map(function(x){ return qiHoldLevelMeta(x.level).solid; });

  createChart('qiLevel','chartQiLevel',function(c){
    return new Chart(c,{
      type:'doughnut',
      data:{
        labels:levelRows.map(function(x){ return x.label+' '+x.count+'批'; }),
        datasets:[{
          data:levelRows.map(function(x){ return x.qi_qty; }),
          backgroundColor:levelColors,
          borderWidth:0
        }]
      },
      options:{
        responsive:true, maintainAspectRatio:false,
        plugins:{
          legend:{ position:'bottom', labels:{ boxWidth:10, font:{ size:11 } } },
          tooltip:{ callbacks:{ label:function(ctx){
            var row=levelRows[ctx.dataIndex]||{};
            return (row.label||'')+' '+qiHoldKg(row.qi_qty)+' 吨 / '+ (row.count||0)+' 批';
          } } }
        }
      }
    });
  });

  createChart('qiAge','chartQiAge',function(c){
    return new Chart(c,{
      type:'bar',
      data:{
        labels:ageRows.map(function(x){ return x.bucket+'天'; }),
        datasets:[{
          label:'在检数量(kg)',
          data:ageRows.map(function(x){ return x.qi_qty; }),
          backgroundColor:ageRows.map(function(x){
            if(x.bucket==='0-2') return '#3ECF8E';
            if(x.bucket==='3') return '#F7B94F';
            if(x.bucket==='4') return '#F75E5E';
            return '#B91C1C';
          }),
          borderRadius:4
        }]
      },
      options:{
        responsive:true, maintainAspectRatio:false,
        plugins:{
          legend:{ display:false },
          tooltip:{ callbacks:{ label:function(ctx){
            var row=ageRows[ctx.dataIndex]||{};
            return qiHoldKg(row.qi_qty)+' 吨 · '+(row.count||0)+' 批';
          } } }
        },
        scales:{
          x:{ ticks:{ font:{ size:11 } }, grid:{ display:false } },
          y:{ ticks:{ font:{ size:10 }, callback:function(v){ return (v/1000).toFixed(1)+'t'; } }, grid:{ color:'rgba(148,163,184,0.15)' } }
        }
      }
    });
  });

  createChart('qiGrade','chartQiGrade',function(c){
    return new Chart(c,{
      type:'doughnut',
      data:{
        labels:gradeRows.map(function(x){ return x.label+' '+x.count+'批'; }),
        datasets:[{
          data:gradeRows.map(function(x){ return x.qi_qty; }),
          backgroundColor:['#B91C1C','#94A3B8'],
          borderWidth:0
        }]
      },
      options:{
        responsive:true, maintainAspectRatio:false,
        plugins:{
          legend:{ position:'bottom', labels:{ boxWidth:10, font:{ size:11 } } },
          tooltip:{ callbacks:{ label:function(ctx){
            var row=gradeRows[ctx.dataIndex]||{};
            return (row.label||'')+' '+qiHoldKg(row.qi_qty)+' 吨 / '+(row.count||0)+' 批';
          } } }
        }
      }
    });
  });

  createChart('qiWorkshop','chartQiWorkshop',function(c){
    var labels=wsRows.map(function(x){ return x.workshop; }).reverse();
    var vals=wsRows.map(function(x){ return x.qi_qty; }).reverse();
    return new Chart(c,{
      type:'bar',
      data:{
        labels:labels,
        datasets:[{
          label:'在检(kg)',
          data:vals,
          backgroundColor:'rgba(79,110,247,0.65)',
          borderRadius:4
        }]
      },
      options:{
        indexAxis:'y',
        responsive:true, maintainAspectRatio:false,
        plugins:{
          legend:{ display:false },
          tooltip:{ callbacks:{ label:function(ctx){ return qiHoldKg(ctx.raw)+' 吨'; } } }
        },
        scales:{
          x:{ ticks:{ font:{ size:10 }, callback:function(v){ return (v/1000).toFixed(1)+'t'; } }, grid:{ color:'rgba(148,163,184,0.15)' } },
          y:{ ticks:{ font:{ size:11 } }, grid:{ display:false } }
        }
      }
    });
  });
}
function renderQiHold(skipFetch){
  var area=document.getElementById('contentArea');
  if(!area) return;

  if(!skipFetch && !qiHoldState.loaded && !qiHoldState.loading){
    area.innerHTML='<h2 style="margin-bottom:14px;font-size:17px">在检释放预警</h2><div class="alert-box"><h4 style="color:var(--primary)">正在读取最新 FAHUO...</h4><p style="font-size:12px;color:var(--text-dim)">数据来自 ZPPR008 默认布局：在检库存 vs 非限制</p></div>';
    loadQiHoldData(false);
    return;
  }

  var payload=qiHoldState.data;
  var summary=(payload&&payload.summary)||{};
  var thresholds=(payload&&payload.thresholds)||{};
  var sourceRows=(payload&&payload.rows)||[];
  window._qiHoldSourceRows=sourceRows;
  var rows=getQiHoldDisplayRows(sourceRows);
  window._qiHoldDisplayRows=rows;
  var src=payload&&payload.source_file?payload.source_file:'FAHUO';
  var asOf=payload&&payload.as_of?payload.as_of:'';

  var h='<h2 style="margin-bottom:6px;font-size:17px">在检释放预警 <span style="font-size:11px;color:var(--text-muted)">FAHUO · '+escapeHtml(src)+(asOf?' · 基准日 '+escapeHtml(asOf):'')+'</span></h2>';
  h+='<p style="font-size:12px;color:var(--text-dim);margin:0 0 14px;line-height:1.55">「凭证中过账日期」为入库基准；<strong>在检</strong>占用不可用，释放后进<strong>非限制</strong>。<strong>产品等级</strong>有值=质检已完成，若仍在检则为「质检完未过账」（至少调查）。天数：'+escapeHtml(thresholds.warn||'3天预警')+'；'+escapeHtml(thresholds.investigate||'4天调查')+'；'+escapeHtml(thresholds.urgent||'≥5天加急')+'。质检数据表（不合格群发对账）接入后将自动联查。</p>';

  if(qiHoldState.loading){
    h+='<div class="alert-box"><h4 style="color:var(--primary)">加载中...</h4></div>';
    area.innerHTML=h;
    return;
  }
  if(qiHoldState.error){
    h+='<div class="alert-box"><h4 style="color:var(--danger)">加载失败</h4><p style="font-size:12px;color:var(--text-dim)">'+escapeHtml(qiHoldState.error)+'</p>';
    h+='<button class="btn btn-sm btn-primary" onclick="loadQiHoldData(true)" style="margin-top:8px">重试</button></div>';
    area.innerHTML=h;
    return;
  }
  if(!payload || !summary.total_count){
    h+='<div class="alert-box"><h4 style="color:var(--primary)">当前无在检库存</h4><p style="font-size:12px;color:var(--text-dim)">最新 FAHUO 中「在检库存」均为 0，或文件尚未导出。</p>';
    h+='<button class="btn btn-sm btn-primary" onclick="loadQiHoldData(true)" style="margin-top:8px">刷新</button></div>';
    area.innerHTML=h;
    return;
  }

  // Charts first
  h+='<div class="charts-row" style="margin-bottom:14px">';
  h+='<div class="chart-box"><h3>预警级别分布（在检量）</h3><div class="chart-wrap"><canvas id="chartQiLevel"></canvas></div></div>';
  h+='<div class="chart-box"><h3>滞留天数分布</h3><div class="chart-wrap"><canvas id="chartQiAge"></canvas></div></div>';
  h+='</div>';
  h+='<div class="charts-row" style="margin-bottom:14px">';
  h+='<div class="chart-box"><h3>质检完成 vs 未出结果</h3><div class="chart-wrap"><canvas id="chartQiGrade"></canvas></div></div>';
  h+='<div class="chart-box"><h3>工段在检量 TOP</h3><div class="chart-wrap"><canvas id="chartQiWorkshop"></canvas></div></div>';
  h+='</div>';

  // KPI（点击下钻到下方明细表并筛选）
  h+='<div class="kpi-row" style="grid-template-columns:repeat(6,1fr)">';
  h+=qiHoldKpiCard('在检合计',qiHoldKg(summary.total_qi_qty),'吨','primary', (summary.total_count||0)+' 批仍在检 · 点击看明细','all');
  h+=qiHoldKpiCard('质检完未过账',String(summary.grade_pending_count||0),'批','danger', qiHoldKg(summary.grade_pending_qi_qty)+' 吨 · 有等级仍在检','grade_pending');
  h+=qiHoldKpiCard('需关注',qiHoldKg(summary.alert_qi_qty),'吨','warning', (summary.alert_count||0)+' 批非正常 · 点击看明细','alert');
  h+=qiHoldKpiCard('预警',String(summary.warn_count||0),'批','warning', qiHoldKg(summary.warn_qi_qty)+' 吨 · 点击看明细','warn');
  h+=qiHoldKpiCard('调查',String(summary.investigate_count||0),'批','danger', qiHoldKg(summary.investigate_qi_qty)+' 吨 · 点击看明细','investigate');
  h+=qiHoldKpiCard('加急',String(summary.urgent_count||0),'批','danger', qiHoldKg(summary.urgent_qi_qty)+' 吨 · 遗留 '+(summary.legacy_count||0),'urgent');
  h+='</div>';

  // Table + filters (船样同款：表头排序 + ▾ 列筛)
  var filters=[
    {id:'alert', label:'需关注'},
    {id:'pending_confirm', label:'待调查确认'},
    {id:'grade_pending', label:'质检完未过账'},
    {id:'warn', label:'预警'},
    {id:'investigate', label:'调查'},
    {id:'urgent', label:'加急'},
    {id:'legacy', label:'历史遗留≥14天'},
    {id:'ok', label:'正常0-2天'},
    {id:'all', label:'全部'}
  ];
  h+='<div class="table-box" id="qiHoldTableRoot" style="margin-top:16px">';
  h+='<h3>在检明细</h3>';
  h+='<div class="table-toolbar" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:10px 16px 8px">';
  filters.forEach(function(f){
    var active=qiHoldState.filterLevel===f.id;
    h+='<button type="button" class="btn btn-sm'+(active?' btn-primary':'')+'" data-qihold-filter="'+f.id+'">'+f.label+'</button>';
  });
  h+='<input id="qiHoldKeywordInput" type="text" value="'+escapeHtml(qiHoldState.keyword)+'" placeholder="搜索物料/批号/订单/工段" style="margin-left:auto;min-width:220px;padding:6px 10px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);font-size:12px">';
  h+='<button type="button" class="btn btn-sm" onclick="loadQiHoldData(true)">刷新</button>';
  h+='</div>';
  h+='<div class="table-toolbar-note" data-qihold-count>当前显示 '+rows.length+' / '+sourceRows.length+' 条，点击表头可排序，点 ▾ 可下拉筛选（支持勾选 + 输入，如 &gt;3）'+(shipColFiltersActive(qiHoldState.colFilters)?' <button type="button" class="btn btn-sm col-filter-clear" data-qihold-col-clear>清空列筛</button>':'')+'</div>';
  h+='<div class="table-wrap"><table><thead><tr>';
  h+=qiHoldSortTh('level','级别');
  h+=qiHoldSortTh('reasons','原因');
  h+=qiHoldSortTh('investigate_status','调查确认');
  h+=qiHoldSortTh('age_days','滞留天');
  h+=qiHoldSortTh('post_date','过账日期');
  h+=qiHoldSortTh('product_grade','产品等级');
  h+=qiHoldSortTh('old_material_no','旧物料');
  h+=qiHoldSortTh('lot_no','批号');
  h+=qiHoldSortTh('qi_qty','在检(kg)');
  h+=qiHoldSortTh('unrestricted_qty','非限制(kg)');
  h+=qiHoldSortTh('workshop','工段');
  h+=qiHoldSortTh('order_no','订单号');
  h+=qiHoldSortTh('mrp_controller','MRP');
  h+=qiHoldSortTh('material_desc','物料描述');
  h+='</tr></thead><tbody>';
  h+=buildQiHoldTableBodyHtml(rows);
  h+='</tbody></table></div></div>';

  area.innerHTML=h;
  bindQiHoldTableEvents();
  renderQiHoldCharts(payload);
  if(typeof animateEntrance==='function' && !skipFetch) animateEntrance();
}
