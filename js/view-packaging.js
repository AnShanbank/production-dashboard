// ============================================================
// 统一包装（交货单「生产包装规格」→ 10KG阀口袋占比）
// ============================================================
var packUnifyState = {
  loading: false,
  loaded: false,
  error: '',
  data: null,
  keyword: '',
  sortCol: 'total_qty',
  sortDir: 'desc',
  onlyGap: false,
  trade: 'all', // all | domestic | export | other
  salesGroup: '', // '' = 全部；值为 sales_group_name 或 code
  onlyZeroCust: false,
  salesPanelOpen: true
};

var PACK_TRADE_LABEL = {
  all: '全部',
  domestic: '内贸',
  export: '外贸',
  other: '其他'
};

function packKgToTon(n) {
  return fmt((Number(n) || 0) / 1000, 2);
}

function packShareText(n) {
  var v = Number(n);
  if (!isFinite(v)) return '-';
  return (Math.round(v * 100) / 100).toFixed(1) + '%';
}

function packShareColor(share) {
  var v = Number(share) || 0;
  if (v >= 95) return 'var(--success)';
  if (v >= 70) return 'var(--primary)';
  if (v >= 40) return 'var(--warning)';
  return 'var(--danger)';
}

function packValveTag(share, topSpec) {
  var v = Number(share) || 0;
  if (v >= 99.99) {
    return { text: '全阀口袋', cls: 'pack-tag pack-tag-ok' };
  }
  if (v <= 0.01) {
    return { text: topSpec ? ('无阀口袋 · ' + topSpec) : '无阀口袋', cls: 'pack-tag pack-tag-zero' };
  }
  return {
    text: topSpec ? ('混装 · ' + topSpec) : ('混装 ' + packShareText(v)),
    cls: 'pack-tag pack-tag-mix'
  };
}

function invFinishedCodeSet() {
  var set = {};
  var list = (store && store.inv && (store.inv.dyeProducts || store.inv.products)) || [];
  list.forEach(function (p) {
    var c = String((p && p.code) || '').trim().toUpperCase();
    if (c) set[c] = p;
  });
  return set;
}

function enrichPackProductName(row, invMap) {
  var wiki = String((row && (row.product_name || (row.name_source === 'material_overview' ? row.name : ''))) || '').trim();
  if (wiki) return wiki;
  var code = String((row && row.code) || '').trim();
  var fromInv = invMap[code.toUpperCase()];
  if (fromInv) {
    var n = String(fromInv.name || fromInv.category || '').trim();
    if (n) return n;
  }
  return String((row && row.name) || '').trim();
}

function packCustomerMatchesFilter(c) {
  if (!c) return false;
  if (packUnifyState.trade !== 'all' && c.trade !== packUnifyState.trade) return false;
  if (packUnifyState.salesGroup) {
    var key = String(c.sales_group_name || c.sales_group || '');
    if (key !== packUnifyState.salesGroup) return false;
  }
  return true;
}

function packMergeForms(list) {
  var map = {};
  (list || []).forEach(function (f) {
    var spec = String((f && f.spec) || '');
    if (!spec) return;
    if (!map[spec]) map[spec] = { spec: spec, qty: 0, is_main: !!f.is_main };
    map[spec].qty += Number(f.qty) || 0;
    if (f.is_main) map[spec].is_main = true;
  });
  var total = 0;
  Object.keys(map).forEach(function (k) { total += map[k].qty; });
  return Object.keys(map).map(function (k) {
    var row = map[k];
    return {
      spec: row.spec,
      qty: row.qty,
      share: total ? Math.round(10000 * row.qty / total) / 100 : 0,
      is_main: row.is_main || /^10\s*kg\s*阀口袋$/i.test(row.spec.replace(/\s+/g, ''))
    };
  }).sort(function (a, b) { return (b.qty || 0) - (a.qty || 0); });
}

/** 按当前渠道/销售组切片后的产品行（含重算占比与客户子集） */
function getPackFilteredProductsRaw() {
  var payload = packUnifyState.data;
  var rows = (payload && payload.products) || [];
  var needSlice = packUnifyState.trade !== 'all' || !!packUnifyState.salesGroup;
  var out = [];
  rows.forEach(function (p) {
    if (!needSlice) {
      out.push(p);
      return;
    }
    var customers = (p.customers || []).filter(packCustomerMatchesFilter);
    if (!customers.length) return;
    var totalQty = 0;
    var mainQty = 0;
    var totalLines = 0;
    var mainLines = 0;
    var formParts = [];
    customers.forEach(function (c) {
      totalQty += Number(c.total_qty) || 0;
      mainQty += Number(c.main_qty) || 0;
      totalLines += Number(c.total_lines) || 0;
      mainLines += Number(c.main_lines) || 0;
      formParts = formParts.concat(c.forms || []);
    });
    if (totalQty <= 0) return;
    var forms = packMergeForms(formParts);
    out.push({
      code: p.code,
      name: p.name,
      product_name: p.product_name,
      name_source: p.name_source,
      product_series: p.product_series,
      is_finished_prefix: p.is_finished_prefix,
      total_qty: totalQty,
      main_qty: mainQty,
      main_share: totalQty ? Math.round(10000 * mainQty / totalQty) / 100 : 0,
      total_lines: totalLines,
      main_lines: mainLines,
      forms: forms,
      top_spec: forms[0] ? forms[0].spec : '',
      customers: customers,
      _sliced: true
    });
  });
  return out;
}

