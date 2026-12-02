// --- Efficiency View ---
function renderEfficiency(){
  const e=getActiveData().efficiency;
  let h='<h2 style="margin-bottom:10px;font-size:17px">人效分析</h2>';
  h+=(typeof buildPageDeptSwitchHtml==='function'?buildPageDeptSwitchHtml({title:'组织',tip:'本页人效按所选组织'}):'');
  h+='<div class="eff-row">';
  h+=`<div class="eff-big target"><div class="val">${e.yearlyTarget}</div><div class="lbl">年度目标人效</div></div>`;
  h+=`<div class="eff-big actual"><div class="val">${fmt(e.cumulativeActual)}</div><div class="lbl">累计实际人效</div></div>`;
  h+=`<div class="eff-big gap"><div class="val">${fmt(e.yearlyTarget-e.cumulativeActual)}</div><div class="lbl">与年度目标差距</div></div>`;
  h+='</div>';

  h+='<div class="charts-row">';
  h+='<div class="chart-box"><h3>月度人效趋势 vs 目标线</h3><div class="chart-wrap"><canvas id="chartEff"></canvas></div></div>';
  h+='<div class="chart-box"><h3>月度产量 & 人数</h3><div class="chart-wrap"><canvas id="chartEff2"></canvas></div></div>';
  h+='</div>';

  h+='<div class="table-box"><h3>月度人效明细</h3><div class="table-wrap"><table><thead><tr><th>月份</th><th>人数</th><th>目标人效</th><th>产量(吨)</th><th>实际人效</th><th>差异</th></tr></thead><tbody>';
  e.monthly.forEach(m=>{
    const diff=m.actual-m.target;
    h+=`<tr><td>${m.month}月</td><td>${m.headcount||'-'}</td><td>${fmt(m.target)}</td><td>${fmt(m.output)}</td><td>${fmt(m.actual)}</td><td class="${diff<0?'danger':'success'}">${fmt(diff)}</td></tr>`;
  });
  h+='</tbody></table></div></div>';
  document.getElementById('contentArea').innerHTML=h;

  createChart('eff','chartEff',c=>new Chart(c,{
    type:'line',data:{labels:e.monthly.map(m=>m.month+'月'),datasets:[{label:'实际人效',data:e.monthly.map(m=>m.actual),borderColor:'#F7B94F',tension:0.3,pointRadius:5},{label:'目标人效线',data:e.monthly.map(()=>1.52),borderColor:'#4F6EF7',borderDash:[5,5],pointRadius:0}]},
    options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{labels:{color:'#9CA3AF',font:{size:10}}}},scales:{x:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'}},y:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'}}}}
  }));
  createChart('eff2','chartEff2',c=>new Chart(c,{
    type:'bar',data:{labels:e.monthly.map(m=>m.month+'月'),datasets:[{label:'产量(吨)',data:e.monthly.map(m=>m.output),backgroundColor:'#4F6EF7',yAxisID:'y'},{label:'人数',data:e.monthly.map(m=>m.headcount),backgroundColor:'#A855F7',yAxisID:'y1'}]},
    options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{labels:{color:'#9CA3AF',font:{size:10}}}},scales:{x:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'}},y:{position:'left',ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'},title:{display:true,text:'吨',color:'#6B7280'}},y1:{position:'right',ticks:{color:'#6B7280'},grid:{display:false},title:{display:true,text:'人',color:'#6B7280'}}}}
  }));
}

