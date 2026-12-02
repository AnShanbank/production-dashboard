function serialToDate(s) {
  if(!s||s<40000)return'';
  // 用 UTC 拆日，避免本地时区把 Excel serial 错成上月末/下月初
  var ms = Date.UTC(1899, 11, 30) + Number(s) * 86400000;
  var d = new Date(ms);
  return (d.getUTCMonth()+1)+'/'+d.getUTCDate();
}
function serialToMonth(s) {
  if(!s||s<40000)return 0;
  var ms = Date.UTC(1899, 11, 30) + Number(s) * 86400000;
  return new Date(ms).getUTCMonth()+1;
}
function serialToYear(s) {
  if(!s||s<40000)return 0;
  var ms = Date.UTC(1899, 11, 30) + Number(s) * 86400000;
  return new Date(ms).getUTCFullYear();
}
/** 按月过滤；year 默认取 activeYear/dataYear，避免跨年同月叠数（方案 A） */
function filterDailyByMonth(daily, month, year) {
  var m = Number(month) || 0;
  var y = Number(year) || 0;
  if (!y && typeof activeYear !== 'undefined' && activeYear) y = Number(activeYear) || 0;
  if (!y && typeof dataYear !== 'undefined' && dataYear) y = Number(dataYear) || 0;
  return (daily||[]).filter(function(d){
    if (serialToMonth(d.date) !== m) return false;
    if (!y) return true;
    return serialToYear(d.date) === y;
  });
}
/** 文案用：2026年12月 */
function formatYearMonthLabel(month, year) {
  var m = Number(month) || 0;
  var y = Number(year) || 0;
  if (!y && typeof activeYear !== 'undefined' && activeYear) y = Number(activeYear) || 0;
  if (!y && typeof dataYear !== 'undefined' && dataYear) y = Number(dataYear) || 0;
  if (y && m) return y + '年' + m + '月';
  if (m) return m + '月';
  return y ? (y + '年') : '';
}
/** 合计视图：按日期合并一二部日行（发货若两部同值视为公司口径不翻倍） */
function mergeDailyByDate(dailyRows) {
  var map = {};
  (dailyRows || []).forEach(function(row){
    var date = Number(row && row.date) || 0;
    if (!date) return;
    if (!map[date]) {
      map[date] = {
        date: date,
        sapIn: 0,
        actualIn: 0,
        planIn: 0,
        ship: 0,
        cumActual: 0,
        cumPlan: 0,
        diff: 0,
        _shipParts: []
      };
    }
    var t = map[date];
    t.sapIn += Number(row.sapIn) || 0;
    t.actualIn += Number(row.actualIn) || 0;
    t.planIn += Number(row.planIn) || 0;
    t._shipParts.push(Number(row.ship) || 0);
  });
  return Object.keys(map).map(Number).sort(function(a,b){ return a-b; }).map(function(date){
    var t = map[date];
    var parts = t._shipParts || [];
    var ship = 0;
    if (parts.length === 1) ship = parts[0];
    else if (parts.length > 1) {
      var a = parts[0], b = parts[1];
      // 同值/接近 → 公司口径重复落表，取一份；否则按部分拆分相加
      ship = (Math.abs(a - b) < 0.05) ? Math.max(a, b) : parts.reduce(function(s,v){ return s+v; }, 0);
    }
    delete t._shipParts;
    t.sapIn = Math.round(t.sapIn * 100) / 100;
    t.actualIn = Math.round(t.actualIn * 100) / 100;
    t.planIn = Math.round(t.planIn * 100) / 100;
    t.ship = Math.round(ship * 100) / 100;
    t.diff = Math.round((t.actualIn - t.planIn) * 100) / 100;
    return t;
  });
}
function emptyMonthlyRow(month){
  return { month:Number(month)||0, dye:0, actual:0, mix:0, powder:0, logistics:0, sales:0 };
}
function getMonthlyRow(monthly, month){
  var list=monthly||[];
  var m=Number(month)||0;
  if(!m) return emptyMonthlyRow(0);
  for(var i=0;i<list.length;i++){
    if(Number(list[i]&&list[i].month)===m) return list[i];
  }
  var byIdx=list[m-1];
  if(byIdx&&(!byIdx.month||Number(byIdx.month)===m)) return byIdx;
  return emptyMonthlyRow(m);
}
function updateSavedBadge(){
  var el=document.getElementById('savedBadge');
  if(!el)return;
  var t=store._savedAt;
  if(t){ var d=new Date(t); el.textContent='上次导入: '+d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')+' '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); el.style.display=''; }
  else { el.style.display='none'; }
}
function fmt(n,d=1){return Number(n||0).toFixed(d);}
function pct(n){return (n*100).toFixed(1)+'%';}
function escapeHtml(text){
  return String(text==null?'':text)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&#39;');
}
/** SAP 产品等级 → 展示文案（优等品/一级品…）；无等级返回空串 */
function productGradeLabel(grade, desc){
  var d=String(desc==null?'':desc).trim();
  if(d) return d;
  var g=Number(grade);
  if(!isFinite(g) || g<=0) return '';
  g=Math.round(g);
  var map={1:'优等品',2:'一级品',3:'二级品',4:'三级品',5:'四级品',6:'五级品',7:'六级品'};
  return map[g] || ('等级'+g);
}
function normProductGrade(v){
  var n=parseFloat(String(v==null?'':v).replace(/\s+/g,''));
  return (isFinite(n) && n>0) ? Math.round(n) : 0;
}
/** 库位行是否带产品等级（用于表头：无数据则不展示该列） */
function locRowHasProductGrade(r){
  if(!r) return false;
  if(String(r.gradeLabel||'').trim()) return true;
  return normProductGrade(r.grade)>0;
}
function locRowsHaveProductGrade(rows){
  var arr=rows||[];
  for(var i=0;i<arr.length;i++){ if(locRowHasProductGrade(arr[i])) return true; }
  return false;
}
var _importBatch = { silent: false, pending: 0 };
function beginImportBatch(jobCount) {
  var n = Math.max(0, Number(jobCount) || 0);
  if (!n) return;
  _importBatch.silent = true;
  _importBatch.pending = n;
  if (typeof window !== 'undefined') {
    window._importQuietUntil = Date.now() + 120000;
  }
}
function finishImportJob() {
  if (!_importBatch.silent) return;
  _importBatch.pending = Math.max(0, _importBatch.pending - 1);
  if (_importBatch.pending === 0) {
    _importBatch.silent = false;
    if (typeof window !== 'undefined') {
      window._importQuietUntil = Date.now() + 3000;
    }
  }
}
function importAlert(msg){
  if (_importBatch.silent) {
    console.log('[import]', msg);
    return;
  }
  if (typeof window !== 'undefined' && Date.now() < Number(window._importQuietUntil || 0)) {
    console.log('[import]', msg);
    return;
  }
  alert(msg);
}
/** 旧物料编码规范化，便于对照《制造产品物料对照》 */
function normalizeMaterialCode(code){
  return String(code||'').trim().toUpperCase().replace(/[^A-Z0-9-]/g,'');
}
function getMaterialNameMap(){
  if(store && store.materialNameMap && typeof store.materialNameMap==='object') return store.materialNameMap;
  if(window.INITIAL_DATA && window.INITIAL_DATA.materialNameMap) return window.INITIAL_DATA.materialNameMap;
  return {};
}
/** 按旧物料编码取正式品名（颜料黄180F3T 等）；无对照则返回空串 */
function lookupMaterialProductName(code){
  var map=getMaterialNameMap();
  var key=normalizeMaterialCode(code);
  if(!key) return '';
  var v=map[key];
  if(v==null) return '';
  if(typeof v==='string') return String(v).trim();
  return String(v.product_name||v.name||'').trim();
}
/** 用对照表覆盖库存产品 name（导入 / 刷新后） */
function enrichInvProductsWithMaterialNames(inv){
  if(!inv) return 0;
  var map=getMaterialNameMap();
  if(!map||!Object.keys(map).length) return 0;
  var hit=0;
  var seen={};
  function apply(list){
    (list||[]).forEach(function(p){
      if(!p) return;
      var code=normalizeMaterialCode(p.code);
      if(!code||seen[code]) return;
      seen[code]=true;
      var wiki=lookupMaterialProductName(p.code);
      if(!wiki) return;
      if(!p.excelName) p.excelName=p.name||p.category||'';
      p.name=wiki;
      p.nameSource='material_overview';
      hit++;
    });
  }
  apply(inv.dyeProducts);
  apply(inv.interProducts);
  apply(inv.products);
  return hit;
}
function normalizeWorkshopId(val){
  return String(val == null ? '' : val).trim().replace(/工段/g,'').trim();
}
/**
 * CHANLIANG 工段键可能是 002 / 2 两种写法；resolvePhysical 会去前导零。
 * 查 sapProductByMonth / workshopDailyInbound 时两种都试。
 */
function workshopIdKeyVariants(val){
  var wid = normalizeWorkshopId(val);
  if(!wid) return [];
  var out = [wid];
  if(/^\d+$/.test(wid)){
    var bare = String(Number(wid));
    var padded = bare.padStart(3, '0');
    if(out.indexOf(bare) < 0) out.push(bare);
    if(out.indexOf(padded) < 0) out.push(padded);
  }
  return out;
}
/** 虚拟库 → 物理库：SAP 按虚拟库过账，计划挂在物理库，生产监控合并层归到物理库 */
var VIRTUAL_TO_PHYSICAL_WORKSHOP = {
  '502': '501'
};
/**
 * 运行计划合并工段 → 物理入库工段。
 * 制造一部「生产运行计划」常写 301302 / 601602，SAP/OA 仍按 301、302、601、602 过账。
 */
var MERGED_PLAN_WORKSHOP_GROUPS = {
  '301302': ['301', '302'],
  '601602': ['601', '602']
};
var PHYSICAL_TO_MERGED_PLAN_WORKSHOP = (function(){
  var map = {};
  Object.keys(MERGED_PLAN_WORKSHOP_GROUPS).forEach(function(groupId){
    (MERGED_PLAN_WORKSHOP_GROUPS[groupId] || []).forEach(function(member){
      map[String(member)] = groupId;
    });
  });
  return map;
})();
function resolvePhysicalWorkshopId(val){
  var wid = normalizeWorkshopId(val);
  if(!wid) return wid;
  if(/^\d+$/.test(wid)) wid = String(Number(wid));
  return VIRTUAL_TO_PHYSICAL_WORKSHOP[wid] || wid;
}
/** 归一合并工段写法：301/302、301、302 → 301302 */
function normalizeMergedPlanWorkshopId(val){
  var wid = normalizeWorkshopId(val).replace(/[\/\s_、,.-]/g, '');
  if(!wid) return '';
  if(MERGED_PLAN_WORKSHOP_GROUPS[wid]) return wid;
  if(PHYSICAL_TO_MERGED_PLAN_WORKSHOP[wid]) return PHYSICAL_TO_MERGED_PLAN_WORKSHOP[wid];
  if(/^\d+$/.test(wid)) return String(Number(wid));
  return wid;
}
/** 计划工段与入库工段是否可对上（含合并工段） */
function workshopsPlanCompatible(planWs, inboundWs){
  var a = normalizeWorkshopId(planWs);
  var b = normalizeWorkshopId(inboundWs);
  if(!a || !b) return false;
  if(/^\d+$/.test(a)) a = String(Number(a));
  if(/^\d+$/.test(b)) b = String(Number(b));
  if(a === b) return true;
  var ga = normalizeMergedPlanWorkshopId(a);
  var gb = normalizeMergedPlanWorkshopId(b);
  if(ga && gb && ga === gb) return true;
  if(MERGED_PLAN_WORKSHOP_GROUPS[a] && (MERGED_PLAN_WORKSHOP_GROUPS[a] || []).indexOf(b) >= 0) return true;
  if(MERGED_PLAN_WORKSHOP_GROUPS[b] && (MERGED_PLAN_WORKSHOP_GROUPS[b] || []).indexOf(a) >= 0) return true;
  return false;
}
function hasWorkshopBreakdownValue(row){
  if(!row) return false;
  return Math.abs(Number(row.planned)||0)>0
    || Math.abs(Number(row.actual)||0)>0
    || Math.abs(Number(row.sap)||0)>0
    || Math.abs(Number(row.deviation)||0)>0;
}
/** 进度表产品行：有编码即保留（即使计划/入库为 0），避免 SAP 仅在系列明细时无法挂到工段 */
function keepWorkshopProductRow(row){
  if(!row) return false;
  if(String(row.code == null ? '' : row.code).trim()) return true;
  return hasWorkshopBreakdownValue(row);
}
function appendUniqueReasonText(base, reason){
  var text = String(base || '').trim();
  var next = String(reason || '').trim();
  if(!next) return text;
  if(!text) return next;
  var items = text.split('；').map(function(x){ return String(x || '').trim(); }).filter(Boolean);
  if(items.indexOf(next) >= 0) return text;
  items.push(next);
  return items.join('；');
}
/** 生产异常备注：转义 HTML 并保留 Excel 换行 */
function formatProdReasonHtml(text){
  return escapeHtml(String(text || ''))
    .replace(/\r\n/g, '<br>')
    .replace(/\n/g, '<br>')
    .replace(/\r/g, '<br>');
}
function isAutoLikeFileName(name){
  return /(?:^|[_\-\s])auto(?:[_\-\s.]|$)/i.test(String(name || ''));
}
/** 从文件名解析年月日。支持 20261018 / 2026-10-18 / 261018 / 1018（无年则用系统年） */
function extractDatePartsFromName(fileName){
  var s = String(fileName || '');
  var m = s.match(/(20\d{2})[.\-_]?((0[1-9]|1[0-2]))[.\-_]?([0-3]\d)/);
  if (m) return { year: Number(m[1]), month: Number(m[2]), day: Number(m[4]) };
  m = s.match(/(?:^|[^\d])(\d{2})(0[1-9]|1[0-2])([0-3]\d)(?:[^\d]|$)/);
  if (m) {
    var yy = Number(m[1]);
    return { year: yy >= 70 ? 1900 + yy : 2000 + yy, month: Number(m[2]), day: Number(m[3]) };
  }
  m = s.match(/(?:^|[^\d])(0[1-9]|1[0-2])([0-3]\d)(?:[^\d]|$)/);
  if (m) {
    return { year: new Date().getFullYear(), month: Number(m[1]), day: Number(m[2]) };
  }
  return null;
}
/** 绝对排序键 YYYYMMDD；无日期 → 0 */
function extractDateRankFromName(fileName){
  var p = extractDatePartsFromName(fileName);
  return p ? (p.year * 10000 + p.month * 100 + p.day) : 0;
}
function ymdFromDateRank(rank){
  var r = Number(rank) || 0;
  if (r >= 10000101 && r <= 99991231) {
    return { year: Math.floor(r / 10000), month: Math.floor((r % 10000) / 100), day: r % 100 };
  }
  if (r >= 101 && r <= 1231) {
    return { year: new Date().getFullYear(), month: Math.floor(r / 100), day: r % 100 };
  }
  return null;
}
/** 日更页签：优先当年精确名，否则模糊匹配 */
function resolveDailySheetName(sheetNames, kind){
  var names = sheetNames || [];
  var year = new Date().getFullYear();
  var exactMap = {
    '产量': year + '年产量（日更）',
    '发货': year + '年发货情况（日更）',
    '拼混': year + '年拼混单（日更）'
  };
  var exact = exactMap[kind];
  if (exact && names.indexOf(exact) >= 0) return exact;
  var reAny = {
    '产量': /^\d{4}年产量（日更）$/,
    '发货': /^\d{4}年发货情况（日更）$/,
    '拼混': /^\d{4}年拼混单（日更）$/
  }[kind];
  if (reAny) {
    var hit = names.find(function(n){ return reAny.test(String(n || '')); });
    if (hit) return hit;
  }
  var fuzzy = {
    '产量': function(n){ return /产量/.test(n) && /日更/.test(n); },
    '发货': function(n){ return /发货/.test(n) && /日更/.test(n); },
    '拼混': function(n){ return /拼混/.test(n) && /日更/.test(n); }
  }[kind];
  if (!fuzzy) return null;
  return names.find(function(n){ return fuzzy(String(n || '')); }) || null;
}
/** 看板文件名推归属月：优先「N月」，否则取文件名日期中的月 */
function parseMonthFromFileName(fileName){
  if (typeof parseMonthFromText === 'function') {
    var fromText = parseMonthFromText(fileName);
    if (fromText) return fromText;
  }
  var parts = extractDatePartsFromName(fileName);
  return parts ? parts.month : null;
}
/** 手工补充换月门控：日历月 / 看板当前月 / 已有计划月 取最大 */
function resolveManualSupplementGateMonth(baseDept){
  var todayMonth = (new Date()).getMonth() + 1;
  var viewMonth = (typeof currentMonth === 'number' && currentMonth > 0) ? currentMonth : 0;
  var imported = Number(baseDept && baseDept.planMonthImported) || 0;
  return Math.max(todayMonth, viewMonth, imported);
}
/** 手工表归属月：文件名优先，否则取月度计划里的最大月 */
function resolveManualSupplementMonth(manualDept, manualFileName){
  var fromFile = parseMonthFromFileName(manualFileName) || 0;
  if (fromFile > 0) return fromFile;
  var months = ((manualDept && manualDept.monthlyPlan) || []).map(function(p){
    return Number(p && p.month) || 0;
  }).filter(function(m){ return m > 0; });
  return months.length ? Math.max.apply(null, months) : 0;
}
/** 上月手工看板不得覆盖当月 OA/计划（与 build-data 门控一致） */
function isStaleManualDeptSupplement(manualDept, manualFileName, gateMonth){
  var manualMonth = resolveManualSupplementMonth(manualDept, manualFileName);
  var gate = Number(gateMonth) || resolveManualSupplementGateMonth(null);
  return manualMonth > 0 && gate > 0 && manualMonth < gate;
}
function getVisibleSheetNames(wb){
  if (!wb || !Array.isArray(wb.SheetNames)) return [];
  var meta = (wb.Workbook && Array.isArray(wb.Workbook.Sheets)) ? wb.Workbook.Sheets : [];
  return wb.SheetNames.filter(function(name, idx){
    var sheetMeta = meta[idx];
    return !sheetMeta || Number(sheetMeta.Hidden || 0) === 0;
  });
}
function parseWorkshopReasonOverridesFromSheetData(data, sheetName){
  if (!Array.isArray(data) || data.length <= 0) {
    return { sheetName: sheetName || '', overrides: {}, nonEmptyReasonCount: 0, matchedWorkshopCount: 0 };
  }
  function normalizeReasonText(value){
    var text = String(value == null ? '' : value).trim();
    return /[\u4e00-\u9fa5A-Za-z]/.test(text) ? text : '';
  }
  function normHead(v){
    return String(v == null ? '' : v).replace(/\s+/g,'').toLowerCase().replace(/[（）()\[\]【】]/g,'');
  }
  function detectHeaderRowIdx(){
    var bestIdx = -1;
    var bestScore = -1;
    var maxScan = Math.min(data.length, 40);
    for (var ri = 0; ri < maxScan; ri++) {
      var row = data[ri] || [];
      var s = row.map(normHead).join('|');
      var score = 0;
      if (s.indexOf('工段') >= 0) score += 3;
      if (s.indexOf('原因') >= 0 || s.indexOf('备注') >= 0) score += 2;
      if (s.indexOf('异常') >= 0 || s.indexOf('偏差') >= 0) score += 1;
      if (s.indexOf('分析') >= 0) score += 1;
      if (score > bestScore) { bestScore = score; bestIdx = ri; }
    }
    return bestScore > 0 ? bestIdx : -1;
  }
  var headerRowIdx = detectHeaderRowIdx();
  if (headerRowIdx < 0) {
    return { sheetName: sheetName || '', overrides: {}, nonEmptyReasonCount: 0, matchedWorkshopCount: 0 };
  }
  var header = data[headerRowIdx] || [];
  function findCol(keys, fallback){
    var ks = keys.map(function(x){ return normHead(x); });
    for (var ci = 0; ci < header.length; ci++) {
      var t = header[ci];
      if (t == null) continue;
      var s = normHead(t);
      if (!s) continue;
      var ok = true;
      for (var k = 0; k < ks.length; k++) {
        if (s.indexOf(ks[k]) < 0) { ok = false; break; }
      }
      if (ok) return ci;
    }
    return fallback;
  }
  var colWorkshop = findCol(['工段'], -1);
  if (colWorkshop < 0) colWorkshop = 0;
  var colReason = findCol(['异常','原因'], -1);
  if (colReason < 0) colReason = findCol(['偏差','原因'], -1);
  if (colReason < 0) colReason = findCol(['原因','分析'], -1);
  if (colReason < 0) colReason = findCol(['原因'], -1);
  if (colReason < 0) colReason = findCol(['备注'], -1);
  if (colReason < 0) {
    return { sheetName: sheetName || '', overrides: {}, nonEmptyReasonCount: 0, matchedWorkshopCount: 0 };
  }
  var overrides = {};
  var nonEmptyReasonCount = 0;
  for (var i = headerRowIdx + 1; i < data.length; i++) {
    var row = data[i];
    if (!row) continue;
    var wid = normalizeWorkshopId(row[colWorkshop]);
    var reason = normalizeReasonText(row[colReason]);
    if (reason) nonEmptyReasonCount++;
    if (!wid || !reason) continue;
    overrides[wid] = appendUniqueReasonText(overrides[wid], reason);
  }
  return {
    sheetName: sheetName || '',
    overrides: overrides,
    nonEmptyReasonCount: nonEmptyReasonCount,
    matchedWorkshopCount: Object.keys(overrides).length
  };
}
function parseWorkshopReasonOverridesFromWorkbook(wb){
  var sheetNames = wb && Array.isArray(wb.SheetNames) ? wb.SheetNames : [];
  var targetSheets = sheetNames.filter(function(name){
    var text = String(name || '');
    return text === '生产进度表' || text.indexOf('差异分析') >= 0;
  });
  if (targetSheets.length <= 0) throw new Error('未找到生产进度表/差异分析 sheet');
  var overrides = {};
  var nonEmptyReasonCount = 0;
  targetSheets.forEach(function(sheetName){
    var data = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {header: 1, defval: null});
    var parsed = parseWorkshopReasonOverridesFromSheetData(data, sheetName);
    nonEmptyReasonCount += parsed.nonEmptyReasonCount || 0;
    Object.keys(parsed.overrides || {}).forEach(function(wid){
      overrides[wid] = appendUniqueReasonText(overrides[wid], parsed.overrides[wid]);
    });
  });
  return {
    sheetName: targetSheets.join(' + '),
    overrides: overrides,
    nonEmptyReasonCount: nonEmptyReasonCount,
    matchedWorkshopCount: Object.keys(overrides).length
  };
}
function applyDeptExceptionOverrides(dept){
  if(!dept) return;
  var overrides = dept.manualExceptionMap || {};
  var workshops = dept.workshops || [];
  var map = {};
  workshops.forEach(function(w){
    var wid = normalizeWorkshopId(w && w.id);
    if(wid) map[wid] = w;
  });
  Object.keys(overrides).forEach(function(wid){
    if(map[wid] && overrides[wid]) map[wid].reason = String(overrides[wid] || '').trim();
  });
}
function parseExcelNumber(val){
  if(val===null||val===undefined||val==='') return 0;
  var n=Number(String(val).replace(/,/g,''));
  return isNaN(n)?0:n;
}
function parseExcelDate(val){
  if(!val) return null;
  if(val instanceof Date && !isNaN(val.getTime())) return val;
  if(typeof val==='number' && val>30000 && val<60000){
    var p=XLSX.SSF.parse_date_code(val);
    if(!p) return null;
    return new Date(p.y,p.m-1,p.d);
  }
  if(typeof val==='string'){
    var t=val.trim();
    var m=t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if(m){
      var y=Number(m[3]);
      if(y<100) y+=2000;
      return new Date(y,Number(m[1])-1,Number(m[2]));
    }
    var d=new Date(t);
    if(!isNaN(d.getTime())) return d;
  }
  return null;
}
function formatIsoDate(date){
  if(!(date instanceof Date) || isNaN(date.getTime())) return '';
  return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
}
function formatShortDate(date){
  if(!(date instanceof Date) || isNaN(date.getTime())) return '';
  return (date.getMonth()+1)+'/'+date.getDate();
}
function round2(n){ return Math.round((Number(n)||0)*100)/100; }
function preferSapValue(sapValue, oaValue){
  var sap = Number(sapValue) || 0;
  var oa = Number(oaValue) || 0;
  return Math.abs(sap) > 0 ? sap : oa;
}
function recalcMonthlyActualFromDaily(monthly, daily){
  var next = cloneData((monthly && monthly.length) ? monthly : buildEmptyMonthly());
  if(!next.length) next = buildEmptyMonthly();
  var actualMap = {};
  (daily || []).forEach(function(row){
    var mon = serialToMonth(row && row.date);
    if(mon < 1 || mon > 12) return;
    actualMap[mon] = round2((actualMap[mon] || 0) + (Number(row.actualIn) || 0));
  });
  next.forEach(function(item, idx){
    var mon = Number(item && item.month) || (idx + 1);
    item.month = mon;
    item.actual = round2(actualMap[mon] || 0);
  });
  return next;
}
function mergeDailySupplement(baseDaily, supplementDaily){
  var map = {};
  (baseDaily || []).forEach(function(row){
    var key = Number(row && row.date) || 0;
    if(!key) return;
    map[key] = cloneData(row);
  });
  (supplementDaily || []).forEach(function(row){
    var key = Number(row && row.date) || 0;
    if(!key) return;
    var manualActual = Number(row && row.actualIn) || 0;
    if(!map[key]){
      map[key] = {
        date: key,
        sapIn: 0,
        actualIn: round2(manualActual),
        planIn: round2(Number(row && row.planIn) || 0),
        ship: 0,
        cumActual: 0,
        cumPlan: 0,
        diff: 0
      };
      return;
    }
    // OA 入库只认手工补充；SAP/计划仍保留 auto
    map[key].actualIn = round2(manualActual);
  });
  return Object.values(map).sort(function(a,b){ return (Number(a && a.date) || 0) - (Number(b && b.date) || 0); }).map(function(row){
    var next = cloneData(row);
    next.sapIn = round2(Number(next.sapIn) || 0);
    next.actualIn = round2(Number(next.actualIn) || 0);
    next.planIn = round2(Number(next.planIn) || 0);
    next.ship = round2(Number(next.ship) || 0);
    next.cumActual = round2(Number(next.cumActual) || 0);
    next.cumPlan = round2(Number(next.cumPlan) || 0);
    next.diff = round2((Number(next.actualIn) || 0) - (Number(next.planIn) || 0));
    return next;
  });
}
function cloneBreakdownRows(rows){
  return (rows || []).map(function(row){ return Object.assign({}, row); });
}
function sumBreakdownField(rows, field){
  return round2((rows || []).reduce(function(sum, row){
    return sum + (Number(row && row[field]) || 0);
  }, 0));
}
function backfillBreakdownSap(rows, totalSap){
  var list = cloneBreakdownRows(rows);
  var sapTotal = round2(Number(totalSap) || 0);
  if(!list.length || sapTotal <= 0) return list;
  if(sumBreakdownField(list, 'sap') > 0) return list;
  var actualTotal = sumBreakdownField(list, 'actual');
  var plannedTotal = sumBreakdownField(list, 'planned');
  var weightField = actualTotal > 0 ? 'actual' : (plannedTotal > 0 ? 'planned' : '');
  var denominator = weightField ? sumBreakdownField(list, weightField) : 0;
  if(denominator <= 0) return list;
  var allocated = 0;
  return list.map(function(row, idx){
    var next = Object.assign({}, row);
    var isLast = idx === list.length - 1;
    var weight = (Number(next && next[weightField]) || 0) / denominator;
    var sap = isLast ? round2(sapTotal - allocated) : round2(sapTotal * weight);
    allocated = round2(allocated + sap);
    next.sap = sap;
    return next;
  });
}
/** OA actual 以手工补充为准覆盖；绝不覆盖 auto 的 sap */
function mergeBreakdownActualOnly(baseRows, supplementRows, getKey){
  var baseList = cloneBreakdownRows(baseRows);
  var supplementMap = {};
  (supplementRows || []).forEach(function(row){
    var key = getKey(row);
    if(!key) return;
    supplementMap[key] = row;
  });
  return baseList.map(function(row){
    var key = getKey(row);
    var supplement = key ? supplementMap[key] : null;
    var next = Object.assign({}, row);
    if(supplement){
      next.actual = round2(Number(supplement.actual) || 0);
    }
    // 保留 base.sap；若 base 无 sap 而手工有，才补
    var baseSap = Number(next && next.sap) || 0;
    var manualSap = Number(supplement && supplement.sap) || 0;
    if(Math.abs(baseSap) <= 0 && Math.abs(manualSap) > 0){
      next.sap = round2(manualSap);
    }
    var used = preferSapValue(next.sap, next.actual);
    next.deviation = round2(used - (Number(next.planned) || 0));
    return next;
  });
}
function replaceMonthlyPlansByMonths(existingPlans, incomingPlans){
  var months = Array.from(new Set((incomingPlans || []).map(function(p){ return Number(p && p.month) || 0; }).filter(function(m){ return m > 0; })));
  if(!months.length) return (existingPlans || []).slice();
  var keep = (existingPlans || []).filter(function(p){ return months.indexOf(Number(p && p.month) || 0) < 0; });
  return keep.concat((incomingPlans || []).map(function(p){ return Object.assign({}, p); }));
}
function mergeWorkshopSupplement(baseWorkshops, supplementWorkshops){
  var mergedMap = {};
  (baseWorkshops || []).forEach(function(w){
    var wid = normalizeWorkshopId(w && w.id);
    if(!wid) return;
    mergedMap[wid] = Object.assign({}, w, {
      categories: (w && w.categories || []).slice(),
      details: cloneBreakdownRows(w && w.details),
      products: cloneBreakdownRows(w && w.products)
    });
  });
  (supplementWorkshops || []).forEach(function(sw){
    var wid = normalizeWorkshopId(sw && sw.id);
    if(!wid) return;
    var base = mergedMap[wid];
    if(!base){
      // 仅手工有的工段：可新增，但 sap 仍按手工（通常为 0）
      mergedMap[wid] = Object.assign({}, sw, {
        id: wid,
        categories: (sw && sw.categories || []).slice(),
        details: cloneBreakdownRows(sw && sw.details),
        products: cloneBreakdownRows(sw && sw.products)
      });
      return;
    }
    var manualActual = Number(sw && sw.actual) || 0;
    var baseSap = Number(base && base.sap) || 0;
    var next = Object.assign({}, base, {
      id: wid,
      category: String(base.category || (sw && sw.category) || '').trim(),
      zone: String(base.zone || (sw && sw.zone) || '').trim(),
      // 计划以手工月度生产计划为准，工段级 planned 不在这里被手工进度表覆盖
      planned: round2(Number(base.planned) || 0),
      reason: appendUniqueReasonText(sw && sw.reason, base && base.reason)
    });
    next.details = mergeBreakdownActualOnly(base && base.details, sw && sw.details, function(row){
      return String(row && row.category || '').trim();
    });
    next.products = mergeBreakdownActualOnly(base && base.products, sw && sw.products, function(row){
      var code = String(row && row.code || '').trim();
      var category = String(row && row.category || '').trim();
      return code ? (code + '|' + category) : '';
    });
    if(!(next.categories && next.categories.length) && (sw && sw.categories || []).length > 0){
      next.categories = (sw.categories || []).slice();
    }
    var detailActual = sumBreakdownField(next.details, 'actual');
    var productActual = sumBreakdownField(next.products, 'actual');
    // 工段在手工补充中出现时，OA 以手工为准
    var actual = Math.abs(productActual) > 0 ? productActual
      : Math.abs(detailActual) > 0 ? detailActual
      : manualActual;
    // SAP 永远优先保留 auto/base
    var sap = baseSap;
    if(Math.abs(sap) <= 0){
      sap = sumBreakdownField(next.products, 'sap') || sumBreakdownField(next.details, 'sap') || (Number(sw && sw.sap) || 0);
    }
    next.actual = round2(actual);
    next.sap = round2(sap);
    next.details = backfillBreakdownSap(next.details, next.sap);
    next.products = backfillBreakdownSap(next.products, next.sap);
    var used = preferSapValue(next.sap, next.actual);
    next.deviation = round2(used - (Number(next.planned) || 0));
    next.deviationRate = next.planned > 0 ? round2(next.deviation / next.planned * 100) : 0;
    mergedMap[wid] = next;
  });
  return Object.values(mergedMap).sort(function(a,b){
    return String(a.id || '').localeCompare(String(b.id || ''), 'zh-Hans-CN', { numeric: true });
  });
}
function applyManualDeptSupplement(baseDept, manualDept, manualFileName, options){
  if(!baseDept || !manualDept) return { applied: false, skipped: false };
  options = options || {};
  var gateMonth = Number(options.gateMonth) || resolveManualSupplementGateMonth(baseDept);
  var manualMonth = resolveManualSupplementMonth(manualDept, manualFileName);
  // 一部/二部：上月手工表不得盖当月 OA 与计划（计划应继续用生产运行计划或当月手工）
  if(!options.force && isStaleManualDeptSupplement(manualDept, manualFileName, gateMonth)){
    return {
      applied: false,
      skipped: true,
      manualMonth: manualMonth,
      gateMonth: gateMonth,
      reason: 'stale_manual_month'
    };
  }
  var nowIso = new Date().toISOString();
  if((manualDept.daily || []).length > 0){
    baseDept.daily = mergeDailySupplement(baseDept.daily || [], manualDept.daily || []);
  }
  if((manualDept.monthly || []).length > 0){
    if(!(baseDept.monthly || []).length){
      baseDept.monthly = cloneData(manualDept.monthly);
    } else if((manualDept.daily || []).length > 0 || (baseDept.daily || []).length > 0){
      // 日数据合并后按日重算月度 OA(actual)，不覆盖 dye(SAP)
      baseDept.monthly = recalcMonthlyActualFromDaily(baseDept.monthly || manualDept.monthly, baseDept.daily || []);
    } else {
      baseDept.monthly = (baseDept.monthly || []).map(function(item, idx){
        var manualItem = (manualDept.monthly || [])[idx];
        var next = Object.assign({}, item);
        if(manualItem){
          next.actual = round2(Number(manualItem.actual) || 0);
        }
        return next;
      });
    }
  } else if((baseDept.daily || []).length > 0) {
    baseDept.monthly = recalcMonthlyActualFromDaily(baseDept.monthly || buildEmptyMonthly(), baseDept.daily || []);
  }
  // 手工补充版：按月替换月度生产计划（即使没有生产进度表也要写）
  if((manualDept.monthlyPlan || []).length > 0){
    baseDept.monthlyPlan = replaceMonthlyPlansByMonths(baseDept.monthlyPlan || [], manualDept.monthlyPlan || []);
    baseDept.planFileName = String(manualFileName || '') + '（手工补充）';
    baseDept.planSourceFileName = String(manualFileName || '');
    baseDept.planSourceUpdatedAt = nowIso;
    // 换月后勿把 planSourceKind 留成 production_run_plan 却指向旧手工文件名
    baseDept.planSourceKind = 'manual_board';
    var months = (manualDept.monthlyPlan || []).map(function(p){ return Number(p && p.month) || 0; }).filter(Boolean);
    if(months.length) baseDept.planMonthImported = Math.max.apply(null, months);
  }
  if((manualDept.workshops || []).length > 0){
    // 合并工段时保留 base 的 SAP，手工只补 OA/计划/原因
    baseDept.workshops = mergeWorkshopSupplement(baseDept.workshops || [], manualDept.workshops || []);
  }
  if(manualFileName) baseDept.manualSupplementFileName = manualFileName;
  return { applied: true, skipped: false, manualMonth: manualMonth, gateMonth: gateMonth };
}