function getPackViewSummary(products) {
  var totalQty = 0;
  var mainQty = 0;
  var totalLines = 0;
  var formMap = {};
  (products || []).forEach(function (p) {
    totalQty += Number(p.total_qty) || 0;
    mainQty += Number(p.main_qty) || 0;
    totalLines += Number(p.total_lines) || 0;
    (p.forms || []).forEach(function (f) {
      var spec = String(f.spec || '');
      if (!spec) return;
      formMap[spec] = (formMap[spec] || 0) + (Number(f.qty) || 0);
    });
  });
  var full = 0;
  var zero = 0;
  (products || []).forEach(function (p) {
    var share = Number(p.main_share) || 0;
    var tq = Number(p.total_qty) || 0;
    if (share >= 99.99) full++;
    if (share <= 0.01 && tq > 0) zero++;
  });
  return {
    total_qty: totalQty,
    main_qty: mainQty,
    main_share: totalQty ? Math.round(10000 * mainQty / totalQty) / 100 : 0,
    total_lines: totalLines,
    product_count: (products || []).length,
    form_count: Object.keys(formMap).length,
    full_main_count: full,
    zero_main_count: zero,
    forms: packMergeForms(Object.keys(formMap).map(function (spec) {
      return { spec: spec, qty: formMap[spec] };
    }))
  };
}

function getPackFilteredSalesGroups() {
  var list = ((packUnifyState.data && packUnifyState.data.sales_groups) || []).slice();
  if (packUnifyState.trade !== 'all') {
    list = list.filter(function (s) { return s.trade === packUnifyState.trade; });
  }
  if (packUnifyState.salesGroup) {
    list = list.filter(function (s) {
      return String(s.name || s.code || '') === packUnifyState.salesGroup;
    });
  }
  return list;
}

function getPackSalesGroupOptions() {
  var list = (packUnifyState.data && packUnifyState.data.sales_groups) || [];
  var seen = {};
  var opts = [];
  list.forEach(function (s) {
    if (packUnifyState.trade !== 'all' && s.trade !== packUnifyState.trade) return;
    var key = String(s.name || s.code || '');
    if (!key || seen[key]) return;
    seen[key] = true;
    opts.push(key);
  });
  opts.sort(function (a, b) { return a.localeCompare(b, 'zh-Hans-CN'); });
  return opts;
}

function packProductSortValue(row, col, invMap) {
  switch (col) {
    case 'code': return String(row.code || '');
    case 'name': return enrichPackProductName(row, invMap);
    case 'total_qty': return Number(row.total_qty) || 0;
    case 'main_qty': return Number(row.main_qty) || 0;
    case 'main_share': return Number(row.main_share) || 0;
    case 'top_spec': return String(row.top_spec || '');
    case 'in_inv': return invMap[String(row.code || '').toUpperCase()] ? 1 : 0;
    default: return Number(row.total_qty) || 0;
  }
}

function getPackDisplayProducts() {
  var rows = getPackFilteredProductsRaw();
  var kw = String(packUnifyState.keyword || '').trim().toLowerCase();
  var invMap = invFinishedCodeSet();
  var out = rows.filter(function (r) {
    if (packUnifyState.onlyGap && (Number(r.main_share) || 0) >= 99.99) return false;
    if (!kw) return true;
    var name = enrichPackProductName(r, invMap).toLowerCase();
    var blob = [r.code, r.name, r.product_name, name, r.top_spec].join(' ').toLowerCase();
    return blob.indexOf(kw) >= 0;
  });
  var col = packUnifyState.sortCol || 'total_qty';
  var dir = packUnifyState.sortDir === 'asc' ? 1 : -1;
  var numeric = (col === 'total_qty' || col === 'main_qty' || col === 'main_share' || col === 'in_inv');
  out.sort(function (a, b) {
    var va = packProductSortValue(a, col, invMap);
    var vb = packProductSortValue(b, col, invMap);
    var cmp;
    if (numeric) cmp = (Number(va) || 0) - (Number(vb) || 0);
    else cmp = String(va || '').localeCompare(String(vb || ''), 'zh-Hans-CN');
    if (cmp !== 0) return cmp * dir;
    return (Number(b.total_qty) || 0) - (Number(a.total_qty) || 0);
  });
  return out;
}

async function loadPackUnifyData(force) {
  if (packUnifyState.loading) return;
  if (packUnifyState.loaded && packUnifyState.data && !force) {
    renderPackaging(true);
    return;
  }
  packUnifyState.loading = true;
  packUnifyState.error = '';
  renderPackaging(true);
  try {
    var data = await shipApiRequest('/api/packaging-unify');
    packUnifyState.data = data.result || null;
    packUnifyState.loaded = true;
    if (data.result && data.result.ok === false) {
      packUnifyState.error = data.result.error || data.error || '加载失败';
    }
  } catch (e) {
    packUnifyState.error = e.message || String(e);
    packUnifyState.data = null;
  } finally {
    packUnifyState.loading = false;
    if (activeView === 'packaging') renderPackaging(true);
  }
}

function setPackUnifyKeyword(val) {
  packUnifyState.keyword = val || '';
  refreshPackUnifyTable();
}

function setPackUnifyOnlyGap(checked) {
  packUnifyState.onlyGap = !!checked;
  refreshPackUnifyTable();
}

function setPackUnifyTrade(trade) {
  packApplyFilters({ trade: trade || 'all' });
}

function setPackUnifySalesGroup(val) {
  packApplyFilters({ salesGroup: val || '' });
}

function clearPackUnifyFilters() {
  packApplyFilters({ trade: 'all', salesGroup: '' });
}

/** 统一改筛选：刷新主页面，并同步刷新已打开的包装抽屉 */
function packApplyFilters(opts) {
  opts = opts || {};
  if (opts.trade != null) packUnifyState.trade = opts.trade || 'all';
  if (opts.salesGroup != null) packUnifyState.salesGroup = opts.salesGroup || '';
  var sgOpts = getPackSalesGroupOptions();
  if (packUnifyState.salesGroup && sgOpts.indexOf(packUnifyState.salesGroup) < 0) {
    packUnifyState.salesGroup = '';
  }
  if (activeView === 'packaging') renderPackaging(true);
  refreshOpenPackDrawer();
}

function refreshOpenPackDrawer() {
  var overlay = document.getElementById('drawerOverlay');
  if (!overlay || !overlay.classList.contains('open')) {
    packUnifyState._drawerKind = '';
    packUnifyState._drawerProductCode = '';
    packUnifyState._drawerSalesName = '';
    return;
  }
  if (packUnifyState._drawerKind) {
    openPackKpiDrawer(packUnifyState._drawerKind);
  } else if (packUnifyState._drawerSalesName) {
    openPackSalesDrawer(packUnifyState.salesGroup || packUnifyState._drawerSalesName, true);
  } else if (packUnifyState._drawerProductCode) {
    openPackProductCustomerDrawer(packUnifyState._drawerProductCode);
  }
}

