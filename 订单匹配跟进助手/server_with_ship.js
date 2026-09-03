var http = require('http');
var fs = require('fs');
var path = require('path');
var { execSync } = require('child_process');
var querystring = require('querystring');

var server = http.createServer(function(req, res) {
  var url = decodeURIComponent(req.url === '/' ? '/production-assistant.html' : req.url).split('?')[0];
  var method = req.method;

  // ========== 原有 API (保持不变) ==========

  // API: refresh data
  if (url === '/api/refresh' && method === 'GET') {
    try {
      var output = execSync('node build-data.js', { cwd: __dirname, encoding: 'utf-8', timeout: 30000 });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, output: output }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: e.stderr || e.message }));
    }
    return;
  }

  // API: SAP export pipeline (test mode only)
  if (url === '/api/sap-export' && method === 'GET') {
    var steps = [];
    try {
      // Step 1: SAP data export
      steps.push('[1/3] SAP 数据导出...');
      var sapOut = execSync('py scripts/sap_export.py', { cwd: __dirname, encoding: 'utf-8', timeout: 600000 });
      steps.push(sapOut);

      // Step 2: Build auto excel files
      steps.push('[2/3] 生成 auto Excel...');
      var repOut = execSync('py scripts/build_auto_excel_com.py', { cwd: __dirname, encoding: 'utf-8', timeout: 600000 });
      steps.push(repOut);

      // Step 3: Build data_auto.js
      steps.push('[3/3] 生成 data_auto.js...');
      var buildOut = execSync('node build-data.js --auto', { cwd: __dirname, encoding: 'utf-8', timeout: 30000 });
      steps.push(buildOut);

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, output: steps.join('\n') }));
    } catch (e) {
      steps.push('[FAIL] ' + (e.stderr || e.message));
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: e.stderr || e.message, output: steps.join('\n') }));
    }
    return;
  }

  // ========== 新增：船样分析 API ==========

  // API: 导入船样数据
  if (url === '/api/ship/import' && method === 'POST') {
    var body = '';
    req.on('data', function(chunk) {
      body += chunk.toString();
    });
    req.on('end', function() {
      try {
        var data = JSON.parse(body);
        var file = data.file;
        var snapshotDate = data.snapshot_date;

        if (!file || !snapshotDate) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: '缺少必要参数: file 和 snapshot_date' }));
          return;
        }

        var output = execSync(
          'python ship_assistant/scripts/import_ship_sample.py --file "' + file + '" --snapshot-date "' + snapshotDate + '"',
          { cwd: __dirname, encoding: 'utf-8', timeout: 60000 }
        );

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, output: output }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: e.stderr || e.message }));
      }
    });
    return;
  }

  // API: 分析订单变化
  if (url === '/api/ship/analyze' && method === 'POST') {
    var body = '';
    req.on('data', function(chunk) {
      body += chunk.toString();
    });
    req.on('end', function() {
      try {
        var data = JSON.parse(body);
        var fromDate = data.from_date;
        var toDate = data.to_date;
        var outputFile = data.output_file || 'ship_assistant/output/order_change_report.csv';

        if (!fromDate || !toDate) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: '缺少必要参数: from_date 和 to_date' }));
          return;
        }

        var output = execSync(
          'python ship_assistant/scripts/analyze_order_changes.py --from-date "' + fromDate + '" --to-date "' + toDate + '" --output "' + outputFile + '"',
          { cwd: __dirname, encoding: 'utf-8', timeout: 60000 }
        );

        // 读取生成的 CSV 报告
        var csvContent = '';
        try {
          csvContent = fs.readFileSync(path.join(__dirname, outputFile), 'utf-8');
        } catch (e) {
          // CSV 可能不存在，没关系
        }

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, output: output, csv_content: csvContent }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: e.stderr || e.message }));
      }
    });
    return;
  }

  // API: 获取订单状态列表
  if (url === '/api/ship/orders' && method === 'GET') {
    try {
      var query = querystring.parse(req.url.split('?')[1] || '');
      var snapshotDate = query.snapshot_date;

      // 这里可以扩展：从 SQLite 数据库读取数据
      // 暂时返回模拟响应
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        ok: true,
        snapshot_date: snapshotDate,
        orders: [],
        message: '完整实现需要从 SQLite 数据库读取'
      }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: e.message }));
    }
    return;
  }

  // API: 获取快照列表
  if (url === '/api/ship/snapshots' && method === 'GET') {
    try {
      // 这里可以扩展：从 SQLite 数据库读取快照元数据
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        ok: true,
        snapshots: [],
        message: '完整实现需要从 SQLite 数据库读取'
      }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: e.message }));
    }
    return;
  }

  // ========== 静态文件服务 (保持不变) ==========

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
      '.csv': 'text/csv; charset=utf-8'
    };
    res.writeHead(200, { 'Content-Type': types[ext] || 'text/plain; charset=utf-8' });
    res.end(content);
  } catch(e) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found: ' + url);
  }
});

server.listen(5500, function() {
  console.log('Server running at http://localhost:5500');
  console.log('船样分析 API 已启用: /api/ship/*');
});
