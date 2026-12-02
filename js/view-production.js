// --- Production View (生产监控) ---
// 统一数据入口：buildMergedWorkshopProducts → aggregateWorkshopsFromProducts
// 禁止页面层用 OA 顶替 SAP；偏差一律 sap - planned

/** 产品编码 → 过程质量详情（按看板当前月份画控制图） */
function openProdProductSpc(code){
  var product = String(code || '').trim();
  if(!product) return;
  if(typeof openSpcProductFromProduction === 'function'){
    openSpcProductFromProduction(product, activeMonth, (typeof dataYear !== 'undefined' ? dataYear : null));
    return;
  }
  if(typeof showView === 'function') showView('spc');
}

function prodSapNum(v){
  return round2(Number(v) || 0);
}
function prodDevFromSap(sap, planned){
  return round2(prodSapNum(sap) - (Number(planned) || 0));
}
function prodRateFromSap(sap, planned){
  var p = Number(planned) || 0;
  return p > 0 ? round2(prodSapNum(sap) / p * 100) : 0;
}
function prodHasPlan(planned){
  return (Number(planned) || 0) > 0.0001;
}
/** 品质构成：有等级才计入；1–3 合格，≥4 不合格 */
function prodGradePassText(rate){
  if(rate == null || !isFinite(Number(rate))) return '—';
  return fmt(rate, 1) + '%';
}
function prodGradePassColor(rate){
  if(rate == null || !isFinite(Number(rate))) return 'var(--text-dim)';
  var r = Number(rate);
  if(r >= 95) return 'var(--success)';
  if(r >= 80) return 'var(--warning)';
  return 'var(--danger)';
}
function prodGradeLabelOf(g){
  return (typeof productGradeLabel === 'function') ? productGradeLabel(g) : ('等级' + g);
}
function mergeProdGradeByGrade(products){
  var byGrade = {};
  (products || []).forEach(function(p){
    var bg = p && p.grade && p.grade.byGrade;
    if(!bg) return;
    Object.keys(bg).forEach(function(k){
      var g = Number(k);
      if(!(g > 0)) return;
      byGrade[g] = (byGrade[g] || 0) + (Number(bg[k]) || 0);
    });
  });
  Object.keys(byGrade).forEach(function(k){ byGrade[k] = round2(byGrade[k]); });
  return byGrade;
}
function prodGradeShareText(byGrade, gradedTons){
  var total = Number(gradedTons) || 0;
  if(!(total > 0.00005)) return '暂无等级';
  var parts = [];
  Object.keys(byGrade || {}).map(Number).filter(function(n){ return n > 0; }).sort(function(a,b){ return a - b; }).forEach(function(g){
    var t = Number(byGrade[g]) || 0;
    if(t <= 0.00005) return;
    var pct = round2(t / total * 100);
    parts.push(prodGradeLabelOf(g) + ' ' + pct + '%');
  });
  return parts.length ? parts.join(' · ') : '暂无等级';
}
function prodGradeBreakdownText(grade){
  if(!grade || !grade.byGrade) return '';
  var parts = [];
  var graded = Number(grade.gradedTons) || 0;
  Object.keys(grade.byGrade).map(Number).filter(function(n){ return n > 0; }).sort(function(a,b){ return a - b; }).forEach(function(g){
    var t = Number(grade.byGrade[g]) || 0;
    if(t <= 0.00005) return;
    var pct = graded > 0.00005 ? round2(t / graded * 100) : 0;
    parts.push(prodGradeLabelOf(g) + ' ' + fmt(t) + 't(' + pct + '%)');
  });
  return parts.join(' · ');
}
function ensureWorkshopGradeSummary(w){
  if(!w) return w;
  var products = w.products || [];
  var byGrade = mergeProdGradeByGrade(products);
  w.gradeByGrade = byGrade;
  w.gradePassTons = round2(products.reduce(function(s, p){ return s + ((p.grade && Number(p.grade.passTons)) || 0); }, 0));
  w.gradeFailTons = round2(products.reduce(function(s, p){ return s + ((p.grade && Number(p.grade.failTons)) || 0); }, 0));
  w.gradeGradedTons = round2(products.reduce(function(s, p){ return s + ((p.grade && Number(p.grade.gradedTons)) || 0); }, 0));
  w.gradeUnknownTons = round2(products.reduce(function(s, p){ return s + ((p.grade && Number(p.grade.unknownTons)) || 0); }, 0));
  w.gradePassRate = w.gradeGradedTons > 0.00005 ? round2(w.gradePassTons / w.gradeGradedTons * 100) : null;
  return w;
}
/** 有计划时达成率分子只用有计划产品的 SAP；整段都没计划时仍展示全部入库 */
function workshopRatedSap(w){
  if (!w) return 0;
  if (prodHasPlan(w.planned) && w.sapOnPlan != null) return prodSapNum(w.sapOnPlan);
  return prodSapNum(w.sap);
}
/** 类别行与产品明细对齐：有计划时 SAP/偏差/达成率不含「有入库无计划」编码 */
function categoryRatedFigures(d){
  var planned = Number(d && d.planned) || 0;
  var sapAll = prodSapNum(d && d.sap);
  var oaAll = prodSapNum(d && d.actual);
  var hasSplit = d && d.sapOnPlan != null;
  if (prodHasPlan(planned) && hasSplit) {
    return {
      sap: prodSapNum(d.sapOnPlan),
      oa: d.actualOnPlan != null ? prodSapNum(d.actualOnPlan) : oaAll,
      offSap: prodSapNum(d.offPlanSap != null ? d.offPlanSap : (sapAll - Number(d.sapOnPlan)))
    };
  }
  return { sap: sapAll, oa: oaAll, offSap: 0 };
}

