// ============================================================
// 染颜料关键中间体（库存预警内模块）
// 表结构对齐本地「主要中间体」填报：AABI / AMBI / 邻苯二腈
// ============================================================
function kiTon(n) {
  var v = Number(n);
  if (!isFinite(v)) return 0;
  return Math.round(v * 100) / 100;
}
function kiTxt(n) {
  if (n == null || n === '') return '';
  if (n === '\\' || n === '—') return n;
  return kiTon(n).toFixed(2);
}
var KI_TABLE_COLS = ['b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
var KI_TABLE_COLSPAN = 1 + KI_TABLE_COLS.length;
/** 当月计划（吨）：优先读 data.monthPlans，缺省回退内置 */
function kiMonthPlans(month) {
  var data = getKeyIntermediates() || {};
  var by = data.monthPlans || {
    8: { hydroAmbi: 35, hydroAmbiEstimate: 24, phthal: 90 },
    9: { hydroAabi: 15, hydroBi: 20, hydroAmbi: 40, phthal12: 24, phthal10: 80, phthal: 104 }
  };
  return by[Number(month)] || by[String(month)] || {};
}
function kiMaybeQty(n) {
  var v = kiTon(n);
  return v ? v : '';
}
function kiPairSum(a, b) {
  if (a === '\\' && b === '\\') return '\\';
  var aEmpty = (a === '' || a == null || a === '\\');
  var bEmpty = (b === '' || b == null || b === '\\');
  if (aEmpty && bEmpty) return '';
  return kiTon((aEmpty ? 0 : Number(a)) + (bEmpty ? 0 : Number(b)));
}
function kiInboundMonth(data, month) {
  var by = (data && data.inboundByMonth) || {};
  var row = by[month] || by[String(month)] || {};
  return {
    AX0900: kiTon(row.AX0900),
    AX0903: kiTon(row.AX0903),
    AXH6401: kiTon(row.AXH6401),
    MAX0900: kiTon(row.MAX0900),
    MZ90330: kiTon(row.MZ90330),
    MZ30012: kiTon(row.MZ30012),
    MZ30010: kiTon(row.MZ30010)
  };
}
function getKeyIntermediates() {
  return (store && store.keyIntermediates) || (window.INITIAL_DATA && window.INITIAL_DATA.keyIntermediates) || null;
}
function getKiAabiGap() {
  var data = getKeyIntermediates() || {};
  var gap = data.aabiSupplyGap;
  if (!gap || !gap.loaded) return null;
  var anshan = kiTon(kiItemQicaiStock(kiItem(data, 'AX0900')) + kiItemQicaiStock(kiItem(data, 'AX0903')));
  var tz = kiTon(kiItemTzStock(kiItem(data, 'AX0900')) + kiItemTzStock(kiItem(data, 'AX0903')));
  var maxStock = kiTon(kiItem(data, 'MAX0900').stock || (data.table && data.table.max0900Stock) || 0);
  var dryInv = kiTon(anshan + tz);
  var invTotal = kiTon(dryInv + maxStock);
  var remainingQuota = gap.supply.remainingQuota || 0;
  var remainingDemand = gap.demand.remainingTotal || 0;
  // 重算月度：月缺口=排产−需求（负=缺）；累计=库存+额度 + Σ(加氢−需求)，与预计缺口同口径
  var hydroRemaining = 0;
  var cum = kiTon(invTotal + remainingQuota);
  var monthly = ((gap.balance && gap.balance.monthly) || []).map(function (row) {
    var plan = kiMonthPlans(row.month);
    var hydro = (plan.hydroAabi != null && plan.hydroAabi !== '') ? (Number(plan.hydroAabi) || 0) : (Number(row.hydroSupply) || 0);
    var tzSup = Number(row.tzSupply) || 0;
    var demand = Number(row.demand) || 0;
    var supply = kiTon(tzSup + hydro);
    hydroRemaining += hydro;
    cum = kiTon(cum + hydro - demand);
    return Object.assign({}, row, {
      hydroSupply: hydro,
      supply: supply,
      gap: kiTon(supply - demand),
      cumulativeGap: cum
    });
  });
  hydroRemaining = kiTon(hydroRemaining);
  var totalAvailable = kiTon(remainingQuota + invTotal + hydroRemaining);
  var g = kiTon(totalAvailable - remainingDemand);
  var coverRate = remainingDemand > 0 ? kiTon(Math.min(100, totalAvailable / remainingDemand * 100)) : 100;
  return Object.assign({}, gap, {
    inventory: {
      qicai: anshan,
      tianzheng: tz,
      max0900: maxStock,
      dry: dryInv,
      total: invTotal,
      anshan: anshan
    },
    supply: Object.assign({}, gap.supply, { hydroRemainingPlan: hydroRemaining, source: '天正+加氢' }),
    balance: Object.assign({}, gap.balance, {
      totalAvailable: totalAvailable,
      gap: g,
      coverRate: coverRate,
      status: g < -0.5 ? 'shortage' : g > 0.5 ? 'surplus' : 'balanced',
      monthly: monthly
    })
  });
}
function kiGapDisplay(g) {
  var v = kiTon(g);
  if (Math.abs(v) < 0.01) return '0';
  return kiTxt(v);
}
function kiDashIcon(tone, glyph) {
  if (typeof ordersDashIcon === 'function') return ordersDashIcon(tone, glyph);
  return '<span class="om-dash-ico om-dash-ico-' + tone + '" aria-hidden="true">' + glyph + '</span>';
}
function kiProgressBar(pct, tone) {
  if (typeof ordersProgressBar === 'function') return ordersProgressBar(pct, tone);
  var p = Math.max(0, Math.min(100, Number(pct) || 0));
  return '<div class="om-progress"><div class="om-progress-track"><i class="om-progress-fill om-progress-' + (tone || 'info') + '" style="width:' + p.toFixed(1) + '%"></i></div><span class="om-progress-val">' + p.toFixed(1) + '%</span></div>';
}
function kiGapStatusTag(status) {
  if (status === 'shortage') return '<span class="om-tag om-tag-danger">缺口</span>';
  if (status === 'surplus') return '<span class="om-tag om-tag-ok">有余</span>';
  return '<span class="om-tag om-tag-info">平衡</span>';
}
function renderKiAabiGapDashboard() {
  var gap = getKiAabiGap();
  if (!gap) return '';
  var s = gap.supply || {};
  var inv = gap.inventory || {};
  var bal = gap.balance || {};
  var gapTone = bal.gap < -0.5 ? 'danger' : bal.gap > 0.5 ? 'ok' : 'info';
  var coverTone = bal.coverRate < 85 ? 'warn' : 'ok';
  var qicai = inv.qicai != null ? inv.qicai : inv.anshan;
  var demandLabel = gap.fromMonth + '-12月排产需求';
  var hydroPlan = s.hydroRemainingPlan || 0;
  var h = '';
  h += '<div class="om-dash ki-aabi-dash" data-ki-dash="aabi-gap">';
  h += '<div class="ki-dash-head"><h4>AABI 供应缺口总览</h4><p>天正剩余额度 + 干品/潮品库存 + 剩余月加氢计划，对比排产表 ' + gap.fromMonth + '-12 月七彩排产需求</p></div>';
  h += '<div class="om-dash-kpi-row ki-dash-kpi-row">';
  h += '<div class="om-dash-kpi">' + kiDashIcon('info', '◎') + '<div><div class="om-dash-kpi-label">天正年度额度</div><div class="om-dash-kpi-value">' + kiTxt(s.annualQuota) + '<span class="om-muted"> t</span></div><div class="om-dash-kpi-sub">PBC · 剩余 ' + kiTxt(s.remainingQuota) + ' t</div></div></div>';
  h += '<div class="om-dash-kpi">' + kiDashIcon('ok', '✓') + '<div><div class="om-dash-kpi-label">' + gap.asOfMonth + '月已完成</div><div class="om-dash-kpi-value om-text-ok">' + kiTxt(s.ytdProduced) + '<span class="om-muted"> t</span></div><div class="om-dash-kpi-sub">完成率 ' + kiTxt(s.quotaRate) + '%</div></div></div>';
  h += '<div class="om-dash-kpi">' + kiDashIcon('warn', '▣') + '<div><div class="om-dash-kpi-label">AABI 库存</div><div class="om-dash-kpi-value">' + kiTxt(inv.total) + '<span class="om-muted"> t</span></div><div class="om-dash-kpi-sub">七彩 ' + kiTxt(qicai) + ' · 天正 ' + kiTxt(inv.tianzheng) + ' · 加氢潮品 ' + kiTxt(inv.max0900) + '</div></div></div>';
  h += '<div class="om-dash-kpi">' + kiDashIcon(gapTone, '!') + '<div><div class="om-dash-kpi-label">预计缺口</div><div class="om-dash-kpi-value' + (bal.gap < -0.5 ? ' om-text-danger' : bal.gap > 0.5 ? ' om-text-ok' : '') + '">' + kiGapDisplay(bal.gap) + '<span class="om-muted"> t</span></div><div class="om-dash-kpi-sub">负数为缺 · ' + demandLabel + ' ' + kiTxt(gap.demand.remainingTotal) + ' t</div></div></div>';
  h += '</div>';
  h += '<div class="om-dash-body ki-aabi-body">';
  h += '<div class="om-dash-main">';
  h += '<div class="om-dash-row2">';
  h += '<div class="om-dash-card">';
  h += '<div class="om-dash-card-head"><h3>供需平衡</h3>' + kiGapStatusTag(bal.status) + '</div>';
  h += '<div class="om-dash-metric-grid">';
  h += '<div class="om-dash-metric"><div class="om-dash-metric-label">可供量（额度+库存+加氢计划）</div><div class="om-dash-metric-value">' + kiTxt(bal.totalAvailable) + ' t</div>' + kiProgressBar(bal.coverRate, coverTone) + '</div>';
  h += '<div class="om-dash-metric"><div class="om-dash-metric-label">' + demandLabel + '（七彩）</div><div class="om-dash-metric-value">' + kiTxt(gap.demand.remainingTotal) + ' t</div>' + kiProgressBar(Math.min(100, gap.demand.remainingTotal > 0 ? bal.totalAvailable / gap.demand.remainingTotal * 100 : 100), 'info') + '</div>';
  h += '<div class="om-dash-metric-pair"><div><span class="om-muted">剩余额度</span><strong>' + kiTxt(s.remainingQuota) + ' t</strong></div><div><span class="om-muted">七彩库存</span><strong>' + kiTxt(qicai) + ' t</strong></div></div>';
  h += '<div class="om-dash-metric-pair"><div><span class="om-muted">天正库存</span><strong>' + kiTxt(inv.tianzheng) + ' t</strong></div><div><span class="om-muted">MAX0900</span><strong>' + kiTxt(inv.max0900) + ' t</strong></div></div>';
  h += '<div class="om-dash-metric-pair"><div><span class="om-muted">加氢计划(剩月)</span><strong>' + kiTxt(hydroPlan) + ' t</strong></div><div><span class="om-muted">覆盖率</span><strong class="' + (bal.coverRate < 85 ? 'om-text-warn' : 'om-text-ok') + '">' + kiTxt(bal.coverRate) + '%</strong></div></div>';
  h += '</div></div>';
  h += '<div class="om-dash-card om-dash-card-chart">';
  h += '<div class="om-dash-card-head"><h3>月度需求 vs 排产</h3><span class="om-muted">' + gap.fromMonth + '-12 月</span></div>';
  h += '<div class="om-dash-chart-wrap om-dash-chart-h"><canvas id="chartKiAabiGap" height="200"></canvas></div>';
  h += '<div class="om-dash-mini-stats">';
  h += '<div><span class="om-muted">缺口月</span><strong>' + (bal.monthly || []).filter(function (m) { return m.gap < -0.5; }).length + '</strong></div>';
  h += '<div><span class="om-muted">累计差（负=缺）</span><strong class="' + ((bal.monthly && bal.monthly.length && bal.monthly[bal.monthly.length - 1].cumulativeGap < -0.5) ? 'om-text-danger' : '') + '">' + kiTxt(bal.monthly && bal.monthly.length ? bal.monthly[bal.monthly.length - 1].cumulativeGap : 0) + ' t</strong></div>';
  h += '</div></div></div>';
  h += '<div class="om-dash-card">';
  h += '<div class="om-dash-card-head"><h3>' + demandLabel + '构成</h3><span class="om-muted">七彩</span></div>';
  h += '<div class="table-wrap pack-drawer-table-wrap om-dash-table-wrap"><table class="om-table" style="border-collapse:separate"><thead><tr><th>需求方</th><th class="num">排产需求(t)</th><th class="num">占比</th></tr></thead><tbody>';
  var custs = gap.demand.customers || [];
  if (!custs.length) {
    h += '<tr><td colspan="3" class="om-muted" style="text-align:center;padding:16px">暂无剩余需求</td></tr>';
  } else {
    custs.forEach(function (c, i) {
      var share = gap.demand.remainingTotal > 0 ? kiTon(c.remaining / gap.demand.remainingTotal * 100) : 0;
      h += '<tr><td><span class="om-rank">' + (i + 1) + '</span> ' + escapeHtml(c.name) + '</td>';
      h += '<td class="num">' + kiTxt(c.remaining) + '</td><td class="num">' + share.toFixed(1) + '%</td></tr>';
    });
  }
  h += '</tbody></table></div></div></div>';
  h += '<div class="om-dash-aside ki-aabi-aside">';
  h += '<div class="om-dash-card om-dash-aside-hero' + (bal.gap < -0.5 ? ' om-tone-danger' : bal.gap > 0.5 ? ' om-tone-ok' : '') + '">';
  h += '<div class="om-dash-aside-label">预计缺口（负=缺）</div>';
  h += '<div class="om-dash-aside-big' + (bal.gap < -0.5 ? ' om-text-danger' : bal.gap > 0.5 ? ' om-text-ok' : '') + '">' + kiGapDisplay(bal.gap) + '<small>t</small></div>';
  h += '<div class="om-dash-aside-sub">可供 ' + kiTxt(bal.totalAvailable) + ' − 需求 ' + kiTxt(gap.demand.remainingTotal) + '</div>';
  h += '<div class="om-dash-aside-tri">';
  h += '<div><span class="om-muted">可供</span><strong>' + kiTxt(bal.totalAvailable) + '</strong></div>';
  h += '<div><span class="om-muted">需求</span><strong>' + kiTxt(gap.demand.remainingTotal) + '</strong></div>';
  h += '<div><span class="om-muted">覆盖</span><strong>' + kiTxt(bal.coverRate) + '%</strong></div>';
  h += '</div></div>';
  if (bal.gap < -0.5) {
    h += '<div class="om-alert-list"><div class="om-alert om-alert-danger"><div class="om-alert-title">缺口 ' + kiGapDisplay(bal.gap) + ' t</div><div class="om-alert-meta">额度 ' + kiTxt(s.remainingQuota) + ' + 库存 ' + kiTxt(inv.total) + ' + 加氢计划 ' + kiTxt(hydroPlan) + '，仍不足以覆盖七彩 ' + gap.fromMonth + '-12 月排产</div></div></div>';
  } else {
    h += '<div class="om-alert-list"><div class="om-alert om-alert-muted"><div class="om-alert-title">供应可覆盖排产需求</div><div class="om-alert-meta">额度+库存+加氢计划合计 ' + kiTxt(bal.totalAvailable) + ' t</div></div></div>';
  }
  h += '<div class="om-dash-note">口径：天正额度 ' + kiTxt(s.annualQuota) + ' t（' + gap.asOfMonth + ' 月完成 ' + kiTxt(s.ytdProduced) + ' t）；可供=剩余额度+AX0900/AX0903(七彩+天正)+MAX0900潮品+剩余月加氢AABI计划；需求仅计七彩，取自《' + escapeHtml(gap.fileName || '排产需求表') + '》。</div>';
  h += '</div></div></div>';
  return h;
}
function kiItem(data, key) {
  return ((data && data.items) || {})[key] || { stock: 0, avail: 0, xinliStock: 0, tianzhengStock: 0, hydroStock: 0, plants: [], tianzhengPlants: [] };
}
/** 6 开头库位为车间线边仓：明细保留，表内统计不计入 */
function kiIsWorkshopLoc(loc) {
  return /^6/.test(String(loc || '').trim());
}
function kiIsHydroLoc(p) {
  if (!p) return false;
  if (p.hydro) return true;
  return /加氢/.test(String(p.locDesc || ''));
}
function kiStatLocStock(rows) {
  return kiTon((rows || []).reduce(function (s, r) {
    if (kiIsWorkshopLoc(r && r.loc) || (r && r.workshop)) return s;
    return s + (Number(r.stock) || 0);
  }, 0));
}
function kiWorkshopLocStock(rows) {
  return kiTon((rows || []).reduce(function (s, r) {
    if (!kiIsWorkshopLoc(r && r.loc) && !(r && r.workshop)) return s;
    return s + (Number(r.stock) || 0);
  }, 0));
}
function kiItemQicaiStock(item) {
  if (!item) return 0;
  var plants = (item.plants || []).filter(function (p) { return !p.xinli && !kiIsHydroLoc(p); });
  if (plants.length) return kiStatLocStock(plants);
  // 无库位明细时：总库存 − 加氢库（按库位描述拆出的）
  return kiTon((item.stock || 0) - (item.hydroStock || 0));
}
function kiItemHydroStock(item) {
  if (!item) return 0;
  var plants = (item.plants || []).filter(function (p) { return !p.xinli && kiIsHydroLoc(p); });
  if (plants.length) return kiStatLocStock(plants);
  if (item.hydroStock) return kiTon(item.hydroStock);
  // MAX0900 / AMBI 等整料即加氢：无 hydro 标记时回退全量非新利库存
  return kiTon(item.stock || 0);
}
function kiItemXinliStock(item) {
  if (!item) return 0;
  var plants = (item.plants || []).filter(function (p) { return p.xinli; });
  if (plants.length) return kiStatLocStock(plants);
  return kiTon(item.xinliStock || 0);
}
function kiItemTzStock(item) {
  if (!item) return 0;
  var plants = item.tianzhengPlants || [];
  if (plants.length) return kiStatLocStock(plants);
  return kiTon(item.tianzhengStock || 0);
}
var kiTableExpanded = false;
function kiMonthNum() {
  if (typeof activeMonth === 'number' && activeMonth > 0) return activeMonth;
  return new Date().getMonth() + 1;
}
function buildKeyInterTableModel(month) {
  var data = getKeyIntermediates() || { loaded: false, items: {}, inboundByMonth: {}, table: {}, sources: [] };
  var inn = kiInboundMonth(data, month);
  var ax = kiItem(data, 'AX0900');
  var ax3 = kiItem(data, 'AX0903');
  var bi = kiItem(data, 'AXH6401');
  var max = kiItem(data, 'MAX0900');
  var ambi = kiItem(data, 'MZ90330');
  var p12 = kiItem(data, 'MZ30012');
  var p10 = kiItem(data, 'MZ30010');
  var slash = '\\';
  var monthLabel = month ? (month + '月') : '';
  var plans = kiMonthPlans(month);
  var xinli = kiTon(kiItemXinliStock(ax) + kiItemXinliStock(ax3) + kiItemXinliStock(bi) + kiItemXinliStock(max));
  var p12In = kiMaybeQty(inn.MZ30012);
  var p10In = kiMaybeQty(inn.MZ30010);
  var hydroAmbiHint = plans.hydroAmbiEstimate != null ? ('预估' + plans.hydroAmbiEstimate) : '';
  var tzAabi = kiTon(kiItemTzStock(ax) + kiItemTzStock(ax3));
  var axStock = kiItemQicaiStock(ax);
  var ax3Stock = kiItemQicaiStock(ax3);
  var biQicai = kiItemQicaiStock(bi);
  var biHydro = kiItemHydroStock(bi);
  var biTz = kiItemTzStock(bi);
  // MAX0900 / AMBI：整料即加氢侧，沿用全量非新利库存（不强制库位描述含「加氢」）
  var maxStock = kiStatLocStock((max.plants || []).filter(function (p) { return !p.xinli; }));
  if (!maxStock && max.stock) maxStock = kiTon(max.stock);
  var ambiStock = kiStatLocStock((ambi.plants || []).filter(function (p) { return !p.xinli; }));
  if (!ambiStock && ambi.stock) ambiStock = kiTon(ambi.stock);
  var p12Stock = kiStatLocStock((p12.plants || []).filter(function (p) { return !p.xinli; }));
  if (!p12Stock && p12.stock) p12Stock = kiTon(p12.stock);
  var p10Stock = kiStatLocStock((p10.plants || []).filter(function (p) { return !p.xinli; }));
  if (!p10Stock && p10.stock) p10Stock = kiTon(p10.stock);
  return {
    data: data,
    month: month,
    title: '染颜料关键中间体',
    headers: ['', 'AABI', 'AABI', 'AABI', 'BI', 'AMBI', '邻苯二腈', '邻苯二腈', '邻苯二腈'],
    headerLabels: { b: 'AX0900', c: 'AX0903', d: 'MAX0900', e: 'AXH6401', f: 'MZ90330', g: 'MZ30012', h: 'MZ30010', i: '合计' },
    rows: [
      { id: 'dyeUse', label: '染颜料使用量', b: '', c: '', d: '', e: '', f: '', g: '', h: '', i: '', manual: true },
      { id: 'aabiStock', label: '七彩库存', b: axStock, c: ax3Stock, d: '', e: biQicai, f: '', g: '', h: '', i: '', hl: { b: 1, c: 1, e: 1 }, sectionEnd: true,
        click: {
          b: { kind: 'stock', keys: ['AX0900'], title: 'AX0900 七彩库存库位' },
          c: { kind: 'stock', keys: ['AX0903'], title: 'AX0903 七彩库存库位' },
          e: { kind: 'stock', keys: ['AXH6401'], title: 'AXH6401 七彩库存库位', hydro: false }
        } },
      { id: 'spacer1', spacer: true },
      { id: 'hydroPlan', label: '加氢计划产量', b: slash, c: slash,
        d: plans.hydroAabi != null ? plans.hydroAabi : '',
        e: plans.hydroBi != null ? plans.hydroBi : '',
        f: plans.hydroAmbi != null ? plans.hydroAmbi : '',
        g: slash, h: slash, i: slash,
        hint: hydroAmbiHint ? { f: hydroAmbiHint } : {} },
      { id: 'hydroIn', label: '加氢生产量', sub: monthLabel + '累计入库', b: slash, c: slash, d: kiMaybeQty(inn.MAX0900), e: kiMaybeQty(inn.AXH6401), f: kiMaybeQty(inn.MZ90330), g: slash, h: slash, i: slash,
        click: {
          d: { kind: 'inbound', keys: ['MAX0900'], title: 'MAX0900 加氢入库库位' },
          e: { kind: 'inbound', keys: ['AXH6401'], title: 'AXH6401 加氢入库库位' },
          f: { kind: 'inbound', keys: ['MZ90330'], title: 'MZ90330 加氢入库库位' }
        } },
      { id: 'hydroStock', label: '加氢库存', b: slash, c: slash, d: maxStock, e: biHydro, f: ambiStock, g: slash, h: slash, i: slash,
        click: {
          d: { kind: 'stock', keys: ['MAX0900'], title: 'MAX0900 加氢库存库位' },
          e: { kind: 'stock', keys: ['AXH6401'], title: 'AXH6401 加氢库存库位', hydro: true },
          f: { kind: 'stock', keys: ['MZ90330'], title: 'MZ90330 加氢库存库位' }
        } },
      { id: 'ammoPlan', label: '氨氧化计划产量', b: slash, c: slash, d: slash, e: slash, f: slash,
        g: plans.phthal12 != null ? plans.phthal12 : '',
        h: plans.phthal10 != null ? plans.phthal10 : '',
        i: plans.phthal != null ? plans.phthal : (plans.phthal12 != null || plans.phthal10 != null ? kiTon((plans.phthal12 || 0) + (plans.phthal10 || 0)) : '') },
      { id: 'ammoIn', label: '氨氧化生产量', sub: monthLabel + '累计入库', b: slash, c: slash, d: slash, e: slash, f: slash, g: p12In, h: p10In, i: kiPairSum(p12In, p10In),
        click: {
          g: { kind: 'inbound', keys: ['MZ30012'], title: 'MZ30012 氨氧化入库库位' },
          h: { kind: 'inbound', keys: ['MZ30010'], title: 'MZ30010 氨氧化入库库位' },
          i: { kind: 'inbound', keys: ['MZ30012', 'MZ30010'], title: '邻苯二腈氨氧化入库库位' }
        } },
      { id: 'ammoStock', label: '氨氧化库存', b: slash, c: slash, d: slash, e: slash, f: slash, g: p12Stock, h: p10Stock, i: kiPairSum(p12Stock, p10Stock), sectionEnd: true,
        click: {
          g: { kind: 'stock', keys: ['MZ30012'], title: 'MZ30012 氨氧化库存库位' },
          h: { kind: 'stock', keys: ['MZ30010'], title: 'MZ30010 氨氧化库存库位' },
          i: { kind: 'stock', keys: ['MZ30012', 'MZ30010'], title: '邻苯二腈氨氧化库存库位' }
        } },
      { id: 'spacer2', spacer: true },
      { id: 'tzPlan', label: '天正计划产量', b: '', c: '', d: slash, e: '', f: '', g: '', h: '', i: '', manual: true },
      { id: 'tianzheng', label: '天正生产量', sub: '库存量', b: kiItemTzStock(ax), c: kiItemTzStock(ax3), d: slash, e: biTz, f: '', g: '', h: '', i: '', hl: { b: 1, c: 1, e: 1 }, sectionEnd: true,
        click: {
          b: { kind: 'tianzheng', keys: ['AX0900'], title: 'AX0900 天正库位' },
          c: { kind: 'tianzheng', keys: ['AX0903'], title: 'AX0903 天正库位' },
          e: { kind: 'tianzheng', keys: ['AXH6401'], title: 'AXH6401 天正库位' }
        } },
      { id: 'spacer3', spacer: true },
      { id: 'xinliStock', label: '新利库存量', b: xinli, c: '', d: '', e: '', f: '', g: '', h: '', i: '', hl: { b: 1 }, sectionEnd: true,
        click: { b: { kind: 'xinli', keys: ['AX0900', 'AX0903', 'AXH6401', 'MAX0900'], title: '新利库存库位' } } }
    ],
    cards: [
      {
        id: 'aabi', tone: 'blue', badge: 'AABI',
        title: 'AABI 干品 AX0900', stock: axStock, unit: '七彩主库',
        segments: [
          { label: 'AX0900 七彩', value: axStock, color: '#1F4E79' },
          { label: 'AX0903 七彩', value: ax3Stock, color: '#4F6EF7' },
          { label: '新利', value: xinli, color: '#8B5CF6' },
          { label: '天正', value: tzAabi, color: '#0D9488' }
        ],
        notes: ['AX0900 主显示为七彩干品库存', '含 AX0903、新利、天正全链路']
      },
      {
        id: 'bi', tone: 'indigo', badge: 'BI',
        title: 'BI AXH6401', stock: biHydro, unit: '加氢',
        segments: [
          { label: '加氢库存', value: biHydro, color: '#4338CA' },
          { label: '七彩', value: biQicai, color: '#818CF8' },
          { label: monthLabel + '入库', value: inn.AXH6401, color: '#A5B4FC' }
        ],
        notes: ['库位描述含「加氢」计入加氢库存', '物料 2200000040520']
      },
      {
        id: 'max', tone: 'teal', badge: '潮品',
        title: 'MAX0900 潮品', stock: maxStock, unit: '加氢',
        segments: [
          { label: '加氢库存', value: maxStock, color: '#0D9488' },
          { label: monthLabel + '入库', value: inn.MAX0900, color: '#5EEAD4' }
        ],
        notes: [monthLabel + '加氢累计入库 ' + kiTxt(inn.MAX0900) + ' t']
      },
      {
        id: 'ambi', tone: 'green', badge: 'AMBI',
        title: 'AMBI MZ90330', stock: ambiStock, unit: '加氢',
        segments: [
          { label: '加氢库存', value: ambiStock, color: '#059669' },
          { label: monthLabel + '入库', value: inn.MZ90330, color: '#6EE7B7' }
        ],
        notes: [monthLabel + '加氢累计入库 ' + kiTxt(inn.MZ90330) + ' t']
      },
      {
        id: 'phthal', tone: 'amber', badge: '邻苯',
        title: '邻苯 MZ30012/10', stock: kiTon((p12Stock || 0) + (p10Stock || 0)), unit: '氨氧化',
        segments: [
          { label: 'MZ30012', value: p12Stock, color: '#D97706' },
          { label: 'MZ30010', value: p10Stock, color: '#FBBF24' }
        ],
        notes: ['12型 ' + kiTxt(p12Stock) + ' t · 10型 ' + kiTxt(p10Stock) + ' t']
      }
    ]
  };
}
function kiCardBarHtml(segments) {
  var segs = (segments || []).filter(function (s) { return (Number(s.value) || 0) > 0; });
  var total = segs.reduce(function (s, x) { return s + (Number(x.value) || 0); }, 0);
  if (!total) return '<div class="ki-card-bar ki-card-bar-empty"><span>暂无构成数据</span></div>';
  var h = '<div class="ki-card-bar">';
  segs.forEach(function (s) {
    var pct = Math.max(4, Math.round((Number(s.value) || 0) / total * 100));
    h += '<i style="width:' + pct + '%;background:' + (s.color || '#94A3B8') + '" title="' + escapeHtml(s.label) + ' ' + kiTxt(s.value) + ' t"></i>';
  });
  h += '</div><div class="ki-card-legend">';
  segs.forEach(function (s) {
    h += '<span><i style="background:' + (s.color || '#94A3B8') + '"></i>' + escapeHtml(s.label) + ' <b>' + kiTxt(s.value) + '</b></span>';
  });
  h += '</div>';
  return h;
}
function renderKiSheetTable(model, month) {
  var h = '';
  h += '<div class="ki-sheet-title">染颜料关键中间体</div>';
  h += '<div class="ki-sheet-month">' + month + '月</div>';
  h += '<div class="table-wrap pack-drawer-table-wrap ki-table-wrap"><table class="ki-table" onclick="handleKiClick(event)"><thead>';
  h += '<tr class="ki-colhead"><th></th><th colspan="3">AABI</th><th>BI</th><th>AMBI</th><th colspan="3">邻苯二腈</th></tr>';
  h += '<tr class="ki-subhead"><th></th><th>AX0900</th><th>AX0903</th><th>MAX0900</th><th>AXH6401</th><th>MZ90330</th><th>MZ30012</th><th>MZ30010</th><th class="ki-sum">合计</th></tr>';
  h += '</thead><tbody>';
  model.rows.forEach(function (r) {
    if (r.spacer) {
      h += '<tr class="ki-spacer"><td colspan="' + KI_TABLE_COLSPAN + '"></td></tr>';
      return;
    }
    var hl = r.hl || {};
    var click = r.click || {};
    var hint = r.hint || {};
    h += '<tr class="' + (r.manual ? 'ki-manual' : '') + (r.sectionEnd ? ' ki-section-end' : '') + '">';
    h += '<td class="ki-label">' + escapeHtml(r.label);
    if (r.sub) h += '<div class="ki-sub">' + escapeHtml(r.sub) + '</div>';
    h += '</td>';
    KI_TABLE_COLS.forEach(function (col) {
      var spec = click[col];
      var can = !!(spec && kiHasValue(r[col]));
      var cls = 'num' + (col === 'i' ? ' ki-sum' : '') + (can ? ' ki-cell-hit' : '');
      h += '<td class="' + cls + '"' + (can ? kiClickAttr(spec) : '') + '>' + kiCellHtml(r[col], hl[col], can, hint[col]) + '</td>';
    });
    h += '</tr>';
  });
  h += '</tbody></table></div>';
  h += '<div class="ki-note">加氢 / 氨氧化生产量为当月累计入库；天正生产量取外厂库存。表内库存不含 6 开头车间库位（点格子可看含车间明细）。</div>';
  return h;
}
function kiCellHtml(v, highlight, clickable, hint) {
  var inner;
  if (v === '' || v == null) inner = '<span class="ki-empty">—</span>';
  else if (v === '\\') inner = '<span class="ki-na">\\</span>';
  else if (typeof v === 'string' && v.indexOf('+') >= 0) inner = escapeHtml(v);
  else if (typeof v === 'number') inner = kiTxt(v);
  else inner = escapeHtml(String(v));
  if (highlight) inner = '<span class="ki-hl">' + inner + '</span>';
  if (clickable) inner = '<span class="ki-hit">' + inner + '</span>';
  if (hint) inner += '<div class="ki-hint">' + escapeHtml(hint) + '</div>';
  return inner;
}
function kiClickAttr(spec) {
  if (!spec) return '';
  return ' data-ki="' + escapeHtml(JSON.stringify(spec)).replace(/"/g, '&quot;') + '"';
}
function kiHasValue(v) {
  if (v === '' || v == null || v === '\\' || v === '—') return false;
  if (typeof v === 'number') return true;
  return String(v).replace(/[\\—\s]/g, '') !== '';
}
function toggleKiTable() {
  kiTableExpanded = !kiTableExpanded;
  var wrap = document.getElementById('kiSheetWrap');
  var row = document.getElementById('kiCardsSheetRow');
  var btn = document.getElementById('kiToggleTableBtn');
  if (wrap) wrap.style.display = kiTableExpanded ? 'flex' : 'none';
  if (row) row.classList.toggle('ki-sheet-open', kiTableExpanded);
  if (btn) btn.textContent = kiTableExpanded ? '收起填报表' : '展开填报表';
}
function renderKeyIntermediatesBlock(month) {
  month = month || kiMonthNum();
  var model = buildKeyInterTableModel(month);
  var h = '';
  h += '<div class="ki-block">';
  h += '<div class="ki-head">';
  h += '<div><h3>染颜料关键中间体</h3><p>AABI / BI / AMBI / 邻苯二腈 · 点卡片看构成柱状图与库位 · 展开填报表在卡片旁</p></div>';
  h += '<div class="ki-head-actions">';
  h += '<button type="button" class="btn btn-sm" id="kiToggleTableBtn" onclick="toggleKiTable()">' + (kiTableExpanded ? '收起填报表' : '展开填报表') + '</button>';
  h += '<button type="button" class="btn btn-primary btn-sm" onclick="exportKeyIntermediatesTable()">导出填报表</button>';
  h += '</div></div>';
  if (!model.data.loaded) {
    h += '<div class="alert-box"><h4 style="color:var(--warning)">暂无染颜料关键中间体日导数据</h4><p style="font-size:12px;color:var(--text-dim)">请运行 scripts\\一键导出SAP数据.bat，完成后刷新浏览器即可（会自动生成 data.js）。</p></div>';
    h += '</div>';
    return h;
  }
  h += renderKiAabiGapDashboard();
  h += '<div id="kiCardsSheetRow" class="ki-cards-sheet-row' + (kiTableExpanded ? ' ki-sheet-open' : '') + '">';
  h += '<div class="ki-cards-col">';
  h += '<div class="ki-cards-grid" onclick="handleKiClick(event)">';
  model.cards.forEach(function (c) {
    h += '<div class="inv-card ki-card ki-card-tone-' + escapeHtml(c.tone || 'blue') + '" data-ki-card="' + escapeHtml(c.id) + '" role="button" tabindex="0">';
    h += '<div class="ki-card-top"><span class="ki-card-badge">' + escapeHtml(c.badge || '') + '</span><span class="ki-card-unit">' + escapeHtml(c.unit || '') + '</span></div>';
    h += '<div class="inv-name">' + escapeHtml(c.title) + '</div>';
    h += '<div class="inv-stock">' + kiTxt(c.stock) + '<span class="ki-card-u"> 吨</span></div>';
    h += kiCardBarHtml(c.segments);
    if (c.notes && c.notes.length) {
      h += '<div class="inv-sub">' + escapeHtml(c.notes.join(' · ')) + '</div>';
    }
    h += '<div class="ki-card-foot">点击查看构成与库位 ›</div></div>';
  });
  h += '</div>';
  h += '<div class="chart-box ki-chart-box"><h3>库存走势</h3><p class="ki-chart-hint" id="kiChartHint">AX0900 / AX0903 来自 AABI 日导（含历史）；AXH6401 自统一导出起；MZ90330 与邻苯来自 ZHONGJT（Z300）近10次快照</p><div class="chart-wrap"><canvas id="chartKiStock"></canvas></div></div>';
  h += '</div>';
  h += '<div id="kiSheetWrap" class="table-box ki-sheet ki-sheet-col" style="display:' + (kiTableExpanded ? 'flex' : 'none') + '">';
  h += renderKiSheetTable(model, month);
  h += '</div></div></div>';
  return h;
}
function kiMergeLocs(lists) {
  var map = {};
  (lists || []).forEach(function (arr) {
    (arr || []).forEach(function (p) {
      var pk = String((p && p.plant) || '-') + '/' + String((p && p.loc) || '-');
      if (!map[pk]) map[pk] = { plant: p.plant || '', loc: p.loc || '', locDesc: p.locDesc || '', stock: 0, avail: 0, key: p.key || '' };
      map[pk].stock += Number(p.stock) || 0;
      map[pk].avail += Number(p.avail) || 0;
      if (p.locDesc && !map[pk].locDesc) map[pk].locDesc = p.locDesc;
    });
  });
  return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return (b.stock || 0) - (a.stock || 0); });
}
function kiLocsForSpec(spec) {
  var data = getKeyIntermediates() || {};
  var month = kiMonthNum();
  var lists = [];
  (spec.keys || []).forEach(function (key) {
    var item = kiItem(data, key);
    if (spec.kind === 'tianzheng') lists.push(item.tianzhengPlants || []);
    else if (spec.kind === 'xinli') lists.push((item.plants || []).filter(function (p) { return p.xinli; }));
    else if (spec.kind === 'inbound') {
      var bag = ((data.inboundLocs || {})[month] || (data.inboundLocs || {})[String(month)] || {})[key] || [];
      lists.push(bag);
    } else {
      var plants = (item.plants || []).filter(function (p) { return !p.xinli; });
      if (spec.hydro === true) plants = plants.filter(kiIsHydroLoc);
      else if (spec.hydro === false) plants = plants.filter(function (p) { return !kiIsHydroLoc(p); });
      lists.push(plants);
    }
  });
  return kiMergeLocs(lists);
}
function handleKiClick(ev) {
  var el = ev.target;
  while (el && el !== ev.currentTarget) {
    if (el.getAttribute && el.getAttribute('data-ki-card')) {
      openKiCardDrawer(el.getAttribute('data-ki-card'));
      return;
    }
    if (el.getAttribute && el.getAttribute('data-ki')) break;
    el = el.parentNode;
  }
  if (!el || !el.getAttribute) return;
  var raw = el.getAttribute('data-ki');
  if (!raw) return;
  var spec;
  try { spec = JSON.parse(raw); } catch (e) { return; }
  openKiLocDrawer(spec);
}
function kiFindCard(cardId) {
  var cards = buildKeyInterTableModel(kiMonthNum()).cards || [];
  for (var i = 0; i < cards.length; i++) {
    if (cards[i].id === cardId) return cards[i];
  }
  return null;
}
function kiCardLocSpecs(cardId) {
  var specs = {
    aabi: [
      { kind: 'stock', keys: ['AX0900'], title: 'AX0900 七彩', label: 'AX0900 七彩库存' },
      { kind: 'stock', keys: ['AX0903'], title: 'AX0903 七彩', label: 'AX0903 七彩库存' },
      { kind: 'xinli', keys: ['AX0900', 'AX0903', 'AXH6401', 'MAX0900'], title: '新利', label: '新利库存' },
      { kind: 'tianzheng', keys: ['AX0900', 'AX0903'], title: '天正', label: '天正库存' }
    ],
    bi: [
      { kind: 'stock', keys: ['AXH6401'], title: 'AXH6401 加氢', label: 'BI 加氢库存', hydro: true },
      { kind: 'stock', keys: ['AXH6401'], title: 'AXH6401 七彩', label: 'BI 七彩库存', hydro: false },
      { kind: 'tianzheng', keys: ['AXH6401'], title: 'AXH6401 天正', label: 'BI 天正库存' },
      { kind: 'xinli', keys: ['AXH6401'], title: 'AXH6401 新利', label: 'BI 新利库存' }
    ],
    max: [{ kind: 'stock', keys: ['MAX0900'], title: 'MAX0900', label: '加氢库存' }],
    ambi: [{ kind: 'stock', keys: ['MZ90330'], title: 'MZ90330', label: '加氢库存' }],
    phthal: [
      { kind: 'stock', keys: ['MZ30012'], title: 'MZ30012', label: '氨氧化库存 12' },
      { kind: 'stock', keys: ['MZ30010'], title: 'MZ30010', label: '氨氧化库存 10' }
    ]
  };
  return specs[cardId] || [];
}
function paintKiDrawerBarChart(segments) {
  if (typeof destroyDrawerCharts === 'function') destroyDrawerCharts();
  var canvas = document.getElementById('kiDrawerChart');
  if (!canvas || typeof Chart === 'undefined') return;
  var segs = (segments || []).filter(function (s) { return (Number(s.value) || 0) > 0; });
  if (!segs.length) return;
  var tick = '#6B7280';
  window._kiDrawerChart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: segs.map(function (s) { return s.label; }),
      datasets: [{ label: '吨', data: segs.map(function (s) { return s.value; }), backgroundColor: segs.map(function (s) { return s.color || '#94A3B8'; }), borderRadius: 6 }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { beginAtZero: true, ticks: { color: tick }, grid: { color: 'rgba(127,157,185,.2)' }, title: { display: true, text: '吨', color: tick } },
        y: { ticks: { color: tick, font: { size: 11 } }, grid: { display: false } }
      }
    }
  });
}
function openKiCardDrawer(cardId) {
  if (typeof openDrawer !== 'function') return;
  var card = kiFindCard(cardId);
  if (!card) return;
  var segs = (card.segments || []).filter(function (s) { return (Number(s.value) || 0) > 0; });
  var total = segs.reduce(function (s, x) { return s + (Number(x.value) || 0); }, 0);
  var h = '';
  h += '<div class="ki-drawer-head ki-drawer-tone-' + escapeHtml(card.tone || 'blue') + '">';
  h += '<div class="ki-drawer-badge">' + escapeHtml(card.badge || '') + '</div>';
  h += '<h4>' + escapeHtml(card.title) + '</h4>';
  h += '<p>合计 <strong>' + kiTxt(total) + '</strong> 吨 · 主库显示 ' + kiTxt(card.stock) + ' 吨</p></div>';
  h += '<div class="ki-drawer-chart-wrap"><canvas id="kiDrawerChart" height="180"></canvas></div>';
  h += '<div class="ki-drawer-seg-grid">';
  segs.forEach(function (s) {
    var share = total ? kiTon((Number(s.value) || 0) / total * 100) : 0;
    h += '<div class="ki-drawer-seg"><i style="background:' + (s.color || '#94A3B8') + '"></i><div><span>' + escapeHtml(s.label) + '</span><strong>' + kiTxt(s.value) + ' t</strong><em>' + share.toFixed(1) + '%</em></div></div>';
  });
  h += '</div>';
  var locSpecs = kiCardLocSpecs(cardId);
  if (locSpecs.length) {
    h += '<h5 class="ki-drawer-subtitle">库位明细</h5>';
    locSpecs.forEach(function (spec) {
      var rows = kiLocsForSpec(spec);
      var sub = kiStatLocStock(rows);
      var ws = kiWorkshopLocStock(rows);
      h += '<div class="ki-drawer-loc-block">';
      h += '<div class="ki-drawer-loc-head"><span>' + escapeHtml(spec.label) + '</span><strong>' + kiTxt(sub) + ' t</strong>';
      if (ws > 0) h += '<em class="ki-loc-ws-note">含车间 ' + kiTxt(ws) + ' t</em>';
      h += '</div>';
      if (!rows.length) {
        h += '<p class="om-muted" style="font-size:11px;padding:4px 0">暂无库位</p>';
      } else {
        h += '<div class="table-wrap pack-drawer-table-wrap"><table class="pack-drawer-table ki-drawer-loc-table"><thead><tr><th>工厂</th><th>库位</th><th>库位描述</th><th class="num">吨</th></tr></thead><tbody>';
        rows.slice(0, 8).forEach(function (r) {
          var wsRow = kiIsWorkshopLoc(r.loc) || r.workshop;
          h += '<tr' + (wsRow ? ' class="ki-loc-workshop"' : '') + '><td>' + escapeHtml(String(r.plant || '')) + '</td><td>' + escapeHtml(String(r.loc || '')) + '</td>';
          h += '<td>' + escapeHtml(String(r.locDesc || '—')) + (wsRow ? ' <span class="ki-loc-tag">车间</span>' : '') + '</td>';
          h += '<td class="num">' + kiTxt(r.stock) + '</td></tr>';
        });
        if (rows.length > 8) h += '<tr><td colspan="4" class="om-muted">… 共 ' + rows.length + ' 个库位</td></tr>';
        h += '</tbody></table></div>';
      }
      h += '</div>';
    });
  }
  if (card.notes && card.notes.length) {
    h += '<div class="ki-drawer-notes">' + card.notes.map(function (n) { return '<p>· ' + escapeHtml(n) + '</p>'; }).join('') + '</div>';
  }
  openDrawer(card.title, h);
  setTimeout(function () { paintKiDrawerBarChart(segs); }, 80);
}
function openKiLocDrawer(spec) {
  if (typeof openDrawer !== 'function') return;
  var rows = kiLocsForSpec(spec);
  var total = kiStatLocStock(rows);
  var workshop = kiWorkshopLocStock(rows);
  var h = '';
  h += '<div class="alert-box" style="margin-bottom:12px"><h4 style="color:var(--primary)">' + escapeHtml(spec.title || '库位构成') + '</h4>';
  h += '<p style="font-size:12px;color:var(--text-dim)">统计合计 ' + kiTxt(total) + ' 吨 · ' + rows.length + ' 个库位';
  if (workshop > 0) h += '（含 ' + kiTxt(workshop) + ' 吨车间库位，不计入表内）';
  h += '</p></div>';
  if (!rows.length) {
    h += '<p style="font-size:12px;color:var(--text-dim);padding:8px">没有库位明细。</p>';
    openDrawer(spec.title || '库位构成', h);
    return;
  }
  h += '<div class="table-wrap pack-drawer-table-wrap"><table class="pack-drawer-table"><thead><tr>';
  h += '<th>工厂</th><th>库位</th><th>库位描述</th><th class="num">数量(吨)</th><th class="num">可用(吨)</th><th class="num">占比</th></tr></thead><tbody>';
  rows.forEach(function (r) {
    var wsRow = kiIsWorkshopLoc(r.loc) || r.workshop;
    var shareBase = total > 0 ? total : (total + workshop);
    var share = shareBase ? Math.round(10000 * (r.stock || 0) / shareBase) / 100 : 0;
    h += '<tr' + (wsRow ? ' class="ki-loc-workshop"' : '') + '><td>' + escapeHtml(String(r.plant || '')) + '</td><td>' + escapeHtml(String(r.loc || '')) + '</td>';
    h += '<td>' + escapeHtml(String(r.locDesc || '')) + (wsRow ? ' <span class="ki-loc-tag">车间</span>' : '') + '</td>';
    h += '<td class="num">' + kiTxt(r.stock) + '</td><td class="num">' + kiTxt(r.avail) + '</td>';
    h += '<td class="num">' + (wsRow ? '—' : share.toFixed(1) + '%') + '</td></tr>';
  });
  h += '</tbody></table></div>';
  openDrawer(spec.title || '库位构成', h);
}
function paintKiAabiGapChart() {
  var canvas = document.getElementById('chartKiAabiGap');
  if (!canvas || typeof createChart !== 'function' || typeof Chart === 'undefined') return;
  var gap = getKiAabiGap();
  if (!gap || !(gap.balance && gap.balance.monthly && gap.balance.monthly.length)) return;
  var rows = gap.balance.monthly;
  var labels = rows.map(function (r) { return r.month + '月'; });
  var tick = '#6B7280';
  var grid = 'rgba(127,157,185,.25)';
  createChart('kiAabiGap', 'chartKiAabiGap', function (c) {
    return new Chart(c, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          { label: '需求', data: rows.map(function (r) { return r.demand; }), backgroundColor: 'rgba(79,110,247,.55)', borderRadius: 4 },
          { label: '排产(天正+加氢)', data: rows.map(function (r) { return r.supply; }), backgroundColor: 'rgba(13,148,136,.55)', borderRadius: 4 },
          { label: '月缺口(负=缺)', data: rows.map(function (r) { return r.gap; }), type: 'line', borderColor: '#EF4444', backgroundColor: 'rgba(239,68,68,.12)', tension: 0.25, fill: false, pointRadius: 4, borderWidth: 2 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { color: tick, font: { size: 11 } } } },
        scales: {
          x: { ticks: { color: tick, font: { size: 10 } }, grid: { color: grid } },
          y: { ticks: { color: tick }, grid: { color: grid }, title: { display: true, text: '吨', color: tick } }
        }
      }
    });
  });
}
function paintKeyInterChart() {
  var canvas = document.getElementById('chartKiStock');
  if (!canvas || typeof createChart !== 'function' || typeof Chart === 'undefined') return;
  var data = getKeyIntermediates() || {};
  var hist = (data.history || []).slice();
  if (!hist.length) {
    var cur = data.table || {};
    hist = [{
      date: '当前',
      AX0900: cur.aabiStockAx0900,
      AX0903: cur.aabiStockAx0903,
      AXH6401: cur.biStockAxh6401,
      MZ90330: cur.ambiStock,
      phthal: kiTon((cur.phthalStockMz30012 || 0) + (cur.phthalStockMz30010 || 0))
    }];
  }
  // AABI 日导：AX0900/AX0903 有历史 Z100；AXH6401 仅统一 AABI_ 起才有。
  // 有 ≥2 个干品快照时，横轴缩到首个 AX0900/AX0903 日之后。
  var firstAabi = -1;
  var aabiDays = 0;
  var biDays = 0;
  hist.forEach(function (p, i) {
    if (p.AX0900 != null || p.AX0903 != null) {
      if (firstAabi < 0) firstAabi = i;
      aabiDays += 1;
    }
    if (p.AXH6401 != null) biDays += 1;
  });
  var hint = document.getElementById('kiChartHint');
  if (aabiDays >= 2 && firstAabi > 0) {
    hist = hist.slice(firstAabi);
    if (hint) {
      hint.textContent = '横轴已缩到 AABI 日导区间（' + hist[0].date + '～' + hist[hist.length - 1].date + '）。AX0900/AX0903=历史AABI；AXH6401 自统一日导起；MZ90330/邻苯=ZHONGJT。';
    }
  } else if (aabiDays === 1 && hint) {
    hint.textContent = 'AX0900/AX0903 目前只有 1 天快照；AXH6401 为新增料。MZ90330/邻苯仍按 ZHONGJT 近10次。';
  } else if (hint) {
    hint.textContent = 'AX0900 / AX0903 来自 AABI 日导（含历史 Z100）；AXH6401 自统一导出起；MZ90330 与邻苯来自 ZHONGJT（Z300）近10次快照'
      + (biDays <= 1 ? '。BI 仅 ' + biDays + ' 天点位属正常' : '');
  }
  function kiNumOrNull(v) {
    if (v == null || v === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  var labels = hist.map(function (p) { return p.date; });
  var tick = '#6B7280';
  var grid = 'rgba(127,157,185,.25)';
  var lineOpt = { fill: false, tension: 0.25, spanGaps: true, pointRadius: 4, pointHoverRadius: 6, borderWidth: 2.5 };
  createChart('kiStock', 'chartKiStock', function (c) {
    return new Chart(c, {
      type: 'line',
      data: {
        labels: labels,
        datasets: [
          Object.assign({ label: 'AX0900', data: hist.map(function (p) { return kiNumOrNull(p.AX0900); }), borderColor: '#1F4E79', backgroundColor: 'rgba(31,78,121,.12)' }, lineOpt),
          Object.assign({ label: 'AX0903', data: hist.map(function (p) { return kiNumOrNull(p.AX0903); }), borderColor: '#4F6EF7', backgroundColor: 'rgba(79,110,247,.12)' }, lineOpt),
          Object.assign({ label: 'AXH6401', data: hist.map(function (p) { return kiNumOrNull(p.AXH6401); }), borderColor: '#4338CA', backgroundColor: 'rgba(67,56,202,.12)' }, lineOpt),
          Object.assign({ label: 'MZ90330', data: hist.map(function (p) { return kiNumOrNull(p.MZ90330); }), borderColor: '#0D9488', backgroundColor: 'rgba(13,148,136,.12)' }, lineOpt),
          Object.assign({ label: '邻苯12/10', data: hist.map(function (p) { return kiNumOrNull(p.phthal); }), borderColor: '#D97706', backgroundColor: 'rgba(217,119,6,.12)' }, lineOpt)
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { color: tick, font: { size: 11 } } } },
        scales: {
          x: { ticks: { color: tick, font: { size: 10 } }, grid: { color: grid } },
          y: { beginAtZero: false, ticks: { color: tick }, grid: { color: grid }, title: { display: true, text: '吨', color: tick } }
        }
      }
    });
  });
}
function kiExportCell(v, hint) {
  var text;
  if (v === '' || v == null) text = '';
  else if (v === '\\') text = '\\';
  else if (typeof v === 'number') text = String(kiTon(v));
  else text = String(v);
  if (hint) text = (text ? text : '') + '（' + hint + '）';
  return text;
}
function kiDownloadBlob(filename, blob) {
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(function () {
    URL.revokeObjectURL(url);
    a.remove();
  }, 500);
}
/** 导出：Excel 可打开的 HTML 工作表，版式对齐本地填报表 */
function exportKeyIntermediatesTable() {
  var month = kiMonthNum();
  var model = buildKeyInterTableModel(month);
  var rowsHtml = '';
  function td(v, cls) {
    return '<td class="' + (cls || '') + '">' + (v === '' || v == null ? '&nbsp;' : escapeHtml(String(v))) + '</td>';
  }
  model.rows.forEach(function (r) {
    if (r.spacer) {
      rowsHtml += '<tr class="spacer"><td colspan="' + KI_TABLE_COLSPAN + '">&nbsp;</td></tr>';
      return;
    }
    var end = r.sectionEnd ? ' section-end' : '';
    var hint = r.hint || {};
    var label = r.label + (r.sub ? '（' + r.sub + '）' : '');
    rowsHtml += '<tr class="data' + end + '">';
    rowsHtml += td(label, 'label');
    KI_TABLE_COLS.forEach(function (col) {
      rowsHtml += td(kiExportCell(r[col], hint[col]), col === 'i' ? 'num sum' : 'num');
    });
    rowsHtml += '</tr>';
  });
  var html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">'
    + '<head><meta charset="UTF-8">'
    + '<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet>'
    + '<x:Name>染颜料关键中间体-' + month + '月</x:Name>'
    + '<x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>'
    + '</x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->'
    + '<style>'
    + 'table{border-collapse:collapse;table-layout:fixed;font-family:"微软雅黑","Microsoft YaHei",sans-serif;font-size:11pt;}'
    + 'col.c1{width:150pt}col.c2{width:60pt}col.c3{width:60pt}col.c4{width:66pt}col.c5{width:66pt}col.c6{width:72pt}col.c7{width:66pt}col.c8{width:66pt}col.c9{width:66pt}'
    + 'td,th{border:0.5pt solid #7F9DB9;padding:4pt 6pt;vertical-align:middle;}'
    + '.title{font-size:16pt;font-weight:bold;color:#1F4E79;background:#E8F0F8;text-align:center;height:32pt;}'
    + '.month{font-size:12pt;font-weight:bold;color:#1F4E79;background:#D6E4F0;text-align:center;height:22pt;}'
    + '.colhead{background:#1F4E79;color:#FFFFFF;font-weight:bold;text-align:center;height:24pt;}'
    + '.subhead{background:#2E5A8C;color:#FFFFFF;font-weight:bold;text-align:center;height:20pt;}'
    + '.label{background:#F4F7FA;color:#1A1A1A;text-align:left;}'
    + '.num{background:#FFFFFF;text-align:center;mso-number-format:"0.00";}'
    + '.sum{background:#F4F7FA;font-weight:bold;}'
    + '.spacer td{border:none;height:10pt;background:#FFFFFF;}'
    + '.section-end td{border-bottom:1.5pt solid #1F4E79;}'
    + '</style></head><body>'
    + '<table>'
    + '<col class="c1"/><col class="c2"/><col class="c3"/><col class="c4"/><col class="c5"/><col class="c6"/><col class="c7"/><col class="c8"/><col class="c9"/>'
    + '<tr><td class="title" colspan="' + KI_TABLE_COLSPAN + '">染颜料关键中间体</td></tr>'
    + '<tr><td class="month" colspan="' + KI_TABLE_COLSPAN + '">' + month + '月</td></tr>'
    + '<tr class="colhead"><td>&nbsp;</td><td colspan="3">AABI</td><td>BI</td><td>AMBI</td><td colspan="3">邻苯二腈</td></tr>'
    + '<tr class="subhead"><td>&nbsp;</td><td>AX0900</td><td>AX0903</td><td>MAX0900</td><td>AXH6401</td><td>MZ90330</td><td>MZ30012</td><td>MZ30010</td><td>合计</td></tr>'
    + rowsHtml
    + '</table></body></html>';
  var blob = new Blob(['\ufeff' + html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  kiDownloadBlob('染颜料关键中间体_' + month + '月.xls', blob);
}
