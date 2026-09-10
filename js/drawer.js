function buildPlanDrawerContent(month){
  var summaries=getVisiblePlanSummaries(month);
  var total=getActivePlanSummary(month);
  total.monthPlan=round2(total.monthPlan);
  total.decomposed=round2(total.decomposed);
  total.completed=round2(total.completed);
  total.sapActual=round2(total.sapActual);
  total.oaActual=round2(total.oaActual);
  total.sapRate=total.monthPlan>0?total.sapActual/total.monthPlan:0;
  total.oaRate=total.monthPlan>0?total.oaActual/total.monthPlan:0;
  total.completedRate=total.monthPlan>0?total.completed/total.monthPlan:0;
  if(summaries.length===0){
    return '<p>暂无'+month+'月生产计划数据</p>';
  }
  var h='<h4>'+month+'月生产计划完成率明细</h4>';
  h+='<p style="font-size:11px;color:var(--text-dim);margin-bottom:12px">口径：月计划取「月度生产计划」E列；截止计划=日列1号～当日前一天累计(kg÷1000)；截止完成取「生产进度表」F列。</p>';
  h+='<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px">';
  h+='<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">月计划</span><br><strong style="font-size:18px;color:var(--primary)">'+fmt(total.monthPlan)+' 吨</strong></div>';
  h+='<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">SAP完成率</span><br><strong style="font-size:18px;color:'+((total.sapRate||0)>=1?'var(--success)':(total.sapRate||0)>=0.8?'var(--warning)':'var(--danger)')+'">'+fmt((total.sapRate||0)*100,1)+'%</strong></div>';
  h+='<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">OA完成率</span><br><strong style="font-size:18px;color:'+((total.oaRate||0)>=1?'var(--success)':(total.oaRate||0)>=0.8?'var(--warning)':'var(--danger)')+'">'+fmt((total.oaRate||0)*100,1)+'%</strong></div>';
  h+='</div>';
  h+='<table><thead><tr><th>部门</th><th>月计划</th><th>SAP入库</th><th>SAP完成率</th><th>OA入库</th><th>OA完成率</th><th>截止计划</th><th>截止完成</th></tr></thead><tbody>';
  summaries.forEach(function(s){
    h+='<tr><td>'+s.label+'</td><td class="num">'+fmt(s.monthPlan)+'</td><td class="num">'+fmt(s.sapActual)+'</td><td class="num">'+fmt((s.sapRate||0)*100,1)+'%</td><td class="num">'+fmt(s.oaActual)+'</td><td class="num">'+fmt((s.oaRate||0)*100,1)+'%</td><td class="num">'+fmt(s.decomposed)+'</td><td class="num">'+fmt(s.completed)+'</td></tr>';
  });
  h+='</tbody></table>';
  summaries.forEach(function(s){
    if(!s.regions || s.regions.length===0) return;
    h+='<h4 style="margin:14px 0 8px">'+s.label+' 区域完成率</h4>';
    h+='<table><thead><tr><th>区域</th><th>计划</th><th>SAP</th><th>SAP完成率</th><th>OA</th><th>OA完成率</th><th>差异(OA-计划)</th></tr></thead><tbody>';
    s.regions.forEach(function(r){
      var sapRate=r.plan>0?(r.sap||0)/r.plan:0;
      var oaRate=r.plan>0?(r.actual||0)/r.plan:0;
      var diff=(r.actual||0)-r.plan;
      var diffColor=diff<0?'var(--danger)':'var(--success)';
      h+='<tr><td>'+r.name+'</td><td class="num">'+fmt(r.plan)+'</td><td class="num">'+fmt(r.sap||0)+'</td><td class="num">'+fmt(sapRate*100,1)+'%</td><td class="num">'+fmt(r.actual||0)+'</td><td class="num">'+fmt(oaRate*100,1)+'%</td><td class="num" style="color:'+diffColor+'">'+(diff>0?'+':'')+fmt(diff)+'</td></tr>';
    });
    h+='</tbody></table>';
  });
  return h;
}
/** 库存深挖指标（鞍山=库存总计；七彩成品=非限制；真正可用=可用数量） */
function computeInvDeepMetrics(deep, isSummary){
  if(!deep) return null;
  function n(v){ return Number(v)||0; }
  var total=n(deep.totalStock);
  if(!total && (deep.anshan||deep.powder||deep.semiTotal||deep.warehouse||deep.consign)){
    total=n(deep.anshan)+n(deep.powder)+n(deep.semiTotal)+n(deep.warehouse)+n(deep.consign);
  }
  var anshan=n(deep.anshan);
  var unrestricted=n(deep.finishedStock);
  var freeze=n(deep.freeze);
  var qc=n(deep.finishedQc);
  var z=deep.zmmr;
  if(isSummary){
    z={
      alignStock: deep.zmmrAlign,
      unrestrictedAll: deep.zmmrUnrestrictedAll,
      unrestricted4301: deep.zmmrUnrestricted4301,
      matchVisible: deep.zmmrMatchVisible,
      available: deep.zmmrAvailable,
      sdOccupy: deep.zmmrSdOccupy,
      qi: deep.finishedQc,
      freeze: deep.freeze,
      availPass: deep.zmmrAvailPass,
      availFail: deep.zmmrAvailFail,
      availUnknown: deep.zmmrAvailUnknown,
      availByGrade: null,
      stock8301: null, stock4101: null, stock4301: null,
      aligned: n(deep.zmmrAlign)>0
    };
  }
  var hasZmmr=!!(z && (z.aligned || z.available!=null || n(z.alignStock)>0 || n(z.matchVisible)>0
    || n(z.unrestrictedAll)>0 || z.qi!=null || z.freeze!=null));
  if(isSummary) hasZmmr=hasZmmr||n(deep.zmmrAlign)>0;
  if(hasZmmr){
    if(n(z.alignStock)>0) anshan=n(z.alignStock);
    // ZMMR 非限制可为 0（全在质检/冻结），须覆盖 ZPPR/主表残留的「七彩成品库存」
    if(z.unrestrictedAll!=null || isSummary){
      unrestricted=n(z.unrestrictedAll);
    }else if(n(z.matchVisible)>0 || n(z.unrestricted4301)>=0){
      unrestricted=round2(n(z.matchVisible)+n(z.unrestricted4301));
    }
    if(z.qi!=null) qc=n(z.qi);
    else if(isSummary) qc=n(deep.finishedQc);
    if(z.freeze!=null) freeze=n(z.freeze);
    else if(isSummary) freeze=n(deep.freeze);
  }
  // 鞍山 = 非限制 + 质检 + 冻结；分量之和与总计不符时以鞍山/ZMMR 总计为准
  var partsSum=round2(unrestricted+freeze+qc);
  if(anshan>0.0001 && partsSum>anshan+0.01){
    unrestricted=Math.max(0, round2(anshan-freeze-qc));
  }else if(!(anshan>0) && partsSum>0){
    anshan=partsSum;
  }else if(anshan>0.0001 && !(unrestricted>0) && partsSum<anshan-0.01){
    unrestricted=Math.max(0, round2(anshan-freeze-qc));
  }
  var loc4301=hasZmmr?n(z.unrestricted4301):(n(deep.stock4301)||0);
  if(!(loc4301>0) && hasZmmr && n(z.stock4301)>0) loc4301=n(z.stock4301);
  var matchStock=hasZmmr && z.matchVisible!=null ? n(z.matchVisible) : Math.max(0, round2(unrestricted-loc4301));
  var availVal=hasZmmr && z.available!=null ? n(z.available) : null;
  var sdOccupy=hasZmmr ? n(z.sdOccupy) : 0;
  if(availVal!=null && !(sdOccupy>0) && matchStock>0) sdOccupy=Math.max(0, round2(matchStock-availVal));
  return {
    deep: deep, z: z, hasZmmr: hasZmmr,
    total: total, anshan: anshan, unrestricted: unrestricted, freeze: freeze, qc: qc,
    powder: n(deep.powder), semiTotal: n(deep.semiTotal), warehouse: n(deep.warehouse), consign: n(deep.consign),
    loc4301: loc4301, matchStock: matchStock, availVal: availVal, sdOccupy: sdOccupy,
    availPass: hasZmmr?n(z.availPass):0, availFail: hasZmmr?n(z.availFail):0, availUnknown: hasZmmr?n(z.availUnknown):0
  };
}

/** 上方汇总 + 可选右侧形态圆环；匹配库存内嵌真正可用 */
function buildInvDeepSummaryHtml(m, ringHtml){
  if(!m) return ringHtml || '';
  function ton(v){ return fmt(Number(v)||0)+'<small>吨</small>'; }
  var match=Number(m.matchStock)||0;
  var avail=m.availVal;
  var sd=Number(m.sdOccupy)||0;
  var availPct=match>0 && avail!=null ? Math.min(100, Math.max(0, Math.round(avail/match*1000)/10)) : 0;
  var sdPct=match>0 ? Math.min(100, Math.max(0, Math.round(sd/match*1000)/10)) : 0;

  var left='<div class="inv-sum">';
  left+='<div class="inv-sum-title">关键汇总</div>';
  left+='<div class="inv-sum-grid inv-sum-grid-3">';
  left+='<div class="inv-sum-card"><div class="inv-sum-l">库存合计</div><div class="inv-sum-v">'+ton(m.total)+'</div><div class="inv-sum-s">含外地仓</div></div>';
  left+='<div class="inv-sum-card"><div class="inv-sum-l">鞍山成品</div><div class="inv-sum-v">'+ton(m.anshan)+'</div><div class="inv-sum-s">非限制+质检+冻结</div></div>';
  // 匹配库存：大数里嵌套真正可用 + SD占用
  left+='<div class="inv-sum-card inv-sum-match">';
  left+='<div class="inv-sum-l">匹配库存</div>';
  left+='<div class="inv-sum-v">'+ton(match)+'</div>';
  left+='<div class="inv-sum-s">匹配界面库存（已排除发货库位 4301）</div>';
  if(avail!=null){
    left+='<div class="inv-sum-nest">';
    left+='<div class="inv-sum-nest-bar" title="绿=真正可用，橙=SD占用">';
    left+='<i class="is-avail" style="width:'+Math.max(availPct, avail>0?2:0)+'%"></i>';
    left+='<i class="is-sd" style="width:'+Math.max(sdPct, sd>0?2:0)+'%"></i>';
    left+='</div>';
    left+='<div class="inv-sum-nest-row is-avail">';
    left+='<span>真正可用</span><b>'+fmt(avail)+'吨</b>';
    // 合格/不合格紧跟吨数，不另起一行
    if(m.availPass>0.0001 || m.availFail>0.0001 || m.availUnknown>0.0001){
      left+='<span class="inv-sum-inline-grades" title="等级≥4 为不合格">';
      if(m.availPass>0.0001) left+='<i class="is-pass">合格 '+fmt(m.availPass)+'</i>';
      if(m.availFail>0.0001) left+='<i class="is-fail">不合格 '+fmt(m.availFail)+'</i>';
      if(m.availUnknown>0.0001) left+='<i class="is-unk">未分级 '+fmt(m.availUnknown)+'</i>';
      left+='</span>';
    }
    left+='<em>'+fmt(availPct,1)+'%</em>';
    left+='</div>';
    left+='<div class="inv-sum-nest-row is-sd"><span>SD占用</span><b>'+fmt(sd)+'吨</b><em>'+fmt(sdPct,1)+'%</em></div>';
    left+='</div>';
  } else {
    left+='<div class="inv-sum-s" style="margin-top:8px">暂无 ZMMR，无法拆真正可用</div>';
  }
  left+='</div>';
  left+='</div>';
  left+='</div>';

  if(!ringHtml) return left;
  return '<div class="inv-top-row">'+left+'<div class="inv-ring-block">'+ringHtml+'</div></div>';
}

function buildInvRingHtml(nonZero, totalStock, chartDataJson){
  var h='<div class="inv-ring-title">形态构成（主表）</div>';
  h+='<div class="inv-ring-body">';
  h+='<div class="inv-ring-canvas"><canvas id="drawerInvChart"></canvas></div>';
  h+='<div class="inv-ring-legend">';
  (nonZero||[]).forEach(function(item){
    var pct=totalStock>0?Math.round(item.val/totalStock*1000)/10:0;
    h+='<div class="inv-ring-leg-row"><i style="background:'+item.clr+'"></i><span class="n">'+item.label+'</span><span class="v">'+fmt(item.val)+'</span><span class="p">'+fmt(pct,1)+'%</span></div>';
  });
  h+='</div></div>';
  h+='<scr'+'ipt data-chart=\''+chartDataJson+'\' data-total="'+totalStock+'"></scr'+'ipt>';
  return h;
}

