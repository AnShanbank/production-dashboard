var http = require('http');
var os = require('os');
var fs = require('fs');
var path = require('path');
var zlib = require('zlib');
var querystring = require('querystring');
var { execSync, execFileSync, spawn } = require('child_process');

var PYTHON_BIN = process.env.PYTHON_BIN || '';
var SHIP_ASSISTANT_DIR = path.join(__dirname, '订单匹配跟进助手');
var SHIP_MAIN_DB = path.join(SHIP_ASSISTANT_DIR, 'data', 'ship_tracking.db');
var SHIP_MATERIAL_OVERVIEW_PATH = 'D:\\曹金裕\\物流部轮岗学习\\物流部\\wiki\\overview\\制造产品物料对照.md';
var PYTHON_CANDIDATES = process.platform === 'win32'
  ? [
      { command: 'python', extraArgs: [] },
      { command: 'py', extraArgs: ['-3'] },
      { command: 'python3', extraArgs: [] }
    ]
  : [
      { command: 'python3', extraArgs: [] },
      { command: 'python', extraArgs: [] }
    ];

var shipMaterialMapCache = {
  filePath: SHIP_MATERIAL_OVERVIEW_PATH,
  mtimeMs: 0,
  byCode: {}
};

function normalizeMaterialCode(code) {
  return String(code || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

function pickShipMaterialCode(order) {
  var materialNo = normalizeMaterialCode(order && order.material_no);
  var oldNo = normalizeMaterialCode(order && order.old_material_no);
  var hasAlpha = function(value) { return /[A-Z]/.test(String(value || '')); };
  if (oldNo) return oldNo;
  if (materialNo && hasAlpha(materialNo)) return materialNo;
  return oldNo || materialNo || '';
}

function getShipBusinessKeySql() {
  // 与 ship_assistant.core._business_order_key 保持一致：键不含批号/批次，避免换批被当成消失
  return "CASE WHEN COALESCE(order_no, '') != '' THEN COALESCE(sales_document_no, '') || '|' || COALESCE(order_no, '') WHEN COALESCE(old_material_no, '') != '' OR COALESCE(material_no, '') != '' THEN COALESCE(sales_document_no, '') || '||' || COALESCE(NULLIF(old_material_no, ''), material_no, '') ELSE COALESCE(sales_document_no, '') END";
}

function deriveCategoryFromSeries(seriesName) {
  var series = String(seriesName || '').trim();
  if (!series) return '其他';
  if (series.indexOf('中间体') >= 0 || series.indexOf('原料') >= 0) return '中间体/原料';
  if (series.indexOf('荧光') >= 0) return '荧光';
  if (series.indexOf('溶剂') >= 0) return '溶剂染料';
  if (series.indexOf('颜料') >= 0) return '染颜料';
  return '其他';
}

function parseShipMaterialOverview(markdownText) {
  var byCode = {};
  var currentSeries = '';
  String(markdownText || '').split(/\r?\n/).forEach(function(rawLine) {
    var line = String(rawLine || '').trim();
    if (!line) return;
    if (line.indexOf('## ') === 0) {
      currentSeries = line.slice(3).trim();
      return;
    }
    if (!currentSeries || line.indexOf('|') !== 0) return;
    if (line.indexOf('物料编码') >= 0) return;
    if (/^\|[\s\-|:]+\|?$/.test(line)) return;
    var cells = line.split('|').slice(1, -1).map(function(cell) {
      return String(cell || '').trim();
    });
    if (!cells.length) return;
    var code = normalizeMaterialCode(cells[0]);
    if (!code) return;
    byCode[code] = {
      product_category: deriveCategoryFromSeries(currentSeries),
      product_series: currentSeries,
      product_name: cells[1] || '',
      product_desc: cells[2] || '',
      source_rule: 'obsidian_overview'
    };
  });
  return byCode;
}

function getShipMaterialMap() {
  try {
    var stat = fs.statSync(shipMaterialMapCache.filePath);
    if (shipMaterialMapCache.mtimeMs === stat.mtimeMs && shipMaterialMapCache.byCode && Object.keys(shipMaterialMapCache.byCode).length) {
      return shipMaterialMapCache.byCode;
    }
    var content = fs.readFileSync(shipMaterialMapCache.filePath, 'utf-8');
    shipMaterialMapCache.byCode = parseShipMaterialOverview(content);
    shipMaterialMapCache.mtimeMs = stat.mtimeMs;
    return shipMaterialMapCache.byCode;
  } catch (error) {
    return {};
  }
}

function enrichShipOrderProductClassification(orders) {
  var materialMap = getShipMaterialMap();
  return (orders || []).map(function(order) {
    var materialCode = pickShipMaterialCode(order);
    var match = materialCode ? materialMap[materialCode] : null;
    if (!match) {
      order.product_category_source = order.product_class_rule || 'fallback';
      return order;
    }
    order.product_category = match.product_category;
    order.product_series = match.product_series;
    order.product_series_key = materialCode;
    order.product_name = match.product_name || order.product_name || '';
    order.product_desc = match.product_desc || order.product_desc || '';
    order.product_category_source = match.source_rule;
    return order;
  });
}

/** 用《制造产品物料对照》覆盖统一包装品名列 */
function enrichPackagingProductNames(result) {
  if (!result || !Array.isArray(result.products)) return result;
  var materialMap = getShipMaterialMap();
  var hit = 0;
  result.products.forEach(function(product) {
    var code = normalizeMaterialCode(product && product.code);
    var match = code ? materialMap[code] : null;
    if (!match) {
      product.name_source = product.name_source || 'delivery';
      return;
    }
    var wikiName = String(match.product_name || '').trim();
    if (!wikiName) wikiName = String(match.product_desc || '').trim();
    if (!wikiName) {
      product.name_source = product.name_source || 'delivery';
      return;
    }
    product.product_name = wikiName;
    product.name = wikiName;
    product.product_series = match.product_series || '';
    product.name_source = 'material_overview';
    hit++;
  });
  result.summary = result.summary || {};
  result.summary.name_mapped_count = hit;
  result.summary.name_map_file = path.basename(SHIP_MATERIAL_OVERVIEW_PATH);
  return result;
}

function getLatestShipSourceFile() {
  var defaultPath = path.join('1.数据源', '船样', '船样.xlsx').replace(/\\/g, '/');
  var dirPath = path.join(__dirname, '1.数据源', '船样');
  try {
    if (!fs.existsSync(dirPath)) return defaultPath;
    var list = fs.readdirSync(dirPath);
    var candidates = list.filter(function(name) {
      return /^船样.*\.(xlsx|XLSX)$/.test(String(name || ''));
    });
    if (!candidates.length) return defaultPath;
    var best = candidates.map(function(name) {
      var full = path.join(dirPath, name);
      var stat = fs.statSync(full);
      return { name: name, mtimeMs: stat ? stat.mtimeMs : 0 };
    }).sort(function(a, b) {
      return (b.mtimeMs || 0) - (a.mtimeMs || 0);
    })[0];
    return path.join('1.数据源', '船样', best.name).replace(/\\/g, '/');
  } catch (error) {
    return defaultPath;
  }
}

function handleShipDefaultSource(res) {
  sendJson(res, 200, { ok: true, file: getLatestShipSourceFile() });
}

function clientAcceptsGzip(req) {
  if (!req) return false;
  return String(req.headers['accept-encoding'] || '').toLowerCase().indexOf('gzip') >= 0;
}

function sendBuffer(req, res, statusCode, headers, body) {
  var buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  var ct = String((headers && headers['Content-Type']) || '');
  if (buf.length > 1024 && clientAcceptsGzip(req) && /text\/|javascript|json|charset=utf-8/i.test(ct)) {
    try {
      var compressed = zlib.gzipSync(buf, { level: 6 });
      var outHeaders = Object.assign({}, headers, {
        'Content-Encoding': 'gzip',
        'Content-Length': compressed.length,
        'Vary': 'Accept-Encoding'
      });
      res.writeHead(statusCode, outHeaders);
      res.end(compressed);
      return;
    } catch (gzipErr) {}
  }
  res.writeHead(statusCode, headers);
  res.end(buf);
}

function sendJson(res, statusCode, payload, req) {
  sendBuffer(req, res, statusCode, { 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify(payload));
}

function sendError(res, error, output) {
  sendJson(res, 500, {
    ok: false,
    error: error && (error.stderr || error.stdout || error.message || String(error)),
    output: output || ''
  });
}

function readJsonBody(req, callback) {
  var body = '';
  req.on('data', function(chunk) {
    body += chunk.toString();
  });
  req.on('end', function() {
    try {
      callback(null, body ? JSON.parse(body) : {});
    } catch (error) {
      callback(error);
    }
  });
}

function handleSopExportHr(req, res) {
  readJsonBody(req, function(err, body) {
    if (err) {
      sendError(res, err);
      return;
    }
    try {
      var workDir = path.join(__dirname, '供应链流程', '_work');
      if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });
      var tmpIn = path.join(workDir, 'sop_export_in.json');
      var tmpOut = path.join(workDir, 'sop_export_out.xlsx');
      fs.writeFileSync(tmpIn, JSON.stringify(body || {}), 'utf8');
      var script = path.join(__dirname, '供应链流程', 'scripts', 'export_sop_hr_xlsx.py');
      var pyCmds = PYTHON_BIN
        ? [{ command: PYTHON_BIN, extraArgs: [] }]
        : PYTHON_CANDIDATES;
      var lastErr = null;
      var ok = false;
      for (var i = 0; i < pyCmds.length; i++) {
        try {
          var args = (pyCmds[i].extraArgs || []).concat([script, tmpIn, tmpOut]);
          execFileSync(pyCmds[i].command, args, {
            cwd: __dirname,
            encoding: 'utf-8',
            timeout: 120000,
            windowsHide: true
          });
          ok = true;
          break;
        } catch (e) {
          lastErr = e;
        }
      }
      if (!ok) throw lastErr || new Error('Python 导出失败');
      var buf = fs.readFileSync(tmpOut);
      var filename = encodeURIComponent((body && body.filename) || '事业部SOP工作指导.xlsx');
      res.writeHead(200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': "attachment; filename*=UTF-8''" + filename,
        'Content-Length': buf.length
      });
      res.end(buf);
    } catch (e) {
      sendError(res, e);
    }
  });
}

function ensureShipAssistantDir() {
  if (!fs.existsSync(SHIP_ASSISTANT_DIR)) {
    throw new Error('未找到订单匹配模块目录: ' + SHIP_ASSISTANT_DIR);
  }
}

function resolveRepoPath(filePath, fallbackPath) {
  var target = filePath || fallbackPath;
  if (!target) return '';
  return path.isAbsolute(target) ? target : path.join(__dirname, target);
}

function getLanIpv4List() {
  var interfaces = os.networkInterfaces();
  var ips = [];
  Object.keys(interfaces || {}).forEach(function(name) {
    (interfaces[name] || []).forEach(function(info) {
      if (!info || info.family !== 'IPv4' || info.internal) return;
      ips.push(info.address);
    });
  });
  return ips;
}

// #region debug-point A:ship-debug-config
function getShipDebugConfig() {
  var envPath = path.join(__dirname, '.dbg', 'ship-db-api.env');
  var config = {
    url: 'http://127.0.0.1:7777/event',
    sessionId: 'ship-db-api'
  };
  try {
    var content = fs.readFileSync(envPath, 'utf-8');
    content.split(/\r?\n/).forEach(function(line) {
      if (line.indexOf('DEBUG_SERVER_URL=') === 0) {
        config.url = line.slice('DEBUG_SERVER_URL='.length).trim() || config.url;
      }
      if (line.indexOf('DEBUG_SESSION_ID=') === 0) {
        config.sessionId = line.slice('DEBUG_SESSION_ID='.length).trim() || config.sessionId;
      }
    });
  } catch (e) {}
  return config;
}

function reportShipDebugEvent(hypothesisId, location, msg, data, runId) {
  try {
    var config = getShipDebugConfig();
    var target = new URL(config.url);
    var payload = JSON.stringify({
      sessionId: config.sessionId,
      runId: runId || 'pre-fix',
      hypothesisId: hypothesisId,
      location: location,
      msg: msg,
      data: data || {},
      ts: Date.now()
    });
    var req = http.request({
      hostname: target.hostname,
      port: target.port,
      path: target.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, function(res) {
      res.resume();
    });
    req.on('error', function() {});
    req.write(payload);
    req.end();
  } catch (e) {}
}
// #endregion

function runShipPython(args, timeout) {
  ensureShipAssistantDir();
  var candidates = PYTHON_BIN
    ? [{ command: PYTHON_BIN, extraArgs: [] }]
    : PYTHON_CANDIDATES;
  var lastError = null;
  for (var i = 0; i < candidates.length; i++) {
    var candidate = candidates[i];
    try {
      // #region debug-point B:run-ship-python-start
      reportShipDebugEvent('B', 'server.js:runShipPython:start', '[DEBUG] runShipPython start', {
        command: candidate.command,
        extraArgs: candidate.extraArgs,
        argCount: args.length,
        timeout: timeout || 60000,
        firstArg: args[0] || '',
        secondArgPreview: String(args[1] || '').slice(0, 120)
      });
      // #endregion
      return execFileSync(candidate.command, candidate.extraArgs.concat(args), {
        cwd: __dirname,
        encoding: 'utf-8',
        timeout: timeout || 60000,
        maxBuffer: 50 * 1024 * 1024,
        windowsHide: true,
        env: Object.assign({}, process.env, {
          PYTHONIOENCODING: 'utf-8',
          PYTHONUTF8: '1'
        })
      }).trim();
    } catch (error) {
      // #region debug-point C:run-ship-python-error
      reportShipDebugEvent('C', 'server.js:runShipPython:error', '[DEBUG] runShipPython error', {
        command: candidate.command,
        errorMessage: String(error && error.message || ''),
        stderr: String(error && error.stderr || '').slice(0, 500),
        stdout: String(error && error.stdout || '').slice(0, 500),
        code: error && error.code || ''
      });
      // #endregion
      lastError = error;
      var missingBinary = error && (error.code === 'ENOENT'
        || String(error.message || '').indexOf('not recognized') >= 0
        || String(error.message || '').indexOf('not found') >= 0);
      if (!missingBinary || PYTHON_BIN) {
        throw error;
      }
    }
  }
  throw lastError || new Error('未找到可用的 Python 解释器');
}

function parseShipPythonJson(stdout) {
  var text = String(stdout || '').trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (ignore) {}
  var start = text.indexOf('{');
  var end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch (ignore2) {}
  }
  start = text.indexOf('[');
  end = text.lastIndexOf(']');
  if (start >= 0 && end > start) {
    return JSON.parse(text.slice(start, end + 1));
  }
  throw new Error('Python 输出无法解析为 JSON: ' + text.slice(0, 240));
}

function runShipModule(script, extraArgs, timeout) {
  var args = ['-c', script, SHIP_ASSISTANT_DIR].concat(extraArgs || []);
  var stdout = runShipPython(args, timeout);
  return parseShipPythonJson(stdout);
}

