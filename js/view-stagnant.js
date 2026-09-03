// ============================================================
// 呆滞品管理：评估类分类 + 库龄区间轴可视化 + 物料/系列下钻
// ============================================================
var stagnantState = {
  category: 'all',
  family: 'all',
  keyword: '',
  metric: 'amount', // amount | qty
  sortCol: 'amount',
  sortDir: 'desc',
  page: 1,
  pageSize: 40
};

var STAGNANT_AGE_COLORS = [
  '#3ECF8E', '#6BCB77', '#F7B94F', '#F59E0B',
  '#F97316', '#F75E5E', '#DC2626', '#991B1B'
];
var STAGNANT_AGE_KEY_INDEX = {
  lt30: 0, d30_60: 1, d60_90: 2, d90_180: 3,
  d180_365: 4, y1_2: 5, y2_3: 6, y3p: 7
};
var STAGNANT_CAT_COLORS = [
  '#3B82F6', '#8B5CF6', '#06B6D4', '#10B981',
  '#F59E0B', '#EF4444', '#EC4899', '#64748B',
  '#14B8A6', '#A855F7', '#84CC16'
];

function getStagnantData(){
  return (store && store.stagnant) || { loaded:false, summary:{}, ageBuckets:[], categories:[], materials:[], turnover:{loaded:false,months:[],latest:null} };
}
function getStagnantTurnover(){
  var data = getStagnantData();
  return (data && data.turnover) || { loaded:false, months:[], latest:null, history:[] };
}
function stagnantWan(n){
  return (Number(n)||0) / 10000;
}
function fmtStagnantWan(n, d){
  return fmt(stagnantWan(n), d == null ? 1 : d);
}
function fmtStagnantQty(n){
  var v = Number(n)||0;
  if(Math.abs(v) >= 1000) return fmt(v/1000, 1) + 't';
  return fmt(v, 0) + 'kg';
}
function stagnantAgeColor(idxOrKey){
  if(typeof idxOrKey === 'string'){
    var ki = STAGNANT_AGE_KEY_INDEX[idxOrKey];
    return STAGNANT_AGE_COLORS[ki != null ? ki : 0] || '#94A3B8';
  }
  return STAGNANT_AGE_COLORS[idxOrKey] || '#94A3B8';
}
function isStagnantAgeBucket(b){
  if(!b) return false;
  if(typeof b.stagnant === 'boolean') return b.stagnant;
  return !!STAGNANT_AGE_KEY_INDEX[b.key] && STAGNANT_AGE_KEY_INDEX[b.key] >= 4;
}
function matStagnantAmount(m){
  if(!m) return 0;
  if(m.amount != null) return Number(m.amount)||0;
  return (m.ageBuckets||[]).reduce(function(s,b){ return s + (isStagnantAgeBucket(b) ? (Number(b.amount)||0) : 0); }, 0);
}
function stagnantCatColor(idx){
  return STAGNANT_CAT_COLORS[idx % STAGNANT_CAT_COLORS.length];
}
function setStagnantCategory(cat){
  stagnantState.category = String(cat || 'all');
  stagnantState.family = 'all';
  stagnantState.page = 1;
  renderStagnant();
}
function setStagnantFamily(fam){
  stagnantState.family = String(fam || 'all');
  stagnantState.page = 1;
  renderStagnant(true);
}
function setStagnantKeyword(val){
  stagnantState.keyword = String(val || '');
  stagnantState.page = 1;
  renderStagnant(true);
}
function setStagnantMetric(metric){
  stagnantState.metric = metric === 'qty' ? 'qty' : 'amount';
  renderStagnant();
}
function setStagnantPage(p){
  stagnantState.page = Math.max(1, Number(p)||1);
  renderStagnant(true);
}
function toggleStagnantSort(col){
  if(stagnantState.sortCol === col){
    stagnantState.sortDir = stagnantState.sortDir === 'desc' ? 'asc' : 'desc';
  }else{
    stagnantState.sortCol = col;
    stagnantState.sortDir = 'desc';
  }
  renderStagnant(true);
}