/** 下方明细：构成条 / 鞍山饼 / 漏斗 / 等级图 */
function buildInvDeepDiveHtml(deep, meta, isSummary){
  if(!deep){
    return '<div class="inv-deep"><div class="inv-deep-title">结构明细</div><div class="inv-deep-empty">暂无结构数据</div></div>';
  }
  var m=computeInvDeepMetrics(deep, isSummary);
  if(!m) return '';
  function n(v){ return Number(v)||0; }
  function ton(v){ return fmt(n(v))+'<small>吨</small>'; }
  function stepHead(num, title, tip){
    return '<div class="inv-deep-step-h"><span class="inv-deep-step-num">'+num+'</span><div><div class="inv-deep-step-t">'+escapeHtml(title)+'</div>'+(tip?('<div class="inv-deep-step-tip">'+escapeHtml(tip)+'</div>'):'')+'</div></div>';
  }
  function barPct(part, whole){
    var p=n(whole)>0?Math.min(100, Math.round(n(part)/n(whole)*1000)/10):0;
    return p;
  }
  function flowRow(label, val, tip, cls){
    return '<div class="inv-deep-flow-row'+(cls?' '+cls:'')+'">'
      +'<div class="inv-deep-flow-l"><span class="inv-deep-flow-name">'+escapeHtml(label)+'</span>'
      +(tip?('<span class="inv-deep-flow-tip">'+escapeHtml(tip)+'</span>'):'')
      +'</div><div class="inv-deep-flow-v">'+ton(val)+'</div></div>';
  }

  var total=m.total, anshan=m.anshan, unrestricted=m.unrestricted, freeze=m.freeze, qc=m.qc;
  var loc4301=m.loc4301, matchStock=m.matchStock, availVal=m.availVal, sdOccupy=m.sdOccupy;
  var z=m.z, hasZmmr=m.hasZmmr;

  var h='<div class="inv-deep">';
  h+='<div class="inv-deep-title">结构明细'+(isSummary?' · 全表':'')+'</div>';
  h+='<div class="inv-deep-guide">下面展开看构成与占用；上方汇总已列出结论数</div>';

  // ① 库存合计构成（不再重复大数字）
  h+='<div class="inv-deep-step">';
  h+=stepHead('1','库存合计怎么构成','鞍山成品 + 粉料在产 + 半成品 + 地方仓 + 寄售');
  var parts=[
    {l:'鞍山成品',v:anshan,c:'var(--primary)'},
    {l:'粉料在产',v:m.powder,c:'var(--warning)'},
    {l:'半成品',v:m.semiTotal,c:'var(--purple)'},
    {l:'地方仓',v:m.warehouse,c:'#06B6D4'},
    {l:'寄售',v:m.consign,c:'var(--danger)'}
  ];
  h+='<div class="inv-deep-stack">';
  parts.forEach(function(p){
    var w=barPct(p.v, total);
    if(w<=0 && n(p.v)<=0) return;
    h+='<div class="inv-deep-stack-seg" style="flex:'+(Math.max(w,0.5))+';0;background:'+p.c+'" title="'+escapeHtml(p.l)+' '+fmt(p.v)+'吨"></div>';
  });
  h+='</div>';
  h+='<div class="inv-deep-stack-legend">';
  parts.forEach(function(p){
    if(n(p.v)<=0) return;
    h+='<span><i style="background:'+p.c+'"></i>'+escapeHtml(p.l)+' <b>'+fmt(p.v)+'</b></span>';
  });
  h+='</div></div>';

  // ② 鞍山成品
  h+='<div class="inv-deep-step">';
  h+=stepHead('2','鞍山成品怎么拆','鞍山 = 非限制（七彩成品）+ 质检 + 冻结');
  h+='<div class="inv-deep-panel">';
  h+='<div class="inv-deep-panel-h"><span>鞍山成品库存</span><strong>'+ton(anshan)+'</strong></div>';
  var anshanSlices=[
    {l:'非限制（七彩成品）',v:unrestricted,c:'#4F6EF7'},
    {l:'质检',v:qc,c:'#10B981'},
    {l:'冻结',v:freeze,c:'#06B6D4'}
  ].filter(function(x){ return n(x.v)>0.0001; });
  if(anshan>0 && !anshanSlices.length){
    anshanSlices=[{l:'鞍山成品（未拆分）',v:anshan,c:'#4F6EF7'}];
  }
  var anshanPieTotal=anshan>0?anshan:(anshanSlices.reduce(function(s,x){ return s+n(x.v); },0)||anshan);
  if(anshanPieTotal>0 && anshanSlices.length){
    h+='<div class="inv-deep-pie-row">';
    h+='<div class="inv-deep-pie-wrap"><canvas id="drawerInvDeepAnshanChart"></canvas></div>';
    h+='<div class="inv-deep-pie-legend">';
    anshanSlices.forEach(function(item){
      var pct=anshanPieTotal>0?Math.round(n(item.v)/anshanPieTotal*1000)/10:0;
      h+='<div class="inv-deep-pie-item">';
      h+='<span class="inv-deep-pie-dot" style="background:'+item.c+'"></span>';
      h+='<span class="inv-deep-pie-name">'+escapeHtml(item.l)+'</span>';
      h+='<span class="inv-deep-pie-val">'+fmt(n(item.v))+'</span>';
      h+='<span class="inv-deep-pie-pct">'+fmt(pct,1)+'%</span>';
      h+='</div>';
    });
    h+='</div></div>';
    h+='<scr'+'ipt data-anshan-chart=\''+JSON.stringify(anshanSlices.map(function(x){return {l:x.l,v:n(x.v),c:x.c};}))+'\' data-anshan-total="'+anshanPieTotal+'"></scr'+'ipt>';
  } else {
    h+='<div class="inv-deep-empty">暂无鞍山成品拆解</div>';
  }
  h+='</div></div>';

  // ③ 漏斗 + 等级
  h+='<div class="inv-deep-step">';
  h+=stepHead('3','匹配库存与真正可用','非限制 − 发货库位4301 = 匹配库存；再减 SD 占用 = 真正可用');
  h+='<div class="inv-deep-funnel">';
  h+=flowRow('非限制（七彩成品库存）', unrestricted, '鞍山 − 质检 − 冻结；库存里仍含发货库位 4301', 'is-base');
  if(loc4301>0.0001){
    h+='<div class="inv-deep-funnel-op">− 发货库位 4301（匹配界面排除）</div>';
    h+=flowRow('其中 4301', loc4301, '已进发货流程，匹配界面不算进可匹配库存', 'is-sub');
  }
  h+='<div class="inv-deep-funnel-op">= 匹配界面「库存汇总」</div>';
  h+=flowRow('匹配库存合计', matchStock, loc4301>0.0001?'非限制去掉 4301 后，与匹配界面一致':'与匹配界面「库存汇总」一致', 'is-mid');
  var shipQtyVal=n(deep.shipQty);
  var shipOccVal=hasZmmr?n(z&&z.shipOccupy):0;
  if(shipQtyVal>0.0001 || shipOccVal>0.0001){
    h+='<div class="inv-deep-funnel-op">其中船样占用 ↓</div>';
    if(shipQtyVal>0.0001){
      h+=flowRow('ZPPR 船样数量', shipQtyVal, 'ZPPR013「船样数量」/结构估算', 'is-sub');
    }
    if(shipOccVal>0.0001){
      h+=flowRow('ZMMR 船样占用', shipOccVal, 'ZMMR001 库位 8301/4101「船样占用」', 'is-sub');
    }
  } else {
    h+='<div class="inv-deep-empty" style="margin:8px 0">船样数量暂无：ZPPR 无船样列或为 0，且 ZMMR「船样占用」为空；请用下方 SD 一次/二次看订单占用</div>';
  }
  if(availVal!=null){
    var sdPct=matchStock>0?Math.min(100, Math.round(sdOccupy/matchStock*1000)/10):0;
    h+='<div class="inv-deep-funnel-op">其中被订单占用 ↓</div>';
    h+='<div class="inv-deep-flow-row is-deduct">';
    h+='<div class="inv-deep-flow-l">';
    h+='<span class="inv-deep-flow-name">SD 一次 / 二次占用</span>';
    h+='<span class="inv-deep-flow-tip">匹配库存里已被销售订单占用的部分</span>';
    if(matchStock>0){
      h+='<div class="inv-deep-deduct-bar" title="占用占匹配库存 '+fmt(sdPct,1)+'%">';
      h+='<i class="is-sd" style="width:'+Math.max(sdPct, sdOccupy>0?2:0)+'%"></i>';
      h+='<i class="is-left" style="width:'+Math.max(0,100-sdPct)+'%"></i>';
      h+='</div>';
      h+='<span class="inv-deep-flow-tip">占匹配库存 <b>'+fmt(sdPct,1)+'%</b> · 剩余即真正可用</span>';
    }
    h+='</div>';
    h+='<div class="inv-deep-flow-v">'+ton(sdOccupy)+'</div>';
    h+='</div>';
    h+=flowRow('真正可用（可用数量）', availVal, '匹配界面「可用数汇总」', 'is-focus');
    if(availVal<0){
      h+='<div class="inv-deep-neg-note">可用数量为负：SAP 原值（占用超过非限制），未做归零</div>';
    }
    var aPass=m.availPass, aFail=m.availFail, aUnk=m.availUnknown;
    var gradeSlices=[];
    if(aPass>0.0001) gradeSlices.push({l:'合格品（等级1–3）',v:aPass,c:'#10B981'});
    if(aFail>0.0001) gradeSlices.push({l:'不合格品（等级≥4）',v:aFail,c:'#F75E5E'});
    if(aUnk>0.0001) gradeSlices.push({l:'未分级',v:aUnk,c:'#94A3B8'});
    if(gradeSlices.length && (aPass+aFail+aUnk)>0.0001){
      var gTotal=aPass+aFail+aUnk;
      h+='<div class="inv-deep-grade-panel">';
      h+='<div class="inv-deep-grade-h">真正可用 · 按产品等级</div>';
      h+='<div class="inv-deep-grade-tip">产品等级 ≥ 4 计为不合格品</div>';
      h+='<div class="inv-deep-pie-row">';
      h+='<div class="inv-deep-pie-wrap"><canvas id="drawerInvDeepGradeChart"></canvas></div>';
      h+='<div class="inv-deep-pie-legend">';
      gradeSlices.forEach(function(item){
        var pct=gTotal>0?Math.round(n(item.v)/gTotal*1000)/10:0;
        h+='<div class="inv-deep-pie-item">';
        h+='<span class="inv-deep-pie-dot" style="background:'+item.c+'"></span>';
        h+='<span class="inv-deep-pie-name">'+escapeHtml(item.l)+'</span>';
        h+='<span class="inv-deep-pie-val">'+fmt(n(item.v))+'</span>';
        h+='<span class="inv-deep-pie-pct">'+fmt(pct,1)+'%</span>';
        h+='</div>';
      });
      h+='</div></div>';
      if(z && z.availByGrade && z.availByGrade.length){
        h+='<div class="inv-deep-grade-detail">';
        z.availByGrade.forEach(function(g){
          if(!(n(g.available)>0.0001)) return;
          var tag=g.grade>=4?'fail':(g.grade>=1?'pass':'unk');
          h+='<span class="inv-deep-grade-chip is-'+tag+'">等级'+(g.grade||'?')+' '+(g.label||'')+' <b>'+fmt(n(g.available))+'</b>吨</span>';
        });
        h+='</div>';
      }
      h+='<scr'+'ipt data-grade-chart=\''+JSON.stringify(gradeSlices.map(function(x){return {l:x.l,v:n(x.v),c:x.c};}))+'\' data-grade-total="'+gTotal+'"></scr'+'ipt>';
      h+='</div>';
    }
  } else {
    h+='<div class="inv-deep-empty" style="margin-top:8px">暂无 ZMMR 可用数量，无法给出真正可用</div>';
  }
  h+='</div>';

  if(hasZmmr && !isSummary && z && (n(z.stock8301)>0 || n(z.stock4101)>0 || n(z.stock4301)>0)){
    h+='<details class="inv-deep-audit"><summary>库位明细（核对用）</summary><div class="inv-deep-audit-body">';
    h+='<div class="inv-deep-audit-hint">匹配库存只看 8301+4101；4301 是发货库位，仅计入鞍山/七彩成品，匹配时排除。</div>';
    h+='<div class="inv-deep-split">';
    if(n(z.stock8301)>0) h+='<div class="inv-deep-m"><span class="inv-deep-m-l">8301（匹配库位）</span><span class="inv-deep-m-v">'+ton(z.stock8301)+'</span></div>';
    if(n(z.stock4101)>0) h+='<div class="inv-deep-m"><span class="inv-deep-m-l">4101（匹配库位）</span><span class="inv-deep-m-v">'+ton(z.stock4101)+'</span></div>';
    if(n(z.stock4301)>0) h+='<div class="inv-deep-m"><span class="inv-deep-m-l">4301（发货库位·匹配排除）</span><span class="inv-deep-m-v">'+ton(z.stock4301)+'</span></div>';
    h+='</div></div></details>';
  }
  h+='</div>';

  h+='</div>';
  return h;
}
function buildDrawerDetail(type, dataStr){
  try{
    var d=JSON.parse(dataStr);
    var t=d.t||type;
    var h='';
    if(t==='dye'){
      var p=getActiveData();
      var totalDye=p.monthly.reduce(function(a,x){return a+(x.dye||0);},0);
      var planSummary=getActivePlanSummary(d.month);
      var curMonthPlanTotal=round2(planSummary.monthPlan||0);
      curMonthPlanTotal = Math.round(curMonthPlanTotal * 100) / 100;
      var monthlyPlan=curMonthPlanTotal>0?curMonthPlanTotal:0;
      var monthSAP=p.monthly[d.month-1]?p.monthly[d.month-1].dye:0;
      var monthActual=p.monthly[d.month-1]?p.monthly[d.month-1].actual||0:0;
      var sapRate=monthlyPlan>0?monthSAP/monthlyPlan:0;
      var oaRate=monthlyPlan>0?monthActual/monthlyPlan:0;
      h='<h4>染颜料产量 - '+dataYear+'年'+d.month+'月详情</h4>';
      h+='<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px">';
      h+='<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">SAP入库</span><br><strong style="font-size:18px;color:var(--primary)">'+fmt(monthSAP)+' 吨</strong></div>';
      h+='<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">实际入库</span><br><strong style="font-size:18px;color:var(--success)">'+fmt(monthActual)+' 吨</strong></div>';
      h+='</div>';
      h+='<p style="margin-bottom:8px">月计划: '+(monthlyPlan>0?(fmt(monthlyPlan)+' 吨'):'空')+' | SAP完成率: '+(monthlyPlan>0?fmt(sapRate*100,1)+'%':'-')+' | OA完成率: '+(monthlyPlan>0?fmt(oaRate*100,1)+'%':'-')+'</p>';
      h+='<table><thead><tr><th>月份</th><th>SAP入库(吨)</th><th>OA入库(吨)</th><th>月计划(吨)</th><th>SAP达成率</th><th>进度</th></tr></thead><tbody>';
      p.monthly.forEach(function(x){
        var summaryForThisMonth = getActivePlanSummary(x.month);
        var planForThisMonth = summaryForThisMonth.monthPlan || 0;
        var planRate=planForThisMonth>0?x.dye/planForThisMonth*100:0;
        var barClr=planRate>=100?'green':planRate>=85?'orange':'red';
        h+='<tr'+(x.month===d.month?' style="font-weight:700;background:var(--surface)"':'')+'><td>'+dataYear+'年'+x.month+'月</td><td class="num">'+fmt(x.dye)+'</td><td class="num">'+fmt(x.actual||0)+'</td><td class="num">'+(planForThisMonth>0?fmt(planForThisMonth):'空')+'</td><td class="num" style="color:'+(planForThisMonth<=0?'var(--text-dim)':(planRate>=100?'var(--success)':planRate>=85?'var(--warning)':'var(--danger)'))+'">'+(planForThisMonth>0?fmt(planRate,1)+'%':'-')+'</td><td>'+(planForThisMonth>0?progressBar(x.dye,planForThisMonth,barClr):'-')+'</td></tr>';
      });
      h+='</tbody></table><p style="font-size:11px;color:var(--text-dim);margin-top:8px">年累计SAP: '+fmt(totalDye)+'吨 | 月均: '+fmt(totalDye/d.month)+'吨 | 当前月计划: '+(monthlyPlan>0?fmt(monthlyPlan)+'吨':'空')+'</p>';
      return h;
    }
    if(t==='sc_metric'){
      // 厂区发货：周度 + 交货单按产品下钻（异步加载）
      if(d.key==='厂区发货'){
        return buildFactoryShipDrawerShell(d.month);
      }
      var scData=getSCData(d.month); var m=scData.metrics[d.key];
      if(!m) return '<p>该月份暂无数据</p>';
      var wkNames=['第一周(1-11)','第二周(12-18)','第三周(19-25)','第四周(26-31)'];
      h='<h4>'+d.label+' - '+d.month+'月详情</h4>';
      h+='<p style="margin-bottom:8px">月累计: '+fmt(m.monthly)+' '+d.unit+' | 月计划: '+(m.plan||'-')+' '+d.unit+' | 完成率: '+pct(m.rate||0)+'</p>';
      if(m.plan) h+=progressBar(m.monthly,m.plan,m.rate>=0.9?'green':m.rate>=0.6?'orange':'red')+'<br>';
      h+='<table style="margin-top:12px"><thead><tr><th>周期</th><th>累计('+d.unit+')</th><th>占比</th></tr></thead><tbody>';
      (m.weeks||[]).forEach(function(w,i){h+='<tr><td>'+wkNames[i]+'</td><td class="num">'+fmt(w)+'</td><td class="num">'+fmt(m.monthly>0?w/m.monthly*100:0,1)+'%</td></tr>';});
      h+='</tbody></table>';
      return h;
    }
    if(t==='plan'){
      return buildPlanDrawerContent(d.month);
    }
    if(t==='past_month'){
      var p3=getActiveData();
      var pastTotal2=p3.monthly.reduce(function(a,x,i){return i<d.month?a+(x.dye||0):a;},0);
      var pastAvg2=pastTotal2/d.month;
      var m2=p3.monthly[d.month-1];
      var pastRate2=pastAvg2>0?m2.dye/pastAvg2:0;
      var ma2=m2.actual||0;
      h='<h4>月产量达成 - '+d.month+'月详情</h4>';
      h+='<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">';
      h+='<div style="background:var(--surface);border-radius:8px;padding:8px;text-align:center"><span style="font-size:10px;color:var(--text-dim)">SAP入库</span><br><strong style="color:var(--primary)">'+fmt(m2.dye)+'吨</strong></div>';
      h+='<div style="background:var(--surface);border-radius:8px;padding:8px;text-align:center"><span style="font-size:10px;color:var(--text-dim)">实际入库</span><br><strong style="color:var(--success)">'+fmt(ma2)+'吨</strong></div>';
      h+='</div>';
      h+='<p>月均SAP(1-'+d.month+'月): '+fmt(pastAvg2)+'吨</p>';
      h+=progressBar(m2.dye,pastAvg2,pastRate2>=1?'green':pastRate2>=0.85?'orange':'red')+'<br>';
      h+='<p style="font-size:11px;color:var(--text-muted);margin-top:8px">达成率 = 当月SAP入库 / 月均SAP入库<br>≥100% 高于平均 | ≥85% 正常 | <85% 偏低</p>';
      return h;
    }
    if(t==='proc_item'){
      var raw=store.rawMaterials||{};
      var items4=raw.items||[];
      var procItem=null;
      for(var pi=0; pi<items4.length; pi++){
        if(items4[pi].key === d.key){ procItem=items4[pi]; break; }
      }
      if(!procItem) return '<p>未找到原料 '+escapeHtml(d.key||'')+' 的数据</p>';
      var meta4=procurementStatusMeta(procItem.status);
      h='';
      if(typeof procRiskState!=='undefined' && procRiskState.fromRisk){
        var backLabel=procRiskState.fromRisk==='follow'?'← 返回采购跟进':'← 返回风险列表';
        h+='<p style="margin:0 0 12px"><button type="button" class="btn btn-sm" onclick="backToProcRiskList()">'+backLabel+'</button></p>';
      }
      h+='<h4>'+escapeHtml(procItem.key)+' — 原料监控</h4>';
      h+='<div style="font-size:12px;color:var(--text-dim);margin-bottom:10px">'+escapeHtml(procItem.name||'')+'</div>';
      h+='<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px">';
      h+='<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">当前库存</span><br><strong style="font-size:18px;color:var(--primary)">'+fmt(procItem.available,2)+' 吨</strong></div>';
      h+='<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">安全库存</span><br><strong style="font-size:18px;color:var(--warning)">'+(procItem.constraintMatched||procItem.safeStockKg>0?fmt(procItem.safeStock,2)+' 吨':'-')+'</strong></div>';
      h+='<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">安全差额</span><br><strong style="font-size:18px;color:'+(Number(procItem.safeGap||0)<0?'var(--danger)':'var(--success)')+'">'+(procItem.safeGap!=null?fmt(procItem.safeGap,2)+' 吨':'-')+'</strong></div>';
      h+='</div>';
      if(typeof attachRawFollowFields==='function' && typeof getRawFollowMonth==='function'){
        attachRawFollowFields(procItem, getRawFollowMonth());
        var fm=getRawFollowMonth();
        h+='<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-bottom:12px">';
        h+='<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">'+fm+'月需求</span><br><strong style="font-size:16px">'+(procItem.followDemand!=null?fmt(procItem.followDemand,2)+' 吨':'-')+'</strong></div>';
        h+='<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">'+fm+'月采购计划</span><br><strong style="font-size:16px">'+(procItem.followPlan!=null?fmt(procItem.followPlan,2)+' 吨':'-')+'</strong></div>';
        h+='</div>';
      }
      h+='<div style="margin-bottom:12px"><span style="display:inline-block;padding:2px 8px;border-radius:999px;background:'+meta4.bg+';color:'+meta4.color+';font-size:12px;font-weight:600">'+escapeHtml(procItem.status)+'</span>'+(procItem.exclusive?' <span style="margin-left:6px;color:var(--warning);font-size:12px">独家供应</span>':'')+'</div>';
      h+='<table><thead><tr><th>字段</th><th>值</th></tr></thead><tbody>';
      h+='<tr><td>物料编码</td><td>'+escapeHtml(ensureArray(procItem.materialCodes).join(' / ') || procItem.materialCode || '-')+'</td></tr>';
      h+='<tr><td>监控库位</td><td>'+escapeHtml(ensureArray(procItem.locations).join(' / ') || '-')+'</td></tr>';
      h+='<tr><td>存放位置</td><td>'+escapeHtml(procItem.storagePlace || '-')+'</td></tr>';
      h+='<tr><td>供应商</td><td>'+escapeHtml(ensureArray(procItem.suppliers).join(' / ') || '-')+'</td></tr>';
      h+='<tr><td>采购天数</td><td>'+(procItem.purchaseLeadDays?fmt(procItem.purchaseLeadDays,0)+' 天':'-')+'</td></tr>';
      h+='<tr><td>最小来货量</td><td>'+(procItem.minOrder?fmt(procItem.minOrder,2)+' 吨':'-')+'</td></tr>';
      h+='<tr><td>月均需求</td><td>'+(procItem.need?fmt(procItem.need,2)+' 吨':'-')+'</td></tr>';
      h+='<tr><td>包装/规格</td><td>'+escapeHtml([procItem.packaging, procItem.spec].filter(Boolean).join(' / ') || '-')+'</td></tr>';
      h+='<tr><td>与原油相关</td><td>'+(procItem.oilLinked?'是':'-')+'</td></tr>';
      h+='<tr><td>单价</td><td>'+(procItem.price?fmt(procItem.price,2):'-')+'</td></tr>';
      h+='<tr><td>备注</td><td>'+escapeHtml(procItem.remark || '-')+'</td></tr>';
      h+='</tbody></table>';
      return h;
    }
    if(t==='proc_risk_list'){
      if(typeof buildProcRiskListHtml==='function') return buildProcRiskListHtml();
      return '<p>原料风险明细加载失败</p>';
    }
    if(t==='inv_product'){
      var prods2=store.inv.products||[];
      var prd=null;
      for(var i=0;i<prods2.length;i++){if(prods2[i].code===d.c){prd=prods2[i];break;}}
      if(!prd) return '<p>未找到产品 '+d.c+' 的数据</p>';
      // totalStock = formula result col[22] (authoritative), items = formula columns for breakdown
      var totalStock=prd.stock||d.s||0;
      var invPname=(typeof invProductDisplayName==='function'?invProductDisplayName(prd):(prd.name||prd.category||''));
      if(!invPname && typeof lookupMaterialProductName==='function') invPname=lookupMaterialProductName(prd.code)||'';
      if(!invPname) invPname=prd.name||prd.category||'';
      var items=[
        {label:'七彩成品库存',val:prd.finished||d.f||0,clr:'#4F6EF7'},
        {label:'半成品库存',val:prd.semi||d.sm||0,clr:'#A855F7'},
        {label:'粉料在产库存',val:prd.powder||d.p||0,clr:'#F7B94F'},
        {label:'上海库',val:prd.shanghai||d.sh||0,clr:'#06B6D4'},
        {label:'广州库',val:prd.guangzhou||d.gz||0,clr:'#10B981'},
        {label:'天津库',val:prd.tianjin||d.tj||0,clr:'#F59E0B'},
        {label:'寄售仓库(普立万+威士伯)',val:prd.consign||d.cs||0,clr:'#EF4444'}
      ];
      // Filter to non-zero items for chart
      var nonZero=items.filter(function(x){return x.val>0;});
      var chartData=JSON.stringify(nonZero.map(function(x){return {l:x.label,v:x.val,c:x.clr};}));
      // 深挖字段回填
      var deepView=prd.deep?Object.assign({},prd.deep):null;
      if(deepView){
        if(!(deepView.totalStock>0) && totalStock) deepView.totalStock=totalStock;
        if(!(deepView.powder>0) && prd.powder) deepView.powder=prd.powder;
        if(!(deepView.semiTotal>0) && prd.semi) deepView.semiTotal=prd.semi;
        if(!(deepView.consign>0) && prd.consign) deepView.consign=prd.consign;
        var whView=(prd.shanghai||0)+(prd.guangzhou||0)+(prd.tianjin||0);
        if(!(deepView.warehouse>0) && whView>0) deepView.warehouse=Math.round(whView*100)/100;
        var hasZmmrDeep=!!(deepView.zmmr && deepView.zmmr.aligned);
        if(!hasZmmrDeep && !(deepView.finishedStock>0) && prd.finished) deepView.finishedStock=prd.finished;
        if(!hasZmmrDeep && !(deepView.anshan>0) && prd.finished){
          deepView.anshan=Math.round(((prd.finished||0)+(deepView.freeze||0)+(deepView.finishedQc||0))*100)/100;
        }
        if(totalStock) deepView.totalStock=totalStock;
      }
      var deepMetrics=computeInvDeepMetrics(deepView, false);

      h='<h4>'+escapeHtml(d.c)+' — 库存详情</h4>';
      if(invPname) h+='<p style="margin-bottom:8px;font-size:12px;color:var(--text-dim)">物料品名: <strong style="color:var(--text)">'+escapeHtml(invPname)+'</strong>'+(prd.category&&prd.category!==invPname?' · 类别 '+escapeHtml(prd.category):'')+'</p>';
      h+=buildInvDeepSummaryHtml(deepMetrics, buildInvRingHtml(nonZero, totalStock, chartData));
      if(prd.stock<10) h+='<p style="color:var(--danger);font-weight:600;margin:8px 0 0">低库存预警：当前库存低于 10 吨</p>';
      h+=buildInvDeepDiveHtml(deepView, store.inv.deepMeta, false);
      return h;
    }
    if(t==='inv_warn_total'){
      // Follow formula SUM(B,E,H,N,O,P,Q,R): f=finished, p=powder, sm=semi, sh/gz/tj=warehouses, cs=consign
      var wt2=((d.f||0)+(d.p||0)+(d.sm||0)+(d.sh||0)+(d.gz||0)+(d.tj||0)+(d.cs||0))||1;
      h='<h4>库存合计 — 构成占比</h4>';
      var items2=[
        {label:'七彩成品库存',val:d.f||0,clr:'#4F6EF7'},
        {label:'粉料在产库存',val:d.p||0,clr:'#F7B94F'},
        {label:'半成品库存',val:d.sm||0,clr:'#A855F7'},
        {label:'上海库',val:d.sh||0,clr:'#06B6D4'},
        {label:'广州库',val:d.gz||0,clr:'#10B981'},
        {label:'天津库',val:d.tj||0,clr:'#F59E0B'},
        {label:'寄售仓库(普立万+威士伯)',val:d.cs||0,clr:'#EF4444'}
      ];
      var nonZero2=items2.filter(function(x){return x.val>0;});
      var chartData2=JSON.stringify(nonZero2.map(function(x){return {l:x.label,v:x.val,c:x.clr};}));
      var sumMetrics=computeInvDeepMetrics(store.inv.deepSummary, true);
      h='<h4>库存合计 — 详情</h4>';
      h+=buildInvDeepSummaryHtml(sumMetrics, buildInvRingHtml(nonZero2, wt2, chartData2));
      h+=buildInvDeepDiveHtml(store.inv.deepSummary, store.inv.deepMeta, true);
      return h;
    }
    if(t==='inv_summary'){
      var prods3=store.inv.products||[];
      var isum2=store.inv.summary||{};
      if(d.k==='finished'){
        var topF=[].concat(prods3).sort(function(a,b){return (b.finished||0)-(a.finished||0);}).slice(0,10);
        h='<h4>七彩产成品库存 — TOP10</h4>';
        h+='<table><thead><tr><th>产品编码</th><th>成品库存(吨)</th><th>库存预警合计(吨)</th><th>进度</th></tr></thead><tbody>';
        var maxF=topF.length>0?(topF[0].finished||0):1;
        topF.forEach(function(x){h+='<tr><td>'+x.code+'</td><td class="num">'+fmt(x.finished||0)+'</td><td class="num">'+fmt(x.warnTotal||x.stock)+'</td><td>'+progressBar(x.finished||0,maxF)+'</td></tr>';});
        h+='</tbody></table>';
      } else if(d.k==='semi'){
        var topS=[].concat(prods3).sort(function(a,b){return (b.semi||0)-(a.semi||0);}).slice(0,10);
        h='<h4>半成品库存 — TOP10</h4>';
        h+='<table><thead><tr><th>产品编码</th><th>半成品(吨)</th><th>库存预警合计(吨)</th><th>进度</th></tr></thead><tbody>';
        var maxS=topS.length>0?(topS[0].semi||0):1;
        topS.forEach(function(x){h+='<tr><td>'+x.code+'</td><td class="num">'+fmt(x.semi||0)+'</td><td class="num">'+fmt(x.warnTotal||x.stock)+'</td><td>'+progressBar(x.semi||0,maxS)+'</td></tr>';});
        h+='</tbody></table>';
      } else if(d.k==='powder'){
        var topP=[].concat(prods3).sort(function(a,b){return (b.powder||0)-(a.powder||0);}).slice(0,10);
        h='<h4>在产粉料 — TOP10</h4>';
        h+='<table><thead><tr><th>产品编码</th><th>粉料(吨)</th><th>库存预警合计(吨)</th><th>进度</th></tr></thead><tbody>';
        var maxP=topP.length>0?(topP[0].powder||0):1;
        topP.forEach(function(x){h+='<tr><td>'+x.code+'</td><td class="num">'+fmt(x.powder||0)+'</td><td class="num">'+fmt(x.warnTotal||x.stock)+'</td><td>'+progressBar(x.powder||0,maxP)+'</td></tr>';});
        h+='</tbody></table>';
      } else if(d.k==='shanghai'||d.k==='guangzhou'||d.k==='tianjin'||d.k==='consign'){
        var whKey={shanghai:'shanghai',guangzhou:'guangzhou',tianjin:'tianjin',consign:'consign'}[d.k];
        var whLabel={shanghai:'上海库',guangzhou:'广州库',tianjin:'天津库',consign:'寄售仓库(普立万)'}[d.k];
        var topW=[].concat(prods3).sort(function(a,b){return (b[whKey]||0)-(a[whKey]||0);}).slice(0,10);
        h='<h4>'+whLabel+' — TOP10</h4>';
        h+='<table><thead><tr><th>产品编码</th><th>库存(吨)</th><th>预警合计(吨)</th><th>进度</th></tr></thead><tbody>';
        var maxW=topW.length>0?(topW[0][whKey]||0):1;
        topW.forEach(function(x){h+='<tr><td>'+x.code+'</td><td class="num">'+fmt(x[whKey]||0)+'</td><td class="num">'+fmt(x.warnTotal||x.stock)+'</td><td>'+progressBar(x[whKey]||0,maxW)+'</td></tr>';});
        h+='</tbody></table>';
      }
      return h;
    }
    return '<p>未知类型: '+(t||type||'空')+'</p>';
  }catch(e){ return '<p>数据加载失败: '+e.message+'</p>'; }
}
function showPlanDrawer(type, val, label){
  var plans=(store.plan6&&store.plan6.plans||[]).filter(function(p){return p.month===activeMonth;});
  var filtered;
  if(type==='workshop'){
    filtered=plans.filter(function(p){return p.workshop===val;}).sort(function(a,b){return (b.plan1||0)-(a.plan1||0);});
  } else {
    filtered=plans.filter(function(p){return (p.category1||'未分类')===val;}).sort(function(a,b){return (b.plan1||0)-(a.plan1||0);});
  }
  // Build actual production map from monthlyPlan (dept1+dept2)
  var prodCompleted={};
  var prodDecomposed={};
  [store.dept1,store.dept2].forEach(function(dpt){
    (dpt.monthlyPlan||[]).forEach(function(x){
      var key=x.code;
      prodCompleted[key]=(prodCompleted[key]||0)+(x.completed||0);
      prodDecomposed[key]=(prodDecomposed[key]||0)+(x.decomposed||0);
    });
  });
  // Build workshop actual map from dept1+dept2 workshop data
  var wsActual={};
  [store.dept1,store.dept2].forEach(function(dpt){
    (dpt.workshops||[]).forEach(function(w){
      wsActual[w.id]=((wsActual[w.id]||0)+(w.actual||0));
    });
  });
  var t=filtered.reduce(function(s,x){return s+(x.plan1||0);},0);
  var c='<div style="margin-bottom:12px;color:var(--text-dim)"><strong>'+label+'</strong> — '+filtered.length+'个产品，计划合计: '+fmt(t)+'吨</div>';
  c+='<table><thead><tr><th>工段</th><th>产品编码</th><th>分类</th><th>库存</th><th>需求</th><th>余缺</th><th>计划量</th><th>实际入库</th><th>完成率</th></tr></thead><tbody>';
  filtered.forEach(function(p){
    var v=-p.gap;var gc=v<0?'var(--danger)':'var(--success)';
    var completed=prodCompleted[p.code]||0;
    var rate=p.plan1>0?completed/p.plan1*100:0;
    var rateClr=rate>=100?'var(--success)':rate>=50?'var(--warning)':'var(--danger)';
    c+='<tr>';
    c+='<td>工段'+p.workshop+'</td><td>'+p.code+'</td><td>'+p.category1+'</td>';
    c+='<td class="num">'+fmt(p.totalStock)+'</td><td class="num">'+fmt(p.totalDemand)+'</td>';
    c+='<td class="num" style="color:'+gc+'">'+(v>0?'+':'')+fmt(v)+'</td>';
    c+='<td class="num" style="font-weight:600;color:var(--primary)">'+fmt(p.plan1)+'</td>';
    c+='<td class="num" style="color:'+(completed>0?'var(--success)':'var(--text-dim)')+'">'+(completed>0?fmt(completed):'-')+'</td>';
    c+='<td class="num" style="color:'+rateClr+'">'+(completed>0?fmt(rate,1)+'%':'-')+'</td>';
    c+='</tr>';
  });
  c+='</tbody></table>';
  c+='<p style="font-size:10px;color:var(--text-dim);margin-top:8px">实际入库数据来源：生产运营看板（制造部月度分解计划完成量）。匹配规则：产品编码精确匹配。</p>';
  openDrawer(label+' — 详情',c);
}
function showDailyDevDrawer(dateSerial, wsId, planIn, actualIn, sapIn, dailyDev, dailyShare){
  var dt=serialToDate(dateSerial);
  var pct=planIn>0?actualIn/planIn*100:0;
  var ringColor=pct>=100?'#3ECF8E':pct>=50?'#F59E0B':'#F75E5E';
  var devClr=dailyDev<0?'var(--danger)':'var(--success)';
  var shareClr=dailyShare<0?'var(--danger)':'var(--success)';
  var h='';
  h+='<div style="display:flex;align-items:center;gap:24px;margin-bottom:20px">';
  // Ring chart
  h+='<div style="flex-shrink:0;text-align:center">';
  h+='<svg width="130" height="130" viewBox="0 0 130 130">';
  h+='<circle cx="65" cy="65" r="52" fill="none" stroke="var(--border)" stroke-width="10"/>';
  h+='<circle cx="65" cy="65" r="52" fill="none" stroke="'+ringColor+'" stroke-width="10" stroke-dasharray="'+(pct*3.267)+' 326.7" stroke-linecap="round" transform="rotate(-90 65 65)" style="transition:stroke-dasharray 0.6s"/>';
  h+='<text x="65" y="60" text-anchor="middle" fill="var(--text)" font-size="20" font-weight="700" font-family="var(--font-mono)">'+fmt(pct,1)+'%</text>';
  h+='<text x="65" y="78" text-anchor="middle" fill="var(--text-dim)" font-size="10">达成率</text>';
  h+='</svg></div>';
  // Summary stats
  h+='<div style="flex:1;display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:13px">';
  h+='<div><span style="color:var(--text-dim)">日期</span><br><strong>'+dt+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">工段</span><br><strong>'+wsId+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">全厂计划</span><br><strong>'+fmt(planIn)+' 吨</strong></div>';
  h+='<div><span style="color:var(--text-dim)">全厂实际</span><br><strong>'+fmt(actualIn)+' 吨</strong></div>';
  h+='<div><span style="color:var(--text-dim)">SAP入库</span><br><strong>'+fmt(sapIn||0)+' 吨</strong></div>';
  h+='<div><span style="color:var(--text-dim)">全厂偏差</span><br><strong style="color:'+devClr+'">'+(dailyDev>0?'+':'')+fmt(dailyDev)+' 吨</strong></div>';
  h+='<div style="grid-column:1/-1;border-top:1px solid var(--border);padding-top:8px;margin-top:4px"><span style="color:var(--text-dim);font-size:11px">本工段偏差分摊（按权重）</span><br><strong style="color:'+shareClr+';font-size:13px">'+(dailyShare>0?'+':'')+fmt(dailyShare)+' 吨</strong></div>';
  h+='</div></div>';
  // Progress bar
  h+='<div style="margin-top:8px"><div style="display:flex;justify-content:space-between;margin-bottom:4px;font-size:11px"><span>全厂达成率</span><span>'+fmt(actualIn)+' / '+fmt(planIn)+' 吨</span></div>';
  h+='<div style="height:10px;background:var(--surface);border-radius:5px;overflow:hidden">';
  h+='<div style="height:100%;width:'+Math.min(pct,100)+'%;background:'+ringColor+';border-radius:5px;transition:width 0.5s"></div></div></div>';
  openDrawer('日差异详情 — '+dt+' 工段'+wsId, h);
}
function progressBar(val, max, clr){
  var pct=Math.min(val/max*100,100);
  var c=clr||(pct>=90?'green':pct>=60?'orange':'red');
  return '<div class="progress-wrap"><div class="progress-bar"><div class="progress-fill '+c+'" style="width:'+pct+'%"></div></div><span class="progress-pct">'+fmt(pct,1)+'%</span></div>';
}
function syncDrawerBackdrop(){
  var drawer=document.getElementById('drawerPanel');
  var backdrop=document.getElementById('drawerBackdrop');
  var overlay=document.getElementById('drawerOverlay');
  if(!drawer||!backdrop) return;
  if(!overlay||!overlay.classList.contains('open')){
    backdrop.style.width='0px';
    return;
  }
  backdrop.style.width=Math.max(0, Math.round(drawer.getBoundingClientRect().left))+'px';
}
function initDrawerScrollThrough(){
  var backdrop=document.getElementById('drawerBackdrop');
  if(!backdrop||backdrop._scrollReady) return;
  backdrop._scrollReady=true;
  backdrop.addEventListener('wheel',function(e){
    var overlay=document.getElementById('drawerOverlay');
    if(!overlay||!overlay.classList.contains('open')) return;
    var scroller=document.scrollingElement||document.documentElement;
    scroller.scrollTop+=e.deltaY;
    e.preventDefault();
  },{passive:false});
}
function applySavedDrawerWidth(){
  var drawer=document.getElementById('drawerPanel');
  if(!drawer) return;
  var saved=parseInt(localStorage.getItem('scm_drawer_width')||'',10);
  var maxW=Math.round(window.innerWidth*0.98);
  if(saved>=480 && saved<=maxW) drawer.style.width=saved+'px';
}
function initDrawerResize(){
  applySavedDrawerWidth();
  initDrawerScrollThrough();
  if(!window._drawerResizeBound){
    window._drawerResizeBound=true;
    window.addEventListener('resize',syncDrawerBackdrop);
  }
  var drawer=document.getElementById('drawerPanel');
  var handle=document.getElementById('drawerResizer');
  if(!drawer||!handle||handle._resizeReady) return;
  handle._resizeReady=true;
  var dragging=false,startX=0,startW=0;
  function clampWidth(w){
    return Math.min(Math.round(window.innerWidth*0.98), Math.max(480, Math.round(w)));
  }
  function onMove(e){
    if(!dragging) return;
    var clientX=e.touches?e.touches[0].clientX:e.clientX;
    drawer.style.width=clampWidth(startW+(startX-clientX))+'px';
    syncDrawerBackdrop();
  }
  function onUp(){
    if(!dragging) return;
    dragging=false;
    handle.classList.remove('dragging');
    document.body.style.cursor='';
    document.body.style.userSelect='';
    localStorage.setItem('scm_drawer_width', String(clampWidth(drawer.getBoundingClientRect().width)));
    syncDrawerBackdrop();
    window.removeEventListener('mousemove',onMove);
    window.removeEventListener('mouseup',onUp);
    window.removeEventListener('touchmove',onMove);
    window.removeEventListener('touchend',onUp);
  }
  function onDown(e){
    if(e.button!=null && e.button!==0) return;
    e.preventDefault();
    dragging=true;
    startX=e.touches?e.touches[0].clientX:e.clientX;
    startW=drawer.getBoundingClientRect().width;
    handle.classList.add('dragging');
    document.body.style.cursor='ew-resize';
    document.body.style.userSelect='none';
    window.addEventListener('mousemove',onMove);
    window.addEventListener('mouseup',onUp);
    window.addEventListener('touchmove',onMove,{passive:false});
    window.addEventListener('touchend',onUp);
  }
  handle.addEventListener('mousedown',onDown);
  handle.addEventListener('touchstart',onDown,{passive:false});
}
function openDrawer(title, content, opts){
  opts=opts||{};
  initDrawerResize();
  document.getElementById('drawerTitle').innerHTML=title;
  document.getElementById('drawerBody').innerHTML=content;
  var overlay=document.getElementById('drawerOverlay');
  var drawer=document.getElementById('drawerPanel');
  if(typeof gsap!=='undefined'){
    gsap.killTweensOf([overlay, drawer]);
  }
  if(overlay.classList.contains('open')){
    /* 展开链路会重复 openDrawer：清掉上次关闭动画残留，避免只剩黑色遮罩 */
    if(drawer){
      if(typeof gsap!=='undefined'){
        gsap.set(drawer,{x:0,opacity:1,clearProps:'transform,opacity'});
      }else{
        drawer.style.transform='';
        drawer.style.opacity='';
      }
    }
    if(typeof opts.scrollTop==='number'){
      document.getElementById('drawerBody').scrollTop=opts.scrollTop;
    }
    syncDrawerBackdrop();
    return;
  }
  overlay.classList.add('open');
  if(drawer){
    if(typeof gsap!=='undefined'){
      gsap.fromTo(drawer,{x:80,opacity:0},{x:0,opacity:1,duration:0.3,ease:'power2.out',onComplete:syncDrawerBackdrop});
    }else{
      drawer.style.transform='';
      drawer.style.opacity='';
    }
  }
  syncDrawerBackdrop();
}
function closeDrawer(e){
  if(e && e.target && e.target.id!=='drawerBackdrop') return;
  // Clean up drawer chart
  destroyDrawerCharts();
  try{ destroyShipDbOrderDonutCharts(); }catch(err){}
  var overlay=document.getElementById('drawerOverlay');
  var drawer=document.getElementById('drawerPanel');
  if(typeof gsap!=='undefined'){
    gsap.killTweensOf([overlay, drawer]);
    gsap.to(drawer,{x:60,opacity:0,duration:0.2,ease:'power2.in',onComplete:function(){
      overlay.classList.remove('open');
      gsap.set(drawer,{clearProps:'transform,opacity,x'});
      syncDrawerBackdrop();
    }});
  } else {
    overlay.classList.remove('open');
    if(drawer){ drawer.style.transform=''; drawer.style.opacity=''; }
    syncDrawerBackdrop();
  }
}
function destroyDrawerCharts(){
  ['_drawerChart','_drawerDeepAnshanChart','_drawerDeepGradeChart','_kiDrawerChart'].forEach(function(k){
    if(window[k]){ try{ window[k].destroy(); }catch(err){} window[k]=null; }
  });
}
function renderDrawerInvCharts(){
  destroyDrawerCharts();
  var body=document.getElementById('drawerBody');
  if(!body) return;
  var canvas=document.getElementById('drawerInvChart');
  var script=body.querySelector('script[data-chart]');
  if(canvas && script){
    try{
      var chartData=JSON.parse(script.getAttribute('data-chart'));
      var total=parseFloat(script.getAttribute('data-total'))||1;
      window._drawerChart=new Chart(canvas,{
        type:'doughnut',
        data:{
          labels:chartData.map(function(x){return x.l;}),
          datasets:[{data:chartData.map(function(x){return x.v;}),backgroundColor:chartData.map(function(x){return x.c;}),borderColor:'var(--surface)',borderWidth:2}]
        },
        options:{
          responsive:true,maintainAspectRatio:true,cutout:'55%',
          plugins:{
            legend:{display:false},
            tooltip:{callbacks:{label:function(ctx){var v=ctx.raw;var pct=Math.round(v/total*1000)/10;return ctx.label+': '+v.toFixed(2)+'吨 ('+pct+'%)';}}}
          }
        }
      });
    }catch(e){}
  }
  var anshanCanvas=document.getElementById('drawerInvDeepAnshanChart');
  var anshanScript=body.querySelector('script[data-anshan-chart]');
  if(anshanCanvas && anshanScript){
    try{
      var anshanData=JSON.parse(anshanScript.getAttribute('data-anshan-chart'));
      var anshanTotal=parseFloat(anshanScript.getAttribute('data-anshan-total'))||1;
      window._drawerDeepAnshanChart=new Chart(anshanCanvas,{
        type:'doughnut',
        data:{
          labels:anshanData.map(function(x){return x.l;}),
          datasets:[{data:anshanData.map(function(x){return x.v;}),backgroundColor:anshanData.map(function(x){return x.c;}),borderColor:'var(--surface)',borderWidth:2}]
        },
        options:{
          responsive:true,maintainAspectRatio:true,cutout:'52%',
          plugins:{
            legend:{display:false},
            tooltip:{callbacks:{label:function(ctx){var v=ctx.raw;var pct=Math.round(v/anshanTotal*1000)/10;return ctx.label+': '+v.toFixed(2)+'吨 ('+pct+'%)';}}}
          }
        }
      });
    }catch(e){}
  }
  var gradeCanvas=document.getElementById('drawerInvDeepGradeChart');
  var gradeScript=body.querySelector('script[data-grade-chart]');
  if(gradeCanvas && gradeScript && window.Chart){
    try{
      var gradeData=JSON.parse(gradeScript.getAttribute('data-grade-chart'));
      var gradeTotal=parseFloat(gradeScript.getAttribute('data-grade-total'))||1;
      window._drawerDeepGradeChart=new Chart(gradeCanvas,{
        type:'doughnut',
        data:{
          labels:gradeData.map(function(x){return x.l;}),
          datasets:[{data:gradeData.map(function(x){return x.v;}),backgroundColor:gradeData.map(function(x){return x.c;}),borderColor:'var(--surface)',borderWidth:2}]
        },
        options:{
          responsive:true,maintainAspectRatio:true,cutout:'52%',
          plugins:{
            legend:{display:false},
            tooltip:{callbacks:{label:function(ctx){var v=ctx.raw;var pct=Math.round(v/gradeTotal*1000)/10;return ctx.label+': '+v.toFixed(2)+'吨 ('+pct+'%)';}}}
          }
        }
      });
    }catch(e){}
  }
}
function handleKpiClick(e){
  var card=e.target.closest('.kpi-card');
  if(!card) return;
  var detail=card.getAttribute('data-detail');
  if(!detail) return;
  var label=card.querySelector('.kpi-label');
  var title=label?label.textContent:'详情';
  var content=buildDrawerDetail('',detail);
  openDrawer(title,content);
  try{
    var d=JSON.parse(detail);
    if(d && d.t==='sc_metric' && d.key==='厂区发货'){
      loadFactoryShipDrawer(d.month);
    }
    if(d && (d.t==='inv_warn_total'||d.t==='inv_product'||d.t==='inv_summary')){
      setTimeout(renderDrawerInvCharts,250);
    }
  }catch(err){}
}
function handleInvClick(e){
  var card=e.target.closest('.inv-card');
  if(!card) return;
  var detail=card.getAttribute('data-detail');
  if(!detail) return;
  var codeEl=card.querySelector('.inv-code');
  var pnameEl=card.querySelector('.inv-pname');
  var nameEl=card.querySelector('.inv-name');
  var titleParts=[];
  if(codeEl&&codeEl.textContent) titleParts.push(codeEl.textContent.trim());
  else if(nameEl&&nameEl.textContent) titleParts.push(nameEl.textContent.trim());
  if(pnameEl&&pnameEl.textContent) titleParts.push(pnameEl.textContent.trim());
  var title=(titleParts.join(' / ')||'产品')+' — 库存详情';
  var content=buildDrawerDetail('',detail);
  openDrawer(title,content);
  setTimeout(renderDrawerInvCharts,250);
}
function showShipSampleProductDrawer(idx){
  var products=window._shipSampleProducts||((store.shipSample&&store.shipSample.products)||[]);
  var p=products[idx];
  // #region debug-point C:legacy-product-drawer
  reportLegacyShipDebug('C','production-assistant.html:showShipSampleProductDrawer','[DEBUG] legacy drawer target',{
    requestedIndex:idx,
    sourceLength:products.length,
    sourceIsFiltered:!!window._shipSampleProducts,
    productCode:(p&&p.code)||'',
    orderCount:(p&&p.orderCount)||0
  });
  // #endregion
  if(!p) return;
  if(shipSampleDrawerProductIdx!==idx){
    shipSampleOrderColFilters={};
    shipSampleOrderSortCol='default';
    shipSampleOrderSortDir='desc';
  }
  shipSampleDrawerProductIdx=idx;
  var meta=shipStatusMeta(p.statusKey);
  var sourceOrders=p.orders||[];
  var displayOrders=getShipSampleDisplayOrders(sourceOrders);
  var colFilters=shipSampleOrderColFilters||{};
  var h='';
  h+='<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px">';
  h+='<div style="background:var(--surface);padding:10px;border-radius:8px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">订单数</div><div style="font-weight:700">'+p.orderCount+'</div></div>';
  h+='<div style="background:var(--surface);padding:10px;border-radius:8px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">已匹配未发货</div><div style="font-weight:700;color:var(--primary)">'+fmt(p.matchedQty,1)+' kg</div></div>';
  h+='<div style="background:var(--surface);padding:10px;border-radius:8px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">拼混中</div><div style="font-weight:700;color:var(--warning)">'+fmt(p.mixingQty,1)+' kg</div></div>';
  h+='<div style="background:var(--surface);padding:10px;border-radius:8px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">超周期</div><div style="font-weight:700;color:var(--danger)">'+fmt(p.overdueQty,1)+' kg</div></div>';
  h+='</div>';
  h+='<div style="margin-bottom:10px;font-size:12px;color:var(--text-dim)">产品名称: '+escapeHtml(p.name||'-')+' | 最早匹配: '+escapeHtml(p.earliestMatchDateLabel||'-')+' | 最长账龄: '+(p.oldestAgeDays||0)+'天 | '+shipStatusBadge(p.statusKey,p.statusLabel)+'</div>';
  h+='<div style="font-size:11px;color:var(--text-dim);margin-bottom:8px">当前显示 '+displayOrders.length+' / '+sourceOrders.length+' 条，点击表头可排序，点 ▾ 可下拉筛选'+(shipColFiltersActive(colFilters)?' <button type="button" class="btn btn-sm col-filter-clear" data-ship-sample-order-col-clear>清空列筛</button>':'')+'</div>';
  h+='<div class="table-box" style="margin-bottom:0"><h3>订单明细（点击查看订单详情）</h3><div class="table-wrap"><table><thead><tr>';
  h+=shipSampleOrderSortTh('orderNo','订单号');
  h+=shipSampleOrderSortTh('customer','客户');
  h+=shipSampleOrderSortTh('matchDate','匹配日期');
  h+=shipSampleOrderSortTh('channel','渠道');
  h+=shipSampleOrderSortTh('matchedQty','已匹配未发货');
  h+=shipSampleOrderSortTh('finishedUnshippedQty','成品未发货');
  h+=shipSampleOrderSortTh('mixPlanQty','拼混占用');
  h+=shipSampleOrderSortTh('ageDays','账龄');
  h+=shipSampleOrderSortTh('cycleLimitDays','周期');
  h+=shipSampleOrderSortTh('statusLabel','状态');
  h+='</tr></thead><tbody>';
  if(!displayOrders.length){
    h+='<tr><td colspan="10" style="text-align:center;padding:24px;color:var(--text-dim)">当前筛选条件下无匹配订单</td></tr>';
  }
  displayOrders.forEach(function(o){
    var orderIdx=sourceOrders.indexOf(o);
    h+='<tr data-clickable="1" onclick="showShipSampleOrderDrawer('+idx+','+orderIdx+')">';
    h+='<td>'+escapeHtml(o.orderNo||o.salesDoc||'-')+'</td>';
    h+='<td title="'+escapeHtml(o.customer||'')+'">'+escapeHtml((o.customer||'-').slice(0,26))+(o.customer&&o.customer.length>26?'...':'')+'</td>';
    h+='<td>'+(o.matchDateLabel||'-')+'</td>';
    h+='<td>'+escapeHtml(o.channel||'-')+'</td>';
    h+='<td class="num">'+fmt(o.matchedQty,1)+'</td>';
    h+='<td class="num">'+fmt(o.finishedUnshippedQty,1)+'</td>';
    h+='<td class="num '+(o.isMixing?'warning':'')+'">'+fmt(o.mixPlanQty,1)+'</td>';
    h+='<td class="num">'+(o.ageDays==null?'-':o.ageDays+'天')+'</td>';
    h+='<td class="num">'+(o.cycleLimitDays?o.cycleLimitDays+'天':'-')+'</td>';
    h+='<td>'+shipStatusBadge(o.statusKey,o.statusLabel)+'</td>';
    h+='</tr>';
  });
  h+='</tbody></table></div></div>';
  openDrawer(escapeHtml(p.code)+' <span style="font-size:12px;color:'+meta.fg+'">'+escapeHtml(p.statusLabel)+'</span>', h);
  bindShipSampleTableEvents();
}
function showShipSampleOrderDrawer(productIdx, orderIdx){
  var products=window._shipSampleProducts||((store.shipSample&&store.shipSample.products)||[]);
  var p=products[productIdx];
  if(!p || !p.orders || !p.orders[orderIdx]) return;
  var o=p.orders[orderIdx];
  var meta=shipStatusMeta(o.statusKey);
  var h='';
  h+='<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px"><div style="font-size:13px;color:var(--text-dim)">'+escapeHtml(o.productCode)+' / '+escapeHtml(o.productName||p.name||'-')+'</div>'+shipStatusBadge(o.statusKey,o.statusLabel)+'</div>';
  h+='<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px 16px;font-size:13px">';
  h+='<div><span style="color:var(--text-dim)">订单号</span><br><strong>'+escapeHtml(o.orderNo||o.salesDoc||'-')+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">客户</span><br><strong>'+escapeHtml(o.customer||'-')+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">匹配日期</span><br><strong>'+(o.matchDate||'-')+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">分销渠道</span><br><strong>'+escapeHtml(o.channel||'-')+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">已匹配未发货</span><br><strong style="color:var(--primary)">'+fmt(o.matchedQty,1)+' kg</strong></div>';
  h+='<div><span style="color:var(--text-dim)">成品未发货</span><br><strong>'+fmt(o.finishedUnshippedQty,1)+' kg</strong></div>';
  h+='<div><span style="color:var(--text-dim)">拼混计划占用</span><br><strong style="color:'+(o.isMixing?'var(--warning)':'var(--text)')+'">'+fmt(o.mixPlanQty,1)+' kg</strong></div>';
  h+='<div><span style="color:var(--text-dim)">库存占用</span><br><strong>'+fmt(o.stockOccupiedQty,1)+' kg</strong></div>';
  h+='<div><span style="color:var(--text-dim)">账龄</span><br><strong>'+(o.ageDays==null?'-':o.ageDays+' 天')+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">周期阈值</span><br><strong>'+(o.cycleLimitDays?o.cycleLimitDays+' 天':'-')+'</strong></div>';
  h+='</div>';
  if(o.isMixing){
    h+='<div style="margin-top:14px;background:var(--warning-bg);border:1px solid var(--warning);border-radius:8px;padding:12px;font-size:12px;color:var(--warning)">判定逻辑：`U列成品未发货数量 = 0` 且 `O列拼混计划占用 > 0`，当前订单按“拼混粉碎中”展示。</div>';
  }
  if(o.isOverdue){
    h+='<div style="margin-top:10px;background:var(--danger-bg);border:1px solid var(--danger);border-radius:8px;padding:12px;font-size:12px;color:var(--danger)">预警逻辑：匹配日期到导出日期已超出'+o.cycleLimitDays+'天渠道周期，请优先关注发货推进。</div>';
  }
  openDrawer('订单详情 <span style="font-size:12px;color:'+meta.fg+'">'+escapeHtml(o.orderNo||o.salesDoc||'-')+'</span>', h);
}
function getSCData(month){
  var latestBusinessMonth=detectLatestBusinessMonth(store);
  if(latestBusinessMonth && month>latestBusinessMonth && !hasBusinessDataForMonth(store, month)){
    return createEmptySCEntry(month);
  }
  // Priority 1: store.sc.current (most recently imported, always up-to-date)
  if(store.sc.current&&store.sc.current.month===month)return normalizeSCEntry(store.sc.current);
  // Priority 2: allMonths entry for the exact month
  var all=(store.sc.allMonths||[]);
  for(var i=0;i<all.length;i++){if(all[i].month===month)return normalizeSCEntry(all[i]);}
  return createEmptySCEntry(month);
}

