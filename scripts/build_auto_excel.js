#!/usr/bin/env node
/**
 * build_auto_excel.js
 * 从 SAP 导出原始数据 → 自动填充生产运营看板和库存报表
 *
 * 用法: node scripts/build_auto_excel.js
 * 输出:
 *   1.数据源/制造一部/生产中心运营看板_auto.xlsx
 *   1.数据源/制造二部/生产中心运营看板-制造二部_auto.xlsx
 *   1.数据源/制造一部/26年库存报表_auto.xlsx
 */

const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const EXPORT_DIR = path.join(ROOT, '1.数据源', 'SAP导出');
const DEPT1_DIR = path.join(ROOT, '1.数据源', '制造一部');
const DEPT2_DIR = path.join(ROOT, '1.数据源', '制造二部');

// ── 工具函数 ─────────────────────────────────────────────

function findLatestFile(dir, prefix, exclude) {
  const files = fs.readdirSync(dir).filter(f => {
    if (!(f.endsWith('.XLSX') || f.endsWith('.xlsx'))) return false;
    if (!f.startsWith(prefix)) return false;
    if (exclude && f.includes(exclude)) return false;
    const rest = f.slice(prefix.length);
    if (rest && /^[A-Za-z]/.test(rest)) return false; // skip CHANLIANG_INTER_ / ZHONGJT_Z400_
    return true;
  });
  if (files.length === 0) throw new Error(`No file found: ${prefix}*.xlsx in ${dir}`);
  files.sort();
  return path.join(dir, files[files.length - 1]);
}

function readSAPSheet(filePath) {
  const wb = XLSX.readFile(filePath);
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
}

function readTemplate(filePath) {
  return XLSX.readFile(filePath, { cellFormula: true, cellStyles: true });
}

/** 日更页签：优先当年精确名，否则模糊匹配「产量/发货/拼混 + 日更」 */
function resolveDailySheetName(sheetNames, kind) {
  const names = sheetNames || [];
  const year = new Date().getFullYear();
  const exact = {
    '产量': year + '年产量（日更）',
    '发货': year + '年发货情况（日更）',
    '拼混': year + '年拼混单（日更）'
  }[kind];
  if (exact && names.indexOf(exact) >= 0) return exact;
  const reAny = {
    '产量': /^\d{4}年产量（日更）$/,
    '发货': /^\d{4}年发货情况（日更）$/,
    '拼混': /^\d{4}年拼混单（日更）$/
  }[kind];
  if (reAny) {
    const hit = names.find(n => reAny.test(String(n || '')));
    if (hit) return hit;
  }
  const fuzzy = {
    '产量': n => /产量/.test(n) && /日更/.test(n),
    '发货': n => /发货/.test(n) && /日更/.test(n),
    '拼混': n => /拼混/.test(n) && /日更/.test(n)
  }[kind];
  if (!fuzzy) return null;
  return names.find(n => fuzzy(String(n || ''))) || null;
}

function replaceDailySheet(wb, kind, sheet) {
  const name = resolveDailySheetName(wb.SheetNames, kind);
  if (!name) throw new Error('模板缺少日更页签: ' + kind);
  wb.Sheets[name] = sheet;
  return name;
}

/** Convert value to number or keep as-is for Excel serial dates */
function toNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return isNaN(n) ? v : n;
}

/** Create a cell object with formula */
function F(formula) {
  return { t: 'n', f: formula, v: 0 };
}

// ── Sheet 构建函数 ────────────────────────────────────────

/**
 * 产量（日更）← CHANLIANG (ZPPR008 产量布局)
 * SAP 11列 → 看板 19列 (11数据 + 8公式)
 */