function getStagnantFilteredMaterials(){
  var data = getStagnantData();
  var items = (data.materials || []).slice();
  var cat = stagnantState.category;
  var fam = stagnantState.family;
  var kw = String(stagnantState.keyword || '').trim().toLowerCase();
  if(cat && cat !== 'all'){
    items = items.filter(function(m){ return m.category === cat; });
  }
  if(fam && fam !== 'all'){
    items = items.filter(function(m){ return m.family === fam; });
  }
  if(kw){
    items = items.filter(function(m){
      var text = [m.code, m.name, m.family, m.category].join(' ').toLowerCase();
      return text.indexOf(kw) >= 0;
    });
  }
  var col = stagnantState.sortCol;
  var dir = stagnantState.sortDir === 'asc' ? 1 : -1;
  items.sort(function(a, b){
    var av = a[col], bv = b[col];
    if(col === 'amount' || col === 'qty' || col === 'rows' || col === 'maxAge'){
      return ((Number(av)||0) - (Number(bv)||0)) * dir;
    }
    return String(av||'').localeCompare(String(bv||''), 'zh') * dir;
  });
  return items;
}

function getActiveStagnantCategory(){
  var data = getStagnantData();
  var cat = stagnantState.category;
  if(!cat || cat === 'all') return null;
  return (data.categories || []).find(function(c){ return c.name === cat; }) || null;
}

function openStagnantMaterialDrawer(code, category){
  var data = getStagnantData();
  var mat = (data.materials || []).find(function(m){
    return m.code === code && (!category || m.category === category);
  });
  if(!mat) return;
  var buckets = mat.ageBuckets || [];
  var h = '<div style="font-size:12px;color:var(--text-dim);margin-bottom:12px">';
  h += escapeHtml(mat.category || '') + ' · ' + escapeHtml(mat.family || '其他');
  h += ' · 批次行 ' + (mat.rows||0) + ' · 最长库龄 ' + (mat.maxAge||0) + ' 天';
  h += '</div>';
  h += '<div class="kpi-row" style="grid-template-columns:repeat(3,1fr);margin-bottom:14px">';
  h += '<div class="kpi-card danger"><div class="kpi-label">呆滞金额(≥180天)</div><div class="kpi-value">'+fmtStagnantWan(mat.amount)+'<span style="font-size:12px;font-weight:400"> 万元</span></div></div>';
  h += '<div class="kpi-card primary"><div class="kpi-label">呆滞数量</div><div class="kpi-value" style="font-size:18px">'+fmtStagnantQty(mat.qty)+'</div></div>';
  h += '<div class="kpi-card warning"><div class="kpi-label">库存全量</div><div class="kpi-value" style="font-size:18px">'+fmtStagnantWan(mat.stockAmount != null ? mat.stockAmount : mat.amount)+'万</div></div>';
  h += '</div>';
  h += '<div class="chart-box" style="height:220px;margin-bottom:14px"><h3>库龄金额分布（红系=呆滞≥180天）</h3><div style="height:170px;position:relative"><canvas id="chartStagMatAge"></canvas></div></div>';
  h += '<div class="table-box"><h3>库龄区间明细</h3><div class="table-wrap pack-drawer-table-wrap"><table class="stag-table"><thead><tr>';
  h += '<th>库龄区间</th><th>口径</th><th class="num">数量</th><th class="num">金额(万)</th><th class="num">占比</th></tr></thead><tbody>';
  var totalAmt = Number(mat.stockAmount != null ? mat.stockAmount : mat.amount)||0;
  if(!totalAmt) totalAmt = (buckets||[]).reduce(function(s,b){ return s+(Number(b.amount)||0); },0);
  buckets.forEach(function(b){
    if(!(b.amount||b.qty)) return;
    var pct = totalAmt > 0 ? ((b.amount||0)/totalAmt*100) : 0;
    var stag = isStagnantAgeBucket(b);
    h += '<tr'+(stag?' style="background:rgba(239,68,68,0.06)"':'')+'><td><span class="stag-age-dot" style="background:'+stagnantAgeColor(b.key)+'"></span>'+escapeHtml(b.label)+'</td>';
    h += '<td>'+(stag?'<span style="color:var(--danger)">呆滞</span>':'正常')+'</td>';
    h += '<td class="num">'+fmtStagnantQty(b.qty)+'</td>';
    h += '<td class="num">'+fmtStagnantWan(b.amount)+'</td>';
    h += '<td class="num">'+fmt(pct,1)+'%</td></tr>';
  });
  h += '</tbody></table></div></div>';
  openDrawer(escapeHtml(mat.code) + ' · ' + escapeHtml((mat.name||'').slice(0,40)), h);
  setTimeout(function(){
    var canvas = document.getElementById('chartStagMatAge');
    if(!canvas || typeof Chart === 'undefined') return;
    if(window._drawerChart){ try{ window._drawerChart.destroy(); }catch(e){} }
    var labels = buckets.map(function(b){ return b.label; });
    var vals = buckets.map(function(b){ return stagnantWan(b.amount); });
    window._drawerChart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{
          label: '金额(万元)',
          data: vals,
          backgroundColor: buckets.map(function(b){ return stagnantAgeColor(b.key); }),
          borderRadius: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { font: { size: 10 }, maxRotation: 40 }, grid: { display: false } },
          y: { ticks: { font: { size: 10 } }, grid: { color: 'rgba(148,163,184,0.15)' } }
        }
      }
    });
  }, 40);
}

