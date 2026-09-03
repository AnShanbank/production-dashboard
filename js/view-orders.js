// ============================================================
// 订单管理 — 三级入口壳（真实数据，无 Demo）
// L1 订单管理 → L2 销售订单 / 船样管理 / 交货品质 / 数据工具
//            → L3 总览 / 趋势分析 / 异常预警 / 明细列表 / 详情追踪
//
// 版本口径（避免「经典/最新/老版」混称）：
//   · 正式版 = 本壳 + ship-db 区块（默认）
//   · Excel 船样原版 = store.shipSample 产品聚合页（仅保留入口）
// 总览 Tab 使用仪表盘布局（参考企业订单看板）；明细/预警等 Tab 仍复用 ship-db section。
// ============================================================

var ORDERS_MODULES = [
  { key: 'sales', label: '销售订单', hint: '发货状态 · OTD · 客户/产品', icon: 'so' },
  { key: 'ship', label: '船样管理', hint: '数量对照 · 超周期', icon: 'ship' },
  { key: 'quality', label: '交货品质', hint: '测色 · 特殊需求', icon: 'qc' },
  { key: 'tools', label: '数据工具', hint: '快照导入 · 同步', icon: 'tool' }
];

var ORDERS_TABS = [
  { key: 'overview', label: '总览' },
  { key: 'trend', label: '趋势分析' },
  { key: 'alerts', label: '异常预警' },
  { key: 'list', label: '明细列表' },
  { key: 'detail', label: '详情追踪' }
];

/** 模块 × Tab → 可见的 ship-db section；总览为空时由仪表盘接管 */
var ORDERS_TAB_SECTIONS = {
  sales: {
    overview: [],
    trend: ['sales_year'],
    alerts: ['sales'],
    list: ['sales', 'customer', 'product'],
    detail: ['timeline']
  },
  ship: {
    overview: [],
    trend: [],
    alerts: ['cycle', 'overdue'],
    list: ['shipqty', 'overdue'],
    detail: ['timeline']
  },
  quality: {
    overview: [],
    trend: [],
    alerts: ['prefs'],
    list: ['quality', 'prefs'],
    detail: []
  },
  tools: {
    overview: ['tools'],
    trend: ['tools'],
    alerts: ['tools'],
    list: ['tools'],
    detail: ['tools']
  }
};

var ORDERS_TAB_DEFERRED = {
  'ship|trend': '船样匹配周期趋势将在后续用 match_date 与快照序列接入。',
  'quality|trend': '品质异常率趋势将在后续基于 /api/ship/quality 真实行聚合后提供。',
  'quality|detail': '品质单条详情下钻将复用既有品质/偏好抽屉逻辑。',
  'sales|detail': '详情追踪复用「单订单全链条」；请输入销售单号查询（数据来自 /api/ship/timeline）。',
  'ship|detail': '详情追踪复用「单订单全链条」；请输入销售单号查询多次匹配与重匹配轨迹。'
};

var ordersState = {
  module: 'sales',
  tab: 'overview',
  /** false = 正式版；true = Excel 船样原版 */
  preferLegacyExcel: false
};

function ordersEscape(s) {
  return typeof escapeHtml === 'function' ? escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s);
}

function ordersFmtQty(v, digits) {
  if (typeof fmt === 'function') return fmt(v, digits == null ? 1 : digits);
  var n = Number(v) || 0;
  return n.toFixed(digits == null ? 1 : digits);
}

function normalizeOrdersModule(key) {
  var k = String(key || '').trim();
  if (k === 'track') return 'sales';
  if (k === 'overdue') return 'ship';
  if (k === 'sales' || k === 'ship' || k === 'quality' || k === 'tools') return k;
  return 'sales';
}

function normalizeOrdersTab(key) {
  var k = String(key || '').trim();
  for (var i = 0; i < ORDERS_TABS.length; i++) {
    if (ORDERS_TABS[i].key === k) return k;
  }
  return 'overview';
}

function getOrdersVisibleSections(moduleKey, tabKey) {
  var mod = normalizeOrdersModule(moduleKey || ordersState.module);
  var tab = normalizeOrdersTab(tabKey || ordersState.tab);
  var byMod = ORDERS_TAB_SECTIONS[mod] || ORDERS_TAB_SECTIONS.sales;
  var list = byMod[tab];
  if (!list) list = byMod.overview || [];
  return list.slice();
}

function getOrdersDeferredMessage(moduleKey, tabKey) {
  var mod = normalizeOrdersModule(moduleKey || ordersState.module);
  var tab = normalizeOrdersTab(tabKey || ordersState.tab);
  return ORDERS_TAB_DEFERRED[mod + '|' + tab] || '';
}

function isOrdersOverviewDashboard() {
  var mod = normalizeOrdersModule(ordersState.module);
  return normalizeOrdersTab(ordersState.tab) === 'overview' && mod !== 'tools';
}

function syncOrdersStateToShipDb() {
  if (typeof shipDbState === 'undefined') return;
  var mod = normalizeOrdersModule(ordersState.module);
  ordersState.module = mod;
  ordersState.tab = normalizeOrdersTab(ordersState.tab);
  shipDbState.workspace = mod;
  if (!shipDbState.openSections) shipDbState.openSections = {};
  var visible = getOrdersVisibleSections(mod, ordersState.tab);
  visible.forEach(function (key) {
    shipDbState.openSections[key] = true;
  });
  if (mod === 'quality') {
    if (!shipDbState.prefsLoaded && !shipDbState.prefsLoading && typeof loadShipDbCustomerPrefs === 'function') {
      loadShipDbCustomerPrefs(true);
    }
    if (!shipDbState.qualityLoaded && !shipDbState.qualityLoading && typeof loadShipDbQuality === 'function') {
      loadShipDbQuality(true);
    }
  }
  if (mod === 'sales' && (ordersState.tab === 'trend' || ordersState.tab === 'overview')) {
    if (typeof loadShipDbSalesYearSummary === 'function') {
      loadShipDbSalesYearSummary(false);
    }
  }
  if (mod === 'sales' && ordersState.tab === 'alerts') {
    if (!shipDbState.salesOrderFilter || shipDbState.salesOrderFilter === 'all') {
      shipDbState.salesOrderFilter = 'otd_overdue';
    }
  }
}