function getSCMetricRate(metric){
  var monthly=Number(metric&&metric.monthly)||0;
  var plan=Number(metric&&metric.plan)||0;
  if(plan>0) return monthly/plan;
  return Number(metric&&metric.rate)||0;
}

function createEmptySCMetrics(){
  return {
    '销售订单': { unit:'吨', monthly:0, plan:0, rate:0, weeks:[0,0,0,0] },
    '销售额': { unit:'万元', monthly:0, plan:0, rate:0, weeks:[0,0,0,0] },
    '销售数量': { unit:'吨', monthly:0, plan:0, rate:0, weeks:[0,0,0,0] },
    '半成品下单': { unit:'吨', monthly:0, plan:0, rate:0, weeks:[0,0,0,0] },
    '半成品入库': { unit:'吨', monthly:0, plan:0, rate:0, weeks:[0,0,0,0] },
    '粉碎': { unit:'吨', monthly:0, plan:0, rate:0, weeks:[0,0,0,0] },
    '包装': { unit:'吨', monthly:0, plan:0, rate:0, weeks:[0,0,0,0] },
    '厂区发货': { unit:'吨', monthly:0, plan:0, rate:0, weeks:[0,0,0,0] },
    '库存数据': { unit:'吨', monthly:0, plan:0, rate:0, weeks:[0,0,0,0] }
  };
}

