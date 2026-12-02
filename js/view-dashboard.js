// ============================================================
// VIEW RENDERERS
// ============================================================

// --- Dashboard (本月总览) ---
/** 总览库存预警：优先 store.inv（库存报表），回退 dept.inventory（旧 ZPPR013） */
function getDashboardInvAlerts(limit){
  limit = limit || 6;
  var inv = (typeof store !== 'undefined' && store.inv) || {};
  var prods = (inv.dyeProducts || []).concat(inv.interProducts || []);
  if (!prods.length && inv.products) prods = inv.products;
  if (!prods.length) prods = (getActiveData().inventory || []);
  return prods
    .filter(function(i){ return (Number(i.stock) || 0) < 10; })
    .sort(function(a, b){ return (Number(a.stock) || 0) - (Number(b.stock) || 0); })
    .slice(0, limit);
}
function dashboardInvAlertLabel(item){
  var code = String(item && item.code || '').trim();
  var name = (typeof invProductDisplayName === 'function')
    ? invProductDisplayName(item)
    : String((item && (item.name || item.category)) || '').trim();
  if (code && name && name !== code) return code + ' ' + name;
  return code || name || '—';
}
/** 首页 KPI：制造二部 6401 无计划入库剔除量（已并入 getDeptPlanSummary；此处仅供展示/日推说明） */
function getDashboardOffPlan6401Exclusion(month){
  month = Number(month) || 0;
  if (!month) return { sap: 0, oa: 0 };
  if (activeDept !== 'all' && activeDept !== 'dept2') return { sap: 0, oa: 0 };
  if (typeof getOffPlan6401Exclusion !== 'function') return { sap: 0, oa: 0 };
  var off = getOffPlan6401Exclusion('dept2', month);
  return { sap: off.sap || 0, oa: off.oa || 0 };
}
function renderDashboard(){
  const p=getActiveData(), scData=getSCData(activeMonth), s=scData;
  const monthlyRows=p.monthly||[];
  const totalDye=monthlyRows.reduce(function(a,x){return a+(x.dye||0);},0);
  const planSummary=getActivePlanSummary(activeMonth);
  const planSummaryList=planSummary.list||[];
  // planSummary 已按 6401 无计划入库剔除，与生产计划页同口径
  let totalPlan=round2(planSummary.monthPlan||0);
  let totalPlanCompleted=round2(planSummary.sapActual||0);
  let dashOaCompleted=round2(planSummary.oaActual||0);
  const dashDye=totalPlanCompleted;
  const dashActual=dashOaCompleted;
  let sapPlanRate=totalPlan>0?totalPlanCompleted/totalPlan:0;
  let oaPlanRate=totalPlan>0?dashOaCompleted/totalPlan:0;
  const isCurrentMonth=(activeMonth===currentMonth);
  const deptLabel=activeDept==='all'?'制造一部 + 制造二部':getDeptLabel(activeDept);
  let h='';

  // Current Month KPI Row
  // 计算数据日期范围
  var dailyRange='';
  var lastActualDay='';
  var monthDaily=filterDailyByMonth(getActiveData().daily,activeMonth);
  if(monthDaily.length>0){
    var firstSerial=0,lastSerial=0,lastActualSerial=0;
    for(var i=0;i<monthDaily.length;i++){
      var ser=Number(monthDaily[i].date)||0;
      if(!ser) continue;
      if(!firstSerial||ser<firstSerial) firstSerial=ser;
      if(ser>lastSerial) lastSerial=ser;
      if((monthDaily[i].sapIn||monthDaily[i].actualIn||0)>0&&ser>lastActualSerial) lastActualSerial=ser;
    }
    var firstDate=firstSerial?serialToDate(firstSerial):'';
    var lastDate=lastSerial?serialToDate(lastSerial):'';
    var dataEnd=lastActualSerial?serialToDate(lastActualSerial):lastDate;
    dailyRange='<span style="font-size:11px;color:var(--text-dim);font-weight:400">数据: '+firstDate+' ~ '+lastDate+'（数据截至 '+dataEnd+'）</span>';
    if(lastActualSerial){
      const d=new Date((lastActualSerial-25569)*86400*1000);
      lastActualDay=d.getDate();
    }
  }
  h+=(typeof buildPageDeptSwitchHtml==='function'?buildPageDeptSwitchHtml({title:'组织',tip:'本页产量/计划按所选组织汇总'}):'');
  var ymLabel=(typeof formatYearMonthLabel==='function'?formatYearMonthLabel(activeMonth,activeYear):(activeMonth+'月'));
  h+='<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px"><span style="font-size:16px;font-weight:700">'+ymLabel+'运营概览</span><span class="topbar-badge">'+deptLabel+'</span><span class="topbar-badge">'+(isCurrentMonth?'当前月份':'历史月份')+'</span>'+dailyRange+'</div>';
  h+='<div class="kpi-row" onclick="handleKpiClick(event)">';
  // Dye card: SAP入库 + 实际入库 合并显示
  var dyeSub=isCurrentMonth
    ? ('月计划 '+fmt(totalPlan)+'吨 | SAP完成率 '+fmt(sapPlanRate*100,1)+'%<br>OA完成率 '+fmt(oaPlanRate*100,1)+'%'+(planSummaryList.length>1?' | 已按部门拆分':''))
    : ('年累计 '+fmt(totalDye)+'吨 | 月均 '+fmt(totalDye/activeMonth)+'吨');
  h+=kpiCardDual('染颜料产量('+ymLabel+')','SAP入库',fmt(dashDye),'实际入库',fmt(dashActual),'primary',dyeSub,'{"t":"dye","month":'+activeMonth+'}');
  var scMetrics=s.metrics||{};
  var scOrder=scMetrics['销售订单']||{};
  var scSalesAmt=scMetrics['销售额']||{};
  var scFactoryShip=scMetrics['厂区发货']||{};
  var scSemiIn=scMetrics['半成品入库']||{};
  h+=kpiCard('销售订单('+activeMonth+'月·总计)',fmt(scOrder.monthly),'吨','success','','{"t":"sc_metric","key":"销售订单","month":'+activeMonth+',"label":"销售订单","unit":"吨"}');
  h+=kpiCard('销售额('+activeMonth+'月·总计)',fmt(scSalesAmt.monthly),'万元','purple','','{"t":"sc_metric","key":"销售额","month":'+activeMonth+',"label":"销售额","unit":"万元"}');
  h+=kpiCard('厂区发货('+activeMonth+'月·总计)',fmt(scFactoryShip.monthly),'吨','warning','日均 '+fmt((scFactoryShip.monthly||0)/31)+' 吨','{"t":"sc_metric","key":"厂区发货","month":'+activeMonth+',"label":"厂区发货","unit":"吨"}');
  h+=kpiCard('半成品入库('+activeMonth+'月)',fmt(scSemiIn.monthly),'吨','primary','月计划 '+(scSemiIn.plan||'-')+'吨 | 完成率 '+pct(scSemiIn.rate||0),'{"t":"sc_metric","key":"半成品入库","month":'+activeMonth+',"label":"半成品入库","unit":"吨"}');
  // Plan completion rate: current month uses real plan; past months compare vs monthly average
  if(isCurrentMonth){
    var dayText=lastActualDay?('截止'+lastActualDay+'日'):'暂无数据';
    h+=kpiCard('生产计划完成率(SAP)',fmt(sapPlanRate*100,1),'%',sapPlanRate>=0.9?'success':sapPlanRate>=0.7?'warning':'danger',dayText+' SAP '+fmt(totalPlanCompleted)+' / '+fmt(totalPlan)+' 吨<br>OA完成率 '+fmt(oaPlanRate*100,1)+'%','{"t":"plan","month":'+activeMonth+'}');
  } else {
    var pastMonths=activeMonth;
    var pastTotal=monthlyRows.reduce(function(a,x,i){return i<activeMonth?a+(x.dye||0):a;},0);
    var pastAvg=pastTotal/pastMonths;
    var pastRate=pastAvg>0?dashDye/pastAvg:0;
    var pastClr=pastRate>=1?'success':pastRate>=0.85?'warning':'danger';
    h+=kpiCard('月产量达成('+activeMonth+'月)',fmt(dashDye),'吨',pastClr,'本月 '+fmt(dashDye)+' 吨 | 月均 '+fmt(pastAvg)+' 吨 | 达成率 '+fmt(pastRate*100,1)+'%','{"t":"past_month","month":'+activeMonth+'}');
  }
  h+='</div>';
  h+='</div>';

  // Supply chain flow (compact)
  h+='<div class="chain-row">';
  const chain=[['销售订单','primary'],['半成品下单','purple'],['半成品入库','primary'],['粉碎','warning'],['包装','success'],['厂区发货','success']];
  chain.forEach(([k,clr],i)=>{
    const v=scMetrics[k]||{monthly:0,unit:'',rate:0};
    const rate=v.rate||0;
    const cls=(k==='销售订单')?'ok':(rate>=0.95?'ok':rate>=0.7?'warn':'bad');
    const clickable=k==='厂区发货';
    const clickAttr=clickable?' style="cursor:pointer" title="点击查看各产品发货量" onclick="openFactoryShipFromChain('+activeMonth+')"':'';
    h+=`<div class="chain-node ${cls}"${clickAttr}><div class="cn-val">${fmt(v.monthly)}</div><div class="cn-lbl">${k}(${v.unit})${clickable?' ▸':''}</div></div>`;
    if(i<chain.length-1)h+='<span class="chain-arrow">→</span>';
  });
  h+='</div>';

  // Charts: current month daily production + weekly breakdown
  h+='<div class="charts-row">';
  h+='<div class="chart-box"><h3>'+ymLabel+' 日入库/发货跟踪</h3><div class="chart-wrap"><canvas id="chartDaily"></canvas></div></div>';
  h+='<div class="chart-box"><h3>'+ymLabel+' 供应链周度对比</h3><div class="chart-wrap"><canvas id="chartWeekly"></canvas></div></div>';
  h+='</div>';

  // Daily tracking table
  h+='<div class="table-box"><h3>'+ymLabel+' 日跟踪表（入库/发货/差异）</h3><div class="table-wrap"><table><thead><tr>';
  h+='<th>日期</th><th>SAP入库</th><th>实际入库</th><th>计划入库</th><th>累计实际</th><th>累计计划</th><th>差异</th><th>日发货</th>';
  h+='</tr></thead><tbody>';
  filterDailyByMonth(p.daily,activeMonth).forEach(r=>{
    const cls=r.diff<-50?'danger':r.diff<-20?'warning':'';
    h+=`<tr><td>${serialToDate(r.date)}</td><td>${fmt(r.sapIn)}</td><td>${fmt(r.actualIn)}</td><td>${fmt(r.planIn)}</td><td>${fmt(r.cumActual)}</td><td>${fmt(r.cumPlan)}</td><td class="${cls}">${fmt(r.diff)}</td><td>${fmt(r.ship)}</td></tr>`;
  });
  h+='</tbody></table></div></div>';

  // Monthly trend (collapsible)
  h+='<div class="collapse-toggle" onclick="toggleCollapse(this)"><span class="arrow">▶</span> 1-12月累计趋势（点击展开）</div>';
  h+='<div class="collapse-content"><div class="charts-row">';
  h+='<div class="chart-box"><h3>月度产量+发货趋势（全年）</h3><div class="chart-wrap"><canvas id="chartYearly"></canvas></div></div>';
  h+='<div class="chart-box"><h3>区域产量对比</h3><div class="chart-wrap"><canvas id="chartRegion"></canvas></div></div>';
  h+='</div></div>';

  // Alerts
  h+='<div class="alert-row">';
  h+='<div class="alert-box"><h4 style="color:var(--danger)">产量/订单缺口预警</h4>';
  (p.workshops||[]).filter(function(w){return w.deviation<-1}).forEach(w=>{
    h+=`<div class="alert-item"><span>${w.id}工段 (${w.category})</span><span class="alert-badge red">偏差 ${fmt(w.deviation)}吨</span></div>`;
  });
  h+='</div>';
  h+='<div class="alert-box"><h4 style="color:var(--warning)">库存预警</h4>';
  var invAlerts=getDashboardInvAlerts(6);
  if(invAlerts.length){
    invAlerts.forEach(function(i){
      h+='<div class="alert-item"><span>'+escapeHtml(dashboardInvAlertLabel(i))+'</span><span class="alert-badge yellow">仅 '+fmt(i.stock)+'吨</span></div>';
    });
  }else{
    h+='<div class="alert-item" style="color:var(--text-dim)"><span>暂无低于 10 吨的库存预警</span></div>';
  }
  h+='</div>';
  h+='</div>';

  // Color legend
  h+='<div class="collapse-toggle" onclick="toggleCollapse(this)" style="margin-top:16px"><span class="arrow">▶</span> 颜色/状态说明</div>';
  h+='<div class="collapse-content"><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:8px;font-size:11px;color:var(--text-dim)">';
  h+='<div><b>KPI卡片颜色：</b><br><span style="color:var(--primary)">●</span> primary(蓝)=产量/入库<br><span style="color:var(--success)">●</span> success(绿)=达标/超额<br><span style="color:var(--warning)">●</span> warning(橙)=需关注<br><span style="color:var(--danger)">●</span> danger(红)=偏差/不足<br><span style="color:#A855F7">●</span> purple(紫)=综合/历史</div>';
  h+='<div><b>供应链流程节点：</b><br><span style="color:var(--success)">● ok</span> = 完成率 ≥95%<br><span style="color:var(--warning)">● warn</span> = 完成率 70%~95%<br><span style="color:var(--danger)">● bad</span> = 完成率 <70%</div>';
  h+='<div><b>工段偏差颜色：</b><br><span style="color:var(--danger)">■ 严重偏差</span> 偏差率 ≤-10%<br><span style="color:var(--warning)">■ 需关注</span> 偏差率 -10%~-5%<br><span style="color:var(--success)">■ 超额</span> 实际>计划<br><span style="color:var(--text-muted)">■ 无计划</span> 当月无计划产量</div>';
  h+='<div><b>库存/差异标记：</b><br><span style="color:var(--danger)">▼ 红色</span> = 库存<10吨 / 偏差<0<br><span style="color:var(--success)">▲ 绿色</span> = 正向偏差 / 超额<br><span style="color:var(--text-dim)">—</span> = 持平/无变化</div>';
  h+='</div></div>';

  document.getElementById('contentArea').innerHTML=h;
  renderDailyChart();
}

