async function exportData() {
  try {
    function escapeInlineJson(obj) {
      return JSON.stringify(obj, null, 2)
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(/&/g, '\\u0026')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
    }
    function sanitizeInlineScript(code) {
      // Prevent HTML parser from closing the script tag early
      return String(code || '').replace(/<\/script/gi, '<\\/script');
    }
    function basenameNoQuery(url) {
      var path = String(url || '').split('?')[0];
      var parts = path.split('/');
      return parts[parts.length - 1] || '';
    }

    // 离线导出已去掉 data.js，必须把关键模块写进 store 快照，否则库存页会缺「染颜料关键中间体」等块
    var pristine = (typeof getPristineInitialData === 'function' && getPristineInitialData())
      || window.INITIAL_DATA
      || null;
    if (pristine) {
      if (pristine.keyIntermediates) store.keyIntermediates = pristine.keyIntermediates;
      if (pristine.stagnant && pristine.stagnant.loaded) store.stagnant = pristine.stagnant;
      if (pristine.rawMaterials && pristine.rawMaterials.loaded) store.rawMaterials = pristine.rawMaterials;
      if (pristine.materialNameMap) store.materialNameMap = pristine.materialNameMap;
      if (pristine._builtAt) store._builtAt = pristine._builtAt;
    }

    var dataJson = escapeInlineJson(store);
    var shipDbExportJson = escapeInlineJson(getShipDbExportPayload());
    var keyInterExportJson = escapeInlineJson((store && store.keyIntermediates) || null);

    // Collect local CSS + JS modules currently loaded by the page
    var cssLinks = Array.prototype.slice.call(document.querySelectorAll('link[rel="stylesheet"]')).filter(function(link) {
      var href = link.getAttribute('href') || '';
      return href.indexOf('css/') === 0 || href.indexOf('./css/') === 0;
    });
    var localScripts = Array.prototype.slice.call(document.querySelectorAll('script[src]')).filter(function(script) {
      var src = script.getAttribute('src') || '';
      if (src.indexOf('data.js') === 0) return false;
      return src.indexOf('js/') === 0 || src.indexOf('./js/') === 0;
    });

    var cssTexts = await Promise.all(cssLinks.map(function(link) {
      return fetch(link.href).then(function(r) {
        if (!r.ok) throw new Error('读取样式失败: ' + link.getAttribute('href'));
        return r.text();
      });
    }));
    var scriptPayloads = await Promise.all(localScripts.map(function(script) {
      var srcAttr = script.getAttribute('src') || '';
      var name = basenameNoQuery(srcAttr);
      // 导出离线版不带本地调试探针
      if (name === 'debug.js') {
        return Promise.resolve({ srcAttr: srcAttr, name: name, code: '' });
      }
      return fetch(script.src).then(function(r) {
        if (!r.ok) throw new Error('读取脚本失败: ' + srcAttr);
        return r.text();
      }).then(function(code) {
        return { srcAttr: srcAttr, name: name, code: code };
      });
    }));

    var exportRoot = document.documentElement.cloneNode(true);
    exportRoot.setAttribute('data-theme', 'gray');
    THEME_CUSTOM_KEYS.forEach(function(k) { exportRoot.style.removeProperty(k); });

    var dataScript = exportRoot.querySelector('script[src^="data.js"]');
    if (dataScript && dataScript.parentNode) dataScript.parentNode.removeChild(dataScript);

    var exportLogin = exportRoot.querySelector('#loginOverlay');
    if (exportLogin) {
      exportLogin.className = 'login-overlay';
      exportLogin.removeAttribute('style');
    }
    var exportApp = exportRoot.querySelector('#appContainer');
    if (exportApp) exportApp.setAttribute('style', 'display:none');
    var exportContent = exportRoot.querySelector('#contentArea');
    if (exportContent) exportContent.innerHTML = '';
    var exportDrawer = exportRoot.querySelector('#drawerOverlay');
    if (exportDrawer) exportDrawer.removeAttribute('style');
    var exportDrawerPanel = exportRoot.querySelector('#drawerPanel');
    if (exportDrawerPanel) exportDrawerPanel.removeAttribute('style');

    // Inline local CSS: replace <link> with <style>
    var exportCssLinks = Array.prototype.slice.call(exportRoot.querySelectorAll('link[rel="stylesheet"]')).filter(function(link) {
      var href = link.getAttribute('href') || '';
      return href.indexOf('css/') === 0 || href.indexOf('./css/') === 0;
    });
    exportCssLinks.forEach(function(link, idx) {
      var styleEl = document.createElement('style');
      styleEl.textContent = cssTexts[idx] || '';
      if (link.parentNode) link.parentNode.replaceChild(styleEl, link);
    });

    // Inline local JS modules (keep CDN scripts as-is)
    var exportLocalScripts = Array.prototype.slice.call(exportRoot.querySelectorAll('script[src]')).filter(function(script) {
      var src = script.getAttribute('src') || '';
      if (src.indexOf('data.js') === 0) return false;
      return src.indexOf('js/') === 0 || src.indexOf('./js/') === 0;
    });
    exportLocalScripts.forEach(function(script, idx) {
      var payload = scriptPayloads[idx] || { code: '', name: '' };
      if (payload.name === 'debug.js' || !payload.code) {
        if (script.parentNode) script.parentNode.removeChild(script);
        return;
      }
      var inline = document.createElement('script');
      inline.textContent = sanitizeInlineScript(payload.code);
      if (script.parentNode) script.parentNode.replaceChild(inline, script);
    });

    var exportBody = exportRoot.querySelector('body');
    if (exportBody) {
      var shipDbScript = document.createElement('script');
      shipDbScript.textContent = 'window.EXPORTED_SHIP_DB = ' + shipDbExportJson + ';';
      exportBody.appendChild(shipDbScript);
      // 备份：即使 store 替换失败，打开离线版仍能从 INITIAL_DATA 补回关键中间体
      if (keyInterExportJson && keyInterExportJson !== 'null') {
        var kiBoot = document.createElement('script');
        kiBoot.textContent = 'window.INITIAL_DATA=window.INITIAL_DATA||{};window.INITIAL_DATA.keyIntermediates=' + keyInterExportJson + ';';
        exportBody.insertBefore(kiBoot, exportBody.firstChild);
      }
    }

    var html = '<!DOCTYPE html>\n' + exportRoot.outerHTML;
    var exportKey = 'scm_auth_' + Date.now().toString(36);
    html = html.replace(/'scm_auth(?:_[a-z0-9]+)?'/g, "'" + exportKey + "'");
    html = html.replace(/localStorage\.getItem\('theme'\)\|\|'dark'/g, "localStorage.getItem('theme')||'gray'");
    html = html.replace(/if\(!known\) saved='dark';/g, "if(!known) saved='gray';");
    if (html.indexOf('// 登录成功后渲染页面内容') < 0) {
      html = html.replace(
        "document.getElementById('loginErr').textContent = '';",
        "document.getElementById('loginErr').textContent = '';\n    // 登录成功后渲染页面内容\n    if (typeof showView === 'function') showView(activeView || 'dashboard');"
      );
    }

    // Replace store initialization with inlined snapshot
    var startMarker = 'const store = loadStore()';
    var endMarker = '  };';
    var startIdx = html.indexOf(startMarker);
    if (startIdx >= 0) {
      var endIdx = html.indexOf(endMarker, startIdx);
      if (endIdx >= 0) {
        html = html.substring(0, startIdx) + 'const store = ' + dataJson + ';' + html.substring(endIdx + endMarker.length);
      }
    }

    var now = new Date();
    var day = now.toISOString().split('T')[0];
    var pad2 = function(n) { return String(n).padStart(2, '0'); };
    var timePart = pad2(now.getHours()) + pad2(now.getMinutes()) + pad2(now.getSeconds());
    var fileName = '供应链管理系统_' + day + '_' + timePart + '.html';
    var blob = new Blob([html], { type: 'text/html;charset=utf-8' });

    if (navigator.msSaveOrOpenBlob) {
      navigator.msSaveOrOpenBlob(blob, fileName);
      return;
    }

    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function() { URL.revokeObjectURL(url); }, 1000);
    alert('导出成功：' + fileName + '\n请打开刚下载的新文件进行确认。');
  } catch (err) {
    console.error('Export failed:', err);
    alert('导出失败：' + (err && err.message ? err.message : err));
  }
}