function getShipImportScript() {
  return [
    'import json, sys',
    'from pathlib import Path',
    'project_root = Path(sys.argv[1])',
    'file_path = Path(sys.argv[2])',
    'snapshot_date = sys.argv[3]',
    'src_dir = project_root / "src"',
    'if str(src_dir) not in sys.path: sys.path.insert(0, str(src_dir))',
    'from ship_assistant import MAIN_DB_DEFAULT, SECURE_DB_DEFAULT, init_databases, replace_snapshot',
    'main_db = project_root / MAIN_DB_DEFAULT',
    'secure_db = project_root / SECURE_DB_DEFAULT',
    'init_databases(main_db, secure_db)',
    'result = replace_snapshot(main_db, file_path, snapshot_date)',
    'print(json.dumps(result, ensure_ascii=False))'
  ].join('\n');
}

function getShipAnalyzeScript() {
  return [
    'import json, sys',
    'from pathlib import Path',
    'project_root = Path(sys.argv[1])',
    'from_date = sys.argv[2]',
    'to_date = sys.argv[3]',
    'output_path = Path(sys.argv[4])',
    'src_dir = project_root / "src"',
    'if str(src_dir) not in sys.path: sys.path.insert(0, str(src_dir))',
    'from ship_assistant import MAIN_DB_DEFAULT, export_change_report',
    'main_db = project_root / MAIN_DB_DEFAULT',
    'summary = export_change_report(main_db, from_date, to_date, output_path)',
    'print(json.dumps(summary, ensure_ascii=False))'
  ].join('\n');
}

function getShipTimelineScript() {
  return [
    'import json, sqlite3, sys',
    'if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")',
    'from pathlib import Path',
    'from datetime import date',
    'db_path = sys.argv[1]',
    'snapshot_date = sys.argv[2]',
    'keyword = sys.argv[3].strip()',
    'repo_root = Path(sys.argv[4])',
    'src_dir = repo_root / "订单匹配跟进助手" / "src"',
    'if str(src_dir) not in sys.path: sys.path.insert(0, str(src_dir))',
    'from ship_assistant.reference_verify import verify_disappearance',
    'conn = sqlite3.connect(db_path)',
    'conn.row_factory = sqlite3.Row',
    'if not keyword:',
    '    print(json.dumps({"tracks": [], "summary": {"track_count": 0, "order_count": 0}}, ensure_ascii=False))',
    '    raise SystemExit(0)',
    'latest_snapshot = snapshot_date or conn.execute("SELECT MAX(snapshot_date) FROM order_daily_status").fetchone()[0] or ""',
    'snapshot_day = date.fromisoformat(latest_snapshot) if latest_snapshot else date.today()',
    'params = [keyword, keyword, "%" + keyword + "%", "%" + keyword + "%", "%" + keyword + "%"]',
    'sql = """WITH raw_dates AS (SELECT ' + getShipBusinessKeySql() + ' AS order_key, MIN(match_date) AS match_date, MIN(order_created_date) AS order_created_date FROM ship_sample_raw GROUP BY 1) SELECT d.snapshot_date, d.order_key, d.sales_document_no, d.order_no, d.sold_to_party, d.material_no, d.old_material_no, d.material_desc, d.customer_masked, d.distribution_channel_name, d.stage_name, d.line_count, d.sales_order_qty, d.blend_plan_reserved_qty, d.inventory_reserved_qty, d.finished_unshipped_qty, d.matched_unshipped_qty, d.unshipped_qty, d.second_reserved_qty, d.first_match_second_unmatch_qty, d.posted_shipped_qty, d.delivery_notice_qty, d.has_inventory_location, d.has_blend_order, d.inventory_locations, d.blend_order_nos, d.batch_nos, d.lot_nos, raw_dates.match_date, raw_dates.order_created_date FROM order_daily_status d LEFT JOIN raw_dates ON raw_dates.order_key = d.order_key WHERE d.sales_document_no = ? OR d.order_key = ? OR d.sales_document_no LIKE ? OR d.order_key LIKE ? OR d.material_desc LIKE ? ORDER BY d.sales_document_no, d.order_key, d.snapshot_date"""',
    'rows = [dict(row) for row in conn.execute(sql, params).fetchall()]',
    'def age_days(day_text):',
    '    try: return max(0, (snapshot_day - date.fromisoformat(str(day_text)[:10])).days)',
    '    except Exception: return None',
    'def order_total_qty(row):',
    '    try:',
    '        v = float(row.get("sales_order_qty") or 0)',
    '    except Exception:',
    '        v = 0',
    '    if v > 0: return v',
    '    try:',
    '        return max(0.0, float(row.get("posted_shipped_qty") or 0) + float(row.get("unshipped_qty") or 0))',
    '    except Exception:',
    '        return 0.0',
    'def current_stage(row):',
    '    if float(row.get("delivery_notice_qty") or 0) > 0:',
    '        return "已通知发货"',
    '    if float(row.get("inventory_reserved_qty") or 0) > 0:',
    '        return "一次匹配-占用成品库(待发货)"',
    '    if float(row.get("blend_plan_reserved_qty") or 0) > 0:',
    '        return "一次匹配-占用拼混计划"',
    '    if float(row.get("second_reserved_qty") or 0) > 0 or float(row.get("finished_unshipped_qty") or 0) > 0:',
    '        return "二次匹配-成品待发"',
    '    if float(row.get("first_match_second_unmatch_qty") or 0) > 0:',
    '        blend_hint = bool(row.get("blend_order_nos")) or float(row.get("has_blend_order") or 0) > 0',
    '        return ("一次匹配-拼混待二次" if blend_hint else "一次匹配-成品待发货")',
    '    return str(row.get("stage_name") or "待匹配")',
    'def shipping_rule(row):',
    '    channel = str(row.get("distribution_channel_name") or "")',
    '    return {"channel_type": ("外贸" if "外贸" in channel else "内贸"), "limit_days": (45 if "外贸" in channel else 30)}',
    'track_map = {}',
    'for row in rows:',
    '    key = row["order_key"]',
    '    if key not in track_map:',
    '        track_map[key] = {"order_key": key, "sales_document_no": row.get("sales_document_no"), "order_no": row.get("order_no"), "sold_to_party": row.get("sold_to_party"), "material_no": row.get("material_no"), "old_material_no": row.get("old_material_no"), "material_desc": row.get("material_desc"), "customer_masked": row.get("customer_masked"), "distribution_channel_name": row.get("distribution_channel_name"), "match_date": row.get("match_date"), "order_created_date": row.get("order_created_date"), "snapshots": []}',
    '    elif row.get("order_created_date") and not track_map[key].get("order_created_date"):',
    '        track_map[key]["order_created_date"] = row.get("order_created_date")',
    '    rule = shipping_rule(row)',
    '    cycle_days = age_days(row.get("match_date"))',
    '    row["business_stage"] = current_stage(row)',
    '    row["shipping_channel_type"] = rule["channel_type"]',
    '    row["shipping_cycle_limit_days"] = rule["limit_days"]',
    '    row["cycle_days"] = cycle_days',
    '    row["is_cycle_overdue"] = 1 if cycle_days is not None and float(row.get("unshipped_qty") or 0) > 0 and cycle_days > rule["limit_days"] else 0',
    '    total = order_total_qty(row)',
    '    shipped = float(row.get("posted_shipped_qty") or 0)',
    '    unshipped = float(row.get("unshipped_qty") or 0)',
    '    matched = float(row.get("matched_unshipped_qty") or 0)',
    '    row["order_total_qty"] = total',
    '    row["shipped_qty"] = shipped',
    '    row["unshipped_matched_qty"] = min(matched, unshipped)',
    '    row["unshipped_unmatched_qty"] = max(0.0, unshipped - row["unshipped_matched_qty"])',
    '    track_map[key]["snapshots"].append(row)',
    'all_snapshot_dates = [r[0] for r in conn.execute("SELECT DISTINCT snapshot_date FROM order_daily_status ORDER BY snapshot_date").fetchall()]',
    'latest_known_snapshot = all_snapshot_dates[-1] if all_snapshot_dates else latest_snapshot',
    '# 第一遍：构建所有 tracks，但不处理消失检查',
    'all_tracks = []',
    'for item in track_map.values():',
    '    snaps = item["snapshots"]',
    '    prev = None',
    '    for snap in snaps:',
    '        tags = []',
    '        if prev is None:',
    '            tags.append("首次出现")',
    '        else:',
    '            prev_blend = float(prev.get("blend_plan_reserved_qty") or 0) > 0',
    '            prev_ready = float(prev.get("second_reserved_qty") or 0) > 0 or float(prev.get("finished_unshipped_qty") or 0) > 0 or float(prev.get("inventory_reserved_qty") or 0) > 0',
    '            curr_blend = float(snap.get("blend_plan_reserved_qty") or 0) > 0',
    '            curr_second = float(snap.get("second_reserved_qty") or 0) > 0 or float(snap.get("finished_unshipped_qty") or 0) > 0',
    '            curr_stock = float(snap.get("inventory_reserved_qty") or 0) > 0',
    '            if prev_blend and curr_second and not curr_blend:',
    '                tags.append("拼混完成，转成品二次匹配")',
    '            if prev_ready and curr_blend:',
    '                tags.append("释放后重新匹配")',
    '            if curr_stock and not prev_ready and not prev_blend:',
    '                tags.append("直接占用成品库")',
    '        if float(snap.get("delivery_notice_qty") or 0) > 0:',
    '            tags.append("已通知发货")',
    '        snap["event_tags"] = tags',
    '        prev = snap',
    '    item["shipped_disappeared"] = 1 if snaps and snaps[-1]["snapshot_date"] != latest_known_snapshot else 0',
    '    all_tracks.append(item)',
    '# 第二遍：消失后按交货单批号/批次自动判定（发货 / 释放重匹配 / 待确认）',
    'tracks = []',
    'for item in all_tracks:',
    '    if item["shipped_disappeared"]:',
    '        snaps = item["snapshots"]',
    '        last = snaps[-1]',
    '        other_sales_lines_in_same_doc = []',
    '        sales_doc = item.get("sales_document_no")',
    '        if sales_doc:',
    '            for t in all_tracks:',
    '                t_sales_doc = t.get("sales_document_no")',
    '                t_order_no = t.get("order_no")',
    '                if t_sales_doc == sales_doc and t_order_no and t_order_no != item.get("order_no"):',
    '                    if t_order_no not in other_sales_lines_in_same_doc:',
    '                        other_sales_lines_in_same_doc.append(t_order_no)',
    '        verify = verify_disappearance(repo_root, sales_doc or "", item.get("order_no") or "", item.get("material_no") or "", item.get("old_material_no") or "", item.get("sold_to_party") or "", last.get("batch_nos"), last.get("lot_nos"), other_sales_lines_in_same_doc=other_sales_lines_in_same_doc, db_path=db_path)',
    '        item["disappearance_verification"] = verify',
    '        disposition = str(verify.get("disposition") or "needs_confirm")',
    '        auto_stage = str(verify.get("auto_stage") or "快照消失待确认")',
    '        item["stage_name"] = auto_stage',
    '        last["stage_name"] = auto_stage',
    '        last["business_stage"] = auto_stage',
    '        tags = list(last.get("event_tags") or [])',
    '        if disposition == "shipped":',
    '            tags.append("后续快照消失，已发货视图/交货单对照命中，判定已发货")',
    '            last["unshipped_qty"] = 0',
    '            last["matched_unshipped_qty"] = 0',
    '            last["finished_unshipped_qty"] = 0',
    '            last["unshipped_matched_qty"] = 0',
    '            last["unshipped_unmatched_qty"] = 0',
    '            total = float(last.get("order_total_qty") or 0)',
    '            if total > 0: last["shipped_qty"] = total',
    '        elif disposition == "rematch":',
    '            tags.append("后续快照消失，已发货视图/交货单均未命中，判定释放重匹配")',
    '        else:',
    '            tags.append("后续快照消失，双重对照存疑，待人工确认")',
    '        if verify.get("verdict"):',
    '            tags.append(verify["verdict"])',
    '        last["event_tags"] = tags',
    '    else:',
    '        snaps = item.get("snapshots") or []',
    '        if snaps: item["stage_name"] = snaps[-1].get("stage_name") or snaps[-1].get("business_stage") or "待匹配"',
    '    tracks.append(item)',
    'tracks.sort(key=lambda x: ((x.get("sales_document_no") or ""), (x.get("order_key") or "")))',
    '# 销售订单基准：船样从7月才有，历史已发货单用销售订单+交货单补全链条',
    'from ship_assistant.sales_order_baseline import ensure_sales_baseline_fresh, build_baseline_timeline_tracks',
    'ensure_sales_baseline_fresh(db_path, repo_root)',
    'covered_docs = set([str(t.get("sales_document_no") or "") for t in tracks if t.get("sales_document_no")])',
    'covered_keys = set([str(t.get("order_key") or "") for t in tracks if t.get("order_key")])',
    'for t in build_baseline_timeline_tracks(conn, keyword):',
    '    doc = str(t.get("sales_document_no") or "")',
    '    key = str(t.get("order_key") or "")',
    '    if key and key in covered_keys: continue',
    '    if doc and doc in covered_docs: continue',
    '    tracks.append(t)',
    '    if doc: covered_docs.add(doc)',
    '    if key: covered_keys.add(key)',
    'tracks.sort(key=lambda x: ((x.get("sales_document_no") or ""), (x.get("order_key") or "")))',
    'from ship_assistant.production_link import enrich_tracks',
    'enrich_tracks(conn, tracks)',
    'from ship_assistant.sales_order_baseline import attach_delivery_timeline_to_tracks',
    'attach_delivery_timeline_to_tracks(conn, tracks)',
    'summary = {"track_count": len(tracks), "order_count": len(set([(t.get("sales_document_no") or t.get("order_key") or "") for t in tracks])), "latest_snapshot": latest_known_snapshot, "baseline_augmented": 1}',
    'print(json.dumps({"tracks": tracks, "summary": summary}, ensure_ascii=False))'
  ].join('\n');
}

function getShipSnapshotsScript() {
  return [
    'import json, sqlite3, sys',
    'if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")',
    'db_path = sys.argv[1]',
    'conn = sqlite3.connect(db_path)',
    'conn.row_factory = sqlite3.Row',
    'rows = conn.execute("SELECT snapshot_date, source_file_name, imported_at, row_count, notes FROM import_batch ORDER BY snapshot_date DESC").fetchall()',
    'print(json.dumps([dict(row) for row in rows], ensure_ascii=False))'
  ].join('\n');
}