function buildChanLiangSheet(rawData) {
  const rows = [];
  const header = ['库存地点', '凭证中的过账日期', '工段', '旧物料号', '批号',
    '以录入项单位表示的数量', '订单号', '工厂', '物料描述', 'MRP控制员姓名',
    '订单类型', '类别', '产量', '染颜料', '月份', '区域', '能源产量', '年', '月份'];
  rows.push(header);

  for (let i = 1; i < rawData.length; i++) {
    const src = rawData[i];
    if (!src || src.every(x => x === null || x === undefined)) continue;
    const r = i + 1; // Excel row (1-indexed, header is row 1)

    rows.push([
      src[0],                      // A: 库存地点
      toNum(src[1]),               // B: 凭证中的过账日期 (日期序列号/日期)
      src[2],                      // C: 工段
      src[3],                      // D: 旧物料号
      src[4],                      // E: 批号
      toNum(src[5]),               // F: 以录入项单位表示的数量
      src[6],                      // G: 订单号
      src[7],                      // H: 工厂
      src[8],                      // I: 物料描述
      src[9],                      // J: MRP控制员姓名
      src[10],                     // K: 订单类型
      F(`VLOOKUP(D${r},分类!E:F,2,FALSE)`),    // L: 类别
      F(`VLOOKUP(D:D,分类!AM:AN,2,)`),          // M: 产量
      F(`VLOOKUP(D${r},分类!R:S,2,FALSE)`),     // N: 染颜料
      F(`MONTH(B:B)`),                           // O: 月份(数字)
      F(`VLOOKUP(C${r},分类!AT:AU,2,FALSE)`),    // P: 区域
      F(`VLOOKUP(D${r},分类!AG:AH,2,FALSE)`),    // Q: 能源产量
      F(`YEAR(B:B)`),                             // R: 年
      F(`MONTH(B:B)&"月"`),                       // S: 月份(文本)
    ]);
  }

  const ws = XLSX.utils.aoa_to_sheet(rows);
  // Set column widths for readability
  ws['!cols'] = [
    { wch: 8 }, { wch: 14 }, { wch: 8 }, { wch: 14 }, { wch: 20 },
    { wch: 12 }, { wch: 14 }, { wch: 8 }, { wch: 28 }, { wch: 12 },
    { wch: 10 }, { wch: 10 }, { wch: 8 }, { wch: 10 }, { wch: 8 },
    { wch: 12 }, { wch: 10 }, { wch: 8 }, { wch: 10 },
  ];
  return ws;
}

/**
 * 拼混单（日更）← PINHUN (ZPPU008)
 * SAP 26列 → 看板 28列 (26数据 + 2公式)
 */
function buildPinHunSheet(rawData) {
  const rows = [];
  const header = ['拼混单号', '总釜数', '工厂', '物料编号', '批号',
    '生产管理员', '工段描述', '基本开始日期', '基本完成日期', '单罐数量',
    '总计划量', '名称', '基本计量单位', '物料类型', '物料类型描述',
    '物料描述', '旧物料号', '订单号', '剩余可占用数量', '批号_前',
    '当前罐数', '删除标记', '备注', '生产版本', '占用数量',
    '审批状态(A-无需审批/B-需审批/C-审批通过/D-拒绝审批)', '月份', '类别'];
  rows.push(header);

  for (let i = 1; i < rawData.length; i++) {
    const src = rawData[i];
    if (!src || src.every(x => x === null || x === undefined)) continue;
    const r = i + 1;

    // Columns A-AA (1-27): raw data from SAP
    const row = [];
    for (let c = 0; c < 26; c++) {
      row.push(c === 7 || c === 8 ? toNum(src[c]) : src[c]); // dates at H,I
    }
    // AB(28): 月份 = MONTH(H:H)
    row.push(F(`MONTH(H:H)`));
    // AC(29): 类别 = VLOOKUP(Q, 分类!W:X, 2)
    row.push(F(`VLOOKUP(Q${r},[2]分类!W:X,2,FALSE)`));

    rows.push(row);
  }

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = Array(28).fill(null).map(() => ({ wch: 14 }));
  return ws;
}

/**
 * 发货情况（日更）← XIAOSHOU (ZSDR016)
 * SAP 9列 → 看板 14列 (9数据 + 5公式)
 */
function buildXiaoShouSheet(rawData) {
  const rows = [];
  const header = ['交货单描述', '实际发货过账日期', '制单人名称', '工厂',
    '包装形式', '旧物料编号', '交货数量', '批号', '批次',
    '类别', '月份', '类别2', '周期', '库存类别'];
  rows.push(header);

  for (let i = 1; i < rawData.length; i++) {
    const src = rawData[i];
    if (!src || src.every(x => x === null || x === undefined)) continue;
    const r = i + 1;

    rows.push([
      src[0],                                   // A: 交货单描述
      toNum(src[1]),                            // B: 实际发货过账日期
      src[2],                                   // C: 制单人名称
      src[3],                                   // D: 工厂
      src[4],                                   // E: 包装形式
      src[5],                                   // F: 旧物料编号
      toNum(src[6]),                            // G: 交货数量
      src[7],                                   // H: 批号
      src[8],                                   // I: 批次
      F(`VLOOKUP(F${r},分类!W:X,2,FALSE)`),     // J: 类别
      F(`MONTH(B:B)`),                           // K: 月份
      F(`VLOOKUP(F${r},分类!W:Y,3,FALSE)`),     // L: 类别2
      F(`VLOOKUP(B:B,分类!AW:AX,2,FALSE)`),      // M: 周期
      F(`VLOOKUP(F:F,分类!AQ:AR,2,)`),           // N: 库存类别
    ]);
  }

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = Array(14).fill(null).map(() => ({ wch: 14 }));
  return ws;
}

