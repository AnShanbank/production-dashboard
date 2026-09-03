function setShipDbTimelineKeyword(val){
  shipDbState.timelineKeyword=val||'';
  rerenderShipSampleIfActive();
}
function searchShipDbTimeline(){
  if(!shipDbState.openSections) shipDbState.openSections={};
  shipDbState.openSections.timeline=true;
  loadShipDbTimeline();
}
function clearShipDbTimeline(){
  shipDbState.timelineKeyword='';
  shipDbState.timelineTracks=[];
  shipDbState.timelineSummary=null;
  shipDbState.timelineExpandedTracks={};
  shipDbState.timelineGroupsExpanded={};
  shipDbState.timelineProcessExpanded={};
  rerenderShipSampleIfActive();
}
function parseShipDbOrderKey(orderKey){
  var parts=String(orderKey||'').split('|');
  var result;
  if(parts.length<=2){
    result={
      salesDocumentNo:String(parts[0]||'').trim(),
      orderNo:String(parts[1]||'').trim(),
      soldToParty:'',
      materialNo:'',
      batchNo:'',
      lotNo:''
    };
  }else if(parts.length===4){
    result={
      salesDocumentNo:String(parts[0]||'').trim(),
      orderNo:String(parts[1]||'').trim(),
      soldToParty:String(parts[2]||'').trim(),
      materialNo:String(parts[3]||'').trim(),
      batchNo:'',
      lotNo:''
    };
  }else{
    result={
      salesDocumentNo:String(parts[0]||'').trim(),
      orderNo:String(parts[1]||'').trim(),
      soldToParty:String(parts[2]||'').trim(),
      materialNo:String(parts[3]||'').trim(),
      batchNo:String(parts[4]||'').trim(),
      lotNo:String(parts[5]||'').trim()
    };
  }
  result.isStableKey=!!result.orderNo;
  return result;
}
function formatShipDbOrderKeyLabel(orderOrKey, extra){
  var key=typeof orderOrKey==='string'?orderOrKey:((orderOrKey&&orderOrKey.order_key)||'');
  var meta=parseShipDbOrderKey(key);
  var order=typeof orderOrKey==='object'&&orderOrKey?orderOrKey:(extra||{});
  var salesDoc=String(meta.salesDocumentNo||order.sales_document_no||'').trim();
  var orderNo=String(meta.orderNo||order.order_no||'').trim();
  var materialCode=String(order.old_material_no||order.material_no||meta.materialNo||'').trim();
  var batchNo=String(meta.batchNo||'').trim();
  var lotNo=String(meta.lotNo||'').trim();
  if(!batchNo){
    var batches=parseShipDbJsonArray(order.batch_nos||'[]');
    if(batches.length) batchNo=String(batches[0]||'').trim();
  }
  if(!lotNo){
    var lots=parseShipDbJsonArray(order.lot_nos||'[]');
    if(lots.length) lotNo=String(lots[0]||'').trim();
  }
  var qty=shipDbResolveTrackMatchQty(order);
  if(!qty && order.snapshots && order.snapshots.length){
    qty=shipDbResolveTrackMatchQty(order.snapshots[order.snapshots.length-1]||{});
  }
  if(orderNo){
    var stable='销售单 '+ (salesDoc||'-') + ' / 订单号 ' + orderNo;
    if(lotNo) stable+=' / 批次 '+lotNo;
    else if(batchNo) stable+=' / 批号 '+batchNo;
    if(qty>0) stable+=' · '+fmt(qty,1)+' kg';
    return stable;
  }
  var parts=[];
  if(salesDoc) parts.push('销售单 '+salesDoc);
  if(materialCode) parts.push('物料 '+materialCode);
  if(batchNo) parts.push('批号 '+batchNo);
  if(lotNo) parts.push('批次 '+lotNo);
  if(qty>0) parts.push(fmt(qty,1)+' kg');
  if(parts.length) return parts.join(' / ');
  return key||'-';
}
function formatShipDbOrderKeyTitle(orderOrKey, extra){
  var key=typeof orderOrKey==='string'?orderOrKey:((orderOrKey&&orderOrKey.order_key)||'');
  if(!key) return '';
  var meta=parseShipDbOrderKey(key);
  if(meta.isStableKey&&meta.orderNo){
    return '销售单号(销售和分销凭证号)='+meta.salesDocumentNo+'；船样「订单号」='+meta.orderNo+'（匹配/占用侧单号，不是销售单号，也不是销售订单行10/20）';
  }
  return '销售单号='+meta.salesDocumentNo+'；船样「订单号」为空，故按销售单+物料合并。键='+key;
}
function shipDbTrackMeta(track){
  var snaps=track&&track.snapshots||[];
  var first=snaps[0]||null;
  var last=snaps.length?snaps[snaps.length-1]:null;
  var keyMeta=parseShipDbOrderKey((track&&track.order_key)||'');
  var batchNos=parseShipDbJsonArray((last&&last.batch_nos)||(track&&track.batch_nos)||'[]');
  if(!batchNos.length && keyMeta.batchNo) batchNos=[keyMeta.batchNo];
  var qty=Number((first&&first.sales_order_qty)||(last&&last.sales_order_qty)||(track&&track.sales_order_qty)||0)||0;
  var material=String((track&&(track.old_material_no||track.material_no))||(last&&(last.old_material_no||last.material_no))||keyMeta.materialNo||'').trim();
  var stage=String((last&&(last.business_stage||last.stage_name))||(track&&track.stage_name)||'');
  var tags=((last&&last.event_tags)||(track&&track.event_tags)||[]).join(' ');
  var verify=(track&&track.disappearance_verification)||(last&&last.disappearance_verification)||{};
  var released=stage.indexOf('释放')>=0 || tags.indexOf('释放')>=0 || verify.disposition==='rematch' || String(verify.auto_stage||'').indexOf('释放')>=0;
  return {
    firstDate:String((first&&first.snapshot_date)||(track&&track.first_seen_snapshot)||'').trim(),
    lastDate:String((last&&last.snapshot_date)||'').trim(),
    orderNo:String(keyMeta.orderNo||(track&&track.order_no)||'').trim(),
    batchNos:batchNos,
    qty:qty,
    material:material,
    released:released,
    verify:verify
  };
}
function shipDbQtyClose(a, b){
  var x=Number(a)||0, y=Number(b)||0;
  if(x<=0||y<=0) return true;
  return Math.abs(x-y)<=Math.max(1, Math.min(x,y)*0.05);
}
function annotateShipDbRematchTracks(tracks){
  (tracks||[]).forEach(function(track){ track._rematchLink=null; });
  var list=(tracks||[]).slice();
  if(list.length<2) return tracks;
  var metas=list.map(function(track){ return { track:track, meta:shipDbTrackMeta(track) }; });
  metas.sort(function(a,b){
    return String(a.meta.firstDate||'').localeCompare(String(b.meta.firstDate||''))
      || String(a.meta.lastDate||'').localeCompare(String(b.meta.lastDate||''));
  });
  var used={};
  metas.forEach(function(item, idx){
    var a=item.meta;
    var aKey=String(item.track.order_key||'');
    if(!a.released || used[aKey]) return;
    var best=null;
    for(var j=idx+1;j<metas.length;j++){
      var cand=metas[j];
      var b=cand.meta;
      var bKey=String(cand.track.order_key||'');
      if(!bKey || bKey===aKey || used[bKey]) continue;
      if(b.released) continue;
      if(a.material && b.material && a.material!==b.material) continue;
      if(!shipDbQtyClose(a.qty, b.qty)) continue;
      if(a.lastDate && b.firstDate && b.firstDate<=a.lastDate) continue;
      if(a.batchNos.length && b.batchNos.length){
        var sameBatch=a.batchNos.some(function(batch){ return b.batchNos.indexOf(batch)>=0; });
        if(sameBatch) continue;
      }
      best=cand;
      break;
    }
    if(!best) return;
    var bMeta=best.meta;
    var linkBase={
      qty:a.qty||bMeta.qty,
      material:a.material||bMeta.material,
      fromOrderNo:a.orderNo||'-',
      toOrderNo:bMeta.orderNo||'-',
      fromBatch:(a.batchNos[0]||'-'),
      toBatch:(bMeta.batchNos[0]||'-'),
      releaseDate:a.lastDate||'-',
      resumeDate:bMeta.firstDate||'-'
    };
    item.track._rematchLink=Object.assign({ role:'predecessor', peerKey:String(best.track.order_key||'') }, linkBase);
    best.track._rematchLink=Object.assign({ role:'successor', peerKey:aKey }, linkBase);
    used[aKey]=1;
    used[String(best.track.order_key||'')]=1;
  });
  return tracks;
}
/** 无订单行号主线数量下降，且同销售单出现带订单号的新主线 → 标注「拆到订单行」，避免误以为丢量 */
function annotateShipDbOrderNoSplitTracks(tracks){
  (tracks||[]).forEach(function(track){
    track._orderNoSplit=null;
    track._orderNoSplitFrom=null;
  });
  var byDoc={};
  (tracks||[]).forEach(function(track){
    var doc=String(track.sales_document_no||parseShipDbOrderKey(track.order_key||'').salesDocumentNo||'').trim();
    if(!doc) return;
    if(!byDoc[doc]) byDoc[doc]=[];
    byDoc[doc].push(track);
  });
  Object.keys(byDoc).forEach(function(doc){
    var group=byDoc[doc];
    if(group.length<2) return;
    group.forEach(function(track){
      var keyMeta=parseShipDbOrderKey(track.order_key||'');
      var hasOrderNo=!!(keyMeta.orderNo||track.order_no);
      if(hasOrderNo) return;
      var snaps=(track.snapshots||[]).filter(function(s){ return !isShipDbSyntheticBaselineSnap(s); });
      if(snaps.length<2) return;
      for(var i=1;i<snaps.length;i++){
        var prev=snaps[i-1];
        var curr=snaps[i];
        var prevQty=shipDbResolveTrackMatchQty(prev);
        var currQty=shipDbResolveTrackMatchQty(curr);
        var drop=round2(prevQty-currQty);
        if(!(drop>=50) || !(prevQty>0) || currQty>=prevQty) continue;
        var dropDate=String(curr.snapshot_date||'').slice(0,10);
        if(!dropDate) continue;
        var peers=[];
        var peerSum=0;
        group.forEach(function(other){
          if(other===track) return;
          var om=parseShipDbOrderKey(other.order_key||'');
          var oNo=String(om.orderNo||other.order_no||'').trim();
          if(!oNo) return;
          var oSnaps=(other.snapshots||[]).filter(function(s){ return !isShipDbSyntheticBaselineSnap(s); });
          if(!oSnaps.length) return;
          var first=oSnaps[0];
          var firstDate=String(first.snapshot_date||'').slice(0,10);
          // 补上订单行号后新出现，或同日落在本主线数量下降日
          if(firstDate && firstDate!==dropDate && firstDate<dropDate) return;
          var q=shipDbResolveTrackMatchQty(first)||shipDbResolveTrackMatchQty(other);
          if(!(q>0)) return;
          peers.push({ orderNo:oNo, qty:q, orderKey:String(other.order_key||''), firstDate:firstDate||dropDate });
          peerSum=round2(peerSum+q);
        });
        if(!peers.length) continue;
        // 拆出量与下降量大致对得上（允许少量报表抖动）
        if(Math.abs(peerSum-drop)>Math.max(20, drop*0.15) && peerSum+1e-6<drop*0.7) continue;
        var note={
          dropDate:dropDate,
          fromQty:prevQty,
          toQty:currQty,
          movedQty:drop,
          peerSum:peerSum,
          peers:peers.slice(0,8),
          material:String(track.old_material_no||track.material_no||keyMeta.materialNo||'').trim()
        };
        track._orderNoSplit=note;
        peers.forEach(function(p){
          var peerTrack=group.find(function(t){ return String(t.order_key||'')===p.orderKey; });
          if(peerTrack && !peerTrack._orderNoSplitFrom){
            peerTrack._orderNoSplitFrom={
              dropDate:dropDate,
              qty:p.qty,
              fromQty:prevQty,
              parentKey:String(track.order_key||''),
              material:note.material
            };
          }
        });
        // 给下降当日快照打标签，过程轴能直接看见
        var tags=Array.isArray(curr.event_tags)?curr.event_tags.slice():[];
        var tag='数量拆到船样订单号（'+fmt(prevQty,1)+'→'+fmt(currQty,1)+' kg）';
        if(tags.indexOf(tag)<0) tags.push(tag);
        curr.event_tags=tags;
        break;
      }
    });
  });
  return tracks;
}
function buildShipDbOrderNoSplitBannerHtml(track){
  var split=track&&track._orderNoSplit;
  var from=track&&track._orderNoSplitFrom;
  var h='';
  if(split){
    var peerText=(split.peers||[]).map(function(p){
      return '订单号 '+p.orderNo+'（'+fmt(p.qty,1)+' kg）';
    }).join('、');
    h+='<div style="margin:0 0 10px;padding:10px 12px;border-radius:8px;border:1px solid var(--primary);background:rgba(59,130,246,0.08);color:var(--text);font-size:12px;line-height:1.65">';
    h+='<div style="font-weight:700;margin-bottom:2px;color:var(--primary)">📌 数量下降说明：不是丢量，是拆到带船样「订单号」的主线</div>';
    h+='本主线船样报表「订单号」列为空（匹配/占用侧单号，<strong>不是</strong>销售单号；销售单仍是本单的销售和分销凭证号）。无此号时按「销售单+物料」合并显示，所以前期看到 '+fmt(split.fromQty,1)+' kg。';
    h+='自 '+escapeHtml(split.dropDate)+' 起有 '+fmt(split.movedQty,1)+' kg 补上了船样订单号，已拆到：'+escapeHtml(peerText||'-')+'。';
    h+='本条剩 '+fmt(split.toQty,1)+' kg，同销售单合计仍约 '+fmt(round2((Number(split.toQty)||0)+(Number(split.peerSum)||0)),1)+' kg。';
    h+='</div>';
  }else if(from){
    h+='<div style="margin:0 0 10px;padding:10px 12px;border-radius:8px;border:1px solid var(--primary);background:rgba(59,130,246,0.06);color:var(--text);font-size:12px;line-height:1.65">';
    h+='<div style="font-weight:700;margin-bottom:2px;color:var(--primary)">📌 自「无订单行号」合并主线拆出</div>';
    h+='本行 '+fmt(from.qty,1)+' kg 在 '+escapeHtml(from.dropDate)+' 补上了船样「订单号」；此前与同销售单其他行合并显示在无订单号主线（当时合计约 '+fmt(from.fromQty,1)+' kg）。不是新增匹配量。';
    h+='</div>';
  }
  return h;
}
function buildShipDbRematchBannerHtml(track){
  var link=track&&track._rematchLink;
  if(!link) return '';
  var h='';
  if(link.role==='predecessor'){
    h+='<div style="margin:0 0 10px;padding:10px 12px;border-radius:8px;border:1px solid var(--warning);background:var(--warning-bg);color:var(--warning);font-size:12px;line-height:1.65">';
    h+='<div style="font-weight:700;margin-bottom:2px">⚠️ 已释放并接替到新主线（勿当成两笔各 '+fmt(link.qty,1)+' kg）</div>';
    h+='本主线于 '+escapeHtml(link.releaseDate)+' 判定释放重匹配后，同销售单已转译为：订单号 '+escapeHtml(link.toOrderNo)+' / 批号 '+escapeHtml(link.toBatch)+'（自 '+escapeHtml(link.resumeDate)+' 起）。下面明细是释放前过程，接替后请看后续主线。';
    h+='</div>';
  }else if(link.role==='successor'){
    h+='<div style="margin:0 0 10px;padding:10px 12px;border-radius:8px;border:1px solid var(--primary);background:var(--primary-bg);color:var(--primary);font-size:12px;line-height:1.65">';
    h+='<div style="font-weight:700;margin-bottom:2px">↩️ 接替自前序匹配主线</div>';
    h+='由订单号 '+escapeHtml(link.fromOrderNo)+' / 批号 '+escapeHtml(link.fromBatch)+' 在 '+escapeHtml(link.releaseDate)+' 释放重匹配转入；数量仍是同一笔 '+fmt(link.qty,1)+' kg，不是新增销售量。';
    h+='</div>';
  }
  return h;
}
function shipDbUnifiedEventColor(ev){
  var key=String((ev&&ev.key)||'');
  var lane=String((ev&&ev.lane)||'');
  var label=String((ev&&ev.label)||'');
  if(key==='order_create'||lane==='sales') return 'var(--accent,#06B6D4)';
  if(key.indexOf('dn_created')===0||label.indexOf('交货单创建')>=0) return 'var(--success)';
  if(label.indexOf('已通知发货')>=0||key.indexOf('notified')>=0) return '#06B6D4';
  if(key==='sap_inbound'||key==='shipped'||key.indexOf('dn_gi')===0||key==='primary_finished_wait_ship'||label.indexOf('发货过账')>=0||label==='已发货') return 'var(--success)';
  if(key==='released') return 'var(--purple,#a78bfa)';
  if(key==='occupy_finished'||key==='occupy_stock'||key.indexOf('match_')===0||lane==='match') return 'var(--primary)';
  if(key==='occupy_blend_plan'||key==='blend'||key==='blend_start'||key==='blend_finish'||lane==='production') return 'var(--warning)';
  return 'var(--text-dim)';
}
function shipDbMatchLaneFamily(stageOrLabel){
  var t=String(stageOrLabel||'');
  // 「待发货 / 已通知发货」都含「发货」字样，绝不能当成已发货过账
  if(t.indexOf('待发货')>=0 || t.indexOf('待发')>=0){
    if(t.indexOf('拼混')>=0) return 'blend_occupy';
    if(t.indexOf('二次')>=0) return 'secondary';
    return 'stock_occupy';
  }
  if(t.indexOf('已通知发货')>=0 || t.indexOf('通知发货')>=0) return 'notified';
  if(t.indexOf('已发货')>=0 || t.indexOf('发货过账')>=0 || t==='发货') return 'ship';
  if(t.indexOf('释放')>=0) return 'release';
  if(t.indexOf('拼混')>=0) return 'blend_occupy';
  if(t.indexOf('二次')>=0) return 'secondary';
  if(t.indexOf('成品')>=0 || t.indexOf('占用')>=0 || t.indexOf('匹配')>=0) return 'stock_occupy';
  return 'other';
}
function isShipDbSyntheticBaselineSnap(snap){
  // 销售订单基准补的伪段落（订单创建/交货闭环），不是船样日快照
  if(!snap) return false;
  if(Number(snap.from_sales_baseline)===1) return true;
  var tags=snap.event_tags||[];
  if(tags.indexOf('销售订单基准')>=0) return true;
  var stage=String(snap.business_stage||snap.stage_name||'');
  if(stage==='销售订单创建') return true;
  return false;
}
function collectShipDbUnifiedTrackEvents(track){
  // 总览轴刻意精简：销售1点 + 生产关键点 + 匹配阶段跃迁；占用/二次/同日重复细节留给下方快照
  var events=[];
  var seen={};
  function pushEv(ev){
    if(!ev||!ev.date) return;
    var date=String(ev.date).trim().slice(0,10);
    if(!date) return;
    var key=String(ev.key||'');
    var dedupe=date+'|'+key;
    if(seen[dedupe]) return;
    seen[dedupe]=true;
    events.push({
      key:key||'node',
      label:ev.label||'-',
      date:date,
      qty:ev.qty!=null && Number(ev.qty)>0 ? Number(ev.qty) : null,
      detail:ev.detail||'',
      lane:ev.lane||'match'
    });
  }
  var link=track&&track.production_link ? ensureShipDbLifecycleOrderCreate(track.production_link, track) : null;
  var created=resolveShipDbOrderCreatedDate(track, link);
  if(created){
    pushEv({
      key:'order_create',
      label:'销售订单创建',
      date:created,
      qty:Number(track&&(track.sales_order_qty||track.unshipped_qty))||null,
      detail:'船样「订单创建日期」· 销售起点',
      lane:'sales'
    });
  }
  var lives=(link&&link.batch_lifecycles)||[];
  var life=lives[0]||null;
  var prodKeys={ sap_inbound:1, blend:1, blend_start:1, blend_finish:1 };
  if(life){
    (life.events||[]).forEach(function(ev){
      if(!ev||!prodKeys[ev.key]) return;
      pushEv({
        key:ev.key,
        label:ev.label,
        date:ev.date,
        qty:ev.qty,
        detail:ev.detail,
        lane:'production'
      });
    });
    (life.events||[]).forEach(function(ev){
      if(!ev||(ev.key!=='shipped'&&ev.key!=='released')) return;
      pushEv({
        key:ev.key,
        label:ev.label,
        date:ev.date,
        qty:ev.qty,
        detail:ev.detail,
        lane:'match'
      });
    });
  }else if(link&&link.summary){
    var production=(link.production||[])[0];
    if(production&&production.posting_date){
      pushEv({
        key:'sap_inbound',
        label:'产量入库',
        date:production.posting_date,
        qty:production.qty,
        detail:'CHANLIANG · 批号 '+(production.batch_no||'-'),
        lane:'production'
      });
    }
  }
  var merged=[];
  var cur=null;
  // 匹配快照/匹配跃迁只吃真实船样日状态；销售基准伪段落留给上方总览轴「销售订单创建」
  ((track&&track.snapshots)||[]).filter(function(snap){ return !isShipDbSyntheticBaselineSnap(snap); }).forEach(function(snap){
    if(!cur){
      cur={ start_date:snap.snapshot_date, end_date:snap.snapshot_date, snap:snap };
      merged.push(cur);
      return;
    }
    var prev=cur.snap;
    var same=(
      (snap.event_tags||[]).join(',')===(prev.event_tags||[]).join(',') &&
      snap.business_stage===prev.business_stage &&
      snap.blend_plan_reserved_qty===prev.blend_plan_reserved_qty &&
      snap.inventory_reserved_qty===prev.inventory_reserved_qty &&
      snap.second_reserved_qty===prev.second_reserved_qty &&
      snap.unshipped_qty===prev.unshipped_qty &&
      snap.first_match_second_unmatch_qty===prev.first_match_second_unmatch_qty
    );
    if(same){
      cur.end_date=snap.snapshot_date;
      cur.snap=snap;
    }else{
      cur={ start_date:snap.snapshot_date, end_date:snap.snapshot_date, snap:snap };
      merged.push(cur);
    }
  });
  var lastMatchFamily='';
  var matchDate=String((track&&track.match_date)||'').trim().slice(0,10);
  var firstMatchAdded=false;
  merged.forEach(function(item, idx){
    var snap=item.snap||{};
    var stage=String(snap.business_stage||snap.stage_name||'匹配');
    var family=shipDbMatchLaneFamily(stage);
    var tagText=(snap.event_tags||[]).join(',');
    var isMilestone=idx===0
      || family==='ship'
      || family==='notified'
      || family==='release'
      || (lastMatchFamily && family!==lastMatchFamily)
      || tagText.indexOf('释放')>=0
      || tagText.indexOf('已发货')>=0;
    if(!isMilestone) return;
    // 同一占用族只保留首次跃迁；持续到次日的同阶段不再打点
    if(family===lastMatchFamily && family!=='ship' && family!=='notified' && family!=='release' && family!=='other') return;
    var day=String(item.start_date||'').slice(0,10);
    var label=idx===0?('首次匹配 · '+stage):stage;
    if(family==='ship') label='已发货';
    if(family==='notified') label='已通知发货';
    if(family==='release') label='释放重匹配';
    if(family==='stock_occupy' && idx===0) label='首次匹配 · 成品待发货';
    else if(family==='stock_occupy' && label.indexOf('待发货')>=0) label='成品待发货';
    if(family==='secondary' && label.indexOf('待发')>=0) label='二次匹配-成品待发';
    var detailBits=[];
    if(idx===0 && matchDate && matchDate===day) detailBits.push('匹配日期 '+matchDate);
    if(tagText.indexOf('首次')>=0) detailBits.push('首次入快照');
    if(item.start_date!==item.end_date) detailBits.push('持续至 '+String(item.end_date).slice(5));
    detailBits.push('明细见下方匹配快照');
    pushEv({
      key: idx===0 ? 'match_first' : ('match_shift_'+idx),
      label:label,
      date:item.start_date,
      qty:snap.inventory_reserved_qty||snap.second_reserved_qty||snap.blend_plan_reserved_qty||snap.unshipped_qty,
      detail:detailBits.join(' · '),
      lane:'match'
    });
    firstMatchAdded=true;
    lastMatchFamily=family;
  });
  if(!firstMatchAdded && matchDate){
    pushEv({
      key:'match_first',
      label:'匹配入账',
      date:matchDate,
      detail:'船样「匹配日期」',
      lane:'match'
    });
  }
  // 交货单：优先本主线匹配行；没有则回退销售单级（匹配成功后下的交货单）
  var dnList=(track.delivery_timeline&&track.delivery_timeline.length)
    ? track.delivery_timeline
    : (track.delivery_timeline_sales_all||[]);
  dnList.forEach(function(ev, i){
    if(!ev||!ev.date) return;
    pushEv({
      key:String(ev.key||'dn')+'_'+i,
      label:ev.label||'交货单',
      date:ev.date,
      qty:ev.qty,
      detail:ev.detail||'',
      lane:ev.lane||'match'
    });
  });
  var rank={ order_create:5, sap_inbound:10, blend_start:18, blend:20, blend_finish:22, match_first:32, match_shift_1:36, dn_created:46, dn_gi:48, shipped:50, released:55 };
  events.sort(function(a,b){
    if(a.date!==b.date) return a.date<b.date?-1:1;
    function rankOf(ev){
      var k=String(ev.key||'');
      if(rank[k]!=null) return rank[k];
      if(k.indexOf('dn_created')===0) return 46;
      if(k.indexOf('dn_gi')===0) return 48;
      if(k.indexOf('match_shift_')===0) return 40;
      return 99;
    }
    return rankOf(a)-rankOf(b);
  });
  return { events:events, mergedSnaps:merged, link:link };
}
function buildShipDbUnifiedTrackAxisHtml(track){
  var packed=collectShipDbUnifiedTrackEvents(track||{});
  var events=packed.events||[];
  if(!events.length){
    return '<div style="margin:8px 0 12px;padding:10px;border:1px dashed var(--border);border-radius:8px;font-size:12px;color:var(--text-dim)">暂无统一时间轴节点（缺创建日、产量与匹配快照）。</div>';
  }
  var h='';
  h+='<div style="margin:4px 0 14px;padding:12px;border:1px solid var(--border);border-radius:10px;background:var(--bg-lighter)">';
  h+='<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;margin-bottom:8px">';
  h+='<div><div style="font-weight:700;font-size:13px">全程时间轴：销售创建 → 生产 → 匹配 → 交货</div>';
  h+='<div style="font-size:11px;color:var(--text-dim);margin-top:2px">总览只打关键节点；「待发货 / 已通知发货」≠ 已发货过账。交货单创建/过账来自交货单报表（匹配成功后销售下单）。</div></div>';
  h+='<div style="display:flex;gap:6px;flex-wrap:wrap;font-size:10px">';
  h+='<span style="padding:2px 8px;border-radius:999px;border:1px solid var(--border);color:var(--accent,#06B6D4)">销售</span>';
  h+='<span style="padding:2px 8px;border-radius:999px;border:1px solid var(--border);color:var(--warning)">生产</span>';
  h+='<span style="padding:2px 8px;border-radius:999px;border:1px solid var(--border);color:var(--primary)">匹配</span>';
  h+='<span style="padding:2px 8px;border-radius:999px;border:1px solid var(--border);color:var(--success)">交货</span>';
  h+='</div></div>';
  h+='<div style="display:flex;gap:0;overflow-x:auto;padding:10px 0 4px">';
  events.forEach(function(ev, eidx){
    var color=shipDbUnifiedEventColor(ev);
    h+='<div style="min-width:132px;max-width:170px;flex:1">';
    h+='<div style="display:flex;align-items:center;gap:0;margin-bottom:6px">';
    h+='<div style="width:12px;height:12px;border-radius:50%;background:'+color+';flex-shrink:0;box-shadow:0 0 0 3px rgba(255,255,255,0.04)"></div>';
    if(eidx<events.length-1){
      var days=shipDbDaysBetween(events[eidx+1].date, ev.date);
      h+='<div style="flex:1;height:2px;background:var(--border);position:relative">';
      if(days!=null){
        h+='<div style="position:absolute;top:-12px;left:50%;transform:translateX(-50%);font-size:10px;color:var(--text-dim);white-space:nowrap">'+days+'天</div>';
      }
      h+='</div>';
    }
    h+='</div>';
    h+='<div style="font-size:10px;color:var(--text-muted);margin-bottom:2px">'+(ev.lane==='sales'?'销售':(ev.lane==='production'?'生产':(String(ev.key||'').indexOf('dn_')===0||String(ev.label||'').indexOf('交货')>=0||String(ev.label||'').indexOf('过账')>=0?'交货':'匹配')))+'</div>';
    h+='<div style="font-size:11px;font-weight:600;color:'+color+'">'+escapeHtml(ev.label||'-')+'</div>';
    h+='<div style="font-size:12px;font-weight:700;margin:2px 0">'+escapeHtml(ev.date||'-')+'</div>';
    if(ev.qty!=null) h+='<div style="font-size:10px;color:var(--text-dim)">'+fmt(ev.qty,1)+' kg</div>';
    if(ev.detail) h+='<div style="font-size:10px;color:var(--text-muted);margin-top:2px">'+escapeHtml(ev.detail)+'</div>';
    h+='</div>';
  });
  h+='</div>';
  var first=events[0], last=events[events.length-1];
  var totalDays=shipDbDaysBetween(last.date, first.date);
  if(totalDays!=null){
    h+='<div style="font-size:11px;color:var(--text-dim);margin-top:8px">轴跨度 <strong style="color:var(--text)">'+totalDays+' 天</strong>（'+escapeHtml(first.label)+' → '+escapeHtml(last.label)+'）</div>';
  }
  h+='</div>';
  return h;
}
function buildShipDbTrackTimelineHtml(track, inlineMode){
  var h='';
  var keyMeta=parseShipDbOrderKey(track.order_key||'');
  var materialCode=String(track.old_material_no||track.material_no||keyMeta.materialNo||'-').trim()||'-';
  var rematchRole=track&&track._rematchLink?track._rematchLink.role:'';
  var focusMark=track&&track._timelineFocus;
  var panelBorder=rematchRole==='predecessor'?'var(--warning)':(rematchRole==='successor'?'var(--primary)':(focusMark?'var(--primary)':'var(--border)'));
  var panelBg=rematchRole==='predecessor'?'rgba(245,158,11,0.06)':(inlineMode?'var(--surface)':'transparent');
  h+='<div style="width:100%;max-width:100%;box-sizing:border-box;margin-bottom:10px;'+(inlineMode?'padding:12px;border:1px solid '+panelBorder+';border-left:4px solid '+panelBorder+';border-radius:8px;background:'+panelBg+';margin-top:8px':'border-top:1px dashed var(--border);padding-top:10px')+'">';
  h+='<div style="font-size:12px;font-weight:600;margin-bottom:2px" title="'+escapeHtml(formatShipDbOrderKeyTitle(track))+'">订单主线：'+escapeHtml(formatShipDbOrderKeyLabel(track));
  if(rematchRole==='predecessor') h+=' <span class="badge" style="background:var(--warning-bg);color:var(--warning);margin-left:6px">已释放·前序</span>';
  if(rematchRole==='successor') h+=' <span class="badge" style="background:var(--primary-bg);color:var(--primary);margin-left:6px">接替·现行</span>';
  h+='</div>';
  if(!keyMeta.isStableKey||!keyMeta.orderNo){
    h+='<div style="font-size:10px;color:var(--text-muted);margin-bottom:4px">船样「订单号」为空（匹配/占用侧单号，不是销售单号）。销售单号仍有；无此号时按「销售单+物料」合并多行。</div>';
  }
  h+='<div style="font-size:11px;color:var(--text-muted);margin-bottom:8px">销售单号 '+escapeHtml(keyMeta.salesDocumentNo||track.sales_document_no||'-')+' | 船样订单号 '+escapeHtml(keyMeta.orderNo||'空')+' | 售达方 '+escapeHtml(keyMeta.soldToParty||track.sold_to_party||'-')+' | 旧物料号 '+escapeHtml(materialCode)+' | 批号 '+escapeHtml(keyMeta.batchNo||'空')+' | 批次号 '+escapeHtml(keyMeta.lotNo||'空')+'</div>';
  h+=buildShipDbRematchBannerHtml(track);
  h+=buildShipDbOrderNoSplitBannerHtml(track);
  h+=buildShipDbUnifiedTrackAxisHtml(track);
  if(track.disappearance_verification || isShipDbStageConfirmable(track.stage_name, track) || getShipDbStageConfirm(track)){
    var verify=track.disappearance_verification||null;
    h+='<div style="margin-bottom:10px;background:var(--bg-lighter);border:1px solid var(--border);border-radius:8px;padding:10px;font-size:12px">';
    if(verify){
      h+='<div style="font-weight:700;margin-bottom:6px">消失订单出处：'+escapeHtml(verify.verdict||'-')+'</div>';
      h+='<div style="color:var(--text-dim);line-height:1.6;margin-bottom:8px">';
      if(verify.disposition||verify.auto_stage){
        h+='自动判定：'+escapeHtml(verify.auto_stage||'-')+'（'+escapeHtml(verify.disposition||'-')+'）';
        if(verify.match_mode) h+=' · 匹配方式 '+escapeHtml(verify.match_mode);
        h+='<br>';
      }
      h+='销售订单文件：'+escapeHtml(verify.sales_file_name||'-')+'，命中 '+escapeHtml(String(verify.sales_match_count||0))+' 行';
      if(verify.sales_order_lines&&verify.sales_order_lines.length) h+='，订单行 '+escapeHtml(verify.sales_order_lines.join(' / '));
      if(verify.inferred_sales_lines&&verify.inferred_sales_lines.length) h+='，推断订单行 '+escapeHtml(verify.inferred_sales_lines.join(' / '));
      h+='<br>交货单文件：'+escapeHtml(verify.delivery_file_name||'-')+'，命中 '+escapeHtml(String(verify.delivery_match_count||0))+' 行';
      if(verify.shipped_file_name){
        h+='<br>已发货视图：'+escapeHtml(verify.shipped_file_name||'-');
        if(verify.shipped_snapshot_date) h+='（快照 '+escapeHtml(verify.shipped_snapshot_date)+'）';
        h+='，命中 '+escapeHtml(String(verify.export_match_count||0))+' 行';
        if(verify.export_posted_qty) h+='，过账 '+escapeHtml(String(verify.export_posted_qty))+' kg';
      }
      if(verify.dual_verdict) h+='<br>双重验证：'+escapeHtml(verify.dual_verdict);
      if(verify.delivery_nos&&verify.delivery_nos.length) h+='，发货单 '+escapeHtml(verify.delivery_nos.join(' / '));
      if(verify.matched_batch&&verify.matched_batch.length) h+='，批号 '+escapeHtml(verify.matched_batch.join(' / '));
      if(verify.matched_lot&&verify.matched_lot.length) h+='，批次 '+escapeHtml(verify.matched_lot.join(' / '));
      if(verify.other_sales_lines_in_same_doc&&verify.other_sales_lines_in_same_doc.length){
        h+='<br><br><div style="margin-top:4px;font-weight:500">同一销售单号下的其他订单行：</div>';
        h+='<div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:6px">';
        verify.other_sales_lines_in_same_doc.forEach(function(lineInfo){
          var isHighLikely = lineInfo.high_likelihood;
          var badgeColor = isHighLikely ? 'var(--warning)' : 'var(--text-dim)';
          var bgColor = isHighLikely ? 'var(--warning-bg)' : 'transparent';
          var badgeStyle = 'display:inline-block;padding:2px 8px;border-radius:4px;border:1px solid '+badgeColor+';background:'+bgColor+';color:'+badgeColor+';font-size:11px;';
          h+='<span style="'+badgeStyle+'">';
          h+='订单行 '+escapeHtml(lineInfo.sales_line);
          if(lineInfo.old_material_no) h+=' | '+escapeHtml(lineInfo.old_material_no);
          else if(lineInfo.material_no) h+=' | '+escapeHtml(lineInfo.material_no);
          if(lineInfo.shipped_qty) h+=' | 已发 '+escapeHtml(String(lineInfo.shipped_qty));
          if(isHighLikely) h+=' | ⚠️ 高度可疑';
          h+='</span>';
        });
        h+='</div>';
      }
      h+='</div>';
    }
    h+=buildShipDbStageConfirmControlsHtml(track, { compact:false });
    h+='</div>';
  }

  var processKey=String(track.order_key||'');
  var processOpen=!!(shipDbState.timelineProcessExpanded||{})[processKey];
  var mergedSnaps = (collectShipDbUnifiedTrackEvents(track).mergedSnaps)||[];
  var hasMatchSnaps=mergedSnaps.length>0;
  var hasProdLink=shipDbTrackHasMeaningfulProduction(track);
  var hasProcess=hasMatchSnaps||hasProdLink;
  var processBorder=hasMatchSnaps?'var(--primary)':(hasProdLink?'var(--warning)':'var(--border)');
  var processBg=hasMatchSnaps?'rgba(59,130,246,0.12)':(hasProdLink?'rgba(245,158,11,0.10)':'var(--bg-lighter)');
  var processFg=hasMatchSnaps?'var(--primary)':(hasProdLink?'var(--warning)':'var(--text-muted)');
  var processLabelBits=[];
  if(hasMatchSnaps) processLabelBits.push(mergedSnaps.length+' 段匹配快照');
  else processLabelBits.push('无匹配快照');
  if(hasProdLink) processLabelBits.push('有生产对照');
  h+='<div style="margin-top:8px;border:1px '+(hasProcess?'solid':'dashed')+' '+processBorder+';border-radius:8px;overflow:hidden'+(hasMatchSnaps?';box-shadow:0 0 0 1px rgba(59,130,246,0.25)':'')+'">';
  h+='<button type="button" onclick="toggleShipDbTrackProcess(\''+encodeURIComponent(processKey)+'\')" style="width:100%;text-align:left;padding:8px 12px;background:'+processBg+';border:0;color:inherit;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:10px">';
  h+='<span style="font-size:12px;font-weight:600;color:'+processFg+';display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap">';
  if(hasMatchSnaps){
    h+='<span style="padding:1px 7px;border-radius:999px;background:var(--primary);color:#fff;font-size:10px;font-weight:700">有匹配</span>';
  }else if(hasProdLink){
    h+='<span style="padding:1px 7px;border-radius:999px;background:var(--warning);color:#111;font-size:10px;font-weight:700">仅生产</span>';
  }else{
    h+='<span style="padding:1px 7px;border-radius:999px;border:1px solid var(--border);color:var(--text-muted);font-size:10px;font-weight:600">空</span>';
  }
  h+='过程信息（'+escapeHtml(processLabelBits.join(' · '))+'）';
  h+='</span>';
  h+='<span style="font-size:11px;color:'+(hasProcess?processFg:'var(--text-muted)')+';white-space:nowrap">'+(processOpen?'收起 ▲':(hasProcess?'展开查看 ▼':'暂无匹配过程'))+'</span>';
  h+='</button>';
  if(processOpen){
    h+='<div style="padding:10px 12px">';
    h+='<div style="font-size:11px;color:var(--text-dim);margin-bottom:8px">仅船样日快照过程；完整「创建→生产→匹配→交货」见上方总览轴。</div>';
    if(mergedSnaps.length){
      h+='<div style="display:flex;gap:0;overflow-x:auto;padding-bottom:12px;padding-top:16px">';
      mergedSnaps.forEach(function(item, idx){
        var snap=item.snap;
        var isFirst = (idx === 0);
        var isLast = (idx === mergedSnaps.length - 1);
        var statusColor = 'var(--success)';
        var limit = Number(snap.shipping_cycle_limit_days)||30;
        var days = Number(snap.cycle_days)||0;
        if(Number(snap.is_cycle_overdue)) {
           statusColor = 'var(--danger)';
        } else if(days >= limit * 0.7) {
           statusColor = 'var(--warning)';
        }
        var dateStr = item.start_date;
        if(item.start_date !== item.end_date) {
           dateStr = item.start_date.substring(5) + ' ~ ' + item.end_date.substring(5);
        }
        h+='<div style="position:relative;width:260px;flex-shrink:0;display:flex;flex-direction:column;align-items:center;margin-right:16px;">';
        h+='<div style="position:relative;width:100%;height:30px;margin-bottom:10px;">';
        if(!isFirst) {
          h+='<div style="position:absolute;left:0;right:50%;top:13px;height:4px;background:'+statusColor+'"></div>';
        }
        if(!isLast) {
          h+='<div style="position:absolute;left:50%;right:-16px;top:13px;height:4px;background:'+statusColor+'"></div>';
        }
        h+='<div style="position:absolute;left:50%;top:8px;transform:translateX(-50%);width:14px;height:14px;border-radius:50%;background:'+statusColor+';border:2px solid var(--surface);z-index:2"></div>';
        h+='<div style="position:absolute;top:-12px;left:50%;transform:translateX(-50%);font-size:11px;font-weight:700;color:var(--text);white-space:nowrap;">'+escapeHtml(dateStr)+'</div>';
        h+='</div>';
        var tags=(snap.event_tags||[]).map(function(tag){
          var color='var(--text-dim)', bg='var(--bg-lighter)';
          if(tag.indexOf('发货')>=0){ color='var(--danger)'; bg='var(--danger-bg)'; }
          else if(tag.indexOf('释放')>=0){ color='var(--warning)'; bg='var(--warning-bg)'; }
          else if(tag.indexOf('拆到船样订单号')>=0 || tag.indexOf('拆到订单行')>=0 || tag.indexOf('拆出')>=0){ color='var(--primary)'; bg='rgba(59,130,246,0.12)'; }
          else if(tag.indexOf('二次')>=0 || tag.indexOf('成品')>=0){ color='var(--purple)'; bg='var(--purple-bg)'; }
          else if(tag.indexOf('成品库')>=0){ color='var(--success)'; bg='var(--success-bg)'; }
          return '<span class="badge" style="background:'+bg+';color:'+color+'">'+escapeHtml(tag)+'</span>';
        }).join(' ');
        h+='<div style="width:100%;border:1px solid var(--border);border-radius:8px;padding:10px;background:var(--surface)">';
        h+='<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px"><strong style="color:'+statusColor+'">'+escapeHtml(snap.business_stage||snap.stage_name||'-')+'</strong>'+(tags?('<div style="display:flex;gap:6px;flex-wrap:wrap">'+tags+'</div>'):'')+'</div>';
        h+='<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:12px">';
        h+='<div><span style="color:var(--text-dim)">拼混占用</span><br><strong>'+fmt(snap.blend_plan_reserved_qty,1)+' kg</strong></div>';
        h+='<div><span style="color:var(--text-dim)">成品库占用</span><br><strong>'+fmt(snap.inventory_reserved_qty,1)+' kg</strong></div>';
        h+='<div><span style="color:var(--text-dim)">二次占用</span><br><strong>'+fmt(snap.second_reserved_qty,1)+' kg</strong></div>';
        h+='<div><span style="color:var(--text-dim)">未发货</span><br><strong>'+fmt(snap.unshipped_qty,1)+' kg</strong></div>';
        h+='<div><span style="color:var(--text-dim)" title="一次匹配到成品则等发货即可；一次匹配到拼混计划则拼混后再二次匹配">一次匹配待跟进</span><br><strong>'+fmt(snap.first_match_second_unmatch_qty,1)+' kg</strong></div>';
        h+='<div><span style="color:var(--text-dim)">周期</span><br><strong style="color:'+statusColor+'">'+(snap.cycle_days==null?'-':(snap.cycle_days+' 天 / '+snap.shipping_channel_type+' '+snap.shipping_cycle_limit_days+'天'))+'</strong></div>';
        h+='</div>';
        var splitNote=track&&track._orderNoSplit;
        if(splitNote && String(snap.snapshot_date||'').slice(0,10)===String(splitNote.dropDate||'')){
          h+='<div style="margin-top:8px;padding:6px 8px;border-radius:6px;background:rgba(59,130,246,0.08);border:1px solid rgba(59,130,246,0.25);font-size:11px;color:var(--text-dim);line-height:1.5">';
          h+='本段从 '+fmt(splitNote.fromQty,1)+' 降到 '+fmt(splitNote.toQty,1)+' kg：有 '+fmt(splitNote.movedQty,1)+' kg 已拆到带船样「订单号」的主线（见上方蓝条），不是发货/释放。';
          h+='</div>';
        }
        h+='</div>';
        h+='</div>';
      });
      h+='</div>';
    }else{
      var baselineOnly=Number(track.from_sales_baseline)===1 || ((track.snapshots||[]).length>0 && (track.snapshots||[]).every(isShipDbSyntheticBaselineSnap));
      if(baselineOnly){
        h+='<div style="font-size:12px;color:var(--text-dim);margin-bottom:8px">本单尚未进入船样日快照，故无匹配过程段。「销售订单创建」只在上方总览轴；发货闭环看交货单。</div>';
      }else{
        h+='<div style="font-size:12px;color:var(--text-dim);margin-bottom:8px">暂无匹配快照段落。</div>';
      }
    }
    if(hasProdLink){
      h+=buildShipDbProductionLinkHtml(track.production_link, track, { omitLifecycle:true });
    }else if(track.production_link && track.production_link.summary && track.production_link.summary.data_ready){
      h+='<div style="font-size:12px;color:var(--text-dim);margin-top:8px">已同步拼混/产量库，但本单尚未命中拼混单或产量记录（关联路径：无）。</div>';
    }
    h+='</div>';
  }
  h+='</div>';
  h+='</div>';
  return h;
}
function buildShipDbTimelineOrderGroupHtml(orderGroup, showDonut){
  var h='';
  var orderId=String(orderGroup.orderId||'');
  var status=String(orderGroup.fulfillmentStatus||'');
  var statusBg='var(--bg-lighter)';
  var statusFg='var(--text-dim)';
  if(status==='已发货'){statusBg='var(--success-bg)';statusFg='var(--success)';}
  else if(status==='部分发货'){statusBg='var(--warning-bg)';statusFg='var(--warning)';}
  var groupExpanded=shipDbState.timelineGroupsExpanded[orderId];
  if(groupExpanded==null) groupExpanded=true; // 销售单卡片默认展开摘要
  var groupStyle='width:100%;max-width:100%;box-sizing:border-box;border:1px solid var(--border);border-radius:10px;background:'+(showDonut?'var(--bg-lighter)':'var(--bg)')+';padding:12px;margin-bottom:'+(showDonut?'10px':'12px');
  h+='<div class="shipdb-timeline-group" style="'+groupStyle+'">';
  h+='<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:8px">';
  h+='<div>';
  h+='<div style="font-weight:700;font-size:13px">销售单 '+escapeHtml(orderId||'-');
  h+=' <span style="font-weight:normal;font-size:12px;color:var(--text-dim);margin-left:8px;">销售订单量 <strong style="color:var(--text)">'+fmt(orderGroup.totalSalesQty||0, 1)+' kg</strong></span>';
  h+=' <span class="badge" style="background:'+statusBg+';color:'+statusFg+';margin-left:8px">'+escapeHtml(status||'-')+'</span></div>';
  h+='<div style="font-size:11px;color:var(--text-dim);margin-top:2px">客户：'+escapeHtml(orderGroup.customerName||orderGroup.soldToParty||'-')+' | 匹配了 <strong style="color:var(--primary)">'+String(orderGroup.trackCount||0)+'</strong> 行'+(orderGroup.rematchPairCount?(' · 其中 '+String(orderGroup.rematchPairCount)+' 组释放接替'):'')+'</div>';
  h+='<div style="font-size:11px;color:var(--text-dim);margin-top:2px">产品：'+escapeHtml(orderGroup.materialSummary||'-')+'</div>';
  if(orderGroup.deliveryShippedQty>0 || (orderGroup.deliveryNos||[]).length){
    h+='<div style="font-size:11px;color:var(--text-dim);margin-top:2px">交货单已过账 <strong style="color:var(--success)">'+fmt(orderGroup.deliveryShippedQty||0,1)+' kg</strong>';
    if((orderGroup.deliveryNos||[]).length) h+=' · '+(orderGroup.deliveryNos||[]).slice(0,4).map(function(n){return escapeHtml(n);}).join(' / ');
    if(orderGroup.latestGiDate) h+=' · 最近过账 '+escapeHtml(orderGroup.latestGiDate);
    h+='</div>';
  }
  h+='</div>';
  h+='<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">';
  h+='<span class="badge" style="background:var(--success-bg);color:var(--success)">已发 '+fmt(orderGroup.shippedQty||0,1)+' kg</span>';
  h+='<span class="badge" style="background:var(--primary-bg);color:var(--primary)">船样未发货 '+fmt(orderGroup.latestUnshippedQty||0,1)+' kg</span>';
  h+='<button type="button" class="btn btn-sm" onclick="toggleShipDbTimelineGroup(\''+escapeHtml(orderId).replace(/'/g,"\\'")+'\')">'+(groupExpanded?'收起主线列表':'展开主线列表')+'</button>';
  h+='</div></div>';
  // 交货单创建/过账始终挂在销售单摘要层（匹配成功 → 销售下交货单）
  if((orderGroup.deliveryTimeline||[]).length){
    h+='<div style="margin:0 0 10px;padding:10px;border:1px dashed var(--success);border-radius:8px;background:rgba(16,185,129,0.06)">';
    h+='<div style="font-size:12px;font-weight:600;margin-bottom:6px;color:var(--success)">交货单节点（匹配成功后下单）</div>';
    h+='<div style="display:flex;flex-wrap:wrap;gap:8px">';
    (orderGroup.deliveryTimeline||[]).forEach(function(ev){
      h+='<span style="padding:4px 8px;border:1px solid var(--border);border-radius:6px;font-size:11px;background:var(--surface)">';
      h+='<strong style="color:var(--success)">'+escapeHtml(ev.label||'-')+'</strong> '+escapeHtml(ev.date||'-');
      if(ev.qty!=null) h+=' · '+fmt(ev.qty,1)+' kg';
      if(ev.detail) h+=' <span style="color:var(--text-dim)">'+escapeHtml(ev.detail)+'</span>';
      h+='</span>';
    });
    h+='</div></div>';
  }
  if(orderGroup.rematchPairCount){
    h+='<div style="margin:0 0 10px;padding:10px 12px;border-radius:8px;border:1px dashed var(--warning);background:rgba(245,158,11,0.08);color:var(--warning);font-size:12px;line-height:1.65">';
    h+='<strong>释放→重匹配接替</strong>：本销售单下「已释放·前序」与「接替·现行」是同一笔订单数量的前后转译，看板分两条主线展示过程；总销售数量按接替后一笔计，勿把两段 600kg 加成 1200kg。';
    h+='</div>';
  }
  if(showDonut){
    var donutId='shipDonut_'+String(orderGroup.orderId||'').replace(/[^a-zA-Z0-9_]/g,'_');
    var donutPayload=encodeURIComponent(JSON.stringify({
      total: Number(orderGroup.totalSalesQty)||0,
      shipped: Number(orderGroup.shippedQty)||0,
      matched: Number(orderGroup.matchedUnshippedQty)||0,
      notMatched: Number(orderGroup.notMatchedQty)||0
    }));
    h+='<div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:6px 0 10px">';
    h+='<div style="width:120px;height:120px;flex-shrink:0"><canvas id="'+donutId+'" data-ship-donut="'+donutPayload+'"></canvas></div>';
    h+='<div style="display:grid;grid-template-columns:repeat(2,minmax(120px,1fr));gap:6px 12px;font-size:12px;color:var(--text-dim)">';
    h+='<div>已发货：<strong style="color:var(--success)">'+fmt(orderGroup.shippedQty||0,1)+' kg</strong></div>';
    h+='<div>未发货已匹配：<strong style="color:var(--purple)">'+fmt(orderGroup.matchedUnshippedQty||0,1)+' kg</strong></div>';
    h+='<div>未匹配/未跟进：<strong style="color:var(--warning)">'+fmt(orderGroup.notMatchedQty||0,1)+' kg</strong></div>';
    h+='<div>未发货合计：<strong>'+fmt(orderGroup.latestUnshippedQty||0,1)+' kg</strong></div>';
    h+='</div></div>';
  }
  if(groupExpanded){
    var withMatchCount=(orderGroup.tracks||[]).filter(function(t){
      return ((collectShipDbUnifiedTrackEvents(t).mergedSnaps)||[]).length>0;
    }).length;
    h+='<div style="font-size:12px;font-weight:600;margin:4px 0 6px;color:var(--text)">匹配主线一览';
    if(withMatchCount>0){
      h+=' <span style="font-weight:600;color:var(--primary);margin-left:6px">'+withMatchCount+' 行有匹配过程</span>';
    }else{
      h+=' <span style="font-weight:500;color:var(--text-muted);margin-left:6px">暂无船样匹配过程</span>';
    }
    h+=' <span style="font-weight:500;color:var(--text-dim);font-size:11px">（有匹配的过程条会高亮）</span></div>';
    h+='<div style="display:flex;flex-direction:column;gap:6px;margin-bottom:8px">';
    (orderGroup.tracks||[]).forEach(function(track, tIdx){
      var meta=shipDbTrackMeta(track);
      var keyMeta=parseShipDbOrderKey(track.order_key||'');
      var key=String(track.order_key||'');
      var expanded=isShipDbTimelineTrackExpanded(key, orderGroup, track, !!showDonut);
      var latest=(track.snapshots||[])[(track.snapshots||[]).length-1]||{};
      var stage=String(latest.business_stage||latest.stage_name||track.stage_name||'-');
      var matchQty=shipDbResolveTrackMatchQty(latest)||shipDbResolveTrackMatchQty(track);
      var notice=Number(latest.delivery_notice_qty||0)||0;
      var orderNo=String(track.order_no||keyMeta.orderNo||meta.orderNo||'').trim();
      var lot=String(keyMeta.lotNo||'').trim();
      var batch=String(keyMeta.batchNo||'').trim();
      if(!batch && (meta.batchNos||[]).length) batch=String(meta.batchNos[0]||'').trim();
      var titleBits=[];
      if(orderNo) titleBits.push('订单号 '+orderNo);
      else titleBits.push('分配行 #'+String(tIdx+1));
      if(batch) titleBits.push('批号 '+batch);
      if(lot) titleBits.push('批次 '+lot);
      var encKey=encodeURIComponent(key);
      var trackMatchSnaps=((collectShipDbUnifiedTrackEvents(track).mergedSnaps)||[]).length;
      var trackHasMatch=trackMatchSnaps>0;
      var trackHasProd=shipDbTrackHasMeaningfulProduction(track);
      var rowBorder=trackHasMatch?'var(--primary)':(trackHasProd?'var(--warning)':'var(--border)');
      var rowBg=trackHasMatch?'rgba(59,130,246,0.08)':(trackHasProd?'rgba(245,158,11,0.06)':'var(--surface)');
      h+='<div style="border:1px solid '+rowBorder+';border-radius:8px;background:'+rowBg+';overflow:hidden">';
      h+='<button type="button" onclick="toggleShipDbTimelineTrack(\''+encKey+'\','+(expanded?'true':'false')+')" style="width:100%;text-align:left;padding:10px 12px;background:transparent;border:0;color:inherit;cursor:pointer;display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap">';
      h+='<div style="min-width:0">';
      h+='<div style="font-size:12px;font-weight:600;display:flex;align-items:center;gap:6px;flex-wrap:wrap">'+escapeHtml(titleBits.join(' / '));
      if(trackHasMatch){
        h+='<span style="padding:1px 7px;border-radius:999px;background:var(--primary);color:#fff;font-size:10px;font-weight:700">有匹配 · '+trackMatchSnaps+'段</span>';
      }else if(trackHasProd){
        h+='<span style="padding:1px 7px;border-radius:999px;background:var(--warning);color:#111;font-size:10px;font-weight:700">仅生产</span>';
      }else{
        h+='<span style="padding:1px 7px;border-radius:999px;border:1px solid var(--border);color:var(--text-muted);font-size:10px">无匹配过程</span>';
      }
      if(track._orderNoSplit){
        h+='<span style="padding:1px 7px;border-radius:999px;background:rgba(59,130,246,0.15);color:var(--primary);font-size:10px;font-weight:700" title="数量下降是拆到带船样订单号的主线，不是丢量">有拆分备注</span>';
      }else if(track._orderNoSplitFrom){
        h+='<span style="padding:1px 7px;border-radius:999px;background:rgba(59,130,246,0.12);color:var(--primary);font-size:10px;font-weight:600">自合并主线拆出</span>';
      }
      if(!orderNo){
        h+='<span style="padding:1px 7px;border-radius:999px;border:1px solid var(--border);color:var(--text-muted);font-size:10px" title="船样「订单号」为空=匹配侧单号未填；销售单号仍有">无船样订单号</span>';
      }
      h+='</div>';
      h+='<div style="font-size:11px;color:var(--text-dim);margin-top:2px">'+escapeHtml(stage);
      if(notice>0) h+=' · 通知发货 '+fmt(notice,1)+' kg';
      h+='</div></div>';
      h+='<div style="display:flex;gap:8px;align-items:center;flex-shrink:0">';
      h+='<span style="font-size:12px;font-weight:700" title="本主线匹配量">'+fmt(matchQty,1)+' kg</span>';
      h+='<span style="font-size:11px;color:var(--text-muted)">'+(expanded?'收起 ▲':'展开 ▼')+'</span>';
      h+='</div></button>';
      if(expanded){
        h+=buildShipDbTrackTimelineHtml(track, !!showDonut);
      }
      h+='</div>';
    });
    h+='</div>';
  }
  h+='</div>';
  return h;
}
function refreshShipDbTimelineSurfaces(){
  // 抽屉内点展开时，不能只刷整页，否则超期/销售单抽屉内容不变、像「点不动」
  var overlay=document.getElementById('drawerOverlay');
  var drawerOpen=overlay && overlay.classList.contains('open');
  if(drawerOpen){
    var titleEl=document.getElementById('drawerTitle');
    var titleText=titleEl?(titleEl.textContent||titleEl.innerText||''):'';
    if(titleText.indexOf('超周期')>=0 && shipDbState.overdueDrawer && shipDbState.overdueDrawer.itemIdx!=null && shipDbState.overdueDrawer.itemIdx>=0){
      renderShipDbOverdueDrawer();
      return;
    }
    if(titleText.indexOf('销售单')>=0 && shipDbState.salesOrderDrawer && shipDbState.salesOrderDrawer.salesIdx!=null && shipDbState.salesOrderDrawer.salesIdx>=0){
      showShipDbSalesOrderDrawer(shipDbState.salesOrderDrawer.salesIdx);
      return;
    }
    if((titleText.indexOf('客户')>=0 || titleText.indexOf('售达')>=0) && shipDbState.customerDrawer && shipDbState.customerDrawer.customerIdx!=null && shipDbState.customerDrawer.customerIdx>=0){
      if(typeof refreshShipDbCustomerOrderList==='function'){
        try{ refreshShipDbCustomerOrderList(); renderShipDbOrderDonutCharts(); return; }catch(e){}
      }
      renderShipDbCustomerBlockDrawer();
      return;
    }
    if(titleText.indexOf('产品')>=0 && shipDbState.productDrawer && shipDbState.productDrawer.productIdx!=null && shipDbState.productDrawer.productIdx>=0){
      if(typeof renderShipDbProductDrawer==='function'){
        try{ renderShipDbProductDrawer(); return; }catch(e){}
      }
    }
    // 无法识别抽屉类型时，优先按已有状态刷新
    if(shipDbState.overdueDrawer && shipDbState.overdueDrawer.itemIdx!=null && shipDbState.overdueDrawer.itemIdx>=0){
      renderShipDbOverdueDrawer();
      return;
    }
    if(shipDbState.salesOrderDrawer && shipDbState.salesOrderDrawer.salesIdx!=null && shipDbState.salesOrderDrawer.salesIdx>=0){
      showShipDbSalesOrderDrawer(shipDbState.salesOrderDrawer.salesIdx);
      return;
    }
  }
  rerenderShipSampleIfActive();
}
function isShipDbTimelineTrackExpanded(orderKey, orderGroup, track, showDonut){
  var key=String(orderKey||'');
  if(!key) return false;
  if(Object.prototype.hasOwnProperty.call(shipDbState.timelineExpandedTracks, key)){
    return !!shipDbState.timelineExpandedTracks[key];
  }
  // 默认折叠明细，避免一开就堆过程；仅焦点主线或单主线时展开总览轴
  var trackCount=Number((orderGroup&&orderGroup.trackCount)||((orderGroup&&orderGroup.tracks)||[]).length)||0;
  if(track && track._timelineFocus) return true;
  if(trackCount<=1) return true;
  return false;
}
function toggleShipDbTrackProcess(encKey){
  var key='';
  try{ key=decodeURIComponent(String(encKey||'')); }catch(e){ key=String(encKey||''); }
  if(!key) return;
  if(!shipDbState.timelineProcessExpanded) shipDbState.timelineProcessExpanded={};
  shipDbState.timelineProcessExpanded[key]=!shipDbState.timelineProcessExpanded[key];
  refreshShipDbTimelineSurfaces();
}
function toggleShipDbTimelineTrack(encKey, currentlyExpanded){
  var key='';
  try{ key=decodeURIComponent(String(encKey||'')); }catch(e){ key=String(encKey||''); }
  if(!key) return;
  var cur=currentlyExpanded===true || currentlyExpanded==='true' || currentlyExpanded===1 || currentlyExpanded==='1';
  shipDbState.timelineExpandedTracks[key]=!cur;
  refreshShipDbTimelineSurfaces();
}
function toggleShipDbTimelineGroup(orderId){
  var id=String(orderId||'');
  if(!id) return;
  var cur=shipDbState.timelineGroupsExpanded[id];
  if(cur==null) cur=true;
  shipDbState.timelineGroupsExpanded[id]=!cur;
  refreshShipDbTimelineSurfaces();
}
function shipDbResolveLineSalesQty(orderOrSnap){
  if(!orderOrSnap) return 0;
  var qty=Number(orderOrSnap.sales_order_qty||orderOrSnap.order_total_qty||0)||0;
  if(qty>0) return qty;
  var unshipped=Number(orderOrSnap.unshipped_qty)||0;
  var shipped=Number(orderOrSnap.posted_shipped_qty||orderOrSnap.shipped_qty)||0;
  return unshipped+shipped;
}
/** 主线展示/加总用的匹配量：优先已匹配未发货，其次各类占用，再回退未发货/订单量 */
function shipDbResolveTrackMatchQty(orderOrSnap){
  if(!orderOrSnap) return 0;
  var snap=orderOrSnap;
  if(!(Number(snap.matched_unshipped_qty)||0)
    && !(Number(snap.blend_plan_reserved_qty)||0)
    && !(Number(snap.inventory_reserved_qty)||0)
    && !(Number(snap.finished_unshipped_qty)||0)
    && !(Number(snap.unshipped_qty)||0)
    && orderOrSnap.snapshots && orderOrSnap.snapshots.length){
    snap=orderOrSnap.snapshots[orderOrSnap.snapshots.length-1]||{};
  }
  var matched=Number(snap.matched_unshipped_qty)||0;
  if(matched>0) return matched;
  var blend=Number(snap.blend_plan_reserved_qty)||0;
  if(blend>0) return blend;
  var stock=Number(snap.inventory_reserved_qty)||0;
  if(stock>0) return stock;
  var finished=Number(snap.finished_unshipped_qty)||0;
  if(finished>0) return finished;
  var firstGap=Number(snap.first_match_second_unmatch_qty)||0;
  if(firstGap>0) return firstGap;
  var unshipped=Number(snap.unshipped_qty)||0;
  if(unshipped>0) return unshipped;
  return shipDbResolveLineSalesQty(snap)||shipDbResolveLineSalesQty(orderOrSnap)||0;
}
function shipDbResolveSalesDocQty(ordersOrTracks){
  var maxQty=0;
  (ordersOrTracks||[]).forEach(function(item){
    var first=(item.snapshots||[])[0]||null;
    var last=(item.snapshots||[])[(item.snapshots||[]).length-1]||null;
    var qty=shipDbResolveLineSalesQty(item);
    if(!(qty>0) && first) qty=shipDbResolveLineSalesQty(first);
    if(!(qty>0) && last) qty=shipDbResolveLineSalesQty(last);
    if(qty>maxQty) maxQty=qty;
  });
  return round2(maxQty);
}
function buildShipDbSalesSummaryKpiHtml(opts){
  opts=opts||{};
  var cols=opts.cols||5;
  var h='<div style="display:grid;grid-template-columns:repeat('+cols+',minmax(0,1fr));gap:8px;margin-bottom:14px">';
  (opts.items||[]).forEach(function(item){
    if(!item) return;
    h+='<div style="background:var(--surface);padding:10px;border-radius:8px;text-align:center;border:1px solid var(--border)">';
    h+='<div style="font-size:10px;color:var(--text-dim)">'+escapeHtml(item.label||'')+'</div>';
    h+='<div style="font-weight:700;color:'+(item.color||'var(--text)')+'">'+item.value+'</div>';
    if(item.sub) h+='<div style="font-size:10px;color:var(--text-dim);margin-top:2px">'+item.sub+'</div>';
    h+='</div>';
  });
  h+='</div>';
  return h;
}
function getShipDbSalesDocDeliveryTimeline(salesDoc){
  var doc=String(salesDoc||'').trim();
  if(!doc) return [];
  var cache=shipDbState.drawerTimelineCache||{};
  var groups=cache[doc]||[];
  var best=[];
  groups.forEach(function(g){
    var dn=g.deliveryTimeline||[];
    if(dn.length>best.length) best=dn;
  });
  if(best.length) return best;
  Object.keys(cache).forEach(function(key){
    (cache[key]||[]).forEach(function(g){
      if(String(g.orderId||'')!==doc) return;
      var dn=g.deliveryTimeline||[];
      if(dn.length>best.length) best=dn;
    });
  });
  return best;
}
function groupShipDbTimelineOrders(tracks){
  var map={};
  annotateShipDbRematchTracks(tracks||[]);
  annotateShipDbOrderNoSplitTracks(tracks||[]);
  (tracks||[]).forEach(function(track){
    var orderId=String(track.sales_document_no||track.order_key||'').trim()||'未识别订单';
    if(!map[orderId]){
      map[orderId]={
        orderId:orderId,
        customerName:String(track.customer_masked||track.sold_to_party||'-').trim()||'-',
        soldToParty:String(track.sold_to_party||'-').trim()||'-',
        materialNames:{},
        tracks:[],
        trackCount:0,
        rematchPairCount:0,
        latestUnshippedQty:0,
        totalSalesQty:0,
        shippedQty:0,
        deliveryShippedQty:0,
        deliveryNos:[],
        deliveryTimeline:[],
        latestGiDate:'',
        matchedUnshippedQty:0,
        notMatchedQty:0,
        _salesQtyCandidates:[]
      };
    }
    var item=map[orderId];
    item.tracks.push(track);
    item.trackCount+=1;
    if(track.material_desc) item.materialNames[String(track.material_desc)]=1;
    var latest=(track.snapshots||[])[(track.snapshots||[]).length-1]||null;
    var first=(track.snapshots||[])[0]||null;
    var skipPredecessor=track._rematchLink&&track._rematchLink.role==='predecessor';
    var salesQty=shipDbResolveLineSalesQty(first)||shipDbResolveLineSalesQty(latest)||shipDbResolveLineSalesQty(track);
    if(salesQty>0) item._salesQtyCandidates.push(salesQty);
    if(latest && !skipPredecessor) item.latestUnshippedQty=round2(item.latestUnshippedQty+(Number(latest.unshipped_qty)||0));
    if(latest && !skipPredecessor){
      var shipped=Number(latest.posted_shipped_qty)||0;
      var unshipped=Number(latest.unshipped_qty)||0;
      // 已匹配量不要被 unshipped=0 夹成 0（拼混占用时常见）
      var matchedUnshipped=shipDbResolveTrackMatchQty(latest);
      var tags=(latest.event_tags||[]).join(',');
      if(tags.indexOf('判定已发货')>=0 || tags.indexOf('视为已发货')>=0 || String(latest.business_stage||latest.stage_name||'')==='已发货'){
        shipped=Math.max(shipped, salesQty>0?salesQty:(unshipped+shipped)||matchedUnshipped);
        unshipped=0;
        matchedUnshipped=0;
      }
      item.shippedQty=round2(item.shippedQty+shipped);
      item.matchedUnshippedQty=round2(item.matchedUnshippedQty+matchedUnshipped);
    }
    var dnQty=Number(track.baseline_delivery_qty)||0;
    if(dnQty>item.deliveryShippedQty) item.deliveryShippedQty=dnQty;
    var dns=track.baseline_delivery_nos||[];
    if(typeof dns==='string'){
      try{ dns=JSON.parse(dns); }catch(e){ dns=String(dns).split(','); }
    }
    (dns||[]).forEach(function(n){
      n=String(n||'').trim();
      if(n && item.deliveryNos.indexOf(n)<0) item.deliveryNos.push(n);
    });
    if(track.baseline_latest_gi_date && (!item.latestGiDate || String(track.baseline_latest_gi_date)>item.latestGiDate)){
      item.latestGiDate=String(track.baseline_latest_gi_date).slice(0,10);
    }
    var allDn=track.delivery_timeline_sales_all||track.delivery_timeline||[];
    if((allDn||[]).length > (item.deliveryTimeline||[]).length){
      item.deliveryTimeline=allDn;
    }
  });
  return Object.keys(map).map(function(key){
    var item=map[key];
    item.rematchPairCount=(item.tracks||[]).filter(function(track){
      return track._rematchLink&&track._rematchLink.role==='predecessor';
    }).length;
    item.materialSummary=formatShipDbList(Object.keys(item.materialNames), 3);
    var maxSales=0;
    (item._salesQtyCandidates||[]).forEach(function(q){ if(q>maxSales) maxSales=q; });
    item.totalSalesQty=round2(maxSales);
    delete item._salesQtyCandidates;
    if(item.deliveryShippedQty>item.shippedQty) item.shippedQty=round2(item.deliveryShippedQty);
    item.notMatchedQty=round2(Math.max(0, (Number(item.totalSalesQty)||0) - (Number(item.shippedQty)||0) - (Number(item.matchedUnshippedQty)||0)));
    item.fulfillmentStatus=(function(){
      var total=Number(item.totalSalesQty)||0;
      var shipped=Number(item.shippedQty)||0;
      if(total>0 && shipped>=total-1e-6) return '已发货';
      if(shipped>0) return '部分发货';
      return '未发货';
    })();
    item.tracks.sort(function(a,b){
      var am=shipDbTrackMeta(a), bm=shipDbTrackMeta(b);
      return String(am.firstDate||'').localeCompare(String(bm.firstDate||''))
        || String(a.order_key||'').localeCompare(String(b.order_key||''), 'zh-Hans-CN', { numeric:true });
    });
    return item;
  }).sort(function(a,b){
    return (b.trackCount-a.trackCount)
      || (b.latestUnshippedQty-a.latestUnshippedQty)
      || String(a.orderId||'').localeCompare(String(b.orderId||''), 'zh-Hans-CN', { numeric:true });
  });
}

function destroyShipDbOrderDonutCharts(){
  var all=window._shipDbOrderDonutCharts||{};
  Object.keys(all).forEach(function(key){
    try{ all[key].destroy(); }catch(e){}
    delete all[key];
  });
}

function renderShipDbOrderDonutCharts(){
  destroyShipDbOrderDonutCharts();
  if(typeof Chart==='undefined') return;
  var charts=window._shipDbOrderDonutCharts||(window._shipDbOrderDonutCharts={});
  var nodes=document.querySelectorAll('canvas[data-ship-donut]');
  Array.prototype.forEach.call(nodes, function(canvas){
    try{
      var payload=decodeURIComponent(canvas.getAttribute('data-ship-donut')||'');
      if(!payload) return;
      var data=JSON.parse(payload);
      var total=Number(data.total)||0;
      var shipped=Number(data.shipped)||0;
      var matched=Number(data.matched)||0;
      var notMatched=Number(data.notMatched)||0;
      if(total<=0) return;
      var bg=[
        resolveCssVarColor('var(--success)'),
        resolveCssVarColor('var(--purple)'),
        resolveCssVarColor('var(--warning)')
      ];
      charts[canvas.id]=new Chart(canvas,{
        type:'doughnut',
        data:{
          labels:['已发货','未发货已匹配','未匹配/未跟进'],
          datasets:[{data:[shipped,matched,notMatched],backgroundColor:bg,borderColor:resolveCssVarColor('var(--surface)'),borderWidth:2}]
        },
        options:{
          responsive:true,
          maintainAspectRatio:false,
          cutout:'62%',
          plugins:{
            legend:{display:false},
            tooltip:{callbacks:{label:function(ctx){var v=Number(ctx.raw||0);var pct=total>0?Math.round(v/total*1000)/10:0;return ctx.label+': '+fmt(v,1)+' kg ('+pct+'%)';}}}
          }
        }
      });
    }catch(e){}
  });
}
function getShipDbCycleOverdueMeta(order){
  var unshipped=Number(order.unshipped_qty)||0;
  if(unshipped<=0) return { overdue:false };
  var matchAge=order.match_age_days!=null ? Number(order.match_age_days) : null;
  if(matchAge==null || !isFinite(matchAge)) return { overdue:false };
  var limitDays=Number(order.shipping_cycle_limit_days)||0;
  var channelType=String(order.shipping_channel_type||'');
  if(!limitDays){
    channelType=channelType || ((String(order.distribution_channel_name||'').indexOf('外贸')>=0)?'外贸':'内贸');
    limitDays=channelType==='外贸' ? 45 : 30;
  }else if(!channelType){
    channelType=(String(order.distribution_channel_name||'').indexOf('外贸')>=0)?'外贸':'内贸';
  }
  var overdue=matchAge>limitDays;
  return {
    overdue:overdue,
    matchAgeDays:matchAge,
    limitDays:limitDays,
    channelType:channelType,
    daysOver:overdue ? Math.max(0, matchAge-limitDays) : 0
  };
}
function buildShipDbCustomerBlocks(orders){
  var map={};
  (orders||[]).forEach(function(order){
    var soldToParty=String(order.sold_to_party||'').trim()||'未识别客户';
    var customerName=getShipDbCustomerName(order);
    var key=soldToParty+'__'+customerName;
    if(!map[key]){
      map[key]={
        key:key,
        soldToParty:soldToParty,
        customerName:customerName,
        openQty:0,
        overdueOrders:0,
        orderMap:{}
      };
    }
    var item=map[key];
    item.openQty=round2(item.openQty+(Number(order.unshipped_qty)||0));
    var cycleMeta=getShipDbCycleOverdueMeta(order);
    if(cycleMeta.overdue) item.overdueOrders+=1;
    var orderId=String(order.sales_document_no||order.order_key||'').trim()||'未识别订单';
    if(!item.orderMap[orderId]){
      item.orderMap[orderId]={
        orderId:orderId,
        orderKeys:{},
        products:{},
        unshippedQty:0,
        salesOrderQty:0,
        currentStages:{},
        overdueKeyCount:0,
        overdueUnshippedQty:0,
        maxMatchAgeDays:null,
        overdueLimitDays:null,
        overdueChannelType:''
      };
    }
    var orderItem=item.orderMap[orderId];
    orderItem.orderKeys[String(order.order_key||'-')]=1;
    if(order.material_desc) orderItem.products[String(order.material_desc)]=1;
    orderItem.unshippedQty=round2(orderItem.unshippedQty+(Number(order.unshipped_qty)||0));
    var salesQty=Number(order.sales_order_qty)||0;
    if(salesQty<=0){
      salesQty=(Number(order.unshipped_qty)||0)+(Number(order.posted_shipped_qty)||0);
    }
    orderItem.salesOrderQty=round2(orderItem.salesOrderQty+salesQty);
    orderItem.currentStages[String(order.stage_name||'待匹配')]=1;
    if(cycleMeta.overdue){
      orderItem.overdueKeyCount+=1;
      orderItem.overdueUnshippedQty=round2(orderItem.overdueUnshippedQty+(Number(order.unshipped_qty)||0));
      if(orderItem.maxMatchAgeDays==null || cycleMeta.matchAgeDays>orderItem.maxMatchAgeDays){
        orderItem.maxMatchAgeDays=cycleMeta.matchAgeDays;
        orderItem.overdueLimitDays=cycleMeta.limitDays;
        orderItem.overdueChannelType=cycleMeta.channelType;
      }
    }
  });
  return Object.keys(map).map(function(key){
    var item=map[key];
    item.orders=Object.keys(item.orderMap).map(function(orderId){
      var orderItem=item.orderMap[orderId];
      var isOverdue=(orderItem.overdueKeyCount||0)>0;
      var maxMatchAgeDays=orderItem.maxMatchAgeDays;
      var overdueLimitDays=orderItem.overdueLimitDays;
      return {
        orderId:orderId,
        orderKeyCount:Object.keys(orderItem.orderKeys).length,
        productSummary:formatShipDbList(Object.keys(orderItem.products), 2),
        unshippedQty:orderItem.unshippedQty,
        salesOrderQty:orderItem.salesOrderQty,
        stageSummary:formatShipDbList(Object.keys(orderItem.currentStages), 2),
        isOverdue:isOverdue,
        overdueKeyCount:orderItem.overdueKeyCount||0,
        overdueUnshippedQty:orderItem.overdueUnshippedQty||0,
        maxMatchAgeDays:maxMatchAgeDays,
        overdueLimitDays:overdueLimitDays,
        overdueChannelType:orderItem.overdueChannelType||'',
        overdueDaysOver:isOverdue && maxMatchAgeDays!=null && overdueLimitDays ? Math.max(0, maxMatchAgeDays-overdueLimitDays) : 0
      };
    }).sort(function(a,b){
      return (Number(b.isOverdue)-Number(a.isOverdue))
        || (Number(b.maxMatchAgeDays)||0)-(Number(a.maxMatchAgeDays)||0)
        || (b.unshippedQty-a.unshippedQty)
        || (b.orderKeyCount-a.orderKeyCount)
        || String(a.orderId||'').localeCompare(String(b.orderId||''), 'zh-Hans-CN', { numeric:true });
    });
    item.orderCount=item.orders.length;
    item.overdueOrderCount=item.orders.filter(function(order){ return order.isOverdue; }).length;
    return item;
  }).sort(function(a,b){
    return (b.overdueOrderCount-a.overdueOrderCount)
      || (b.overdueOrders-a.overdueOrders)
      || (b.orderCount-a.orderCount)
      || (b.openQty-a.openQty)
      || String(a.customerName||'').localeCompare(String(b.customerName||''), 'zh-Hans-CN', { numeric:true });
  });
}
function focusShipDbTimelineForSalesDoc(orderId){
  var doc=String(orderId||'').trim();
  if(!doc) return;
  if(!shipDbState.openSections) shipDbState.openSections={};
  shipDbState.openSections.timeline=true;
  shipDbState.timelineKeyword=doc;
  shipDbState.timelineGroupsExpanded=shipDbState.timelineGroupsExpanded||{};
  shipDbState.timelineGroupsExpanded[doc]=true;
  try{ closeDrawer(); }catch(e){}
  var done=loadShipDbTimeline();
  var scrollToTimeline=function(){
    setTimeout(function(){
      var el=document.querySelector('section.ship-section[data-section="timeline"]')
        || document.querySelector('.shipdb-timeline-group');
      if(el && el.scrollIntoView){
        try{ el.scrollIntoView({ behavior:'smooth', block:'start' }); }
        catch(err){ el.scrollIntoView(true); }
      }
    }, 120);
  };
  if(done && typeof done.then==='function') done.then(scrollToTimeline).catch(scrollToTimeline);
  else scrollToTimeline();
}
function renderShipDbCustomerBlockDrawer(){
  var state=shipDbState.customerDrawer||{};
  var customers=window._shipDbCustomerBlocks||[];
  var customer=customers[state.customerIdx];
  if(!customer) return;
  var cache=shipDbState.drawerTimelineCache||{};
  var expandedOrderId=String(state.expandedOrderId||'');
  var expandedGroups=expandedOrderId && cache[expandedOrderId] ? cache[expandedOrderId] : [];
  var prevScroll=0;
  var drawerBody=document.getElementById('drawerBody');
  if(drawerBody){
    prevScroll=drawerBody.scrollTop||0;
  }
  var h='';
  var overdueOrders=customer.orders.filter(function(order){ return order.isOverdue; });
  var customerSalesQty=0;
  (customer.orders||[]).forEach(function(orderItem){
    customerSalesQty=round2(customerSalesQty+(Number(orderItem.salesOrderQty)||0));
  });
  h+=buildShipDbSalesSummaryKpiHtml({
    cols:5,
    items:[
      { label:'匹配了几行', value:String(customer.orderCount||0)+' 行', color:'var(--primary)' },
      { label:'销售订单量', value:fmt(customerSalesQty,1)+' kg' },
      { label:'未发货数量', value:fmt(customer.openQty,1)+' kg' },
      { label:'超期订单', value:String(overdueOrders.length), color:overdueOrders.length?'var(--danger)':'var(--text)' },
      { label:'超期主线', value:String(customer.overdueOrders||0), color:customer.overdueOrders?'var(--danger)':'var(--text)' }
    ]
  });
  h+='<div style="margin-bottom:10px;font-size:12px;color:var(--text-dim)">客户名称: '+escapeHtml(customer.customerName||'-')+' | 售达方: '+escapeHtml(customer.soldToParty||'-')+'</div>';
  if(overdueOrders.length){
    var alertOpen=!!state.overdueAlertOpen;
    h+='<div class="shipdb-overdue-alert'+(alertOpen?'':' collapsed')+'">';
    h+='<div class="shipdb-overdue-alert-toggle" onclick="toggleShipDbCustomerOverdueAlert()">';
    h+='<div style="font-weight:700;color:var(--danger);font-size:13px">'+overdueOrders.length+' 个订单已超周期（内贸 30 天 / 外贸 45 天）</div>';
    h+='<div style="font-size:11px;color:var(--text-dim);white-space:nowrap">'+(alertOpen?'收起明细 ▲':'展开明细 ▼')+'</div>';
    h+='</div>';
    if(!alertOpen){
      h+='<div style="padding:0 14px 10px;font-size:11px;color:var(--text-dim);line-height:1.6">明细已折叠，下方订单列表中已置顶高亮；点击展开可查看摘要。</div>';
    }
    h+='<div class="shipdb-overdue-alert-body">';
    overdueOrders.forEach(function(order){
      h+='<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;padding:6px 0;border-bottom:1px dashed rgba(239,68,68,0.25);font-size:12px;line-height:1.6">';
      h+='<div><strong style="color:var(--danger)">'+escapeHtml(order.orderId||'-')+'</strong>';
      if((order.overdueKeyCount||0)>1) h+='<span style="color:var(--text-dim);margin-left:6px">含 '+order.overdueKeyCount+' 条超期主线</span>';
      h+='<div style="color:var(--text-dim);margin-top:2px">'+escapeHtml(order.productSummary||'-')+' · '+escapeHtml(order.stageSummary||'-')+'</div></div>';
      h+='<div style="text-align:right;min-width:140px"><span style="display:inline-block;padding:2px 8px;border-radius:999px;background:var(--danger-bg);color:var(--danger);font-weight:600">超 '+order.overdueDaysOver+' 天</span>';
      h+='<div style="color:var(--text-dim);margin-top:2px">匹配 '+order.maxMatchAgeDays+' 天 · '+fmt(order.overdueUnshippedQty,1)+' kg</div></div>';
      h+='</div>';
    });
    h+='</div></div>';
  }
  h+='<div style="margin-bottom:8px;font-size:13px;font-weight:600;color:var(--text-dim)">订单列表（超期订单已置顶，可在下方直接展开全链路）</div>';
  h+='<div id="shipDbCustomerOrderListHost">';
  h+=buildShipDbCustomerOrderListHtml(customer, state, expandedOrderId, expandedGroups);
  h+='</div>';
  openDrawer('客户订单详情', h, { scrollTop: prevScroll });
  bindShipDbCustomerDrawerEvents();
  renderShipDbOrderDonutCharts();
  if(expandedOrderId){
    setTimeout(function(){
      var body=document.getElementById('drawerBody');
      if(!body) return;
      var panel=body.querySelector('.shipdb-order-expand');
      if(panel) panel.scrollIntoView({ block:'nearest', behavior:'smooth' });
    }, 0);
  }
}
function toggleShipDbCustomerOverdueAlert(){
  if(!shipDbState.customerDrawer) shipDbState.customerDrawer={};
  shipDbState.customerDrawer.overdueAlertOpen=!shipDbState.customerDrawer.overdueAlertOpen;
  renderShipDbCustomerBlockDrawer();
}
async function toggleShipDbCustomerOrderTimeline(orderId){
  var state=shipDbState.customerDrawer||{};
  var targetId=String(orderId||'').trim();
  if(!targetId) return;
  if(state.expandedOrderId===targetId){
    state.expandedOrderId='';
    state.loading=false;
    state.error='';
    renderShipDbCustomerBlockDrawer();
    return;
  }
  state.expandedOrderId=targetId;
  state.error='';
  var cache=shipDbState.drawerTimelineCache||(shipDbState.drawerTimelineCache={});
  if(cache[targetId]){
    state.loading=false;
    renderShipDbCustomerBlockDrawer();
    return;
  }
  if(isShipDbOfflineMode()){
    state.loading=false;
    state.error='离线导出版不支持实时订单全链路查询。';
    renderShipDbCustomerBlockDrawer();
    return;
  }
  state.loading=true;
  renderShipDbCustomerBlockDrawer();
  try{
    var url='/api/ship/timeline?snapshot_date='+encodeURIComponent(shipDbState.snapshotDate||'')+'&keyword='+encodeURIComponent(targetId);
    var data=await shipApiRequest(url);
    cache[targetId]=groupShipDbTimelineOrders(data.tracks||[]);
  }catch(e){
    state.error=e.message;
  }finally{
    state.loading=false;
    renderShipDbCustomerBlockDrawer();
  }
}
function showShipDbCustomerBlockDrawer(idx){
  shipDbState.customerDrawer.customerIdx=idx;
  shipDbState.customerDrawer.expandedOrderId='';
  shipDbState.customerDrawer.overdueAlertOpen=false;
  shipDbState.customerDrawer.orderFilter='all';
  shipDbState.customerDrawer.orderKeyword='';
  shipDbState.customerDrawer.orderColFilters={};
  shipDbState.customerDrawer.orderSortCol='default';
  shipDbState.customerDrawer.orderSortDir='desc';
  shipDbState.customerDrawer.loading=false;
  shipDbState.customerDrawer.error='';
  renderShipDbCustomerBlockDrawer();
}
function getShipDbOverdueTimelineCacheKey(item){
  return 'overdue:'+String((item&&item.order_key)||'');
}
function renderShipDbOverdueDrawer(){
  var state=shipDbState.overdueDrawer||{};
  var items=window._shipDbOverdueOrders||[];
  var item=items[state.itemIdx];
  if(!item) return;
  var fullOrder=(shipDbState.allOrders||[]).find(function(order){ return order.order_key===item.order_key; })||item;
  var cacheKey=getShipDbOverdueTimelineCacheKey(item);
  var expandedGroups=(shipDbState.drawerTimelineCache&&shipDbState.drawerTimelineCache[cacheKey])||[];
  var salesQty=Number(fullOrder.sales_order_qty)||0;
  var matchLines=1;
  if(expandedGroups.length){
    expandedGroups.forEach(function(g){
      if(Number(g.totalSalesQty)>salesQty) salesQty=Number(g.totalSalesQty)||0;
      matchLines=Math.max(matchLines, Number(g.trackCount)||0);
    });
  }
  if(!(salesQty>0)) salesQty=shipDbResolveLineSalesQty(fullOrder);
  var h='';
  h+=buildShipDbSalesSummaryKpiHtml({
    cols:4,
    items:[
      { label:'超周期天数', value:escapeHtml(String(item.match_age_days||0))+' 天', color:'var(--danger)' },
      { label:'销售订单量', value:fmt(salesQty,1)+' kg' },
      { label:'匹配了几行', value:String(matchLines)+' 行', color:'var(--primary)' },
      { label:'未发货数量', value:fmt(item.unshipped_qty,1)+' kg' }
    ]
  });
  h+='<div style="margin-bottom:12px;padding:12px;border:1px solid var(--border);border-radius:8px;background:var(--bg-lighter);font-size:12px;line-height:1.7">';
  h+='<div><span style="color:var(--text-dim)">订单主线</span> · <strong title="'+escapeHtml(formatShipDbOrderKeyTitle(fullOrder))+'">'+escapeHtml(formatShipDbOrderKeyLabel(fullOrder))+'</strong></div>';
  h+='<div><span style="color:var(--text-dim)">客户</span> · '+escapeHtml(item.customer_name||fullOrder.customer_masked||'-')+'</div>';
  h+='<div><span style="color:var(--text-dim)">产品</span> · '+escapeHtml(item.material_desc||fullOrder.material_desc||'-')+'</div>';
  h+='<div><span style="color:var(--text-dim)">当前阶段</span> · '+shipDbStageBadge(item.stage_name||fullOrder.stage_name||'待匹配')+'</div>';
  h+='<div><span style="color:var(--text-dim)">渠道规则</span> · '+escapeHtml(String(item.shipping_channel_type||'-'))+' / '+escapeHtml(String(item.shipping_cycle_limit_days||'-'))+' 天 · 匹配日 '+escapeHtml(item.match_date||'-')+'</div>';
  h+='</div>';
  h+='<div class="table-box" style="margin-bottom:0"><h3>订单全链路</h3>';
  if(state.loading){
    h+='<div class="alert-box" style="margin-bottom:0"><h4 style="color:var(--primary)">正在加载订单全链路...</h4><p style="font-size:12px;color:var(--text-dim)">会展示匹配、拼混、二次匹配和发货消失的全过程。</p></div>';
  }else if(state.error){
    h+='<div class="alert-box" style="margin-bottom:0"><h4 style="color:var(--danger)">订单全链路加载失败</h4><p style="font-size:12px;color:var(--text-dim)">'+escapeHtml(state.error)+'</p></div>';
  }else if(!expandedGroups.length){
    h+='<div class="alert-box" style="margin-bottom:0"><h4 style="color:var(--warning)">没有找到该订单的时间线</h4><p style="font-size:12px;color:var(--text-dim)">可尝试在页面下方「单订单全链条跟踪」输入销售单号 '+escapeHtml(String(item.sales_document_no||'-'))+' 再次查询。</p></div>';
  }else{
    expandedGroups.forEach(function(group){
      h+=buildShipDbTimelineOrderGroupHtml(group, true);
    });
  }
  h+='</div>';
  openDrawer('超周期订单详情', h);
  renderShipDbOrderDonutCharts();
}
async function showShipDbOverdueDrawer(idx){
  var items=window._shipDbOverdueOrders||[];
  var item=items[idx];
  if(!item) return;
  if(!shipDbState.overdueDrawer) shipDbState.overdueDrawer={ itemIdx:-1, loading:false, error:'' };
  shipDbState.overdueDrawer.itemIdx=idx;
  shipDbState.overdueDrawer.error='';
  var cacheKey=getShipDbOverdueTimelineCacheKey(item);
  var cache=shipDbState.drawerTimelineCache||(shipDbState.drawerTimelineCache={});
  if(cache[cacheKey]){
    shipDbState.overdueDrawer.loading=false;
    renderShipDbOverdueDrawer();
    return;
  }
  if(isShipDbOfflineMode()){
    shipDbState.overdueDrawer.loading=false;
    shipDbState.overdueDrawer.error='离线导出版不支持实时订单全链路查询。';
    renderShipDbOverdueDrawer();
    return;
  }
  shipDbState.overdueDrawer.loading=true;
  renderShipDbOverdueDrawer();
  try{
    var keyword=String(item.sales_document_no||item.order_key||'').trim();
    var url='/api/ship/timeline?snapshot_date='+encodeURIComponent(shipDbState.snapshotDate||'')+'&keyword='+encodeURIComponent(keyword);
    var data=await shipApiRequest(url);
    var salesDoc=String(item.sales_document_no||'').trim();
    var focusKey=String(item.order_key||'');
    var tracks=(data.tracks||[]).filter(function(track){
      if(salesDoc) return String(track.sales_document_no||'')===salesDoc;
      return String(track.order_key||'')===focusKey;
    });
    if(!tracks.length) tracks=data.tracks||[];
    tracks.forEach(function(track){
      var focused=String(track.order_key||'')===focusKey;
      track._timelineFocus=focused;
      if(focused) shipDbState.timelineExpandedTracks[String(track.order_key||'')]=true;
    });
    cache[cacheKey]=groupShipDbTimelineOrders(tracks);
  }catch(e){
    shipDbState.overdueDrawer.error=e.message;
  }finally{
    shipDbState.overdueDrawer.loading=false;
    renderShipDbOverdueDrawer();
  }
}
function setShipDbSnapshotDate(val){
  shipDbState.snapshotDate=String(val||'');
  shipDbState.stageFilter='all';
  shipDbState.routeFilter='all';
  shipDbState.delayFilter='all';
  shipDbState.categoryFilter='all';
  shipDbState.seriesFilter='all';
  shipDbState.keyword='';
  shipDbState.overdueChannelFilter='all';
  shipDbState.overdueStageFilter='all';
  shipDbState.overdueKeyword='';
  shipDbState.overdueColFilters={};
  shipDbState.overdueSortCol='match_age_days';
  shipDbState.overdueSortDir='desc';
  loadShipDbOrders();
}
function setShipDbCompareFrom(val){
  shipDbState.compareFrom=String(val||'');
  rerenderShipSampleIfActive();
}
function setShipDbCompareTo(val){
  shipDbState.compareTo=String(val||'');
  rerenderShipSampleIfActive();
}
function setShipDbStageFilter(val){
  shipDbState.stageFilter=val||'all';
  rerenderShipSampleIfActive();
}
function setShipDbRouteFilter(val){
  shipDbState.routeFilter=val||'all';
  rerenderShipSampleIfActive();
}
function setShipDbDelayFilter(val){
  shipDbState.delayFilter=val||'all';
  rerenderShipSampleIfActive();
}
function setShipDbCategoryFilter(val){
  shipDbState.categoryFilter=val||'all';
  shipDbState.seriesFilter='all';
  rerenderShipSampleIfActive();
}
function setShipDbSeriesFilter(val){
  shipDbState.seriesFilter=val||'all';
  rerenderShipSampleIfActive();
}
function setShipDbKeyword(val){
  shipDbState.keyword=val||'';
  rerenderShipSampleIfActive();
}
async function refreshShipDbView(){
  if(isShipDbOfflineMode()){
    rerenderShipSampleIfActive();
    return;
  }
  await loadShipDbSnapshots(true);
}
async function importShipDbSnapshot(){
  if(isShipDbOfflineMode()){
    alert('当前是导出离线版，不支持导入快照。');
    return;
  }
  if(shipDbState.importBusy) return;
  var file=String(shipDbState.importFile||'').trim();
  var snapshotDate=String(shipDbState.importDate||'').trim();
  if(!file || !snapshotDate){
    alert('请填写报表路径和快照日期');
    return;
  }
  shipDbState.importBusy=true;
  shipDbState.error='';
  rerenderShipSampleIfActive();
  try{
    var data=await shipApiRequest('/api/ship/import', {
      method:'POST',
      headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({ file:file, snapshot_date:snapshotDate })
    });
    shipDbState.snapshotDate=snapshotDate;
    shipDbState.compareTo=snapshotDate;
    alert('船样快照入库成功！\n快照日期：'+snapshotDate+'\n导入行数：'+((data.result&&data.result.row_count)||0)+' 行');
    await loadShipDbSnapshots(true);
  }catch(e){
    shipDbState.error=e.message;
    alert('船样快照入库失败: '+e.message);
  }finally{
    shipDbState.importBusy=false;
    rerenderShipSampleIfActive();
  }
}
function hasShipDbProductionSynced(){
  var meta=shipDbState.productionMeta||{};
  return (Number(meta.blend_count)||0)>0 || (Number(meta.production_count)||0)>0;
}
async function loadShipDbProductionMeta(){
  if(isShipDbOfflineMode()) return null;
  try{
    var data=await shipApiRequest('/api/ship/production-meta');
    shipDbState.productionMeta=data.meta||null;
    shipDbState.productionMetaError='';
    return shipDbState.productionMeta;
  }catch(e){
    shipDbState.productionMetaError=e.message||String(e);
    return null;
  }
}
async function ensureShipDbProductionData(){
  if(isShipDbOfflineMode()) return;
  await loadShipDbProductionMeta();
  if(hasShipDbProductionSynced()) return;
  if(shipDbState.productionAutoTried || shipDbState.productionImportBusy) return;
  shipDbState.productionAutoTried=true;
  shipDbState.productionImportBusy=true;
  rerenderShipSampleIfActive();
  try{
    var data=await shipApiRequest('/api/ship/import-production', {
      method:'POST',
      headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({})
    });
    shipDbState.productionMeta=(data.result&&data.result.meta)||shipDbState.productionMeta;
    shipDbState.productionMetaError='';
    if(!hasShipDbProductionSynced()){
      var imports=(data.result&&data.result.imports)||[];
      var errLine=imports.map(function(item){
        if(item.error) return item.source_type+': '+item.error;
        return item.source_type+': '+(item.row_count||0)+' 行';
      }).join('；');
      shipDbState.productionMetaError=errLine||'同步完成但未写入拼混/产量行';
    }
  }catch(e){
    shipDbState.productionMetaError=e.message||String(e);
  }finally{
    shipDbState.productionImportBusy=false;
  }
}
function getShipDbProductionSummary(order){
  var link=order&&order.production_link;
  return (link&&link.summary)||null;
}
function shipDbTrackHasMeaningfulProduction(trackOrOrder){
  // production_link 对象常在同步后就挂上，但「关联路径：无 / 全0」不算有生产对照
  if(!trackOrOrder||!trackOrOrder.production_link) return false;
  var link=trackOrOrder.production_link;
  var s=link.summary||{};
  if(s.has_blend_link||s.has_production_link) return true;
  if((Number(s.blend_tank_qty)||Number(s.blend_plan_qty)||0)>0) return true;
  if((Number(s.production_qty)||0)>0) return true;
  if((link.blends||[]).length>0) return true;
  if((link.production||[]).length>0) return true;
  if((link.batch_lifecycles||[]).length>0) return true;
  return false;
}
function isShipDbBlankOrderKey(orderKey){
  return !String(orderKey||'').split('|').some(function(part){ return String(part||'').trim(); });
}
function isShipDbIdentifiableOrder(order){
  if(!order) return false;
  if(String(order.sales_document_no||'').trim()) return true;
  if(String(order.order_no||'').trim()) return true;
  if(String(order.material_no||'').trim()) return true;
  if(String(order.old_material_no||'').trim()) return true;
  var meta=parseShipDbOrderKey(order.order_key||'');
  return !!(meta.salesDocumentNo||meta.orderNo||meta.materialNo);
}
function buildShipDbProductionMonitor(orders){
  var summary={
    dataReady:false,
    openOrders:0,
    blendLinked:0,
    productionLinked:0,
    primaryPending:0,
    waitingYield:0,
    planProdGapOrders:0,
    planProdGapQty:0,
    bottleneckOrders:[]
  };
  (orders||[]).forEach(function(order){
    // Excel 合计行会落成 ||||| + 巨大一次缺口，不能进车间卡点榜
    if(isShipDbBlankOrderKey(order.order_key) || !isShipDbIdentifiableOrder(order)) return;
    var stage=String(order.stage_name||'');
    if(stage==='快照消失待确认' || stage==='已发货' || stage==='释放重匹配' || stage==='已确认已发货' || stage==='已确认重新匹配') return;
    var unshipped=Number(order.unshipped_qty)||0;
    var firstGap=Number(order.first_match_second_unmatch_qty)||0;
    var isOpen=unshipped>0 || firstGap>0;
    if(!isOpen) return;
    summary.openOrders+=1;
    var s=getShipDbProductionSummary(order);
    if(s&&s.data_ready) summary.dataReady=true;
    if(s&&s.has_blend_link) summary.blendLinked+=1;
    if(s&&s.has_production_link) summary.productionLinked+=1;
    var isPrimary=stage==='一次匹配未完成' || firstGap>0;
    if(isPrimary) summary.primaryPending+=1;
    var planGap=s&&s.qty_gap_plan_vs_prod!=null ? Number(s.qty_gap_plan_vs_prod) : 0;
    if(planGap>1){
      summary.planProdGapOrders+=1;
      summary.planProdGapQty=round2(summary.planProdGapQty+planGap);
    }
    var waitingYield=!!(s&&s.has_blend_link && !s.has_production_link && (isPrimary || planGap>1));
    if(waitingYield) summary.waitingYield+=1;
    if(isPrimary || waitingYield || planGap>100){
      summary.bottleneckOrders.push({
        order_key:order.order_key,
        sales_document_no:order.sales_document_no,
        customer_name:getShipDbCustomerName(order),
        old_material_no:order.old_material_no||pickShipDbMaterialCode(order)||'',
        material_desc:order.material_desc,
        stage_name:stage||'待匹配',
        first_gap_qty:firstGap,
        blend_plan_qty:(s&&s.blend_plan_qty)||0,
        production_qty:(s&&s.production_qty)||0,
        plan_prod_gap:planGap,
        link_path:(s&&s.link_path)||'none',
        has_blend_link:!!(s&&s.has_blend_link),
        has_production_link:!!(s&&s.has_production_link)
      });
    }
  });
  summary.bottleneckOrders.sort(function(a,b){
    return (Number(b.first_gap_qty)||0)-(Number(a.first_gap_qty)||0)
      || (Number(b.plan_prod_gap)||0)-(Number(a.plan_prod_gap)||0)
      || String(a.order_key||'').localeCompare(String(b.order_key||''), 'zh-Hans-CN', { numeric:true });
  });
  summary.bottleneckOrders=summary.bottleneckOrders.slice(0,40);
  return summary;
}
function shipDbDaysBetween(later, earlier){
  if(!later || !earlier) return null;
  var a=new Date(String(earlier).slice(0,10)+'T00:00:00');
  var b=new Date(String(later).slice(0,10)+'T00:00:00');
  if(isNaN(a.getTime()) || isNaN(b.getTime())) return null;
  return Math.round((b-a)/86400000);
}
function buildShipDbSalesOrderList(orders){
  var snapshotDate=String(shipDbState.snapshotDate||'').trim()||formatIsoDate(new Date());
  var map={};
  (orders||[]).forEach(function(order){
    if(isShipDbBlankOrderKey(order.order_key) || !isShipDbIdentifiableOrder(order)) return;
    var stage=String(order.stage_name||'');
    // 释放重匹配 / 待确认仍不进销售单列表；已发货纳入（销售订单+交货单基准）
    if(stage==='快照消失待确认' || stage==='释放重匹配' || stage==='已确认重新匹配') return;
    var unshipped=Number(order.unshipped_qty)||0;
    var firstGap=Number(order.first_match_second_unmatch_qty)||0;
    var shippedQty=Number(order.posted_shipped_qty||order.shipped_qty)||0;
    var isClosed=!!order.baseline_closed
      || stage==='已发货'
      || stage==='已确认已发货'
      || (Number(order.from_sales_baseline)===1 && unshipped<=0 && shippedQty>0);
    if(!isClosed && !(unshipped>0 || firstGap>0)) return;
    var salesDoc=String(order.sales_document_no||'').trim();
    if(!salesDoc){
      var meta=parseShipDbOrderKey(order.order_key||'');
      salesDoc=String(meta.salesDocumentNo||'').trim();
    }
    if(!salesDoc) salesDoc=String(order.order_key||'未识别销售单');
    if(!map[salesDoc]){
      map[salesDoc]={
        salesDocumentNo:salesDoc,
        orderCreatedDate:'',
        firstSeenSnapshot:'',
        matchDate:'',
        customerName:getShipDbCustomerName(order),
        soldToParty:String(order.sold_to_party||'').trim(),
        channelName:'',
        channelType:'内贸',
        lineCount:0,
        salesOrderQty:0,
        openQty:0,
        shippedQty:0,
        matchedUnshippedQty:0,
        firstGapQty:0,
        blendTankQty:0,
        productionQty:0,
        hasBlendLink:false,
        hasProductionLink:false,
        isBottleneck:false,
        isRecent:false,
        isRecent30:false,
        isClosed:false,
        fromSalesBaseline:false,
        createdAgeDays:null,
        matchAgeDays:null,
        stages:{},
        channels:{},
        materials:{},
        _salesQtyCandidates:[],
        orders:[]
      };
    }
    var item=map[salesDoc];
    item.lineCount+=1;
    var lineSalesQty=shipDbResolveLineSalesQty(order);
    if(lineSalesQty>0) item._salesQtyCandidates.push(lineSalesQty);
    if(isClosed) item.isClosed=true;
    if(Number(order.from_sales_baseline)===1) item.fromSalesBaseline=true;
    item.openQty=round2(item.openQty+(isClosed?0:unshipped));
    item.shippedQty=round2(item.shippedQty+shippedQty);
    var matchedQty=Number(order.matched_unshipped_qty);
    if(!(matchedQty>0)) matchedQty=isClosed?0:unshipped;
    item.matchedUnshippedQty=round2(item.matchedUnshippedQty+matchedQty);
    item.firstGapQty=round2(item.firstGapQty+(isClosed?0:firstGap));
    var created=String(order.order_created_date||'').trim().slice(0,10);
    if(created && (!item.orderCreatedDate || created<item.orderCreatedDate)) item.orderCreatedDate=created;
    var firstSeen=String(order.first_seen_snapshot||'').trim().slice(0,10);
    if(firstSeen && (!item.firstSeenSnapshot || firstSeen<item.firstSeenSnapshot)) item.firstSeenSnapshot=firstSeen;
    var matchDate=String(order.match_date||'').trim().slice(0,10);
    if(matchDate && (!item.matchDate || matchDate<item.matchDate)) item.matchDate=matchDate;
    if(!item.customerName || item.customerName==='-') item.customerName=getShipDbCustomerName(order);
    if(!item.soldToParty) item.soldToParty=String(order.sold_to_party||'').trim();
    var channel=String(order.distribution_channel_name||'').trim()||'未分类';
    item.channels[channel]=(item.channels[channel]||0)+1;
    var mat=String(order.old_material_no||pickShipDbMaterialCode(order)||order.material_desc||'').trim();
    if(mat) item.materials[mat]=(item.materials[mat]||0)+1;
    item.stages[stage||(isClosed?'已发货':'待匹配')]=(item.stages[stage||(isClosed?'已发货':'待匹配')]||0)+1;
    var s=getShipDbProductionSummary(order);
    if(s){
      if(s.has_blend_link) item.hasBlendLink=true;
      if(s.has_production_link) item.hasProductionLink=true;
      item.blendTankQty=round2(item.blendTankQty+(Number(s.blend_tank_qty!=null?s.blend_tank_qty:s.blend_plan_qty)||0));
      item.productionQty=round2(item.productionQty+(Number(s.production_qty)||0));
      var planGap=s.qty_gap_plan_vs_prod!=null ? Number(s.qty_gap_plan_vs_prod) : 0;
      var waitingYield=!!(s.has_blend_link && !s.has_production_link && (firstGap>0 || planGap>1));
      if(!isClosed && (firstGap>0 || waitingYield || planGap>100)) item.isBottleneck=true;
    }else if(!isClosed && firstGap>0){
      item.isBottleneck=true;
    }
    item.orders.push(order);
  });
  return Object.keys(map).map(function(key){
    var item=map[key];
    if(item.openQty>0) item.isClosed=false;
    else if((item.shippedQty||0)>0 && (item.stages['已发货']||item.stages['已确认已发货'])) item.isClosed=true;
    var maxSales=0;
    (item._salesQtyCandidates||[]).forEach(function(q){ if(q>maxSales) maxSales=q; });
    if(!(maxSales>0)) maxSales=shipDbResolveSalesDocQty(item.orders||[]);
    item.salesOrderQty=round2(maxSales);
    delete item._salesQtyCandidates;
    var createdAge=shipDbDaysBetween(snapshotDate, item.orderCreatedDate);
    var seenAge=shipDbDaysBetween(snapshotDate, item.firstSeenSnapshot);
    item.createdAgeDays=createdAge!=null ? createdAge : seenAge;
    item.isRecent=!item.isClosed && item.createdAgeDays!=null && item.createdAgeDays<=7;
    item.isRecent30=!item.isClosed && item.createdAgeDays!=null && item.createdAgeDays<=30;
    item.matchAgeDays=shipDbDaysBetween(snapshotDate, item.matchDate);
    item.materialSummary=Object.keys(item.materials).slice(0,3).join(' / ')||'-';
    item.channelName=Object.keys(item.channels).sort(function(a,b){
      return (item.channels[b]||0)-(item.channels[a]||0) || a.localeCompare(b, 'zh-Hans-CN');
    })[0]||'未分类';
    item.channelType=String(item.channelName).indexOf('外贸')>=0?'外贸':'内贸';
    var bestStage='待匹配';
    var bestCount=-1;
    Object.keys(item.stages).forEach(function(stage){
      var count=item.stages[stage]||0;
      if(count>bestCount){ bestStage=stage; bestCount=count; }
    });
    if(item.isClosed) bestStage='已发货';
    // 部分发货：交货单/销售单已发数量 >0，但仍有未发完数量（如 3000kg 单发了 2000kg）
    item.isPartial=!item.isClosed && (Number(item.shippedQty)||0)>0 && (Number(item.openQty)||0)>0;
    if(item.isPartial){
      bestStage='部分发货';
      item.stages['部分发货']=(item.stages['部分发货']||0)+1;
    }
    item.primaryStage=bestStage;
    var otdMeta=shipDbComputeOtdMeta(item.orderCreatedDate||item.firstSeenSnapshot, snapshotDate, item.channelType, item.channelName, { shipped:!!item.isClosed });
    item.otdStatus=otdMeta.status;
    item.otdLabel=item.isClosed?'已发货':otdMeta.label;
    item.otdColor=item.isClosed?'var(--success)':otdMeta.color;
    item.otdAgeDays=otdMeta.ageDays;
    item.otdLimitDays=otdMeta.limitDays;
    item.otdOnTime=otdMeta.onTime;
    if(item.isClosed) item.attentionKey='shipped';
    else if(item.isPartial) item.attentionKey='partial';
    else if(item.isRecent && item.isBottleneck) item.attentionKey='recent_bottleneck';
    else if(item.isRecent) item.attentionKey='recent';
    else if(item.isBottleneck) item.attentionKey='bottleneck';
    else if(item.hasBlendLink || item.hasProductionLink) item.attentionKey='linked';
    else item.attentionKey='open';
    item.attentionLabel={
      shipped:'已发货',
      partial:'部分发货',
      recent_bottleneck:'近7日·卡点',
      recent:'近7日新单',
      bottleneck:'生产卡点',
      linked:'已挂接生产',
      open:'未闭环'
    }[item.attentionKey]||'未闭环';
    item.linkLabel=item.fromSalesBaseline && item.isClosed
      ? '销售/交货闭环'
      : (item.fromSalesBaseline && item.isPartial
        ? ('已发 '+fmt(item.shippedQty,1)+' / 未发 '+fmt(item.openQty,1))
        : (item.hasBlendLink?(item.hasProductionLink?'拼混+产量':'仅拼混'):(item.hasProductionLink?'仅产量':'未关联')));
    item.orders.sort(function(a,b){
      return (Number(b.first_match_second_unmatch_qty)||0)-(Number(a.first_match_second_unmatch_qty)||0)
        || (Number(b.unshipped_qty)||0)-(Number(a.unshipped_qty)||0)
        || String(a.order_key||'').localeCompare(String(b.order_key||''));
    });
    return item;
  }).sort(function(a,b){
    if(!!a.isClosed!==!!b.isClosed) return a.isClosed?1:-1;
    return String(b.orderCreatedDate||'').localeCompare(String(a.orderCreatedDate||''))
      || String(b.firstSeenSnapshot||'').localeCompare(String(a.firstSeenSnapshot||''))
      || (Number(b.firstGapQty)||0)-(Number(a.firstGapQty)||0)
      || String(a.salesDocumentNo||'').localeCompare(String(b.salesDocumentNo||''), 'zh-Hans-CN', { numeric:true });
  });
}
function summarizeShipDbSalesOrderOtd(salesOrders){
  var list=(salesOrders||[]).filter(function(item){ return !item.isClosed; });
  var withCreate=0;
  var inWindow=0;
  var overdue=0;
  var unknown=0;
  list.forEach(function(item){
    if(item.otdStatus==='otd_in_window'){ inWindow+=1; withCreate+=1; }
    else if(item.otdStatus==='otd_overdue'){ overdue+=1; withCreate+=1; }
    else unknown+=1;
  });
  var rated=inWindow+overdue;
  return {
    withCreate:withCreate,
    inWindow:inWindow,
    overdue:overdue,
    unknown:unknown,
    overallRate:rated>0 ? Math.round(inWindow/rated*1000)/10 : null
  };
}
function getShipDbSalesOrderFilterOptions(salesOrders){
  var stages={};
  var channels={};
  (salesOrders||[]).forEach(function(item){
    Object.keys(item.stages||{}).forEach(function(stage){ stages[stage]=1; });
    if(item.channelName) channels[item.channelName]=1;
  });
  return {
    stages:Object.keys(stages).sort(function(a,b){ return a.localeCompare(b, 'zh-Hans-CN'); }),
    channels:Object.keys(channels).sort(function(a,b){ return a.localeCompare(b, 'zh-Hans-CN'); })
  };
}
function compareShipDbSalesOrderValue(item, col){
  if(!item) return '';
  if(col==='lineCount' || col==='openQty' || col==='shippedQty' || col==='matchedUnshippedQty' || col==='firstGapQty' || col==='blendTankQty' || col==='productionQty' || col==='createdAgeDays' || col==='matchAgeDays' || col==='otdAgeDays' || col==='otdLimitDays' || col==='salesOrderQty'){
    return Number(item[col])||0;
  }
  if(col==='orderCreatedDate') return String(item.orderCreatedDate||item.firstSeenSnapshot||'');
  if(col==='primaryStage') return String(item.primaryStage||'待匹配');
  if(col==='channelName') return String(item.channelName||'未分类');
  if(col==='channelType') return String(item.channelType||'内贸');
  if(col==='otdLabel') return String(item.otdLabel||'');
  return String(item[col]==null?'':item[col]);
}
function getShipDbDisplaySalesOrdersEx(salesOrders, skipCol){
  var list=(salesOrders||[]).slice();
  var filter=String(shipDbState.salesOrderFilter||'all');
  if(filter==='all') list=list.filter(function(item){ return !item.isClosed; });
  else if(filter==='shipped') list=list.filter(function(item){ return !!item.isClosed; });
  else if(filter==='partial') list=list.filter(function(item){ return !item.isClosed && !!item.isPartial; });
  else if(filter==='baseline_all'){ /* 未闭环+已发货 */ }
  else if(filter==='recent') list=list.filter(function(item){ return !item.isClosed && item.isRecent; });
  else if(filter==='recent30') list=list.filter(function(item){ return !item.isClosed && item.isRecent30; });
  else if(filter==='bottleneck') list=list.filter(function(item){ return !item.isClosed && item.isBottleneck; });
  else if(filter==='otd_overdue') list=list.filter(function(item){ return !item.isClosed && item.otdStatus==='otd_overdue'; });
  var channelFilter=String(shipDbState.salesOrderChannelFilter||'all');
  if(channelFilter==='domestic' || channelFilter==='内贸') list=list.filter(function(item){ return item.channelType!=='外贸'; });
  else if(channelFilter==='foreign' || channelFilter==='外贸') list=list.filter(function(item){ return item.channelType==='外贸'; });
  else if(channelFilter!=='all') list=list.filter(function(item){ return String(item.channelName||'')===channelFilter; });
  var stageFilter=String(shipDbState.salesOrderStageFilter||'all');
  if(stageFilter!=='all'){
    list=list.filter(function(item){
      return !!(item.stages && item.stages[stageFilter]) || String(item.primaryStage||'')===stageFilter;
    });
  }
  var linkFilter=String(shipDbState.salesOrderLinkFilter||'all');
  if(linkFilter==='linked') list=list.filter(function(item){ return item.hasBlendLink || item.hasProductionLink; });
  else if(linkFilter==='unlinked') list=list.filter(function(item){ return !item.hasBlendLink && !item.hasProductionLink; });
  else if(linkFilter==='blend') list=list.filter(function(item){ return item.hasBlendLink; });
  else if(linkFilter==='prod') list=list.filter(function(item){ return item.hasProductionLink; });
  var kw=String(shipDbState.salesOrderKeyword||'').trim().toLowerCase();
  if(kw){
    list=list.filter(function(item){
      return [item.salesDocumentNo, item.customerName, item.soldToParty, item.materialSummary, item.primaryStage, item.attentionLabel, item.linkLabel, item.channelName].some(function(val){
        return String(val||'').toLowerCase().indexOf(kw)>=0;
      }) || (item.orders||[]).some(function(order){
        return [order.order_no, order.old_material_no, order.material_desc, order.order_key].some(function(val){
          return String(val||'').toLowerCase().indexOf(kw)>=0;
        });
      });
    });
  }
  var colFilters=shipDbState.salesOrderColFilters||{};
  list=list.filter(function(item){
    return Object.keys(colFilters).every(function(col){
      if(skipCol && col===skipCol) return true;
      return shipColFilterPass(compareShipDbSalesOrderValue(item, col), colFilters[col]);
    });
  });
  var col=shipDbState.salesOrderSortCol||'orderCreatedDate';
  var dir=shipDbState.salesOrderSortDir==='asc'?1:-1;
  var numericCols={ lineCount:1, salesOrderQty:1, shippedQty:1, openQty:1, matchedUnshippedQty:1, firstGapQty:1, blendTankQty:1, productionQty:1, createdAgeDays:1, matchAgeDays:1 };
  list.sort(function(a,b){
    var av=compareShipDbSalesOrderValue(a, col);
    var bv=compareShipDbSalesOrderValue(b, col);
    var cmp=0;
    if(numericCols[col]) cmp=(Number(av)||0)-(Number(bv)||0);
    else cmp=String(av||'').localeCompare(String(bv||''), 'zh-Hans-CN', { numeric:true, sensitivity:'base' });
    if(cmp) return cmp*dir;
    return String(a.salesDocumentNo||'').localeCompare(String(b.salesDocumentNo||''), 'zh-Hans-CN', { numeric:true });
  });
  // 已发货池很大时先截断渲染，避免一次插 上万行把页面卡死（可用搜索缩小）
  var renderCap=(filter==='shipped' || filter==='baseline_all') ? 800 : 0;
  window._shipDbSalesOrderRenderTotal=list.length;
  window._shipDbSalesOrderRenderCapped=0;
  if(renderCap>0 && list.length>renderCap){
    window._shipDbSalesOrderRenderCapped=list.length;
    list=list.slice(0, renderCap);
  }
  return list;
}
function getShipDbDisplaySalesOrders(salesOrders){
  return getShipDbDisplaySalesOrdersEx(salesOrders, null);
}
function shipDbSalesOrderSortTh(col, label){
  var active=shipDbState.salesOrderSortCol===col;
  var dir=shipDbState.salesOrderSortDir||'desc';
  var arrow=active?(dir==='asc'?'▲':'▼'):'↕';
  return '<th class="sortable'+(active?' active':'')+'" data-sales-sort="'+escapeHtml(col)+'"><span class="th-with-filter">'+escapeHtml(label)+'<span class="sort-ind">'+arrow+'</span>'+buildShipExcelFilterBtn('salesOrder', col)+'</span></th>';
}
function toggleShipDbSalesOrderSort(col){
  if(shipDbState.salesOrderSortCol===col){
    shipDbState.salesOrderSortDir=shipDbState.salesOrderSortDir==='asc'?'desc':'asc';
  }else{
    shipDbState.salesOrderSortCol=col||'orderCreatedDate';
    shipDbState.salesOrderSortDir=(col==='salesDocumentNo'||col==='customerName'||col==='primaryStage'||col==='linkLabel'||col==='attentionLabel'||col==='channelName')?'asc':'desc';
  }
  refreshShipDbSalesOrderTable();
}
function setShipDbSalesOrderKeyword(val, immediate){
  shipDbState.salesOrderKeyword=val||'';
  clearTimeout(window._shipDbSalesOrderFilterTimer);
  if(immediate){
    refreshShipDbSalesOrderTable();
    return;
  }
  window._shipDbSalesOrderFilterTimer=setTimeout(refreshShipDbSalesOrderTable, 180);
}
function setShipDbSalesOrderFilter(val){
  shipDbState.salesOrderFilter=val||'all';
  refreshShipDbSalesOrderTable();
}
function onOrdersSalesKpiFilter(filterKey){
  if(typeof ordersState!=='undefined'){
    ordersState.module='sales';
    ordersState.tab='list';
  }
  if(typeof shipDbState!=='undefined'){
    shipDbState.workspace='sales';
    if(!shipDbState.openSections) shipDbState.openSections={};
    shipDbState.openSections.sales=true;
  }
  setShipDbSalesOrderFilter(filterKey||'all');
  if(typeof renderOrders==='function') renderOrders();
  else rerenderShipSampleIfActive();
}
function resolveShipDbSalesYear(){
  var y=String(shipDbState.salesYear||'').trim();
  if(y) return y;
  var snap=String(shipDbState.snapshotDate||'').trim().slice(0,4);
  if(snap) return snap;
  return String(new Date().getFullYear());
}
async function loadShipDbSalesYearSummary(force){
  if(isShipDbOfflineMode()){
    shipDbState.salesYearError='离线导出版暂不支持年度销售/交货汇总接口';
    shipDbState.salesYearLoaded=true;
    shipDbState.salesYearLoadedFor=resolveShipDbSalesYear();
    shipDbState.salesYearSummary={ ok:true, year:shipDbState.salesYearLoadedFor, months:[], summary:{}, meta:{} };
    if(activeView==='shipsample') rerenderShipSampleIfActive();
    return;
  }
  if(shipDbState.salesYearLoading) return;
  var year=resolveShipDbSalesYear();
  /* 成功或失败都记 loadedFor，避免错误态下每次重绘无限重试导致一直「正在汇总」 */
  if(!force && shipDbState.salesYearLoaded && String(shipDbState.salesYearLoadedFor||'')===year){
    return;
  }
  shipDbState.salesYearLoading=true;
  shipDbState.salesYearError='';
  if(activeView==='shipsample') rerenderShipSampleIfActive();
  try{
    var data=await shipApiRequest('/api/ship/sales-year-summary?year='+encodeURIComponent(year));
    shipDbState.salesYear=String(data.year||year);
    shipDbState.salesYearSummary=data;
    shipDbState.salesYearLoaded=true;
    shipDbState.salesYearLoadedFor=shipDbState.salesYear;
    if(data.error) shipDbState.salesYearError=data.error;
  }catch(e){
    shipDbState.salesYearError=e.message||String(e);
    shipDbState.salesYearLoaded=true;
    shipDbState.salesYearLoadedFor=year;
    shipDbState.salesYearSummary={ ok:false, year:year, months:[], summary:{}, meta:{} };
  }finally{
    shipDbState.salesYearLoading=false;
    if(activeView==='shipsample') rerenderShipSampleIfActive();
  }
}
function setShipDbSalesYear(year){
  shipDbState.salesYear=String(year||'').trim();
  shipDbState.salesYearLoaded=false;
  loadShipDbSalesYearSummary(true);
}
function buildShipDbSalesYearSectionHtml(){
  var data=shipDbState.salesYearSummary||null;
  var year=resolveShipDbSalesYear();
  var h='';
  h+=shipDbSectionOpen('sales_year','01','年度销售量与交货量','销售量=sales_order_raw.order_qty 按 order_created_date 月汇总；交货量=delivery_note_raw.delivery_qty 按 coalesce(actual_gi_date,delivery_date) 月汇总。二者口径不同，勿直接当作同一指标对比完成率。',{
    toolsHtml:'<select onchange="setShipDbSalesYear(this.value)" style="padding:6px 10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">'
      +[year, String(Number(year)-1), String(Number(year)-2)].filter(function(v,i,a){ return v && a.indexOf(v)===i; }).map(function(y){
        return '<option value="'+escapeHtml(y)+'"'+(String(y)===String(year)?' selected':'')+'>'+escapeHtml(y)+'年</option>';
      }).join('')
      +'</select>'
      +'<button class="btn btn-sm" onclick="loadShipDbSalesYearSummary(true)" '+(shipDbState.salesYearLoading?'disabled':'')+'>'+(shipDbState.salesYearLoading?'加载中...':'刷新')+'</button>',
    badge:year+'年',
    badgeClass:'muted'
  });
  if(shipDbState.salesYearLoading && !data){
    h+='<div class="om-empty"><div class="om-empty-title">正在汇总年度数据…</div><p class="om-muted">读取 sales_order_raw / delivery_note_raw</p></div>';
    h+=shipDbSectionClose();
    return h;
  }
  if(shipDbState.salesYearError){
    h+='<div class="om-empty"><div class="om-empty-title">年度汇总加载失败</div><p>'+escapeHtml(shipDbState.salesYearError)+'</p><button class="btn btn-sm btn-primary" onclick="loadShipDbSalesYearSummary(true)">重新加载</button></div>';
    h+=shipDbSectionClose();
    return h;
  }
  if(!data || !(data.months||[]).length){
    h+='<div class="om-empty"><div class="om-empty-title">当前年份暂无销售/交货基准数据</div><p class="om-muted">请先在「数据工具」同步销售订单与交货单。不会使用演示数据填充。</p></div>';
    h+=shipDbSectionClose();
    return h;
  }
  var sum=data.summary||{};
  var meta=data.meta||{};
  h+='<div class="kpi-row" style="grid-template-columns:repeat(4,1fr);margin:12px 16px 10px">';
  h+=kpiCard(year+'年销售开立量', fmt((sum.order_qty||0)/1000,1), 't', 'primary', 'sales_order_raw.order_qty');
  h+=kpiCard(year+'年交货量', fmt((sum.delivery_qty||0)/1000,1), 't', 'success', 'delivery_note_raw.delivery_qty');
  h+=kpiCard('覆盖月份', String(sum.month_count||0), '月', 'primary', '有数据的月份数');
  h+=kpiCard('基准行数', String((meta.sales_rows||0))+'/'+String(meta.delivery_rows||0), '销/交', 'purple', '销售行 / 交货行');
  h+='</div>';
  h+='<div style="font-size:11px;color:var(--text-dim);padding:0 16px 8px">'+escapeHtml(data.note||'')+' 数据区间：销售 '+escapeHtml(meta.sales_min||'-')+' ~ '+escapeHtml(meta.sales_max||'-')+'；交货 '+escapeHtml(meta.delivery_min||'-')+' ~ '+escapeHtml(meta.delivery_max||'-')+'。</div>';
  h+='<div style="padding:0 16px 16px"><div class="chart-card" style="min-height:280px"><canvas id="omSalesYearChart" height="260"></canvas></div></div>';
  h+='<div class="table-wrap pack-drawer-table-wrap" style="padding:0 16px 16px"><table class="om-table" style="min-width:640px"><thead><tr><th>月份</th><th class="num">销售开立 kg</th><th class="num">销售行已发 kg</th><th class="num">交货过账 kg</th><th class="num">销售行数</th><th class="num">交货行数</th></tr></thead><tbody>';
  (data.months||[]).forEach(function(row){
    h+='<tr><td>'+escapeHtml(row.ym||'')+'</td>';
    h+='<td class="num">'+fmt(row.order_qty||0,1)+'</td>';
    h+='<td class="num">'+fmt(row.sales_shipped_qty||0,1)+'</td>';
    h+='<td class="num">'+fmt(row.delivery_qty||0,1)+'</td>';
    h+='<td class="num">'+String(row.sales_line_count||0)+'</td>';
    h+='<td class="num">'+String(row.delivery_line_count||0)+'</td></tr>';
  });
  h+='</tbody></table></div>';
  h+=shipDbSectionClose();
  return h;
}
function renderShipDbSalesYearChart(){
  var data=shipDbState.salesYearSummary;
  if(!data || !(data.months||[]).length) return;
  if(typeof createChart!=='function') return;
  var labels=(data.months||[]).map(function(r){ return String(r.ym||'').slice(5); });
  var orderTons=(data.months||[]).map(function(r){ return Math.round((Number(r.order_qty)||0)/100)/10; });
  var dnTons=(data.months||[]).map(function(r){ return Math.round((Number(r.delivery_qty)||0)/100)/10; });
  createChart('omSalesYear','omSalesYearChart',function(canvas){
    return new Chart(canvas.getContext('2d'),{
      type:'line',
      data:{
        labels:labels,
        datasets:[
          { label:'销售开立(t)', data:orderTons, borderColor:'#4F6EF7', backgroundColor:'rgba(79,110,247,.12)', tension:.25, fill:false },
          { label:'交货过账(t)', data:dnTons, borderColor:'#3ECF8E', backgroundColor:'rgba(62,207,142,.12)', tension:.25, fill:false }
        ]
      },
      options:{
        responsive:true,
        maintainAspectRatio:false,
        plugins:{
          legend:{ labels:{ color:'#9CA3AF', font:{ size:11 } } },
          title:{ display:true, text:String(data.year||'')+'年销售开立 vs 交货过账', color:'#9CA3AF', font:{ size:12 } },
          tooltip:{ callbacks:{ label:function(ctx){ return ctx.dataset.label+': '+ctx.parsed.y+' t'; } } }
        },
        scales:{
          x:{ ticks:{ color:'#6B7280' }, grid:{ color:'rgba(255,255,255,0.04)' } },
          y:{ ticks:{ color:'#6B7280' }, grid:{ color:'rgba(255,255,255,0.04)' }, title:{ display:true, text:'吨', color:'#6B7280' } }
        }
      }
    });
  });
}
function setShipDbSalesOrderChannelFilter(val){
  shipDbState.salesOrderChannelFilter=val||'all';
  refreshShipDbSalesOrderTable();
}
function setShipDbSalesOrderStageFilter(val){
  shipDbState.salesOrderStageFilter=val||'all';
  refreshShipDbSalesOrderTable();
}
function setShipDbSalesOrderLinkFilter(val){
  shipDbState.salesOrderLinkFilter=val||'all';
  refreshShipDbSalesOrderTable();
}
function clearShipDbSalesOrderColFilters(){
  clearShipExcelFilterScope('salesOrder');
}
function clearShipDbSalesOrderFilters(){
  shipDbState.salesOrderKeyword='';
  shipDbState.salesOrderFilter='all';
  shipDbState.salesOrderChannelFilter='all';
  shipDbState.salesOrderStageFilter='all';
  shipDbState.salesOrderLinkFilter='all';
  shipDbState.salesOrderColFilters={};
  shipDbState.salesOrderSortCol='orderCreatedDate';
  shipDbState.salesOrderSortDir='desc';
  refreshShipDbSalesOrderTable();
}
function buildShipDbSalesOrderToolbarHtml(sourceOrders, displayOrders, filterOpts){
  var h='';
  if(!sourceOrders.length) return h;
  var salesFilter=String(shipDbState.salesOrderFilter||'all');
  var openOrders=sourceOrders.filter(function(item){ return !item.isClosed; });
  var shippedOrders=sourceOrders.filter(function(item){ return !!item.isClosed; });
  var partialOrders=sourceOrders.filter(function(item){ return !item.isClosed && !!item.isPartial; });
  var recentCount=openOrders.filter(function(item){ return item.isRecent; }).length;
  var recent30Count=openOrders.filter(function(item){ return item.isRecent30; }).length;
  var bottleneckCount=openOrders.filter(function(item){ return item.isBottleneck; }).length;
  var otdOverdueCount=openOrders.filter(function(item){ return item.otdStatus==='otd_overdue'; }).length;
  var tabBtn=function(key,label,count,color){
    var active=salesFilter===key;
    var bg=active?'var(--'+color+')':'var(--surface)';
    var bd=active?'var(--'+color+')':'var(--border)';
    var fg=active?'#fff':'var(--text)';
    return '<button type="button" class="btn btn-sm" data-sales-filter="'+escapeHtml(key)+'" style="background:'+bg+';border-color:'+bd+';color:'+fg+'">'+label+' ('+count+')</button>';
  };
  h+='<div class="table-toolbar" data-sales-toolbar>';
  h+='<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">';
  h+=tabBtn('all','未闭环',openOrders.length,'primary');
  h+=tabBtn('partial','部分发货',partialOrders.length,'warning');
  h+=tabBtn('shipped','已发货',shippedOrders.length,'success');
  h+=tabBtn('baseline_all','全部',sourceOrders.length,'primary');
  h+=tabBtn('recent','近7日',recentCount,'primary');
  h+=tabBtn('recent30','近30日',recent30Count,'primary');
  h+=tabBtn('bottleneck','生产卡点',bottleneckCount,'warning');
  h+=tabBtn('otd_overdue','OTD超时',otdOverdueCount,'danger');
  h+='<select id="shipDbSalesChannelFilter" style="padding:6px 10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
  h+='<option value="all"'+(shipDbState.salesOrderChannelFilter==='all'?' selected':'')+'>全部渠道</option>';
  h+='<option value="内贸"'+(shipDbState.salesOrderChannelFilter==='内贸'||shipDbState.salesOrderChannelFilter==='domestic'?' selected':'')+'>内贸</option>';
  h+='<option value="外贸"'+(shipDbState.salesOrderChannelFilter==='外贸'||shipDbState.salesOrderChannelFilter==='foreign'?' selected':'')+'>外贸</option>';
  ((filterOpts&&filterOpts.channels)||[]).forEach(function(ch){
    h+='<option value="'+escapeHtml(ch)+'" '+(shipDbState.salesOrderChannelFilter===ch?'selected':'')+'>'+escapeHtml(ch)+'</option>';
  });
  h+='</select>';
  h+='<select id="shipDbSalesStageFilter" style="padding:6px 10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
  h+='<option value="all"'+(shipDbState.salesOrderStageFilter==='all'?' selected':'')+'>全部阶段</option>';
  ((filterOpts&&filterOpts.stages)||[]).forEach(function(stage){
    h+='<option value="'+escapeHtml(stage)+'" '+(shipDbState.salesOrderStageFilter===stage?'selected':'')+'>'+escapeHtml(stage)+'</option>';
  });
  h+='</select>';
  h+='<select id="shipDbSalesLinkFilter" style="padding:6px 10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
  [
    {key:'all', label:'生产关联：全部'},
    {key:'linked', label:'生产关联：已挂接'},
    {key:'unlinked', label:'生产关联：未挂接'},
    {key:'blend', label:'生产关联：有拼混'},
    {key:'prod', label:'生产关联：有产量'}
  ].forEach(function(opt){
    h+='<option value="'+opt.key+'" '+(shipDbState.salesOrderLinkFilter===opt.key?'selected':'')+'>'+escapeHtml(opt.label)+'</option>';
  });
  h+='</select>';
  h+='</div>';
  h+='<div style="display:flex;align-items:center;gap:8px;min-width:260px;flex:1;justify-content:flex-end">';
  h+='<input id="shipDbSalesKeywordInput" type="text" value="'+escapeHtml(shipDbState.salesOrderKeyword||'')+'" placeholder="搜索销售单 / 客户 / 物料 / 订单号" style="width:min(320px,100%);padding:7px 12px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px;font-family:var(--font)">';
  if(shipDbState.salesOrderKeyword){
    h+='<button type="button" class="btn btn-sm" data-sales-clear style="display:inline-flex">清空</button>';
  }else{
    h+='<button type="button" class="btn btn-sm" data-sales-clear style="display:none">清空</button>';
  }
  h+='</div></div>';
  var capped=Number(window._shipDbSalesOrderRenderCapped)||0;
  var capHint=capped>displayOrders.length
    ? ('；已发货/全部列表较大，当前仅渲染前 '+displayOrders.length+' 条（共 '+capped+' 条），请用上方搜索缩小范围')
    : '';
  h+='<div data-sales-count style="font-size:11px;color:var(--text-dim);padding:0 16px 10px">当前显示 '+displayOrders.length+' / '+sourceOrders.length+' 张销售单，点击表头可排序，点 ▾ 可下拉筛选（支持勾选 + 输入，如 &gt;1000）'+capHint+(shipColFiltersActive(shipDbState.salesOrderColFilters)?' <button type="button" class="btn btn-sm col-filter-clear" data-sales-col-clear>清空列筛</button>':'')+'</div>';
  return h;
}
function buildShipDbSalesOrderTableBodyHtml(displayOrders){
  var h='';
  if(!displayOrders.length){
    h+='<tr><td colspan="14" style="text-align:center;padding:24px;color:var(--text-dim)">当前筛选条件下无匹配销售单</td></tr>';
    return h;
  }
  displayOrders.forEach(function(item, idx){
    var linkColor=item.hasBlendLink&&item.hasProductionLink?'var(--success)':(item.hasBlendLink||item.hasProductionLink?'var(--warning)':'var(--text-dim)');
    if(item.isPartial) linkColor='var(--warning)';
    else if(item.isClosed) linkColor='var(--success)';
    var rowBg=item.otdStatus==='otd_overdue'?'background:rgba(239,68,68,0.06);':(item.isRecent?'background:rgba(59,130,246,0.05);':'');
    if(item.isClosed) rowBg='background:rgba(16,185,129,0.05);';
    else if(item.isPartial) rowBg='background:rgba(245,158,11,0.06);';
    h+='<tr data-clickable="1" onclick="showShipDbSalesOrderDrawer('+idx+')" style="'+rowBg+'">';
    h+='<td style="font-weight:600">'+escapeHtml(item.salesDocumentNo||'-')+'</td>';
    h+='<td>'+escapeHtml(item.orderCreatedDate||item.firstSeenSnapshot||'-')+(item.createdAgeDays!=null?(' <span style="color:var(--text-dim);font-size:11px">'+item.createdAgeDays+'天</span>'):'')+'</td>';
    h+='<td>'+escapeHtml(item.customerName||'-')+'</td>';
    h+='<td>'+escapeHtml(item.channelName||'-')+'</td>';
    h+='<td class="num">'+fmt(item.salesOrderQty||0,1)+'</td>';
    h+='<td class="num" style="color:var(--success)">'+fmt(item.shippedQty||0,1)+'</td>';
    h+='<td class="num">'+String(item.lineCount||0)+'</td>';
    h+='<td class="num"'+(item.isPartial?' style="color:var(--warning)"':'')+'>'+fmt(item.openQty,1)+'</td>';
    h+='<td class="num" style="color:var(--warning)">'+fmt(item.firstGapQty,1)+'</td>';
    h+='<td>'+shipDbStageBadge(item.primaryStage||'待匹配')+'</td>';
    h+='<td style="color:'+(item.otdColor||'var(--text-dim)')+'">'+escapeHtml(item.otdLabel||'-')+(item.otdAgeDays!=null?(' <span style="font-size:11px;color:var(--text-dim)">'+item.otdAgeDays+'/'+item.otdLimitDays+'天</span>'):'')+'</td>';
    h+='<td style="color:'+linkColor+'">'+escapeHtml(item.linkLabel||'-')+'</td>';
    h+='<td>'+shipDbSalesOrderAttentionBadge(item)+'</td>';
    h+='<td><button class="btn btn-sm" onclick="event.stopPropagation();showShipDbSalesOrderDrawer('+idx+')">过程</button></td>';
    h+='</tr>';
  });
  return h;
}
function refreshShipDbSalesOrderTable(){
  var source=window._shipDbSalesOrderSource||[];
  var display=getShipDbDisplaySalesOrders(source);
  window._shipDbSalesOrders=display;
  var root=document.getElementById('shipDbSalesOrderTableRoot');
  if(!root){
    rerenderShipSampleIfActive();
    return;
  }
  var countEl=root.querySelector('[data-sales-count]');
  if(countEl){
    var capped=Number(window._shipDbSalesOrderRenderCapped)||0;
    var capHint=capped>display.length
      ? ('；已发货/全部列表较大，当前仅渲染前 '+display.length+' 条（共 '+capped+' 条），请用上方搜索缩小范围')
      : '';
    countEl.innerHTML='当前显示 '+display.length+' / '+source.length+' 张销售单，点击表头可排序，点 ▾ 可下拉筛选（支持勾选 + 输入，如 &gt;1000）'+capHint+(shipColFiltersActive(shipDbState.salesOrderColFilters)?' <button type="button" class="btn btn-sm col-filter-clear" data-sales-col-clear>清空列筛</button>':'');
  }
  root.querySelectorAll('[data-sales-filter]').forEach(function(btn){
    var key=btn.getAttribute('data-sales-filter')||'all';
    var active=(shipDbState.salesOrderFilter||'all')===key;
    var color=key==='bottleneck'||key==='partial'?'warning':(key==='otd_overdue'?'danger':(key==='shipped'?'success':'primary'));
    btn.style.background=active?'var(--'+color+')':'var(--surface)';
    btn.style.borderColor=active?'var(--'+color+')':'var(--border)';
    btn.style.color=active?'#fff':'var(--text)';
  });
  var channelSelect=document.getElementById('shipDbSalesChannelFilter');
  if(channelSelect) channelSelect.value=String(shipDbState.salesOrderChannelFilter==='domestic'?'内贸':(shipDbState.salesOrderChannelFilter==='foreign'?'外贸':(shipDbState.salesOrderChannelFilter||'all')));
  var stageSelect=document.getElementById('shipDbSalesStageFilter');
  if(stageSelect) stageSelect.value=String(shipDbState.salesOrderStageFilter||'all');
  var linkSelect=document.getElementById('shipDbSalesLinkFilter');
  if(linkSelect) linkSelect.value=String(shipDbState.salesOrderLinkFilter||'all');
  var clearBtn=root.querySelector('[data-sales-clear]');
  if(clearBtn) clearBtn.style.display=shipDbState.salesOrderKeyword?'inline-flex':'none';
  root.querySelectorAll('[data-sales-sort]').forEach(function(th){
    var col=th.getAttribute('data-sales-sort')||'';
    var active=shipDbState.salesOrderSortCol===col;
    var dir=shipDbState.salesOrderSortDir||'desc';
    var arrow=active?(dir==='asc'?'▲':'▼'):'↕';
    th.classList.toggle('active', active);
    var ind=th.querySelector('.sort-ind');
    if(ind) ind.textContent=arrow;
    var filterBtn=th.querySelector('.col-filter-btn');
    if(filterBtn) filterBtn.classList.toggle('active', shipColFilterStateActive((shipDbState.salesOrderColFilters||{})[col]));
  });
  var tbody=root.querySelector('tbody');
  if(tbody) tbody.innerHTML=buildShipDbSalesOrderTableBodyHtml(display);
}
function bindShipDbSalesOrderTableEvents(){
  var area=document.getElementById('contentArea');
  if(!area||area._shipDbSalesOrderBound) return;
  area._shipDbSalesOrderBound=true;
  area.addEventListener('click',function(e){
    var filterBtn=e.target.closest('[data-sales-filter]');
    if(filterBtn){
      e.preventDefault();
      setShipDbSalesOrderFilter(filterBtn.getAttribute('data-sales-filter')||'all');
      return;
    }
    if(e.target.closest('[data-excel-filter-scope]')) return;
    var sortTh=e.target.closest('[data-sales-sort]');
    if(sortTh){
      e.preventDefault();
      toggleShipDbSalesOrderSort(sortTh.getAttribute('data-sales-sort')||'');
      return;
    }
    var clearBtn=e.target.closest('[data-sales-clear]');
    if(clearBtn){
      e.preventDefault();
      setShipDbSalesOrderKeyword('', true);
      return;
    }
    if(e.target.closest('[data-sales-col-clear]')){
      e.preventDefault();
      clearShipDbSalesOrderColFilters();
    }
  });
  area.addEventListener('change',function(e){
    if(!e.target) return;
    if(e.target.id==='shipDbSalesChannelFilter') setShipDbSalesOrderChannelFilter(e.target.value||'all');
    if(e.target.id==='shipDbSalesStageFilter') setShipDbSalesOrderStageFilter(e.target.value||'all');
    if(e.target.id==='shipDbSalesLinkFilter') setShipDbSalesOrderLinkFilter(e.target.value||'all');
  });
  area.addEventListener('input',function(e){
    if(e.target&&e.target.id==='shipDbSalesKeywordInput'){
      setShipDbSalesOrderKeyword(e.target.value||'');
    }
  });
}
function shipDbSalesOrderAttentionBadge(item){
  var key=item&&item.attentionKey||'open';
  var color='var(--text-dim)';
  if(key==='recent_bottleneck') color='var(--danger)';
  else if(key==='recent') color='var(--primary)';
  else if(key==='bottleneck' || key==='partial') color='var(--warning)';
  else if(key==='linked' || key==='shipped') color='var(--success)';
  return '<span style="padding:2px 8px;border-radius:999px;border:1px solid var(--border);font-size:11px;color:'+color+'">'+escapeHtml(item.attentionLabel||'未闭环')+'</span>';
}
function showShipDbOrderDrawerByKey(orderKey){
  var key=String(orderKey||'');
  var orders=shipDbState.allOrders||[];
  var idx=orders.findIndex(function(order){ return String(order.order_key||'')===key; });
  if(idx<0){
    alert('未在当前快照找到该订单主线');
    return;
  }
  window._shipDbFilteredOrders=orders;
  showShipDbOrderDrawer(idx);
}
function showShipDbOrderDrawerByBottleneck(idx){
  var list=(window._shipDbProductionMonitor&&window._shipDbProductionMonitor.bottleneckOrders)||[];
  var item=list[idx];
  if(!item) return;
  showShipDbOrderDrawerByKey(item.order_key);
}
function showShipDbSalesOrderDrawer(idx){
  var salesOrders=window._shipDbSalesOrders||[];
  var sales=salesOrders[idx];
  if(!sales) return;
  if(!shipDbState.salesOrderDrawer) shipDbState.salesOrderDrawer={ salesIdx:-1, expandedOrderKey:'', loading:false, error:'', orderColFilters:{}, orderKeyword:'' };
  var state=shipDbState.salesOrderDrawer;
  if(state.salesIdx!==idx){
    state.expandedOrderKey='';
    state.loading=false;
    state.error='';
    state.orderColFilters={};
    state.orderKeyword='';
  }
  state.salesIdx=idx;
  var cache=shipDbState.drawerTimelineCache||{};
  var expandedOrderKey=String(state.expandedOrderKey||'');
  var expandedGroups=expandedOrderKey && cache[expandedOrderKey] ? cache[expandedOrderKey] : [];
  var salesDoc=String(sales.salesDocumentNo||'').trim();
  var salesDocGroups=cache[salesDoc]||expandedGroups||[];
  if(!salesDocGroups.length && salesDoc){
    Object.keys(cache).forEach(function(key){
      (cache[key]||[]).forEach(function(g){
        if(String(g.orderId||'')===salesDoc && salesDocGroups.indexOf(g)<0) salesDocGroups.push(g);
      });
    });
  }
  var salesQty=Number(sales.salesOrderQty)||0;
  if(!(salesQty>0) && salesDocGroups.length){
    salesDocGroups.forEach(function(g){ if(Number(g.totalSalesQty)>salesQty) salesQty=Number(g.totalSalesQty)||0; });
  }
  if(!(salesQty>0)) salesQty=shipDbResolveSalesDocQty(sales.orders||[]);
  var deliveryTimeline=getShipDbSalesDocDeliveryTimeline(salesDoc);
  if(!deliveryTimeline.length && salesDocGroups.length){
    salesDocGroups.forEach(function(g){
      if((g.deliveryTimeline||[]).length > deliveryTimeline.length) deliveryTimeline=g.deliveryTimeline||[];
    });
  }
  var prevScroll=0;
  var drawerBody=document.getElementById('drawerBody');
  if(drawerBody) prevScroll=drawerBody.scrollTop||0;
  var h='';
  h+=buildShipDbSalesSummaryKpiHtml({
    cols:6,
    items:[
      { label:'订单创建', value:escapeHtml(sales.orderCreatedDate||sales.firstSeenSnapshot||'-') },
      { label:'销售订单量', value:fmt(salesQty,1)+' kg', color:'var(--text)' },
      { label:'已发货', value:fmt(sales.shippedQty||0,1)+' kg', color:'var(--success)', sub:sales.isClosed?'已闭环':(sales.isPartial?'部分发货':'对照交货单/销售已发') },
      { label:'未发货', value:fmt(sales.openQty,1)+' kg', color:sales.isPartial?'var(--warning)':'var(--primary)' },
      { label:'匹配了几行', value:String(sales.lineCount||0)+' 行', color:'var(--primary)', sub:'船样匹配主线' },
      { label:'一次缺口', value:fmt(sales.firstGapQty,1)+' kg', color:'var(--warning)' }
    ]
  });
  h+='<div style="margin-bottom:10px;font-size:12px;color:var(--text-dim)">客户: '+escapeHtml(sales.customerName||'-')+' | 售达方: '+escapeHtml(sales.soldToParty||'-')+' | 渠道: '+escapeHtml(sales.channelName||'-')+' | 物料: '+escapeHtml(sales.materialSummary||'-')+' | 最早匹配: '+escapeHtml(sales.matchDate||'-')+' | 首次入快照: '+escapeHtml(sales.firstSeenSnapshot||'-')+' | '+shipDbSalesOrderAttentionBadge(sales)+' | 生产关联: '+escapeHtml(sales.linkLabel||'-')+'</div>';
  if(salesDoc){
    h+='<div style="margin:-2px 0 12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">';
    h+='<button class="btn btn-sm btn-primary" onclick="focusShipDbTimelineForSalesDoc(\''+escapeHtml(salesDoc).replace(/'/g,"\\'")+'\')">在页面看匹配主线一览</button>';
    h+='<span style="font-size:11px;color:var(--text-dim)">会跳到下方「06 单订单全链条跟踪」，不是「订单匹配详情」抽屉</span>';
    h+='</div>';
  }
  h+='<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:14px">';
  h+='<div style="background:var(--bg-lighter);border:1px solid var(--border);border-radius:8px;padding:10px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">OTD</div><div style="font-weight:700;color:'+(sales.otdColor||'var(--text)')+'">'+escapeHtml(sales.otdLabel||'-')+'</div><div style="font-size:10px;color:var(--text-dim);margin-top:2px">'+(sales.otdAgeDays!=null?(sales.otdAgeDays+' / '+sales.otdLimitDays+' 天'):'缺创建日')+'</div></div>';
  h+='<div style="background:var(--bg-lighter);border:1px solid var(--border);border-radius:8px;padding:10px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">挂接单罐合计</div><div style="font-weight:700;color:var(--primary)">'+fmt(sales.blendTankQty,1)+' kg</div></div>';
  h+='<div style="background:var(--bg-lighter);border:1px solid var(--border);border-radius:8px;padding:10px;text-align:center"><div style="font-size:10px;color:var(--text-dim)">CHANLIANG 已产</div><div style="font-weight:700;color:var(--success)">'+fmt(sales.productionQty,1)+' kg</div></div>';
  h+='</div>';
  var overviewOrder=(sales.orders||[]).slice().sort(function(a,b){
    return (Number(b.first_match_second_unmatch_qty)||0)-(Number(a.first_match_second_unmatch_qty)||0)
      || (Number(b.unshipped_qty)||0)-(Number(a.unshipped_qty)||0);
  })[0]||null;
  if(overviewOrder){
    var overviewTrack={
      order_key:overviewOrder.order_key,
      sales_document_no:sales.salesDocumentNo||overviewOrder.sales_document_no,
      order_created_date:sales.orderCreatedDate||overviewOrder.order_created_date,
      match_date:sales.matchDate||overviewOrder.match_date,
      sales_order_qty:salesQty||overviewOrder.sales_order_qty||sales.openQty,
      unshipped_qty:overviewOrder.unshipped_qty,
      production_link:overviewOrder.production_link,
      snapshots:[],
      delivery_timeline:deliveryTimeline
    };
    if(salesDocGroups.length && salesDocGroups[0] && salesDocGroups[0].tracks && salesDocGroups[0].tracks[0]){
      var rich=salesDocGroups[0].tracks.find(function(t){ return t._timelineFocus; })||salesDocGroups[0].tracks[0];
      if(rich){
        overviewTrack.snapshots=rich.snapshots||[];
        overviewTrack.production_link=rich.production_link||overviewTrack.production_link;
        if(!(overviewTrack.delivery_timeline||[]).length){
          overviewTrack.delivery_timeline=rich.delivery_timeline_sales_all||rich.delivery_timeline||[];
        }
      }
    }
    h+=buildShipDbUnifiedTrackAxisHtml(overviewTrack);
    if((sales.orders||[]).length>1){
      h+='<div style="font-size:11px;color:var(--text-dim);margin:-6px 0 12px">上方总览：销售创建 → 匹配 → 交货单创建/过账（有交货单命中时）；点开下方主线看各批过程。</div>';
    }
  }
  if(deliveryTimeline.length){
    h+='<div style="margin:-4px 0 12px;padding:10px;border:1px dashed var(--success);border-radius:8px;background:rgba(16,185,129,0.06)">';
    h+='<div style="font-size:12px;font-weight:600;margin-bottom:6px;color:var(--success)">交货单节点（匹配成功后销售下单）</div>';
    h+='<div style="display:flex;flex-wrap:wrap;gap:8px">';
    deliveryTimeline.forEach(function(ev){
      h+='<span style="padding:4px 8px;border:1px solid var(--border);border-radius:6px;font-size:11px;background:var(--surface)">';
      h+='<strong style="color:var(--success)">'+escapeHtml(ev.label||'-')+'</strong> '+escapeHtml(ev.date||'-');
      if(ev.qty!=null) h+=' · '+fmt(ev.qty,1)+' kg';
      if(ev.detail) h+=' <span style="color:var(--text-dim)">'+escapeHtml(ev.detail)+'</span>';
      h+='</span>';
    });
    h+='</div></div>';
  }
  var expandedOrder=null;
  var expandedOrderIdx=-1;
  if(!state.orderColFilters) state.orderColFilters={};
  var sourceLines=sales.orders||[];
  var displayLines=getShipDbSalesLineDisplayOrders(sourceLines);
  var salesLineTh=function(col, label){
    return '<th><span class="th-with-filter">'+escapeHtml(label)+buildShipExcelFilterBtn('salesLine', col)+'</span></th>';
  };
  h+='<div class="table-box" style="margin-bottom:0"><h3>订单主线（点击展开生产跟踪）</h3>';
  h+='<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px">';
  h+='<input type="text" value="'+escapeHtml(state.orderKeyword||'')+'" oninput="shipDbState.salesOrderDrawer.orderKeyword=this.value;showShipDbSalesOrderDrawer('+idx+')" placeholder="搜索主线 / 物料 / 阶段" style="width:min(260px,100%);padding:7px 10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">';
  h+='<span style="font-size:11px;color:var(--text-dim)">显示 '+displayLines.length+' / '+sourceLines.length+' 条，点 ▾ 筛选'+(shipColFiltersActive(state.orderColFilters)?' <button type="button" class="btn btn-sm" onclick="clearShipExcelFilterScope(\'salesLine\')">清空列筛</button>':'')+'</span>';
  h+='</div>';
  h+='<div class="table-wrap"><table><thead><tr>';
  h+=salesLineTh('order_key','订单主线');
  h+=salesLineTh('old_material_no','旧物料');
  h+=salesLineTh('match_date','匹配日期');
  h+=salesLineTh('shipped_qty','已发货');
  h+=salesLineTh('unshipped_qty','未发货');
  h+=salesLineTh('first_match_second_unmatch_qty','一次缺口');
  h+=salesLineTh('tank_qty','单罐');
  h+=salesLineTh('prod_qty','已产');
  h+=salesLineTh('stage_name','阶段');
  h+='<th>操作</th>';
  h+='</tr></thead><tbody>';
  if(!sourceLines.length){
    h+='<tr><td colspan="10" style="text-align:center;padding:24px;color:var(--text-dim)">暂无订单主线</td></tr>';
  }else if(!displayLines.length){
    h+='<tr><td colspan="10" style="text-align:center;padding:24px;color:var(--text-dim)">当前筛选条件下无匹配主线</td></tr>';
  }
  displayLines.forEach(function(order){
    var orderIdx=sourceLines.indexOf(order);
    if(orderIdx<0){
      var key=String(order.order_key||order.sales_document_no||'');
      orderIdx=sourceLines.findIndex(function(o){ return String(o.order_key||o.sales_document_no||'')===key; });
    }
    var orderKey=String(order.order_key||order.sales_document_no||'');
    var isExpanded=expandedOrderKey && orderKey===expandedOrderKey;
    if(isExpanded){ expandedOrder=order; expandedOrderIdx=orderIdx; }
    var s=getShipDbProductionSummary(order);
    var tankQty=(s&&(s.blend_tank_qty!=null?s.blend_tank_qty:s.blend_plan_qty))||0;
    var prodQty=(s&&s.production_qty)||0;
    var lineShipped=Number(order.posted_shipped_qty||order.shipped_qty)||0;
    h+='<tr data-clickable="1" onclick="toggleShipDbSalesOrderTimeline('+idx+','+orderIdx+')" style="'+(isExpanded?'outline:1px solid var(--primary);outline-offset:-1px;':'')+'">';
    h+='<td title="'+escapeHtml(formatShipDbOrderKeyTitle(order))+'">'+escapeHtml(formatShipDbOrderKeyLabel(order))+'</td>';
    h+='<td>'+escapeHtml(order.old_material_no||pickShipDbMaterialCode(order)||'-')+'</td>';
    h+='<td>'+escapeHtml(order.match_date||'-')+'</td>';
    h+='<td class="num" style="color:var(--success)">'+fmt(lineShipped,1)+'</td>';
    h+='<td class="num">'+fmt(order.unshipped_qty,1)+'</td>';
    h+='<td class="num" style="color:var(--warning)">'+fmt(order.first_match_second_unmatch_qty,1)+'</td>';
    h+='<td class="num">'+fmt(tankQty,1)+'</td>';
    h+='<td class="num" style="color:var(--success)">'+fmt(prodQty,1)+'</td>';
    h+='<td>'+shipDbStageBadge(order.stage_name)+'</td>';
    h+='<td><button class="btn btn-sm" onclick="event.stopPropagation();toggleShipDbSalesOrderTimeline('+idx+','+orderIdx+')">'+(isExpanded?'收起':'展开')+'</button></td>';
    h+='</tr>';
  });
  h+='</tbody></table></div></div>';
  if(expandedOrder){
    h+='<div class="shipdb-product-chain-panel shipdb-order-expand" id="shipDbSalesOrderChainPanel" style="margin-top:12px">';
    h+='<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">';
    h+='<div style="font-size:13px;font-weight:600">生产跟踪 · <span title="'+escapeHtml(formatShipDbOrderKeyTitle(expandedOrder))+'">'+escapeHtml(formatShipDbOrderKeyLabel(expandedOrder))+'</span></div>';
    h+='<button class="btn btn-sm" onclick="toggleShipDbSalesOrderTimeline('+idx+','+expandedOrderIdx+')">收起</button>';
    h+='</div>';
    if(state.loading){
      h+='<div class="alert-box" style="margin:0"><h4 style="color:var(--primary)">正在拉取订单时间线...</h4><p style="font-size:12px;color:var(--text-dim)">会一并展示快照链路与拼混/产量对照。</p></div>';
    }else if(state.error){
      h+='<div class="alert-box" style="margin:0"><h4 style="color:var(--danger)">链路加载失败</h4><p style="font-size:12px;color:var(--text-dim)">'+escapeHtml(state.error)+'</p></div>';
    }else if(!expandedGroups.length){
      h+=buildShipDbUnifiedTrackAxisHtml(expandedOrder);
      h+=buildShipDbProductionLinkHtml(expandedOrder.production_link, expandedOrder, { omitLifecycle:true });
      h+='<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">';
      h+='<button class="btn btn-sm btn-primary" onclick="focusShipDbTimelineForSalesDoc(\''+escapeHtml(salesDoc).replace(/'/g,"\\'")+'\')">在页面看匹配主线一览</button>';
      h+='<button class="btn btn-sm" onclick="showShipDbOrderDrawerFromSales('+idx+','+expandedOrderIdx+')">打开单行字段详情</button>';
      h+='</div>';
    }else{
      expandedGroups.forEach(function(group){
        h+=buildShipDbTimelineOrderGroupHtml(group, true);
      });
      h+='<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">';
      h+='<button class="btn btn-sm btn-primary" onclick="focusShipDbTimelineForSalesDoc(\''+escapeHtml(salesDoc).replace(/'/g,"\\'")+'\')">在页面看匹配主线一览</button>';
      h+='<button class="btn btn-sm" onclick="showShipDbOrderDrawerFromSales('+idx+','+expandedOrderIdx+')">打开单行字段详情</button>';
      h+='</div>';
    }
    h+='</div>';
  }
  openDrawer('销售单 '+escapeHtml(sales.salesDocumentNo)+' <span style="font-size:12px;color:var(--text-dim)">生产跟踪</span>', h, { scrollTop: prevScroll });
  renderShipDbOrderDonutCharts();
  if(expandedOrderKey){
    setTimeout(function(){
      var panel=document.getElementById('shipDbSalesOrderChainPanel');
      if(panel) panel.scrollIntoView({ block:'nearest', behavior:'smooth' });
      renderShipDbOrderDonutCharts();
    }, 0);
  }
  ensureShipDbSalesDrawerTimeline(idx, salesDoc);
}
async function ensureShipDbSalesDrawerTimeline(salesIdx, salesDoc){
  var doc=String(salesDoc||'').trim();
  if(!doc || isShipDbOfflineMode()) return;
  var cache=shipDbState.drawerTimelineCache||(shipDbState.drawerTimelineCache={});
  if(cache[doc] && cache[doc].length) return;
  if(shipDbState._salesTimelinePrefetch===doc) return;
  shipDbState._salesTimelinePrefetch=doc;
  try{
    var data=await shipApiRequest('/api/ship/timeline?keyword='+encodeURIComponent(doc)+'&limit=80');
    var tracks=data.tracks||[];
    var groups=groupShipDbTimelineOrders(tracks).filter(function(g){ return String(g.orderId||'')===doc; });
    if(!groups.length) groups=groupShipDbTimelineOrders(tracks);
    cache[doc]=groups;
    if(shipDbState.salesOrderDrawer && shipDbState.salesOrderDrawer.salesIdx===salesIdx){
      showShipDbSalesOrderDrawer(salesIdx);
    }
  }catch(e){
    // 预取失败不打断抽屉；展开主线时仍会再拉
  }finally{
    if(shipDbState._salesTimelinePrefetch===doc) shipDbState._salesTimelinePrefetch='';
  }
}
function showShipDbOrderDrawerFromSales(salesIdx, orderIdx){
  var salesOrders=window._shipDbSalesOrders||[];
  var sales=salesOrders[salesIdx];
  var order=sales&&sales.orders&&sales.orders[orderIdx];
  if(!order) return;
  showShipDbOrderDrawerByKey(order.order_key||order.sales_document_no);
}
async function toggleShipDbSalesOrderTimeline(salesIdx, orderIdx){
  var salesOrders=window._shipDbSalesOrders||[];
  var sales=salesOrders[salesIdx];
  if(!sales || !sales.orders || !sales.orders[orderIdx]) return;
  var order=sales.orders[orderIdx];
  var targetKey=String(order.order_key||order.sales_document_no||'').trim();
  if(!targetKey) return;
  if(!shipDbState.salesOrderDrawer) shipDbState.salesOrderDrawer={ salesIdx:-1, expandedOrderKey:'', loading:false, error:'' };
  var state=shipDbState.salesOrderDrawer;
  state.salesIdx=salesIdx;
  if(state.expandedOrderKey===targetKey){
    state.expandedOrderKey='';
    state.loading=false;
    state.error='';
    showShipDbSalesOrderDrawer(salesIdx);
    return;
  }
  state.expandedOrderKey=targetKey;
  state.error='';
  var cache=shipDbState.drawerTimelineCache||(shipDbState.drawerTimelineCache={});
  var cacheKey=String(order.sales_document_no||targetKey);
  if(cache[targetKey] || cache[cacheKey]){
    if(!cache[targetKey] && cache[cacheKey]) cache[targetKey]=cache[cacheKey];
    state.loading=false;
    showShipDbSalesOrderDrawer(salesIdx);
    return;
  }
  if(isShipDbOfflineMode()){
    state.loading=false;
    showShipDbSalesOrderDrawer(salesIdx);
    return;
  }
  state.loading=true;
  showShipDbSalesOrderDrawer(salesIdx);
  try{
    var keyword=String(order.sales_document_no||targetKey);
    var data=await shipApiRequest('/api/ship/timeline?keyword='+encodeURIComponent(keyword)+'&limit=80');
    var tracks=data.tracks||[];
    tracks.forEach(function(track){
      var focused=String(track.order_key||'')===targetKey;
      track._timelineFocus=focused;
      if(focused) shipDbState.timelineExpandedTracks[String(track.order_key||'')]=true;
    });
    var groups=groupShipDbTimelineOrders(tracks);
    var matched=groups.filter(function(group){
      return (group.tracks||[]).some(function(track){
        return String(track.order_key||'')===targetKey || String(track.sales_document_no||'')===String(order.sales_document_no||keyword);
      });
    });
    cache[targetKey]=matched.length ? matched : groups;
    if(cacheKey) cache[cacheKey]=cache[targetKey];
    state.loading=false;
    state.error='';
  }catch(e){
    state.loading=false;
    state.error=e.message||String(e);
  }
  showShipDbSalesOrderDrawer(salesIdx);
}