function getShipOrdersScript() {
  return [
    'import json, re, sqlite3, sys',
    'if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")',
    'from pathlib import Path',
    'from datetime import date',
    'db_path = sys.argv[1]',
    'snapshot_date = sys.argv[2]',
    'stage_name = sys.argv[3]',
    'keyword = sys.argv[4]',
    'requested_limit = max(1, min(int(sys.argv[5]), 1000))',
    'repo_root = Path(sys.argv[6])',
    'src_dir = repo_root / "订单匹配跟进助手" / "src"',
    'if str(src_dir) not in sys.path: sys.path.insert(0, str(src_dir))',
    'from ship_assistant.reference_verify import verify_disappearance',
    'query_limit = 1000 if stage_name else requested_limit',
    'conn = sqlite3.connect(db_path)',
    'conn.row_factory = sqlite3.Row',
    'params = [snapshot_date, snapshot_date, snapshot_date, snapshot_date]',
    'sql = """WITH raw_dates AS (SELECT ' + getShipBusinessKeySql() + ' AS order_key, MIN(match_date) AS match_date, MIN(order_created_date) AS order_created_date FROM ship_sample_raw WHERE snapshot_date <= ? GROUP BY 1), history AS (SELECT order_key, MIN(snapshot_date) AS first_seen_snapshot, MIN(CASE WHEN matched_unshipped_qty > 0 AND first_match_second_unmatch_qty <= 0 AND (second_reserved_qty > 0 OR inventory_reserved_qty > 0 OR finished_unshipped_qty > 0) THEN snapshot_date END) AS ready_since_snapshot, MIN(CASE WHEN first_match_second_unmatch_qty > 0 OR blend_plan_reserved_qty > 0 OR has_blend_order = 1 THEN snapshot_date END) AS primary_since_snapshot FROM order_daily_status WHERE snapshot_date <= ? GROUP BY order_key), target_orders AS (SELECT order_key, MAX(snapshot_date) as max_date FROM order_daily_status WHERE snapshot_date <= ? GROUP BY order_key HAVING max_date >= date(?, \'-7 days\')) SELECT d.snapshot_date, d.order_key, d.sales_document_no, d.order_no, d.sold_to_party, d.material_no, d.old_material_no, d.material_desc, d.customer_masked, d.sales_region_name, d.distribution_channel_name, d.line_count, d.sales_order_qty, d.blend_plan_reserved_qty, d.inventory_reserved_qty, d.unmatched_qty_primary, d.unmatched_qty_secondary, d.matched_unshipped_qty, d.finished_unshipped_qty, d.unshipped_qty, d.second_reserved_qty, d.first_match_second_unmatch_qty, d.posted_shipped_qty, d.delivery_notice_qty, d.has_inventory_location, d.has_blend_order, d.inventory_locations, d.blend_order_nos, d.batch_nos, d.lot_nos, d.stage_name, raw_dates.match_date, raw_dates.order_created_date, history.first_seen_snapshot, history.ready_since_snapshot, history.primary_since_snapshot FROM order_daily_status d INNER JOIN target_orders t ON d.order_key = t.order_key AND d.snapshot_date = t.max_date LEFT JOIN raw_dates ON raw_dates.order_key = d.order_key LEFT JOIN history ON history.order_key = d.order_key WHERE 1=1"""',
    'if keyword:',
    '    like = "%" + keyword + "%"',
    '    sql += " AND (d.order_key LIKE ? OR d.sales_document_no LIKE ? OR d.order_no LIKE ? OR d.sold_to_party LIKE ? OR d.material_no LIKE ? OR d.material_desc LIKE ? OR d.customer_masked LIKE ?)"',
    '    params.extend([like, like, like, like, like, like, like])',
    'sql += " ORDER BY t.max_date DESC, d.stage_name ASC, d.order_key ASC LIMIT ?"',
    'params.append(query_limit)',
    'rows = [dict(row) for row in conn.execute(sql, params).fetchall()]',
    'snapshot_day = date.fromisoformat(snapshot_date) if snapshot_date else date.today()',
    'def qty(row, key): return float(row.get(key) or 0)',
    'def order_total_qty(row):',
    '    v = qty(row, "sales_order_qty")',
    '    if v > 0: return v',
    '    return max(0.0, qty(row, "posted_shipped_qty") + qty(row, "unshipped_qty"))',
    'def age_days(day_text):',
    '    try: return max(0, (snapshot_day - date.fromisoformat(str(day_text)[:10])).days)',
    '    except (TypeError, ValueError): return None',
    '# 消失行：先标候选，再按交货单批号/批次自动判定阶段',
    'for row in rows:',
    '    if row["snapshot_date"] < snapshot_date:',
    '        total = order_total_qty(row)',
    '        unshipped = qty(row, "unshipped_qty")',
    '        row["sales_order_qty"] = total',
    '        row["unshipped_matched_qty"] = min(qty(row, "matched_unshipped_qty"), unshipped)',
    '        row["unshipped_unmatched_qty"] = max(0.0, unshipped - row["unshipped_matched_qty"])',
    '        row["_disappeared"] = True',
    'for row in rows:',
    '    if not row.get("_disappeared"):',
    '        continue',
    '    other_sales_lines_in_same_doc = []',
    '    sales_doc = row.get("sales_document_no")',
    '    if sales_doc:',
    '        for r in rows:',
    '            r_sales_doc = r.get("sales_document_no")',
    '            r_order_no = r.get("order_no")',
    '            if r_sales_doc == sales_doc and r_order_no and r_order_no != row.get("order_no") and not r.get("_disappeared"):',
    '                if r_order_no not in other_sales_lines_in_same_doc:',
    '                    other_sales_lines_in_same_doc.append(r_order_no)',
    '    verify = verify_disappearance(repo_root, sales_doc or "", row.get("order_no") or "", row.get("material_no") or "", row.get("old_material_no") or "", row.get("sold_to_party") or "", row.get("batch_nos"), row.get("lot_nos"), other_sales_lines_in_same_doc=other_sales_lines_in_same_doc, db_path=db_path)',
    '    row["disappearance_verification"] = verify',
    '    row["disappearance_source_summary"] = verify.get("summary") or ""',
    '    disposition = str(verify.get("disposition") or "needs_confirm")',
    '    auto_stage = str(verify.get("auto_stage") or "快照消失待确认")',
    '    row["stage_name"] = auto_stage',
    '    if disposition == "shipped":',
    '        row["unshipped_qty"] = 0',
    '        row["matched_unshipped_qty"] = 0',
    '        row["finished_unshipped_qty"] = 0',
    '        row["unshipped_matched_qty"] = 0',
    '        row["unshipped_unmatched_qty"] = 0',
    '        total = order_total_qty(row)',
    '        if total > 0: row["posted_shipped_qty"] = max(qty(row, "posted_shipped_qty"), total)',
    '    row.pop("_disappeared", None)',
    'def classify_product(row):',
    '    raw_material = str(row.get("material_no") or "").strip().upper()',
    '    raw_old = str(row.get("old_material_no") or "").strip().upper()',
    '    code = raw_old if re.search(r"[A-Z]", raw_old or "") else raw_material',
    '    if not code: code = raw_old or raw_material',
    '    desc = str(row.get("material_desc") or "").strip()',
    '    compact = re.sub(r"[^A-Z0-9]+", "", code)',
    '    prefix_rules = [',
    '        ("APP", "染颜料", "APP系列"),',
    '        ("PP", "染颜料", "PP系列"),',
    '        ("PS", "染颜料", "PS系列"),',
    '        ("APZ", "中间体", "APZ系列"),',
    '        ("PAX", "中间体", "PAX系列"),',
    '        ("PZ", "中间体", "PZ系列"),',
    '    ]',
    '    for prefix, category, series in prefix_rules:',
    '        if compact.startswith(prefix):',
    '            return category, series, prefix, "prefix"',
    '    alpha_match = re.match(r"([A-Z]+)", compact)',
    '    alpha_prefix = alpha_match.group(1) if alpha_match else ""',
    '    if "中间体" in desc:',
    '        series_key = alpha_prefix or "OTHER"',
    '        return "中间体", (series_key + "系列" if series_key != "OTHER" else "中间体其他"), series_key, "desc"',
    '    if "颜料" in desc or "染料" in desc:',
    '        series_key = alpha_prefix or "OTHER"',
    '        return "染颜料", (series_key + "系列" if series_key != "OTHER" else "染颜料其他"), series_key, "desc"',
    '    series_key = alpha_prefix or (compact[:4] if compact else "OTHER")',
    '    series_label = (series_key + "系列") if series_key != "OTHER" else "未归类系列"',
    '    return "其他", series_label, series_key, "fallback"',
    'for row in rows:',
    '    primary_gap = qty(row, "first_match_second_unmatch_qty") > 0',
    '    second_reserved = qty(row, "second_reserved_qty") > 0',
    '    stock_reserved = qty(row, "inventory_reserved_qty") > 0 or bool(row.get("has_inventory_location"))',
    '    finished = qty(row, "finished_unshipped_qty") > 0',
    '    notified = qty(row, "delivery_notice_qty") > 0',
    '    if notified:',
    '        route_key, route_label = "delivery_notified", "已通知发货"',
    '    elif primary_gap:',
    '        route_key, route_label = "primary_pending", "拼混一次匹配待二次"',
    '    elif second_reserved:',
    '        route_key, route_label = "secondary_ready", "二次占用可发"',
    '    elif stock_reserved:',
    '        route_key, route_label = "stock_ready", "现货直发可发"',
    '    elif finished:',
    '        route_key, route_label = "finished_ready", "成品待发"',
    '    elif qty(row, "blend_plan_reserved_qty") > 0 or bool(row.get("has_blend_order")):',
    '        route_key, route_label = "blending", "拼混生产中"',
    '    else:',
    '        route_key, route_label = "unmatched", "待匹配"',
    '    ready = qty(row, "matched_unshipped_qty") > 0 and not primary_gap and (second_reserved or stock_reserved or finished)',
    '    channel_name = str(row.get("distribution_channel_name") or "")',
    '    channel_type = "外贸" if "外贸" in channel_name else "内贸"',
    '    cycle_limit_days = 45 if channel_type == "外贸" else 30',
    '    row["fulfillment_route_key"] = route_key',
    '    row["fulfillment_route_label"] = route_label',
    '    row["ready_to_ship_qty"] = min(qty(row, "matched_unshipped_qty"), max(qty(row, "finished_unshipped_qty"), qty(row, "second_reserved_qty"), qty(row, "inventory_reserved_qty"))) if ready else 0',
    '    row["is_ready_to_ship"] = 1 if ready else 0',
    '    row["match_age_days"] = age_days(row.get("match_date"))',
    '    row["ready_age_days"] = age_days(row.get("match_date")) if ready and row.get("match_date") else (age_days(row.get("ready_since_snapshot")) if ready else None)',
    '    row["age_basis"] = "匹配日期" if ready and row.get("match_date") else ("快照追溯" if ready and row.get("ready_since_snapshot") else "-")',
    '    row["shipping_channel_type"] = channel_type',
    '    row["shipping_cycle_limit_days"] = cycle_limit_days',
    '    row["is_shipping_overdue"] = 1 if ready and row.get("ready_age_days") is not None and row["ready_age_days"] > row["shipping_cycle_limit_days"] else 0',
    '    total = order_total_qty(row)',
    '    shipped = qty(row, "posted_shipped_qty")',
    '    row["order_total_qty"] = total',
    '    row["shipped_qty"] = shipped',
    '    row["unshipped_matched_qty"] = min(qty(row, "matched_unshipped_qty"), qty(row, "unshipped_qty"))',
    '    row["unshipped_unmatched_qty"] = max(0.0, qty(row, "unshipped_qty") - row["unshipped_matched_qty"])',
    '    product_category, product_series, product_series_key, product_class_rule = classify_product(row)',
    '    row["product_category"] = product_category',
    '    row["product_series"] = product_series',
    '    row["product_series_key"] = product_series_key',
    '    row["product_class_rule"] = product_class_rule',
    'if stage_name:',
    '    rows = [r for r in rows if str(r.get("stage_name") or "") == stage_name]',
    'rows = rows[:requested_limit]',
    'try:',
    '    from ship_assistant.production_link import enrich_orders',
    '    enrich_orders(conn, rows, include_rows=False, blend_limit=5, production_limit=8)',
    'except Exception as enrich_err:',
    '    for row in rows:',
    '        row["production_link"] = {"blends": [], "production": [], "summary": {"has_blend_link": False, "has_production_link": False, "blend_count": 0, "production_row_count": 0, "blend_plan_qty": 0, "blend_occupied_qty": 0, "blend_remaining_qty": 0, "production_qty": 0, "demand_qty": 0, "matched_unshipped_qty": float(row.get("matched_unshipped_qty") or 0), "first_gap_qty": float(row.get("first_match_second_unmatch_qty") or 0), "qty_gap_plan_vs_prod": None, "link_path": "none", "prod_order_nos": [], "data_ready": False, "error": str(enrich_err)}}',
    '# 销售订单基准补全：未进船样的在途单并入主列表；已发货单独返回，避免撑爆产品总览',
    'baseline_closed = []',
    'if not stage_name:',
    '    from ship_assistant.sales_order_baseline import ensure_sales_baseline_fresh, merge_baseline_into_orders, build_baseline_orders',
    '    ensure_sales_baseline_fresh(db_path, repo_root)',
    '    existing_docs = set([str(r.get("sales_document_no") or "") for r in rows if r.get("sales_document_no")])',
    '    rows = merge_baseline_into_orders(conn, rows, keyword=keyword, include_closed=False, limit=20000)',
    '    for row in build_baseline_orders(conn, keyword=keyword, status="closed", limit=20000):',
    '        doc = str(row.get("sales_document_no") or "")',
    '        if doc and doc in existing_docs: continue',
    '        baseline_closed.append(row)',
    'print(json.dumps({"orders": rows, "baseline_closed": baseline_closed}, ensure_ascii=False))'
  ].join('\n');
}

function getShipProductionImportScript() {
  return [
    'import json, sys',
    'from pathlib import Path',
    'project_root = Path(sys.argv[1])',
    'repo_root = Path(sys.argv[2])',
    'pinhun = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] not in ("", "-") else ""',
    'chanliang = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4] not in ("", "-") else ""',
    'src_dir = project_root / "src"',
    'if str(src_dir) not in sys.path: sys.path.insert(0, str(src_dir))',
    'from ship_assistant import MAIN_DB_DEFAULT, SECURE_DB_DEFAULT, init_databases, import_latest_production',
    'main_db = project_root / MAIN_DB_DEFAULT',
    'secure_db = project_root / SECURE_DB_DEFAULT',
    'init_databases(main_db, secure_db)',
    'result = import_latest_production(main_db, repo_root, pinhun_path=pinhun or None, chanliang_path=chanliang or None)',
    'print(json.dumps(result, ensure_ascii=False))'
  ].join('\n');
}

function getShipSalesBaselineImportScript() {
  return [
    'import json, sys',
    'from pathlib import Path',
    'db_path = Path(sys.argv[1])',
    'repo_root = Path(sys.argv[2])',
    'force = sys.argv[3] if len(sys.argv) > 3 else "0"',
    'src_dir = repo_root / "订单匹配跟进助手" / "src"',
    'if str(src_dir) not in sys.path: sys.path.insert(0, str(src_dir))',
    'from ship_assistant.sales_order_baseline import import_sales_and_delivery',
    'result = import_sales_and_delivery(db_path, repo_root, force=(force in ("1", "true", "True")))',
    'print(json.dumps(result, ensure_ascii=False))'
  ].join('\n');
}

