/**
 * 仅从 KUCUN_*.XLSX 补齐 inv.productHistory，不重跑整份 build-data。
 * 用法: node scripts/patch_inv_product_history.js
 */
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, '1.数据源');
const DATA_JS = path.join(ROOT, 'data.js');

function roundTon(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}
function kgToTon(v) {
  return roundTon((Number(v) || 0) / 1000);
}
function extractDatePartsFromName(name) {
  const s = String(name || '');
  let m = s.match(/(20\d{2})[.\-_]?((0[1-9]|1[0-2]))[.\-_]?([0-3]\d)/);
  if (m) return { year: Number(m[1]), month: Number(m[2]), day: Number(m[4]) };
  m = s.match(/(?:^|[^\d])(\d{2})(0[1-9]|1[0-2])([0-3]\d)(?:[^\d]|$)/);
  if (m) {
    const yy = Number(m[1]);
    return { year: yy >= 70 ? 1900 + yy : 2000 + yy, month: Number(m[2]), day: Number(m[3]) };
  }
  m = s.match(/(?:^|[^\d])(0[1-9]|1[0-2])([0-3]\d)(?:[^\d]|$)/);
  if (m) {
    return { year: new Date().getFullYear(), month: Number(m[1]), day: Number(m[2]) };
  }
  return null;
}
function extractDateRankFromName(name) {
  const p = extractDatePartsFromName(name);
  return p ? (p.year * 10000 + p.month * 100 + p.day) : 0;
}
function headerIndexMap(headerRow) {
  const map = {};
  (headerRow || []).forEach((h, i) => {
    const key = String(h || '').replace(/\s+/g, '').replace(/\r?\n/g, '');
    if (key && map[key] == null) map[key] = i;
  });
  return map;
}
function pickHeaderIdx(map, names) {
  for (const n of names) {
    const key = String(n).replace(/\s+/g, '');
    if (map[key] != null) return map[key];
  }
  return -1;
}
function parseDeepMap(rows) {
  if (!rows || !rows.length) return null;
  const map = headerIndexMap(rows[0]);
  const iCode = pickHeaderIdx(map, ['旧物料号']);
  if (iCode < 0) return null;
  const iTotal = pickHeaderIdx(map, ['总库存']);
  const iAnshan = pickHeaderIdx(map, ['鞍山成品总和']);
  const iFinished = pickHeaderIdx(map, ['七彩成品库存']);
  const iPowder = pickHeaderIdx(map, ['粉料在产库存']);
  const iSemi = pickHeaderIdx(map, ['半成品总库存']);
  const iSh = pickHeaderIdx(map, ['上海库']);
  const iShT = pickHeaderIdx(map, ['上海在途货']);
  const iGz = pickHeaderIdx(map, ['广州库']);
  const iGzT = pickHeaderIdx(map, ['广州在途货']);
  const iTj = pickHeaderIdx(map, ['天津库']);
  const iTjT = pickHeaderIdx(map, ['天津在途货']);
  const iPlw = pickHeaderIdx(map, ['寄售仓库（普立万）', '寄售仓库(普立万)']);
  const iWs = pickHeaderIdx(map, ['寄售仓库（威士伯上海）', '寄售仓库(威士伯上海)']);
  const iWg = pickHeaderIdx(map, ['寄售仓库（威士伯广州）', '寄售仓库(威士伯广州)']);
  const iUs = pickHeaderIdx(map, ['美国寄售库']);
  const cell = (row, i) => (i >= 0 ? Number(row[i]) || 0 : 0);
  const out = {};
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const code = String(row[iCode] || '').trim();
    if (!code) continue;
    const shanghai = roundTon(kgToTon(cell(row, iSh)) + kgToTon(cell(row, iShT)));
    const guangzhou = roundTon(kgToTon(cell(row, iGz)) + kgToTon(cell(row, iGzT)));
    const tianjin = roundTon(kgToTon(cell(row, iTj)) + kgToTon(cell(row, iTjT)));
    const consign = kgToTon(cell(row, iPlw) + cell(row, iWs) + cell(row, iWg) + cell(row, iUs));
    const anshan = kgToTon(cell(row, iAnshan));
    const finished = kgToTon(cell(row, iFinished));
    const powder = kgToTon(cell(row, iPowder));
    const semi = kgToTon(cell(row, iSemi));
    let total = iTotal >= 0 ? kgToTon(cell(row, iTotal)) : 0;
    if (!(total > 0)) total = roundTon(anshan + powder + semi + shanghai + guangzhou + tianjin + consign);
    if (!(total > 0) && !(finished > 0) && !(anshan > 0)) continue;
    out[code] = total;
  }
  return out;
}

function listKucunFiles() {
  const dir = path.join(SRC, 'SAP导出');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(n => /^KUCUN_/i.test(n) && /\.xlsx?$/i.test(n) && !n.startsWith('~$'))
    .map(n => ({ name: n, fullPath: path.join(dir, n), rank: extractDateRankFromName(n) }))
    .filter(f => f.rank > 0)
    .sort((a, b) => a.rank - b.rank);
}

function main() {
  if (!fs.existsSync(DATA_JS)) {
    console.error('缺少 data.js');
    process.exit(1);
  }
  const files = listKucunFiles();
  console.log('KUCUN 文件数:', files.length);
  const productHistory = {};
  let ok = 0;
  files.forEach(f => {
    try {
      const wb = XLSX.readFile(f.fullPath);
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null });
      const byCode = parseDeepMap(rows);
      if (!byCode) return;
      const parts = extractDatePartsFromName(f.name);
      if (!parts) return;
      const date = parts.year + '-' + String(parts.month).padStart(2, '0') + '-' + String(parts.day).padStart(2, '0');
      Object.keys(byCode).forEach(code => {
        if (!productHistory[code]) productHistory[code] = [];
        productHistory[code].push({ date, stock: byCode[code] });
      });
      ok += 1;
      if (ok % 20 === 0) console.log('  已解析', ok, '/', files.length);
    } catch (e) {
      console.warn('  跳过', f.name, e.message);
    }
  });
  console.log('有效快照:', ok, '单品数:', Object.keys(productHistory).length);

  let raw = fs.readFileSync(DATA_JS, 'utf8');
  const w = {};
  eval(raw.replace('window.INITIAL_DATA', 'w.INITIAL_DATA'));
  if (!w.INITIAL_DATA || !w.INITIAL_DATA.inv) {
    console.error('data.js 无 inv');
    process.exit(1);
  }
  w.INITIAL_DATA.inv.productHistory = productHistory;
  const payload = JSON.stringify(w.INITIAL_DATA);
  const out = 'window.INITIAL_DATA = ' + payload + ';\n';
  fs.writeFileSync(DATA_JS, out, 'utf8');
  const sample = productHistory.PPY004L || [];
  console.log('已写入 data.js · PPY004L 点数:', sample.length,
    sample.length ? ('末点 ' + sample[sample.length - 1].date + '=' + sample[sample.length - 1].stock) : '');
}

main();