function togglePackSalesPanel() {
  packUnifyState.salesPanelOpen = !packUnifyState.salesPanelOpen;
  var body = document.getElementById('packSalesPanelBody');
  var arrow = document.getElementById('packSalesPanelArrow');
  if (body) body.style.display = packUnifyState.salesPanelOpen ? '' : 'none';
  if (arrow) arrow.textContent = packUnifyState.salesPanelOpen ? '▼' : '▶';
}

function packUnifySortTh(col, label, align) {
  var active = packUnifyState.sortCol === col;
  var dir = packUnifyState.sortDir || 'desc';
  var arrow = active ? (dir === 'asc' ? '▲' : '▼') : '↕';
  return '<th class="sortable' + (active ? ' active' : '') + (align === 'num' ? ' num' : '') + '" data-pack-sort="' + escapeHtml(col) + '"><span class="th-with-filter"><span class="th-label">' + label + '</span><span class="sort-ind">' + arrow + '</span></span></th>';
}

function togglePackUnifySort(col) {
  if (!col) return;
  if (packUnifyState.sortCol === col) {
    packUnifyState.sortDir = packUnifyState.sortDir === 'asc' ? 'desc' : 'asc';
  } else {
    packUnifyState.sortCol = col;
    packUnifyState.sortDir = (col === 'total_qty' || col === 'main_qty' || col === 'main_share' || col === 'in_inv') ? 'desc' : 'asc';
  }
  refreshPackUnifyTable();
}

function bindPackUnifyTableEvents() {
  var area = document.getElementById('contentArea');
  if (!area || area._packUnifyTableBound) return;
  area._packUnifyTableBound = true;
  area.addEventListener('click', function (e) {
    if (activeView !== 'packaging') return;
    var sortTh = e.target.closest('[data-pack-sort]');
    if (sortTh) {
      e.preventDefault();
      togglePackUnifySort(sortTh.getAttribute('data-pack-sort') || '');
      return;
    }
    var kpi = e.target.closest('[data-pack-kpi]');
    if (kpi) {
      e.preventDefault();
      openPackKpiDrawer(kpi.getAttribute('data-pack-kpi') || '');
      return;
    }
    var prod = e.target.closest('[data-pack-product]');
    if (prod) {
      e.preventDefault();
      openPackProductCustomerDrawer(prod.getAttribute('data-pack-product') || '');
      return;
    }
    var sgDetail = e.target.closest('[data-pack-sg-detail]');
    if (sgDetail) {
      e.preventDefault();
      openPackSalesDrawer(sgDetail.getAttribute('data-pack-sg-detail') || '');
      return;
    }
    var sg = e.target.closest('[data-pack-sg]');
    if (sg) {
      e.preventDefault();
      packApplyFilters({ salesGroup: sg.getAttribute('data-pack-sg') || '' });
    }
  });
}

function refreshPackUnifyTable() {
  var root = document.getElementById('packProductTableRoot');
  if (!root) return;
  root.innerHTML = buildPackProductTableHtml();
  var countEl = document.getElementById('packProductCount');
  if (countEl) {
    var n = getPackDisplayProducts().length;
    var total = getPackFilteredProductsRaw().length;
    countEl.textContent = '当前显示 ' + n + ' / ' + total + ' 个产品，点击行看客户分布，点击表头可排序';
  }
}

function buildPackProductTableHtml() {
  var rows = getPackDisplayProducts();
  var invMap = invFinishedCodeSet();
  var h = '<div class="table-wrap pack-table-wrap"><table><thead><tr>';
  h += packUnifySortTh('code', '旧物料编码');
  h += packUnifySortTh('name', '品名');
  h += packUnifySortTh('total_qty', '交货量(吨)', 'num');
  h += packUnifySortTh('main_qty', '10KG阀口袋(吨)', 'num');
  h += packUnifySortTh('main_share', '阀口袋占比', 'num');
  h += packUnifySortTh('top_spec', '主要包装');
  h += '<th>包装构成</th>';
  h += packUnifySortTh('in_inv', '库存产成品');
  h += '<th></th>';
  h += '</tr></thead><tbody>';
  if (!rows.length) {
    h += '<tr><td colspan="9" style="text-align:center;color:var(--text-dim);padding:18px">当前筛选条件下无匹配产品</td></tr>';
  } else {
    rows.forEach(function (r) {
      var code = String(r.code || '');
      var inInv = !!invMap[code.toUpperCase()];
      var name = enrichPackProductName(r, invMap);
      var share = Number(r.main_share) || 0;
      var forms = (r.forms || []).slice(0, 4).map(function (f) {
        return escapeHtml(f.spec) + ' ' + packShareText(f.share);
      }).join(' · ');
      h += '<tr data-pack-product="' + escapeHtml(code) + '" data-clickable="1" title="点击查看客户分布">';
      h += '<td style="font-family:var(--font-mono);font-size:12px">' + escapeHtml(code) + '</td>';
      h += '<td style="font-size:12px">' + escapeHtml(name || '-') + '</td>';
      h += '<td class="num">' + packKgToTon(r.total_qty) + '</td>';
      h += '<td class="num">' + packKgToTon(r.main_qty) + '</td>';
      h += '<td class="num" style="font-weight:600;color:' + packShareColor(share) + '">' + packShareText(share) + '</td>';
      h += '<td style="font-size:12px">' + escapeHtml(r.top_spec || '-') + '</td>';
      h += '<td style="font-size:11px;color:var(--text-dim);max-width:280px">' + forms + '</td>';
      h += '<td style="font-size:11px">' + (inInv ? '<span style="color:var(--success)">有</span>' : '<span style="color:var(--text-muted)">无</span>') + '</td>';
      h += '<td style="font-size:11px;color:var(--primary);white-space:nowrap">客户 ›</td>';
      h += '</tr>';
    });
  }
  h += '</tbody></table></div>';
  return h;
}