/** 工段当月 SAP 日入库：从 dept.workshopDailyInbound[month][stage] 取 */
function getWorkshopSapDailySeries(deptData, workshopId, month){
  var wid = typeof normalizeWorkshopId === 'function'
    ? normalizeWorkshopId(workshopId)
    : String(workshopId || '').trim();
  if (!wid) return [];
  var byMonth = (deptData && deptData.workshopDailyInbound) || {};
  var stageMap = byMonth[month] || byMonth[String(month)] || {};
  var bare = /^\d+$/.test(wid) ? String(Number(wid)) : wid;
  var padded = /^\d+$/.test(wid) ? bare.padStart(3, '0') : wid;
  var dayMap = stageMap[wid] || stageMap[bare] || stageMap[padded] || {};
  return Object.keys(dayMap).map(Number).filter(function(s){ return s > 0; }).sort(function(a,b){ return a - b; }).map(function(serial){
    return { date: serial, sapIn: Number(dayMap[serial]) || 0 };
  }).filter(function(r){ return Math.abs(r.sapIn) > 0.00005; });
}

/** 关键中间体当月日入库：合并多个物料 key */
function getKeyInterInboundDailySeries(keys, month){
  var data = (typeof getKeyIntermediates === 'function' ? getKeyIntermediates() : null)
    || (window.store && window.store.keyIntermediates)
    || (window.INITIAL_DATA && window.INITIAL_DATA.keyIntermediates)
    || {};
  var byDay = data.inboundByDay || {};
  var monthBag = byDay[month] || byDay[String(month)] || {};
  var merged = {};
  (keys || []).forEach(function(key){
    (monthBag[key] || []).forEach(function(r){
      var d = Number(r && r.day) || 0;
      if (d < 1) return;
      merged[d] = (merged[d] || 0) + (Number(r.qty) || 0);
    });
  });
  return Object.keys(merged).map(Number).sort(function(a,b){ return a - b; }).map(function(d){
    return { day: d, qty: Math.round((merged[d] || 0) * 100) / 100 };
  }).filter(function(r){ return Math.abs(r.qty) > 0.00005; });
}