// --- Variance View ---
function renderVariance(){
  const w=getActiveData().workshops;
  let h='<h2 style="margin-bottom:10px;font-size:17px">差异分析</h2>';
  h+=(typeof buildPageDeptSwitchHtml==='function'?buildPageDeptSwitchHtml({title:'组织',tip:'本页工段差异按所选组织'}):'');
  h+='<div class="charts-row">';
  h+='<div class="chart-box"><h3>工段计划偏差排序</h3><div class="chart-wrap"><canvas id="chartDev"></canvas></div></div>';
  h+='<div class="chart-box"><h3>差异原因记录</h3><div style="max-height:240px;overflow-y:auto;padding:4px 0">';
  w.filter(x=>Math.abs(x.deviation)>0.5).forEach(x=>{
    h+=`<div style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;margin-bottom:3px"><strong>工段${x.id}</strong><span style="color:${x.deviation<0?'var(--danger)':'var(--success)'};font-weight:600">${fmt(x.deviation)}吨</span></div>
    <textarea style="width:100%;background:var(--bg);border:1px solid var(--border);color:var(--text);padding:6px 8px;border-radius:5px;font-size:11px;resize:vertical;font-family:var(--font)" rows="2" placeholder="记录原因...">${x.reason||''}</textarea></div>`;
  });
  h+='</div></div></div>';

  // Daily deviation heatmap
  var ymLabel=(typeof formatYearMonthLabel==='function'?formatYearMonthLabel(activeMonth,activeYear):(activeMonth+'月'));
  h+='<div class="table-box"><h3>日差异热力表（'+ymLabel+' — 颜色越深偏差越大）</h3><div class="table-wrap"><table><thead><tr><th>日期</th>';
  w.forEach(x=>{h+=`<th>${x.id}</th>`;});
  h+='</tr></thead><tbody>';

  let days=filterDailyByMonth(getActiveData().daily,activeMonth);var todaySerial=Math.floor(Date.now()/86400000)+25569;days=days.filter(function(d){return d.date<=todaySerial;});
  if(days.length===0){
    h+='<tr><td colspan="'+(w.length+1)+'" style="text-align:center;padding:24px;color:var(--text-dim)">'+ymLabel+'无日明细数据（CHANLIANG/XIAOSHOU），无法生成热力图</td></tr>';
  } else {
  const totalAbsDev=w.reduce((s,x)=>s+Math.abs(x.deviation),0)||1;
    days.forEach(d=>{
      // Use actual vs plan daily diff instead of pre-computed diff (which is always 0)
      var dailyDev=(d.actualIn||0)-(d.planIn||0);
      h+=`<tr><td>${serialToDate(d.date)}</td>`;
      w.forEach(x=>{
        // Proportionally distribute daily deviation across workshops
        var dailyShare=dailyDev*(Math.abs(x.deviation)/totalAbsDev);
        var absShare=Math.abs(dailyShare);
        var intensity=Math.min(absShare/2,1);
        var isNegative=dailyShare<0;
        var bg=intensity>0.05?`rgba(${isNegative?'247,94,94':'62,207,142'},${0.1+intensity*0.6})`:'transparent';
        var absD=Math.abs(dailyShare);
        h+='<td onclick="showDailyDevDrawer('+d.date+',\''+x.id+'\','+d.planIn+','+d.actualIn+','+(d.sapIn||0)+','+dailyDev+','+dailyShare+')" style="cursor:pointer;background:'+bg+';text-align:center;font-size:10px" title="点击查看详情">'+fmt(dailyShare,2)+'</td>';
      });
      h+='</tr>';
    });
  }
  h+='</tbody></table></div></div>';
  document.getElementById('contentArea').innerHTML=h;

  createChart('dev','chartDev',c=>new Chart(c,{
    type:'bar',data:{labels:w.map(x=>'工段'+x.id),datasets:[{data:w.map(x=>x.deviation),backgroundColor:w.map(x=>x.deviation<0?'rgba(247,94,94,0.6)':'rgba(62,207,142,0.5)'),borderColor:w.map(x=>x.deviation<0?'#F75E5E':'#3ECF8E'),borderWidth:1}]},
    options:{indexAxis:'y',responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{x:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'},title:{display:true,text:'偏差(吨)',color:'#6B7280'}},y:{ticks:{color:'#9CA3AF'},grid:{color:'rgba(255,255,255,0.04)'}}}}
  }));
}

// --- 生产计划 View (物流部计划 + 制造部分解) ---
function renderPlan6(){
  var deptKeys=activeDept==='all' ? ['dept1','dept2'] : [activeDept];
  var summaries=deptKeys.map(function(key){ return getDeptPlanSummary(key, activeMonth); }).filter(function(s){
    return s.monthPlan>0 || s.sapActual>0 || s.oaActual>0 || s.plans.length>0 || s.regions.length>0;
  });
  var total=getActivePlanSummary(activeMonth);
  total.monthPlan=round2(total.monthPlan||0);
  total.sapActual=round2(total.sapActual||0);
  total.oaActual=round2(total.oaActual||0);
  total.sapRate=total.monthPlan>0?total.sapActual/total.monthPlan:0;
  total.oaRate=total.monthPlan>0?total.oaActual/total.monthPlan:0;
  total.completed=round2(total.completed||0);
  total.decomposed=round2(total.decomposed||0);
  var h='<h2 style="margin-bottom:10px;font-size:17px">生产计划 <span style="font-size:11px;color:var(--text-muted)">月计划取 E列；截止计划=日列1号～当日前一天累计(kg÷1000)；截止完成取生产进度表 F列</span></h2>';
  h+=(typeof buildPageDeptSwitchHtml==='function'?buildPageDeptSwitchHtml({title:'组织',tip:'本页计划完成率按所选组织'}):'');
  if(summaries.length===0){
    h+='<div class="alert-box" style="margin:16px 0"><p>暂无'+activeMonth+'月月度生产计划数据</p></div>';
    document.getElementById('contentArea').innerHTML=h;
    return;
  }
  h+='<div class="kpi-row">';
  h+=kpiCard('月计划合计',fmt(total.monthPlan),'吨','primary','E列月度计划汇总');
  h+=kpiCard('SAP计划完成率',fmt(total.sapRate*100,1),'%',total.sapRate>=0.9?'success':total.sapRate>=0.7?'warning':'danger','SAP '+fmt(total.sapActual)+' / 计划 '+fmt(total.monthPlan)+' 吨');
  h+=kpiCard('OA计划完成率',fmt(total.oaRate*100,1),'%',total.oaRate>=0.9?'success':total.oaRate>=0.7?'warning':'danger','OA '+fmt(total.oaActual)+' / 计划 '+fmt(total.monthPlan)+' 吨');
  h+=kpiCard('截止完成量',fmt(total.completed),'吨','warning','截止计划 '+fmt(total.decomposed)+' 吨');
  h+='</div>';
  h+='<div class="table-box"><h3>部门计划完成率对比</h3><div class="table-wrap"><table><thead><tr><th>部门</th><th>月计划(E列)</th><th>SAP入库</th><th>SAP完成率</th><th>OA入库</th><th>OA完成率</th><th>截止计划</th><th>截止完成</th></tr></thead><tbody>';
  summaries.forEach(function(s){
    h+='<tr><td>'+s.label+'</td><td class="num">'+fmt(s.monthPlan)+'</td><td class="num">'+fmt(s.sapActual)+'</td><td class="num">'+fmt(s.sapRate*100,1)+'%</td><td class="num">'+fmt(s.oaActual)+'</td><td class="num">'+fmt(s.oaRate*100,1)+'%</td><td class="num">'+fmt(s.decomposed)+'</td><td class="num">'+fmt(s.completed)+'</td></tr>';
  });
  h+='</tbody></table></div></div>';
  summaries.forEach(function(s, si){
    if(s.regions && s.regions.length>0){
      h+='<div class="table-box" style="margin-top:12px"><h3>'+s.label+' 区域生产完成率</h3><div class="table-wrap"><table><thead><tr><th>区域</th><th>计划</th><th>SAP</th><th>SAP完成率</th><th>OA</th><th>OA完成率</th><th>差异(OA-计划)</th></tr></thead><tbody>';
      s.regions.forEach(function(r, ri){
        var sapRate=r.plan>0?(r.sap||0)/r.plan:0;
        var oaRate=r.plan>0?(r.actual||0)/r.plan:0;
        var diff=(r.actual||0)-r.plan;
        var diffClr=diff<0?'var(--danger)':'var(--success)';
        h+='<tr data-clickable="1" onclick="showRegionDrawer({deptLabel:\''+s.label+'\',name:\''+String(r.name||'').replace(/'/g,'')+'\',plan:'+(r.plan||0)+',sap:'+(r.sap||0)+',actual:'+(r.actual||0)+'})"><td>'+r.name+'</td><td class="num">'+fmt(r.plan)+'</td><td class="num">'+fmt(r.sap||0)+'</td><td class="num">'+fmt(sapRate*100,1)+'%</td><td class="num">'+fmt(r.actual||0)+'</td><td class="num">'+fmt(oaRate*100,1)+'%</td><td class="num" style="color:'+diffClr+'">'+(diff>0?'+':'')+fmt(diff)+'</td></tr>';
      });
      h+='</tbody></table></div></div>';
    }
    if(s.plans && s.plans.length>0){
      var prodPlans=[].concat(s.plans).sort(function(a,b){return (b.monthPlan||0)-(a.monthPlan||0);});
      h+='<div class="table-box" style="margin-top:12px"><h3>'+s.label+' 月度生产计划明细（点击展开每日计划）</h3><div class="table-wrap"><table><thead><tr><th>产品编码</th><th>工段</th><th>区域</th><th>类别</th><th>月计划(E列)</th><th>截止计划</th><th>截止完成</th><th>完成率</th></tr></thead><tbody>';
      prodPlans.forEach(function(p,i){
        var cutoffDay = typeof resolveMonthlyPlanCutoffDay === 'function'
          ? resolveMonthlyPlanCutoffDay(Number(p.month) || activeMonth, getDeptStore(s.deptKey))
          : (new Date().getDate() - 1);
        var cutoffTon = typeof resolveMonthlyPlanDecomposedTon === 'function'
          ? resolveMonthlyPlanDecomposedTon(p, cutoffDay)
          : (Number(p.decomposed) || 0);
        var rate=p.monthPlan>0?(p.completed/p.monthPlan*100):0;
        var cls=rate<50?'danger':rate<80?'warning':'success';
        var rowId='planR'+si+'_'+i;
        h+='<tr onclick="var e=document.getElementById(\''+rowId+'\');e.style.display=e.style.display===\'table-row\'?\'none\':\'table-row\'" style="cursor:pointer"><td>'+p.code+'</td><td>'+p.workshop+'</td><td>'+p.area+'</td><td>'+p.category+'</td><td class="num">'+fmt(p.monthPlan)+'</td><td class="num">'+fmt(cutoffTon)+'</td><td class="num">'+fmt(p.completed)+'</td><td class="'+cls+'">'+fmt(rate,1)+'%</td></tr>';
        h+='<tr id="'+rowId+'" style="display:none"><td colspan="8" style="font-size:10px;color:var(--text-dim)">每日计划(kg·截止'+cutoffDay+'日): '+(p.daily||[]).map(function(d,j){return (j+1)+'日:'+d;}).join(' | ')+'</td></tr>';
      });
      h+='</tbody></table></div></div>';
    }
  });
  document.getElementById('contentArea').innerHTML=h;
}

// --- Plan View ---


// --- Import View ---
function renderImport(){
  var h='<h2 style="margin-bottom:14px;font-size:17px">数据导入</h2>';
  // Primary: one-click auto import
  var lanImport = typeof canUseDirectoryPicker === 'function' && !canUseDirectoryPicker();
  h+='<div style="background:var(--primary-bg);border:1px solid var(--primary);border-radius:var(--radius);padding:18px 20px;margin-bottom:16px">';
  h+='<div style="font-weight:600;font-size:14px;margin-bottom:6px">&#x1F4C1; 一键刷新数据</div>';
  h+='<div style="font-size:12px;color:var(--text-dim);margin-bottom:10px">'+(lanImport
    ? '当前是局域网地址，将直接读取本机服务器上的「1.数据源」最新文件，刷新后会同步给同事（同事保持页面打开即可，约 15 秒内更新）。'
    : '自动识别 1.数据源 文件夹下的最新文件（只需选择一次文件夹，后续直接刷新）')+'</div>';
  h+='<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">';
  h+='<button class="btn btn-primary" onclick="autoImportFolder()" style="font-size:13px;padding:8px 20px">&#x21BB; 开始识别</button>';
  h+='<button class="btn btn-sm" onclick="reselectImportFolder()" style="font-size:13px;padding:8px 16px">'+(lanImport?'重新扫描服务器':'重选文件夹')+'</button>';
  // 仅本机/局域网服务可用；云端只读页不会进导入页
  if (!(window.__SCM_CLOUDBASE__ === true || (window.__SCM_CLOUDBASE__ && window.__SCM_CLOUDBASE__.readOnly))) {
    h+='<button class="btn btn-primary" id="btnDeployCloud" onclick="deployCloudData()" style="font-size:13px;padding:8px 20px" title="将当前 data.js 打包上传到腾讯云 /scm/">&#x2601; 部署云端数据</button>';
    h+='<span id="deployCloudStatus" style="font-size:11px;color:var(--text-dim)"></span>';
  }
  h+='</div>';
  h+='<div style="font-size:11px;color:var(--text-dim);margin-top:8px">流程：先「开始识别」刷新本机 → 再点「部署云端数据」同步到 CloudBase（同事打开云端链接即可看到）。</div>';
  h+='</div>';

  h+='<div style="background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:12px 14px;margin-bottom:16px">';
  h+='<div style="font-weight:600;font-size:13px;margin-bottom:6px">入库/发货读取口径</div>';
  var m=(store.settings&&store.settings.prodImportMode)||'summary';
  h+='<label style="display:inline-flex;align-items:center;gap:6px;margin-right:14px;font-size:12px;cursor:pointer">';
  h+='<input type="radio" name="prodImportMode" '+(m==='summary'?'checked':'')+' onchange="setProdImportMode(\'summary\')">从生产运营汇总（模板口径）</label>';
  h+='<label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;cursor:pointer">';
  h+='<input type="radio" name="prodImportMode" '+(m==='raw'?'checked':'')+' onchange="setProdImportMode(\'raw\')">从明细表汇总（更完整）</label>';
  h+='<div style="font-size:11px;color:var(--text-dim);margin-top:6px">提示：生产运营里 SAP 入库常按“类别=染颜料”汇总，所以数会更小；明细汇总则包含全部类别。</div>';
  h+='</div>';

  // File status cards
  var folderLabels=((store.settings||{}).importFolders)||{};
  var files=[
    { id:'dept1', label:'制造一部 — 生产中心运营看板', file:store.dept1 },
    { id:'dept2', label:'制造二部 — 生产中心运营看板', file:store.dept2 },
    { id:'dept1Exception', label:'制造一部 — 手工补充（OA+异常）', file:{ loaded:!!(store.dept1 && store.dept1.exceptionFileName), fileName:(store.dept1 && store.dept1.exceptionFileName) || '等待导入' } },
    { id:'dept2Exception', label:'制造二部 — 手工补充（OA+异常）', file:{ loaded:!!(store.dept2 && store.dept2.exceptionFileName), fileName:(store.dept2 && store.dept2.exceptionFileName) || '等待导入' } },
    { id:'inv',   label:'库存报表（26年）', file:store.inv },
    { id:'sc',    label:'供应链各环节效率月看板', file:store.sc },
    { id:'shipSample', label:'船样订单表', file:store.shipSample||{} },
    { id:'rawStock', label:'原料库存明细', file:{ loaded:!!(store.rawMaterials && store.rawMaterials.stockFileName), fileName:(store.rawMaterials && store.rawMaterials.stockFileName) || '等待导入' } },
    { id:'rawPlan', label:'原料采购计划', file:{ loaded:!!(store.rawMaterials && store.rawMaterials.planFileName), fileName:(store.rawMaterials && store.rawMaterials.planFileName) || '等待导入' } },
    { id:'rawSafeStock', label:'原料安全库存约束', file:{ loaded:!!(store.rawMaterials && store.rawMaterials.safeStockFileName), fileName:(store.rawMaterials && store.rawMaterials.safeStockFileName) || '等待导入' } }
  ];
  h+='<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:16px">';
  files.forEach(function(f){
    var loaded=f.file.loaded, fname=f.file.fileName||'等待导入';
    var folderLabel=folderLabels[f.id]||'未设置';
    h+='<div style="background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-sm);padding:10px 14px">';
    h+='<div class="file-status '+(loaded?'loaded':'pending')+'" style="margin-bottom:2px">'+(loaded?'&#x2713;':'&#x25CB;')+' '+f.label+'</div>';
    h+='<div style="font-size:11px;color:var(--text-muted)">'+escapeHtml(fname)+'</div>';
    h+='<div style="font-size:11px;color:var(--text-dim);margin-top:4px">文件夹：'+escapeHtml(folderLabel)+'</div>';
    h+='<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">';
    h+='<button class="btn btn-sm" onclick="pickSourceFolder(\''+f.id+'\')" style="font-size:12px">选择文件夹</button>';
    h+='<button class="btn btn-sm btn-primary" onclick="recognizeSourceFolder(\''+f.id+'\')" style="font-size:12px">识别最新</button>';
    h+='</div>';
    h+='</div>';
  });
  h+='</div>';

  // Manual upload (collapsible)
  h+='<div class="collapse-section" style="margin-bottom:16px">';
  h+='<div class="collapse-header" onclick="toggleCollapse(this)" style="cursor:pointer;padding:10px 14px;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-sm);font-size:13px;font-weight:600">';
  h+='<span class="arrow">&#x25B6;</span> 手动上传文件（备用）</div>';
  h+='<div class="collapse-content" style="display:none;margin-top:8px">';
  var fds=[
    { id:'dept1', label:'生产中心运营看板（制造一部）', desc:'生产运营/进度表/差异分析/人效/月度计划/库存' },
    { id:'dept2', label:'生产中心运营看板（制造二部）', desc:'生产运营/进度表/差异分析/人效/月度计划/库存' },
    { id:'dept1Exception', label:'手工补充（OA+异常）（制造一部）', desc:'上传生产运营看板手工版，补充 OA 日数据和生产异常原因' },
    { id:'dept2Exception', label:'手工补充（OA+异常）（制造二部）', desc:'上传生产运营看板手工版，补充 OA 日数据和生产异常原因' },
    { id:'inv', label:'26年库存报表', desc:'库存报表（日期标注）' },
    { id:'sc', label:'事业部供应链各环节效率数据月看板', desc:'各月看板/对比/销售数据' },
    { id:'shipSample', label:'船样.xlsx', desc:'订单明细 / 匹配日期 / 渠道周期 / 拼混状态' },
    { id:'rawStock', label:'原料库存明细.xlsx', desc:'SAP 导出的原料库存明细，用于当前库存口径' },
    { id:'rawPlan', label:'7月原料采购计划.xlsx', desc:'原料需求/计划库存/安全库存/采购计划' },
    { id:'rawSafeStock', label:'原料安全库存.xlsx', desc:'约束表：安全库存/独家供应/存放位置（季度调整）' }
  ];
  fds.forEach(function(f,i){
    h+='<div class="drop-zone" style="padding:14px;margin-bottom:8px" id="drop'+i+'" onclick="document.getElementById(\'fileInp'+i+'\').click()">';
    h+='<div style="font-size:13px;font-weight:600">'+f.label+'</div>';
    h+='<div style="font-size:11px;color:var(--text-dim)">点击或拖放上传 .xlsx — '+f.desc+'</div>';
    h+='</div>';
  });
  h+='</div></div>';
  document.getElementById('contentArea').innerHTML=h;
  for(var i=0;i<fds.length;i++){
    (function(idx){
      var dz=document.getElementById('drop'+idx);
      if(!dz)return;
      dz.addEventListener('dragover',function(e){e.preventDefault();dz.classList.add('dragover')});
      dz.addEventListener('dragleave',function(){dz.classList.remove('dragover')});
      dz.addEventListener('drop',function(e){
        e.preventDefault();dz.classList.remove('dragover');
        var f=e.dataTransfer.files[0];
        if(f)processFile(idx,f);
      });
    })(i);
  }
}

/** 本机：把当前 data.js 部署到腾讯云 /scm/（需 server.js 提供 /api/deploy-cloud）
 *  结果只写页内 tip，不用 alert，方便 Agent/脚本跑完不必点「确定」。
 *  Agent 优先：curl POST /api/deploy-cloud 或 scripts\部署云端数据.bat
 */
async function deployCloudData() {
  var btn = document.getElementById('btnDeployCloud');
  var tip = document.getElementById('deployCloudStatus');
  function setTip(text, color) {
    if (tip) {
      tip.textContent = text || '';
      tip.style.color = color || 'var(--text-dim)';
    }
  }
  if (window.__SCM_CLOUDBASE__ === true || (window.__SCM_CLOUDBASE__ && window.__SCM_CLOUDBASE__.readOnly)) {
    setTip('当前是云端只读页，请在本机看板部署', 'var(--warning, #f59e0b)');
    return;
  }
  if (btn) btn.disabled = true;
  setTip('正在启动云端部署…', 'var(--primary)');
  var apiBase = (location && location.origin ? location.origin : '') + '/api';
  try {
    var startRes = await fetch(apiBase + '/deploy-cloud', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Accept': 'application/json' }
    });
    var startBody = await startRes.json().catch(function () { return {}; });
    if (startRes.status === 404) {
      throw new Error(
        '接口 /api/deploy-cloud 不存在（HTTP 404）。请 Ctrl+F5 强刷，并重启 node server.js'
      );
    }
    if (!startRes.ok && !(startBody && startBody.busy)) {
      throw new Error((startBody && (startBody.error || startBody.message)) || ('HTTP ' + startRes.status));
    }
    setTip('部署进行中（约几十秒）…', 'var(--primary)');
    var deadline = Date.now() + 180000;
    var last = null;
    var sawBusy = !!(startBody && (startBody.busy || (startBody.status && startBody.status.busy)));
    while (Date.now() < deadline) {
      await new Promise(function (r) { setTimeout(r, 1500); });
      var stRes = await fetch(apiBase + '/deploy-cloud-status', {
        cache: 'no-store',
        headers: { 'Accept': 'application/json' }
      });
      if (stRes.status === 404) {
        throw new Error('缺少 /api/deploy-cloud-status，请重启 server.js 后强刷');
      }
      var stBody = await stRes.json().catch(function () { return {}; });
      var status = (stBody && stBody.status) || {};
      if (status.busy) sawBusy = true;
      last = status.last;
      // 刚启动时 last 可能仍是上一次成功结果；等 busy 结束后再读 last
      if (!status.busy && (sawBusy || last)) break;
      setTip('部署进行中…', 'var(--primary)');
    }
    if (last && last.ok) {
      var built = last.builtAt || ((store && store._builtAt) || '');
      setTip('已同步云端 · 批次 ' + (built || '未知'), 'var(--success, #22c55e)');
      if (typeof updateSavedBadge === 'function') updateSavedBadge();
    } else if (last && !last.ok) {
      var failMsg = (last.message || '部署失败') + ((last.logTail || '').slice(-200) ? ' · ' + String(last.logTail).slice(-200) : '');
      setTip(failMsg, 'var(--danger, #ef4444)');
    } else {
      setTip('等待超时：可稍后刷新云端页，或运行 scripts\\部署云端数据.bat', 'var(--warning, #f59e0b)');
    }
  } catch (e) {
    setTip('部署失败：' + ((e && e.message) || e) + '（需本机 server.js + tcb login）', 'var(--danger, #ef4444)');
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ============================================================
// COLLAPSE TOGGLE
// ============================================================
function toggleCollapse(el){
  const arrow=el.querySelector('.arrow');
  const content=el.nextElementSibling;
  const isOpen=content.classList.contains('open');
  if(isOpen){
    content.classList.remove('open');arrow.classList.remove('open');arrow.textContent='▶';
    content.style.display='none';
  } else {
    content.classList.add('open');arrow.classList.add('open');arrow.textContent='▼';
    content.style.display='block';
  }
  // Lazy render yearly charts
  if(!isOpen && content.querySelector('#chartYearly')) renderYearlyCharts();
}

// ============================================================
// KPI HELPER
// ============================================================
function kpiCard(label,value,unit,color,sub,detail){
  var da=detail?' data-detail="'+detail.replace(/"/g,'&quot;')+'"':'';
  return '<div class="kpi-card '+color+'"'+da+'><div class="kpi-label">'+label+'</div><div class="kpi-value">'+value+'<span style="font-size:12px;font-weight:400"> '+unit+'</span></div><div class="kpi-sub">'+sub+'</div></div>';
}
function kpiCardDual(label,lab1,val1,lab2,val2,color,sub,detail){
  var da=detail?' data-detail="'+detail.replace(/"/g,'&quot;')+'"':'';
  return '<div class="kpi-card '+color+'"'+da+'><div class="kpi-label">'+label+'</div><div class="kpi-dual"><div class="kpi-dual-item"><span class="kpi-dual-val">'+val1+'</span><span class="kpi-dual-unit">吨</span><span class="kpi-dual-lbl">'+lab1+'</span></div><div class="kpi-dual-divider"></div><div class="kpi-dual-item"><span class="kpi-dual-val">'+val2+'</span><span class="kpi-dual-unit">吨</span><span class="kpi-dual-lbl">'+lab2+'</span></div></div><div class="kpi-sub">'+sub+'</div></div>';
}