function renderStagnantCharts(data, activeCat){
  var ageBuckets = (activeCat ? activeCat.ageBuckets : data.ageBuckets) || [];
  var categories = data.categories || [];
  var metric = stagnantState.metric;
  var isAmt = metric === 'amount';
  var ageVals = ageBuckets.map(function(b){ return isAmt ? stagnantWan(b.amount) : (Number(b.qty)||0)/1000; });
  var ageUnit = isAmt ? '万元' : '吨';

  createChart('stagAge', 'chartStagAge', function(c){
    return new Chart(c, {
      type: 'bar',
      data: {
        labels: ageBuckets.map(function(b){ return b.label; }),
        datasets: [{
          label: isAmt ? '呆滞金额(万元)' : '库存数量(吨)',
          data: ageVals,
          backgroundColor: ageBuckets.map(function(b, i){ return stagnantAgeColor(b.key || i); }),
          borderRadius: 5,
          borderSkipped: false
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: function(ctx){
                var b = ageBuckets[ctx.dataIndex] || {};
                var tag = isStagnantAgeBucket(b) ? '【呆滞】' : '【未满180天】';
                return [
                  tag+(isAmt ? ('金额 '+fmtStagnantWan(b.amount)+' 万元') : ('数量 '+fmtStagnantQty(b.qty))),
                  '批次行 '+(b.rows||0)
                ];
              }
            }
          }
        },
        scales: {
          x: {
            title: { display: true, text: '库龄区间', font: { size: 11 }, color: '#94A3B8' },
            ticks: { font: { size: 10 }, maxRotation: 35, minRotation: 0 },
            grid: { display: false }
          },
          y: {
            title: { display: true, text: ageUnit, font: { size: 11 }, color: '#94A3B8' },
            ticks: { font: { size: 10 } },
            grid: { color: 'rgba(148,163,184,0.15)' }
          }
        }
      }
    });
  });

  // 各类别横向条形
  var catRows = categories.slice(0, 10);
  createChart('stagCat', 'chartStagCat', function(c){
    return new Chart(c, {
      type: 'bar',
      data: {
        labels: catRows.map(function(x){ return x.name; }).reverse(),
        datasets: [{
          label: isAmt ? '金额(万元)' : '数量(吨)',
          data: catRows.map(function(x){
            return isAmt ? stagnantWan(x.amount) : (Number(x.qty)||0)/1000;
          }).reverse(),
          backgroundColor: catRows.map(function(_, i){ return stagnantCatColor(catRows.length-1-i); }).reverse(),
          borderRadius: 4
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        onClick: function(evt, els){
          if(!els || !els.length) return;
          var idx = catRows.length - 1 - els[0].index;
          var row = catRows[idx];
          if(row) setStagnantCategory(row.name);
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: function(ctx){
                var row = catRows[catRows.length - 1 - ctx.dataIndex] || {};
                return fmtStagnantWan(row.amount)+' 万元 · '+fmtStagnantQty(row.qty)+' · '+ (row.materialCount||0)+' 种物料';
              }
            }
          }
        },
        scales: {
          x: { ticks: { font: { size: 10 } }, grid: { color: 'rgba(148,163,184,0.15)' } },
          y: { ticks: { font: { size: 11 } }, grid: { display: false } }
        }
      }
    });
  });

  // 堆叠：仅呆滞库龄(≥180天) × 类别
  var topCats = categories.slice(0, 6);
  var stagAgeBuckets = (data.ageBuckets || []).filter(isStagnantAgeBucket);
  var ageLabels = stagAgeBuckets.map(function(b){ return b.label; });
  createChart('stagStack', 'chartStagStack', function(c){
    return new Chart(c, {
      type: 'bar',
      data: {
        labels: ageLabels,
        datasets: topCats.map(function(cat, i){
          var byKey = {};
          (cat.ageBuckets || []).forEach(function(b){ byKey[b.key] = b; });
          return {
            label: cat.name,
            data: stagAgeBuckets.map(function(b){
              var hit = byKey[b.key] || {};
              return isAmt ? stagnantWan(hit.amount) : (Number(hit.qty)||0)/1000;
            }),
            backgroundColor: stagnantCatColor(i),
            stack: 'age',
            borderWidth: 0
          };
        })
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } },
          tooltip: {
            callbacks: {
              footer: function(items){
                var sum = items.reduce(function(s, it){ return s + (Number(it.raw)||0); }, 0);
                return '合计 '+fmt(sum,1)+' '+ageUnit;
              }
            }
          }
        },
        scales: {
          x: {
            stacked: true,
            title: { display: true, text: '库龄区间', font: { size: 11 }, color: '#94A3B8' },
            ticks: { font: { size: 10 }, maxRotation: 35 },
            grid: { display: false }
          },
          y: {
            stacked: true,
            title: { display: true, text: ageUnit, font: { size: 11 }, color: '#94A3B8' },
            ticks: { font: { size: 10 } },
            grid: { color: 'rgba(148,163,184,0.15)' }
          }
        }
      }
    });
  });
}