function getShipQualityImportScript() {
  return [
    'import json, sys',
    'from pathlib import Path',
    'db_path = Path(sys.argv[1])',
    'repo_root = Path(sys.argv[2])',
    'fahuo = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] not in ("", "-") else ""',
    'src_dir = repo_root / "订单匹配跟进助手" / "src"',
    'if str(src_dir) not in sys.path: sys.path.insert(0, str(src_dir))',
    'from ship_assistant.quality_link import import_latest_quality',
    'result = import_latest_quality(db_path, repo_root, fahuo_path=fahuo or None)',
    'print(json.dumps(result, ensure_ascii=False))'
  ].join('\n');
}

function getShipQualityQueryScript() {
  return [
    'import json, sqlite3, sys',
    'if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")',
    'from pathlib import Path',
    'db_path = sys.argv[1]',
    'keyword = sys.argv[2] if len(sys.argv) > 2 else ""',
    'product = sys.argv[3] if len(sys.argv) > 3 else ""',
    'customer = sys.argv[4] if len(sys.argv) > 4 else ""',
    'testing_system = sys.argv[5] if len(sys.argv) > 5 else ""',
    'tone = sys.argv[6] if len(sys.argv) > 6 else "dilution"',
    'limit = sys.argv[7] if len(sys.argv) > 7 else "2000"',
    'src_dir = Path(sys.argv[8]) if len(sys.argv) > 8 else Path(".")',
    'if str(src_dir) not in sys.path: sys.path.insert(0, str(src_dir))',
    'from ship_assistant.quality_link import ensure_quality_tables, query_delivery_quality, get_quality_meta',
    'conn = sqlite3.connect(db_path)',
    'conn.row_factory = sqlite3.Row',
    'ensure_quality_tables(conn)',
    'data = query_delivery_quality(conn, keyword=keyword, product=product, customer=customer, testing_system=testing_system, tone=tone, sales_only=True, limit=int(limit or 2000))',
    'data["meta"] = get_quality_meta(conn)',
    'print(json.dumps(data, ensure_ascii=False))'
  ].join('\n');
}

function getShipCustomerPrefsQueryScript() {
  return [
    'import json, sqlite3, sys',
    'if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")',
    'from pathlib import Path',
    'db_path = sys.argv[1]',
    'keyword = sys.argv[2] if len(sys.argv) > 2 else ""',
    'product = sys.argv[3] if len(sys.argv) > 3 else ""',
    'customer = sys.argv[4] if len(sys.argv) > 4 else ""',
    'trade = sys.argv[5] if len(sys.argv) > 5 else ""',
    'sales_group = sys.argv[6] if len(sys.argv) > 6 else ""',
    'testing_system = sys.argv[7] if len(sys.argv) > 7 else ""',
    'flag = sys.argv[8] if len(sys.argv) > 8 else ""',
    'limit = sys.argv[9] if len(sys.argv) > 9 else "5000"',
    'src_dir = Path(sys.argv[10]) if len(sys.argv) > 10 else Path(".")',
    'if str(src_dir) not in sys.path: sys.path.insert(0, str(src_dir))',
    'from ship_assistant.quality_link import ensure_quality_tables, query_customer_quality_prefs, get_quality_meta',
    'conn = sqlite3.connect(db_path)',
    'conn.row_factory = sqlite3.Row',
    'ensure_quality_tables(conn)',
    'data = query_customer_quality_prefs(conn, keyword=keyword, product=product, customer=customer, trade=trade, sales_group=sales_group, testing_system=testing_system, flag=flag, limit=int(limit or 5000))',
    'data["meta"] = get_quality_meta(conn)',
    'print(json.dumps(data, ensure_ascii=False))'
  ].join('\n');
}

function getQiHoldScript() {
  return [
    'import json, sys',
    'if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")',
    'from pathlib import Path',
    'from datetime import date',
    'repo_root = Path(sys.argv[1])',
    'fahuo = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] not in ("", "-") else ""',
    'as_of_text = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] not in ("", "-") else ""',
    'src_dir = repo_root / "订单匹配跟进助手" / "src"',
    'if str(src_dir) not in sys.path: sys.path.insert(0, str(src_dir))',
    'from ship_assistant.qi_hold import build_qi_hold_report',
    'as_of = date.fromisoformat(as_of_text) if as_of_text else None',
    'result = build_qi_hold_report(repo_root, fahuo_path=fahuo or None, as_of=as_of)',
    'print(json.dumps(result, ensure_ascii=False))'
  ].join('\n');
}

function handleQiHold(req, res) {
  try {
    var query = querystring.parse((req.url.split('?')[1] || ''));
    var fahuo = query.fahuo ? resolveRepoPath(String(query.fahuo)) : '';
    if (fahuo && !fs.existsSync(fahuo)) {
      sendJson(res, 404, { ok: false, error: '未找到 FAHUO 文件: ' + fahuo });
      return;
    }
    var asOf = query.as_of ? String(query.as_of) : '';
    var output = runShipPython(
      ['-c', getQiHoldScript(), __dirname, fahuo || '-', asOf || '-'],
      120000
    );
    var result = parseShipPythonJson(output) || {};
    if (result.ok === false && result.error) {
      sendJson(res, 200, { ok: false, error: result.error, result: result });
      return;
    }
    sendJson(res, 200, { ok: true, result: result });
  } catch (e) {
    sendError(res, e);
  }
}

function handleBlendProgress(req, res) {
  try {
    var query = querystring.parse((req.url.split('?')[1] || ''));
    var days = String(query.days != null ? query.days : '30');
    var includeDone = String(query.all || query.include_done || '') === '1'
      || String(query.all || query.include_done || '').toLowerCase() === 'true';
    var pinhun = query.pinhun ? resolveRepoPath(String(query.pinhun)) : '';
    var chanliang = query.chanliang ? resolveRepoPath(String(query.chanliang)) : '';
    if (pinhun && !fs.existsSync(pinhun)) {
      sendJson(res, 404, { ok: false, error: '未找到 PINHUN 文件: ' + pinhun });
      return;
    }
    if (chanliang && !fs.existsSync(chanliang)) {
      sendJson(res, 404, { ok: false, error: '未找到 CHANLIANG 文件: ' + chanliang });
      return;
    }
    var scriptPath = path.join(__dirname, 'scripts', 'blend_progress.py');
    if (!fs.existsSync(scriptPath)) {
      sendJson(res, 500, { ok: false, error: '缺少 scripts/blend_progress.py' });
      return;
    }
    var args = [scriptPath, __dirname, '--days', days];
    if (includeDone) args.push('--all');
    if (pinhun) args.push('--pinhun', pinhun);
    if (chanliang) args.push('--chanliang', chanliang);
    var output = runShipPython(args, 180000);
    var result = parseShipPythonJson(output) || {};
    if (result.ok === false && result.error) {
      sendJson(res, 200, { ok: false, error: result.error, result: result });
      return;
    }
    sendJson(res, 200, { ok: true, result: result });
  } catch (e) {
    sendError(res, e);
  }
}

function getPackagingUnifyScript() {
  return [
    'import json, sys',
    'if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")',
    'from pathlib import Path',
    'repo_root = Path(sys.argv[1])',
    'delivery = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] not in ("", "-") else ""',
    'src_dir = repo_root / "订单匹配跟进助手" / "src"',
    'if str(src_dir) not in sys.path: sys.path.insert(0, str(src_dir))',
    'from ship_assistant.packaging_unify import build_packaging_report',
    'result = build_packaging_report(repo_root, delivery_path=delivery or None)',
    'print(json.dumps(result, ensure_ascii=False))'
  ].join('\n');
}

function handlePackagingUnify(req, res) {
  try {
    var query = querystring.parse((req.url.split('?')[1] || ''));
    var delivery = query.delivery ? resolveRepoPath(String(query.delivery)) : '';
    if (delivery && !fs.existsSync(delivery)) {
      sendJson(res, 404, { ok: false, error: '未找到交货单文件: ' + delivery });
      return;
    }
    var output = runShipPython(
      ['-c', getPackagingUnifyScript(), __dirname, delivery || '-'],
      120000
    );
    var result = parseShipPythonJson(output) || {};
    if (result.ok === false && result.error) {
      sendJson(res, 200, { ok: false, error: result.error, result: result });
      return;
    }
    enrichPackagingProductNames(result);
    sendJson(res, 200, { ok: true, result: result });
  } catch (e) {
    sendError(res, e);
  }
}

function getFactoryShipScript() {
  return [
    'import json, sys',
    'if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")',
    'from pathlib import Path',
    'repo_root = Path(sys.argv[1])',
    'year = int(sys.argv[2])',
    'month = int(sys.argv[3])',
    'delivery = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4] not in ("", "-") else ""',
    'src_dir = repo_root / "订单匹配跟进助手" / "src"',
    'if str(src_dir) not in sys.path: sys.path.insert(0, str(src_dir))',
    'from ship_assistant.factory_ship import build_factory_ship_report',
    'result = build_factory_ship_report(repo_root, year, month, delivery_path=delivery or None)',
    'print(json.dumps(result, ensure_ascii=False))'
  ].join('\n');
}

function handleFactoryShip(req, res) {
  try {
    var query = querystring.parse((req.url.split('?')[1] || ''));
    var year = parseInt(query.year, 10);
    var month = parseInt(query.month, 10);
    if (!year || year < 2000 || year > 2100) {
      sendJson(res, 400, { ok: false, error: '请提供合法 year' });
      return;
    }
    if (!month || month < 1 || month > 12) {
      sendJson(res, 400, { ok: false, error: '请提供合法 month (1-12)' });
      return;
    }
    var delivery = query.delivery ? resolveRepoPath(String(query.delivery)) : '';
    if (delivery && !fs.existsSync(delivery)) {
      sendJson(res, 404, { ok: false, error: '未找到交货单文件: ' + delivery });
      return;
    }
    var output = runShipPython(
      ['-c', getFactoryShipScript(), __dirname, String(year), String(month), delivery || '-'],
      120000
    );
    var result = parseShipPythonJson(output) || {};
    if (result.ok === false && result.error) {
      sendJson(res, 200, { ok: false, error: result.error, result: result });
      return;
    }
    enrichPackagingProductNames(result);
    sendJson(res, 200, { ok: true, result: result });
  } catch (e) {
    sendError(res, e);
  }
}

function getShipProductionMetaScript() {
  return [
    'import json, sqlite3, sys',
    'if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")',
    'from pathlib import Path',
    'db_path = sys.argv[1]',
    'repo_root = Path(sys.argv[2])',
    'src_dir = repo_root / "订单匹配跟进助手" / "src"',
    'if str(src_dir) not in sys.path: sys.path.insert(0, str(src_dir))',
    'from ship_assistant.production_link import ensure_production_tables, get_production_meta, find_latest_sap_file',
    'conn = sqlite3.connect(db_path)',
    'conn.row_factory = sqlite3.Row',
    'ensure_production_tables(conn)',
    'meta = get_production_meta(conn)',
    'pin = find_latest_sap_file(repo_root, "PINHUN_")',
    'chan = find_latest_sap_file(repo_root, "CHANLIANG_")',
    'meta["latest_files"] = {',
    '  "PINHUN": str(pin) if pin else "",',
    '  "CHANLIANG": str(chan) if chan else "",',
    '}',
    'print(json.dumps(meta, ensure_ascii=False))'
  ].join('\n');
}

function handleShipImport(req, res) {
  readJsonBody(req, function(error, data) {
    if (error) {
      sendJson(res, 400, { ok: false, error: '请求体不是合法 JSON' });
      return;
    }
    if (!data.file || !data.snapshot_date) {
      sendJson(res, 400, { ok: false, error: '缺少必要参数: file 和 snapshot_date' });
      return;
    }
    try {
      var filePath = resolveRepoPath(data.file);
      if (!fs.existsSync(filePath)) {
        sendJson(res, 404, { ok: false, error: '未找到导入文件: ' + filePath });
        return;
      }
      var result = runShipModule(getShipImportScript(), [filePath, String(data.snapshot_date)], 120000);
      sendJson(res, 200, { ok: true, result: result });
    } catch (e) {
      sendError(res, e);
    }
  });
}

function handleShipProductionImport(req, res) {
  readJsonBody(req, function(error, data) {
    if (error) {
      sendJson(res, 400, { ok: false, error: '请求体不是合法 JSON' });
      return;
    }
    try {
      var pinhun = data && data.pinhun ? resolveRepoPath(data.pinhun) : '';
      var chanliang = data && data.chanliang ? resolveRepoPath(data.chanliang) : '';
      if (pinhun && !fs.existsSync(pinhun)) {
        sendJson(res, 404, { ok: false, error: '未找到 PINHUN 文件: ' + pinhun });
        return;
      }
      if (chanliang && !fs.existsSync(chanliang)) {
        sendJson(res, 404, { ok: false, error: '未找到 CHANLIANG 文件: ' + chanliang });
        return;
      }
      var result = runShipModule(
        getShipProductionImportScript(),
        [__dirname, pinhun || '-', chanliang || '-'],
        180000
      );
      sendJson(res, 200, { ok: true, result: result });
    } catch (e) {
      sendError(res, e);
    }
  });
}

function handleShipProductionMeta(res) {
  try {
    if (!fs.existsSync(SHIP_MAIN_DB)) {
      sendJson(res, 200, {
        ok: true,
        meta: { sources: {}, blend_count: 0, production_count: 0, latest_files: {} }
      });
      return;
    }
    var output = runShipPython(
      ['-c', getShipProductionMetaScript(), SHIP_MAIN_DB, __dirname],
      30000
    );
    sendJson(res, 200, { ok: true, meta: parseShipPythonJson(output) || {} });
  } catch (e) {
    sendError(res, e);
  }
}

function handleShipQualityImport(req, res) {
  readJsonBody(req, function(error, data) {
    if (error) {
      sendJson(res, 400, { ok: false, error: '请求体不是合法 JSON' });
      return;
    }
    try {
      var fahuo = data && data.fahuo ? resolveRepoPath(data.fahuo) : '';
      if (fahuo && !fs.existsSync(fahuo)) {
        sendJson(res, 404, { ok: false, error: '未找到 FAHUO 文件: ' + fahuo });
        return;
      }
      var output = runShipPython(
        [
          '-c', getShipQualityImportScript(),
          SHIP_MAIN_DB,
          __dirname,
          fahuo || '-'
        ],
        180000
      );
      sendJson(res, 200, { ok: true, result: parseShipPythonJson(output) || {} });
    } catch (e) {
      sendError(res, e);
    }
  });
}

