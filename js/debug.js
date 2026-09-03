// #region debug-point A:global-script-errors
window.addEventListener('error', function(e){ fetch('http://127.0.0.1:7777/event',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:'export-black-screen',runId:'post-fix',hypothesisId:'A',location:'production-assistant.html:293',msg:'[DEBUG] global error',data:{message:(e&&e.message)||'',filename:(e&&e.filename)||'',lineno:(e&&e.lineno)||0,colno:(e&&e.colno)||0,targetTag:(e&&e.target&&e.target.tagName)||'',targetSrc:(e&&e.target&&e.target.src)||''},ts:Date.now()})}).catch(function(){}); }, true);
window.addEventListener('unhandledrejection', function(e){ fetch('http://127.0.0.1:7777/event',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:'export-black-screen',runId:'post-fix',hypothesisId:'E',location:'production-assistant.html:294',msg:'[DEBUG] unhandled rejection',data:{reason:String((e&&e.reason&&e.reason.message)||e&&e.reason||'')},ts:Date.now()})}).catch(function(){}); });
window.addEventListener('DOMContentLoaded', function(){ fetch('http://127.0.0.1:7777/event',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:'export-black-screen',runId:'post-fix',hypothesisId:'D',location:'production-assistant.html:295',msg:'[DEBUG] dom state after load',data:{loginDisplay:(function(){var el=document.getElementById('loginOverlay'); return el?(el.style.display||getComputedStyle(el).display):'missing';})(),appDisplay:(function(){var el=document.getElementById('appContainer'); return el?(el.style.display||getComputedStyle(el).display):'missing';})(),bodyText:((document.body&&document.body.innerText)||'').trim().slice(0,160)},ts:Date.now()})}).catch(function(){}); });
// #endregion
// #region debug-point A:legacy-ship-helper
function reportLegacyShipDebug(hypothesisId, location, msg, data, runId){
  fetch('http://127.0.0.1:7778/event',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({
      sessionId:'legacy-ship-parse',
      runId:runId||'pre-fix',
      hypothesisId:hypothesisId,
      location:location,
      msg:msg,
      data:data||{},
      ts:Date.now()
    })
  }).catch(function(){});
}
// #endregion