function buildPackProductListTableHtml(products, emptyText) {
  var invMap = invFinishedCodeSet();
  var rows = (products || []).slice().sort(function (a, b) {
    return (Number(b.total_qty) || 0) - (Number(a.total_qty) || 0);
  });
  var h = '<div class="table-wrap pack-drawer-table-wrap"><table class="pack-drawer-table"><thead><tr>';
  h += '<th>旧物料编码</th><th>品名</th><th class="num">交货量(吨)</th><th class="num">阀口袋(吨)</th><th class="num">占比</th><th>主要包装</th><th>库存产成品</th><th></th>';
  h += '</tr></thead><tbody>';
  if (!rows.length) {
    h += '<tr><td colspan="8" style="text-align:center;color:var(--text-dim);padding:16px">' + escapeHtml(emptyText || '暂无数据') + '</td></tr>';
  } else {
    rows.forEach(function (r) {
      var code = String(r.code || '');
      var name = enrichPackProductName(r, invMap);
      var share = Number(r.main_share) || 0;
      var inInv = !!invMap[code.toUpperCase()];
      h += '<tr data-pack-product="' + escapeHtml(code) + '" data-clickable="1" title="查看客户分布">';
      h += '<td class="pack-code">' + escapeHtml(code) + '</td>';
      h += '<td>' + escapeHtml(name || '-') + '</td>';
      h += '<td class="num">' + packKgToTon(r.total_qty) + '</td>';
      h += '<td class="num">' + packKgToTon(r.main_qty) + '</td>';
      h += '<td class="num" style="color:' + packShareColor(share) + '">' + packShareText(share) + '</td>';
      h += '<td>' + escapeHtml(r.top_spec || '-') + '</td>';
      h += '<td>' + (inInv ? '有' : '无') + '</td>';
      h += '<td class="pack-row-action">客户 ›</td>';
      h += '</tr>';
    });
  }
  h += '</tbody></table></div>';
  h += '<p style="font-size:11px;color:var(--text-dim);margin-top:10px">点击产品行查看客户分布（含规格标签）</p>';
  return h;
}

function buildPackDrawerFilterBarHtml(ctx) {
  var trade = packUnifyState.trade || 'all';
  var h = '<div class="pack-filter-bar pack-drawer-filter" onclick="event.stopPropagation()">';
  h += '<span class="pack-filter-label">渠道</span>';
  ['all', 'domestic', 'export', 'other'].forEach(function (k) {
    h += '<button type="button" class="btn btn-sm' + (trade === k ? ' btn-primary' : '') + '" onclick="packApplyFilters({trade:\'' + k + '\'})">' + PACK_TRADE_LABEL[k] + '</button>';
  });
  var opts = getPackSalesGroupOptions();
  h += '<span class="pack-filter-label" style="margin-left:8px">销售组</span>';
  h += '<select class="pack-sg-select" onchange="packApplyFilters({salesGroup:this.value})">';
  h += '<option value="">全部销售</option>';
  opts.forEach(function (name) {
    h += '<option value="' + escapeHtml(name) + '"' + (packUnifyState.salesGroup === name ? ' selected' : '') + '>' + escapeHtml(name) + '</option>';
  });
  h += '</select>';
  if (packUnifyState.salesGroup || trade !== 'all') {
    h += '<button type="button" class="btn btn-sm" onclick="clearPackUnifyFilters()">清除</button>';
  }
  if (ctx) h += '<span style="font-size:11px;color:var(--text-muted);margin-left:4px">' + escapeHtml(ctx) + '</span>';
  h += '</div>';
  return h;
}

function openPackKpiDrawer(kind) {
  packUnifyState._drawerKind = kind || '';
  packUnifyState._drawerProductCode = '';
  packUnifyState._drawerSalesName = '';
  var products = getPackFilteredProductsRaw();
  var summary = getPackViewSummary(products);
  var forms = summary.forms || [];
  var title = '';
  var body = buildPackDrawerFilterBarHtml('与主表同步筛选');

  if (kind === 'zero') {
    var zeros = products.filter(function (p) {
      return (Number(p.main_share) || 0) <= 0.01 && (Number(p.total_qty) || 0) > 0;
    });
    title = '零阀口袋产品 · ' + zeros.length + ' 个';
    body += '<p style="font-size:12px;color:var(--text-dim);margin:10px 0">尚无 10KG阀口袋交货的产成品</p>';
    body += buildPackProductListTableHtml(zeros, '当前筛选下无零阀口袋产品');
  } else if (kind === 'full') {
    var fulls = products.filter(function (p) { return (Number(p.main_share) || 0) >= 99.99; });
    title = '全阀口袋产品 · ' + fulls.length + ' 个';
    body += '<p style="font-size:12px;color:var(--text-dim);margin:10px 0">阀口袋占比 ≥ 100%</p>';
    body += buildPackProductListTableHtml(fulls, '当前筛选下无全阀口袋产品');
  } else if (kind === 'forms') {
    title = '包装形式 · ' + forms.length + ' 种';
    body += '<div class="table-wrap pack-drawer-table-wrap" style="margin-top:10px"><table class="pack-drawer-table"><thead><tr><th>生产包装规格</th><th class="num">交货量(吨)</th><th class="num">占比</th><th>类型</th></tr></thead><tbody>';
    if (!forms.length) {
      body += '<tr><td colspan="4" style="text-align:center;color:var(--text-dim);padding:16px">暂无数据</td></tr>';
    } else {
      forms.forEach(function (f) {
        body += '<tr>';
        body += '<td>' + escapeHtml(f.spec) + '</td>';
        body += '<td class="num">' + packKgToTon(f.qty) + '</td>';
        body += '<td class="num">' + packShareText(f.share) + '</td>';
        body += '<td>' + (f.is_main ? '<span style="color:var(--success)">主包装</span>' : '其他') + '</td>';
        body += '</tr>';
      });
    }
    body += '</tbody></table></div>';
  } else if (kind === 'products') {
    title = '产品列表 · ' + products.length + ' 个';
    body += '<div style="margin-top:10px">' + buildPackProductListTableHtml(products, '暂无产品') + '</div>';
  } else {
    packUnifyState._drawerKind = '';
    return;
  }

  openDrawer(title, body);
  bindPackDrawerClicks();
}