function handleShipQualityQuery(req, res) {
  try {
    if (!fs.existsSync(SHIP_MAIN_DB)) {
      sendJson(res, 200, {
        ok: true,
        rows: [],
        summary: { row_count: 0, sales_doc_count: 0, product_count: 0, customer_count: 0, with_ring_count: 0, avg_de: null },
        filters: { products: [], customers: [], testing_systems: [] },
        meta: { sources: {}, quality_count: 0, color_count: 0 }
      });
      return;
    }
    var query = querystring.parse(req.url.split('?')[1] || '');
    var keyword = query.keyword ? String(query.keyword) : '';
    var product = query.product ? String(query.product) : '';
    var customer = query.customer ? String(query.customer) : '';
    var testingSystem = query.testing_system ? String(query.testing_system) : '';
    var tone = query.tone ? String(query.tone) : 'dilution';
    var limit = query.limit ? String(query.limit) : '2000';
    var srcDir = path.join(__dirname, '订单匹配跟进助手', 'src');
    var output = runShipPython(
      [
        '-c', getShipQualityQueryScript(),
        SHIP_MAIN_DB,
        keyword,
        product,
        customer,
        testingSystem,
        tone,
        limit,
        srcDir
      ],
      60000
    );
    var data = parseShipPythonJson(output) || {};
    sendJson(res, 200, {
      ok: true,
      rows: data.rows || [],
      summary: data.summary || {},
      filters: data.filters || {},
      tone: data.tone || tone,
      tone_label: data.tone_label || '',
      legend: data.legend || {},
      meta: data.meta || {},
      error: data.error || ''
    });
  } catch (e) {
    sendError(res, e);
  }
}


function getShipSpcScript(mode) {
  return [
    'import json, sqlite3, sys',
    'if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")',
    'from pathlib import Path',
    'db_path = sys.argv[1]',
    'mode = sys.argv[2] if len(sys.argv) > 2 else "summary"',
    'tone = sys.argv[3] if len(sys.argv) > 3 else "dilution"',
    'product = sys.argv[4] if len(sys.argv) > 4 else ""',
    'workshop = sys.argv[5] if len(sys.argv) > 5 else ""',
    'date_from = sys.argv[6] if len(sys.argv) > 6 else ""',
    'date_to = sys.argv[7] if len(sys.argv) > 7 else ""',
    'metric = sys.argv[8] if len(sys.argv) > 8 else ""',
    'limit = sys.argv[9] if len(sys.argv) > 9 else "200"',
    'src_dir = Path(sys.argv[10]) if len(sys.argv) > 10 else Path(".")',
    'stage = sys.argv[11] if len(sys.argv) > 11 else "finished"',
    'if str(src_dir) not in sys.path: sys.path.insert(0, str(src_dir))',
    'from ship_assistant.quality_link import ensure_quality_tables',
    'from ship_assistant.spc_capability import query_spc_summary, query_spc_series, query_spc_alerts, query_spc_detail_rows, list_specs',
    'conn = sqlite3.connect(db_path)',
    'conn.row_factory = sqlite3.Row',
    'ensure_quality_tables(conn)',
    'if mode == "series":',
    '    data = query_spc_series(conn, product=product, metric=metric or "strength_dilution", tone=tone, workshop=workshop, date_from=date_from, date_to=date_to, stage=stage or "finished")',
    'elif mode == "alerts":',
    '    data = query_spc_alerts(conn, tone=tone, product=product, workshop=workshop, date_from=date_from, date_to=date_to, limit=int(limit or 200), stage=stage or "finished")',
    'elif mode == "rows":',
    '    data = query_spc_detail_rows(conn, product=product, tone=tone, workshop=workshop, date_from=date_from, date_to=date_to, limit=int(limit or 2000), stage=stage or "finished")',
    'elif mode == "specs":',
    '    data = {"ok": True, **list_specs(tone)}',
    'else:',
    '    data = query_spc_summary(conn, tone=tone, product=product, workshop=workshop, date_from=date_from, date_to=date_to, metric=metric, stage=stage or "finished")',
    'print(json.dumps(data, ensure_ascii=False))'
  ].join('\n');
}

function handleShipSpcQuery(req, res, mode) {
  try {
    if (!fs.existsSync(SHIP_MAIN_DB)) {
      sendJson(res, 200, { ok: true, products: [], alerts: [], rows: [], summary: { product_count: 0, batch_count: 0 }, points: [] });
      return;
    }
    var query = querystring.parse((req.url.split('?')[1] || ''));
    var tone = query.tone ? String(query.tone) : 'dilution';
    var product = query.product ? String(query.product) : '';
    var workshop = query.workshop ? String(query.workshop) : '';
    var dateFrom = query.date_from ? String(query.date_from) : '';
    var dateTo = query.date_to ? String(query.date_to) : '';
    var metric = query.metric ? String(query.metric) : '';
    var limit = query.limit ? String(query.limit) : (mode === 'rows' ? '2000' : '200');
    var stage = query.stage ? String(query.stage) : 'finished';
    var srcDir = path.join(__dirname, '订单匹配跟进助手', 'src');
    var output = runShipPython(
      ['-c', getShipSpcScript(mode), SHIP_MAIN_DB, mode || 'summary', tone, product, workshop, dateFrom, dateTo, metric, limit, srcDir, stage],
      mode === 'alerts' ? 120000 : 60000
    );
    var data = parseShipPythonJson(output) || {};
    if (data.ok === false) {
      sendJson(res, 400, data);
      return;
    }
    sendJson(res, 200, Object.assign({ ok: true }, data));
  } catch (e) {
    sendError(res, e);
  }
}

function handleShipCustomerPrefsQuery(req, res) {
  try {
    if (!fs.existsSync(SHIP_MAIN_DB)) {
      sendJson(res, 200, {
        ok: true,
        rows: [],
        summary: { pair_count: 0, matched_total: 0, row_count: 0, product_count: 0, customer_count: 0, special_count: 0 },
        filters: { products: [], customers: [], sales_groups: [], trades: [], flags: [] },
        meta: { sources: {}, quality_count: 0, color_count: 0 }
      });
      return;
    }
    var query = querystring.parse(req.url.split('?')[1] || '');
    var keyword = query.keyword ? String(query.keyword) : '';
    var product = query.product ? String(query.product) : '';
    var customer = query.customer ? String(query.customer) : '';
    var trade = query.trade ? String(query.trade) : '';
    var salesGroup = query.sales_group ? String(query.sales_group) : '';
    var testingSystem = query.testing_system ? String(query.testing_system) : '';
    var flag = query.flag ? String(query.flag) : '';
    var limit = query.limit ? String(query.limit) : '5000';
    var srcDir = path.join(__dirname, '订单匹配跟进助手', 'src');
    var output = runShipPython(
      [
        '-c', getShipCustomerPrefsQueryScript(),
        SHIP_MAIN_DB,
        keyword,
        product,
        customer,
        trade,
        salesGroup,
        testingSystem,
        flag,
        limit,
        srcDir
      ],
      90000
    );
    var data = parseShipPythonJson(output) || {};
    sendJson(res, 200, {
      ok: true,
      rows: data.rows || [],
      summary: data.summary || {},
      filters: data.filters || {},
      legend: data.legend || {},
      meta: data.meta || {},
      error: data.error || ''
    });
  } catch (e) {
    sendError(res, e);
  }
}

function handleShipAnalyze(req, res) {
  readJsonBody(req, function(error, data) {
    if (error) {
      sendJson(res, 400, { ok: false, error: '请求体不是合法 JSON' });
      return;
    }
    if (!data.from_date || !data.to_date) {
      sendJson(res, 400, { ok: false, error: '缺少必要参数: from_date 和 to_date' });
      return;
    }
    try {
      var outputPath = resolveRepoPath(
        data.output_file,
        path.join('订单匹配跟进助手', 'output', 'order_change_report.csv')
      );
      var result = runShipModule(
        getShipAnalyzeScript(),
        [String(data.from_date), String(data.to_date), outputPath],
        120000
      );
      var csvContent = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, 'utf-8') : '';
      sendJson(res, 200, { ok: true, result: result, csv_content: csvContent });
    } catch (e) {
      sendError(res, e);
    }
  });
}

function handleShipSnapshots(res) {
  try {
    if (!fs.existsSync(SHIP_MAIN_DB)) {
      sendJson(res, 200, { ok: true, snapshots: [] });
      return;
    }
    var output = runShipPython(['-c', getShipSnapshotsScript(), SHIP_MAIN_DB], 10000);
    sendJson(res, 200, { ok: true, snapshots: parseShipPythonJson(output) || [] });
  } catch (e) {
    sendError(res, e);
  }
}

/** 年度销售开立量（sales_order_raw.order_qty 按 order_created_date）与交货量（delivery_note_raw.delivery_qty 按 actual_gi_date/delivery_date） */
function getShipSalesYearSummaryScript() {
  return [
    'import json, sqlite3, sys',
    'from pathlib import Path',
    'if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")',
    'db_path = sys.argv[1]',
    'year = str(sys.argv[2] or "").strip()',
    'repo_root = Path(sys.argv[3])',
    'src_dir = repo_root / "订单匹配跟进助手" / "src"',
    'if str(src_dir) not in sys.path: sys.path.insert(0, str(src_dir))',
    'from ship_assistant.sales_order_baseline import ensure_sales_baseline_tables',
    'conn = sqlite3.connect(db_path)',
    'conn.row_factory = sqlite3.Row',
    'ensure_sales_baseline_tables(conn)',
    'if not year:',
    '    row = conn.execute("SELECT substr(MAX(order_created_date),1,4) FROM sales_order_raw").fetchone()',
    '    year = str((row and row[0]) or "")',
    'if not year:',
    '    row = conn.execute("SELECT substr(MAX(coalesce(nullif(actual_gi_date,\'\'), delivery_date)),1,4) FROM delivery_note_raw").fetchone()',
    '    year = str((row and row[0]) or "")',
    'like = year + "%"',
    'sales_months = {}',
    'for r in conn.execute("SELECT substr(order_created_date,1,7) ym, SUM(order_qty) qty, SUM(shipped_qty) shipped, COUNT(*) cnt FROM sales_order_raw WHERE order_created_date LIKE ? GROUP BY 1 ORDER BY 1", (like,)):',
    '    sales_months[str(r["ym"])] = {"ym": str(r["ym"]), "order_qty": float(r["qty"] or 0), "shipped_qty": float(r["shipped"] or 0), "line_count": int(r["cnt"] or 0)}',
    'delivery_months = {}',
    'for r in conn.execute("SELECT substr(coalesce(nullif(actual_gi_date,\'\'), delivery_date),1,7) ym, SUM(delivery_qty) qty, COUNT(*) cnt FROM delivery_note_raw WHERE coalesce(nullif(actual_gi_date,\'\'), delivery_date) LIKE ? GROUP BY 1 ORDER BY 1", (like,)):',
    '    delivery_months[str(r["ym"])] = {"ym": str(r["ym"]), "delivery_qty": float(r["qty"] or 0), "line_count": int(r["cnt"] or 0)}',
    'months = sorted(set(list(sales_months.keys()) + list(delivery_months.keys())))',
    'series = []',
    'sales_total = 0.0',
    'delivery_total = 0.0',
    'for ym in months:',
    '    s = sales_months.get(ym) or {"order_qty": 0.0, "shipped_qty": 0.0, "line_count": 0}',
    '    d = delivery_months.get(ym) or {"delivery_qty": 0.0, "line_count": 0}',
    '    sales_total += float(s.get("order_qty") or 0)',
    '    delivery_total += float(d.get("delivery_qty") or 0)',
    '    series.append({"ym": ym, "order_qty": round(float(s.get("order_qty") or 0), 3), "sales_shipped_qty": round(float(s.get("shipped_qty") or 0), 3), "sales_line_count": int(s.get("line_count") or 0), "delivery_qty": round(float(d.get("delivery_qty") or 0), 3), "delivery_line_count": int(d.get("line_count") or 0)})',
    'meta = conn.execute("SELECT (SELECT COUNT(*) FROM sales_order_raw) sales_rows, (SELECT MIN(order_created_date) FROM sales_order_raw) sales_min, (SELECT MAX(order_created_date) FROM sales_order_raw) sales_max, (SELECT COUNT(*) FROM delivery_note_raw) dn_rows, (SELECT MIN(coalesce(nullif(actual_gi_date,\'\'), delivery_date)) FROM delivery_note_raw) dn_min, (SELECT MAX(coalesce(nullif(actual_gi_date,\'\'), delivery_date)) FROM delivery_note_raw) dn_max").fetchone()',
    'print(json.dumps({"ok": True, "year": year, "months": series, "summary": {"order_qty": round(sales_total, 3), "delivery_qty": round(delivery_total, 3), "month_count": len(series)}, "meta": {"sales_rows": int(meta["sales_rows"] or 0), "sales_min": meta["sales_min"], "sales_max": meta["sales_max"], "delivery_rows": int(meta["dn_rows"] or 0), "delivery_min": meta["dn_min"], "delivery_max": meta["dn_max"], "sales_metric": "sales_order_raw.order_qty by order_created_date", "delivery_metric": "delivery_note_raw.delivery_qty by coalesce(actual_gi_date, delivery_date)"}, "note": "销售量为当前销售基准导出切片按创建月加总，不是活跃船样窗口；交货量为交货单过账/交货日加总。"}, ensure_ascii=False))'
  ].join('\n');
}

function handleShipSalesYearSummary(req, res) {
  try {
    if (!fs.existsSync(SHIP_MAIN_DB)) {
      sendJson(res, 200, { ok: true, year: '', months: [], summary: {}, meta: {}, note: '本地尚无 ship_tracking.db' });
      return;
    }
    var query = querystring.parse((req.url.split('?')[1] || ''));
    var year = query.year ? String(query.year).trim() : '';
    var output = runShipPython(
      ['-c', getShipSalesYearSummaryScript(), SHIP_MAIN_DB, year, __dirname],
      60000
    );
    var payload = parseShipPythonJson(output) || {};
    sendJson(res, 200, payload);
  } catch (e) {
    sendError(res, e);
  }
}

function handleShipOrders(req, res) {
  try {
    if (!fs.existsSync(SHIP_MAIN_DB)) {
      sendJson(res, 200, { ok: true, orders: [] });
      return;
    }
    var query = querystring.parse(req.url.split('?')[1] || '');
    var snapshotDate = query.snapshot_date ? String(query.snapshot_date) : '';
    var stageName = query.stage_name ? String(query.stage_name) : '';
    var keyword = query.keyword ? String(query.keyword) : '';
    var limit = query.limit ? String(query.limit) : '200';
    // #region debug-point D:ship-orders-request
    reportShipDebugEvent('D', 'server.js:handleShipOrders:request', '[DEBUG] ship orders request', {
      snapshotDate: snapshotDate,
      stageName: stageName,
      keywordLength: keyword.length,
      limit: limit,
      dbExists: fs.existsSync(SHIP_MAIN_DB)
    });
    // #endregion
    var output = runShipPython(
      ['-c', getShipOrdersScript(), SHIP_MAIN_DB, snapshotDate, stageName, keyword, limit, __dirname],
      120000
    );
    // #region debug-point E:ship-orders-success
    reportShipDebugEvent('E', 'server.js:handleShipOrders:success', '[DEBUG] ship orders success', {
      snapshotDate: snapshotDate,
      outputLength: output ? output.length : 0
    });
    // #endregion
    var payload = parseShipPythonJson(output) || {};
    var orders = Array.isArray(payload) ? payload : (payload.orders || []);
    var baselineClosed = Array.isArray(payload) ? [] : (payload.baseline_closed || []);
    orders = enrichShipOrderProductClassification(orders);
    baselineClosed = enrichShipOrderProductClassification(baselineClosed);
    sendJson(res, 200, {
      ok: true,
      snapshot_date: snapshotDate || null,
      stage_name: stageName || null,
      keyword: keyword || '',
      orders: orders,
      baseline_closed: baselineClosed
    });
  } catch (e) {
    // #region debug-point F:ship-orders-fail
    reportShipDebugEvent('F', 'server.js:handleShipOrders:fail', '[DEBUG] ship orders fail', {
      message: String(e && e.message || ''),
      stderr: String(e && e.stderr || '').slice(0, 500),
      stdout: String(e && e.stdout || '').slice(0, 500)
    });
    // #endregion
    sendError(res, e);
  }
}