function buildStagnantTurnoverSection(){
  var t = getStagnantTurnover();
  if(!t || !t.loaded || !(t.months||[]).length){
    return '<div class="chart-box" style="margin-bottom:14px">'+
      '<h3>库存周转（数量口径）</h3>'+
      '<div style="padding:14px;font-size:12px;color:var(--text-dim)">暂无可用数据。需多期 <code>26年库存报表</code> 快照 + 供应链「厂区发货」月度吨数。运行 <code>node build-data.js</code> 后刷新。</div>'+
      '</div>';
  }
  var latest = t.latest || t.months[t.months.length-1];
  var h = '<div class="chart-box stag-turnover-box" style="margin-bottom:14px">';
  h += '<div class="ship-section-head" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:0 0 10px">';
  h += '<h3 style="margin:0;padding:0">库存周转（数量口径）</h3>';
  h += '<span style="font-size:11px;color:var(--text-dim)">出库=厂区发货(吨) · 平均库存=(月初+月末)/2 · 无成本金额</span>';
  if(latest.partial) h += '<span style="font-size:11px;color:var(--warning)">当前展示月未完结，口径偏瞬时</span>';
  h += '</div>';

  h += '<div class="kpi-row" style="grid-template-columns:repeat(4,1fr);margin-bottom:12px">';
  h += kpiCard(latest.label+'周转天数', fmt(latest.turnoverDays,1), '天', 'primary',
    '平均库存 '+fmt(latest.avgStock,1)+'t ÷ 日均发货');
  h += kpiCard(latest.label+'周转次数', fmt(latest.monthTimes,2), '次/月', 'success',
    '发货 '+fmt(latest.ship,1)+'t ÷ 平均库存 '+fmt(latest.avgStock,1)+'t');
  h += kpiCard('年化周转次数', fmt(latest.annualTimes,1), '次/年', 'warning',
    '按月次数×12 估算');
  h += kpiCard('平均库存', fmt(latest.avgStock,1), '吨', 'primary',
    (latest.beginApprox?'期初近似 ':'')+escapeHtml(latest.beginDate||'')+' → '+escapeHtml(latest.endDate||''));
  h += '</div>';

  h += '<div class="charts-row" style="grid-template-columns:1.2fr 1fr;margin-bottom:0">';
  h += '<div style="height:240px;position:relative"><canvas id="chartStagTurnover"></canvas></div>';
  h += '<div class="table-wrap pack-drawer-table-wrap" style="max-height:240px">';
  h += '<table class="stag-table"><thead><tr>';
  h += '<th>月份</th><th class="num">发货(t)</th><th class="num">均库存(t)</th><th class="num">天数</th><th class="num">次数</th><th class="num">年化</th></tr></thead><tbody>';
  (t.months||[]).slice().reverse().forEach(function(m){
    h += '<tr'+(m.partial?' style="opacity:0.75"':'')+'>';
    h += '<td>'+escapeHtml(m.label)+(m.partial?' <span style="color:var(--warning);font-size:10px">未完</span>':'')+'</td>';
    h += '<td class="num">'+fmt(m.ship,1)+'</td>';
    h += '<td class="num">'+fmt(m.avgStock,1)+'</td>';
    h += '<td class="num">'+fmt(m.turnoverDays,1)+'</td>';
    h += '<td class="num">'+fmt(m.monthTimes,2)+'</td>';
    h += '<td class="num">'+fmt(m.annualTimes,1)+'</td>';
    h += '</tr>';
  });
  h += '</tbody></table></div></div>';
  h += '<div style="font-size:11px;color:var(--text-dim);margin-top:8px">月初=上月末库存快照；月末=当月最后一份库存报表。快照 '+((t.history||[]).length)+' 期 · '+escapeHtml(t.formula||'')+'</div>';
  h += '</div>';
  return h;
}