function packFilterHintHtml() {
  var parts = [];
  parts.push(PACK_TRADE_LABEL[packUnifyState.trade] || '全部');
  if (packUnifyState.salesGroup) parts.push('销售：' + packUnifyState.salesGroup);
  return '<div style="font-size:11px;color:var(--text-muted);margin-bottom:10px">筛选：' + escapeHtml(parts.join(' · ')) + '</div>';
}

function findPackProductByCode(code) {
  var key = String(code || '').toUpperCase();
  var rows = getPackFilteredProductsRaw();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].code || '').toUpperCase() === key) return rows[i];
  }
  var all = ((packUnifyState.data && packUnifyState.data.products) || []);
  for (var j = 0; j < all.length; j++) {
    if (String(all[j].code || '').toUpperCase() === key) {
      // 无筛选切片时仍展示全量客户，但标提示
      return all[j];
    }
  }
  return null;
}

function openPackProductCustomerDrawer(code) {
  var invMap = invFinishedCodeSet();
  var product = findPackProductByCode(code);
  if (!product) {
    openDrawer('客户分布', '<p style="color:var(--text-dim)">未找到产品 ' + escapeHtml(code) + '</p>');
    return;
  }
  packUnifyState._drawerKind = '';
  packUnifyState._drawerSalesName = '';
  packUnifyState._drawerProductCode = String(product.code || '');
  var name = enrichPackProductName(product, invMap);
  var customers = (product.customers || []).filter(packCustomerMatchesFilter);
  if (packUnifyState.onlyZeroCust) {
    customers = customers.filter(function (c) { return (Number(c.main_share) || 0) <= 0.01; });
  }
  customers = customers.slice().sort(function (a, b) {
    return (Number(b.total_qty) || 0) - (Number(a.total_qty) || 0);
  });

  var title = escapeHtml(product.code) + (name ? (' · ' + escapeHtml(name)) : '') + ' · 阀口袋 ' + packShareText(product.main_share);
  var h = buildPackDrawerFilterBarHtml('客户随筛选变化');
  h += '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:12px 0">';
  h += '<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">交货量</span><br><strong style="font-size:16px">' + packKgToTon(product.total_qty) + ' 吨</strong></div>';
  h += '<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">阀口袋</span><br><strong style="font-size:16px;color:var(--success)">' + packKgToTon(product.main_qty) + ' 吨</strong></div>';
  h += '<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">占比</span><br><strong style="font-size:16px;color:' + packShareColor(product.main_share) + '">' + packShareText(product.main_share) + '</strong></div>';
  h += '</div>';
  h += '<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;flex-wrap:wrap">';
  h += '<span style="font-size:13px;font-weight:600">客户分布 · ' + customers.length + ' 个</span>';
  h += '<label style="font-size:12px;color:var(--text-dim);display:flex;align-items:center;gap:6px;margin-left:auto"><input type="checkbox" ' + (packUnifyState.onlyZeroCust ? 'checked ' : '') + 'onchange="togglePackOnlyZeroCust(this.checked)">仅看无阀口袋客户</label>';
  h += '</div>';
  h += '<div class="table-wrap pack-drawer-table-wrap"><table class="pack-drawer-table"><thead><tr><th>客户</th><th>销售</th><th>渠道</th><th class="num">交货量(吨)</th><th class="num">阀口袋(吨)</th><th class="num">占比</th><th>主要包装</th><th>标签</th></tr></thead><tbody>';
  if (!customers.length) {
    h += '<tr><td colspan="8" style="text-align:center;color:var(--text-dim);padding:16px">当前筛选下无客户</td></tr>';
  } else {
    customers.forEach(function (c) {
      var tag = packValveTag(c.main_share, c.top_spec);
      h += '<tr>';
      h += '<td>' + escapeHtml(c.name || '-') + (c.sold_to ? ('<div style="font-size:10px;color:var(--text-muted)">' + escapeHtml(c.sold_to) + '</div>') : '') + '</td>';
      h += '<td>' + escapeHtml(c.sales_group_name || c.sales_group || '-') + '</td>';
      h += '<td>' + escapeHtml(PACK_TRADE_LABEL[c.trade] || c.trade || '-') + '</td>';
      h += '<td class="num">' + packKgToTon(c.total_qty) + '</td>';
      h += '<td class="num">' + packKgToTon(c.main_qty) + '</td>';
      h += '<td class="num" style="color:' + packShareColor(c.main_share) + '">' + packShareText(c.main_share) + '</td>';
      h += '<td>' + escapeHtml(c.top_spec || '-') + '</td>';
      h += '<td><span class="' + tag.cls + '">' + escapeHtml(tag.text) + '</span></td>';
      h += '</tr>';
    });
  }
  h += '</tbody></table></div>';
  openDrawer(title, h);
  bindPackDrawerClicks();
}

function setPackOnlyZeroCust(checked) {
  packUnifyState.onlyZeroCust = !!checked;
}

function togglePackOnlyZeroCust(checked) {
  packUnifyState.onlyZeroCust = !!checked;
  openPackProductCustomerDrawer(packUnifyState._drawerProductCode || '');
}

