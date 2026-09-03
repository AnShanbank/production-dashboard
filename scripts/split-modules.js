/**
 * Split production-assistant.html into css/ + js/ modules.
 * Preserves original execution order (classic scripts, shared globals).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'production-assistant.html');
const BACKUP_PATH = path.join(ROOT, 'production-assistant.html.bak-before-split');

const lines = fs.readFileSync(HTML_PATH, 'utf8').split(/\r?\n/);
const nl = fs.readFileSync(HTML_PATH, 'utf8').includes('\r\n') ? '\r\n' : '\n';

function sliceLines(start1, end1Inclusive) {
  return lines.slice(start1 - 1, end1Inclusive).join(nl);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function writeFile(rel, content) {
  const full = path.join(ROOT, rel);
  ensureDir(path.dirname(full));
  // Normalize to LF for JS/CSS consistency
  const body = String(content).replace(/\r\n/g, '\n').replace(/\n+$/, '') + '\n';
  fs.writeFileSync(full, body, 'utf8');
  const n = body.split('\n').length - 1;
  console.log('  wrote', rel, '(' + n + ' lines)');
}

// Backup once
if (!fs.existsSync(BACKUP_PATH)) {
  fs.copyFileSync(HTML_PATH, BACKUP_PATH);
  console.log('Backup:', BACKUP_PATH);
}

// --- CSS: lines 18-407 (inside <style>) ---
writeFile('css/app.css', sliceLines(18, 407));

// Module ranges: [startLine, endLine, relativePath]
// Order must match original top-to-bottom execution.
// Early date helpers: shipDbState init in store.js calls formatIsoDate at top-level.
// Across classic <script> tags, function declarations are NOT hoisted — load these first.
const EARLY_UTILS = `function formatIsoDate(date){
  if(!(date instanceof Date) || isNaN(date.getTime())) return '';
  var m=date.getMonth()+1, d=date.getDate();
  return date.getFullYear()+'-'+(m<10?'0':'')+m+'-'+(d<10?'0':'')+d;
}
function formatShortDate(date){
  if(!(date instanceof Date) || isNaN(date.getTime())) return '';
  return (date.getMonth()+1)+'/'+date.getDate();
}
function round2(n){ return Math.round((Number(n)||0)*100)/100; }
`;

const MODULES = [
  [500, 521, 'js/debug.js'],
  [524, 558, 'js/auth.js'],
  [560, 798, 'js/theme.js'],
  ['EARLY', null, 'js/utils-early.js'],
  // store + plan helpers + globals + dept helpers through switchDept
  [799, 1898, 'js/store.js'],
  // utils / excel merge / workshop overrides
  [1899, 2288, 'js/utils.js'],
  // legacy ship sample parse + filters
  [2289, 3227, 'js/ship-sample.js'],
  // drawers
  [3228, 3900, 'js/drawer.js'],
  // chart manager
  [3901, 3930, 'js/charts.js'],
  // dashboard + chain
  [3931, 4271, 'js/view-dashboard.js'],
  // production
  [4272, 4807, 'js/view-production.js'],
  // inventory
  [4808, 4983, 'js/view-inventory.js'],
  // qi hold
  [4984, 5635, 'js/view-qihold.js'],
  // procurement / raw materials
  [5636, 6115, 'js/view-procurement.js'],
  // ship-db core (stage/load/lists through overdue toolbar)
  [6116, 7750, 'js/ship-db-core.js'],
  // ship-db timeline + drawers helpers
  [7751, 10193, 'js/ship-db-timeline.js'],
  // ship-db quality + production + main render + legacy renderShipSample
  [10194, 12397, 'js/ship-db-render.js'],
  // efficiency / variance / plan6 / import view
  [12398, 12662, 'js/view-other.js'],
  // excel import parsers
  [12663, 13514, 'js/import-parse.js'],
  // export
  [13515, 13620, 'js/export.js'],
  // folder auto-import
  [13621, 13893, 'js/folder-import.js'],
  // navigation + boot
  [13894, 13977, 'js/app.js'],
];

const scriptTags = [];
const CACHE = '2026-07-17-split';
const SCRIPT_SRC_LIST = [];

for (const [start, end, rel] of MODULES) {
  let code;
  if (start === 'EARLY') {
    code = EARLY_UTILS;
  } else {
    code = sliceLines(start, end);
  }
  code = code.replace(/^\n+/, '').replace(/\n+$/, '') + '\n';
  // utils.js still contains formatIsoDate/formatShortDate/round2 — keep as redefinitions (harmless)
  writeFile(rel, code);
  const src = rel.replace(/\\/g, '/') + '?v=' + CACHE;
  SCRIPT_SRC_LIST.push(src);
  scriptTags.push('  <script src="' + src + '"></script>');
}

// Persist module list for export / cache-buster tooling
writeFile(
  'js/module-manifest.json',
  JSON.stringify(
    {
      css: 'css/app.css?v=' + CACHE,
      scripts: SCRIPT_SRC_LIST,
      cache: CACHE,
    },
    null,
    2
  )
);

// --- Rebuild HTML shell ---
const headBeforeStyle = sliceLines(1, 16); // through gsap script
const bodyThroughData = sliceLines(409, 498); // </head> ... data.js script line

// Fix: bodyThroughData starts with </head> — we need <link> before </head>
// Lines 1-16 end with gsap. Originally 17 was <style>, 408 </style>, 409 </head>
const head =
  headBeforeStyle +
  nl +
  '<link rel="stylesheet" href="css/app.css?v=' +
  CACHE +
  '">' +
  nl +
  '</head>';

// bodyThroughData currently is "</head>\n<body>..." — strip the </head>
let bodyPart = bodyThroughData;
if (bodyPart.startsWith('</head>')) {
  bodyPart = bodyPart.replace(/^<\/head>\r?\n?/, '');
}

const newHtml = [
  head,
  bodyPart.replace(/\r?\n$/, ''),
  scriptTags.join(nl),
  '</body>',
  '</html>',
  '',
].join(nl);

fs.writeFileSync(HTML_PATH, newHtml.replace(/\r\n/g, '\n'), 'utf8');
console.log('Rewrote production-assistant.html');
console.log('Modules:', MODULES.length);