function renderDailyChart(){
  const days=filterDailyByMonth(getActiveData().daily,activeMonth);
  const dailyContainer=document.getElementById('chartDaily');
  if(!dailyContainer)return;
  if(days.length===0){
    dailyContainer.parentNode.style.display='none';
    var noDataEl=document.getElementById('dailyNoData');
    if(!noDataEl){
      noDataEl=document.createElement('div');
      noDataEl.id='dailyNoData';
      noDataEl.style.cssText='background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-sm);padding:40px;text-align:center;color:var(--text-dim);font-size:13px';
      dailyContainer.parentNode.parentNode.insertBefore(noDataEl,dailyContainer.parentNode);
    }
    noDataEl.innerHTML='&#x1F4C5; '+activeMonth+'月无日明细数据<br><span style="font-size:11px">日入库取自 CHANLIANG（SAP），发货取自 XIAOSHOU；请确认当日 SAP 导出已更新并重建 data.js</span>';
    noDataEl.style.display='block';
  }else{
    dailyContainer.parentNode.style.display='';
    var ndEl=document.getElementById('dailyNoData');if(ndEl)ndEl.style.display='none';
    createChart('daily','chartDaily',c=>new Chart(c,{
      type:'bar',
      data:{
        labels:days.map(d=>serialToDate(d.date)),
        datasets:[
          { label:'实际入库', data:days.map(d=>d.actualIn), backgroundColor:'#4F6EF7', borderRadius:3 },
          { label:'日发货量', data:days.map(d=>d.ship), backgroundColor:'#3ECF8E', borderRadius:3 },
          { label:'SAP入库', data:days.map(d=>d.sapIn), backgroundColor:'#A855F7', borderColor:'#C084FC', borderWidth:1, borderRadius:3 }
        ]
      },
      options:{
        responsive:true,maintainAspectRatio:false,
        datasets:{bar:{categoryPercentage:0.85,barPercentage:0.9}},
        plugins:{legend:{labels:{color:'#9CA3AF',font:{size:10}}}},
        scales:{
          x:{ticks:{color:'#6B7280',maxTicksLimit:12},grid:{color:'rgba(255,255,255,0.04)'}},
          y:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'},title:{display:true,text:'吨',color:'#6B7280'}}
        }
      }
    }));
  }

  const scData2=getSCData(activeMonth);
  const s2=scData2;
  const weeklyLabels=['第一周','第二周','第三周','第四周'];
  createChart('weekly','chartWeekly',c=>new Chart(c,{
    type:'line',
    data:{
      labels:weeklyLabels,
      datasets:[
        { label:'销售订单', data:(s2.metrics['销售订单']||{}).weeks||[], borderColor:'#4F6EF7', tension:0.3, pointRadius:5 },
        { label:'厂区发货', data:(s2.metrics['厂区发货']||{}).weeks||[], borderColor:'#3ECF8E', tension:0.3, pointRadius:5 },
        { label:'包装', data:(s2.metrics['包装']||{}).weeks||[], borderColor:'#F7B94F', tension:0.3, pointRadius:5 },
        { label:'半成品入库', data:(s2.metrics['半成品入库']||{}).weeks||[], borderColor:'#A855F7', tension:0.3, pointRadius:5 }
      ]
    },
    options:{
      responsive:true,maintainAspectRatio:false,
      plugins:{legend:{labels:{color:'#9CA3AF',font:{size:10}}}},
      scales:{
        x:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'}},
        y:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'},title:{display:true,text:'吨',color:'#6B7280'}}
      }
    }
  }));
}