function showWorkshopDrawer(w){
  var sapAll = prodSapNum(w.sap);
  var offPlanSap = prodSapNum(w.offPlanSap);
  var planned = Number(w.planned) || 0;
  var actualSap = workshopRatedSap(w);
  var actualOa = prodSapNum(w.actual);
  var deviation = (w.deviation != null && !isNaN(Number(w.deviation)))
    ? round2(Number(w.deviation))
    : prodDevFromSap(actualSap, planned);
  var dr = (typeof w.deviationRate === 'number')
    ? w.deviationRate
    : (planned > 0 ? round2(deviation / planned * 100) : 0);
  var rate = prodRateFromSap(actualSap, planned);
  var severity = planned <= 0 ? 'neutral' : dr <= -10 ? 'critical' : dr <= -5 ? 'warn' : 'normal';
  var sevLabel = severity === 'critical' ? '严重偏差' : severity === 'warn' ? '需关注' : severity === 'neutral' ? '无计划' : '正常';
  var sevColor = severity === 'critical' ? 'var(--danger)' : severity === 'warn' ? 'var(--warning)' : 'var(--text-dim)';
  var gapColor = deviation < 0 ? 'var(--danger)' : 'var(--success)';
  var barW = Math.min(rate, 100);
  var barColor = rate >= 95 ? 'var(--success)' : rate >= 70 ? 'var(--warning)' : 'var(--danger)';
  var content = '';
  var circumference = 2 * Math.PI * 54;
  var dashOffset = circumference * (1 - Math.min(rate, 100) / 100);
  var sapDaily = (w.sapDaily && w.sapDaily.length)
    ? w.sapDaily
    : (typeof getWorkshopSapDailySeries === 'function'
      ? getWorkshopSapDailySeries((store && store[w.dept]) || {}, w.id, typeof activeMonth !== 'undefined' ? activeMonth : 0)
      : []);
  var hasInboundCurve = sapDaily.length > 0;
  content += '<div class="ws-drawer-head'+(hasInboundCurve ? ' ws-drawer-head-with-curve' : '')+'">';
  content += '<div class="ws-drawer-ring-col">';
  content += '<div class="ws-drawer-ring">';
  content += '<svg width="140" height="140" viewBox="0 0 140 140"><circle cx="70" cy="70" r="54" fill="none" stroke="var(--border)" stroke-width="8"/><circle cx="70" cy="70" r="54" fill="none" stroke="'+barColor+'" stroke-width="8" stroke-linecap="round" stroke-dasharray="'+circumference+'" stroke-dashoffset="'+dashOffset+'" transform="rotate(-90 70 70)" style="transition:stroke-dashoffset .8s ease"/></svg>';
  content += '<div class="ws-drawer-ring-label"><span style="font-size:28px;font-weight:700;color:'+barColor+'">'+fmt(rate,1)+'</span><span style="font-size:14px;color:'+barColor+'">%</span><div style="font-size:10px;color:var(--text-dim)">SAP达成率</div></div>';
  content += '</div>';
  content += '<div style="text-align:center;margin-top:8px"><span style="display:inline-block;padding:4px 16px;border-radius:12px;font-size:12px;font-weight:600;color:#fff;background:'+sevColor+'">'+sevLabel+'</span></div>';
  content += '</div>';
  if (hasInboundCurve) {
    var monthLabel = (typeof activeMonth !== 'undefined' ? activeMonth : '') + '月';
    content += inboundCurveShellHtml('wsInboundChart', monthLabel + 'SAP入库曲线（过账日）');
  }
  content += '</div>';
  if (!hasInboundCurve) {
    content += '<div style="text-align:center;margin-bottom:12px;font-size:11px;color:var(--text-dim)">本月暂无该工段 CHANLIANG 日入库明细</div>';
  }
  ensureWorkshopGradeSummary(w);
  var gradePassRate = (w.gradePassRate != null) ? Number(w.gradePassRate) : null;
  var gradePassColor = prodGradePassColor(gradePassRate);
  var gradeShareHtml = prodGradeShareText(w.gradeByGrade || {}, w.gradeGradedTons || 0);
  content += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px 16px;margin-bottom:16px;font-size:13px">';
  content += '<div style="background:var(--surface);padding:10px;border-radius:8px;text-align:center"><div style="color:var(--text-dim);font-size:10px">计划产量</div><div style="font-weight:700">'+fmt(planned)+' 吨</div></div>';
  content += '<div style="background:var(--surface);padding:10px;border-radius:8px;text-align:center"><div style="color:var(--text-dim);font-size:10px">SAP入库</div><div style="font-weight:700;color:var(--primary)">'+fmt(actualSap)+' 吨</div></div>';
  content += '<div style="background:var(--surface);padding:10px;border-radius:8px;text-align:center"><div style="color:var(--text-dim);font-size:10px">OA实际入库</div><div style="font-weight:700;color:var(--success)">'+fmt(actualOa)+' 吨</div></div>';
  content += '<div style="background:var(--surface);padding:10px;border-radius:8px;text-align:center"><div style="color:var(--text-dim);font-size:10px">偏差率(SAP-计划)</div><div style="font-weight:700;color:'+gapColor+'">'+(dr>0?'+':'')+fmt(dr)+'%</div></div>';
  content += '<div style="background:var(--surface);padding:10px;border-radius:8px;text-align:left"><div style="color:var(--text-dim);font-size:10px;text-align:center">品质构成</div><div style="font-weight:600;font-size:12px;line-height:1.55;margin-top:6px;color:var(--text)">'+(gradeShareHtml||'暂无等级')+'</div><div style="font-size:10px;color:var(--text-dim);margin-top:6px;text-align:center">有等级 '+(fmt(w.gradeGradedTons||0))+' 吨</div></div>';
  content += '<div style="background:var(--surface);padding:10px;border-radius:8px;text-align:center"><div style="color:var(--text-dim);font-size:10px">合格 / 不合格</div><div style="font-weight:700"><span style="color:var(--success)">'+fmt(w.gradePassTons||0)+'</span><span style="color:var(--text-dim);font-weight:500"> / </span><span style="color:var(--danger)">'+fmt(w.gradeFailTons||0)+'</span> <span style="font-size:11px;color:var(--text-dim);font-weight:500">吨</span></div><div style="font-size:10px;color:'+gradePassColor+';margin-top:4px">合格占比 '+prodGradePassText(gradePassRate)+'</div></div>';
  content += '</div>';
  content += '<div style="font-size:11px;color:'+gapColor+';margin:-6px 0 10px">偏差量：'+(deviation>0?'+':'')+fmt(deviation)+' 吨（SAP − 计划）</div>';
  var drawerPlanSource = (w && w.planSource) || (typeof activeProdPlanSource !== 'undefined' ? activeProdPlanSource : 'run');
  if (offPlanSap > 0.0001) {
    content += '<div style="font-size:11px;color:var(--warning);margin:-4px 0 10px">无计划入库 SAP '+fmt(offPlanSap)+' 吨（全部入库 '+fmt(sapAll)+' 吨），明细照常列出，不计入达成率和偏差。</div>';
  }
  content += '<div class="collapse-toggle" onclick="toggleCollapse(this)" style="margin:0 0 8px;padding:6px 10px;font-size:11px"><span class="arrow">▶</span> 口径说明（点击展开）</div>';
  content += '<div class="collapse-content" style="font-size:11px;color:var(--text-dim);line-height:1.6;margin:0 0 10px">';
  content += '<div style="margin-bottom:4px">呈现：进度表全量产品（含无计划编码）。计划填充：<strong style="color:var(--primary)">'+(drawerPlanSource==='manual'?'手工/看板计划':'运行计划')+'</strong>。达成与偏差只计有计划的产品，OA 仅参考。</div>';
  content += '<div>品质构成：FAHUO 产品等级占比（仅有等级批次）。合格判定：<strong>1–3 合格</strong>，<strong>≥4 不合格</strong>；无等级不计入'+(w.prodGradeFileName?(' · '+escapeHtml(w.prodGradeFileName)):'')+'。'+(((Number(w.gradeUnknownTons)||0)>0.00005)?(' 无等级 '+fmt(w.gradeUnknownTons)+' 吨已排除。'):'')+((!(Number(w.gradeGradedTons)>0.00005))?' <span style="color:var(--warning)">本工段本月暂无等级数据。</span>':'')+'</div>';
  content += '</div>';
  content += '<div style="margin-bottom:12px"><div style="display:flex;justify-content:space-between;font-size:10px;color:var(--text-dim);margin-bottom:4px"><span>0</span><span>计划 '+fmt(planned)+' 吨</span></div><div style="height:10px;background:var(--border);border-radius:5px;overflow:hidden"><div style="height:100%;width:'+barW+'%;background:'+barColor+';border-radius:5px;transition:width .8s ease"></div></div><div style="display:flex;justify-content:space-between;font-size:10px;margin-top:2px"><span style="color:'+barColor+'">SAP '+fmt(actualSap)+' 吨</span><span style="color:var(--text-dim)">'+fmt(rate,1)+'%</span></div></div>';

  if (w.details && w.details.length > 0) {
    content += '<div style="margin-top:12px;border-top:1px solid var(--border);padding-top:12px"><div style="font-size:12px;font-weight:600;color:var(--text-dim);margin-bottom:8px">按产品类别明细</div>';
    content += '<table style="width:100%;font-size:12px;border-collapse:collapse"><thead><tr style="color:var(--text-dim);font-size:10px"><th style="text-align:left;padding:4px 8px">类别</th><th style="text-align:right;padding:4px 8px">计划</th><th style="text-align:right;padding:4px 8px">SAP入库</th><th style="text-align:right;padding:4px 8px">OA实际</th><th style="text-align:right;padding:4px 8px">偏差</th><th style="text-align:right;padding:4px 8px">达成率</th></tr></thead><tbody>';
    var categoryTotalPlanned = 0, categoryTotalSap = 0, categoryTotalActual = 0, categoryHasOffPlan = false;
    w.details.forEach(function(d){
      var rated = categoryRatedFigures(d);
      var oa = rated.oa;
      var sap = rated.sap;
      var dPlanned = Number(d.planned) || 0;
      var dDev = prodDevFromSap(sap, dPlanned);
      var dRate = prodRateFromSap(sap, dPlanned);
      var dClr = dDev < 0 ? 'color:var(--danger)' : 'color:var(--success)';
      if (prodHasPlan(dPlanned)) {
        categoryTotalPlanned += dPlanned;
        categoryTotalSap += sap;
        categoryTotalActual += oa;
      } else if (Math.abs(sap) > 0.0001 || Math.abs(oa) > 0.0001) {
        categoryHasOffPlan = true;
      }
      if (rated.offSap > 0.0001) categoryHasOffPlan = true;
      var sapCell = fmt(sap) + (rated.offSap > 0.0001 ? '<div style="font-size:10px;font-weight:400;color:var(--warning)">无计划 +'+fmt(rated.offSap)+'</div>' : '');
      content += '<tr style="border-top:1px solid var(--border)"><td style="padding:4px 8px;font-weight:600">'+d.category+'</td><td style="text-align:right;padding:4px 8px">'+fmt(dPlanned)+'</td><td style="text-align:right;padding:4px 8px">'+sapCell+'</td><td style="text-align:right;padding:4px 8px">'+fmt(oa)+'</td><td style="text-align:right;padding:4px 8px;'+dClr+'">'+(dDev>0?'+':'')+fmt(dDev)+'</td><td style="text-align:right;padding:4px 8px;font-weight:600;'+dClr+'">'+fmt(dRate,1)+'%</td></tr>';
    });
    var categoryTotalDev = prodDevFromSap(categoryTotalSap, categoryTotalPlanned);
    var categoryTotalRate = prodRateFromSap(categoryTotalSap, categoryTotalPlanned);
    var categoryTotalClr = categoryTotalDev < 0 ? 'color:var(--danger)' : 'color:var(--success)';
    content += '<tr style="border-top:2px solid var(--border);background:var(--surface-hover);font-weight:600"><td style="padding:4px 8px">'+(categoryHasOffPlan?'有计划合计':'类别合计')+'</td><td style="text-align:right;padding:4px 8px">'+fmt(categoryTotalPlanned)+'</td><td style="text-align:right;padding:4px 8px">'+fmt(categoryTotalSap)+'</td><td style="text-align:right;padding:4px 8px">'+fmt(categoryTotalActual)+'</td><td style="text-align:right;padding:4px 8px;'+categoryTotalClr+'">'+(categoryTotalDev>0?'+':'')+fmt(categoryTotalDev)+'</td><td style="text-align:right;padding:4px 8px;'+categoryTotalClr+'">'+fmt(categoryTotalRate,1)+'%</td></tr>';
    content += '</tbody></table></div>';
  }

  if (w.products && w.products.length > 0) {
    content += '<div style="margin-top:12px;border-top:1px solid var(--border);padding-top:12px"><div style="font-size:12px;font-weight:600;color:var(--primary);margin-bottom:8px">产品编码明细 <span style="font-weight:500;color:var(--text-dim);font-size:11px">（有质量数据时可点编码下钻当月控制图）</span></div>';
    content += '<div class="table-wrap pack-drawer-table-wrap"><table style="width:100%;font-size:12px;border-collapse:separate;border-spacing:0"><thead><tr style="color:var(--text-dim);font-size:10px"><th style="text-align:left;padding:4px 8px;white-space:nowrap">产品编码</th><th style="text-align:left;padding:4px 8px;white-space:nowrap">类别</th><th style="text-align:right;padding:4px 8px;white-space:nowrap">计划</th><th style="text-align:right;padding:4px 8px;white-space:nowrap">SAP入库</th><th style="text-align:right;padding:4px 8px;white-space:nowrap">OA实际</th><th style="text-align:right;padding:4px 8px;white-space:nowrap">偏差</th><th style="text-align:right;padding:4px 8px;white-space:nowrap">达成率</th><th style="text-align:right;padding:4px 8px;white-space:nowrap">品质构成</th><th style="text-align:left;padding:4px 8px;white-space:nowrap">等级明细</th><th style="text-align:left;padding:4px 8px;white-space:nowrap">状态</th></tr></thead><tbody>';
    var productTotalPlanned = 0, productTotalSap = 0, productTotalActual = 0, productHasOffPlan = false;
    w.products.forEach(function(p){
      var oa = prodSapNum(p.actual);
      var sap = prodSapNum(p.sap);
      var pPlanned = Number(p.planned) || 0;
      var pDev = (p.deviation != null && !isNaN(Number(p.deviation))) ? round2(Number(p.deviation)) : prodDevFromSap(sap, pPlanned);
      var pRate = prodRateFromSap(sap, pPlanned);
      var pClr = pDev < 0 ? 'color:var(--danger)' : 'color:var(--success)';
      if (prodHasPlan(pPlanned)) {
        productTotalPlanned += pPlanned;
        productTotalSap += sap;
        productTotalActual += oa;
      } else if (Math.abs(sap) > 0.0001 || Math.abs(oa) > 0.0001) {
        productHasOffPlan = true;
      }
      var statusText = p.status || '';
      var nameHint = p.productName ? ('<div style="font-size:10px;color:var(--text-dim)">'+p.productName+'</div>') : '';
      var gRate = p.grade && p.grade.passRate != null ? Number(p.grade.passRate) : null;
      var gClr = 'color:' + prodGradePassColor(gRate);
      var gBreak = prodGradeBreakdownText(p.grade);
      var hasQuality = !!(p.grade && (Number(p.grade.gradedTons) > 0.00005 || Number(p.grade.passTons) > 0.00005 || Number(p.grade.failTons) > 0.00005 || (p.grade.byGrade && Object.keys(p.grade.byGrade).length)));
      var codeHtml = hasQuality
        ? ('<a href="javascript:void(0)" onclick="event.stopPropagation();openProdProductSpc(\'' + String(p.code || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'") + '\')" title="下钻过程质量 · 当月控制图" style="color:var(--primary);font-weight:700;text-decoration:underline;cursor:pointer">' + escapeHtml(String(p.code || '')) + '</a>')
        : ('<span title="本月暂无等级/质量数据">' + escapeHtml(String(p.code || '')) + '</span>');
      content += '<tr style="border-top:1px solid var(--border)"><td style="padding:4px 8px;font-family:var(--font-mono);white-space:nowrap">'+codeHtml+nameHint+'</td><td style="padding:4px 8px;white-space:nowrap">'+p.category+'</td><td style="text-align:right;padding:4px 8px;white-space:nowrap">'+fmt(pPlanned)+'</td><td style="text-align:right;padding:4px 8px;white-space:nowrap">'+fmt(sap)+'</td><td style="text-align:right;padding:4px 8px;white-space:nowrap">'+fmt(oa)+'</td><td style="text-align:right;padding:4px 8px;white-space:nowrap;'+pClr+'">'+(pDev>0?'+':'')+fmt(pDev)+'</td><td style="text-align:right;padding:4px 8px;white-space:nowrap;'+pClr+'">'+fmt(pRate,1)+'%</td><td style="text-align:right;padding:4px 8px;white-space:nowrap;font-weight:600;'+gClr+'">'+prodGradePassText(gRate)+'</td><td style="padding:4px 8px;font-size:10px;color:var(--text-dim);white-space:nowrap">'+(gBreak||'—')+'</td><td style="padding:4px 8px;font-size:10px;color:var(--text-dim);white-space:nowrap">'+statusText+'</td></tr>';
    });
    var productTotalDev = prodDevFromSap(productTotalSap, productTotalPlanned);
    var productTotalRate = prodRateFromSap(productTotalSap, productTotalPlanned);
    var productTotalClr = productTotalDev < 0 ? 'color:var(--danger)' : 'color:var(--success)';
    var wsGradeClr = 'color:' + prodGradePassColor(gradePassRate);
    content += '<tr style="border-top:2px solid var(--border);background:var(--primary-bg);font-weight:600"><td style="padding:4px 8px;white-space:nowrap">'+(productHasOffPlan?'有计划合计':'产品合计')+'</td><td style="padding:4px 8px">-</td><td style="text-align:right;padding:4px 8px;white-space:nowrap">'+fmt(productTotalPlanned)+'</td><td style="text-align:right;padding:4px 8px;white-space:nowrap">'+fmt(productTotalSap)+'</td><td style="text-align:right;padding:4px 8px;white-space:nowrap">'+fmt(productTotalActual)+'</td><td style="text-align:right;padding:4px 8px;white-space:nowrap;'+productTotalClr+'">'+(productTotalDev>0?'+':'')+fmt(productTotalDev)+'</td><td style="text-align:right;padding:4px 8px;white-space:nowrap;'+productTotalClr+'">'+fmt(productTotalRate,1)+'%</td><td style="text-align:right;padding:4px 8px;white-space:nowrap;'+wsGradeClr+'">'+prodGradePassText(gradePassRate)+'</td><td style="padding:4px 8px;font-size:10px;color:var(--text-dim);white-space:nowrap">合格 '+fmt(w.gradePassTons||0)+' / 不合格 '+fmt(w.gradeFailTons||0)+'</td><td style="padding:4px 8px"></td></tr>';
    content += '</tbody></table></div></div>';
  } else {
    content += '<div style="margin-top:12px;font-size:12px;color:var(--text-dim)">本工段暂无产品明细（兼容旧工段级数据）</div>';
  }

  if (w.reason) {
    content += '<div style="background:var(--warning-bg);border:1px solid var(--warning);border-radius:8px;padding:12px;margin-top:12px"><div style="font-size:10px;color:var(--warning);font-weight:600;margin-bottom:4px">异常原因</div><div class="ws-reason-full">'+formatProdReasonHtml(w.reason)+'</div></div>';
  }
  var deptTitle = w.deptLabel ? ('<span style="font-size:12px;color:var(--primary)">'+w.deptLabel+'</span> ') : '';
  openDrawer(deptTitle+'工段'+w.id+' <span style="font-size:12px;color:var(--text-dim)">'+(w.categories && w.categories.length > 1 ? w.categories.join(' / ') : w.category)+'</span>', content);
  if (hasInboundCurve && typeof paintInboundCurveChart === 'function') {
    setTimeout(function(){
      paintInboundCurveChart('wsInboundChart', {
        labels: sapDaily.map(function(d){ return typeof serialToDate === 'function' ? serialToDate(d.date) : String(d.date); }),
        daily: sapDaily.map(function(d){ return Number(d.sapIn) || 0; }),
        color: '#F59E0B',
        cumColor: '#38BDF8'
      }, '_wsInboundChart');
    }, 80);
  }
}

function showRegionDrawer(region){
  if (!region) return;
  var sap = prodSapNum(region.sap);
  var oa = prodSapNum(region.actual);
  var plan = Number(region.plan) || 0;
  var sapRate = plan > 0 ? sap / plan : 0;
  var oaRate = plan > 0 ? oa / plan : 0;
  var diff = prodDevFromSap(sap, plan);
  var diffColor = diff < 0 ? 'var(--danger)' : 'var(--success)';
  var h = '';
  h += '<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-bottom:14px">';
  h += '<div style="background:var(--surface);padding:10px;border-radius:8px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">月计划</div><div style="font-weight:700">'+fmt(plan)+' 吨</div></div>';
  h += '<div style="background:var(--surface);padding:10px;border-radius:8px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">差异(SAP-计划)</div><div style="font-weight:700;color:'+diffColor+'">'+(diff>0?'+':'')+fmt(diff)+' 吨</div></div>';
  h += '<div style="background:var(--surface);padding:10px;border-radius:8px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">SAP入库</div><div style="font-weight:700;color:var(--primary)">'+fmt(sap)+' 吨</div><div style="font-size:10px;color:var(--text-dim)">完成率 '+fmt(sapRate*100,1)+'%</div></div>';
  h += '<div style="background:var(--surface);padding:10px;border-radius:8px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">OA实际入库</div><div style="font-weight:700;color:var(--success)">'+fmt(oa)+' 吨</div><div style="font-size:10px;color:var(--text-dim)">完成率 '+fmt(oaRate*100,1)+'%</div></div>';
  h += '</div>';
  h += '<div style="margin-bottom:10px">'+progressBar(sap, plan || 1, sapRate >= 1 ? 'green' : sapRate >= 0.8 ? 'orange' : 'red')+'</div>';
  h += '<p style="font-size:11px;color:var(--text-dim)">口径说明：区域完成率以 SAP 为准，OA 仅作参考；不与产品合并层重复叠加。</p>';
  openDrawer(region.deptLabel+' - '+region.name+' 区域完成率', h);
}

function buildWorkshopsForMonth(deptData, month, deptKey){
  var targetMonth = Number(month) || 0;
  var planSource = (typeof activeProdPlanSource !== 'undefined' && activeProdPlanSource === 'manual') ? 'manual' : 'run';
  // 呈现框固定为原模式（进度表全量产品）；切换只换计划填充源
  var products = (typeof buildInboundWorkshopProducts === 'function')
    ? buildInboundWorkshopProducts(deptData, targetMonth)
    : buildMergedWorkshopProducts(deptData, targetMonth);
  var result = aggregateWorkshopsFromProducts(deptData, targetMonth, deptKey, products);
  result.forEach(function(w){ w.planSource = planSource; });
  var exMap = (deptData && deptData.manualExceptionMap) || {};
  result.forEach(function(w){
    var wid = normalizeWorkshopId(w && w.id);
    if (wid && exMap[wid]) {
      w.reason = appendUniqueReasonText(w.reason, exMap[wid]);
    }
  });
  // 页面层只信任合并层口径：有计划时偏差 = 有计划SAP − 计划；无计划入库不进达成率
  result.forEach(function(w){
    var hasProducts = (w.products || []).length > 0;
    if (hasProducts) {
      w.planned = round2((w.products || []).reduce(function(s, p){ return s + (Number(p.planned) || 0); }, 0));
      w.actual = round2((w.products || []).reduce(function(s, p){ return s + (Number(p.actual) || 0); }, 0));
      w.sap = round2((w.products || []).reduce(function(s, p){ return s + (Number(p.sap) || 0); }, 0));
      var onPlanProducts = (w.products || []).filter(function(p){ return prodHasPlan(p.planned); });
      w.sapOnPlan = round2(onPlanProducts.reduce(function(s, p){ return s + (Number(p.sap) || 0); }, 0));
      w.actualOnPlan = round2(onPlanProducts.reduce(function(s, p){ return s + (Number(p.actual) || 0); }, 0));
      w.offPlanSap = round2(w.sap - w.sapOnPlan);
      w.offPlanActual = round2(w.actual - w.actualOnPlan);
      w.deviation = prodDevFromSap(w.sapOnPlan, w.planned);
      w.deviationRate = w.planned > 0 ? round2(w.deviation / w.planned * 100) : 0;
      // 品质构成：页面层重算，避免 localStorage 旧仓或中间步骤冲掉
      w.gradePassTons = round2((w.products || []).reduce(function(s, p){ return s + ((p.grade && Number(p.grade.passTons)) || 0); }, 0));
      w.gradeFailTons = round2((w.products || []).reduce(function(s, p){ return s + ((p.grade && Number(p.grade.failTons)) || 0); }, 0));
      w.gradeGradedTons = round2((w.products || []).reduce(function(s, p){ return s + ((p.grade && Number(p.grade.gradedTons)) || 0); }, 0));
      w.gradeUnknownTons = round2((w.products || []).reduce(function(s, p){ return s + ((p.grade && Number(p.grade.unknownTons)) || 0); }, 0));
      w.gradePassRate = w.gradeGradedTons > 0.00005 ? round2(w.gradePassTons / w.gradeGradedTons * 100) : null;
    } else {
      // 无产品明细才兼容旧工段级数据，拆不出无计划入库
      w.planned = prodSapNum(w.planned);
      w.actual = prodSapNum(w.actual);
      w.sap = prodSapNum(w.sap);
      w.sapOnPlan = w.sap;
      w.actualOnPlan = w.actual;
      w.offPlanSap = 0;
      w.offPlanActual = 0;
      w.deviation = prodDevFromSap(w.sap, w.planned);
      w.deviationRate = w.planned > 0 ? round2(w.deviation / w.planned * 100) : 0;
    }
  });
  return result;
}

function formatProductionZoneLabel(dept, zone){
  var zoneText = String(zone || '').trim();
  if (!zoneText) return (dept === 'dept2' ? '制造二部' : '未分类');
  if (dept === 'dept2' && zoneText.indexOf('制造二部') >= 0) return '制造二部';
  return (dept === 'dept1' ? '制造一部 ' : '制造二部 ') + zoneText;
}

function formatProdSourceTime(v){
  var s = String(v || '').trim();
  if (!s) return '';
  return s.length >= 16 ? s.slice(0, 16).replace('T', ' ') : s.slice(0, 10);
}

function renderProduction(){
  var dept1data = store.dept1 || {};
  var dept2data = store.dept2 || {};

  // 组织切换在本页内（activeProdDept，默认合计），再按区域筛选细化
  var dept1Workshops = buildWorkshopsForMonth(dept1data, activeMonth, 'dept1');
  var dept2Workshops = buildWorkshopsForMonth(dept2data, activeMonth, 'dept2');
  var allWorkshops = dept1Workshops.concat(dept2Workshops);
  var prodDept = (typeof activeProdDept === 'string') ? activeProdDept : 'all';
  if (prodDept === 'dept1' || prodDept === 'dept2') {
    allWorkshops = allWorkshops.filter(function(w){ return w.dept === prodDept; });
  }

  var zoneSet = {};
  allWorkshops.forEach(function(w){
    var key = w.dept + '|' + (w.zone || '');
    if (!zoneSet[key]) zoneSet[key] = { dept: w.dept, zone: w.zone, label: formatProductionZoneLabel(w.dept, w.zone), count: 0 };
    zoneSet[key].count++;
  });
  var zoneList = Object.values(zoneSet).sort(function(a, b){
    return a.dept.localeCompare(b.dept) || String(a.zone || '').localeCompare(String(b.zone || ''));
  });

  var zoneWorkshops = allWorkshops;
  if (activeProdZones.length > 0) {
    zoneWorkshops = allWorkshops.filter(function(w){
      return activeProdZones.some(function(z){ return z.dept === w.dept && z.zone === w.zone; });
    });
  }

  function collectDaily(deptData, deptKey){
    return (deptData.daily || []).map(function(d){
      return {
        date: d.date,
        actualIn: d.actualIn || 0,
        sapIn: d.sapIn || 0,
        planIn: d.planIn || 0,
        ship: d.ship || 0,
        cumActual: d.cumActual || 0,
        cumPlan: d.cumPlan || 0,
        diff: d.diff || 0,
        dept: deptKey
      };
    });
  }
  var mergedDaily = collectDaily(dept1data, 'dept1').concat(collectDaily(dept2data, 'dept2'));
  var dailyByDate = {};
  mergedDaily.forEach(function(d){
    if (!dailyByDate[d.date]) dailyByDate[d.date] = { date: d.date, actualIn: 0, sapIn: 0, planIn: 0, ship: 0, cumActual: 0, cumPlan: 0 };
    dailyByDate[d.date].actualIn += d.actualIn;
    dailyByDate[d.date].sapIn += d.sapIn;
    dailyByDate[d.date].planIn += d.planIn;
    dailyByDate[d.date].ship += d.ship;
    dailyByDate[d.date].cumActual += d.cumActual;
    dailyByDate[d.date].cumPlan += d.cumPlan;
  });
  var mergedDailyArr = Object.values(dailyByDate).sort(function(a, b){ return a.date - b.date; });
  mergedDailyArr.forEach(function(d){ d.diff = Math.round((d.actualIn - d.planIn) * 100) / 100; });

  var mergedMonthly = [];
  for (var mi = 0; mi < 12; mi++) {
    var dm1 = (dept1data.monthly || [])[mi] || {};
    var dm2 = (dept2data.monthly || [])[mi] || {};
    mergedMonthly.push({
      month: mi + 1,
      dye: Math.round(((dm1.dye || 0) + (dm2.dye || 0)) * 100) / 100,
      mix: Math.round(((dm1.mix || 0) + (dm2.mix || 0)) * 100) / 100,
      powder: Math.round(((dm1.powder || 0) + (dm2.powder || 0)) * 100) / 100,
      logistics: Math.round(((dm1.logistics || 0) + (dm2.logistics || 0)) * 100) / 100,
      sales: Math.round(((dm1.sales || 0) + (dm2.sales || 0)) * 100) / 100
    });
  }

  var mergedRegions = getRegionRows('dept1', dept1data, true, activeMonth, dept1Workshops)
    .concat(getRegionRows('dept2', dept2data, true, activeMonth, dept2Workshops));

  var orgLabel = prodDept === 'dept1' ? '制造一部' : prodDept === 'dept2' ? '制造二部' : '合计';
  var zoneLabel = activeProdZones.length === 0 ? orgLabel : activeProdZones.map(function(z){ return z.label; }).join('+');
  var h = '<div style="margin-bottom:12px">';
  var ymLabel = (typeof formatYearMonthLabel === 'function' ? formatYearMonthLabel(activeMonth, activeYear) : (activeMonth + '月'));
  h += '<h2 style="margin:0 0 8px 0;font-size:17px">生产监控 — ' + zoneLabel + ' ('+ymLabel+')</h2>';
  h += (typeof buildPageDeptSwitchHtml === 'function' ? buildPageDeptSwitchHtml({ mode:'production', title:'组织', tip:'仅生产监控生效；下方区域筛选可再细分' }) : '');

  var src1 = getDeptProductionSourceSummary(dept1data);
  var src2 = getDeptProductionSourceSummary(dept2data);
  var planSourceNow = (typeof activeProdPlanSource !== 'undefined' && activeProdPlanSource === 'manual') ? 'manual' : 'run';
  var planSourceLabel = planSourceNow === 'manual' ? '手工/看板' : '运行计划';
  var sapFileShort = src1.sapFile || src2.sapFile || '';
  h += '<div class="collapse-toggle" onclick="toggleCollapse(this)" style="margin-bottom:8px"><span class="arrow">▶</span> 数据来源 / 口径说明（点击展开）<span style="margin-left:auto;font-size:11px;color:var(--text-muted)">当前计划源 '+planSourceLabel+(sapFileShort?' · SAP '+escapeHtml(sapFileShort):'')+'</span></div>';
  h += '<div class="collapse-content" style="font-size:11px;color:var(--text-dim);line-height:1.7;margin:0 0 10px;padding:8px 10px;background:var(--surface);border:1px solid var(--border);border-radius:6px">';
  h += '<div>呈现框：进度表全量产品（含 0 量编码）；计划量按下方「计划源」切换填入</div>';
  h += '<div>SAP来源：' + (sapFileShort ? ('CHANLIANG 直出·成品口径（' + escapeHtml(sapFileShort) + '；偶合料/步料等中间体只在工段明细）') : 'auto/原始生产数据') + '</div>';
  h += '<div>OA实际来源：生产运营看板实际入库数据</div>';
  if (planSourceNow === 'manual') {
    h += '<div style="margin-top:4px;color:var(--primary)">当前计划源：手工/看板「月度生产计划」（运行计划覆盖前快照）</div>';
  } else {
    h += '<div style="margin-top:4px;color:var(--primary)">当前计划源：生产运行计划「计划分解」（合并工段量填入对应物理工段产品行）</div>';
  }
  h += '<div style="margin-top:4px">制造一部 · 计划文件：'+(src1.planFile || '未加载')+(src1.planUpdatedAt ? ' · 更新 '+formatProdSourceTime(src1.planUpdatedAt) : '')+'</div>';
  h += '<div>制造一部 · OA实际：'+(src1.actualFile || '未加载')+(src1.actualUpdatedAt ? ' · 更新 '+formatProdSourceTime(src1.actualUpdatedAt) : '')+(src1.sapFile ? ' · SAP：'+src1.sapFile : '')+'</div>';
  h += '<div style="margin-top:4px">制造二部 · 计划文件：'+(src2.planFile || '未加载')+(src2.planUpdatedAt ? ' · 更新 '+formatProdSourceTime(src2.planUpdatedAt) : '')+'</div>';
  h += '<div>制造二部 · OA实际：'+(src2.actualFile || '未加载')+(src2.actualUpdatedAt ? ' · 更新 '+formatProdSourceTime(src2.actualUpdatedAt) : '')+(src2.sapFile ? ' · SAP：'+src2.sapFile : '')+'</div>';
  h += '</div>';
  function planMonthHint(deptData, label){
    var imported = Number(deptData && deptData.planMonthImported) || 0;
    if(imported > 0 && activeMonth > imported){
      return '<div style="color:var(--warning);font-size:11px;margin:0 0 8px">'+label+'手工计划仍为'+imported+'月，'+activeMonth+'月计划产量按 0（有入库显示为「有入库无计划」）。请放入当月手工补充看板后再刷新。</div>';
    }
    return '';
  }
  h += planMonthHint(dept1data, '制造一部');
  h += planMonthHint(dept2data, '制造二部');

  h += '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:12px;margin-bottom:8px">';
  h += '<span style="color:var(--text-dim);margin-right:4px">计划源:</span>';
  h += '<label style="cursor:pointer;display:flex;align-items:center;gap:4px;padding:3px 10px;background:'+(planSourceNow==='run'?'var(--primary)':'var(--surface)')+';color:'+(planSourceNow==='run'?'#fff':'var(--text)')+';border:1px solid var(--border);border-radius:4px;font-size:11px"><input type="radio" name="prodPlanSource" '+(planSourceNow==='run'?'checked':'')+' onchange="setProdPlanSource(\'run\')" style="display:none">运行计划</label>';
  h += '<label style="cursor:pointer;display:flex;align-items:center;gap:4px;padding:3px 10px;background:'+(planSourceNow==='manual'?'var(--primary)':'var(--surface)')+';color:'+(planSourceNow==='manual'?'#fff':'var(--text)')+';border:1px solid var(--border);border-radius:4px;font-size:11px"><input type="radio" name="prodPlanSource" '+(planSourceNow==='manual'?'checked':'')+' onchange="setProdPlanSource(\'manual\')" style="display:none">手工表/看板</label>';
  h += '<span style="color:var(--text-dim);font-size:11px">产品框不变，只切换计划填充</span>';
  h += '</div>';
  h += '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:12px">';
  h += '<span style="color:var(--text-dim);margin-right:4px">区域筛选:</span>';
  h += '<label style="cursor:pointer;display:flex;align-items:center;gap:4px;padding:3px 10px;background:'+(activeProdZones.length===0?'var(--primary)':'var(--surface)')+';color:'+(activeProdZones.length===0?'#fff':'var(--text)')+';border:1px solid var(--border);border-radius:4px;font-size:11px"><input type="checkbox" '+(activeProdZones.length===0?'checked':'')+' onchange="if(this.checked){activeProdZones=[];}else{activeProdZones=zoneList.map(function(z){return{dept:z.dept,zone:z.zone,label:z.label}});}renderProduction();" style="display:none">全部</label>';
  zoneList.forEach(function(z){
    var isChecked = activeProdZones.some(function(s){ return s.dept === z.dept && s.zone === z.zone; });
    h += '<label style="cursor:pointer;display:flex;align-items:center;gap:4px;padding:3px 10px;background:'+(isChecked?'var(--primary)':'var(--surface)')+';color:'+(isChecked?'#fff':'var(--text)')+';border:1px solid var(--border);border-radius:4px;font-size:11px"><input type="checkbox" '+(isChecked?'checked':'')+' onchange="toggleProdZone(\''+z.dept+'\',\''+(z.zone||'').replace(/'/g,'')+'\',\''+z.label.replace(/'/g,'')+'\')" style="display:none">'+z.label+' ('+z.count+')</label>';
  });
  h += '</div></div>';

  var sorted = zoneWorkshops.slice().sort(function(a, b){
    var ra = a.planned > 0 ? a.deviationRate : 0;
    var rb = b.planned > 0 ? b.deviationRate : 0;
    return ra - rb;
  });

  // 部门 SAP 校验：工段合计 = 产品合计；合计 = 一部 + 二部
  function sumWorkshopSap(list){
    return round2((list || []).reduce(function(s, w){ return s + prodSapNum(w.sap); }, 0));
  }
  function sumProductSap(list){
    return round2((list || []).reduce(function(s, w){
      return s + (w.products || []).reduce(function(ps, p){ return ps + prodSapNum(p.sap); }, 0);
    }, 0));
  }
  var viewSap = sumWorkshopSap(sorted);
  var viewProductSap = sumProductSap(sorted);
  var dept1Sap = sumWorkshopSap(dept1Workshops);
  var dept2Sap = sumWorkshopSap(dept2Workshops);
  var dept1ProductSap = sumProductSap(dept1Workshops);
  var dept2ProductSap = sumProductSap(dept2Workshops);
  var productCount = sorted.reduce(function(s, w){ return s + ((w.products || []).length); }, 0);
  var unassignedCount = sorted.filter(function(w){ return !!w.unassigned || w.id === UNASSIGNED_WORKSHOP_ID; }).length;

  window._prodMergeViewDebug = {
    month: activeMonth,
    workshopCount: sorted.length,
    productCount: productCount,
    unassignedWorkshopCount: unassignedCount,
    viewSap: viewSap,
    viewProductSap: viewProductSap,
    dept1Sap: dept1Sap,
    dept2Sap: dept2Sap,
    dept1ProductSap: dept1ProductSap,
    dept2ProductSap: dept2ProductSap,
    workshopEqProduct: Math.abs(viewSap - viewProductSap) < 0.05,
    allEqSum: Math.abs(viewSap - round2(dept1Sap + dept2Sap)) < 0.05 || activeProdZones.length > 0
  };
  try { console.debug('[生产监控-页面合并层]', window._prodMergeViewDebug); } catch (eDbg) {}

  var criticalCount = 0, warnCount = 0, normalCount = 0, neutralCount = 0, totalDeviation = 0;
  sorted.forEach(function(w){
    var planned = Number(w.planned) || 0;
    if (planned <= 0) { neutralCount++; return; }
    var sap = workshopRatedSap(w);
    var dev = prodDevFromSap(sap, planned);
    var rate = planned > 0 ? round2(dev / planned * 100) : 0;
    totalDeviation += dev;
    if (rate <= -10) criticalCount++;
    else if (rate <= -5) warnCount++;
    else normalCount++;
  });
  totalDeviation = round2(totalDeviation);

  h += '<div class="prod-summary">';
  if (criticalCount > 0) h += '<div class="prod-summary-item" style="background:var(--danger-bg);border:1px solid var(--danger)"><div class="val" style="color:var(--danger)">'+criticalCount+'</div><div class="lbl" style="color:var(--danger)">严重偏差</div></div>';
  if (warnCount > 0) h += '<div class="prod-summary-item" style="background:var(--warning-bg);border:1px solid var(--warning)"><div class="val" style="color:var(--warning)">'+warnCount+'</div><div class="lbl" style="color:var(--warning)">需关注</div></div>';
  h += '<div class="prod-summary-item" style="background:var(--success-bg);border:1px solid var(--success)"><div class="val" style="color:var(--success)">'+normalCount+'</div><div class="lbl" style="color:var(--success)">正常</div></div>';
  h += '<div class="prod-summary-item" style="background:var(--surface);border:1px solid var(--border);flex:1 1 140px"><div class="val" style="color:'+(totalDeviation<0?'var(--danger)':'var(--success)')+'">'+(totalDeviation>0?'+':'')+fmt(totalDeviation)+'</div><div class="lbl" style="color:var(--text-dim)">总偏差（吨·SAP-计划）</div></div>';
  h += '<div class="prod-summary-item" style="background:var(--surface);border:1px solid var(--border);flex:1 1 140px"><div class="val" style="color:var(--primary)">'+fmt(viewSap)+'</div><div class="lbl" style="color:var(--text-dim)">工段SAP合计（=产品SAP '+fmt(viewProductSap)+'）</div></div>';
  h += '</div>';

  window._wsDrawerData = sorted.map(function(w){
    ensureWorkshopGradeSummary(w);
    return {
      id: w.id,
      category: w.category,
      categories: w.categories || [],
      details: w.details || [],
      products: w.products || [],
      planned: w.planned,
      actual: w.actual,
      sap: w.sap || 0,
      sapOnPlan: w.sapOnPlan,
      offPlanSap: w.offPlanSap || 0,
      deviation: w.deviation,
      deviationRate: w.deviationRate,
      reason: w.reason || '',
      dept: w.dept,
      deptLabel: getDeptLabel(w.dept),
      unassigned: !!w.unassigned,
      planSource: w.planSource || planSourceNow,
      sapDaily: w.sapDaily || [],
      gradePassTons: w.gradePassTons || 0,
      gradeFailTons: w.gradeFailTons || 0,
      gradeGradedTons: w.gradeGradedTons || 0,
      gradeUnknownTons: w.gradeUnknownTons || 0,
      gradePassRate: w.gradePassRate,
      gradeByGrade: w.gradeByGrade || {},
      prodGradeFileName: w.prodGradeFileName || ''
    };
  });

  h += '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px;margin-bottom:16px">';
  sorted.forEach(function(w, i){
    var planned = Number(w.planned) || 0;
    var sapAll = prodSapNum(w.sap);
    var offPlanSap = prodSapNum(w.offPlanSap);
    var sapVal = workshopRatedSap(w);
    var oaVal = prodSapNum(w.actual);
    var cardDev = prodDevFromSap(sapVal, planned);
    var dr = planned > 0 ? round2(cardDev / planned * 100) : 0;
    var severity = '', badge = '';
    if (planned <= 0) { severity = 'neutral'; badge = (Math.abs(sapVal) > 0.0001 ? '有入库无计划' : '无计划'); }
    else if (dr <= -10) { severity = 'critical'; badge = '严重偏差'; }
    else if (dr <= -5) { severity = 'warn'; badge = '需关注'; }
    else if (dr < 0) { severity = 'minor'; badge = '略低'; }
    else { severity = 'good'; badge = '超额'; }

    var cardStyle = 'background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-sm);padding:12px;cursor:pointer';
    var titleColor = 'var(--text-dim)';
    var badgeColor = 'var(--text-muted)', badgeBg = 'var(--border)';
    if (severity === 'critical') {
      cardStyle = 'background:var(--danger-bg);border:2px solid var(--danger);border-radius:var(--radius-sm);padding:12px;cursor:pointer';
      titleColor = 'var(--danger)'; badgeColor = 'var(--danger)'; badgeBg = 'var(--danger-bg)';
    } else if (severity === 'warn') {
      cardStyle = 'background:var(--warning-bg);border:2px solid var(--warning);border-radius:var(--radius-sm);padding:12px;cursor:pointer';
      titleColor = 'var(--warning)'; badgeColor = 'var(--warning)'; badgeBg = 'var(--warning-bg)';
    } else if (severity === 'good') {
      badgeColor = 'var(--success)'; badgeBg = 'var(--success-bg)';
    } else if (severity === 'minor') {
      badgeColor = 'var(--danger)'; badgeBg = 'var(--danger-bg)';
    }

    var arrow = dr < -1 ? '▼' : dr > 1 ? '▲' : '—';
    var badgeText = planned <= 0 ? badge : (badge + ' ' + arrow + fmt(Math.abs(dr)) + '%');
    var cardDevCls = cardDev < 0 ? 'danger' : cardDev > 0 ? 'success' : '';
    var barW = planned > 0 ? Math.min(Math.round(sapVal / planned * 100), 100) : 0;

    h += '<div class="ws-card" style="'+cardStyle+'" onclick="showWorkshopDrawer(window._wsDrawerData['+i+'])">';
    h += '<div class="ws-card-head">';
    h += '<h4 class="ws-card-title" style="color:'+titleColor+'">工段'+w.id+' <span class="ws-card-dept">'+(w.dept==='dept2'?'制造二部':'制造一部')+'</span></h4>';
    h += '<span class="ws-card-badge" style="color:'+badgeColor+';background:'+badgeBg+'">'+badgeText+'</span>';
    if (w.categories && w.categories.length > 0) {
      h += '<div class="ws-card-tags">';
      w.categories.forEach(function(c){
        h += '<span style="font-size:9px;color:var(--text-dim);background:var(--border);padding:1px 5px;border-radius:3px">'+c+'</span>';
      });
      h += '</div>';
    } else if (w.category) {
      h += '<div class="ws-card-tags" style="font-size:10px;color:var(--text-muted)">'+w.category+'</div>';
    }
    h += '</div>';
    h += '<div class="ws-card-metrics">';
    h += '<span>计划产量</span><span>'+fmt(planned)+' 吨</span>';
    h += '<span>SAP入库</span><span style="color:var(--primary)">'+fmt(sapVal)+' 吨</span>';
    h += '<span>OA实际</span><span style="color:var(--success)">'+fmt(oaVal)+' 吨</span>';
    h += '<span>偏差量</span><span class="'+cardDevCls+'" style="font-weight:600">'+(cardDev>0?'+':'')+fmt(cardDev)+' 吨</span>';
    if (planned > 0) {
      h += '<span>偏差率</span><span class="'+cardDevCls+'" style="font-weight:600">'+fmt(dr)+'%</span>';
    }
    h += '</div>';
    if (planned > 0 && offPlanSap > 0.0001) {
      h += '<div style="font-size:11px;color:var(--text-muted);margin-top:4px">另有无计划入库 '+fmt(offPlanSap)+' 吨（全部 SAP '+fmt(sapAll)+'），不计入达成率</div>';
    }
    if (planned <= 0 && Math.abs(sapVal) > 0.0001) {
      h += '<div style="font-size:11px;color:var(--warning);margin-top:4px">'+(w.unassigned || w.id===UNASSIGNED_WORKSHOP_ID ? '有SAP入库，但未匹配到月度计划' : '有入库无计划')+'</div>';
    } else if (planned <= 0 && Math.abs(sapVal) < 0.0001 && Math.abs(oaVal) < 0.0001) {
      h += '<div style="font-size:11px;color:var(--text-muted);margin-top:4px">本月无计划产量</div>';
    }
    if ((w.products || []).length) {
      h += '<div style="font-size:10px;color:var(--text-dim);margin-top:4px">产品 '+(w.products.length)+' 个 · 点击查看明细</div>';
    }
    if (planned > 0) {
      h += '<div style="height:4px;background:var(--border);border-radius:2px;margin-top:6px;overflow:hidden"><div style="height:100%;width:'+barW+'%;background:'+(dr<=-10?'var(--danger)':dr<=-5?'var(--warning)':'var(--success)')+';border-radius:2px"></div></div>';
    }
    if (w.reason) {
      h += '<div class="ws-card-reason"><span class="ws-card-reason-dot"></span><div class="ws-card-reason-text">'+formatProdReasonHtml(w.reason)+'</div></div>';
    }
    h += '</div>';
  });
  h += '</div>';

  h += '<div class="charts-row">';
  h += '<div class="chart-box"><h3>工段偏差率排名</h3><div class="chart-wrap"><canvas id="chartDevRank"></canvas></div></div>';
  h += '<div class="chart-box"><h3>分类偏差汇总</h3><div class="chart-wrap"><canvas id="chartCatPie"></canvas></div></div>';
  h += '</div>';

  h += '<div class="charts-row">';
  h += '<div class="chart-box"><h3>发货 vs 入库 日对比（'+activeMonth+'月）</h3><div class="chart-wrap"><canvas id="chartShipIn"></canvas></div></div>';
  h += '<div class="chart-box"><h3>累计入库 vs 产能分解</h3><div class="chart-wrap"><canvas id="chartCum"></canvas></div></div>';
  h += '</div>';

  h += '<div class="collapse-toggle" onclick="toggleCollapse(this)"><span class="arrow">▶</span> 1-12月产量明细（点击展开）</div>';
  h += '<div class="collapse-content"><div class="table-box"><h3>月度产量汇总</h3><div class="table-wrap"><table><thead><tr>';
  h += '<th>月份</th><th>染颜料SAP入库</th><th>拼混单</th><th>粉料产量</th><th>物流发货</th><th>销售发货</th>';
  h += '</tr></thead><tbody>';
  mergedMonthly.forEach(function(m){
    h += '<tr><td>'+m.month+'月</td><td>'+fmt(m.dye)+'</td><td>'+fmt(m.mix)+'</td><td>'+fmt(m.powder)+'</td><td>'+fmt(m.logistics)+'</td><td>'+fmt(m.sales)+'</td></tr>';
  });
  h += '</tbody></table></div></div></div>';

  var regions = [];
  if (activeProdZones.length === 0) {
    regions = mergedRegions || [];
    if (regions.length > 0) {
      var hasRealZone = regions.some(function(r){ return r.plan > 0 || r.actual > 0 || r.sap > 0; });
      if (hasRealZone) {
        var zoneTotalPlan = regions.reduce(function(s, r){ return s + (Number(r.plan) || 0); }, 0);
        var zoneTotalActual = regions.reduce(function(s, r){ return s + prodSapNum(r.actual); }, 0);
        var zoneTotalSap = regions.reduce(function(s, r){ return s + prodSapNum(r.sap); }, 0);
        var zoneTotalDiff = prodDevFromSap(zoneTotalSap, zoneTotalPlan);
        var zoneTotalRate = zoneTotalPlan > 0 ? round2(zoneTotalSap / zoneTotalPlan * 100) : 0;
        var gapLabel = zoneTotalDiff < 0 ? ('缺口 ' + Math.abs(zoneTotalDiff).toFixed(1) + ' 吨') : ('超产 +' + zoneTotalDiff.toFixed(1) + ' 吨');
        var gapColor = zoneTotalDiff < 0 ? 'var(--danger)' : 'var(--success)';
        h += '<div style="margin-top:14px"><h3>ABC区域分析（'+activeMonth+'月） <span style="font-size:14px;color:'+gapColor+'">'+gapLabel+'，达成率 '+zoneTotalRate+'%</span></h3>';
        h += '<div class="charts-row">';
        h += '<div class="chart-box"><h4>偏差分析（SAP - 计划）</h4><div class="chart-wrap"><canvas id="chartZoneGap"></canvas></div></div>';
        h += '<div class="chart-box"><h4>计划 vs SAP vs OA实际</h4><div class="chart-wrap"><canvas id="chartZoneBar"></canvas></div></div>';
        h += '</div>';
        h += '<div class="charts-row">';
        h += '<div class="chart-box"><h4>SAP产量分布</h4><div class="chart-wrap" style="max-height:260px"><canvas id="chartZonePie"></canvas></div></div>';
        h += '<div class="chart-box"><div class="table-wrap"><table><thead><tr><th>区域</th><th>计划产量</th><th>SAP入库</th><th>OA实际</th><th>差异</th><th>达成率</th></tr></thead><tbody>';
        window._regionDrawerData = regions;
        regions.forEach(function(r, ri){
          var sap = prodSapNum(r.sap);
          var rate = r.plan > 0 ? sap / r.plan * 100 : 0;
          var diffVal = prodDevFromSap(sap, r.plan);
          var clr = diffVal < 0 ? 'var(--danger)' : 'var(--success)';
          h += '<tr data-clickable="1" onclick="showRegionDrawer(window._regionDrawerData['+ri+'])"><td><strong>'+r.label+'</strong></td><td class="num">'+fmt(r.plan)+'</td><td class="num">'+fmt(sap)+'</td><td class="num">'+fmt(r.actual)+'</td><td class="num" style="color:'+clr+'">'+(diffVal>0?'+':'')+fmt(diffVal)+'</td><td class="num">'+fmt(rate,1)+'%</td></tr>';
        });
        var tclr = zoneTotalDiff < 0 ? 'var(--danger)' : 'var(--success)';
        h += '<tr style="font-weight:600;border-top:2px solid var(--border)"><td>合计</td><td class="num">'+fmt(zoneTotalPlan)+'</td><td class="num">'+fmt(zoneTotalSap)+'</td><td class="num">'+fmt(zoneTotalActual)+'</td><td class="num" style="color:'+tclr+'">'+(zoneTotalDiff>0?'+':'')+fmt(zoneTotalDiff)+'</td><td class="num">'+fmt(zoneTotalRate,1)+'%</td></tr>';
        h += '</tbody></table></div></div>';
        h += '</div></div>';
      }
    }
  }

  document.getElementById('contentArea').innerHTML = h;

  var devRankData = sorted.filter(function(w){ return w.planned > 0; }).slice(0, 15);
  if (devRankData.length > 0) {
    createChart('devRank', 'chartDevRank', function(c){ return new Chart(c, {
      type: 'bar',
      data: {
        labels: devRankData.map(function(w){ return '工段'+w.id; }),
        datasets: [{
          label: '偏差率 %',
          data: devRankData.map(function(w){ return Math.round((w.deviationRate || 0) * 10) / 10; }),
          backgroundColor: devRankData.map(function(w){ var d = w.deviationRate || 0; return d <= -10 ? 'rgba(245,94,94,0.8)' : d <= -5 ? 'rgba(245,158,11,0.8)' : d < 0 ? 'rgba(148,163,184,0.6)' : 'rgba(62,207,142,0.8)'; }),
          borderColor: devRankData.map(function(w){ var d = w.deviationRate || 0; return d <= -10 ? '#F75E5E' : d <= -5 ? '#F59E0B' : d < 0 ? '#94A3B8' : '#3ECF8E'; }),
          borderWidth: 1
        }]
      },
      options: {
        indexAxis: 'y', responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: function(ctx){ return '偏差率: '+ctx.raw+'%'; } } } },
        scales: {
          x: { ticks: { color: '#6B7280', callback: function(v){ return v+'%'; } }, grid: { color: 'rgba(255,255,255,0.04)' } },
          y: { ticks: { color: '#6B7280', font: { size: 10 } }, grid: { display: false } }
        }
      }
    }); });
  }

  var catMap = {};
  sorted.forEach(function(w){
    (w.details && w.details.length ? w.details : [{ category: w.category || '其他', planned: w.planned, sap: w.sap, deviation: w.deviation }]).forEach(function(d){
      if (!prodHasPlan(d.planned)) return;
      var cat = d.category || '其他';
      var rated = categoryRatedFigures(d);
      if (!catMap[cat]) catMap[cat] = { planned: 0, sap: 0, deviation: 0 };
      catMap[cat].planned += Number(d.planned) || 0;
      catMap[cat].sap += rated.sap;
      catMap[cat].deviation += prodDevFromSap(rated.sap, d.planned);
    });
  });
  var catKeys = Object.keys(catMap);
  if (catKeys.length > 0) {
    var catColors = ['#4F6EF7', '#3ECF8E', '#F59E0B', '#F75E5E', '#8B5CF6', '#EC4899', '#06B6D4'];
    createChart('catPie', 'chartCatPie', function(c){ return new Chart(c, {
      type: 'doughnut',
      data: {
        labels: catKeys,
        datasets: [{
          data: catKeys.map(function(k){ return Math.abs(Math.round(catMap[k].deviation * 100) / 100); }),
          backgroundColor: catColors.slice(0, catKeys.length),
          borderColor: 'var(--bg)',
          borderWidth: 2
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { color: '#9CA3AF', font: { size: 10 }, padding: 12 } },
          tooltip: { callbacks: { label: function(ctx){ var k = catKeys[ctx.dataIndex]; return k+': 偏差 '+fmt(catMap[k].deviation)+' 吨 (计划'+fmt(catMap[k].planned)+' / SAP'+fmt(catMap[k].sap)+')'; } } }
        }
      }
    }); });
  }

  var prodDays = filterDailyByMonth(mergedDailyArr, activeMonth);
  if (prodDays.length > 0) {
    createChart('shipIn', 'chartShipIn', function(c){ return new Chart(c, {
      type: 'bar',
      data: {
        labels: prodDays.map(function(d){ return serialToDate(d.date); }),
        datasets: [
          { label: 'SAP入库', data: prodDays.map(function(d){ return d.sapIn; }), backgroundColor: '#F59E0B' },
          { label: 'OA实际入库', data: prodDays.map(function(d){ return d.actualIn; }), backgroundColor: '#4F6EF7' },
          { label: '日发货量', data: prodDays.map(function(d){ return d.ship; }), backgroundColor: '#3ECF8E' }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { labels: { color: '#9CA3AF', font: { size: 10 } } } },
        scales: {
          x: { ticks: { color: '#6B7280', maxTicksLimit: 12 }, grid: { color: 'rgba(255,255,255,0.04)' } },
          y: { ticks: { color: '#6B7280' }, grid: { color: 'rgba(255,255,255,0.04)' } }
        }
      }
    }); });
    createChart('cum', 'chartCum', function(c){ return new Chart(c, {
      type: 'line',
      data: {
        labels: prodDays.map(function(d){ return serialToDate(d.date); }),
        datasets: [
          { label: '累计实际入库', data: prodDays.map(function(d){ return d.cumActual; }), borderColor: '#4F6EF7', tension: 0.2, fill: false },
          { label: '产能分解累计', data: prodDays.map(function(d){ return d.cumPlan; }), borderColor: '#F75E5E', tension: 0.2, fill: false, borderDash: [5, 5] }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { labels: { color: '#9CA3AF', font: { size: 10 } } } },
        scales: {
          x: { ticks: { color: '#6B7280', maxTicksLimit: 12 }, grid: { color: 'rgba(255,255,255,0.04)' } },
          y: { ticks: { color: '#6B7280' }, grid: { color: 'rgba(255,255,255,0.04)' } }
        }
      }
    }); });
  }

  if (activeProdZones.length === 0 && regions.length > 0 && regions.some(function(r){ return r.plan > 0 || r.actual > 0 || r.sap > 0; })) {
    var zoneLabels = regions.map(function(r){ return r.label || r.name; });
    var zoneColors = ['#4F6EF7', '#3ECF8E', '#F59E0B', '#8B5CF6', '#EC4899'];
    var zoneGaps = regions.map(function(r){ return prodDevFromSap(r.sap, r.plan); });
    var zoneGapColors = zoneGaps.map(function(g){ return g < 0 ? 'rgba(245,94,94,0.85)' : 'rgba(62,207,142,0.85)'; });
    var zoneGapBorders = zoneGaps.map(function(g){ return g < 0 ? '#F75E5E' : '#3ECF8E'; });
    var zoneRates = regions.map(function(r){ return prodRateFromSap(r.sap, r.plan); });
    createChart('zoneGap', 'chartZoneGap', function(c){ return new Chart(c, {
      type: 'bar',
      data: { labels: zoneLabels, datasets: [{ label: '偏差（吨）', data: zoneGaps, backgroundColor: zoneGapColors, borderColor: zoneGapBorders, borderWidth: 1 }] },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: function(ctx){ var v = ctx.raw; return (v < 0 ? '' : '+') + v + ' 吨'; } } } },
        scales: {
          x: { ticks: { color: '#6B7280' }, grid: { display: false } },
          y: { ticks: { color: '#6B7280', callback: function(v){ return (v < 0 ? '' : '+') + v; } }, grid: { color: 'rgba(255,255,255,0.04)' }, title: { display: true, text: '吨', color: '#6B7280' } }
        }
      }
    }); });
    createChart('zonePie', 'chartZonePie', function(c){ return new Chart(c, {
      type: 'doughnut',
      data: { labels: zoneLabels, datasets: [{ data: regions.map(function(r){ return prodSapNum(r.sap); }), backgroundColor: zoneColors, borderColor: 'var(--bg)', borderWidth: 2 }] },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { color: '#9CA3AF', font: { size: 10 }, padding: 12 } },
          tooltip: { callbacks: { label: function(ctx){ return ctx.label + ': ' + ctx.raw + ' 吨'; } } }
        }
      }
    }); });
    createChart('zoneBar', 'chartZoneBar', function(c){ return new Chart(c, {
      type: 'bar',
      data: {
        labels: zoneLabels,
        datasets: [
          { label: '计划产量', data: regions.map(function(r){ return r.plan; }), backgroundColor: 'rgba(79,110,247,0.7)', borderColor: '#4F6EF7', borderWidth: 1 },
          { label: 'SAP入库', data: regions.map(function(r){ return prodSapNum(r.sap); }), backgroundColor: 'rgba(245,158,11,0.7)', borderColor: '#F59E0B', borderWidth: 1 },
          { label: 'OA实际', data: regions.map(function(r){ return prodSapNum(r.actual); }), backgroundColor: 'rgba(62,207,142,0.7)', borderColor: '#3ECF8E', borderWidth: 1 }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { color: '#9CA3AF', font: { size: 10 }, padding: 12, usePointStyle: true } },
          tooltip: { callbacks: { afterBody: function(ctx){ var i = ctx[0].dataIndex; return ['达成率: ' + zoneRates[i] + '%']; } } }
        },
        scales: {
          x: { ticks: { color: '#6B7280' }, grid: { color: 'rgba(255,255,255,0.04)' } },
          y: { ticks: { color: '#6B7280' }, grid: { color: 'rgba(255,255,255,0.04)' }, title: { display: true, text: '吨', color: '#6B7280' } }
        }
      }
    }); });
  }
}