/** 销售详情：其名下产品阀口袋占比，可继续点产品看客户 */
function openPackSalesDrawer(salesName, skipPageRender) {
  salesName = String(salesName || '').trim();
  if (!salesName) return;
  packUnifyState._drawerKind = '';
  packUnifyState._drawerProductCode = '';
  packUnifyState._drawerSalesName = salesName;
  packUnifyState.salesGroup = salesName;

  if (!skipPageRender && activeView === 'packaging') renderPackaging(true);

  var products = getPackFilteredProductsRaw();
  var summary = getPackViewSummary(products);
  var zeros = products.filter(function (p) {
    return (Number(p.main_share) || 0) <= 0.01 && (Number(p.total_qty) || 0) > 0;
  });
  var title = escapeHtml(salesName) + ' · 阀口袋 ' + packShareText(summary.main_share);
  var h = buildPackDrawerFilterBarHtml('可改渠道；点产品看客户');
  h += '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:12px 0">';
  h += '<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">交货量</span><br><strong>' + packKgToTon(summary.total_qty) + ' 吨</strong></div>';
  h += '<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">阀口袋</span><br><strong style="color:var(--success)">' + packKgToTon(summary.main_qty) + ' 吨</strong></div>';
  h += '<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">占比</span><br><strong style="color:' + packShareColor(summary.main_share) + '">' + packShareText(summary.main_share) + '</strong></div>';
  h += '<div style="background:var(--surface);border-radius:8px;padding:10px;text-align:center"><span style="font-size:11px;color:var(--text-dim)">零阀口袋产品</span><br><strong style="color:var(--danger)">' + zeros.length + ' 个</strong></div>';
  h += '</div>';
  h += '<p style="font-size:12px;color:var(--text-dim);margin:0 0 10px">产品 ' + products.length + ' 个 · 未卖阀口袋产品优先 · 已同步主表销售筛选</p>';

  var ordered = products.slice().sort(function (a, b) {
    var za = (Number(a.main_share) || 0) <= 0.01 ? 0 : 1;
    var zb = (Number(b.main_share) || 0) <= 0.01 ? 0 : 1;
    if (za !== zb) return za - zb;
    return (Number(a.main_share) || 0) - (Number(b.main_share) || 0);
  });
  h += buildPackProductListTableHtml(ordered, '该销售在当前渠道下无产品');

  openDrawer(title, h);
  bindPackDrawerClicks();
}

function bindPackDrawerClicks() {
  var body = document.getElementById('drawerBody');
  if (!body || body._packDrawerBound) return;
  body._packDrawerBound = true;
  body.addEventListener('click', function (e) {
    var row = e.target.closest('[data-pack-product]');
    if (!row) return;
    openPackProductCustomerDrawer(row.getAttribute('data-pack-product') || '');
  });
}

function renderPackUnifyCharts(summary, products) {
  var forms = (summary && summary.forms) || [];
  var formTop = forms.slice(0, 8);
  var palette = ['#3ECF8E', '#4F6EF7', '#F7B94F', '#F75E5E', '#8B5CF6', '#06B6D4', '#94A3B8', '#EC4899'];

  createChart('packForm', 'chartPackForm', function (c) {
    return new Chart(c, {
      type: 'doughnut',
      data: {
        labels: formTop.map(function (x) { return x.spec; }),
        datasets: [{
          data: formTop.map(function (x) { return x.qty; }),
          backgroundColor: formTop.map(function (x, i) {
            return x.is_main ? '#3ECF8E' : palette[i % palette.length];
          }),
          borderWidth: 0
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { bottom: 4 } },
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 }, padding: 8 } },
          tooltip: {
            callbacks: {
              label: function (ctx) {
                var row = formTop[ctx.dataIndex] || {};
                return (row.spec || '') + ' ' + packKgToTon(row.qty) + ' 吨 / ' + packShareText(row.share);
              }
            }
          }
        }
      }
    });
  });

  var gapRows = (products || [])
    .filter(function (p) { return (Number(p.total_qty) || 0) > 0; })
    .slice()
    .sort(function (a, b) {
      var sa = Number(a.main_share) || 0;
      var sb = Number(b.main_share) || 0;
      if (sa !== sb) return sa - sb;
      return (Number(b.total_qty) || 0) - (Number(a.total_qty) || 0);
    })
    .slice(0, 12);
  var invMap = invFinishedCodeSet();

  createChart('packGap', 'chartPackGap', function (c) {
    var rows = gapRows.slice().reverse();
    var labels = rows.map(function (x) {
      var n = enrichPackProductName(x, invMap);
      return x.code + (n ? (' ' + n.slice(0, 6)) : '');
    });
    var mainVals = rows.map(function (x) { return Number(x.main_share) || 0; });
    var otherVals = rows.map(function (x) { return Math.max(0, 100 - (Number(x.main_share) || 0)); });
    return new Chart(c, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          {
            label: '10KG阀口袋',
            data: mainVals,
            backgroundColor: 'rgba(62,207,142,0.8)',
            borderRadius: 0,
            stack: 'share'
          },
          {
            label: '其他包装',
            data: otherVals,
            backgroundColor: 'rgba(247,94,94,0.75)',
            borderRadius: 4,
            stack: 'share'
          }
        ]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { right: 8, bottom: 4 } },
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 }, padding: 8 } },
          tooltip: {
            callbacks: {
              title: function (items) {
                var row = rows[(items[0] && items[0].dataIndex) || 0] || {};
                return row.code + ' · 阀口袋 ' + packShareText(row.main_share);
              },
              label: function (ctx) {
                var row = rows[ctx.dataIndex] || {};
                var name = ctx.dataset.label || '';
                if (name.indexOf('阀口袋') >= 0) {
                  return '阀口袋 ' + packShareText(row.main_share) + ' · ' + packKgToTon(row.main_qty) + ' 吨';
                }
                return '其他 ' + packShareText(100 - (Number(row.main_share) || 0)) + ' · 交货 ' + packKgToTon(row.total_qty) + ' 吨';
              }
            }
          }
        },
        scales: {
          x: {
            stacked: true,
            min: 0,
            max: 100,
            ticks: { font: { size: 10 }, callback: function (v) { return v + '%'; } },
            grid: { color: 'rgba(148,163,184,0.15)' }
          },
          y: { stacked: true, ticks: { font: { size: 10 } }, grid: { display: false } }
        }
      }
    });
  });
}

function packChartBoxHtml(title, canvasId) {
  return '<div class="chart-box pack-chart-box">'
    + '<div class="pack-chart-title">' + title + '</div>'
    + '<div class="pack-chart-canvas-wrap"><canvas id="' + canvasId + '"></canvas></div>'
    + '</div>';
}