function setOrdersModule(key) {
  var next = normalizeOrdersModule(key);
  if (ordersState.module === next) return;
  ordersState.module = next;
  ordersState.tab = 'overview';
  if (typeof shipDbState !== 'undefined') {
    if (next === 'sales') shipDbState.salesOrderFilter = 'all';
  }
  try {
    var area = document.getElementById('contentArea');
    if (area) area.scrollTop = 0;
    if (typeof shipDbState !== 'undefined') shipDbState._contentScrollTop = 0;
  } catch (e) {}
  syncOrdersStateToShipDb();
  renderOrders();
}

function setOrdersTab(key) {
  var next = normalizeOrdersTab(key);
  if (ordersState.tab === next) return;
  var prev = ordersState.tab;
  ordersState.tab = next;
  if (typeof shipDbState !== 'undefined' && ordersState.module === 'sales') {
    if (next === 'alerts') {
      shipDbState.salesOrderFilter = 'otd_overdue';
    } else if (prev === 'alerts' && shipDbState.salesOrderFilter === 'otd_overdue') {
      shipDbState.salesOrderFilter = 'all';
    }
  }
  try {
    var area = document.getElementById('contentArea');
    if (area) area.scrollTop = 0;
    if (typeof shipDbState !== 'undefined') shipDbState._contentScrollTop = 0;
  } catch (e) {}
  syncOrdersStateToShipDb();
  renderOrders();
}

function ordersModuleIconSvg(kind) {
  var paths = {
    so: '<path d="M4 6h16v2H4V6zm0 5h12v2H4v-2zm0 5h16v2H4v-2z"/>',
    ship: '<path d="M3 17l2-7h14l2 7H3zm2 2h14v2H5v-2zM12 3l3 5H9l3-5z"/>',
    qc: '<path d="M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1 3-6z"/>',
    tool: '<path d="M14 3l7 7-3 1-2-2-4 4 2 2-1 3-7-7 3-1 2 2 4-4-2-2 1-3z"/>'
  };
  return '<svg class="om-mod-ico" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">' + (paths[kind] || paths.so) + '</svg>';
}