function createEmptySCEntry(month){
  return normalizeSCEntry({ month:Number(month)||0, metrics:createEmptySCMetrics() });
}

function normalizeSCEntry(entry){
  if(!entry) entry={ month:0, metrics:{} };
  if(!entry.metrics) entry.metrics={};
  var defaults=createEmptySCMetrics();
  Object.keys(defaults).forEach(function(key){
    var fallback=defaults[key];
    var metric=entry.metrics[key]||{};
    var weeks=Array.isArray(metric.weeks)?metric.weeks.slice(0,4):fallback.weeks.slice();
    while(weeks.length<4) weeks.push(0);
    entry.metrics[key]={
      unit: metric.unit || fallback.unit,
      monthly: Number(metric.monthly)||0,
      plan: Number(metric.plan)||0,
      rate: Number(metric.rate)||0,
      weeks: weeks.map(function(v){ return Math.round((Number(v)||0)*100)/100; })
    };
    entry.metrics[key].rate=getSCMetricRate(entry.metrics[key]);
  });
  return entry;
}

function normalizeSCStore(){
  if(!store||!store.sc) return;
  normalizeSCEntry(store.sc.current);
  (store.sc.allMonths||[]).forEach(normalizeSCEntry);
  (store.sc.comparison||[]).forEach(normalizeSCEntry);
}