function packKpiCard(label, value, unit, color, sub, kpiKind) {
  var click = kpiKind ? ' data-pack-kpi="' + kpiKind + '" title="点击查看明细"' : '';
  var hint = kpiKind ? '<span class="pack-kpi-hint">展开 ›</span>' : '';
  return '<div class="kpi-card ' + color + '"' + click + '>'
    + '<div class="kpi-label">' + label + hint + '</div>'
    + '<div class="kpi-value">' + value + '<span style="font-size:12px;font-weight:400"> ' + unit + '</span></div>'
    + '<div class="kpi-sub">' + sub + '</div></div>';
}

function buildPackFilterBarHtml() {
  var trade = packUnifyState.trade || 'all';
  var h = '<div class="pack-filter-bar">';
  h += '<span class="pack-filter-label">渠道</span>';
  ['all', 'domestic', 'export', 'other'].forEach(function (k) {
    h += '<button type="button" class="btn btn-sm' + (trade === k ? ' btn-primary' : '') + '" onclick="setPackUnifyTrade(\'' + k + '\')">' + PACK_TRADE_LABEL[k] + '</button>';
  });
  var opts = getPackSalesGroupOptions();
  h += '<span class="pack-filter-label" style="margin-left:8px">销售组</span>';
  h += '<select class="pack-sg-select" onchange="setPackUnifySalesGroup(this.value)">';
  h += '<option value="">全部销售</option>';
  opts.forEach(function (name) {
    h += '<option value="' + escapeHtml(name) + '"' + (packUnifyState.salesGroup === name ? ' selected' : '') + '>' + escapeHtml(name) + '</option>';
  });
  h += '</select>';
  if (packUnifyState.salesGroup || trade !== 'all') {
    h += '<button type="button" class="btn btn-sm" onclick="clearPackUnifyFilters()">清除筛选</button>';
  }
  h += '</div>';
  return h;
}

function buildPackSalesPanelHtml() {
  var groups = getPackFilteredSalesGroups();
  var tradeLabel = PACK_TRADE_LABEL[packUnifyState.trade] || '全部';
  var zeroN = groups.filter(function (s) { return s.zero_valve; }).length;
  var open = packUnifyState.salesPanelOpen;
  var h = '<div class="table-box pack-sales-panel" style="margin-top:12px">';
  h += '<div class="ship-section-head" onclick="togglePackSalesPanel()" style="border-radius:var(--radius) var(--radius) 0 0">';
  h += '<span id="packSalesPanelArrow" style="font-size:10px;color:var(--text-muted)">' + (open ? '▼' : '▶') + '</span>';
  h += '<strong style="font-size:13px">' + escapeHtml(tradeLabel) + '销售 · 阀口袋覆盖</strong>';
  h += '<span style="font-size:12px;color:var(--text-dim)">' + groups.length + ' 人 · 未卖阀口袋 <span style="color:var(--danger);font-weight:600">' + zeroN + '</span> 人</span>';
  h += '<span style="flex:1"></span>';
  h += '<span style="font-size:11px;color:var(--text-muted)">点击行展开明细</span>';
  h += '</div>';
  h += '<div id="packSalesPanelBody" style="padding:0 0 8px;' + (open ? '' : 'display:none') + '">';
  h += '<div style="padding:10px 12px 0" onclick="event.stopPropagation()">' + buildPackFilterBarHtml() + '</div>';
  h += '<div class="table-wrap pack-sales-table-wrap"><table class="pack-drawer-table"><thead><tr>';
  h += '<th>销售</th><th>渠道</th><th class="num">交货量(吨)</th><th class="num">阀口袋(吨)</th><th class="num">占比</th><th class="num">产品数</th><th>状态</th><th></th>';
  h += '</tr></thead><tbody>';
  if (!groups.length) {
    h += '<tr><td colspan="8" style="text-align:center;color:var(--text-dim);padding:14px">当前筛选下无销售数据</td></tr>';
  } else {
    groups.forEach(function (s) {
      var share = Number(s.main_share) || 0;
      var status = s.zero_valve
        ? '<span style="color:var(--danger);font-weight:600">未卖阀口袋</span>'
        : (share >= 99.99 ? '<span style="color:var(--success)">全阀口袋</span>' : '<span style="color:var(--warning)">部分</span>');
      var name = s.name || s.code || '-';
      var active = packUnifyState.salesGroup === name;
      h += '<tr data-pack-sg-detail="' + escapeHtml(name) + '" data-clickable="1" style="' + (active ? 'background:var(--surface-hover)' : '') + '" title="点击查看该销售产品与客户">';
      h += '<td style="color:var(--primary)">' + escapeHtml(name) + '</td>';
      h += '<td>' + escapeHtml(PACK_TRADE_LABEL[s.trade] || s.trade) + '</td>';
      h += '<td class="num">' + packKgToTon(s.total_qty) + '</td>';
      h += '<td class="num">' + packKgToTon(s.main_qty) + '</td>';
      h += '<td class="num" style="color:' + packShareColor(share) + '">' + packShareText(share) + '</td>';
      h += '<td class="num">' + (s.product_count || 0) + '</td>';
      h += '<td>' + status + '</td>';
      h += '<td class="pack-row-action">明细 ›</td>';
      h += '</tr>';
    });
  }
  h += '</tbody></table></div></div></div>';
  return h;
}