function handleShipSalesBaselineImport(req, res) {
  try {
    var body = '';
    req.on('data', function(chunk) { body += chunk; });
    req.on('end', function() {
      try {
        var payload = {};
        try { payload = body ? JSON.parse(body) : {}; } catch (e) { payload = {}; }
        var force = payload.force ? '1' : '0';
        var output = runShipPython(
          ['-c', getShipSalesBaselineImportScript(), SHIP_MAIN_DB, __dirname, force],
          180000
        );
        var data = parseShipPythonJson(output) || {};
        sendJson(res, 200, { ok: true, result: data });
      } catch (e) {
        sendError(res, e);
      }
    });
  } catch (e) {
    sendError(res, e);
  }
}

function handleShipTimeline(req, res) {
  try {
    if (!fs.existsSync(SHIP_MAIN_DB)) {
      sendJson(res, 200, { ok: true, tracks: [], summary: { track_count: 0, order_count: 0 } });
      return;
    }
    var query = querystring.parse(req.url.split('?')[1] || '');
    var snapshotDate = query.snapshot_date ? String(query.snapshot_date) : '';
    var keyword = query.keyword ? String(query.keyword) : '';
    var output = runShipPython(
      ['-c', getShipTimelineScript(), SHIP_MAIN_DB, snapshotDate, keyword, __dirname],
      120000
    );
    var data = parseShipPythonJson(output) || { tracks: [], summary: { track_count: 0, order_count: 0 } };
    sendJson(res, 200, {
      ok: true,
      snapshot_date: snapshotDate || null,
      keyword: keyword || '',
      tracks: data.tracks || [],
      summary: data.summary || { track_count: 0, order_count: 0 }
    });
  } catch (e) {
    sendError(res, e);
  }
}

var SHARED_STORE_PATH = path.join(__dirname, 'shared-store.json');
var SHARED_STORE_META_PATH = path.join(__dirname, 'shared-store.meta.json');
var DATASOURCE_ROOT = path.join(__dirname, '1.数据源');
var DATASOURCE_TARGETS = [
  { key: 'dept1', dir: '制造一部', prefix: '生产中心运营看板', exclude: '制造二部', autoSub: true },
  { key: 'dept2', dir: '制造二部', prefix: '生产中心运营看板-制造二部', autoSub: true },
  { key: 'dept1Exception', dirChain: ['手工补充', '制造一部'], prefix: '生产中心运营看板', exclude: '制造二部', manualOnly: true },
  { key: 'dept2Exception', dirChain: ['手工补充', '制造二部'], prefix: '生产中心运营看板-制造二部', manualOnly: true },
  { key: 'inv', dir: '制造一部', prefix: '26年库存报表', autoSub: true },
  { key: 'sc', dir: '物流', prefix: '事业部供应链各环节效率数据月看板' },
  { key: 'shipSample', dir: 'SAP导出', prefix: '船样' },
  { key: 'rawStock', dir: '采购数据', match: /^(原料(?!安全库存|采购计划)|YUANLIAO_Z100).*\.xlsx$/i, excludePattern: /(原料采购计划|库存报表|安全库存)/i },
  { key: 'rawPlan', dir: '采购数据', match: /原料采购计划/i },
  { key: 'rawSafeStock', dir: '采购数据', match: /原料安全库存/i }
];

function writeSharedStoreMeta(publishedAt) {
  try {
    fs.writeFileSync(SHARED_STORE_META_PATH, JSON.stringify({ publishedAt: publishedAt || '' }), 'utf8');
  } catch (e) {}
}

function readSharedStorePublishedAt() {
  try {
    if (fs.existsSync(SHARED_STORE_META_PATH)) {
      var meta = JSON.parse(fs.readFileSync(SHARED_STORE_META_PATH, 'utf8'));
      if (meta && meta.publishedAt) return String(meta.publishedAt);
    }
  } catch (e) {}
  try {
    if (!fs.existsSync(SHARED_STORE_PATH)) return '';
    var storeData = JSON.parse(fs.readFileSync(SHARED_STORE_PATH, 'utf8'));
    return storeData && storeData._publishedAt ? String(storeData._publishedAt) : '';
  } catch (e2) {
    return '';
  }
}

function extractDatasourceMMDD(name) {
  var s = String(name || '');
  var m = s.match(/(20\d{2})[.\-_]?((0[1-9]|1[0-2]))[.\-_]?([0-3]\d)/);
  if (m) return m[2] + m[4];
  m = s.match(/(?:^|[^\d])(\d{2})(0[1-9]|1[0-2])([0-3]\d)(?:[^\d]|$)/);
  if (m) return m[2] + m[3];
  m = s.match(/(?:^|[^\d])(0[1-9]|1[0-2])([0-3]\d)(?:[^\d]|$)/);
  return m ? (m[1] + m[2]) : '';
}

function parseDatasourceMonthFromName(name) {
  var mmdd = extractDatasourceMMDD(name);
  if (!mmdd) return 0;
  var month = Number(String(mmdd).slice(0, 2)) || 0;
  return (month >= 1 && month <= 12) ? month : 0;
}

/** 与 build-data 一致：日历月 + 生产运行计划目录最大月 */
function resolveDatasourceManualGateMonth() {
  var todayMonth = new Date().getMonth() + 1;
  var runRoot = path.join(DATASOURCE_ROOT, '生产运行计划');
  var latestRun = 0;
  try {
    if (fs.existsSync(runRoot) && fs.statSync(runRoot).isDirectory()) {
      fs.readdirSync(runRoot, { withFileTypes: true }).forEach(function(ent) {
        if (!ent.isDirectory()) return;
        var m = String(ent.name || '').match(/(\d{1,2})\s*月/);
        var month = m ? Number(m[1]) : 0;
        if (month >= 1 && month <= 12 && month > latestRun) latestRun = month;
      });
    }
  } catch (e) {}
  return Math.max(todayMonth, latestRun || 0);
}

function isAutoLikeDatasourceName(name) {
  return /(?:^|[_\-\s])auto(?:[_\-\s.]|$)/i.test(String(name || ''));
}

function listDatasourceExcelFiles(dirAbs) {
  try {
    if (!fs.existsSync(dirAbs) || !fs.statSync(dirAbs).isDirectory()) return [];
  } catch (e) {
    return [];
  }
  return fs.readdirSync(dirAbs).map(function(name) {
    if (!name || name.indexOf('~$') === 0 || !/\.xlsx?$/i.test(name)) return null;
    var abs = path.join(dirAbs, name);
    try {
      var st = fs.statSync(abs);
      if (!st.isFile()) return null;
      return { name: name, abs: abs, mtime: st.mtimeMs };
    } catch (e2) {
      return null;
    }
  }).filter(Boolean);
}

function pickBestDatasourceFile(files, target) {
  var best = null;
  var bestTime = 0;
  var bestDate = '';
  (files || []).forEach(function(file) {
    var name = file && file.name;
    if (!name) return;
    if (target.match) {
      if (!target.match.test(name)) return;
    } else if (target.prefix && name.indexOf(target.prefix) !== 0) return;
    if (target.exclude && name.indexOf(target.exclude) >= 0) return;
    if (target.excludePattern && target.excludePattern.test(name)) return;
    if (target.manualOnly && isAutoLikeDatasourceName(name)) return;
    var mmdd = extractDatasourceMMDD(name);
    if (mmdd && mmdd > bestDate) {
      bestDate = mmdd;
      best = file;
      bestTime = file.mtime;
      return;
    }
    if (mmdd && mmdd === bestDate && file.mtime > bestTime) {
      best = file;
      bestTime = file.mtime;
      return;
    }
    if (!bestDate && file.mtime > bestTime) {
      bestTime = file.mtime;
      best = file;
    }
  });
  return best;
}

function handleDatasourceLatest(res, query) {
  try {
    var keyFilter = query && query.key ? String(query.key) : '';
    var files = [];
    DATASOURCE_TARGETS.forEach(function(target) {
      if (keyFilter && target.key !== keyFilter) return;
      var chain = target.dirChain || [target.dir];
      var dirAbs = path.join.apply(path, [DATASOURCE_ROOT].concat(chain));
      var pool = listDatasourceExcelFiles(dirAbs);
      if (target.autoSub) pool = pool.concat(listDatasourceExcelFiles(path.join(dirAbs, 'auto')));
      var best = pickBestDatasourceFile(pool, target);
      if (!best) return;
      // 一部/二部手工补充：落后于门控月则不返回，避免一键刷新把上月表盖进看板
      if (target.manualOnly) {
        var manualMonth = parseDatasourceMonthFromName(best.name);
        var gateMonth = resolveDatasourceManualGateMonth();
        if (manualMonth > 0 && gateMonth > 0 && manualMonth < gateMonth) {
          console.warn(
            '[datasource-latest] 跳过过期手工补充 ' + target.key + ': ' + best.name +
            '（' + manualMonth + '月 < 门控' + gateMonth + '月）'
          );
          return;
        }
      }
      files.push({
        key: target.key,
        name: best.name,
        rel: path.relative(DATASOURCE_ROOT, best.abs).split(path.sep).join('/'),
        mtime: best.mtime
      });
    });
    sendJson(res, 200, { ok: true, root: '1.数据源', files: files });
  } catch (e) {
    sendError(res, e);
  }
}

function resolveDatasourceRel(rel) {
  var decoded = decodeURIComponent(String(rel || '')).replace(/\\/g, '/').replace(/^\/+/, '');
  if (!decoded || decoded.indexOf('..') >= 0) return null;
  var abs = path.resolve(DATASOURCE_ROOT, decoded);
  var root = path.resolve(DATASOURCE_ROOT);
  if (abs !== root && abs.indexOf(root + path.sep) !== 0) return null;
  var ext = path.extname(abs).toLowerCase();
  if (ext !== '.xlsx' && ext !== '.xls') return null;
  try {
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
  } catch (e) {
    return null;
  }
  return abs;
}

function handleDatasourceFile(res, query) {
  var abs = resolveDatasourceRel(query && query.rel);
  if (!abs) {
    sendJson(res, 400, { ok: false, error: '非法或缺失的数据源文件' });
    return;
  }
  try {
    var stat = fs.statSync(abs);
    res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Length': stat.size,
      'Content-Disposition': 'attachment; filename*=UTF-8\'\'' + encodeURIComponent(path.basename(abs)),
      'Cache-Control': 'no-store'
    });
    fs.createReadStream(abs).pipe(res);
  } catch (e) {
    sendError(res, e);
  }
}

function handleSharedStoreGet(req, res, query) {
  try {
    if (query && (query.meta === '1' || query.meta === 'true')) {
      var publishedAt = readSharedStorePublishedAt();
      sendJson(res, 200, {
        ok: true,
        hasStore: !!publishedAt || fs.existsSync(SHARED_STORE_PATH),
        publishedAt: publishedAt
      }, req);
      return;
    }
    if (!fs.existsSync(SHARED_STORE_PATH)) {
      sendJson(res, 200, { ok: true, store: null, publishedAt: '' }, req);
      return;
    }
    var raw = fs.readFileSync(SHARED_STORE_PATH, 'utf8');
    sendBuffer(req, res, 200, { 'Content-Type': 'application/json; charset=utf-8' }, raw);
  } catch (e) {
    sendError(res, e);
  }
}

function handleSharedStorePost(req, res) {
  readJsonBody(req, function(err, body) {
    if (err) {
      sendJson(res, 400, { ok: false, error: '请求体不是合法 JSON' });
      return;
    }
    var storeData = body && body.store ? body.store : body;
    if (!storeData || !storeData.dept1 || !storeData.sc) {
      sendJson(res, 400, { ok: false, error: '共享数据缺少 dept1/sc' });
      return;
    }
    try {
      if (!storeData._publishedAt) storeData._publishedAt = new Date().toISOString();
      fs.writeFileSync(SHARED_STORE_PATH, JSON.stringify(storeData), 'utf8');
      writeSharedStoreMeta(storeData._publishedAt);
      sendJson(res, 200, { ok: true, publishedAt: storeData._publishedAt });
    } catch (e) {
      sendError(res, e);
    }
  });
}

var DATA_JS_PATH = path.join(__dirname, 'data.js');
var BUILD_LOCK_PATH = path.join(__dirname, '.build-data.lock');
var BUILD_TIMEOUT_MS = 600000;
var buildInProgress = false;

var DEPLOY_CLOUD_JS = path.join(__dirname, 'cloudbase', 'deploy-hosting.js');
var deployCloudInProgress = false;
var deployCloudLast = null; // { ok, at, builtAt, message, logTail }

function getDataJsBuiltAt() {
  try {
    var text = fs.readFileSync(DATA_JS_PATH, 'utf8');
    var m = text.match(/"_builtAt"\s*:\s*"([^"]+)"/) || text.match(/_builtAt['"]?\s*[:=]\s*['"]([^'"]+)['"]/);
    return m ? m[1] : '';
  } catch (e) {
    return '';
  }
}

function getDeployCloudStatus() {
  return {
    busy: !!deployCloudInProgress,
    last: deployCloudLast,
    builtAt: getDataJsBuiltAt(),
    url: 'https://satisfaction-portal-d0bjcfbf4087-1468353816.tcloudbaseapp.com/scm/'
  };
}

function startDeployCloudBackground() {
  if (deployCloudInProgress) {
    var busyErr = new Error('云端部署正在进行');
    busyErr.code = 'EBUSY';
    throw busyErr;
  }
  if (!fs.existsSync(DEPLOY_CLOUD_JS)) {
    throw new Error('找不到 cloudbase/deploy-hosting.js');
  }
  deployCloudInProgress = true;
  var chunks = [];
  var child = spawn(process.execPath, [DEPLOY_CLOUD_JS], {
    cwd: __dirname,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  function onChunk(buf) {
    chunks.push(Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf || ''), 'utf8'));
  }
  if (child.stdout) child.stdout.on('data', onChunk);
  if (child.stderr) child.stderr.on('data', onChunk);
  child.on('exit', function (code) {
    deployCloudInProgress = false;
    var log = Buffer.concat(chunks).toString('utf8');
    var ok = code === 0;
    deployCloudLast = {
      ok: ok,
      code: code,
      at: new Date().toISOString(),
      builtAt: getDataJsBuiltAt(),
      message: ok ? '云端 /scm/ 部署完成' : ('部署失败 exit=' + code),
      logTail: log.slice(-4000)
    };
    console.log(ok ? '[deploy-cloud] 完成' : '[deploy-cloud] 失败', code);
  });
  child.on('error', function (err) {
    deployCloudInProgress = false;
    deployCloudLast = {
      ok: false,
      code: -1,
      at: new Date().toISOString(),
      builtAt: getDataJsBuiltAt(),
      message: '无法启动部署：' + ((err && err.message) || err),
      logTail: ''
    };
  });
}