// --- 厂区发货：交货单按产品下钻 ---
var factoryShipState = {
  month: null,
  year: null,
  trade: 'all', // all | domestic | export | other
  kind: 'all', // all | finished | intermediate | other
  salesGroup: '',
  loading: false,
  error: '',
  data: null,
  keyword: '',
  colFilters: {},
  custColFilters: {},
  productCode: '',
  _reqSeq: 0
};

var FACTORY_SHIP_TRADE_LABEL = {
  all: '全部',
  domestic: '内贸',
  export: '外贸',
  other: '其他'
};

var FACTORY_SHIP_KIND_LABEL = {
  all: '全部类型',
  finished: '产成品',
  intermediate: '中间体',
  other: '其他'
};

function buildFactoryShipWeekHtml(month){
  var scData=getSCData(month);
  var m=(scData.metrics||{})['厂区发货'];
  if(!m) return '<p style="color:var(--text-dim)">该月份暂无供应链「厂区发货」周度数据</p>';
  var wkNames=['第一周(1-11)','第二周(12-18)','第三周(19-25)','第四周(26-31)'];
  var h='<p style="margin-bottom:8px">看板月累计: <strong>'+fmt(m.monthly)+' 吨</strong>';
  if(m.plan) h+=' | 月计划: '+fmt(m.plan)+' 吨 | 完成率: '+pct(m.rate||0);
  h+='</p>';
  if(m.plan) h+=progressBar(m.monthly,m.plan,m.rate>=0.9?'green':m.rate>=0.6?'orange':'red')+'<br>';
  h+='<table style="margin-top:10px"><thead><tr><th>周期</th><th class="num">累计(吨)</th><th class="num">占比</th></tr></thead><tbody>';
  (m.weeks||[]).forEach(function(w,i){
    h+='<tr><td>'+wkNames[i]+'</td><td class="num">'+fmt(w)+'</td><td class="num">'+fmt(m.monthly>0?w/m.monthly*100:0,1)+'%</td></tr>';
  });
  h+='</tbody></table>';
  return h;
}