function buildOrdersModuleTabsHtml(meta) {
  meta = meta || {};
  var cur = normalizeOrdersModule(ordersState.module);
  var h = '<div class="om-module-tabs" role="tablist" aria-label="订单管理模块">';
  ORDERS_MODULES.forEach(function (m) {
    var active = cur === m.key;
    var badge = '';
    if (m.key === 'ship' && meta.shipBadge) {
      badge = '<span class="om-badge om-badge-danger">' + ordersEscape(meta.shipBadge) + '</span>';
    } else if (m.key === 'sales' && meta.salesBadge) {
      badge = '<span class="om-badge om-badge-info">' + ordersEscape(meta.salesBadge) + '</span>';
    } else if (m.key === 'quality' && meta.qualityBadge) {
      badge = '<span class="om-badge om-badge-warn">' + ordersEscape(meta.qualityBadge) + '</span>';
    } else if (m.key === 'tools' && meta.toolsBadge) {
      badge = '<span class="om-badge om-badge-muted">' + ordersEscape(meta.toolsBadge) + '</span>';
    }
    h += '<button type="button" class="om-module-tab om-module-tab-' + m.key + (active ? ' active' : '') + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" onclick="setOrdersModule(\'' + m.key + '\')">';
    h += '<span class="om-module-tab-label"><span class="om-module-tab-ico">' + ordersModuleIconSvg(m.icon) + '</span>' + ordersEscape(m.label) + badge + '</span>';
    h += '<span class="om-module-tab-hint">' + ordersEscape(m.hint) + '</span>';
    h += '</button>';
  });
  h += '</div>';
  return h;
}

function buildOrdersSubTabsHtml() {
  var mod = normalizeOrdersModule(ordersState.module);
  var cur = normalizeOrdersTab(ordersState.tab);
  if (mod === 'tools') return '';
  var h = '<div class="om-subtabs" role="tablist" aria-label="功能视图">';
  ORDERS_TABS.forEach(function (t) {
    var active = cur === t.key;
    h += '<button type="button" class="om-subtab' + (active ? ' active' : '') + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" onclick="setOrdersTab(\'' + t.key + '\')">' + ordersEscape(t.label) + '</button>';
  });
  h += '</div>';
  return h;
}

function buildOrdersModuleBannerHtml() {
  /* 总览仪表盘自带说明，不再叠一层长文案 */
  if (isOrdersOverviewDashboard()) return '';
  var mod = normalizeOrdersModule(ordersState.module);
  var map = {
    sales: {
      title: '销售订单',
      desc: '以销售凭证为基准聚合；发货状态来自 unshipped_qty / posted_shipped_qty / baseline 关闭标记；OTD 按 order_created_date，内贸30天 / 外贸45天。'
    },
    ship: {
      title: '船样管理',
      desc: '数量来自船样快照；超周期按 match_date 计龄，内贸30天 / 外贸45天。与销售 OTD（创建日）口径不同。'
    },
    quality: {
      title: '交货品质',
      desc: '交货单 × FAHUO 测色；特殊客户需求为测色偏好推断。不含客诉工单。'
    },
    tools: {
      title: '数据工具',
      desc: '导入船样快照、销售/交货基准、拼混/产量与品质同步。'
    }
  };
  var info = map[mod] || map.sales;
  return '<div class="om-module-banner"><div class="om-module-banner-title">' + ordersEscape(info.title) + '</div><div class="om-module-banner-desc">' + ordersEscape(info.desc) + '</div></div>';
}

function buildOrdersDeferredPanelHtml() {
  var msg = getOrdersDeferredMessage();
  var visible = getOrdersVisibleSections();
  if (isOrdersOverviewDashboard()) return '';
  if (visible.length && ordersState.tab === 'trend' && visible.indexOf('sales_year') >= 0) return '';
  if (visible.length && !msg) return '';
  if (!msg && !visible.length) {
    msg = '当前视图暂无已接入的数据区块。';
  }
  if (!msg) return '';
  var h = '<div class="om-empty om-deferred">';
  h += '<div class="om-empty-title">本视图说明</div>';
  h += '<p>' + ordersEscape(msg) + '</p>';
  if (!visible.length) {
    h += '<p class="om-muted">未使用演示数据填充。完成对应实施步骤后将显示真实图表或明细。</p>';
  }
  h += '</div>';
  return h;
}

function buildOrdersShellNavHtml(meta) {
  var h = '';
  h += buildOrdersModuleTabsHtml(meta || {});
  h += buildOrdersModuleBannerHtml();
  h += buildOrdersSubTabsHtml();
  return h;
}

function ordersDashIcon(tone, glyph) {
  return '<span class="om-dash-ico om-dash-ico-' + tone + '" aria-hidden="true">' + glyph + '</span>';
}

function ordersProgressBar(pct, tone) {
  var p = Math.max(0, Math.min(100, Number(pct) || 0));
  return '<div class="om-progress"><div class="om-progress-track"><i class="om-progress-fill om-progress-' + (tone || 'info') + '" style="width:' + p.toFixed(1) + '%"></i></div><span class="om-progress-val">' + p.toFixed(1) + '%</span></div>';
}

/** 渠道分布：按销售单 channel 聚合未发货量 */
function buildOrdersChannelAgg(salesOrderList) {
  var map = { 内贸: 0, 外贸: 0, 其他: 0 };
  (salesOrderList || []).forEach(function (o) {
    if (o.isClosed) return;
    var ch = String(o.channelName || o.distribution_channel_name || '');
    var qty = Number(o.openQty != null ? o.openQty : o.unshipped_qty) || 0;
    if (ch.indexOf('外贸') >= 0 || String(o.shipping_channel_type || '') === '外贸') map['外贸'] += qty;
    else if (ch.indexOf('内贸') >= 0 || ch.indexOf('国内') >= 0 || String(o.shipping_channel_type || '') === '内贸') map['内贸'] += qty;
    else map['其他'] += qty;
  });
  return map;
}

function buildOrdersAlertItems(ctx) {
  var items = [];
  var otd = ctx.otdSummary || {};
  var cycle = ctx.cycleMonitor || {};
  if ((otd.overdue || 0) > 0) {
    items.push({
      tone: 'danger',
      title: 'OTD 超时 ' + otd.overdue + ' 单',
      meta: '按订单创建日 · 内贸30 / 外贸45',
      action: "onOrdersSalesKpiFilter('otd_overdue')"
    });
  }
  var overdueTotal = (cycle.domesticOverdueOrders || 0) + (cycle.foreignOverdueOrders || 0);
  if (overdueTotal > 0) {
    items.push({
      tone: 'warn',
      title: '船样超周期 ' + overdueTotal + ' 单',
      meta: '按匹配日计龄 · 内贸30 / 外贸45',
      action: "setOrdersModule('ship');setOrdersTab('alerts')"
    });
  }
  if ((ctx.bottleneckSalesCount || 0) > 0) {
    items.push({
      tone: 'warn',
      title: '生产卡点 ' + ctx.bottleneckSalesCount + ' 单',
      meta: '一次缺口 / 待产量',
      action: "onOrdersSalesKpiFilter('bottleneck')"
    });
  }
  if ((ctx.specialCount || 0) > 0) {
    items.push({
      tone: 'info',
      title: '特殊测色需求客户 ' + ctx.specialCount,
      meta: '交货品质 · 偏好推断',
      action: "setOrdersModule('quality');setOrdersTab('alerts')"
    });
  }
  if (!items.length) {
    items.push({
      tone: 'muted',
      title: '暂无突出异常',
      meta: 'OTD / 超周期 / 生产卡点均正常',
      action: ''
    });
  }
  return items.slice(0, 5);
}

function buildOrdersSalesDashboardHtml(ctx) {
  ctx = ctx || {};
  var total = (ctx.openSalesCount || 0) + (ctx.shippedSalesCount || 0);
  var open = ctx.openSalesCount || 0;
  var shipped = ctx.shippedSalesCount || 0;
  var partial = ctx.partialSalesCount || 0;
  var bottleneck = ctx.bottleneckSalesCount || 0;
  var otd = ctx.otdSummary || {};
  var closeRate = total > 0 ? (shipped / total) * 100 : 0;
  var otdRate = otd.overallRate != null ? Number(otd.overallRate) : null;
  var channel = buildOrdersChannelAgg(ctx.salesOrderList);
  var products = (ctx.productList || []).slice().sort(function (a, b) {
    return (Number(b.matchedUnshippedQty) || 0) - (Number(a.matchedUnshippedQty) || 0);
  }).slice(0, 8);
  var openOrders = (ctx.salesOrderList || []).filter(function (o) { return !o.isClosed; }).slice(0, 8);
  var alerts = buildOrdersAlertItems(ctx);
  var yearData = (typeof shipDbState !== 'undefined' && shipDbState.salesYearSummary) || null;
  var yearSum = (yearData && yearData.summary) || {};
  var snap = ctx.snapshotDate || '-';

  var h = '<div class="om-dash" data-om-dash="sales">';

  /* —— 顶栏 KPI —— */
  h += '<div class="om-dash-kpi-row">';
  h += '<button type="button" class="om-dash-kpi" onclick="setOrdersTab(\'list\')">' + ordersDashIcon('info', '≡') + '<div><div class="om-dash-kpi-label">销售单总数</div><div class="om-dash-kpi-value">' + total + '</div><div class="om-dash-kpi-sub">未闭环+已发</div></div></button>';
  h += '<button type="button" class="om-dash-kpi" onclick="onOrdersSalesKpiFilter(\'all\')">' + ordersDashIcon('warn', '⏱') + '<div><div class="om-dash-kpi-label">未闭环</div><div class="om-dash-kpi-value om-text-warn">' + open + '</div><div class="om-dash-kpi-sub">部分发货 ' + partial + '</div></div></button>';
  h += '<button type="button" class="om-dash-kpi" onclick="onOrdersSalesKpiFilter(\'shipped\')">' + ordersDashIcon('ok', '✓') + '<div><div class="om-dash-kpi-label">已发货闭环</div><div class="om-dash-kpi-value om-text-ok">' + shipped + '</div><div class="om-dash-kpi-sub">baseline / 阶段关闭</div></div></button>';
  h += '<button type="button" class="om-dash-kpi" onclick="onOrdersSalesKpiFilter(\'otd_overdue\')">' + ordersDashIcon((otd.overdue || 0) > 0 ? 'danger' : 'ok', '!') + '<div><div class="om-dash-kpi-label">OTD 超时</div><div class="om-dash-kpi-value' + ((otd.overdue || 0) > 0 ? ' om-text-danger' : '') + '">' + (otd.overdue || 0) + '</div><div class="om-dash-kpi-sub">达标率 ' + (otdRate != null ? otdRate + '%' : '-') + '</div></div></button>';
  h += '</div>';

  h += '<div class="om-dash-body">';
  h += '<div class="om-dash-main">';

  /* —— 本快照概览 + 趋势 —— */
  h += '<div class="om-dash-row2">';
  h += '<div class="om-dash-card">';
  h += '<div class="om-dash-card-head"><h3>本快照概览</h3><span class="om-muted">' + ordersEscape(snap) + '</span></div>';
  h += '<div class="om-dash-metric-grid">';
  h += '<div class="om-dash-metric"><div class="om-dash-metric-label">闭环完成率</div><div class="om-dash-metric-value">' + closeRate.toFixed(1) + '%</div>' + ordersProgressBar(closeRate, 'ok') + '</div>';
  h += '<div class="om-dash-metric"><div class="om-dash-metric-label">OTD 达标率</div><div class="om-dash-metric-value">' + (otdRate != null ? otdRate + '%' : '-') + '</div>' + ordersProgressBar(otdRate != null ? otdRate : 0, (otdRate != null && otdRate < 85) ? 'warn' : 'info') + '</div>';
  h += '<div class="om-dash-metric-pair"><div><span class="om-muted">部分发货</span><strong>' + partial + '</strong></div><div><span class="om-muted">生产卡点</span><strong class="' + (bottleneck ? 'om-text-warn' : '') + '">' + bottleneck + '</strong></div></div>';
  h += '<div class="om-dash-metric-pair"><div><span class="om-muted">未发货量</span><strong>' + ordersFmtQty((ctx.cycleMonitor && ctx.cycleMonitor.openQty) || 0, 0) + ' kg</strong></div><div><span class="om-muted">未发完单</span><strong>' + String((ctx.cycleMonitor && ctx.cycleMonitor.openOrders) || open) + '</strong></div></div>';
  h += '</div></div>';

  h += '<div class="om-dash-card om-dash-card-chart">';
  h += '<div class="om-dash-card-head"><h3>年度开立 vs 交货</h3>';
  h += '<button type="button" class="btn btn-sm" onclick="setOrdersTab(\'trend\')">看完整趋势</button></div>';
  if (yearData && (yearData.months || []).length) {
    h += '<div class="om-dash-chart-wrap"><canvas id="omDashSalesYearChart" height="200"></canvas></div>';
    h += '<div class="om-dash-mini-stats">';
    h += '<div><span class="om-muted">开立</span><strong>' + ordersFmtQty((yearSum.order_qty || 0) / 1000, 1) + ' t</strong></div>';
    h += '<div><span class="om-muted">交货</span><strong>' + ordersFmtQty((yearSum.delivery_qty || 0) / 1000, 1) + ' t</strong></div>';
    h += '<div><span class="om-muted">月份</span><strong>' + String(yearSum.month_count || 0) + '</strong></div>';
    h += '</div>';
  } else if (typeof shipDbState !== 'undefined' && shipDbState.salesYearLoading) {
    h += '<div class="om-empty om-empty-sm"><p>正在汇总年度销售/交货…</p></div>';
  } else {
    h += '<div class="om-empty om-empty-sm"><div class="om-empty-title">暂无年度基准</div><p>请到「数据工具」同步销售订单与交货单。</p><button type="button" class="btn btn-sm btn-primary" onclick="setOrdersModule(\'tools\')">前往数据工具</button></div>';
  }
  h += '</div></div>';

  /* —— 渠道 + 产品排行 —— */
  h += '<div class="om-dash-row2">';
  h += '<div class="om-dash-card om-dash-card-chart">';
  h += '<div class="om-dash-card-head"><h3>未闭环渠道分布</h3><span class="om-muted">按未发货量 kg</span></div>';
  h += '<div class="om-dash-chart-wrap om-dash-chart-h"><canvas id="omDashChannelChart" height="180"></canvas></div>';
  h += '<div class="om-dash-channel-legend">';
  h += '<span>内贸 <b>' + ordersFmtQty(channel['内贸'], 0) + '</b></span>';
  h += '<span>外贸 <b>' + ordersFmtQty(channel['外贸'], 0) + '</b></span>';
  h += '<span>其他 <b>' + ordersFmtQty(channel['其他'], 0) + '</b></span>';
  h += '</div></div>';

  h += '<div class="om-dash-card">';
  h += '<div class="om-dash-card-head"><h3>未发货产品 Top</h3><button type="button" class="btn btn-sm" onclick="setOrdersTab(\'list\')">全部产品</button></div>';
  h += '<div class="table-wrap pack-drawer-table-wrap om-dash-table-wrap"><table class="om-table" style="border-collapse:separate"><thead><tr><th>产品</th><th class="num">未发货</th><th class="num">订单</th><th class="num">超周期</th></tr></thead><tbody>';
  if (!products.length) {
    h += '<tr><td colspan="4" class="om-muted" style="text-align:center;padding:16px">暂无产品数据</td></tr>';
  } else {
    products.forEach(function (p, i) {
      h += '<tr class="om-row" onclick="setOrdersTab(\'list\')">';
      h += '<td><span class="om-rank">' + (i + 1) + '</span> ' + ordersEscape((p.code || p.name || '-').toString().slice(0, 18)) + '</td>';
      h += '<td class="num">' + ordersFmtQty(p.matchedUnshippedQty || p.unshippedQty || 0, 1) + '</td>';
      h += '<td class="num">' + String(p.orderCount || 0) + '</td>';
      h += '<td class="num' + ((p.overdueQty || 0) > 0 ? ' om-text-danger' : '') + '">' + ordersFmtQty(p.overdueQty || 0, 1) + '</td>';
      h += '</tr>';
    });
  }
  h += '</tbody></table></div></div></div>';

  /* —— 未闭环订单表 —— */
  h += '<div class="om-dash-card">';
  h += '<div class="om-dash-card-head"><h3>未闭环销售单</h3><button type="button" class="btn btn-sm btn-primary" onclick="onOrdersSalesKpiFilter(\'all\')">打开明细</button></div>';
  h += '<div class="table-wrap pack-drawer-table-wrap om-dash-table-wrap"><table class="om-table" style="border-collapse:separate"><thead><tr>';
  h += '<th>销售凭证</th><th>客户</th><th>渠道</th><th class="num">未发货</th><th>OTD</th><th>阶段</th>';
  h += '</tr></thead><tbody>';
  if (!openOrders.length) {
    h += '<tr><td colspan="6" class="om-muted" style="text-align:center;padding:20px">当前快照无未闭环销售单</td></tr>';
  } else {
    openOrders.forEach(function (o) {
      var otdLabel = o.otdLabel || '-';
      var risk = String(o.otdStatus || '').indexOf('overdue') >= 0 || String(otdLabel).indexOf('超时') >= 0;
      h += '<tr class="om-row' + (risk ? ' om-row-risk' : '') + '" onclick="onOrdersSalesKpiFilter(\'all\')">';
      h += '<td class="mono">' + ordersEscape(o.salesDocumentNo || o.sales_document_no || '-') + '</td>';
      h += '<td>' + ordersEscape((o.customerName || o.customer_masked || '-').toString().slice(0, 16)) + '</td>';
      h += '<td>' + ordersEscape((o.channelName || '-').toString().slice(0, 10)) + '</td>';
      h += '<td class="num">' + ordersFmtQty(o.openQty != null ? o.openQty : o.unshipped_qty, 1) + '</td>';
      h += '<td>' + (risk ? '<span class="om-tag om-tag-danger">' : '<span class="om-tag om-tag-ok">') + ordersEscape(otdLabel) + '</span></td>';
      h += '<td>' + ordersEscape(o.primaryStage || o.stage_name || '-') + '</td>';
      h += '</tr>';
    });
  }
  h += '</tbody></table></div></div>';

  h += '</div>'; /* main */

  /* —— 右侧栏 —— */
  h += '<aside class="om-dash-aside">';
  h += '<div class="om-dash-card om-dash-aside-hero">';
  h += '<div class="om-dash-aside-label">快照处理规模</div>';
  h += '<div class="om-dash-aside-big">' + total + '</div>';
  h += '<div class="om-dash-aside-sub">销售单 · 快照 ' + ordersEscape(snap) + '</div>';
  h += '<div class="om-dash-aside-tri">';
  h += '<div><b>' + open + '</b><span>未闭环</span></div>';
  h += '<div><b>' + shipped + '</b><span>已发</span></div>';
  h += '<div><b>' + (otd.overdue || 0) + '</b><span>超时</span></div>';
  h += '</div></div>';

  h += '<div class="om-dash-card">';
  h += '<div class="om-dash-card-head"><h3>异常信息</h3></div>';
  h += '<div class="om-alert-list">';
  alerts.forEach(function (a) {
    h += '<div class="om-alert om-alert-' + a.tone + '"' + (a.action ? ' role="button" tabindex="0" onclick="' + a.action + '"' : '') + '>';
    h += '<div><div class="om-alert-title">' + ordersEscape(a.title) + '</div><div class="om-alert-meta">' + ordersEscape(a.meta) + '</div></div>';
    h += '</div>';
  });
  h += '</div></div>';

  h += '<div class="om-dash-card">';
  h += '<div class="om-dash-card-head"><h3>常用功能</h3></div>';
  h += '<div class="om-dash-funcs">';
  h += '<button type="button" class="om-dash-func" onclick="setOrdersTab(\'list\')"><span class="om-dash-func-ico om-tone-info">列</span><span>订单明细</span></button>';
  h += '<button type="button" class="om-dash-func" onclick="setOrdersTab(\'trend\')"><span class="om-dash-func-ico om-tone-ok">趋</span><span>趋势分析</span></button>';
  h += '<button type="button" class="om-dash-func" onclick="setOrdersTab(\'alerts\')"><span class="om-dash-func-ico om-tone-warn">警</span><span>异常预警</span></button>';
  h += '<button type="button" class="om-dash-func" onclick="setOrdersTab(\'detail\')"><span class="om-dash-func-ico om-tone-purple">链</span><span>全链追踪</span></button>';
  h += '<button type="button" class="om-dash-func" onclick="setOrdersModule(\'ship\')"><span class="om-dash-func-ico om-tone-info">样</span><span>船样管理</span></button>';
  h += '<button type="button" class="om-dash-func" onclick="setOrdersModule(\'quality\')"><span class="om-dash-func-ico om-tone-warn">品</span><span>交货品质</span></button>';
  h += '<button type="button" class="om-dash-func" onclick="setOrdersModule(\'tools\')"><span class="om-dash-func-ico om-tone-muted">工</span><span>数据工具</span></button>';
  if (typeof importShipDbSalesBaseline === 'function') {
    h += '<button type="button" class="om-dash-func" onclick="importShipDbSalesBaseline()"><span class="om-dash-func-ico om-tone-ok">同</span><span>同步销/交</span></button>';
  }
  h += '</div></div>';

  h += '<div class="om-dash-card om-dash-note">';
  h += '<div class="om-dash-card-head"><h3>口径提示</h3></div>';
  h += '<p>未闭环 ≠ 物流在途，指尚未发完/未结案。OTD 用<strong>订单创建日</strong>；船样超周期用<strong>匹配日</strong>，勿混用。</p>';
  h += '</div>';

  h += '</aside></div></div>';
  return h;
}

function buildOrdersShipDashboardHtml(ctx) {
  ctx = ctx || {};
  var cycle = ctx.cycleMonitor || {};
  var qty = (ctx.shipQtySummary) || {};
  var overdueTotal = (cycle.domesticOverdueOrders || 0) + (cycle.foreignOverdueOrders || 0);
  var openOrders = cycle.openOrders || 0;
  var openQty = cycle.openQty || 0;
  var h = '<div class="om-dash" data-om-dash="ship">';
  h += '<div class="om-dash-kpi-row">';
  h += '<button type="button" class="om-dash-kpi" onclick="setOrdersTab(\'list\')">' + ordersDashIcon('info', '样') + '<div><div class="om-dash-kpi-label">未发完订单</div><div class="om-dash-kpi-value">' + openOrders + '</div><div class="om-dash-kpi-sub">' + ordersFmtQty(openQty, 0) + ' kg</div></div></button>';
  h += '<button type="button" class="om-dash-kpi" onclick="setOrdersTab(\'alerts\')">' + ordersDashIcon('danger', '!') + '<div><div class="om-dash-kpi-label">超周期合计</div><div class="om-dash-kpi-value om-text-danger">' + overdueTotal + '</div><div class="om-dash-kpi-sub">内贸+外贸</div></div></button>';
  h += '<button type="button" class="om-dash-kpi" onclick="setOrdersTab(\'alerts\')">' + ordersDashIcon('warn', '内') + '<div><div class="om-dash-kpi-label">内贸超 30 天</div><div class="om-dash-kpi-value">' + (cycle.domesticOverdueOrders || 0) + '</div><div class="om-dash-kpi-sub">匹配日起算</div></div></button>';
  h += '<button type="button" class="om-dash-kpi" onclick="setOrdersTab(\'alerts\')">' + ordersDashIcon('warn', '外') + '<div><div class="om-dash-kpi-label">外贸超 45 天</div><div class="om-dash-kpi-value">' + (cycle.foreignOverdueOrders || 0) + '</div><div class="om-dash-kpi-sub">匹配日起算</div></div></button>';
  h += '</div>';
  h += '<div class="om-dash-body"><div class="om-dash-main">';
  h += '<div class="om-dash-card"><div class="om-dash-card-head"><h3>船样数量快览</h3><button type="button" class="btn btn-sm" onclick="setOrdersTab(\'list\')">数量对照明细</button></div>';
  h += '<div class="om-dash-metric-grid om-dash-metric-grid-4">';
  h += '<div class="om-dash-metric"><div class="om-dash-metric-label">未发完</div><div class="om-dash-metric-value">' + ordersFmtQty(qty.unshippedQty || openQty, 0) + ' <small>kg</small></div></div>';
  h += '<div class="om-dash-metric"><div class="om-dash-metric-label">已匹配未发</div><div class="om-dash-metric-value">' + ordersFmtQty(qty.matchedUnshippedQty || 0, 0) + ' <small>kg</small></div></div>';
  h += '<div class="om-dash-metric"><div class="om-dash-metric-label">二次占用</div><div class="om-dash-metric-value">' + ordersFmtQty(qty.secondReservedQty || 0, 0) + ' <small>kg</small></div></div>';
  h += '<div class="om-dash-metric"><div class="om-dash-metric-label">一次缺口</div><div class="om-dash-metric-value">' + ordersFmtQty(qty.firstMatchSecondUnmatchQty || 0, 0) + ' <small>kg</small></div></div>';
  h += '</div><p class="om-muted" style="margin:10px 0 0">完整 ZPPR/ZMMR 对照与产品差额表请到「明细列表」。</p></div>';
  h += '<div class="om-dash-card"><div class="om-dash-card-head"><h3>超期订单预览</h3><button type="button" class="btn btn-sm btn-primary" onclick="setOrdersTab(\'alerts\')">全部预警</button></div>';
  var overdue = (ctx.overdueOrders || []).slice(0, 8);
  h += '<div class="table-wrap pack-drawer-table-wrap om-dash-table-wrap"><table class="om-table" style="border-collapse:separate"><thead><tr><th>销售单</th><th>客户</th><th>渠道</th><th class="num">账龄</th><th class="num">未发</th></tr></thead><tbody>';
  if (!overdue.length) {
    h += '<tr><td colspan="5" class="om-muted" style="text-align:center;padding:16px">暂无超周期订单</td></tr>';
  } else {
    overdue.forEach(function (o) {
      h += '<tr class="om-row" onclick="setOrdersTab(\'alerts\')">';
      h += '<td class="mono">' + ordersEscape(o.sales_document_no || o.order_key || '-') + '</td>';
      h += '<td>' + ordersEscape((o.customer_masked || o.sold_to_party || '-').toString().slice(0, 14)) + '</td>';
      h += '<td>' + ordersEscape(o.shipping_channel_type || o.distribution_channel_name || '-') + '</td>';
      h += '<td class="num om-text-danger">' + String(o.age_days != null ? o.age_days : (o.ageDays || '-')) + '</td>';
      h += '<td class="num">' + ordersFmtQty(o.unshipped_qty || 0, 1) + '</td>';
      h += '</tr>';
    });
  }
  h += '</tbody></table></div></div></div>';
  h += '<aside class="om-dash-aside">';
  h += '<div class="om-dash-card om-dash-aside-hero"><div class="om-dash-aside-label">超周期压力</div><div class="om-dash-aside-big' + (overdueTotal ? ' om-text-danger' : '') + '">' + overdueTotal + '</div><div class="om-dash-aside-sub">内贸 ' + (cycle.domesticOverdueOrders || 0) + ' · 外贸 ' + (cycle.foreignOverdueOrders || 0) + '</div></div>';
  h += '<div class="om-dash-card"><div class="om-dash-card-head"><h3>常用功能</h3></div><div class="om-dash-funcs">';
  h += '<button type="button" class="om-dash-func" onclick="setOrdersTab(\'list\')"><span class="om-dash-func-ico om-tone-info">数</span><span>数量对照</span></button>';
  h += '<button type="button" class="om-dash-func" onclick="setOrdersTab(\'alerts\')"><span class="om-dash-func-ico om-tone-danger">警</span><span>超期预警</span></button>';
  h += '<button type="button" class="om-dash-func" onclick="setOrdersTab(\'detail\')"><span class="om-dash-func-ico om-tone-purple">链</span><span>全链追踪</span></button>';
  h += '<button type="button" class="om-dash-func" onclick="setOrdersModule(\'sales\')"><span class="om-dash-func-ico om-tone-ok">销</span><span>销售订单</span></button>';
  h += '</div></div>';
  h += '<div class="om-dash-card om-dash-note"><p>船样超周期按 <strong>match_date</strong>；销售 OTD 按创建日。两套时钟勿混比。</p></div>';
  h += '</aside></div></div>';
  return h;
}

function buildOrdersQualityDashboardHtml(ctx) {
  ctx = ctx || {};
  var prefs = (typeof shipDbState !== 'undefined' && shipDbState.prefsSummary) || {};
  var qSum = (typeof shipDbState !== 'undefined' && shipDbState.qualitySummary) || {};
  var special = ctx.specialCount || prefs.special_count || 0;
  var h = '<div class="om-dash" data-om-dash="quality">';
  h += '<div class="om-dash-kpi-row">';
  h += '<button type="button" class="om-dash-kpi" onclick="setOrdersTab(\'list\')">' + ordersDashIcon('info', '色') + '<div><div class="om-dash-kpi-label">测色交货行</div><div class="om-dash-kpi-value">' + String(qSum.row_count || qSum.total_rows || '-') + '</div><div class="om-dash-kpi-sub">FAHUO × 交货</div></div></button>';
  h += '<button type="button" class="om-dash-kpi" onclick="setOrdersTab(\'alerts\')">' + ordersDashIcon('warn', '特') + '<div><div class="om-dash-kpi-label">特殊需求客户</div><div class="om-dash-kpi-value om-text-warn">' + special + '</div><div class="om-dash-kpi-sub">偏好推断</div></div></button>';
  h += '<button type="button" class="om-dash-kpi" onclick="setOrdersTab(\'list\')">' + ordersDashIcon('ok', 'ΔE') + '<div><div class="om-dash-kpi-label">ΔE 均值</div><div class="om-dash-kpi-value">' + (qSum.avg_de != null ? Number(qSum.avg_de).toFixed(2) : '-') + '</div><div class="om-dash-kpi-sub">有测色行</div></div></button>';
  h += '<button type="button" class="om-dash-kpi" onclick="setOrdersModule(\'tools\')">' + ordersDashIcon('muted', '同') + '<div><div class="om-dash-kpi-label">数据同步</div><div class="om-dash-kpi-value" style="font-size:16px">FAHUO</div><div class="om-dash-kpi-sub">数据工具入库</div></div></button>';
  h += '</div>';
  h += '<div class="om-dash-body"><div class="om-dash-main">';
  h += '<div class="om-dash-card"><div class="om-dash-card-head"><h3>交货品质总览</h3><button type="button" class="btn btn-sm" onclick="setOrdersTab(\'list\')">打开明细</button></div>';
  if (!(typeof shipDbState !== 'undefined' && (shipDbState.qualityLoaded || shipDbState.prefsLoaded))) {
    h += '<div class="om-empty"><div class="om-empty-title">品质数据加载中或未同步</div><p>可先到数据工具同步 FAHUO；加载完成后总览会显示 KPI 与清单入口。</p><button type="button" class="btn btn-sm btn-primary" onclick="setOrdersModule(\'tools\')">前往数据工具</button></div>';
  } else {
    h += '<p class="om-muted">特殊需求 ' + special + ' · 测色行 ' + String(qSum.row_count || qSum.total_rows || 0) + '。详细 ΔE 分档、色环与特殊需求表见「明细列表 / 异常预警」。</p>';
    h += '<div class="om-dash-funcs" style="margin-top:12px">';
    h += '<button type="button" class="om-dash-func" onclick="setOrdersTab(\'list\')"><span class="om-dash-func-ico om-tone-info">表</span><span>品质明细</span></button>';
    h += '<button type="button" class="om-dash-func" onclick="setOrdersTab(\'alerts\')"><span class="om-dash-func-ico om-tone-warn">特</span><span>特殊需求</span></button>';
    h += '</div>';
  }
  h += '</div></div>';
  h += '<aside class="om-dash-aside"><div class="om-dash-card om-dash-note"><p>品质模块不含客诉工单；特殊需求来自测色偏好推断（/api/ship/customer-prefs）。</p></div></aside>';
  h += '</div></div>';
  return h;
}

function buildOrdersOverviewDashboardHtml(ctx) {
  var mod = normalizeOrdersModule(ordersState.module);
  if (mod === 'ship') return buildOrdersShipDashboardHtml(ctx);
  if (mod === 'quality') return buildOrdersQualityDashboardHtml(ctx);
  return buildOrdersSalesDashboardHtml(ctx);
}

function renderOrdersDashboardCharts() {
  if (typeof createChart !== 'function' || typeof Chart === 'undefined') return;
  var yearData = (typeof shipDbState !== 'undefined' && shipDbState.salesYearSummary) || null;
  if (yearData && (yearData.months || []).length && document.getElementById('omDashSalesYearChart')) {
    var labels = (yearData.months || []).map(function (r) { return String(r.ym || '').slice(5); });
    var orderTons = (yearData.months || []).map(function (r) { return Math.round((Number(r.order_qty) || 0) / 100) / 10; });
    var dnTons = (yearData.months || []).map(function (r) { return Math.round((Number(r.delivery_qty) || 0) / 100) / 10; });
    createChart('omDashSalesYear', 'omDashSalesYearChart', function (canvas) {
      return new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
          labels: labels,
          datasets: [
            { label: '销售开立(t)', data: orderTons, borderColor: '#4F6EF7', backgroundColor: 'rgba(79,110,247,.18)', tension: 0.3, fill: true, pointRadius: 2 },
            { label: '交货过账(t)', data: dnTons, borderColor: '#3ECF8E', backgroundColor: 'rgba(62,207,142,.12)', tension: 0.3, fill: true, pointRadius: 2 }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { labels: { color: '#9CA3AF', font: { size: 10 } } } },
          scales: {
            x: { ticks: { color: '#6B7280', maxRotation: 0 }, grid: { color: 'rgba(128,128,128,0.08)' } },
            y: { ticks: { color: '#6B7280' }, grid: { color: 'rgba(128,128,128,0.08)' } }
          }
        }
      });
    });
  }
  var chEl = document.getElementById('omDashChannelChart');
  if (chEl && window._omDashChannel) {
    var ch = window._omDashChannel;
    createChart('omDashChannel', 'omDashChannelChart', function (canvas) {
      return new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: ['内贸', '外贸', '其他'],
          datasets: [{
            label: '未发货 kg',
            data: [ch['内贸'] || 0, ch['外贸'] || 0, ch['其他'] || 0],
            backgroundColor: ['rgba(79,110,247,.75)', 'rgba(168,85,247,.75)', 'rgba(156,163,175,.55)'],
            borderRadius: 6,
            maxBarThickness: 36
          }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { ticks: { color: '#6B7280' }, grid: { color: 'rgba(128,128,128,0.08)' } },
            y: { ticks: { color: '#6B7280' }, grid: { display: false } }
          }
        }
      });
    });
  }
}