var DATA_WATCH_SPECS = [
  { dir: path.join(__dirname, '1.数据源', 'SAP导出'), re: /^(KUCUN|AABI|AABI_Z100|AABI_Z500|YUANLIAO_Z100|ZHONGJT|CHANLIANG_INTER|FAHUO|PINHUN|XIAOSHOU|CHANLIANG)_\d{4}\.XLSX$/i },
  { dir: path.join(__dirname, '1.数据源', '制造一部', 'auto'), re: /_auto\.xlsx$/i },
  { dir: path.join(__dirname, '1.数据源', '制造二部', 'auto'), re: /_auto\.xlsx$/i },
  // 物流销售表：早间常在 SAP/auto 补建之后才落入，必须单独监视，否则日推会整项省略销售/发货
  { dir: path.join(__dirname, '1.数据源', '物流'), re: /事业部供应链各环节效率数据月看板.*\.xlsx$/i, kind: 'sc' }
];

function safeFileMtimeMs(filePath) {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch (e) {
    return 0;
  }
}

function scanLatestSourceMtime() {
  var max = 0;
  var latestName = '';
  var latestKind = '';
  DATA_WATCH_SPECS.forEach(function(spec) {
    if (!fs.existsSync(spec.dir)) return;
    fs.readdirSync(spec.dir).forEach(function(name) {
      if (name.indexOf('~$') === 0 || !spec.re.test(name)) return;
      var abs = path.join(spec.dir, name);
      try {
        var st = fs.statSync(abs);
        if (!st.isFile()) return;
        if (st.mtimeMs > max) {
          max = st.mtimeMs;
          latestName = name;
          latestKind = spec.kind || '';
        }
      } catch (e2) {}
    });
  });
  return { mtimeMs: max, latestName: latestName, latestKind: latestKind };
}

function parseDataJsBuiltAt() {
  try {
    var text = fs.readFileSync(DATA_JS_PATH, 'utf8');
    var m = text.match(/"_builtAt"\s*:\s*"([^"]+)"/);
    if (m) return m[1];
    m = text.match(/Generated:\s*(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1] + 'T00:00:00.000Z';
  } catch (e) {}
  return '';
}

function isDataBuildLocked() {
  if (buildInProgress) return true;
  if (!fs.existsSync(BUILD_LOCK_PATH)) return false;
  try {
    var lockAge = Date.now() - fs.statSync(BUILD_LOCK_PATH).mtimeMs;
    if (lockAge > BUILD_TIMEOUT_MS) {
      try { fs.unlinkSync(BUILD_LOCK_PATH); } catch (eStale) {}
      return false;
    }
  } catch (eStat) {}
  return true;
}

function getDataBuildMeta() {
  var dataMtime = safeFileMtimeMs(DATA_JS_PATH);
  var builtAt = parseDataJsBuiltAt();
  var source = scanLatestSourceMtime();
  var autoDir = path.join(__dirname, '1.数据源', '制造一部', 'auto');
  var autoMtime = 0;
  if (fs.existsSync(autoDir)) {
    fs.readdirSync(autoDir).forEach(function(name) {
      if (name.indexOf('~$') === 0 || !/_auto\.xlsx$/i.test(name)) return;
      autoMtime = Math.max(autoMtime, safeFileMtimeMs(path.join(autoDir, name)));
    });
  }
  var kucunMtime = 0;
  var sapDir = path.join(__dirname, '1.数据源', 'SAP导出');
  if (fs.existsSync(sapDir)) {
    fs.readdirSync(sapDir).forEach(function(name) {
      if (name.indexOf('~$') === 0 || !/^KUCUN_/i.test(name)) return;
      kucunMtime = Math.max(kucunMtime, safeFileMtimeMs(path.join(sapDir, name)));
    });
  }
  // 库存已直读 KUCUN：有新版 KUCUN 即可补建；其余模块仍等 auto 看板就绪（避免 SAP 已导完但 Excel 还在生成时抢跑）
  var kucunReady = kucunMtime > 0 && kucunMtime > dataMtime + 3000;
  var autoPipelineReady = autoMtime > 0 && autoMtime >= source.mtimeMs - 60000;
  // 物流销售表可独立触发补建：不要求与 auto/KUCUN 同批到达（早间常见「先 SAP 后物流」）
  var scOnlyReady = source.latestKind === 'sc' && source.mtimeMs > dataMtime + 3000;
  var pipelineReady = kucunReady || autoPipelineReady || scOnlyReady;
  var needsRebuild = pipelineReady && source.mtimeMs > dataMtime + 3000;
  return {
    ok: true,
    builtAt: builtAt,
    dataMtime: dataMtime,
    latestSourceMtime: source.mtimeMs,
    latestSourceName: source.latestName,
    latestSourceKind: source.latestKind || '',
    latestAutoMtime: autoMtime,
    pipelineReady: pipelineReady,
    needsRebuild: needsRebuild,
    building: isDataBuildLocked()
  };
}

function runBuildDataJs() {
  if (isDataBuildLocked()) {
    var busyErr = new Error('build-data.js 正在运行');
    busyErr.code = 'EBUSY';
    throw busyErr;
  }
  buildInProgress = true;
  try {
    fs.writeFileSync(BUILD_LOCK_PATH, new Date().toISOString(), 'utf8');
  } catch (eLock) {}
  try {
    return execSync('node build-data.js', {
      cwd: __dirname,
      encoding: 'utf-8',
      timeout: BUILD_TIMEOUT_MS,
      windowsHide: true
    });
  } finally {
    buildInProgress = false;
    try { fs.unlinkSync(BUILD_LOCK_PATH); } catch (eUnlock) {}
  }
}

// 后台跑 build-data，避免 execSync 卡死整个 HTTP 服务（页面/静态资源一并无响应）
function startBuildDataJsBackground() {
  if (isDataBuildLocked()) {
    var busyErr = new Error('build-data.js 正在运行');
    busyErr.code = 'EBUSY';
    throw busyErr;
  }
  buildInProgress = true;
  try {
    fs.writeFileSync(BUILD_LOCK_PATH, new Date().toISOString(), 'utf8');
  } catch (eLock) {}
  var child = spawn(process.execPath, ['build-data.js'], {
    cwd: __dirname,
    windowsHide: true,
    stdio: 'ignore',
    detached: true
  });
  child.unref();
  child.on('exit', function() {
    buildInProgress = false;
    try { fs.unlinkSync(BUILD_LOCK_PATH); } catch (eUnlock) {}
  });
  child.on('error', function() {
    buildInProgress = false;
    try { fs.unlinkSync(BUILD_LOCK_PATH); } catch (eUnlock) {}
  });
}

function handleDataMeta(res) {
  try {
    sendJson(res, 200, getDataBuildMeta());
  } catch (e) {
    sendError(res, e);
  }
}

/** 服务端主动补建：不依赖有人打开浏览器触发 data-sync */
function maybeAutoRebuildDataJs(trigger) {
  try {
    var meta = getDataBuildMeta();
    if (!meta.needsRebuild || meta.building) return meta;
    console.log('[auto-rebuild] 检测到新数据源，后台生成 data.js ←', meta.latestSourceName, '(' + (trigger || 'server-auto') + ')');
    startBuildDataJsBackground();
    return getDataBuildMeta();
  } catch (e) {
    if (e && e.code === 'EBUSY') return getDataBuildMeta();
    console.warn('[auto-rebuild]', e && e.message ? e.message : e);
    return null;
  }
}

var AUTO_REBUILD_INTERVAL_MS = 60000;

// --- Local AI (LM Studio proxy + 看板查数) ---
var LMSTUDIO_BASE = process.env.LMSTUDIO_BASE || 'http://127.0.0.1:1234/v1';
var LMSTUDIO_MODEL = process.env.LMSTUDIO_MODEL || 'qwen2.5-1.5b-instruct';
var dashboardStoreCache = { data: null, mtime: 0, source: '' };