function buildFactoryShipDrawerShell(month){
  factoryShipState.month = Number(month)||activeMonth;
  factoryShipState.year = typeof dataYear !== 'undefined' ? dataYear : new Date().getFullYear();
  factoryShipState.productCode = '';
  var h='<h4>厂区发货 — '+factoryShipState.year+'年'+factoryShipState.month+'月</h4>';
  h+=buildFactoryShipWeekHtml(factoryShipState.month);
  h+='<div id="factoryShipBody" style="margin-top:16px">';
  h+='<div style="padding:16px;color:var(--text-dim);font-size:12px">正在从交货单汇总各产品发货量…</div>';
  h+='</div>';
  return h;
}

function factoryShipKindLabel(kind){
  if(kind === 'finished') return '产成品';
  if(kind === 'intermediate') return '中间体';
  return '其他';
}

function factoryShipTradeLabel(p){
  var d = Number(((p && p.trade) || {}).domestic) || 0;
  var e = Number(((p && p.trade) || {}).export) || 0;
  var o = Number(((p && p.trade) || {}).other) || 0;
  var parts = [];
  if(d > 0) parts.push('内贸');
  if(e > 0) parts.push('外贸');
  if(o > 0) parts.push('其他');
  return parts.join('+') || '';
}

function factoryShipTopSalesGroup(p){
  var list = (p && p.sales_groups) || [];
  if(!list.length) return '';
  return String(list[0].name || '').trim();
}