/**
 * 抽屉内「当月入库曲线」：日柱 + 累计线
 * @param {string} canvasId
 * @param {{labels:string[], daily:number[], color?:string, cumColor?:string}} series
 * @param {string} chartKey window 上挂载的图表句柄名
 */
function paintInboundCurveChart(canvasId, series, chartKey){
  var canvas = document.getElementById(canvasId);
  if (!canvas || typeof Chart === 'undefined') return null;
  var key = chartKey || '_inboundCurveChart';
  if (window[key]) { try { window[key].destroy(); } catch (e) {} window[key] = null; }
  var labels = (series && series.labels) || [];
  var daily = (series && series.daily) || [];
  if (!labels.length) return null;
  var color = (series && series.color) || '#F59E0B';
  var cumColor = (series && series.cumColor) || '#38BDF8';
  var cum = [];
  var run = 0;
  daily.forEach(function(v){ run += Number(v) || 0; cum.push(Math.round(run * 100) / 100); });
  var tick = '#6B7280';
  var grid = 'rgba(127,157,185,.2)';
  window[key] = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [
        {
          type: 'bar',
          label: '当日入库',
          data: daily,
          backgroundColor: color,
          borderRadius: 3,
          order: 2,
          yAxisID: 'y'
        },
        {
          type: 'line',
          label: '累计入库',
          data: cum,
          borderColor: cumColor,
          backgroundColor: 'transparent',
          pointRadius: 2,
          pointHoverRadius: 4,
          tension: 0.25,
          order: 1,
          yAxisID: 'y1'
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: true, labels: { color: tick, boxWidth: 10, font: { size: 10 } } },
        tooltip: {
          callbacks: {
            label: function(ctx){
              var v = Number(ctx.raw) || 0;
              return ctx.dataset.label + ': ' + v.toFixed(2) + ' t';
            }
          }
        }
      },
      scales: {
        x: { ticks: { color: tick, font: { size: 9 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 12 }, grid: { display: false } },
        y: { position: 'left', beginAtZero: true, ticks: { color: tick, font: { size: 9 } }, grid: { color: grid }, title: { display: false } },
        y1: { position: 'right', beginAtZero: true, ticks: { color: tick, font: { size: 9 } }, grid: { display: false } }
      }
    }
  });
  return window[key];
}