function renderOrders() {
  if (ordersState.preferLegacyExcel && typeof store !== 'undefined' && store.shipSample && store.shipSample.loaded) {
    if (typeof shipDbState !== 'undefined') shipDbState.useLegacy = true;
    if (typeof renderLegacyShipSample === 'function') return renderLegacyShipSample();
  }
  if (typeof shipDbState !== 'undefined') {
    shipDbState.useLegacy = false;
  }
  syncOrdersStateToShipDb();
  if (typeof shipDbState !== 'undefined' && !shipDbState.initialized && !shipDbState.loadingSnapshots) {
    if (typeof loadShipDbSnapshots === 'function') loadShipDbSnapshots(false);
  }
  if (typeof renderShipDbView === 'function') {
    return renderShipDbView();
  }
  var area = document.getElementById('contentArea');
  if (area) {
    area.innerHTML = '<div class="om-empty"><div class="om-empty-title">订单模块未加载</div><p>缺少 ship-db-render.js。</p></div>';
  }
}

function renderShipSample() {
  renderOrders();
}

function switchOrdersToLegacyExcel() {
  ordersState.preferLegacyExcel = true;
  if (typeof shipDbState !== 'undefined') shipDbState.useLegacy = true;
  if (typeof renderLegacyShipSample === 'function') renderLegacyShipSample();
}

function switchOrdersToNewShell() {
  ordersState.preferLegacyExcel = false;
  if (typeof shipDbState !== 'undefined') shipDbState.useLegacy = false;
  renderOrders();
}

/** @deprecated 名称易误解；等价于返回正式版 */
function switchOrdersToClassic() {
  switchOrdersToNewShell();
}