function factoryShipSalesGroupNames(p){
  return ((p && p.sales_groups) || []).map(function(x){ return String(x.name || '').trim(); }).filter(Boolean);
}

function factoryShipViewQtyKg(p){
  var trade = factoryShipState.trade || 'all';
  if(trade === 'domestic' || trade === 'export' || trade === 'other'){
    return Number(((p.trade || {})[trade]) || 0);
  }
  return Number(p.qty_kg) || 0;
}

function compareFactoryShipValue(item, col){
  if(col === 'code') return item.code || '';
  if(col === 'name') return item.name || '';
  if(col === 'kind') return factoryShipKindLabel(item.kind);
  if(col === 'trade') return factoryShipTradeLabel(item);
  if(col === 'sales_group') return factoryShipTopSalesGroup(item);
  if(col === 'qty_ton'){
    var kg = factoryShipViewQtyKg(item);
    return Math.round(kg / 10) / 100; // 吨，两位小数数值便于 >1 比较
  }
  if(col === 'share') return Number(item._view_share != null ? item._view_share : item.share) || 0;
  if(col === 'lines') return Number(item.lines) || 0;
  return '';
}

function compareFactoryShipCustValue(item, col){
  if(col === 'customer') return item.name || '';
  if(col === 'qty_ton') return Math.round((Number(item.qty_kg) || 0) / 10) / 100;
  return '';
}

function factoryShipBaseFilteredProducts(sourceRows){
  var trade = factoryShipState.trade || 'all';
  var kind = factoryShipState.kind || 'all';
  var sg = String(factoryShipState.salesGroup || '').trim();
  var kw = String(factoryShipState.keyword || '').trim().toLowerCase();
  return (sourceRows || []).filter(function(p){
    if(trade === 'domestic' || trade === 'export' || trade === 'other'){
      if((Number(((p.trade || {})[trade]) || 0)) <= 0) return false;
    }
    if(kind !== 'all' && p.kind !== kind) return false;
    if(sg){
      var names = factoryShipSalesGroupNames(p);
      if(names.indexOf(sg) < 0) return false;
    }
    if(kw){
      var hay = (String(p.code || '') + ' ' + String(p.name || '') + ' ' + factoryShipTradeLabel(p) + ' ' + namesJoin(p)).toLowerCase();
      if(hay.indexOf(kw) < 0) return false;
    }
    return true;
  });
  function namesJoin(p){ return factoryShipSalesGroupNames(p).join(' '); }
}

function getFactoryShipDisplayProductsEx(sourceRows, skipCol){
  if(!factoryShipState.colFilters) factoryShipState.colFilters = {};
  var colFilters = factoryShipState.colFilters;
  var list = factoryShipBaseFilteredProducts(sourceRows).map(function(p){
    var qtyKg = factoryShipViewQtyKg(p);
    return Object.assign({}, p, {
      qty_kg: qtyKg,
      qty_ton: qtyKg / 1000
    });
  });
  var sumKg = list.reduce(function(a, p){ return a + (Number(p.qty_kg) || 0); }, 0);
  list.forEach(function(p){
    p._view_share = sumKg > 0 ? (Number(p.qty_kg) || 0) / sumKg * 100 : 0;
  });
  Object.keys(colFilters).forEach(function(col){
    if(skipCol && col === skipCol) return;
    list = list.filter(function(p){
      return shipColFilterPass(compareFactoryShipValue(p, col), colFilters[col]);
    });
  });
  // 列筛后重算占比（展示用）
  sumKg = list.reduce(function(a, p){ return a + (Number(p.qty_kg) || 0); }, 0);
  list.forEach(function(p){
    p._view_share = sumKg > 0 ? (Number(p.qty_kg) || 0) / sumKg * 100 : 0;
  });
  list.sort(function(a, b){
    return (Number(b.qty_kg) || 0) - (Number(a.qty_kg) || 0);
  });
  return list;
}

function getFactoryShipDisplayProducts(sourceRows){
  return getFactoryShipDisplayProductsEx(sourceRows, null);
}

function getFactoryShipCustDisplayRowsEx(sourceRows, skipCol){
  if(!factoryShipState.custColFilters) factoryShipState.custColFilters = {};
  var colFilters = factoryShipState.custColFilters;
  var list = (sourceRows || []).slice();
  Object.keys(colFilters).forEach(function(col){
    if(skipCol && col === skipCol) return;
    list = list.filter(function(r){
      return shipColFilterPass(compareFactoryShipCustValue(r, col), colFilters[col]);
    });
  });
  list.sort(function(a, b){ return (Number(b.qty_kg) || 0) - (Number(a.qty_kg) || 0); });
  return list;
}

function getFactoryShipSalesGroupOptions(){
  var map = {};
  (((factoryShipState.data && factoryShipState.data.products) || [])).forEach(function(p){
    factoryShipSalesGroupNames(p).forEach(function(n){ map[n] = 1; });
  });
  return Object.keys(map).sort(function(a, b){
    return String(a).localeCompare(String(b), 'zh-Hans-CN');
  });
}

function factoryShipFiltersActive(){
  return !!(factoryShipState.trade && factoryShipState.trade !== 'all') ||
    !!(factoryShipState.kind && factoryShipState.kind !== 'all') ||
    !!String(factoryShipState.salesGroup || '').trim() ||
    !!String(factoryShipState.keyword || '').trim() ||
    shipColFiltersActive(factoryShipState.colFilters);
}

function clearFactoryShipFilters(){
  factoryShipState.trade = 'all';
  factoryShipState.kind = 'all';
  factoryShipState.salesGroup = '';
  factoryShipState.keyword = '';
  factoryShipState.colFilters = {};
  if(typeof closeShipExcelFilterPopup === 'function') closeShipExcelFilterPopup();
  renderFactoryShipBody();
}

function factoryShipTh(col, label, num){
  var btn = typeof buildShipExcelFilterBtn === 'function' ? buildShipExcelFilterBtn('factoryShip', col) : '';
  return '<th'+(num?' class="num"':'')+'><span class="th-with-filter">'+escapeHtml(label)+btn+'</span></th>';
}