function inboundCurveShellHtml(canvasId, title){
  return '<div class="inbound-curve-box">'
    + '<div class="inbound-curve-title">' + (title || '当月入库曲线') + '</div>'
    + '<div class="inbound-curve-wrap"><canvas id="' + canvasId + '"></canvas></div>'
    + '</div>';
}

/** 抽屉顶部库存走势壳（与入库曲线同款样式） */
function stockCurveShellHtml(canvasId, title){
  return '<div class="stock-curve-box inbound-curve-box">'
    + '<div class="inbound-curve-title">' + (title || '库存曲线') + '</div>'
    + '<div class="inbound-curve-wrap"><canvas id="' + canvasId + '"></canvas></div>'
    + '</div>';
}

/**
 * 抽屉内「库存曲线」：多系列折线
 * @param {string} canvasId
 * @param {{labels:string[], datasets:{label:string,data:(number|null)[],color?:string}[]}} series
 * @param {string} chartKey
 */
function paintStockTrendChart(canvasId, series, chartKey){
  var canvas = document.getElementById(canvasId);
  if (!canvas || typeof Chart === 'undefined') return null;
  var key = chartKey || '_stockTrendChart';
  if (window[key]) { try { window[key].destroy(); } catch (e) {} window[key] = null; }
  var labels = (series && series.labels) || [];
  var datasetsIn = (series && series.datasets) || [];
  if (!labels.length || !datasetsIn.length) return null;
  var tick = '#6B7280';
  var grid = 'rgba(127,157,185,.2)';
  var palette = ['#4F6EF7', '#0D9488', '#D97706', '#A855F7', '#EF4444', '#06B6D4'];
  var datasets = datasetsIn.map(function(ds, i){
    var color = ds.color || palette[i % palette.length];
    return {
      label: ds.label || ('系列' + (i + 1)),
      data: (ds.data || []).map(function(v){
        if (v == null || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
      }),
      borderColor: color,
      backgroundColor: 'transparent',
      pointRadius: 2,
      pointHoverRadius: 4,
      borderWidth: 2,
      tension: 0.25,
      spanGaps: true,
      fill: false
    };
  });
  window[key] = new Chart(canvas, {
    type: 'line',
    data: { labels: labels, datasets: datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: datasets.length > 1, labels: { color: tick, boxWidth: 10, font: { size: 10 } } },
        tooltip: {
          callbacks: {
            label: function(ctx){
              var v = ctx.raw;
              if (v == null || !isFinite(Number(v))) return ctx.dataset.label + ': —';
              return ctx.dataset.label + ': ' + Number(v).toFixed(2) + ' t';
            }
          }
        }
      },
      scales: {
        x: { ticks: { color: tick, font: { size: 9 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 10 }, grid: { display: false } },
        y: { beginAtZero: false, ticks: { color: tick, font: { size: 9 } }, grid: { color: grid }, title: { display: false } }
      }
    }
  });
  return window[key];
}