function renderStagnantTurnoverChart(){
  var t = getStagnantTurnover();
  var months = (t && t.months) || [];
  if(!months.length || typeof Chart === 'undefined') return;
  createChart('stagTurnover', 'chartStagTurnover', function(c){
    return new Chart(c, {
      type: 'line',
      data: {
        labels: months.map(function(m){ return m.label+(m.partial?'*':''); }),
        datasets: [
          {
            label: '周转天数',
            data: months.map(function(m){ return m.turnoverDays; }),
            borderColor: '#3B82F6',
            backgroundColor: 'rgba(59,130,246,0.12)',
            tension: 0.25,
            yAxisID: 'y',
            fill: true,
            pointRadius: 3
          },
          {
            label: '年化次数',
            data: months.map(function(m){ return m.annualTimes; }),
            borderColor: '#F59E0B',
            backgroundColor: 'transparent',
            tension: 0.25,
            yAxisID: 'y1',
            borderDash: [5,4],
            pointRadius: 3
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } },
          tooltip: {
            callbacks: {
              afterBody: function(items){
                var idx = items && items[0] ? items[0].dataIndex : -1;
                var m = months[idx];
                if(!m) return [];
                return [
                  '发货 '+fmt(m.ship,1)+'t · 均库存 '+fmt(m.avgStock,1)+'t',
                  '月初 '+m.beginDate+' → 月末 '+m.endDate+(m.partial?'（月未完）':'')
                ];
              }
            }
          }
        },
        scales: {
          x: { ticks: { font: { size: 10 } }, grid: { display: false } },
          y: {
            position: 'left',
            title: { display: true, text: '天数', font: { size: 10 }, color: '#94A3B8' },
            ticks: { font: { size: 10 } },
            grid: { color: 'rgba(148,163,184,0.15)' }
          },
          y1: {
            position: 'right',
            title: { display: true, text: '次/年', font: { size: 10 }, color: '#94A3B8' },
            ticks: { font: { size: 10 } },
            grid: { display: false }
          }
        }
      }
    });
  });
}

