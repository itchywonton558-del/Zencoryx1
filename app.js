/* Kalshi Demo Market Desk — browser engine.
   Data sources (official Kalshi docs, fetched 2026-12-14):
   - Demo env hosts: https://docs.kalshi.com/getting_started/demo_env
   - GET /markets (public, no auth): https://docs.kalshi.com/api-reference/market/get-markets
   - GET /markets/{ticker}/orderbook (no auth): .../get-market-orderbook
   - GET /series/{s}/markets/{t}/candlesticks: .../get-market-candlesticks
   - GET /events: https://docs.kalshi.com/api-reference/events/get-events
   WebSocket requires an authenticated handshake (docs.kalshi.com/websockets/websocket-connection),
   which a static browser cannot do without embedding a key — so this desk polls REST and says so.
   NO private key, signature, or authenticated call exists in this file. */
(function(){
'use strict';
var $=function(id){return document.getElementById(id)};
var DOCS='https://docs.kalshi.com/getting_started/demo_env';
var BASES=[
  {mode:'direct',base:'https://external-api.demo.kalshi.co/trade-api/v2',label:'external-api.demo.kalshi.co'},
  {mode:'direct',base:'https://demo-api.kalshi.co/trade-api/v2',label:'demo-api.kalshi.co'}
];
var LS_KEY='zc_kalshi_desk_v1';
var TOPICS=[
 {slug:'gas',label:'Gas prices',icon:'⛽',kw:[/gasoline/i,/diesel/i,/\bgas prices?\b/i,/unleaded/i,/regular gas/i,/premium gas/i,/avg gas/i,/gas price/i],tick:/(?:^|[-_])(?:KX)?(?:AAAGAS|GASOLINE|GASPRICE|GASPRICES|DIESEL|PETROL)(?:[A-Z0-9]|$)|(?:^|[-_])(?:KX)?GAS(?:$|[-_0-9]|[DMWHQY](?:$|[-_0-9]))/},
 {slug:'elections',label:'Elections',icon:'🗳',kw:[/election/i,/president/i,/senate/i,/governor/i,/congress/i,/midterm/i,/ballot/i,/democrat/i,/republican/i,/electoral/i,/impeach/i,/speaker of the house/i,/house control/i,/primary election/i],tick:/ELECT|SENATE|GOV|PRES|CONGRESS|MIDTERM|PRIMARY|HOUSE/},
 {slug:'culture',label:'Culture',icon:'🎭',kw:[/oscar/i,/academy award/i,/grammy/i,/box office/i,/celebrity/i,/entertainment/i,/super ?bowl/i,/halftime/i,/award show/i,/\bemmy/i,/golden globe/i,/album/i,/streaming/i,/movie/i,/film festival/i],tick:/OSCAR|GRAMMY|MOVIE|ENTERTAIN|POPCULTURE|CELEB|SUPERBOWL/},
 {slug:'crypto',label:'Crypto',icon:'₿',kw:[/bitcoin/i,/ethereum/i,/crypto/i,/\bbtc\b/i,/\beth\b/i,/solana/i,/dogecoin/i,/\bxrp\b/i,/coinbase/i],tick:/(?:^|[-_])(?:KX)?(?:CRYPTO|BITCOIN|ETHEREUM)(?:$|[-_0-9]|[DMWHQY](?:$|[-_0-9]))|(?:^|[-_])(?:KX)?(?:BTC|ETH|SOL|XRP|DOGE)(?:$|[-_0-9]|PRICE|MAX|MIN|[DMWHQY](?:$|[-_0-9]))/},
 {slug:'golf',label:'Golf',icon:'⛳',kw:[/\bgolf\b/i,/pga/i,/masters tournament/i,/ryder cup/i,/augusta/i,/golf championship/i],tick:/(?:^|[-_])(?:KX)?(?:GOLF|PGATOUR|PGAPLAYOFF|PGAFUTURE|PGAR\d*LEAD|PGA|MASTERS|RYDER|LPGA)/}
];
var PRECEDENCE=['golf','crypto','gas','elections','culture']; // tie-break only, documented in UI/docs
var DEFAULTS={proxy:'',pollSec:10,stake:10,watch:60,autoSim:true,sound:false,sync:false,sbUrl:'',sbKey:'',maxPages:5};

function lsGet(){try{var v=localStorage.getItem(LS_KEY);return v?JSON.parse(v):{}}catch(e){return {}}}
function lsSet(){try{localStorage.setItem(LS_KEY,JSON.stringify({alerts:S.alerts.slice(0,200),trades:S.trades,resolutions:S.resolutions,settings:S.settings,lastPrices:S.lastPrices}))}catch(e){}}
var persisted=lsGet();
var S={
 settings:Object.assign({},DEFAULTS,persisted.settings||{}),
 markets:{}, order:[], tracked:{},
 alerts:persisted.alerts||[], trades:persisted.trades||[], resolutions:persisted.resolutions||[],
 lastPrices:persisted.lastPrices||{},
 selected:null, chartMode:'tick', candles:[], candlesAt:0, hoverIdx:-1,
 running:true, synthetic:/[?&]synthetic=1/.test(location.search),
 seriesCache:{}, lastOkBase:'', lastPollAt:0, discAt:0, timer:null, discTimer:null, boTicker:null
};
var presetTopic=(new URLSearchParams(location.search).get('topic'))||document.body.getAttribute('data-topic')||'';
if(presetTopic) S.settings._presetTopic=presetTopic;

function num(v){var n=parseFloat(v);return isFinite(n)?n:null}
function fmt$(n){return n==null?'—':'$'+n.toLocaleString('en-US',{maximumFractionDigits:2})}
function fmtC(n){return n==null?'—':(n*100).toFixed(1)+'¢'}
function fmtT(ts){return ts?new Date(ts).toLocaleTimeString('en-US',{hour12:false}):'—'}
function fmtDT(ts){return ts?new Date(ts).toLocaleString('en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'—'}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function apiUrlFor(ticker){return (S.lastOkBase||BASES[0].base)+'/markets/'+encodeURIComponent(ticker)}
function priceOf(m){
 var last=num(m.last_price_dollars),bid=num(m.yes_bid_dollars),ask=num(m.yes_ask_dollars);
 if(last!=null&&last>0) return {p:last,basis:'last_price_dollars'};
 if(bid!=null&&ask!=null&&(bid>0||ask>0)) return {p:(bid+ask)/2,basis:'YES mid (bid/ask)'};
 return {p:null,basis:'no price'};
}
function classify(m){
 var title=((m.title||'')+' '+(m.subtitle||'')+' '+(m.yes_sub_title||'')).toLowerCase();
 var tick=((m.ticker||'')+' '+(m.event_ticker||'')).toUpperCase();
 var scores={};
 TOPICS.forEach(function(t){
   var s=0;
   t.kw.forEach(function(r){if(r.test(title))s+=2});
   if(t.tick.test(tick))s+=1;
   scores[t.slug]=s;
 });
 var best=null,bestScore=0;
 PRECEDENCE.forEach(function(slug){if(scores[slug]>bestScore){bestScore=scores[slug];best=slug}});
 return bestScore>0?best:null;
}
function dollarVol24(m,price){var v=num(m.volume_24h_fp);return (v!=null&&price!=null)?v*price:null}
function notional(m,price){var n=num(m.notional_value_dollars);if(n!=null)return n;var oi=num(m.open_interest_fp);return (oi!=null&&price!=null)?oi*price:null}

/* ---------- fetch layer ---------- */
function candidates(){
 var list=[];
 var host=location.hostname;
 if(S.settings.proxy) list.push({mode:'direct',base:S.settings.proxy.replace(/\/+$/,''),label:'custom proxy'});
 else {
   if(/vercel\.app$/.test(host)||host==='localhost'||host==='127.0.0.1') list.push({mode:'proxy',base:location.origin+'/api/kalshi?path=',label:'same-origin /api/kalshi proxy'});
   BASES.forEach(function(b){list.push(b)});
 }
 return list;
}
function fetchJSON(url,timeoutMs){
 return new Promise(function(resolve,reject){
  var ctl=('AbortController' in window)?new AbortController():null;
  var to=setTimeout(function(){if(ctl)ctl.abort()},timeoutMs||12000);
  fetch(url,{signal:ctl?ctl.signal:undefined}).then(function(r){
    clearTimeout(to);
    return r.text().then(function(t){var j=null;try{j=JSON.parse(t)}catch(e){} if(!r.ok){var err=new Error('HTTP '+r.status);err.body=t.slice(0,200);reject(err)} else resolve(j)});
  }).catch(function(e){clearTimeout(to);reject(e)});
 });
}
function apiGet(path){
 var cands=candidates();
 function attempt(i){
  if(i>=cands.length) return Promise.reject(new Error('all hosts failed'));
  var c=cands[i];
  var url=c.mode==='proxy'?c.base+encodeURIComponent(path):c.base+path;
  return fetchJSON(url).then(function(j){S.lastOkBase=c.mode==='proxy'?location.origin+'/api/kalshi':c.base;return {json:j,cand:c}}).catch(function(e){return attempt(i+1)});
 }
 return attempt(0);
}
function apiGetData(path){return apiGet(path).then(function(r){return r.json})}

/* ---------- synthetic feed (strictly opt-in, loudly labeled) ---------- */
var synthSeed=42;
function rnd(){synthSeed=(synthSeed*1103515245+12345)%2147483648;return synthSeed/2147483648}
var SYNTH=[
 {ticker:'SYNTH-BTC-ABOVE',event_ticker:'SYNTH-BTC',title:'Synthetic: Bitcoin above strike?',topic:'crypto',p:.55},
 {ticker:'SYNTH-ETH-ABOVE',event_ticker:'SYNTH-ETH',title:'Synthetic: Ethereum above strike?',topic:'crypto',p:.4},
 {ticker:'SYNTH-GAS-NATL',event_ticker:'SYNTH-GAS',title:'Synthetic: US average gas price above strike?',topic:'gas',p:.5},
 {ticker:'SYNTH-GAS-DIESEL',event_ticker:'SYNTH-GAS',title:'Synthetic: Diesel price above strike?',topic:'gas',p:.62},
 {ticker:'SYNTH-ELECT-SENATE',event_ticker:'SYNTH-ELECT',title:'Synthetic: Senate control after election?',topic:'elections',p:.48},
 {ticker:'SYNTH-ELECT-GOV',event_ticker:'SYNTH-ELECT',title:'Synthetic: Governor race winner?',topic:'elections',p:.35},
 {ticker:'SYNTH-CULT-OSCARS',event_ticker:'SYNTH-CULT',title:'Synthetic: Best Picture at the Oscars?',topic:'culture',p:.3},
 {ticker:'SYNTH-CULT-BOXOFFICE',event_ticker:'SYNTH-CULT',title:'Synthetic: Box office opening weekend above strike?',topic:'culture',p:.7},
 {ticker:'SYNTH-GOLF-MASTERS',event_ticker:'SYNTH-GOLF',title:'Synthetic: Masters Tournament winner?',topic:'golf',p:.22},
 {ticker:'SYNTH-GOLF-RYDER',event_ticker:'SYNTH-GOLF',title:'Synthetic: Ryder Cup winner?',topic:'golf',p:.58}
];
function synthDiscover(){
 S.markets={};S.order=[];
 SYNTH.forEach(function(s){
  var v24=Math.round(5000+rnd()*90000),oi2=Math.round(1000+rnd()*20000);
  var m={ticker:s.ticker,event_ticker:s.event_ticker,title:s.title,subtitle:'Synthetic — not Kalshi data',topic:s.topic,
   status:'active',result:'',last_price_dollars:String(s.p),yes_bid_dollars:String(Math.max(0,s.p-.02)),yes_ask_dollars:String(Math.min(1,s.p+.02)),
   volume_24h_fp:String(v24),vol24fp:v24,last:s.p,bid:Math.max(0,s.p-.02),ask:Math.min(1,s.p+.02),dvol:v24*s.p,
   notional_value_dollars:String(Math.round(1000+rnd()*40000)),notional:0,open_interest_fp:String(oi2),oi:oi2,
   close_time:new Date(Date.now()+86400000*3).toISOString(),synthetic:true,_synthP:s.p,spark:[{t:Date.now(),p:s.p}]};
  m.notional=parseFloat(m.notional_value_dollars);
  S.markets[s.ticker]=m;S.order.push(s.ticker);S.tracked[s.ticker]=true;
  if(S.lastPrices[s.ticker]==null)S.lastPrices[s.ticker]=s.p;
 });
 S.discAt=Date.now();
}
function synthTick(){
 var now=Date.now();
 SYNTH.forEach(function(s){
  var m=S.markets[s.ticker];if(!m)return;
  var jump=rnd()<0.10?(rnd()<0.5?1:-1)*(0.10+rnd()*0.08):0;
  var drift=(rnd()-0.5)*0.03;
  var p=Math.min(0.97,Math.max(0.03,m._synthP+drift+jump));m._synthP=p;
  m.last_price_dollars=String(p);m.yes_bid_dollars=String(Math.max(0,p-.02));m.yes_ask_dollars=String(Math.min(1,p+.02));
  m.last=p;m.bid=Math.max(0,p-.02);m.ask=Math.min(1,p+.02);m.dvol=m.vol24fp*p;
  var prev=S.lastPrices[s.ticker];
  m.spark.push({t:now,p:p});if(m.spark.length>140)m.spark.shift();
  if(prev!=null&&Math.abs(p-prev)>=0.10) fireAlert(m,prev,p,'SYNTHETIC last price, poll-to-poll');
  S.lastPrices[s.ticker]=p;
 });
 afterPoll(true);
}

/* ---------- discovery / polling ---------- */
function discover(){
 if(S.synthetic){synthDiscover();renderAll();setConn('ok','Synthetic feed — NOT Kalshi data');return Promise.resolve()}
 var pages=0,cursor='',all=[];
 function next(){
  if(pages>=S.settings.maxPages) return Promise.resolve(all);
  var path='/markets?status=open&limit=200'+(cursor?'&cursor='+encodeURIComponent(cursor):'');
  return apiGetData(path).then(function(j){
    pages++;(j.markets||[]).forEach(function(m){all.push(m)});
    cursor=j.cursor||'';
    if(!cursor) return all;
    return next();
  });
 }
 return next().then(function(list){
   ingest(list,true);
   S.discAt=Date.now();
   setConn('ok','Live · '+S.lastOkBase.replace(/^https?:\/\//,''));
   checkResolutionsSweep();
 }).catch(function(e){discoverFail(e)});
}
function ingest(list,isDiscovery){
 var seen={}, kept=0, excluded=0, rows=[];
 list.forEach(function(m){
   if(!m||!m.ticker||seen[m.ticker])return;seen[m.ticker]=1;
   var topic=S.synthetic?m.topic:classify(m);
   var pr=priceOf(m);
   var rec=S.markets[m.ticker]||{};
   rec.ticker=m.ticker;rec.event_ticker=m.event_ticker;rec.title=m.title||m.ticker;rec.subtitle=m.subtitle||'';rec.topic=topic;
   rec.status=m.status;rec.result=m.result||'';
   rec.last=pr.p;rec.bid=num(m.yes_bid_dollars);rec.ask=num(m.yes_ask_dollars);
   rec.vol24fp=num(m.volume_24h_fp);rec.dvol=dollarVol24(m,pr.p);rec.notional=notional(m,pr.p);rec.oi=num(m.open_interest_fp);
   rec.close=m.close_time||m.latest_expiration_time||'';rec.settlement_ts=m.settlement_ts||'';
   rec.series=m.series_ticker||rec.series||'';
   if(!rec.spark)rec.spark=[];
   if(S.lastPrices[m.ticker]==null&&pr.p!=null)S.lastPrices[m.ticker]=pr.p; // seed only — first sight never alerts
   if(topic){rows.push(rec);kept++}else excluded++;
   S.markets[m.ticker]=rec;
 });
 rows.sort(function(a,b){return (b.notional||0)-(a.notional||0)||(b.dvol||0)-(a.dvol||0)});
 S.order=rows.map(function(r){return r.ticker});
 // tracked = top 12 per topic + selected + tickers with open paper trades
 S.tracked={};
 TOPICS.forEach(function(t){
   rows.filter(function(r){return r.topic===t.slug}).slice(0,12).forEach(function(r){S.tracked[r.ticker]=true});
 });
 if(S.selected)S.tracked[S.selected]=true;
 S.trades.filter(function(t){return t.status==='open'}).forEach(function(t){S.tracked[t.ticker]=true});
 if(isDiscovery){S._excluded=excluded;S._seen=(list||[]).length}
 return rows;
}
function poll(){
 if(!S.running||S.synthetic)return;
 var tickers=Object.keys(S.tracked);
 if(!tickers.length){discover().then(function(){setTimeout(function(){if(S.running)poll()},S.settings.pollSec*1000)});return}
 var chunks=[];
 for(var i=0;i<tickers.length;i+=100)chunks.push(tickers.slice(i,i+100));
 Promise.all(chunks.map(function(c){return apiGetData('/markets?tickers='+encodeURIComponent(c.join(','))).catch(function(e){return null})})).then(function(results){
   var anyOk=false,list=[];
   results.forEach(function(j){if(j&&j.markets){anyOk=true;j.markets.forEach(function(m){list.push(m)})}});
   if(!anyOk){setConn('bad','Poll failed — retrying. Last error shown in header details.');$('feedNoticeText').textContent='poll failed at '+fmtT(Date.now())+' — will retry next cycle. If this persists, your browser/network is blocking the demo host; use the Vercel proxy deployment.';return}
   var fresh={};
   list.forEach(function(m){fresh[m.ticker]=m});
   // resolution check for tracked tickers missing from open results or carrying result
   Object.keys(S.tracked).forEach(function(tk){
     var m=fresh[tk];var rec=S.markets[tk];
     if(m){handleObserved(m)}
     else if(rec){/* may have closed; single fetch below handles it */}
   });
   // tickers not returned: ask individually for result status (cheap, tracked set is small)
   var missing=Object.keys(S.tracked).filter(function(tk){return !fresh[tk]});
   missing.slice(0,20).forEach(function(tk){
     apiGetData('/markets/'+encodeURIComponent(tk)).then(function(j){if(j&&j.market)handleObserved(j.market,true)}).catch(function(){});
   });
   afterPoll(false);
 }).catch(function(e){setConn('bad','Poll error: '+e.message)});
}
function handleObserved(m,force){
 var rec=S.markets[m.ticker];
 if(!rec){ingest([m],false);rec=S.markets[m.ticker];if(!rec)return}
 var pr=priceOf(m);
 rec.status=m.status;rec.result=m.result||rec.result||'';
 rec.bid=num(m.yes_bid_dollars);rec.ask=num(m.yes_ask_dollars);
 rec.settlement_ts=m.settlement_ts||rec.settlement_ts;
 if(pr.p!=null){
   var prev=S.lastPrices[m.ticker];
   rec.last=pr.p;rec.basis=pr.basis;
   rec.spark.push({t:Date.now(),p:pr.p});if(rec.spark.length>140)rec.spark.shift();
   if(prev!=null&&Math.abs(pr.p-prev)>=0.10&&!S.synthetic) fireAlert(rec,prev,pr.p,pr.basis+', poll-to-poll');
   else if(prev!=null&&Math.abs(pr.p-prev)>=0.10&&S.synthetic) fireAlert(rec,prev,pr.p,pr.basis+', poll-to-poll');
   S.lastPrices[m.ticker]=pr.p;
 }
 rec.dvol=dollarVol24(m,pr.p);rec.notional=notional(m,pr.p);
 checkResolution(rec,m);
}
function afterPoll(synth){
 S.lastPollAt=Date.now();
 $('pollInfo').textContent='poll '+fmtT(S.lastPollAt)+' · every '+S.settings.pollSec+'s · discovery '+fmtT(S.discAt);
 if(!synth&&S.lastOkBase)setConn('ok','Live · '+S.lastOkBase.replace(/^https?:\/\//,''));
 renderDynamic();
 if(!synth)sbTickSelected();
 drawChart();
 if(S.selected)refreshBook(false);
}
/* ---------- alerts + ROI heuristic ---------- */
function roiScore(m,deltaAbs){
 var spread=(m.ask!=null&&m.bid!=null)?Math.max(0,m.ask-m.bid):0.25;
 var liq=Math.max(0,1-spread/0.25)*40;
 var vols=S.order.map(function(t){return S.markets[t]&&S.markets[t].dvol}).filter(function(v){return v!=null}).sort(function(a,b){return a-b});
 var pct=0.5;
 if(vols.length&&m.dvol!=null){var below=vols.filter(function(v){return v<=m.dvol}).length;pct=below/vols.length}
 var volC=pct*30;
 var moveC=Math.min(deltaAbs/0.10,2)/2*20;
 var hrs=m.close?(Date.parse(m.close)-Date.now())/3600000:9999;
 var timeC=(hrs>=1&&hrs<=24)?6:(hrs>24&&hrs<=720)?10:(hrs>720?6:2);
 var total=Math.round(liq+volC+moveC+timeC);
 return {total:total,parts:{liquidity:Math.round(liq),dollarVolume:Math.round(volC),move:Math.round(moveC),time:timeC},spread:spread};
}
function newsLinks(m){
 var q=encodeURIComponent((m.title||m.ticker).replace(/^Synthetic:\s*/,''));
 var d=new Date().toISOString().slice(0,10);
 return {
  api:apiUrlFor(m.ticker),
  news:'https://news.google.com/search?q='+q+'%20when%3A'+d+'&hl=en-US',
  newsLabel:'News search for “'+q+'” (verify manually — timing ≠ causation)'
 };
}
function fireAlert(m,before,after,basis){
 var delta=after-before;
 var sc=roiScore(m,Math.abs(delta));
 var model=sc.total>=S.settings.watch;
 var rec={id:'a'+Date.now()+Math.floor(Math.random()*999),ts:Date.now(),ticker:m.ticker,title:m.title,topic:m.topic,
  before:before,after:after,delta:delta,basis:basis,score:sc.total,scoreParts:sc.parts,model:model,synthetic:!!m.synthetic,source:apiUrlFor(m.ticker)};
 S.alerts.unshift(rec);if(S.alerts.length>300)S.alerts.length=300;
 prependAlert(rec);
 if(S.settings.sound)beep();
 if(S.settings.autoSim&&!m.settled)runStrategies(rec,m);
 sbInsert('kalshi_alerts',{market_ticker:rec.ticker,observed_at:new Date(rec.ts).toISOString(),price_before:before,price_after:after,change:Math.round(delta*10000)/10000,price_basis:basis,source_url:rec.source,model_selected:model,model_note:'score '+sc.total+' (liq '+sc.parts.liquidity+'/40, vol '+sc.parts.dollarVolume+'/30, move '+sc.parts.move+'/20, time '+sc.parts.time+'/10) — unvalidated heuristic'});
 lsSet();renderMetrics();
}
function alertRowHTML(a){
 var dir=a.delta>0?'upb':'downb',sign=a.delta>0?'+':'−';
 var links=newsLinks(a);
 return '<div class="fr-top"><span class="fr-title">'+esc(a.title)+'</span><span class="'+(a.delta>0?'up':'down')+'"><b>'+sign+Math.abs(a.delta*100).toFixed(1)+'¢</b></span></div>'+
 '<div class="fr-meta">'+fmtT(a.ts)+' · '+esc(a.ticker)+' · '+(a.topic||'—')+' · '+fmtC(a.before)+' → '+fmtC(a.after)+' ('+esc(a.basis)+')'+
 (a.synthetic?'<span class="tag synth">SYNTHETIC</span>':'')+
 (a.model?'<span class="tag model">MODEL '+a.score+'</span>':'')+'<br>'+
 'Context: <a href="'+esc(links.news)+'" target="_blank" rel="noreferrer">news search ↗</a> · <a href="'+esc(links.api)+'" target="_blank" rel="noreferrer">Kalshi API source ↗</a><br>'+
 '<span class="sub">Search links are starting points for manual verification. Coincidence in time does not prove a story caused the swing.</span></div>';
}
function prependAlert(a){
 var fb=$('feedAll');var ph=fb.querySelector('.empty');if(ph)fb.innerHTML='';
 var d=document.createElement('div');d.className='feedrow '+(a.delta>0?'upb':'downb')+' flash';d.innerHTML=alertRowHTML(a);fb.prepend(d);
 while(fb.children.length>80)fb.removeChild(fb.lastChild);
 if(a.model){var mb=$('feedModel');var mph=mb.querySelector('.empty');if(mph)mb.innerHTML='';var d2=document.createElement('div');d2.className=d.className;d2.innerHTML=alertRowHTML(a);mb.prepend(d2);while(mb.children.length>80)mb.removeChild(mb.lastChild)}
 $('allCount').textContent=S.alerts.length;$('modelCount').textContent=S.alerts.filter(function(x){return x.model}).length;
}
function rebuildFeeds(){
 $('feedAll').innerHTML='';$('feedModel').innerHTML='';
 var recent=S.alerts.slice(0,60);
 if(!recent.length){$('feedAll').innerHTML='<div class="empty"><strong>Waiting for the first ≥ $0.10 swing</strong>Alerts appear here automatically.</div>';$('feedModel').innerHTML='<div class="empty"><strong>No model alerts yet</strong>A swing with a strong score lands here.</div>'}
 recent.slice().reverse().forEach(function(a){prependAlert(a)});
}
function beep(){try{var ctx=new (window.AudioContext||window.webkitAudioContext)();var o=ctx.createOscillator(),g=ctx.createGain();o.frequency.value=880;g.gain.value=0.06;o.connect(g);g.connect(ctx.destination);o.start();o.stop(ctx.currentTime+0.15)}catch(e){}}

/* ---------- simulated trading ---------- */
function sidePrice(m,side){
 if(side==='YES'){return m.ask!=null&&m.ask>0?m.ask:(m.last!=null?m.last:null)}
 return (m.bid!=null&&m.bid>0)?Math.round((1-m.bid)*10000)/10000:(m.last!=null?Math.round((1-m.last)*10000)/10000:null);
}
function dvolQuartileTop(m){
 var vals=S.order.map(function(t){return S.markets[t]&&S.markets[t].dvol}).filter(function(v){return v!=null}).sort(function(a,b){return a-b});
 if(!vals.length||m.dvol==null)return false;
 return m.dvol>=vals[Math.floor(vals.length*0.75)];
}
function openTrade(m,strategy,side,why){
 var entry=sidePrice(m,side);
 if(entry==null||entry<=0.01||entry>=0.99)return null;
 if(S.trades.some(function(t){return t.status==='open'&&t.ticker===m.ticker&&t.strategy===strategy&&t.side===side}))return null;
 var contracts=Math.max(1,Math.floor(S.settings.stake/entry));
 var t={id:'t'+Date.now()+Math.floor(Math.random()*9999),ts:Date.now(),ticker:m.ticker,title:m.title,topic:m.topic,
  strategy:strategy,side:side,entry:Math.round(entry*10000)/10000,contracts:contracts,stake:S.settings.stake,
  exit:null,status:'open',pnl:null,why:why,synthetic:!!m.synthetic,source:apiUrlFor(m.ticker)};
 S.trades.unshift(t);lsSet();renderTrades();renderMetrics();
 sbInsert('kalshi_simulated_trades',{market_ticker:t.ticker,side:side.toLowerCase(),contracts:contracts,entry_price:t.entry,status:'open',opened_at:new Date(t.ts).toISOString(),source_url:t.source});
 return t;
}
function runStrategies(a,m){
 var up=a.delta>0;
 openTrade(m,'momentum-10',up?'YES':'NO','alert '+(up?'+':'')+(a.delta*100).toFixed(1)+'¢');
 openTrade(m,'fade-10',up?'NO':'YES','alert '+(up?'+':'')+(a.delta*100).toFixed(1)+'¢');
 if(dvolQuartileTop(m)) openTrade(m,'volume-leader',(m.last!=null&&m.last>=0.5)?'YES':'NO','top-quartile $ volume at alert');
}
function tradeMark(t){
 var m=S.markets[t.ticker];if(!m||m.last==null)return null;
 var cur=t.side==='YES'?m.last:1-m.last;
 return (cur-t.entry)*t.contracts;
}
function closeTrade(t,exitPrice,status,ts){
 if(t.status!=='open')return;
 t.exit=Math.round(exitPrice*10000)/10000;t.status=status;t.closedTs=ts||Date.now();
 t.pnl=Math.round((t.exit-t.entry)*t.contracts*100)/100;
 lsSet();renderTrades();renderMetrics();
 sbInsert('kalshi_simulated_trades',{market_ticker:t.ticker,side:t.side.toLowerCase(),contracts:t.contracts,entry_price:t.entry,exit_price:t.exit,status:status,opened_at:new Date(t.ts).toISOString(),closed_at:new Date(t.closedTs).toISOString(),resolved_yes:t._resolvedYes!=null?t._resolvedYes:null,source_url:t.source});
}
function checkExits(){
 S.trades.filter(function(t){return t.status==='open'}).forEach(function(t){
  var m=S.markets[t.ticker];if(!m||m.last==null)return;
  if(t.strategy==='volume-leader'||t.strategy==='manual')return; // hold to resolution
  var cur=t.side==='YES'?m.last:1-m.last;
  var move=cur-t.entry;
  if(move>=0.10)closeTrade(t,cur,'closed-take-profit');
  else if(move<=-0.10)closeTrade(t,cur,'closed-stop');
 });
}
function checkResolution(rec,raw){
 var result=(raw&&raw.result)||rec.result||'';
 if(result!=='yes'&&result!=='no')return;
 if(S.resolutions.some(function(r){return r.ticker===rec.ticker}))return;
 var r={ticker:rec.ticker,title:rec.title,topic:rec.topic,result:result,ts:Date.now(),settledTs:rec.settlement_ts||'',source:apiUrlFor(rec.ticker),synthetic:!!rec.synthetic};
 S.resolutions.unshift(r);
 S.trades.filter(function(t){return t.ticker===rec.ticker&&t.status==='open'}).forEach(function(t){
   t._resolvedYes=(result==='yes');
   closeTrade(t,(t.side==='YES')===(result==='yes')?1:0,'settled-'+result);
 });
 sbInsert('kalshi_resolutions',{market_ticker:r.ticker,resolved_yes:(result==='yes'),resolved_at:new Date(r.settledTs&&Date.parse(r.settledTs)||r.ts).toISOString(),source_url:r.source});
 var sys={id:'r'+r.ts,ticker:r.ticker,title:'RESOLVED '+result.toUpperCase()+': '+r.title,topic:r.topic,before:rec.last||0,after:rec.last||0,delta:0,basis:'official API result field',ts:r.ts,score:0,model:false,synthetic:!!r.synthetic,source:r.source,resolved:true};
 prependAlert(sys);
 lsSet();renderResolutions();renderMetrics();
}
function checkResolutionsSweep(){
 if(S.synthetic)return;
 apiGetData('/markets?status=settled&limit=100').then(function(j){
   (j.markets||[]).forEach(function(m){if(S.tracked[m.ticker]&&S.markets[m.ticker])checkResolution(S.markets[m.ticker],m)});
 }).catch(function(){});
}

/* ---------- Supabase sync (optional, best-effort, never blocks UI) ---------- */
function sbInsert(table,row){
 if(!S.settings.sync)return;
 var done=function(ok,msg){$('syncInfo').textContent=ok?'Supabase sync: ok ('+table+')':'Supabase sync unavailable: '+msg+' — data kept in browser + CSV.'};
 if(S.settings.sbUrl&&S.settings.sbKey){
   fetch(S.settings.sbUrl.replace(/\/+$/,'')+'/rest/v1/'+table,{method:'POST',headers:{'apikey':S.settings.sbKey,'Authorization':'Bearer '+S.settings.sbKey,'Content-Type':'application/json','Prefer':'return=minimal'},body:JSON.stringify(row)})
   .then(function(r){done(r.ok,'HTTP '+r.status+' (check RLS policy for anon role)').catch(function(){})}).catch(function(e){done(false,e.message)});
   return;
 }
 // server bridge (Vercel /api/sync) — service key lives only in server env
 fetch('/api/sync',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({table:table,row:row})})
 .then(function(r){return r.json().catch(function(){return{}}).then(function(j){done(r.ok,j&&j.error||'HTTP '+r.status)})}).catch(function(){/* static hosting: expected */});
}
function sbTickSelected(){
 if(!S.selected)return;var m=S.markets[S.selected];if(!m)return;
 sbInsert('kalshi_price_ticks',{market_ticker:m.ticker,observed_at:new Date().toISOString(),yes_bid:m.bid,yes_ask:m.ask,last_price:m.last,source_url:apiUrlFor(m.ticker)});
}

/* ---------- rendering ---------- */
function setConn(kind,text){var d=$('connDot');d.className='dot'+(kind==='ok'?' ok':kind==='bad'?' bad':'');$('connection').textContent=text}
function sparkSVG(m,w,h){
 w=w||86;h=h||22;
 if(!m.spark||m.spark.length<2){
   var a=m.last!=null?m.last:null,b=0.5;
   if(a==null)return '<span class="sub">no ticks</span>';
   var mid=h/2,y1=h-2-(a*(h-4)),y2=mid;
   return '<svg class="spark" width="'+w+'" height="'+h+'" aria-hidden="true"><line x1="2" y1="'+y1.toFixed(1)+'" x2="'+(w-2)+'" y2="'+y2.toFixed(1)+'" stroke="#8baeff" stroke-width="1.5" stroke-dasharray="3 2"/><circle cx="2" cy="'+y1.toFixed(1)+'" r="2" fill="#8baeff"/></svg>';
 }
 var ps=m.spark.map(function(s){return s.p});
 var lo=Math.min.apply(null,ps.concat([0])),hi=Math.max.apply(null,ps.concat([1]));
 var pts=m.spark.map(function(s,i){var x=2+i*(w-4)/(m.spark.length-1);var y=h-2-((s.p-lo)/(hi-lo||1))*(h-4);return x.toFixed(1)+','+y.toFixed(1)}).join(' ');
 var last=ps[ps.length-1],prev=ps[ps.length-2];
 var col=last>=prev?'#69d5a3':'#ff8585';
 return '<svg class="spark" width="'+w+'" height="'+h+'" aria-hidden="true"><polyline points="'+pts+'" fill="none" stroke="'+col+'" stroke-width="1.6"/><circle cx="'+(w-2)+'" cy="'+(h-2-((last-lo)/(hi-lo||1))*(h-4)).toFixed(1)+'" r="2.2" fill="'+col+'"/></svg>';
}
function renderTopics(){
 var grid=$('topicsGrid');grid.innerHTML='';
 var filter=S.settings._presetTopic||$('topicFilter').value||'';
 TOPICS.forEach(function(t){
   if(filter&&filter!==t.slug)return;
   var rows=S.order.map(function(x){return S.markets[x]}).filter(function(m){return m&&m.topic===t.slug}).slice(0,8);
   var div=document.createElement('section');div.className='topic';
   var html='<span style="font-size:17px">'+t.icon+'</span><h4>'+esc(t.label)+'</h4><div class="tcount">'+rows.length+' shown · top by $ notional</div>';
   if(!rows.length)html+='<div class="empty" style="padding:12px 4px"><strong>None loaded</strong>'+(S._seen?S._seen+' open markets scanned; none classified here yet.':'Waiting for discovery poll…')+'</div>';
   else{
     html+='<div class="tablewrap"><table><thead><tr><th>Market</th><th>YES</th><th>Δ poll</th><th>$24h</th><th>Tick</th></tr></thead><tbody>';
     rows.forEach(function(m){
       var prev=S.lastPrices[m.ticker];var d=(prev!=null&&m.last!=null)?m.last-prev:null;
       html+='<tr class="clickable" data-tick="'+esc(m.ticker)+'" title="'+esc(m.title)+'"><td style="max-width:150px"><span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+esc(m.title)+'</span>'+sparkSVG(m)+'</td>'+
       '<td>'+fmtC(m.last)+'</td><td class="'+(d==null?'':d>=0?'up':'down')+'">'+(d==null?'—':(d>=0?'+':'−')+Math.abs(d*100).toFixed(1)+'¢')+'</td>'+
       '<td>'+fmt$(m.dvol)+'</td><td class="sub">'+esc(m.close?fmtDT(Date.parse(m.close)):'—')+'</td></tr>';
     });
     html+='</tbody></table></div>';
   }
   div.innerHTML=html;grid.appendChild(div);
 });
 Array.prototype.forEach.call(grid.querySelectorAll('tr.clickable'),function(tr){tr.addEventListener('click',function(){selectMarket(tr.getAttribute('data-tick'))})});
 $('discPill').textContent=S._seen?('SCANNED '+S._seen+' OPEN'):'DISCOVERY PENDING';
 $('excludedNote').textContent=S._seen?('Scanned '+S._seen+' open demo markets; '+(S._excluded||0)+' fell outside the five requested topics and were excluded (counted, not listed — per scope). Demo-market counts will vary by time of day.'):'';
}
function renderMetrics(){
 $('mTracked').textContent=S.order.length?String(S.order.length):'—';
 $('mAlerts').textContent=String(S.alerts.filter(function(a){return !a.resolved}).length);
 var rp=0,op=0,any=false;
 S.trades.forEach(function(t){if(t.pnl!=null){rp+=t.pnl;any=true}var mk=tradeMark(t);if(t.status==='open'&&mk!=null)op+=mk});
 var el=$('mPnl');
 if(!S.trades.length){el.textContent='—';el.className=''}
 else{el.textContent=fmt$(Math.round((rp+op)*100)/100);el.className=(rp+op)>=0?'up':'down'}
 $('mOpen').textContent=String(S.trades.filter(function(t){return t.status==='open'}).length);
 $('mResolved').textContent=String(S.resolutions.length);
}
function renderTrades(){
 var tb=$('tradesBody');
 if(!S.trades.length){tb.innerHTML='<tr><td colspan="8" class="empty">No simulated trades yet. Auto-simulate is on by default — trades open on alerts.</td></tr>'}
 else{
   tb.innerHTML=S.trades.slice(0,30).map(function(t){
     var mk=t.status==='open'?tradeMark(t):t.pnl;
     return '<tr><td>'+fmtDT(t.ts)+'</td><td title="'+esc(t.title)+'">'+esc(t.ticker)+(t.synthetic?'<span class="tag synth">SYNTH</span>':'')+'</td><td>'+esc(t.strategy)+'</td><td>'+t.side+'</td><td>'+fmtC(t.entry)+'</td><td>'+t.contracts+'</td><td>'+esc(t.status)+(t.exit!=null?' @ '+fmtC(t.exit):'')+'</td><td class="'+(mk==null?'':mk>=0?'up':'down')+'">'+(mk==null?'—':fmt$(Math.round(mk*100)/100))+'</td></tr>';
   }).join('');
 }
 // strategy aggregate
 var agg={};
 S.trades.forEach(function(t){
   var a=agg[t.strategy]||(agg[t.strategy]={n:0,open:0,wins:0,settled:0,rp:0,op:0});
   a.n++;if(t.status==='open'){a.open++;var mk=tradeMark(t);if(mk!=null)a.op+=mk}
   if(t.pnl!=null){a.settled++;a.rp+=t.pnl;if(t.pnl>0)a.wins++}
 });
 var keys=Object.keys(agg);
 $('stratBody').innerHTML=keys.length?keys.map(function(k){var a=agg[k];return '<tr><td>'+esc(k)+'</td><td>'+a.n+'</td><td>'+a.open+'</td><td>'+(a.settled?Math.round(a.wins/a.settled*100)+'%':'—')+'</td><td class="'+(a.rp>=0?'up':'down')+'">'+fmt$(Math.round(a.rp*100)/100)+'</td><td class="'+(a.op>=0?'up':'down')+'">'+fmt$(Math.round(a.op*100)/100)+'</td></tr>'}).join(''):'<tr><td colspan="6" class="empty">No simulated trades yet.</td></tr>';
}
function renderResolutions(){
 var rb=$('resBody');
 $('resPill').textContent=S.resolutions.length+' RESOLVED';
 if(!S.resolutions.length){rb.innerHTML='<tr><td colspan="5" class="empty">No tracked market has resolved yet. Outcomes are never inferred from price.</td></tr>';return}
 rb.innerHTML=S.resolutions.slice(0,30).map(function(r){
   return '<tr><td title="'+esc(r.title)+'">'+esc(r.ticker)+'</td><td>'+esc(r.topic||'—')+'</td><td><b class="'+(r.result==='yes'?'up':'down')+'">'+esc(r.result.toUpperCase())+'</b></td><td>'+esc(r.settledTs?fmtDT(Date.parse(r.settledTs))+' (API)':fmtDT(r.ts)+' (observed)')+'</td><td><a href="'+esc(r.source)+'" target="_blank" rel="noreferrer">API ↗</a></td></tr>';
 }).join('');
}
function renderSelected(){
 var m=S.selected?S.markets[S.selected]:null;
 $('selEmpty').hidden=!!m;$('selBody').hidden=!m;
 if(!m){$('obPill').textContent='NO MARKET';return}
 $('obPill').textContent=m.synthetic?'SYNTHETIC':'LIVE';
 $('selTitle').textContent=m.title;
 $('selTicker').textContent=m.ticker+' · '+(m.topic||'unclassified')+' · event '+m.event_ticker+(m.synthetic?' · SYNTHETIC FEED':'');
 $('selLast').innerHTML=fmtC(m.last)+(m.basis?' <span class="sub">('+esc(m.basis)+')</span>':'');
 $('selBA').textContent=fmtC(m.bid)+' / '+fmtC(m.ask);
 $('selSpread').textContent=(m.bid!=null&&m.ask!=null)?fmtC(Math.max(0,m.ask-m.bid)):'—';
 $('selVol').textContent=fmt$(m.dvol);
 $('selNotional').textContent=fmt$(m.notional);
 $('selOI').textContent=m.oi==null?'—':m.oi.toLocaleString('en-US');
 $('selClose').textContent=m.close?fmtDT(Date.parse(m.close)):(m.settlement_ts?fmtDT(Date.parse(m.settlement_ts)):'—');
 $('selStatus').textContent=(m.status||'—')+(m.result?' · result: '+m.result:'');
 $('selApiLink').href=apiUrlFor(m.ticker);
 $('chartTitle').textContent='Price — '+m.ticker;
 $('chartSub').textContent=(m.title||'')+' · X=time · Y=YES price. Sector: '+(m.topic||'—');
}
function renderDynamic(){renderTopics();renderMetrics();renderTrades();renderSelected();checkExits()}
function renderAll(){renderDynamic();rebuildFeeds();renderResolutions()}

/* ---------- chart ---------- */
var chartPts=[];
function resolveSeries(m){
 return new Promise(function(res){
  if(m.series)return res(m.series);
  if(S.seriesCache[m.event_ticker])return res(S.seriesCache[m.event_ticker]);
  if(S.synthetic||!m.event_ticker)return res(m.event_ticker?m.event_ticker.split('-')[0]:'');
  apiGetData('/events?tickers='+encodeURIComponent(m.event_ticker)).then(function(j){
    var ev=j.events&&j.events[0];
    var s=(ev&&ev.series_ticker)||m.event_ticker.split('-')[0];
    S.seriesCache[m.event_ticker]=s;m.series=s;res(s);
  }).catch(function(){res(m.event_ticker.split('-')[0])});
 });
}
function loadCandles(){
 var m=S.markets[S.selected];if(!m)return Promise.resolve();
 if(S.synthetic){
   var by={};m.spark.forEach(function(s){var k=S.chartMode==='1h'?Math.floor(s.t/3600000):Math.floor(s.t/60000);by[k]={t:s.t,p:s.p}});
   S.candles=Object.keys(by).map(function(k){return by[k]}).sort(function(a,b){return a.t-b.t});
   S.candlesAt=Date.now();drawChart();return Promise.resolve();
 }
 return resolveSeries(m).then(function(series){
   var now=Math.floor(Date.now()/1000);
   var span=S.chartMode==='1h'?7*86400:3600;
   var period=S.chartMode==='1h'?60:1;
   var path='/series/'+encodeURIComponent(series)+'/markets/'+encodeURIComponent(m.ticker)+'/candlesticks?start_ts='+(now-span)+'&end_ts='+now+'&period_interval='+period;
   return apiGetData(path).then(function(j){
     S.candles=(j.candlesticks||[]).map(function(c){return {t:c.end_period_ts*1000,p:num(c.price&&c.price.close_dollars)}}).filter(function(x){return x.p!=null});
     S.candlesAt=Date.now();
     $('chartSrc').textContent='source: '+S.lastOkBase+' · '+period+'-min candles';
     drawChart();
   });
 }).catch(function(e){$('chartSrc').textContent='candles unavailable ('+e.message+') — showing live ticks';S.chartMode='tick';$('chartMode').value='tick';drawChart()});
}
function drawChart(){
 var cv=$('chart');if(!cv||!cv.getContext)return;
 var m=S.selected?S.markets[S.selected]:null;
 var dpr=window.devicePixelRatio||1;
 var rect=cv.getBoundingClientRect();
 if(rect.width<10)return;
 cv.width=rect.width*dpr;cv.height=rect.height*dpr;
 var c=cv.getContext('2d');c.setTransform(dpr,0,0,dpr,0,0);
 var W=rect.width,H=rect.height,pl=46,pr=14,pt=14,pb=30;
 var pw=W-pl-pr,ph=H-pt-pb;
 c.clearRect(0,0,W,H);
 c.font='10px system-ui';
 // grid + Y axis 0..100c
 [0,.25,.5,.75,1].forEach(function(v){
   var y=pt+ph*(1-v);
   c.strokeStyle=v===0?'#3a5578':'#24334b66';c.beginPath();c.moveTo(pl,y);c.lineTo(pl+pw,y);c.stroke();
   c.fillStyle='#92a3bb';c.fillText(Math.round(v*100)+'¢',8,y+3);
 });
 c.fillStyle='#92a3bb';c.fillText('YES price',4,10);
 var pts=[];
 if(m&&S.chartMode==='tick')pts=(m.spark||[]).map(function(s){return{t:s.t,p:s.p}});
 else if(m)pts=S.candles;
 chartPts=pts;
 if(!m||pts.length<2){
   c.strokeStyle='#52627a';c.beginPath();c.moveTo(pl,pt);c.lineTo(pl,pt+ph);c.lineTo(pl+pw,pt+ph);c.stroke();
   c.fillStyle='#92a3bb';c.textAlign='center';
   c.fillText(m?'Collecting price points — poll ticks accumulate every '+S.settings.pollSec+'s':'Select a market to start the chart',pl+pw/2,pt+ph/2);
   c.textAlign='left';
   c.fillText('time →',pl+pw-42,H-8);
   return;
 }
 var t0=pts[0].t,t1=pts[pts.length-1].t;if(t1===t0)t1=t0+1000;
 function X(t){return pl+(t-t0)/(t1-t0)*pw}
 function Y(p){return pt+ph*(1-Math.max(0,Math.min(1,p)))}
 // area + line
 var grad=c.createLinearGradient(0,pt,0,pt+ph);grad.addColorStop(0,'#62d7d055');grad.addColorStop(1,'#62d7d000');
 c.beginPath();pts.forEach(function(p,i){var x=X(p.t),y=Y(p.p);if(i===0)c.moveTo(x,y);else c.lineTo(x,y)});
 c.strokeStyle='#62d7d0';c.lineWidth=1.8;c.stroke();
 c.lineTo(X(t1),Y(0));c.lineTo(X(t0),Y(0));c.closePath();c.fillStyle=grad;c.fill();
 // alert markers for selected ticker
 if(m){
   c.fillStyle='#f4c56b';
   S.alerts.forEach(function(a){
     if(a.ticker!==m.ticker||a.ts<t0||a.ts>t1)return;
     var x=X(a.ts);c.beginPath();c.moveTo(x,pt+2);c.lineTo(x-4,pt+10);c.lineTo(x+4,pt+10);c.closePath();c.fill();
   });
 }
 // X labels (5)
 c.fillStyle='#92a3bb';
 for(var i=0;i<=4;i++){
   var tt=t0+(t1-t0)*i/4;var d=new Date(tt);
   var label=S.chartMode==='1h'?(d.getMonth()+1)+'/'+d.getDate()+' '+d.toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit',hour12:false}):d.toLocaleTimeString('en-US',{hour12:false});
   var lx=X(tt);c.fillText(label,Math.min(Math.max(pl+2,lx-24),pl+pw-48),H-10);
 }
 // last point
 var lp=pts[pts.length-1];
 c.beginPath();c.arc(X(lp.t),Y(lp.p),3.5,0,7);c.fillStyle='#fff';c.fill();
 c.fillStyle='#dbe7f7';c.fillText(fmtC(lp.p),Math.min(X(lp.t)+8,pl+pw-34),Y(lp.p)-6);
 // hover crosshair
 if(S.hoverIdx>=0&&S.hoverIdx<pts.length){
   var hp=pts[S.hoverIdx];
   c.strokeStyle='#8baeff88';c.beginPath();c.moveTo(X(hp.t),pt);c.lineTo(X(hp.t),pt+ph);c.stroke();
 }
}
function chartHover(e){
 var cv=$('chart');var rect=cv.getBoundingClientRect();
 var x=e.clientX-rect.left,y=e.clientY-rect.top;
 var tip=$('chartTip');
 if(!chartPts.length){tip.style.display='none';return}
 var pl=46,pr=14,pw=rect.width-pl-pr;
 var t0=chartPts[0].t,t1=chartPts[chartPts.length-1].t;
 var tt=t0+((x-pl)/pw)*(t1-t0);
 var best=-1,bd=1e18;
 chartPts.forEach(function(p,i){var d=Math.abs(p.t-tt);if(d<bd){bd=d;best=i}});
 S.hoverIdx=best;
 var p=chartPts[best];
 tip.style.display='block';
 tip.style.left=Math.min(x+12,rect.width-180)+'px';tip.style.top=Math.max(4,y-46)+'px';
 tip.innerHTML=fmtDT(p.t)+' '+fmtT(p.t)+'<br><b>'+fmtC(p.p)+'</b> YES';
 drawChart();
}

/* ---------- order book ---------- */
function refreshBook(force){
 var tk=S.selected;if(!tk)return;
 if(S.synthetic){
   var m=S.markets[tk];if(!m)return;
   renderBook({yes_dollars:[[String(Math.max(0,m._synthP-.06)),'120.00'],[String(Math.max(0,m._synthP-.02)),'340.00']],no_dollars:[[String(Math.max(0,1-(m._synthP+.06))),'95.00'],[String(Math.max(0,1-(m._synthP+.02))),'210.00']]},true);
   return;
 }
 if(!force&&S.boTicker===tk&&Date.now()-S._boAt<4000)return;
 apiGetData('/markets/'+encodeURIComponent(tk)+'/orderbook?depth=12').then(function(j){
   S.boTicker=tk;S._boAt=Date.now();
   renderBook(j.orderbook_fp||{},false);
 }).catch(function(e){$('obBody').innerHTML='<div class="empty"><strong>Order book unavailable</strong>'+esc(e.message)+' — retrying next poll.</div>'});
}
function renderBook(ob,synth){
 var yes=(ob.yes_dollars||[]).slice().reverse(); // API ascending → best bid last; show best first
 var no=(ob.no_dollars||[]).slice().reverse();
 function sideHTML(title,rows,cls){
   if(!rows.length)return '<div><h5 style="margin:4px 0;font-size:11px">'+title+'</h5><div class="sub">No bids</div></div>';
   var maxq=Math.max.apply(null,rows.map(function(r){return num(r[1])||0}));
   var h='<div><h5 style="margin:4px 0;font-size:11px">'+title+'</h5><table><thead><tr><th>Bid</th><th>Contracts</th><th>$ liq.</th><th></th></tr></thead><tbody>';
   rows.slice(0,8).forEach(function(r){
     var pr=num(r[0]),q=num(r[1]);
     h+='<tr><td>'+fmtC(pr)+'</td><td>'+(q!=null?q.toLocaleString('en-US'):'—')+'</td><td>'+fmt$(pr!=null&&q!=null?pr*q:null)+'</td><td><div class="barwrap"><div class="bar '+cls+'" style="width:'+(maxq?Math.max(3,(q/maxq)*100):0)+'%"></div></div></td></tr>';
   });
   return h+'</tbody></table></div>';
 }
 var bestYes=yes.length?num(yes[0][0]):null,bestNo=no.length?num(no[0][0]):null;
 var implied=(bestNo!=null)?'<div class="sub" style="margin-bottom:8px">Implied YES ask = 1 − best NO bid = <b>'+fmtC(1-bestNo)+'</b>'+(bestNo!=null&&bestYes!=null?' · spread ≈ '+fmtC(Math.max(0,(1-bestNo)-bestYes)):'')+'</div>':'';
 $('obBody').innerHTML=implied+'<div class="obgrid">'+sideHTML('YES bids',yes,'')+sideHTML('NO bids',no,'no')+'</div>'+(synth?'<div class="sub">Synthetic book</div>':'');
}

/* ---------- selection ---------- */
function selectMarket(tk){
 S.selected=tk;S.candles=[];S.candlesAt=0;S.hoverIdx=-1;
 if(S.markets[tk])S.tracked[tk]=true;
 renderSelected();refreshBook(true);
 if(S.chartMode!=='tick')loadCandles();else drawChart();
}

/* ---------- CSV export ---------- */
function downloadCSV(name,rows){
 var csv=rows.map(function(r){return r.map(function(v){var s=v==null?'':String(v);return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s}).join(',')}).join('\n');
 var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download=name;a.click();setTimeout(function(){URL.revokeObjectURL(a.href)},2000);
}

/* ---------- connection failure (honest, no fake data) ---------- */
function discoverFail(e){
 setConn('bad','Demo API unreachable from this browser ('+e.message+')');
 $('feedNoticeText').innerHTML='Could not reach '+BASES.map(function(b){return b.label}).join(' / ')+'. Causes: ad-blocker, TLS/network policy, or host blocking browser/CORS calls. The desk will keep retrying every '+S.settings.pollSec+'s. Options: (1) open the Vercel deployment where <code>/api/kalshi</code> proxies server-side, (2) set a proxy base in Settings, or (3) enable the clearly-labeled <b>Synthetic feed</b> to test the interface. No prices are fabricated in live mode.';
 $('discPill').textContent='CONNECTION FAILED';
}

/* ---------- wiring ---------- */
function applySettingsToUI(){
 $('setProxy').value=S.settings.proxy||'';$('setPoll').value=S.settings.pollSec;$('setStake').value=S.settings.stake;
 $('setWatch').value=S.settings.watch;$('setAutoSim').checked=!!S.settings.autoSim;$('setSound').checked=!!S.settings.sound;
 $('setSync').checked=!!S.settings.sync;$('setSbUrl').value=S.settings.sbUrl||'';$('setSbKey').value=S.settings.sbKey||'';
 if(S.settings._presetTopic){$('topicFilter').value=S.settings._presetTopic}
}
function restartLoops(){
 if(S.timer)clearInterval(S.timer);if(S.discTimer)clearInterval(S.discTimer);
 if(S.synthetic)return;
 S.timer=setInterval(poll,S.settings.pollSec*1000);
 S.discTimer=setInterval(function(){discover()},5*60000);
}
function setSynthetic(on){
 S.synthetic=on;
 $('synthBanner').hidden=!on;
 $('btnSynthetic').textContent='🧪 Synthetic feed: '+(on?'ON (not Kalshi)':'OFF');
 document.title=on?'SYNTHETIC · Kalshi Demo Desk':'Kalshi Demo · Live Market Desk';
 if(on){synthDiscover();renderAll();setConn('','Synthetic feed — NOT Kalshi data');selectMarket(S.order[0]);if(S.timer)clearInterval(S.timer);if(S.discTimer)clearInterval(S.discTimer);S.timer=setInterval(synthTick,2500)}
 else{if(S.timer)clearInterval(S.timer);S.markets={};S.order=[];S.tracked={};discover().then(function(){restartLoops();poll()})}
}
function init(){
 applySettingsToUI();
 // nav active state
 var preset=S.settings._presetTopic||'';
 Array.prototype.forEach.call(document.querySelectorAll('#topnav a[data-nav]'),function(a){if(a.getAttribute('data-nav')===preset)a.classList.add('active')});
 if(preset)$('heroBlock').querySelector('h2').innerHTML='See the move.<br>Check the book.<br>Paper-trade the reaction.'; // keep same hero copy pattern
 renderAll();
 $('btnLive').addEventListener('click',function(){
   S.running=!S.running;
   $('btnLive').textContent=S.running?'⏸ Pause live poll':'▶ Resume live poll';
   if(S.running){poll()}else setConn('','Paused by user');
 });
 $('btnRefresh').addEventListener('click',function(){if(S.synthetic){synthTick()}else{poll()}});
 $('btnSynthetic').addEventListener('click',function(){setSynthetic(!S.synthetic)});
 $('topicFilter').addEventListener('change',function(){S.settings._presetTopic=this.value;renderTopics();lsSet()});
 $('chartMode').addEventListener('change',function(){S.chartMode=this.value;S.hoverIdx=-1;if(this.value!=='tick')loadCandles();else drawChart()});
 $('chart').addEventListener('mousemove',chartHover);
 $('chart').addEventListener('mouseleave',function(){S.hoverIdx=-1;$('chartTip').style.display='none';drawChart()});
 window.addEventListener('resize',drawChart);
 $('simYes').addEventListener('click',function(){var m=S.markets[S.selected];if(m)openTrade(m,'manual','YES','manual paper buy')});
 $('simNo').addEventListener('click',function(){var m=S.markets[S.selected];if(m)openTrade(m,'manual','NO','manual paper buy')});
 $('clearSim').addEventListener('click',function(){if(window.confirm('Clear all simulated trades, alerts and resolutions stored in this browser?')){S.trades=[];S.alerts=[];S.resolutions=[];lsSet();renderAll();rebuildFeeds()}});
 $('expTrades').addEventListener('click',function(){
   var rows=[['opened_at','ticker','topic','strategy','side','entry_yes_price','contracts','status','exit_price','pnl_usd','source_url']];
   S.trades.slice().reverse().forEach(function(t){rows.push([new Date(t.ts).toISOString(),t.ticker,t.topic,t.strategy,t.side,t.entry,t.contracts,t.status,t.exit,t.pnl,t.source])});
   downloadCSV('kalshi-sim-trades.csv',rows);
 });
 $('expAlerts').addEventListener('click',function(){
   var rows=[['observed_at','ticker','topic','before','after','delta','basis','roi_score','model_selected','synthetic','source_url']];
   S.alerts.forEach(function(a){if(!a.resolved)rows.push([new Date(a.ts).toISOString(),a.ticker,a.topic,a.before,a.after,Math.round(a.delta*10000)/10000,a.basis,a.score,a.model,a.synthetic,a.source])});
   downloadCSV('kalshi-alerts.csv',rows);
 });
 $('expRes').addEventListener('click',function(){
   var rows=[['market_ticker','title','topic','result','resolved_at_api','observed_at','source_url']];
   S.resolutions.forEach(function(r){rows.push([r.ticker,r.title,r.topic,r.result,r.settledTs,new Date(r.ts).toISOString(),r.source])});
   downloadCSV('kalshi-resolutions.csv',rows);
 });
 $('btnSaveSettings').addEventListener('click',function(){
   S.settings.proxy=$('setProxy').value.trim();
   S.settings.pollSec=Math.min(60,Math.max(5,parseInt($('setPoll').value,10)||10));
   S.settings.stake=Math.min(10000,Math.max(1,parseFloat($('setStake').value)||10));
   S.settings.watch=Math.min(100,Math.max(0,parseInt($('setWatch').value,10)||60));
   S.settings.autoSim=$('setAutoSim').checked;S.settings.sound=$('setSound').checked;S.settings.sync=$('setSync').checked;
   S.settings.sbUrl=$('setSbUrl').value.trim();S.settings.sbKey=$('setSbKey').value.trim();
   lsSet();restartLoops();
   $('setMsg').textContent='saved '+fmtT(Date.now())+' — polling every '+S.settings.pollSec+'s';
   if(S.running&&!S.synthetic)poll();
 });
 // optional portfolio bridge probe (only present on proxy deployments)
 if(typeof fetch!=='undefined'&&(/vercel\.app$/.test(location.hostname)||location.hostname==='localhost')){
   fetch('/api/portfolio').then(function(r){return r.json().catch(function(){return{}})}).then(function(j){
     if(j&&j.configured)$('demoAcct').innerHTML='Bridge responded: '+esc(JSON.stringify(j).slice(0,300));
     else $('demoAcct').innerHTML='Proxy deployed; authenticated bridge not configured (set server env keys + rotate the pasted demo key first). Public prices work without a key.';
   }).catch(function(){$('demoAcct').innerHTML='Proxy deployed; no /api/portfolio bridge detected. Public prices work without a key. Authenticated demo trading needs the server signer in <code>server/</code>.'});
 }
 if(S.synthetic){setSynthetic(true);return}
 discover().then(function(){restartLoops();poll()});
 // seed chart empty-state
 drawChart();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