/** 库存页抽屉：全厂库存历史（inv.history） */
function getInvStockTrendSeries(mode){
  var hist = ((typeof store !== 'undefined' && store.inv && store.inv.history) || []).slice();
  if (!hist.length) return null;
  var labels = hist.map(function(p){
    var d = String((p && p.date) || '');
    return d.length >= 10 ? d.slice(5) : d;
  });
  var datasets = [];
  if (mode === 'finished') {
    datasets.push({ label: '七彩产成品', data: hist.map(function(p){ return p.finished; }), color: '#4F6EF7' });
  } else if (mode === 'both') {
    datasets.push({ label: '库存合计', data: hist.map(function(p){ return p.stock; }), color: '#EF4444' });
    datasets.push({ label: '七彩产成品', data: hist.map(function(p){ return p.finished; }), color: '#4F6EF7' });
  } else {
    datasets.push({ label: '库存合计', data: hist.map(function(p){ return p.stock; }), color: '#EF4444' });
  }
  var hasPoint = datasets.some(function(ds){
    return (ds.data || []).some(function(v){ return v != null && isFinite(Number(v)); });
  });
  if (!hasPoint) return null;
  return { labels: labels, datasets: datasets };
}

/** 产品抽屉：单品库存历史（inv.productHistory[code]） */
function getInvProductStockTrendSeries(code){
  var key = String(code || '').trim();
  if (!key) return null;
  var series = (typeof store !== 'undefined' && store.inv && store.inv.productHistory)
    ? store.inv.productHistory[key]
    : null;
  if (!series || !series.length) return null;
  var labels = series.map(function(p){
    var d = String((p && p.date) || '');
    return d.length >= 10 ? d.slice(5) : d;
  });
  var data = series.map(function(p){
    var v = p && p.stock;
    if (v == null || v === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  });
  var hasPoint = data.some(function(v){ return v != null && isFinite(Number(v)); });
  if (!hasPoint) return null;
  return {
    labels: labels,
    datasets: [{ label: key + ' 库存合计', data: data, color: '#EF4444' }]
  };
}

/** 原料监控抽屉：单品可用库存历史（rawMaterials.productHistory[key]） */
function getRawMaterialStockTrendSeries(rawKey){
  var key = String(rawKey || '').trim();
  if (!key) return null;
  var series = (typeof store !== 'undefined' && store.rawMaterials && store.rawMaterials.productHistory)
    ? store.rawMaterials.productHistory[key]
    : null;
  if (!series || !series.length) return null;
  var labels = series.map(function(p){
    var d = String((p && p.date) || '');
    return d.length >= 10 ? d.slice(5) : d;
  });
  var data = series.map(function(p){
    var v = p && p.stock;
    if (v == null || v === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  });
  var hasPoint = data.some(function(v){ return v != null && isFinite(Number(v)); });
  if (!hasPoint) return null;
  return {
    labels: labels,
    datasets: [{ label: key + ' 可用库存', data: data, color: '#4F6EF7' }]
  };
}