function buildStagnantCategoryCards(data){
  var cats = data.categories || [];
  var total = Number((data.summary||{}).totalAmount)||0;
  var h = '<div class="stag-cat-grid">';
  h += '<div class="stag-cat-card'+(stagnantState.category==='all'?' active':'')+'" data-stag-cat="all">';
  h += '<div class="stag-cat-name">全部类别</div>';
  h += '<div class="stag-cat-amt">'+fmtStagnantWan(total)+'<span> 万元</span></div>';
  h += '<div class="stag-cat-sub">'+cats.length+' 类 · '+(data.summary.materialCount||0)+' 种物料</div>';
  h += '</div>';
  cats.forEach(function(c, i){
    var pct = total > 0 ? ((c.amount||0)/total*100) : 0;
    h += '<div class="stag-cat-card'+(stagnantState.category===c.name?' active':'')+'" data-stag-cat="'+escapeHtml(c.name)+'" style="--stag-accent:'+stagnantCatColor(i)+'">';
    h += '<div class="stag-cat-name">'+escapeHtml(c.name)+'</div>';
    h += '<div class="stag-cat-amt">'+fmtStagnantWan(c.amount)+'<span> 万元</span></div>';
    h += '<div class="stag-cat-sub">占比 '+fmt(pct,1)+'% · '+(c.materialCount||0)+' 种 · '+(c.rows||0)+' 行</div>';
    h += '<div class="stag-cat-bar"><i style="width:'+Math.min(100,pct)+'%;background:'+stagnantCatColor(i)+'"></i></div>';
    h += '</div>';
  });
  h += '</div>';
  return h;
}

function buildStagnantFamilyBar(activeCat){
  if(!activeCat || !(activeCat.families||[]).length) return '';
  var families = activeCat.families.slice(0, 12);
  var total = Number(activeCat.amount)||0;
  var h = '<div class="stag-family-bar">';
  h += '<span class="stag-filter-label">系列归类</span>';
  h += '<button type="button" class="stag-chip'+(stagnantState.family==='all'?' active':'')+'" data-stag-fam="all">全部</button>';
  families.forEach(function(f){
    var pct = total > 0 ? ((f.amount||0)/total*100) : 0;
    h += '<button type="button" class="stag-chip'+(stagnantState.family===f.name?' active':'')+'" data-stag-fam="'+escapeHtml(f.name)+'" title="'+fmtStagnantWan(f.amount)+' 万元 · '+fmt(pct,1)+'%">';
    h += escapeHtml(f.name)+' <em>'+fmtStagnantWan(f.amount)+'万</em></button>';
  });
  h += '</div>';
  return h;
}