/**
 * ZPPR013成品、半成品 ← KUCUN
 * 按列头名映射到模板 21 列，并追加深挖常用列（全布局兼容）
 */
const ZPPR_TEMPLATE_HEADERS = [
  '旧物料号', '鞍山成品总和', '七彩成品可用库存', '半成品旧物料号', '粉料在产库存',
  '半成品总库存', '半成品占用量', '半成品可用库存', '七彩可用库存', '上海库',
  '上海在途货', '广州库', '广州在途货', '天津库', '天津在途货',
  '寄售仓库（普立万）', '寄售仓库（威士伯上海）', '寄售仓库（威士伯广州）', '待交订单',
  '半成品质检库存', '半成品冻结库存'
];
const ZPPR_EXTRA_HEADERS = [
  '七彩成品库存', '成品质检库存', '冻结库存', '船样数量', '七彩总船样',
  '拼混计划占用成品数量', '半成品非限制库存', '总库存'
];

function normHeader(v) {
  return String(v == null ? '' : v).replace(/\u3000/g, ' ').trim()
    .replace(/\(/g, '（').replace(/\)/g, '）');
}

function buildKucunSheet(rawData) {
  const srcHeader = (rawData[0] || []).map(normHeader);
  const hmap = {};
  srcHeader.forEach((h, i) => { if (h && hmap[h] == null) hmap[h] = i; });
  const extras = [];
  ZPPR_EXTRA_HEADERS.forEach(h => {
    const nh = normHeader(h);
    if (nh && hmap[nh] != null && !ZPPR_TEMPLATE_HEADERS.includes(nh) && !extras.includes(nh)) extras.push(nh);
  });
  srcHeader.forEach(h => {
    if (h && !ZPPR_TEMPLATE_HEADERS.includes(h) && !extras.includes(h)) extras.push(h);
  });
  const target = ZPPR_TEMPLATE_HEADERS.concat(extras);
  const rows = [target.slice()];
  for (let i = 1; i < rawData.length; i++) {
    const src = rawData[i];
    if (!src || src.every(x => x === null || x === undefined)) continue;
    rows.push(target.map(h => {
      const idx = hmap[h];
      return idx == null ? null : toNum(src[idx]);
    }));
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = Array(target.length).fill(null).map(() => ({ wch: 14 }));
  return ws;
}

/**
 * 库存报表 ZMMR001 系列 (ZHONGJT / ZHONGJT_Z400)
 * SAP 20列 → 库存报表 20列 (纯数据，无公式)
 */
function buildZhongjtSheet(rawData) {
  const rows = [];
  if (rawData.length > 0) {
    rows.push(rawData[0].map(h => String(h || '')));
  }
  for (let i = 1; i < rawData.length; i++) {
    const src = rawData[i];
    if (!src || src.every(x => x === null || x === undefined)) continue;
    rows.push(src.map(v => toNum(v)));
  }

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = Array(20).fill(null).map(() => ({ wch: 14 }));
  return ws;
}

// ── 主流程 ─────────────────────────────────────────────────

console.log('═══════════════════════════════════════════');
console.log('  自动版 Excel 生成 — 生产运营看板 & 库存报表');
console.log('═══════════════════════════════════════════\n');

// ── Step 1: 读取 SAP 导出数据 ──
console.log('[1/5] 读取 SAP 导出数据...');

const sapFiles = {
  chanliang: findLatestFile(EXPORT_DIR, 'CHANLIANG_'),
  pinhun: findLatestFile(EXPORT_DIR, 'PINHUN_'),
  xiaoshou: findLatestFile(EXPORT_DIR, 'XIAOSHOU_'),
  kucun: findLatestFile(EXPORT_DIR, 'KUCUN_'),
  zhongjt: findLatestFile(EXPORT_DIR, 'ZHONGJT_', 'Z400'),
  zhongjt_z400: findLatestFile(EXPORT_DIR, 'ZHONGJT_Z400_'),
};

const sapData = {};
for (const [key, fp] of Object.entries(sapFiles)) {
  console.log(`  读取 ${path.basename(fp)}...`);
  sapData[key] = readSAPSheet(fp);
  console.log(`    → ${sapData[key].length} 行`);
}

// ── Step 2: 制造一部 auto 看板 ──
console.log('\n[2/5] 生成制造一部 auto 看板...');
const tmpl1 = findLatestFile(DEPT1_DIR, '生产中心运营看板2606', '_auto');
const wb1 = readTemplate(tmpl1);
console.log(`  模板: ${path.basename(tmpl1)}`);

// 替换数据 Sheet（按模板实名，不绑死年份）
var s1 = replaceDailySheet(wb1, '产量', buildChanLiangSheet(sapData.chanliang));
console.log(`  ${s1} ← CHANLIANG (${sapData.chanliang.length - 1} 行)`);

var s2 = replaceDailySheet(wb1, '拼混', buildPinHunSheet(sapData.pinhun));
console.log(`  ${s2} ← PINHUN (${sapData.pinhun.length - 1} 行)`);

var s3 = replaceDailySheet(wb1, '发货', buildXiaoShouSheet(sapData.xiaoshou));
console.log(`  ${s3} ← XIAOSHOU (${sapData.xiaoshou.length - 1} 行)`);

wb1.Sheets['ZPPR013成品、半成品'] = buildKucunSheet(sapData.kucun);
console.log(`  ZPPR013成品、半成品 ← KUCUN (${sapData.kucun.length - 1} 行)`);

const out1 = path.join(DEPT1_DIR, '生产中心运营看板_auto.xlsx');
XLSX.writeFile(wb1, out1, { bookType: 'xlsx', type: 'file' });
console.log(`  → 已保存: ${out1}`);

// ── Step 3: 制造二部 auto 看板 ──
console.log('\n[3/5] 生成制造二部 auto 看板...');
const tmpl2 = findLatestFile(DEPT2_DIR, '生产中心运营看板-制造二部', '_auto');
const wb2 = readTemplate(tmpl2);
console.log(`  模板: ${path.basename(tmpl2)}`);

// 制造二部只有产量（日更）
var s2y = replaceDailySheet(wb2, '产量', buildChanLiangSheet(sapData.chanliang));
console.log(`  ${s2y} ← CHANLIANG (${sapData.chanliang.length - 1} 行)`);

const out2 = path.join(DEPT2_DIR, '生产中心运营看板-制造二部_auto.xlsx');
XLSX.writeFile(wb2, out2, { bookType: 'xlsx', type: 'file' });
console.log(`  → 已保存: ${out2}`);

// ── Step 4: 库存报表 auto ──
console.log('\n[4/5] 生成库存报表 auto...');
const tmplInv = findLatestFile(DEPT1_DIR, '26年库存报表');
const wbInv = readTemplate(tmplInv);
console.log(`  模板: ${path.basename(tmplInv)}`);

// 替换库存数据 Sheet (精确匹配 Sheet 名)
const invSheetNames = wbInv.SheetNames;

// 查找匹配的 Sheet 名 (括号可能全角/半角混用)
function findSheet(names, keyword) {
  return names.find(n => n.includes(keyword));
}

const sheet2 = findSheet(invSheetNames, 'ZPPR013');
const sheet3 = findSheet(invSheetNames, 'ZMMR001 Z300');
const sheet4 = findSheet(invSheetNames, 'ZMMR001 Z400');

if (sheet2) {
  wbInv.Sheets[sheet2] = buildKucunSheet(sapData.kucun);
  console.log(`  ${sheet2} ← KUCUN (${sapData.kucun.length - 1} 行)`);
} else {
  console.log('  [WARN] 未找到 ZPPR013 Sheet');
}

if (sheet3) {
  wbInv.Sheets[sheet3] = buildZhongjtSheet(sapData.zhongjt);
  console.log(`  ${sheet3} ← ZHONGJT (${sapData.zhongjt.length - 1} 行)`);
} else {
  console.log('  [WARN] 未找到 ZMMR001 Z300 Sheet');
}

if (sheet4) {
  wbInv.Sheets[sheet4] = buildZhongjtSheet(sapData.zhongjt_z400);
  console.log(`  ${sheet4} ← ZHONGJT_Z400 (${sapData.zhongjt_z400.length - 1} 行)`);
} else {
  console.log('  [WARN] 未找到 ZMMR001 Z400 Sheet');
}

const outInv = path.join(DEPT1_DIR, '26年库存报表_auto.xlsx');
XLSX.writeFile(wbInv, outInv, { bookType: 'xlsx', type: 'file' });
console.log(`  → 已保存: ${outInv}`);

// ── Step 5: 汇总 ──
console.log('\n[5/5] 完成!');
console.log('───────────────────────────────────────────');
console.log(`  制造一部看板: ${path.relative(ROOT, out1)}`);
console.log(`  制造二部看板: ${path.relative(ROOT, out2)}`);
console.log(`  库存报表:     ${path.relative(ROOT, outInv)}`);
console.log('───────────────────────────────────────────');
