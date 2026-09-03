function formatIsoDate(date){
  if(!(date instanceof Date) || isNaN(date.getTime())) return '';
  var m=date.getMonth()+1, d=date.getDate();
  return date.getFullYear()+'-'+(m<10?'0':'')+m+'-'+(d<10?'0':'')+d;
}
function formatShortDate(date){
  if(!(date instanceof Date) || isNaN(date.getTime())) return '';
  return (date.getMonth()+1)+'/'+date.getDate();
}
function round2(n){ return Math.round((Number(n)||0)*100)/100; }