function renderYearlyCharts(){
  const m=getActiveData().monthly;
  createChart('yearly','chartYearly',c=>new Chart(c,{
    type:'line',
    data:{
      labels:m.map(x=>x.month+'月'),
      datasets:[
        { label:'染颜料SAP入库', data:m.map(x=>x.dye), borderColor:'#4F6EF7', backgroundColor:'rgba(79,110,247,0.1)', fill:true, tension:0.3, pointRadius:4 },
        { label:'销售发货', data:m.map(x=>x.sales), borderColor:'#3ECF8E', backgroundColor:'rgba(62,207,142,0.1)', fill:true, tension:0.3, pointRadius:4 },
        { label:'物流发货', data:m.map(x=>x.logistics), borderColor:'#F7B94F', backgroundColor:'rgba(247,185,79,0.1)', fill:true, tension:0.3, pointRadius:4 }
      ]
    },
    options:{
      responsive:true,maintainAspectRatio:false,
      plugins:{legend:{labels:{color:'#9CA3AF',font:{size:10}}}},
      scales:{
        x:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'}},
        y:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'},title:{display:true,text:'吨',color:'#6B7280'}}
      }
    }
  }));
  createChart('region','chartRegion',c=>new Chart(c,{
    type:'bar',
    data:{
      labels:(getActiveData().regions||[]).map(r=>r.name),
      datasets:[
        { label:'计划产量', data:(getActiveData().regions||[]).map(r=>r.plan), backgroundColor:'rgba(79,110,247,0.5)', borderColor:'#4F6EF7', borderWidth:1 },
        { label:'实际(SAP)', data:(getActiveData().regions||[]).map(r=>r.sap), backgroundColor:'rgba(62,207,142,0.5)', borderColor:'#3ECF8E', borderWidth:1 }
      ]
    },
    options:{
      responsive:true,maintainAspectRatio:false,
      plugins:{legend:{labels:{color:'#9CA3AF',font:{size:10}}}},
      scales:{
        x:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'}},
        y:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'}}
      }
    }
  }));
}