function httpJsonRequest(urlStr, options, postBody) {
  options = options || {};
  return new Promise(function(resolve, reject) {
    var urlObj = new URL(urlStr);
    var lib = urlObj.protocol === 'https:' ? require('https') : require('http');
    var bodyStr = postBody != null ? JSON.stringify(postBody) : null;
    var reqOpts = {
      hostname: urlObj.hostname,
      port: urlObj.port || (urlObj.protocol === 'https:' ? 443 : 80),
      path: urlObj.pathname + (urlObj.search || ''),
      method: options.method || (bodyStr ? 'POST' : 'GET'),
      headers: Object.assign({}, options.headers || {}),
      timeout: options.timeout || 120000
    };
    if (bodyStr) {
      reqOpts.headers['Content-Type'] = 'application/json; charset=utf-8';
      reqOpts.headers['Content-Length'] = Buffer.byteLength(bodyStr);
    }
    var req = lib.request(reqOpts, function(upstreamRes) {
      var chunks = [];
      upstreamRes.on('data', function(c) { chunks.push(c); });
      upstreamRes.on('end', function() {
        var text = Buffer.concat(chunks).toString('utf8');
        try {
          resolve({
            ok: upstreamRes.statusCode >= 200 && upstreamRes.statusCode < 300,
            status: upstreamRes.statusCode,
            data: JSON.parse(text || '{}'),
            text: text
          });
        } catch (parseErr) {
          resolve({
            ok: false,
            status: upstreamRes.statusCode,
            data: null,
            text: text,
            parseError: parseErr.message
          });
        }
      });
    });
    req.on('error', reject);
    req.on('timeout', function() {
      req.destroy();
      reject(new Error('timeout'));
    });
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

function loadDashboardStore() {
  try {
    if (fs.existsSync(SHARED_STORE_PATH)) {
      var sharedMtime = fs.statSync(SHARED_STORE_PATH).mtimeMs;
      if (dashboardStoreCache.data && dashboardStoreCache.mtime === sharedMtime && dashboardStoreCache.source === 'shared') {
        return dashboardStoreCache.data;
      }
      var sharedData = JSON.parse(fs.readFileSync(SHARED_STORE_PATH, 'utf8'));
      dashboardStoreCache = { data: sharedData, mtime: sharedMtime, source: 'shared' };
      return sharedData;
    }
    if (fs.existsSync(DATA_JS_PATH)) {
      var dataMtime = fs.statSync(DATA_JS_PATH).mtimeMs;
      if (dashboardStoreCache.data && dashboardStoreCache.mtime === dataMtime && dashboardStoreCache.source === 'datajs') {
        return dashboardStoreCache.data;
      }
      var fakeWindow = {};
      eval(fs.readFileSync(DATA_JS_PATH, 'utf8').replace('window.INITIAL_DATA', 'fakeWindow.INITIAL_DATA'));
      var initialData = fakeWindow.INITIAL_DATA || null;
      dashboardStoreCache = { data: initialData, mtime: dataMtime, source: 'datajs' };
      return initialData;
    }
  } catch (e) {
    return null;
  }
  return null;
}

function normalizeAiMaterialCode(code) {
  return String(code || '').trim().toUpperCase().replace(/[\s\-_]+/g, '');
}

function findInventoryProducts(store) {
  var inv = store && store.inv;
  if (!inv) return [];
  return (inv.dyeProducts || []).concat(inv.interProducts || []).concat(inv.products || []);
}

function formatInventoryHit(store, hit) {
  if (!hit) return { ok: false, error: '未找到物料' };
  var ki = store.keyIntermediates && store.keyIntermediates.items;
  var kiCode = normalizeAiMaterialCode(hit.code);
  if (ki && ki[kiCode]) {
    var item = ki[kiCode];
    return {
      ok: true,
      source: 'keyIntermediates',
      code: kiCode,
      stock: item.stock,
      avail: item.avail,
      qi: item.qi,
      unit: (store.keyIntermediates && store.keyIntermediates.unit) || '吨',
      builtAt: store._builtAt || store._publishedAt || parseDataJsBuiltAt() || null
    };
  }
  var d = hit.deep || {};
  var z = d.zmmr || {};
  return {
    ok: true,
    source: 'store.inv',
    code: hit.code,
    name: hit.name || '',
    totalStock: d.totalStock,
    matchStock: z.matchVisible != null ? z.matchVisible : d.finishedStock,
    available: z.available != null ? z.available : d.finishedAvail,
    qc: d.finishedQc,
    freeze: d.freeze,
    sdOccupy: z.sdOccupy,
    unit: '吨',
    builtAt: store._builtAt || store._publishedAt || parseDataJsBuiltAt() || null,
    note: '数字来自看板 store，口径：匹配库存/真正可用见 docs/AI接入指南.md'
  };
}

function queryInventoryByCode(store, rawQuery) {
  var q = normalizeAiMaterialCode(rawQuery);
  if (!q) return { ok: false, error: 'empty query' };
  var products = findInventoryProducts(store);
  var hit = null;
  products.forEach(function(p) {
    if (hit) return;
    if (normalizeAiMaterialCode(p.code) === q) hit = p;
  });
  if (hit) return formatInventoryHit(store, hit);
  var ki = store.keyIntermediates && store.keyIntermediates.items;
  if (ki && ki[q]) return formatInventoryHit(store, { code: q });
  return { ok: false, error: '未找到物料: ' + q };
}

function searchInventory(store, rawQuery) {
  var qText = String(rawQuery || '').trim();
  if (!qText) return { ok: false, error: '请输入物料编码或品名' };
  var exact = queryInventoryByCode(store, qText);
  if (exact.ok) return exact;
  var qUpper = qText.toUpperCase();
  var qNorm = normalizeAiMaterialCode(qText);
  var hits = [];
  var seen = {};
  function pushHit(prod) {
    if (!prod) return;
    var key = normalizeAiMaterialCode(prod.code);
    if (!key || seen[key]) return;
    seen[key] = true;
    hits.push(prod);
  }
  findInventoryProducts(store).forEach(function(p) {
    var code = normalizeAiMaterialCode(p.code);
    var name = String(p.name || '').toUpperCase();
    if (code.indexOf(qNorm) >= 0 || name.indexOf(qUpper) >= 0) pushHit(p);
  });
  var map = store.materialNameMap || {};
  Object.keys(map).forEach(function(code) {
    var entry = map[code];
    var pname = typeof entry === 'string' ? entry : (entry.product_name || entry.name || '');
    if (normalizeAiMaterialCode(code).indexOf(qNorm) >= 0 || String(pname).toUpperCase().indexOf(qUpper) >= 0) {
      var prod = findInventoryProducts(store).find(function(p) {
        return normalizeAiMaterialCode(p.code) === normalizeAiMaterialCode(code);
      });
      if (prod) pushHit(prod);
    }
  });
  if (hits.length === 1) return formatInventoryHit(store, hits[0]);
  if (hits.length > 1) {
    return {
      ok: true,
      multiple: true,
      count: hits.length,
      matches: hits.slice(0, 10).map(function(p) {
        return { code: p.code, name: p.name || '' };
      }),
      note: '匹配到多个物料，请指定编码'
    };
  }
  return { ok: false, error: '未找到物料: ' + qText };
}

function buildAiBriefContext(store) {
  if (!store) return { ok: false, error: '无看板数据，请先导入或刷新数据' };
  var now = new Date();
  function pad(n) { return String(n).padStart(2, '0'); }
  var stamp = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + ' '
    + pad(now.getHours()) + ':' + pad(now.getMinutes());
  var deviatingWorkshops = [];
  ['dept1', 'dept2'].forEach(function(deptKey) {
    var dept = store[deptKey];
    if (!dept || !dept.workshops) return;
    dept.workshops.forEach(function(w) {
      var rate = Number(w.deviationRate) || 0;
      var deviation = Number(w.deviation) || 0;
      if (Math.abs(rate) >= 0.1 || Math.abs(deviation) >= 5) {
        deviatingWorkshops.push({
          dept: deptKey,
          id: w.id,
          category: w.category,
          zone: w.zone,
          planned: w.planned,
          actual: w.actual,
          deviation: w.deviation,
          deviationRate: w.deviationRate,
          reason: w.reason || ''
        });
      }
    });
  });
  deviatingWorkshops.sort(function(a, b) {
    return Math.abs(Number(b.deviationRate) || 0) - Math.abs(Number(a.deviationRate) || 0);
  });
  deviatingWorkshops = deviatingWorkshops.slice(0, 15);
  var keyItems = [];
  var ki = store.keyIntermediates && store.keyIntermediates.items;
  if (ki) {
    Object.keys(ki).forEach(function(code) {
      var item = ki[code] || {};
      keyItems.push({
        code: code,
        stock: item.stock,
        avail: item.avail,
        qi: item.qi,
        unit: (store.keyIntermediates && store.keyIntermediates.unit) || '吨'
      });
    });
  }
  var lowAvail = [];
  function scanInv(list) {
    (list || []).forEach(function(p) {
      var d = p.deep || {};
      var z = d.zmmr || {};
      var avail = z.available != null ? z.available : d.finishedAvail;
      var match = z.matchVisible != null ? z.matchVisible : d.finishedStock;
      if (avail != null && Number(avail) < 1 && Number(match) > 0) {
        lowAvail.push({ code: p.code, name: p.name || '', available: avail, matchStock: match });
      }
    });
  }
  var inv = store.inv || {};
  scanInv(inv.dyeProducts);
  scanInv(inv.interProducts);
  scanInv(inv.products);
  lowAvail.sort(function(a, b) { return (Number(a.available) || 0) - (Number(b.available) || 0); });
  var lowSeen = {};
  lowAvail = lowAvail.filter(function(p) {
    var key = normalizeAiMaterialCode(p.code);
    if (!key || lowSeen[key]) return false;
    lowSeen[key] = true;
    return true;
  }).slice(0, 10);
  return {
    ok: true,
    generatedAt: stamp,
    meta: {
      builtAt: store._builtAt || store._publishedAt || parseDataJsBuiltAt() || '',
      savedAt: store._savedAt || null,
      dataMeta: getDataBuildMeta()
    },
    invSummary: inv.summary || {},
    deviatingWorkshops: deviatingWorkshops,
    keyIntermediates: keyItems,
    lowAvailableProducts: lowAvail,
    checklist: [
      '制造一部/二部计划是否落后于当前月',
      '关键中间体 AX0900/AX0903 七彩库存与车间线边仓是否异常',
      '质检占用是否有新增高压项',
      '数据源文件日期是否落后于今天（尤其 AABI/CHANLIANG）'
    ],
    namingRules: {
      customer: '新利（禁止写成新力/新丽）',
      products: '口称数字需对照正式品名，如 180→颜料黄180'
    }
  };
}

function handleAiHealth(res) {
  httpJsonRequest(LMSTUDIO_BASE + '/models', { method: 'GET', timeout: 5000 }).then(function(upstream) {
    var models = upstream.data && upstream.data.data ? upstream.data.data.map(function(m) { return m.id; }) : [];
    sendJson(res, upstream.ok ? 200 : 503, {
      ok: upstream.ok,
      model: LMSTUDIO_MODEL,
      base: LMSTUDIO_BASE,
      models: models,
      error: upstream.ok ? null : (upstream.text || 'LM Studio 未响应')
    });
  }).catch(function(e) {
    sendJson(res, 503, { ok: false, error: 'LM Studio 未启动: ' + String(e.message || e), base: LMSTUDIO_BASE });
  });
}

function handleAiChat(req, res) {
  readJsonBody(req, function(err, body) {
    if (err) {
      sendJson(res, 400, { ok: false, error: '请求体不是合法 JSON' });
      return;
    }
    var messages = body && body.messages;
    if (!messages || !messages.length) {
      sendJson(res, 400, { ok: false, error: 'messages required' });
      return;
    }
    httpJsonRequest(LMSTUDIO_BASE + '/chat/completions', { method: 'POST', timeout: 180000 }, {
      model: LMSTUDIO_MODEL,
      messages: messages,
      temperature: body.temperature != null ? body.temperature : 0.3,
      max_tokens: body.max_tokens || 768
    }).then(function(upstream) {
      sendJson(res, upstream.ok ? 200 : 502, {
        ok: upstream.ok,
        upstream: upstream.data,
        error: upstream.ok ? null : ((upstream.data && upstream.data.error) || upstream.text || 'upstream error')
      });
    }).catch(function(e) {
      sendJson(res, 500, { ok: false, error: String(e.message || e) });
    });
  });
}

function handleAiInventory(res, query) {
  try {
    var storeData = loadDashboardStore();
    if (!storeData) {
      sendJson(res, 503, { ok: false, error: '看板数据未就绪，请先运行 build-data 或同步 shared-store' });
      return;
    }
    var q = query && query.q ? String(query.q) : '';
    var result = searchInventory(storeData, q);
    sendJson(res, result.ok ? 200 : 404, result);
  } catch (e) {
    sendError(res, e);
  }
}

function handleAiBrief(res) {
  try {
    var storeData = loadDashboardStore();
    sendJson(res, 200, buildAiBriefContext(storeData));
  } catch (e) {
    sendError(res, e);
  }
}

var server = http.createServer(function(req, res) {
  var method = req.method || 'GET';
  var url = decodeURIComponent(req.url === '/' ? '/production-assistant.html' : req.url).split('?')[0];
  var apiQuery = querystring.parse((req.url || '').split('?')[1] || '');

  // API: shared store (localhost 与局域网地址共用同一份看板数据)
  if (url === '/api/shared-store' && method === 'GET') {
    handleSharedStoreGet(req, res, apiQuery);
    return;
  }
  if (url === '/api/shared-store' && method === 'POST') {
    handleSharedStorePost(req, res);
    return;
  }
  if (url === '/api/datasource-latest' && method === 'GET') {
    handleDatasourceLatest(res, apiQuery);
    return;
  }
  if (url === '/api/datasource-file' && method === 'GET') {
    handleDatasourceFile(res, apiQuery);
    return;
  }

  // API: data build status (SAP 导出后浏览器刷新时判断是否需补跑 build-data.js)
  if (url === '/api/data-meta' && method === 'GET') {
    handleDataMeta(res);
    return;
  }

  // API: local AI assistant (LM Studio proxy + 看板查数)
  if (url === '/api/ai/health' && method === 'GET') {
    handleAiHealth(res);
    return;
  }
  if (url === '/api/ai/chat' && method === 'POST') {
    handleAiChat(req, res);
    return;
  }
  if (url.indexOf('/api/ai/inventory') === 0 && method === 'GET') {
    handleAiInventory(res, apiQuery);
    return;
  }
  if (url === '/api/ai/brief' && method === 'GET') {
    handleAiBrief(res);
    return;
  }

  // API: 按《事业部人力资源SOP手册》标准版式导出工作指导 xlsx
  if (url === '/api/sop-export-hr' && method === 'POST') {
    handleSopExportHr(req, res);
    return;
  }

  // API: 部署 CloudBase /scm/（本机按钮；异步，前端轮询 status）
  // POST 启动；GET 兼容误用/探测（?start=1 时同样启动）
  if (url === '/api/deploy-cloud' && (method === 'POST' || method === 'GET')) {
    try {
      var wantStart = method === 'POST' || String(apiQuery.start || '') === '1';
      if (!wantStart) {
        sendJson(res, 200, { ok: true, status: getDeployCloudStatus() });
        return;
      }
      if (deployCloudInProgress) {
        sendJson(res, 409, { ok: false, busy: true, status: getDeployCloudStatus() });
        return;
      }
      startDeployCloudBackground();
      sendJson(res, 202, { ok: true, started: true, busy: true, status: getDeployCloudStatus() });
    } catch (e) {
      if (e && e.code === 'EBUSY') {
        sendJson(res, 409, { ok: false, busy: true, status: getDeployCloudStatus() });
        return;
      }
      sendError(res, e);
    }
    return;
  }
  if (url === '/api/deploy-cloud-status' && method === 'GET') {
    try {
      sendJson(res, 200, { ok: true, status: getDeployCloudStatus() });
    } catch (e) {
      sendError(res, e);
    }
    return;
  }

  // API: refresh data（异步构建：立即返回 busy，前端轮询 /api/data-meta）
  if (url === '/api/refresh' && method === 'GET') {
    try {
      if (isDataBuildLocked()) {
        sendJson(res, 409, { ok: false, busy: true, meta: getDataBuildMeta() });
        return;
      }
      startBuildDataJsBackground();
      sendJson(res, 409, { ok: false, busy: true, started: true, meta: getDataBuildMeta() });
    } catch (e) {
      if (e && e.code === 'EBUSY') {
        sendJson(res, 409, { ok: false, busy: true, meta: getDataBuildMeta() });
        return;
      }
      sendError(res, e);
    }
    return;
  }

  // API: SAP export pipeline (test mode only)
  if (url === '/api/sap-export' && method === 'GET') {
    var steps = [];
    try {
      steps.push('[1/3] SAP 数据导出...');
      var sapOut = execSync('py scripts/sap_export.py', { cwd: __dirname, encoding: 'utf-8', timeout: 600000, windowsHide: true });
      steps.push(sapOut);

      steps.push('[2/3] 生成 auto Excel...');
      var repOut = execSync('py scripts/build_auto_excel_com.py', { cwd: __dirname, encoding: 'utf-8', timeout: 600000, windowsHide: true });
      steps.push(repOut);

      steps.push('[3/3] 生成 data.js...');
      var buildOut = runBuildDataJs();
      steps.push(buildOut);

      sendJson(res, 200, { ok: true, output: steps.join('\n') });
    } catch (e) {
      steps.push('[FAIL] ' + (e.stderr || e.message));
      sendJson(res, 500, { ok: false, error: e.stderr || e.message, output: steps.join('\n') });
    }
    return;
  }

  // API: ship assistant
  if (url === '/api/ship/import' && method === 'POST') {
    handleShipImport(req, res);
    return;
  }
  if (url === '/api/ship/import-production' && method === 'POST') {
    handleShipProductionImport(req, res);
    return;
  }
  if (url === '/api/ship/import-sales-baseline' && method === 'POST') {
    handleShipSalesBaselineImport(req, res);
    return;
  }
  if (url === '/api/ship/import-quality' && method === 'POST') {
    handleShipQualityImport(req, res);
    return;
  }
  if (url === '/api/ship/quality' && method === 'GET') {
    handleShipQualityQuery(req, res);
    return;
  }
  if (url === '/api/ship/spc/summary' && method === 'GET') {
    handleShipSpcQuery(req, res, 'summary');
    return;
  }
  if (url === '/api/ship/spc/series' && method === 'GET') {
    handleShipSpcQuery(req, res, 'series');
    return;
  }
  if (url === '/api/ship/spc/alerts' && method === 'GET') {
    handleShipSpcQuery(req, res, 'alerts');
    return;
  }
  if (url === '/api/ship/spc/rows' && method === 'GET') {
    handleShipSpcQuery(req, res, 'rows');
    return;
  }
  if (url === '/api/ship/spc/specs' && method === 'GET') {
    handleShipSpcQuery(req, res, 'specs');
    return;
  }
  if (url === '/api/ship/customer-prefs' && method === 'GET') {
    handleShipCustomerPrefsQuery(req, res);
    return;
  }
  if (url === '/api/ship/production-meta' && method === 'GET') {
    handleShipProductionMeta(res);
    return;
  }
  if (url === '/api/ship/default-source' && method === 'GET') {
    handleShipDefaultSource(res);
    return;
  }
  if (url === '/api/ship/analyze' && method === 'POST') {
    handleShipAnalyze(req, res);
    return;
  }
  if (url === '/api/ship/orders' && method === 'GET') {
    handleShipOrders(req, res);
    return;
  }
  if (url === '/api/ship/timeline' && method === 'GET') {
    handleShipTimeline(req, res);
    return;
  }
  if (url === '/api/ship/snapshots' && method === 'GET') {
    handleShipSnapshots(res);
    return;
  }
  if (url === '/api/ship/sales-year-summary' && method === 'GET') {
    handleShipSalesYearSummary(req, res);
    return;
  }
  if (url === '/api/qi-hold' && method === 'GET') {
    handleQiHold(req, res);
    return;
  }
  if (url === '/api/blend-progress' && method === 'GET') {
    handleBlendProgress(req, res);
    return;
  }
  if (url === '/api/packaging-unify' && method === 'GET') {
    handlePackagingUnify(req, res);
    return;
  }
  if (url === '/api/factory-ship' && method === 'GET') {
    handleFactoryShip(req, res);
    return;
  }

  var filePath = path.join(__dirname, url);
  try {
    var content = fs.readFileSync(filePath);
    var ext = path.extname(filePath).toLowerCase();
    var types = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.xlsx': 'application/octet-stream',
      '.json': 'application/json; charset=utf-8',
      '.csv': 'text/csv; charset=utf-8',
      '.db': 'application/octet-stream'
    };
    var headers = { 'Content-Type': types[ext] || 'text/plain; charset=utf-8' };
    if (ext === '.html' || ext === '.js' || ext === '.css') {
      headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0';
      headers['Pragma'] = 'no-cache';
      headers['Expires'] = '0';
    }
    sendBuffer(req, res, 200, headers, content);
  } catch (e) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found: ' + url);
  }
});

server.listen(5500, '0.0.0.0', function() {
  console.log('Server running at http://localhost:5500');
  getLanIpv4List().forEach(function(ip) {
    console.log('Server running at http://' + ip + ':5500');
  });
  console.log('订单匹配 API 已启用: /api/ship/*');
  // 启动即检查 + 每分钟巡检：SAP/auto 已就绪但无人打开页面时也会补建 data.js（修 AABI 隔夜不更新）
  setTimeout(function() { maybeAutoRebuildDataJs('server-startup'); }, 3000);
  setInterval(function() { maybeAutoRebuildDataJs('server-interval'); }, AUTO_REBUILD_INTERVAL_MS);
});