function buildStagnantMaterialTable(items){
  var totalPages = Math.max(1, Math.ceil(items.length / stagnantState.pageSize));
  if(stagnantState.page > totalPages) stagnantState.page = totalPages;
  var start = (stagnantState.page - 1) * stagnantState.pageSize;
  var pageItems = items.slice(start, start + stagnantState.pageSize);
  var sortMark = function(col){
    if(stagnantState.sortCol !== col) return '';
    return stagnantState.sortDir === 'asc' ? ' ↑' : ' ↓';
  };
  var h = '<div class="table-box stag-table-panel">';
  h += '<div class="ship-section-head" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 16px">';
  h += '<h3 style="margin:0;padding:0">呆滞物料明细</h3>';
  h += '<span style="font-size:11px;color:var(--text-dim)">≥180天 · 共 '+items.length+' 种</span>';
  h += '<input id="stagKeywordInput" type="text" class="stag-search" value="'+escapeHtml(stagnantState.keyword)+'" placeholder="搜索物料编码 / 品名 / 系列">';
  h += '</div>';
  h += '<div class="table-wrap pack-drawer-table-wrap stag-table-wrap">';
  h += '<table class="stag-table"><thead><tr>';
  h += '<th data-stag-sort="code">物料'+sortMark('code')+'</th>';
  h += '<th data-stag-sort="name">物料描述'+sortMark('name')+'</th>';
  h += '<th data-stag-sort="category">评估类'+sortMark('category')+'</th>';
  h += '<th data-stag-sort="family">系列'+sortMark('family')+'</th>';
  h += '<th class="num" data-stag-sort="qty">呆滞数量'+sortMark('qty')+'</th>';
  h += '<th class="num" data-stag-sort="amount">呆滞金额(万)'+sortMark('amount')+'</th>';
  h += '<th class="num" data-stag-sort="maxAge">最长库龄'+sortMark('maxAge')+'</th>';
  h += '<th class="num" data-stag-sort="rows">批次数'+sortMark('rows')+'</th>';
  h += '</tr></thead><tbody>';
  if(!pageItems.length){
    h += '<tr><td colspan="8" style="text-align:center;color:var(--text-dim);padding:24px">无匹配物料</td></tr>';
  }
  pageItems.forEach(function(m){
    h += '<tr class="stag-row" data-stag-mat="'+escapeHtml(m.code)+'" data-stag-mat-cat="'+escapeHtml(m.category||'')+'">';
    h += '<td class="mono">'+escapeHtml(m.code||'')+'</td>';
    h += '<td class="stag-name">'+escapeHtml(m.name||'')+'</td>';
    h += '<td>'+escapeHtml(m.category||'')+'</td>';
    h += '<td>'+escapeHtml(m.family||'')+'</td>';
    h += '<td class="num">'+fmtStagnantQty(m.qty)+'</td>';
    h += '<td class="num"><strong>'+fmtStagnantWan(m.amount)+'</strong></td>';
    h += '<td class="num">'+(m.maxAge||0)+'天</td>';
    h += '<td class="num">'+(m.rows||0)+'</td>';
    h += '</tr>';
  });
  h += '</tbody></table></div>';
  if(totalPages > 1){
    h += '<div class="stag-pager">';
    h += '<button type="button" class="btn btn-sm" data-stag-page="'+(stagnantState.page-1)+'"'+(stagnantState.page<=1?' disabled':'')+'>上一页</button>';
    h += '<span>第 '+stagnantState.page+' / '+totalPages+' 页</span>';
    h += '<button type="button" class="btn btn-sm" data-stag-page="'+(stagnantState.page+1)+'"'+(stagnantState.page>=totalPages?' disabled':'')+'>下一页</button>';
    h += '</div>';
  }
  h += '</div>';
  return h;
}

function bindStagnantEvents(){
  var area = document.getElementById('contentArea');
  if(!area || area._stagBound) return;
  area._stagBound = true;
  area.addEventListener('click', function(e){
    if(activeView !== 'stagnant') return;
    var catEl = e.target.closest('[data-stag-cat]');
    if(catEl){
      setStagnantCategory(catEl.getAttribute('data-stag-cat')||'all');
      return;
    }
    var famEl = e.target.closest('[data-stag-fam]');
    if(famEl){
      setStagnantFamily(famEl.getAttribute('data-stag-fam')||'all');
      return;
    }
    var metricEl = e.target.closest('[data-stag-metric]');
    if(metricEl){
      setStagnantMetric(metricEl.getAttribute('data-stag-metric')||'amount');
      return;
    }
    var sortEl = e.target.closest('[data-stag-sort]');
    if(sortEl){
      toggleStagnantSort(sortEl.getAttribute('data-stag-sort')||'amount');
      return;
    }
    var pageEl = e.target.closest('[data-stag-page]');
    if(pageEl && !pageEl.disabled){
      setStagnantPage(pageEl.getAttribute('data-stag-page'));
      return;
    }
    var rowEl = e.target.closest('[data-stag-mat]');
    if(rowEl){
      openStagnantMaterialDrawer(rowEl.getAttribute('data-stag-mat')||'', rowEl.getAttribute('data-stag-mat-cat')||'');
    }
  });
  area.addEventListener('input', function(e){
    if(activeView !== 'stagnant') return;
    if(e.target && e.target.id === 'stagKeywordInput'){
      if(window._stagKwTimer) clearTimeout(window._stagKwTimer);
      window._stagKwTimer = setTimeout(function(){
        setStagnantKeyword(e.target.value);
      }, 280);
    }
  });
}