function renderPackaging(skipFetch) {
  var area = document.getElementById('contentArea');
  if (!area) return;
  bindPackUnifyTableEvents();
  bindPackDrawerClicks();

  if (!skipFetch && !packUnifyState.loaded && !packUnifyState.loading) {
    area.innerHTML = '<h2 style="margin-bottom:14px;font-size:17px">统一包装</h2><div class="alert-box"><h4 style="color:var(--primary)">正在读取最新交货单...</h4><p style="font-size:12px;color:var(--text-dim)">以「生产包装规格」统计 10KG阀口袋占比（对齐库存预警产成品）</p></div>';
    loadPackUnifyData(false);
    return;
  }

  var payload = packUnifyState.data;
  var src = payload && payload.source_file ? payload.source_file : '交货单';
  var rule = (payload && payload.rule) || {};
  var baseSummary = (payload && payload.summary) || {};

  var h = '<h2 style="margin-bottom:6px;font-size:17px">统一包装 <span style="font-size:11px;color:var(--text-muted)">交货单 · ' + escapeHtml(src) + '</span></h2>';
  h += '<p style="font-size:12px;color:var(--text-dim);margin:0 0 10px;line-height:1.55">口径：以交货单<strong>生产包装规格</strong>为准；主包装为<strong>10KG阀口袋</strong>。产品排除旧物料编码 ' + escapeHtml((rule.exclude_prefixes || ['PZ', 'AA', 'AB', 'MF', 'ME']).join(' / ')) + ' 开头（中间体/半成品等），对齐库存预警产成品。品名优先取《制造产品物料对照》' + (baseSummary.name_map_file ? ('（' + escapeHtml(baseSummary.name_map_file) + '，已映射 ' + (baseSummary.name_mapped_count || 0) + ' 个）') : '') + '。渠道按销售办公室描述区分内外贸。</p>';

  if (packUnifyState.loading) {
    h += '<div class="alert-box"><h4 style="color:var(--primary)">加载中...</h4></div>';
    area.innerHTML = h;
    return;
  }
  if (packUnifyState.error) {
    h += '<div class="alert-box"><h4 style="color:var(--danger)">加载失败</h4><p style="font-size:12px;color:var(--text-dim)">' + escapeHtml(packUnifyState.error) + '</p>';
    h += '<button class="btn btn-sm btn-primary" onclick="loadPackUnifyData(true)" style="margin-top:8px">重试</button></div>';
    area.innerHTML = h;
    return;
  }
  if (!payload || !((baseSummary.total_lines > 0) || ((payload.products || []).length > 0))) {
    h += '<div class="alert-box"><h4 style="color:var(--primary)">暂无包装数据</h4><p style="font-size:12px;color:var(--text-dim)">请确认交货单已导出，且含「生产包装规格」列。</p>';
    h += '<button class="btn btn-sm btn-primary" onclick="loadPackUnifyData(true)" style="margin-top:8px">重新加载</button></div>';
    area.innerHTML = h;
    return;
  }

  var filteredProducts = getPackFilteredProductsRaw();
  var summary = getPackViewSummary(filteredProducts);
  var invMap = invFinishedCodeSet();
  var invHit = 0;
  filteredProducts.forEach(function (p) {
    if (invMap[String(p.code || '').toUpperCase()]) invHit++;
  });

  h += buildPackFilterBarHtml();

  h += '<div class="kpi-row" style="grid-template-columns:repeat(4,1fr);margin-top:10px">';
  h += packKpiCard('整体阀口袋占比', packShareText(summary.main_share), '', (Number(summary.main_share) || 0) >= 70 ? 'primary' : 'warning', '10KG阀口袋交货量 / 产成品交货总量');
  h += packKpiCard('阀口袋交货量', packKgToTon(summary.main_qty), '吨', 'success', '生产包装规格=10KG阀口袋');
  h += packKpiCard('产成品交货量', packKgToTon(summary.total_qty), '吨', 'primary', '已排除中间体等编码');
  h += packKpiCard('产品数', String(summary.product_count || 0), '个', 'purple', '库存产成品命中 ' + invHit + ' 个 · 点击展开', 'products');
  h += '</div>';

  h += '<div class="kpi-row" style="grid-template-columns:repeat(4,1fr);margin-top:8px">';
  h += packKpiCard('全阀口袋产品', String(summary.full_main_count || 0), '个', 'success', '占比 ≥ 100% · 点击展开', 'full');
  h += packKpiCard('零阀口袋产品', String(summary.zero_main_count || 0), '个', 'danger', '尚无 10KG阀口袋 · 点击展开', 'zero');
  h += packKpiCard('包装形式数', String(summary.form_count || 0), '种', 'primary', '生产包装规格去重 · 点击展开', 'forms');
  h += packKpiCard('交货行数', String(summary.total_lines || 0), '行', 'primary', '已过滤空白规格 / 排除编码');
  h += '</div>';

  h += '<div class="pack-chart-row">';
  h += packChartBoxHtml('包装规格构成（按交货量）', 'chartPackForm');
  h += packChartBoxHtml('阀口袋占比偏低产品 TOP12（绿=阀口袋 / 红=其他）', 'chartPackGap');
  h += '</div>';

  h += buildPackSalesPanelHtml();

  h += '<div class="table-box" id="packProductSection" style="margin-top:12px">';
  h += '<div style="display:flex;align-items:center;gap:12px;padding:12px 16px 8px;flex-wrap:wrap">';
  h += '<h3 style="font-size:14px;margin:0;padding:0">分产品阀口袋占比</h3>';
  h += '<span id="packProductCount" style="font-size:12px;color:var(--text-dim)"></span>';
  h += '<div style="flex:1"></div>';
  h += '<input id="packSearchInput" type="text" value="' + escapeHtml(packUnifyState.keyword) + '" oninput="setPackUnifyKeyword(this.value)" placeholder="搜索旧物料编码 / 品名" style="width:min(260px,100%);padding:7px 10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
  h += '<label style="font-size:12px;color:var(--text-dim);display:flex;align-items:center;gap:6px;white-space:nowrap"><input type="checkbox" ' + (packUnifyState.onlyGap ? 'checked ' : '') + 'onchange="setPackUnifyOnlyGap(this.checked)">仅看未全阀口袋</label>';
  h += '<button class="btn btn-sm" onclick="loadPackUnifyData(true)">刷新</button>';
  h += '</div>';
  h += '<div id="packProductTableRoot">' + buildPackProductTableHtml() + '</div>';
  h += '</div>';

  area.innerHTML = h;
  var countEl = document.getElementById('packProductCount');
  if (countEl) {
    var n = getPackDisplayProducts().length;
    countEl.textContent = '当前显示 ' + n + ' / ' + filteredProducts.length + ' 个产品，点击行看客户分布，点击表头可排序';
  }
  renderPackUnifyCharts(summary, filteredProducts);
}