// --- Chain View (供应链全景) ---
function renderChain(){
  const scData=getSCData(activeMonth);
  const isExactMonth=(scData.month===activeMonth);
  const s=scData;
  let h='<h2 style="margin-bottom:14px;font-size:17px">供应链全景 — '+activeMonth+'月'+(isExactMonth?'':' <span style="font-size:11px;color:var(--text-muted)">(显示'+scData.month+'月数据)</span>')+'</h2>';

  // Big flow
  h+='<div class="chain-row">';
  const nodes=[
    ['销售订单','销售端',s.metrics['销售订单'],'primary'],
    ['销售数量','销售端',s.metrics['销售数量'],'purple'],
    ['半成品下单','计划端',s.metrics['半成品下单'],'warning'],
    ['半成品入库','生产端',s.metrics['半成品入库'],'primary'],
    ['粉碎','生产端',s.metrics['粉碎'],'warning'],
    ['包装','生产端',s.metrics['包装'],'success'],
    ['厂区发货','物流端',s.metrics['厂区发货'],'success']
  ];
  nodes.forEach(([name,dept,m,clr],i)=>{
    const rate=m.rate||0;
    const cls=rate>=0.95?'ok':rate>=0.7?'warn':'bad';
    const clickable=name==='厂区发货';
    const style='border-top:2px solid var(--'+clr+')'+(clickable?';cursor:pointer':'');
    const clickAttr=clickable?' title="点击查看各产品发货量" onclick="openFactoryShipFromChain('+activeMonth+')"':'';
    h+=`<div class="chain-node ${cls}" style="${style}"${clickAttr}><div class="cn-val">${fmt(m.monthly)}</div><div class="cn-lbl">${name}${clickable?' ▸':''}<br><span style="font-size:9px;color:var(--text-muted)">${m.unit} | ${dept}</span></div></div>`;
    if(i<nodes.length-1)h+='<span class="chain-arrow">→</span>';
  });
  h+='</div>';

  // Week cards
  h+='<div class="week-row">';
  const weekNames=['第一周(1-11)','第二周(12-18)','第三周(19-25)','第四周(26-31)'];
  ['销售订单','半成品入库','包装','厂区发货'].forEach(k=>{
    const m=s.metrics[k];
    if(!m)return;
    h+=`<div class="week-card"><h4>${k}(${m.unit})</h4>`;
    m.weeks.forEach((w,i)=>{
      h+=`<div class="week-metric"><span>${weekNames[i]}</span><span class="wm-val">${fmt(w)}</span></div>`;
    });
    h+=`<div class="week-metric" style="font-weight:700;border-top:1px solid var(--border);margin-top:4px;padding-top:4px"><span>月累计</span><span class="wm-val">${fmt(m.monthly)}</span></div>`;
    h+='</div>';
  });
  h+='</div>';

  // Completion rates chart
  h+='<div class="charts-row">';
  h+='<div class="chart-box"><h3>各环节完成率对比</h3><div class="chart-wrap"><canvas id="chartRate"></canvas></div></div>';
  h+='<div class="chart-box"><h3>销售 vs 生产 vs 发货 周趋势</h3><div class="chart-wrap"><canvas id="chartChainWeek"></canvas></div></div>';
  h+='</div>';

  // Monthly comparison — dynamic from available SC months
  var scMonths=(store.sc.allMonths||[]).slice();
  if(scMonths.length===0){scMonths.push(store.sc.current);}
  scMonths.sort(function(a,b){return a.month-b.month;});
  var scMonthLabels=scMonths.map(function(x){return x.month+'月';}).join(' / ');
  h+='<div class="collapse-toggle" onclick="toggleCollapse(this)"><span class="arrow">▶</span> 历史月份对比（'+scMonthLabels+'）</div>';
  h+='<div class="collapse-content"><div class="table-box"><h3>月度供应链对比</h3><div class="table-wrap"><table><thead><tr>';
  h+='<th>指标</th>';
  scMonths.forEach(function(xm){h+='<th>'+xm.month+'月累计</th><th>'+xm.month+'月计划</th><th>'+xm.month+'月完成率</th>';});
  h+='</tr></thead><tbody>';
  ['销售订单','销售额','销售数量','半成品入库'].forEach(function(k){
    h+='<tr><td>'+k+'</td>';
    scMonths.forEach(function(xm){
      var mv=xm.metrics[k]||{};
      var isCurrent=(xm.month===scData.month);
      h+='<td'+(isCurrent?' style="font-weight:700"':'')+'>'+fmt(mv.monthly)+'</td><td>'+(mv.plan||'-')+'</td><td class="'+( (mv.rate||0)>=0.9?'success':(mv.rate||0)>=0.6?'warning':'danger' )+'">'+(mv.rate?pct(mv.rate):'-')+'</td>';
    });
    h+='</tr>';
  });
  h+='</tbody></table></div></div></div>';

  document.getElementById('contentArea').innerHTML=h;

  // Charts
  createChart('rate','chartRate',c=>new Chart(c,{
    type:'bar',
    data:{
      labels:['销售订单','半成品入库'],
      datasets:[
        { label:'月累计', data:[s.metrics['销售订单'].monthly,s.metrics['半成品入库'].monthly], backgroundColor:'#4F6EF7' },
        { label:'月计划', data:[s.metrics['销售订单'].plan||0,s.metrics['半成品入库'].plan||0], backgroundColor:'rgba(247,94,94,0.5)' }
      ]
    },
    options:{
      responsive:true,maintainAspectRatio:false,
      plugins:{legend:{labels:{color:'#9CA3AF',font:{size:10}}}},
      scales:{
        x:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'}},
        y:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'},title:{display:true,text:'吨',color:'#6B7280'}}
      }
    }
  }));

  createChart('chainWeek','chartChainWeek',c=>new Chart(c,{
    type:'line',
    data:{
      labels:['第一周','第二周','第三周','第四周'],
      datasets:[
        { label:'销售订单', data:s.metrics['销售订单'].weeks, borderColor:'#4F6EF7', tension:0.3 },
        { label:'半成品入库', data:s.metrics['半成品入库'].weeks, borderColor:'#A855F7', tension:0.3 },
        { label:'厂区发货', data:s.metrics['厂区发货'].weeks, borderColor:'#3ECF8E', tension:0.3 }
      ]
    },
    options:{
      responsive:true,maintainAspectRatio:false,
      plugins:{legend:{labels:{color:'#9CA3AF',font:{size:10}}}},
      scales:{
        x:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'}},
        y:{ticks:{color:'#6B7280'},grid:{color:'rgba(255,255,255,0.04)'},title:{display:true,text:'吨',color:'#6B7280'}}
      }
    }
  }));
}
