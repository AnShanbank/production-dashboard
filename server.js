var http = require('http');
var fs = require('fs');
var path = require('path');
var { execSync } = require('child_process');

var server = http.createServer(function(req, res) {
  var url = decodeURIComponent(req.url === '/' ? '/production-assistant.html' : req.url).split('?')[0];

  // API: refresh data
  if (url === '/api/refresh') {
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

  var filePath = path.join(__dirname, url);
  try {
    var content = fs.readFileSync(filePath);
    var ext = path.extname(filePath).toLowerCase();
    var types = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.xlsx': 'application/octet-stream',
      '.json': 'application/json; charset=utf-8'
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
});
