// ============================================================
// CHART MANAGER
// ============================================================
const charts={};
function destroyChart(k){if(charts[k]){charts[k].destroy();delete charts[k];}}
function resolveCssVarColor(varName){
  var s=getComputedStyle(document.documentElement);
  var val=String(varName||'').trim();
  if(!val)return '#6B7280';
  if(val.match(/^#/)||val.match(/^rgba?\(/i))return val;
  var m=val.match(/^var\(([^)]+)\)/);
  if(!m)return '#6B7280';
  var name=m[1];
  var real=s.getPropertyValue(name||'').trim();
  if(real&&(real.match(/^#/)||real.match(/^rgba?\(/i)))return real;
  var map={
    '--primary':'#3B82F6',
    '--success':'#3ECF8E',
    '--warning':'#F59E0B',
    '--danger':'#EF4444',
    '--purple':'#A855F7',
    '--text':'#111827',
    '--text-dim':'#6B7280',
    '--text-muted':'#9CA3AF',
    '--accent':'#06B6D4'
  };
  return map[name]||'#6B7280';
}
function createChart(k,id,fn){destroyChart(k);const c=document.getElementById(id);if(!c)return;charts[k]=fn(c);}