function renderStagnant(keepScroll){
  bindStagnantEvents();
  var area = document.getElementById('contentArea');
  if(!area) return;
  var data = getStagnantData();
  if(!data.loaded){
    area.innerHTML = '<h2 style="margin-bottom:14px;font-size:17px">呆滞品管理</h2>'+
      '<div class="alert-box"><h4>暂无呆滞品数据</h4><p style="font-size:12px;color:var(--text-dim)">请将 SAP 导出放到 <code>1.数据源/呆滞品/</code> 后运行 <code>node build-data.js</code></p></div>';
    return;
  }

  var scrollY = keepScroll ? (area.scrollTop || 0) : 0;
  var sum = data.summary || {};
  var activeCat = getActiveStagnantCategory();
  var materials = getStagnantFilteredMaterials();
  var scopeLabel = activeCat ? activeCat.name : '全部类别';

  var h = '<h2 style="margin-bottom:14px;font-size:17px">呆滞品管理 <span style="font-size:11px;color:var(--text-muted)">来源: '+escapeHtml(data.fileName||'EXPORT')+' · <strong style="color:var(--danger)">口径：库龄≥180天</strong></span></h2>';

  h += '<div class="kpi-row" style="grid-template-columns:repeat(4,1fr)">';
  h += kpiCard('呆滞总金额', fmtStagnantWan(sum.totalAmount), '万元', 'danger', '≥180天 · '+(sum.materialCount||0)+' 种物料');
  h += kpiCard('呆滞总量', fmt((sum.totalQty||0)/1000, 1), '吨', 'warning', (sum.rowCount||0)+' 批行涉及');
  h += kpiCard('≥1年金额', fmtStagnantWan(sum.over365Amount), '万元', 'danger', '一年以上高风险');
  h += kpiCard('全库金额', fmtStagnantWan(sum.allAmount != null ? sum.allAmount : sum.totalAmount), '万元', 'primary', '含未满180天 · 供对照');
  h += '</div>';

  h += buildStagnantTurnoverSection();

  h += '<div class="stag-toolbar">';
  h += '<span class="stag-filter-label">指标</span>';
  h += '<button type="button" class="stag-chip'+(stagnantState.metric==='amount'?' active':'')+'" data-stag-metric="amount">金额</button>';
  h += '<button type="button" class="stag-chip'+(stagnantState.metric==='qty'?' active':'')+'" data-stag-metric="qty">数量</button>';
  h += '<span style="font-size:11px;color:var(--text-dim);margin-left:8px">当前范围：'+escapeHtml(scopeLabel)+(stagnantState.family!=='all'?' / '+escapeHtml(stagnantState.family):'')+' · 分类/明细均按≥180天</span>';
  h += '</div>';

  h += buildStagnantCategoryCards(data);

  h += '<div class="charts-row" style="grid-template-columns:1.2fr 1fr;margin-top:14px">';
  h += '<div class="chart-box" style="height:320px"><h3>库龄区间分布（右侧红系区间=呆滞≥180天）</h3><div style="height:260px;position:relative"><canvas id="chartStagAge"></canvas></div></div>';
  h += '<div class="chart-box" style="height:320px"><h3>各类别呆滞金额≥180天（点击筛选）</h3><div style="height:260px;position:relative"><canvas id="chartStagCat"></canvas></div></div>';
  h += '</div>';

  h += '<div class="chart-box" style="height:300px;margin-bottom:14px"><h3>呆滞库龄 × 类别堆叠（仅≥180天 · 前 6 类）</h3><div style="height:240px;position:relative"><canvas id="chartStagStack"></canvas></div></div>';

  h += buildStagnantFamilyBar(activeCat);
  h += buildStagnantMaterialTable(materials);

  area.innerHTML = h;
  renderStagnantTurnoverChart();
  renderStagnantCharts(data, activeCat);
  if(keepScroll) area.scrollTop = scrollY;
}