function renderFactoryShipBody(){
  var el = document.getElementById('factoryShipBody');
  if(!el) return;
  if(factoryShipState.loading){
    el.innerHTML = '<div style="padding:16px;color:var(--text-dim);font-size:12px">正在从交货单汇总各产品发货量…</div>';
    return;
  }
  if(factoryShipState.error){
    el.innerHTML = '<div style="padding:12px;color:var(--danger);font-size:12px">'+escapeHtml(factoryShipState.error)+
      '<br><button type="button" class="btn btn-sm btn-primary" style="margin-top:8px" onclick="loadFactoryShipDrawer('+factoryShipState.month+',true)">重试</button></div>';
    return;
  }
  var data = factoryShipState.data;
  if(!data || !data.ok){
    el.innerHTML = '<div style="padding:12px;color:var(--text-dim);font-size:12px">暂无交货单产品明细</div>';
    return;
  }
  if(!factoryShipState.colFilters) factoryShipState.colFilters = {};
  var all = data.products || [];
  window._factoryShipSource = all;
  var rows = getFactoryShipDisplayProducts(all);
  var sumKg = rows.reduce(function(a,p){ return a + (Number(p.qty_kg)||0); }, 0);
  var sumTon = sumKg / 1000;
  var boardTon = 0;
  try{
    boardTon = Number((((getSCData(factoryShipState.month)||{}).metrics||{})['厂区发货']||{}).monthly) || 0;
  }catch(e){}
  var sgOpts = getFactoryShipSalesGroupOptions();
  var h = '';
  h += '<div class="pack-filter-bar" style="margin-bottom:8px">';
  h += '<span class="pack-filter-label">渠道</span>';
  ['all','domestic','export'].forEach(function(key){
    var active = factoryShipState.trade === key;
    h += '<button type="button" class="btn btn-sm'+(active?' btn-primary':'')+'" onclick="setFactoryShipTrade(\''+key+'\')">'+
      escapeHtml(FACTORY_SHIP_TRADE_LABEL[key]||key)+'</button>';
  });
  h += '<span class="pack-filter-label" style="margin-left:8px">类型</span>';
  ['all','finished','intermediate'].forEach(function(key){
    var active = factoryShipState.kind === key;
    h += '<button type="button" class="btn btn-sm'+(active?' btn-primary':'')+'" onclick="setFactoryShipKind(\''+key+'\')">'+
      escapeHtml(FACTORY_SHIP_KIND_LABEL[key]||key)+'</button>';
  });
  h += '</div>';

  h += '<div class="pack-filter-bar" style="margin-bottom:10px">';
  h += '<span class="pack-filter-label">销售组</span>';
  h += '<select class="pack-sg-select" onchange="setFactoryShipSalesGroup(this.value)">';
  h += '<option value="">全部销售</option>';
  sgOpts.forEach(function(name){
    h += '<option value="'+escapeHtml(name)+'"'+(factoryShipState.salesGroup===name?' selected':'')+'>'+escapeHtml(name)+'</option>';
  });
  h += '</select>';
  h += '<input type="search" placeholder="搜索编码 / 品名 / 渠道 / 销售" value="'+escapeHtml(factoryShipState.keyword||'')+'" '+
    'oninput="setFactoryShipKeyword(this.value)" style="min-width:180px;flex:1;padding:6px 10px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12px">';
  if(factoryShipFiltersActive()){
    h += '<button type="button" class="btn btn-sm" onclick="clearFactoryShipFilters()">清空筛选</button>';
  }
  h += '</div>';

  h += '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px">';
  h += '<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">交货单合计</span><br><strong style="font-size:16px;color:var(--warning)">'+fmt(sumTon,2)+' 吨</strong></div>';
  h += '<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">产品数</span><br><strong style="font-size:16px">'+rows.length+'</strong></div>';
  h += '<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">看板厂区发货</span><br><strong style="font-size:16px">'+fmt(boardTon,2)+' 吨</strong></div>';
  h += '</div>';

  var src = data.source_file || '';
  h += '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">';
  h += '<span style="font-size:11px;color:var(--text-dim)">显示 '+rows.length+' / '+all.length+' 个产品，点表头 ▾ 可下拉筛选（支持勾选 + 输入，如 &gt;10）';
  if(shipColFiltersActive(factoryShipState.colFilters)){
    h += ' <button type="button" class="btn btn-sm" onclick="clearShipExcelFilterScope(\'factoryShip\')">清空列筛</button>';
  }
  h += '</span></div>';
  h += '<p style="font-size:11px;color:var(--text-dim);margin-bottom:8px">口径：交货单「'+(data.date_field||'实际发货过账日期')+'」落在 '+
    factoryShipState.year+'-'+String(factoryShipState.month).replace(/^(\d)$/,'0$1')+'；数量=交货数量(KG→吨)。'+
    (src?' 源文件 '+escapeHtml(src)+'。':'')+
    '看板吨数来自供应链月看板，与交货单加总可能略有差异。</p>';

  h += '<div class="table-wrap pack-drawer-table-wrap"><table class="pack-drawer-table"><thead><tr>';
  h += factoryShipTh('code', '物料编码');
  h += factoryShipTh('name', '品名');
  h += factoryShipTh('kind', '类型');
  h += factoryShipTh('trade', '渠道');
  h += factoryShipTh('sales_group', '销售组');
  h += factoryShipTh('qty_ton', '发货(吨)', true);
  h += factoryShipTh('share', '占比', true);
  h += factoryShipTh('lines', '行数', true);
  h += '</tr></thead><tbody>';
  if(!rows.length){
    h += '<tr><td colspan="8" style="text-align:center;color:var(--text-dim);padding:16px">当前筛选无发货产品</td></tr>';
  } else {
    rows.forEach(function(p){
      var qtyTon = Number(p.qty_ton);
      if(isNaN(qtyTon)) qtyTon = (Number(p.qty_kg)||0)/1000;
      var share = Number(p._view_share);
      if(isNaN(share)) share = sumKg > 0 ? (Number(p.qty_kg)||0) / sumKg * 100 : 0;
      h += '<tr style="cursor:pointer" onclick="openFactoryShipProductDrawer('+JSON.stringify(String(p.code))+')">';
      h += '<td>'+escapeHtml(p.code)+'</td>';
      h += '<td>'+escapeHtml(p.name||'-')+'</td>';
      h += '<td>'+escapeHtml(factoryShipKindLabel(p.kind))+'</td>';
      h += '<td>'+escapeHtml(factoryShipTradeLabel(p)||'-')+'</td>';
      h += '<td>'+escapeHtml(factoryShipTopSalesGroup(p)||'-')+'</td>';
      h += '<td class="num">'+fmt(qtyTon,2)+'</td>';
      h += '<td class="num">'+fmt(share,1)+'%</td>';
      h += '<td class="num">'+(p.lines||'-')+'</td>';
      h += '</tr>';
    });
  }
  h += '</tbody></table></div>';
  el.innerHTML = h;
}

function setFactoryShipTrade(trade){
  factoryShipState.trade = trade || 'all';
  renderFactoryShipBody();
}

function setFactoryShipKind(kind){
  factoryShipState.kind = kind || 'all';
  renderFactoryShipBody();
}

function setFactoryShipSalesGroup(val){
  factoryShipState.salesGroup = String(val || '');
  renderFactoryShipBody();
}

function setFactoryShipKeyword(val){
  factoryShipState.keyword = String(val || '');
  renderFactoryShipBody();
}

async function loadFactoryShipDrawer(month, force){
  var m = Number(month) || activeMonth;
  var y = typeof dataYear !== 'undefined' ? dataYear : new Date().getFullYear();
  var monthChanged = factoryShipState.data && (factoryShipState.data.month !== m || factoryShipState.data.year !== y);
  factoryShipState.month = m;
  factoryShipState.year = y;
  if(monthChanged || force){
    factoryShipState.colFilters = {};
    factoryShipState.custColFilters = {};
    factoryShipState.keyword = '';
    // 保留渠道/类型/销售组快捷筛选，仅清空列筛与搜索
  }
  if(!force && factoryShipState.data && factoryShipState.data.month === m && factoryShipState.data.year === y && !factoryShipState.error){
    renderFactoryShipBody();
    return;
  }
  if(typeof shipApiRequest !== 'function'){
    factoryShipState.loading = false;
    factoryShipState.error = '当前环境无法调用接口，请用 node server.js 打开页面';
    renderFactoryShipBody();
    return;
  }
  var seq = ++factoryShipState._reqSeq;
  factoryShipState.loading = true;
  factoryShipState.error = '';
  renderFactoryShipBody();
  try{
    var data = await shipApiRequest('/api/factory-ship?year='+encodeURIComponent(y)+'&month='+encodeURIComponent(m));
    if(seq !== factoryShipState._reqSeq) return;
    factoryShipState.data = data.result || data;
    factoryShipState.loading = false;
    factoryShipState.error = '';
    renderFactoryShipBody();
  }catch(e){
    if(seq !== factoryShipState._reqSeq) return;
    factoryShipState.loading = false;
    factoryShipState.error = (e && e.message) || String(e);
    renderFactoryShipBody();
  }
}

function buildFactoryShipCustTableHtml(customers){
  window._factoryShipCustSource = customers || [];
  if(!factoryShipState.custColFilters) factoryShipState.custColFilters = {};
  var rows = getFactoryShipCustDisplayRowsEx(window._factoryShipCustSource, null);
  var h = '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0">';
  h += '<span style="font-size:11px;color:var(--text-dim)">客户 '+rows.length+' / '+(customers||[]).length+'，点 ▾ 筛选';
  if(shipColFiltersActive(factoryShipState.custColFilters)){
    h += ' <button type="button" class="btn btn-sm" onclick="clearShipExcelFilterScope(\'factoryShipCust\')">清空列筛</button>';
  }
  h += '</span></div>';
  h += '<div class="table-wrap pack-drawer-table-wrap" id="factoryShipCustTableWrap"><table class="pack-drawer-table"><thead><tr>';
  h += '<th><span class="th-with-filter">客户'+(typeof buildShipExcelFilterBtn==='function'?buildShipExcelFilterBtn('factoryShipCust','customer'):'')+'</span></th>';
  h += '<th class="num"><span class="th-with-filter">发货(吨)'+(typeof buildShipExcelFilterBtn==='function'?buildShipExcelFilterBtn('factoryShipCust','qty_ton'):'')+'</span></th>';
  h += '</tr></thead><tbody>';
  if(!rows.length){
    h += '<tr><td colspan="2" style="text-align:center;color:var(--text-dim);padding:12px">当前筛选无客户</td></tr>';
  } else {
    rows.forEach(function(c){
      h += '<tr><td>'+escapeHtml(c.name||'-')+'</td><td class="num">'+fmt((Number(c.qty_kg)||0)/1000,2)+'</td></tr>';
    });
  }
  h += '</tbody></table></div>';
  return h;
}

function renderFactoryShipProductCustTable(){
  var wrap = document.getElementById('factoryShipCustHost');
  if(!wrap) return;
  var code = factoryShipState.productCode;
  var hit = null;
  var products = (factoryShipState.data && factoryShipState.data.products) || [];
  for(var i=0;i<products.length;i++){
    if(String(products[i].code||'').toUpperCase() === String(code||'').toUpperCase()){ hit = products[i]; break; }
  }
  wrap.innerHTML = buildFactoryShipCustTableHtml((hit && hit.customers) || []);
}

function openFactoryShipProductDrawer(code){
  var data = factoryShipState.data;
  if(!data || !data.products) return;
  var key = String(code || '').toUpperCase();
  var hit = null;
  for(var i=0;i<data.products.length;i++){
    if(String(data.products[i].code||'').toUpperCase() === key){ hit = data.products[i]; break; }
  }
  if(!hit) return;
  factoryShipState.productCode = hit.code;
  factoryShipState.custColFilters = {};
  var qtyTon = factoryShipViewQtyKg(hit) / 1000;
  var h = '<h4>'+escapeHtml(hit.code)+' — 发货明细</h4>';
  h += '<p style="font-size:12px;color:var(--text-dim);margin-bottom:10px">'+escapeHtml(hit.name||'')+' · '+escapeHtml(factoryShipKindLabel(hit.kind))+' · '+escapeHtml(factoryShipTradeLabel(hit)||'-')+'</p>';
  h += '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px">';
  h += '<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">发货量</span><br><strong style="font-size:18px;color:var(--warning)">'+fmt(qtyTon,2)+' 吨</strong></div>';
  h += '<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">全月占比</span><br><strong style="font-size:18px">'+fmt(hit.share,1)+'%</strong></div>';
  h += '<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">交货行</span><br><strong style="font-size:18px">'+(hit.lines||0)+'</strong></div>';
  h += '</div>';
  h += '<p style="font-size:11px;color:var(--text-dim);margin-bottom:6px">渠道分布（吨）</p>';
  h += '<table style="margin-bottom:12px"><thead><tr><th>渠道</th><th class="num">吨</th></tr></thead><tbody>';
  ['domestic','export','other'].forEach(function(k){
    var kg = Number(((hit.trade||{})[k])||0);
    if(kg<=0 && k==='other') return;
    h += '<tr><td>'+escapeHtml(FACTORY_SHIP_TRADE_LABEL[k]||k)+'</td><td class="num">'+fmt(kg/1000,2)+'</td></tr>';
  });
  h += '</tbody></table>';
  h += '<p style="font-size:11px;color:var(--text-dim);margin-bottom:0">客户明细</p>';
  h += '<div id="factoryShipCustHost">'+buildFactoryShipCustTableHtml(hit.customers || [])+'</div>';
  h += '<p style="margin-top:12px"><button type="button" class="btn btn-sm" onclick="backToFactoryShipList()">← 返回产品列表</button></p>';
  openDrawer(escapeHtml(hit.code)+' 发货明细', h);
}

function backToFactoryShipList(){
  var month = factoryShipState.month || activeMonth;
  var title = '厂区发货('+month+'月·总计)';
  factoryShipState.productCode = '';
  if(typeof closeShipExcelFilterPopup === 'function') closeShipExcelFilterPopup();
  openDrawer(title, buildFactoryShipDrawerShell(month));
  renderFactoryShipBody();
}

function openFactoryShipFromChain(month){
  var m = Number(month) || activeMonth;
  openDrawer('厂区发货('+m+'月·总计)', buildFactoryShipDrawerShell(m));
  loadFactoryShipDrawer(m);
}
