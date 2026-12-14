(() => {
  'use strict';
  const BASE = 'https://external-api.demo.kalshi.co/trade-api/v2';
  const REFRESH_MS = 60000;
  const CATEGORY_PATTERNS = {
    gas: /\b(gasoline|gas prices?|pump prices?|regular gas|diesel prices?|fuel prices?)\b/i,
    elections: /\b(election|president|presidential|governor|senate|senator|congress|primary|ballot|nominee|electoral)\b/i,
    culture: /\b(culture|entertainment|movie|film|box office|music|album|artist|celebrity|tv show|television|award|grammy|oscar|emmy|pop star|streaming)\b/i,
    crypto: /\b(crypto|bitcoin|btc|ethereum|ether|solana|sol|token|blockchain)\b/i,
    golf: /\b(golf|pga|lpga|masters tournament|the open championship|us open golf|ryder cup)\b/i
  };
  const CATEGORY_NAMES = {gas:'Gas prices', elections:'Elections', culture:'Culture', crypto:'Crypto', golf:'Golf'};
  const $ = (selector) => document.querySelector(selector);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const num = (value) => { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : null; };
  const price = (value) => { const n=num(value); return n === null ? '—' : `$${n.toFixed(2)}`; };
  const quantity = (value) => { const n=num(value); return n === null ? '—' : new Intl.NumberFormat(undefined,{maximumFractionDigits:2}).format(n); };
  const asDollars = (market, key) => num(market[key]);
  const titleOf = (market) => market.title || market.subtitle || market.ticker || 'Untitled market';
  const textOf = (market) => `${market.title || ''} ${market.subtitle || ''} ${market.yes_sub_title || ''} ${market.no_sub_title || ''} ${market.ticker || ''} ${market.event_ticker || ''}`;
  const categoryOf = (market) => Object.keys(CATEGORY_PATTERNS).find(key => CATEGORY_PATTERNS[key].test(textOf(market))) || null;
  const linkFor = (ticker) => `${BASE}/markets/${encodeURIComponent(ticker)}`;
  const app = {markets:[], selected:null, alertCount:0, alertEvents:[], previous:new Map(), histories:new Map(), selectedTopic:'all', refreshTimer:null, loadToken:0, trades:[], cash:1000, seenAuto:new Set(), loadedPages:0, tracked:new Map(), resolutionCursor:0, resolutionBusy:false};
  const savePortfolio = () => { try { localStorage.setItem('kalshiDesk.paper.v1', JSON.stringify({trades:app.trades,cash:app.cash,seenAuto:[...app.seenAuto],tracked:[...app.tracked.values()]})); } catch (_) { /* Storage may be disabled or full; live API data still works. */ } };
  try { const saved=JSON.parse(localStorage.getItem('kalshiDesk.paper.v1')||'{}'); if(Array.isArray(saved.trades))app.trades=saved.trades; if(Number.isFinite(saved.cash))app.cash=saved.cash; if(Array.isArray(saved.seenAuto))app.seenAuto=new Set(saved.seenAuto); if(Array.isArray(saved.tracked))saved.tracked.forEach(item=>{if(item && item.ticker)app.tracked.set(item.ticker,item);}); } catch (_) { /* Ignore invalid local browser state; no server data is affected. */ }
  async function getJson(url) {
    const response=await fetch(url,{headers:{Accept:'application/json'},cache:'no-store'});
    if(!response.ok) throw new Error(`Kalshi API returned ${response.status}`);
    return response.json();
  }
  async function fetchOpenMarkets() {
    const collected=[]; let cursor=''; let pages=0;
    do {
      const query=new URLSearchParams({status:'open',limit:'1000'}); if(cursor)query.set('cursor',cursor);
      const body=await getJson(`${BASE}/markets?${query.toString()}`);
      const batch=Array.isArray(body.markets)?body.markets:[]; collected.push(...batch); pages++; cursor=body.cursor || '';
    } while(cursor && pages<5);
    const deduped=new Map(); collected.forEach(m=>{if(m && m.ticker)deduped.set(m.ticker,m);});
    app.loadedPages=pages; return [...deduped.values()].filter(m=>categoryOf(m));
  }
  const volumeOf=(m)=>num(m.volume_24h_fp ?? m.volume_24h);
  const spreadOf=(m)=>{const bid=asDollars(m,'yes_bid_dollars');const ask=asDollars(m,'yes_ask_dollars');return bid===null||ask===null?null:Math.max(0,ask-bid);};
  const liquidityOf=(m)=>{const bid=num(m.yes_bid_size_fp);const ask=num(m.yes_ask_size_fp);return (bid||0)+(ask||0);};
  const qualifies=(m)=>app.alertEvents.some(e=>e.ticker===m.ticker) && liquidityOf(m)>0 && spreadOf(m)!==null && spreadOf(m)<=0.10;
  function currentPrice(m) { return asDollars(m,'yes_bid_dollars'); }
  function initHistory(m) {
    const p=currentPrice(m); if(p===null)return;
    if(!app.histories.has(m.ticker))app.histories.set(m.ticker,[]);
    const h=app.histories.get(m.ticker); const now=Date.now();
    if(!h.length || now-h[h.length-1].time>1000 || h[h.length-1].value!==p)h.push({time:now,value:p});
    if(h.length>3000)h.splice(0,h.length-3000);
  }
  function createAlert(m, delta) {
    const event={ticker:m.ticker,title:titleOf(m),category:categoryOf(m),delta,price:currentPrice(m),time:Date.now(),spread:spreadOf(m),liquidity:liquidityOf(m)};
    app.alertEvents.unshift(event); if(app.alertEvents.length>250)app.alertEvents.length=250;
    app.alertCount++;
    const direction=delta>0?'up':'down';
    const all=$('#all-alerts');
    if(all){if(all.querySelector('.chat-empty'))all.innerHTML='';all.insertAdjacentHTML('beforeend',alertMarkup(event,false));all.scrollTop=all.scrollHeight;}
    updateWatchChat();
    if($('#nav-alert-count'))$('#nav-alert-count').textContent=String(app.alertCount);
    if($('#metric-alerts'))$('#metric-alerts').textContent=String(app.alertCount);
    if($('#auto-paper')?.checked)simulateAlertTrade(event,direction);
  }
  function alertMarkup(event, candidate) {
    const up=event.delta>0; const stamp=new Date(event.time).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'});
    return `<div class="alert-item"><div class="alert-time">${esc(stamp)}</div><div class="alert-text"><strong>${esc(CATEGORY_NAMES[event.category]||'Market')}</strong> · ${esc(event.title)}<br><span class="alert-change ${up?'change-up':'change-down'}">${up?'▲':'▼'} ${up?'+':''}${price(Math.abs(event.delta))}</span> YES bid · now ${price(event.price)}<span class="alert-context">${candidate?'Liquidity screen passed · heuristic only':'Source: Kalshi demo market record'} · <a href="${esc(linkFor(event.ticker))}" target="_blank" rel="noreferrer">${esc(event.ticker)} ↗</a></span></div></div>`;
  }
  function updateWatchChat() {
    const box=$('#select-alerts'); if(!box)return;
    const candidates=app.alertEvents.filter(e=>{const m=app.markets.find(x=>x.ticker===e.ticker);return m && qualifies(m);}).slice(0,80);
    box.innerHTML=candidates.length?candidates.map(e=>alertMarkup(e,true)).join(''):'<div class="chat-empty">No qualifying candidates yet. The filter is not an ROI prediction.</div>';
  }
  function signalFor(m) {
    const spread=spreadOf(m), liq=liquidityOf(m);
    const recent=app.alertEvents.find(e=>e.ticker===m.ticker);
    if(spread!==null && spread<=0.10 && liq>0 && recent)return {label:'Watch candidate',className:'status-chip'};
    if(recent)return {label:'Price alert',className:'status-chip'};
    return {label:'Tracking',className:'status-chip'};
  }
  function renderMarkets() {
    const body=$('#market-rows'); if(!body)return;
    const topic=app.selectedTopic;
    const markets=app.markets.filter(m=>topic==='all'||categoryOf(m)===topic).sort((a,b)=>(volumeOf(b)??-1)-(volumeOf(a)??-1)).slice(0,150);
    if($('#metric-markets'))$('#metric-markets').textContent=String(markets.length);
    if($('#metric-watch'))$('#metric-watch').textContent=String(markets.filter(qualifies).length);
    if($('#market-count'))$('#market-count').textContent=`${markets.length} contracts · ${app.loadedPages} API page${app.loadedPages===1?'':'s'} scanned`;
    if(!markets.length){body.innerHTML='<tr><td colspan="8" class="empty-cell">No matching open contracts were returned. Try another topic or refresh.</td></tr>';return;}
    body.innerHTML=markets.map(m=>{
      const cat=categoryOf(m), bid=m.yes_bid_dollars, ask=m.yes_ask_dollars, last=m.last_price_dollars;
      const signal=signalFor(m); const selected=app.selected===m.ticker?'selected':'';
      return `<tr class="market-row ${selected}" data-ticker="${esc(m.ticker)}"><td><div class="market-name">${esc(titleOf(m))}</div><div class="market-sub"><span class="topic-chip">${esc(CATEGORY_NAMES[cat])}</span>${esc(m.ticker)}${m.event_ticker?` · ${esc(m.event_ticker)}`:''}</div></td><td class="price-cell">${price(bid)}<span class="price-secondary">/ ${price(ask)}</span></td><td class="price-cell">${price(last)}</td><td>${volumeOf(m)===null?'—':quantity(volumeOf(m))}</td><td>${quantity(m.open_interest_fp ?? m.open_interest)}</td><td>${m.close_time?esc(new Date(m.close_time).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})):'—'}</td><td><span class="${signal.className}">${esc(signal.label)}</span></td><td><a class="source-link" href="${esc(linkFor(m.ticker))}" target="_blank" rel="noreferrer">API ↗</a></td></tr>`;
    }).join('');
    body.querySelectorAll('.market-row').forEach(row=>row.addEventListener('click',()=>selectMarket(row.dataset.ticker)));
    updateWatchChat();
  }
  function registerTrackedMarkets() {
    const ranked=app.markets.slice().sort((a,b)=>(volumeOf(b)??-1)-(volumeOf(a)??-1)).slice(0,200);
    const now=Date.now();
    for(const m of ranked){
      if(!app.tracked.has(m.ticker))app.tracked.set(m.ticker,{ticker:m.ticker,title:titleOf(m),category:categoryOf(m),lastPrice:currentPrice(m),status:m.status||'',result:'',checkedAt:now,createdAt:now});
      const item=app.tracked.get(m.ticker);item.title=titleOf(m);item.category=categoryOf(m);item.lastPrice=currentPrice(m);item.status=m.status||item.status;item.checkedAt=now;
    }
    if(app.selected){const selected=app.markets.find(m=>m.ticker===app.selected);if(selected&&!app.tracked.has(selected.ticker))app.tracked.set(selected.ticker,{ticker:selected.ticker,title:titleOf(selected),category:categoryOf(selected),lastPrice:currentPrice(selected),status:selected.status||'',result:'',checkedAt:now,createdAt:now});}
    if(app.tracked.size>500){const remove=[...app.tracked.values()].filter(m=>m.result==='yes'||m.result==='no').sort((a,b)=>(a.checkedAt||0)-(b.checkedAt||0));while(app.tracked.size>500&&remove.length)app.tracked.delete(remove.shift().ticker);}
    savePortfolio();renderResolutions();
  }
  async function updateTrackedMarkets() {
    if(app.resolutionBusy||!app.tracked.size)return;app.resolutionBusy=true;
    try{
      const entries=[...app.tracked.keys()];
      for(let i=0;i<entries.length;i+=50){
        const chunk=entries.slice(i,i+50);const data=await getJson(`${BASE}/markets?tickers=${encodeURIComponent(chunk.join(','))}`);const returned=Array.isArray(data.markets)?data.markets:[];const checkedAt=Date.now();
        for(const market of returned){if(!market.ticker)continue;const item=app.tracked.get(market.ticker);if(!item)continue;item.title=titleOf(market);item.category=categoryOf(market)||item.category;item.lastPrice=currentPrice(market);item.status=market.status||'';item.result=['yes','no'].includes(String(market.result||'').toLowerCase())?String(market.result).toLowerCase():'';item.checkedAt=checkedAt;if(item.result)settleTrades(item.ticker,item.result);}
      }
      savePortfolio();renderResolutions();
    }catch(_){/* Retain the last verified result/status and allow the next refresh to retry. */}
    finally{app.resolutionBusy=false;}
  }
  function renderResolutions(){
    const body=$('#resolution-rows');if(!body)return;const tracked=[...app.tracked.values()].sort((a,b)=>(b.checkedAt||0)-(a.checkedAt||0)).slice(0,100);
    if($('#resolution-status'))$('#resolution-status').textContent=`${app.tracked.size} tracked · ${tracked.filter(m=>m.result==='yes'||m.result==='no').length} resolved in this browser`;
    body.innerHTML=tracked.length?tracked.map(m=>`<tr><td><strong>${esc(m.title)}</strong><div class="market-sub">${esc(m.ticker)}</div></td><td>${CATEGORY_NAMES[m.category]||'—'}</td><td>${price(m.lastPrice)}</td><td>${esc(m.status||'')}</td><td>${m.result?esc(m.result.toUpperCase()):''}</td><td>${m.checkedAt?esc(new Date(m.checkedAt).toLocaleString()):''}</td><td><a href="${esc(linkFor(m.ticker))}" target="_blank" rel="noreferrer">Market API ↗</a></td></tr>`).join(''):'<tr><td colspan="7" class="empty-cell">Select a market or load the dashboard to begin tracking.</td></tr>';
  }
  function observeMarkets(next) {
    const now=Date.now();
    app.markets=next;
    for(const m of next){
      const tracked=app.tracked.get(m.ticker);
      if(tracked){tracked.title=titleOf(m);tracked.category=categoryOf(m);tracked.lastPrice=currentPrice(m);tracked.status=m.status||tracked.status;tracked.checkedAt=now;}

      const p=currentPrice(m); if(p===null)continue;
      initHistory(m);
      const prior=app.previous.get(m.ticker);
      if(prior!==undefined){const delta=p-prior;if(Math.abs(delta)>=0.10)createAlert(m,delta);}
      app.previous.set(m.ticker,p);
      app.histories.get(m.ticker)?.push({time:now,value:p});
    }
    app.markets=next;
    renderMarkets();
    registerTrackedMarkets();
    updateTrackedMarkets();
    drawChart();
  }
  async function refresh() {
    const token=++app.loadToken;
    if($('#live-state'))$('#live-state').textContent='Refreshing';
    try{
      const markets=await fetchOpenMarkets(); if(token!==app.loadToken)return;
      observeMarkets(markets);
      if($('#source-dot'))$('#source-dot').className='source-dot good';
      if($('#live-state'))$('#live-state').textContent='REST connected';
      if($('#updated-at'))$('#updated-at').textContent=`Updated ${new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'})}`;
    }catch(error){
      if($('#source-dot'))$('#source-dot').className='source-dot bad';
      if($('#live-state'))$('#live-state').textContent='Feed unavailable';
      if($('#market-rows')&&!app.markets.length)$('#market-rows').innerHTML=`<tr><td colspan="8" class="empty-cell">Kalshi demo API unavailable from this browser (${esc(error.message)}). Check API availability/CORS and retry.</td></tr>`;
      if($('#updated-at'))$('#updated-at').textContent='Last known data retained';
    }
  }
  async function selectMarket(ticker) {
    app.selected=ticker;const m=app.markets.find(x=>x.ticker===ticker);if(!m)return;
    registerTrackedMarkets();
    if($('#chart-title'))$('#chart-title').textContent=titleOf(m);
    if($('#depth-market'))$('#depth-market').textContent=ticker;
    if($('#load-depth'))$('#load-depth').disabled=false;
    renderMarkets();drawChart();await loadDepth(ticker);
  }
  async function loadDepth(ticker=app.selected) {
    if(!ticker)return;
    const yes=$('#depth-yes'), no=$('#depth-no');
    if(yes)yes.innerHTML='<div class="empty-small">Loading current bids…</div>';
    try{
      const data=await getJson(`${BASE}/markets/${encodeURIComponent(ticker)}/orderbook?depth=10`);
      const book=data.orderbook_fp||data.orderbook||{};
      const make=(levels)=>Array.isArray(levels)&&levels.length?levels.slice().reverse().map(pair=>`<div class="depth-row"><span>Bid level</span><span>${price(pair[0])}</span><span>${quantity(pair[1])}</span></div>`).join(''):'<div class="empty-small">No bid levels returned.</div>';
      if(yes)yes.innerHTML=make(book.yes_dollars||[]);if(no)no.innerHTML=make(book.no_dollars||[]);
    }catch(error){if(yes)yes.innerHTML=`<div class="empty-small">Orderbook unavailable: ${esc(error.message)}</div>`;if(no)no.innerHTML='<div class="empty-small">—</div>';}
  }
  function drawChart() {
    const canvas=$('#price-chart');if(!canvas)return;const context=canvas.getContext('2d');if(!context)return;
    const ratio=window.devicePixelRatio||1;const rect=canvas.getBoundingClientRect();if(rect.width<20)return;
    canvas.width=Math.round(rect.width*ratio);canvas.height=Math.round(rect.height*ratio);context.scale(ratio,ratio);
    const w=rect.width,h=rect.height,pad={l:42,r:9,t:10,b:25};context.clearRect(0,0,w,h);
    const history=app.histories.get(app.selected)||[];const seconds=Number($('#chart-window')?.value||3600);const cutoff=Date.now()-seconds*1000;const points=history.filter(p=>p.time>=cutoff);
    const empty=$('#chart-empty');if(points.length<1){if(empty)empty.style.display='grid';return;}if(empty)empty.style.display='none';
    const vals=points.map(p=>p.value), min=Math.max(0,Math.min(...vals)-.04), max=Math.min(1,Math.max(...vals)+.04), span=max-min||.1;
    context.font='9px DM Sans, sans-serif';context.textBaseline='middle';context.strokeStyle='#edf1ee';context.lineWidth=1;
    for(let i=0;i<4;i++){const y=pad.t+(h-pad.t-pad.b)*i/3;context.beginPath();context.moveTo(pad.l,y);context.lineTo(w-pad.r,y);context.stroke();context.fillStyle='#99a49e';context.textAlign='right';context.fillText(`$${(max-span*i/3).toFixed(2)}`,pad.l-7,y);}
    const start=points[0].time,end=Math.max(Date.now(),points[points.length-1].time),duration=Math.max(end-start,seconds*1000);
    context.strokeStyle='#29956b';context.lineWidth=2;context.beginPath();points.forEach((point,index)=>{const x=pad.l+(w-pad.l-pad.r)*(point.time-start)/duration;const y=pad.t+(h-pad.t-pad.b)*(1-(point.value-min)/span);if(index===0)context.moveTo(x,y);else context.lineTo(x,y);});context.stroke();
    context.fillStyle='#96a19b';context.textAlign='left';context.fillText(new Date(Math.max(cutoff,start)).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:seconds<=300?'2-digit':undefined}),pad.l,h-8);context.textAlign='right';context.fillText(new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:seconds<=300?'2-digit':undefined}),w-pad.r,h-8);
    if($('#chart-range'))$('#chart-range').textContent=`${points.length} observations · ${seconds>=3600?`${Math.round(seconds/3600)}h`:`${Math.round(seconds/60)||1}m`} window`;
  }
  function simulateAlertTrade(event,direction){
    const key=`${event.ticker}:${Math.floor(event.time/60000)}:${direction}`;if(app.seenAuto.has(key))return;
    const market=app.markets.find(m=>m.ticker===event.ticker);if(!market)return;
    const strategy=$('#strategy-select')?.value||'follow';let side=direction==='up'?'yes':'no';if(strategy==='fade')side=side==='yes'?'no':'yes';
    const entry=side==='yes'?asDollars(market,'yes_ask_dollars'):asDollars(market,'no_ask_dollars');
    if(entry===null||entry<=0||entry>=1||app.cash<entry)return;
    app.cash-=entry;
    app.trades.unshift({id:`${event.ticker}-${event.time}`,ticker:event.ticker,title:event.title,category:event.category,side,entry,contracts:1,cost:entry,strategy,openedAt:event.time,settled:false,result:null,pnl:null});
    app.seenAuto.add(key);if(app.seenAuto.size>1000)app.seenAuto=new Set([...app.seenAuto].slice(-700));savePortfolio();renderPortfolio();
  }
  function settleTrades(ticker,result){
    let changed=false;
    for(const trade of app.trades){if(trade.ticker!==ticker||trade.settled)continue;trade.settled=true;trade.result=result;const won=trade.side===result;const payout=won?trade.contracts:0;trade.pnl=payout-trade.cost;app.cash+=payout;changed=true;}
    if(changed){savePortfolio();renderPortfolio();}
  }
  function renderPortfolio(){
    const open=app.trades.filter(t=>!t.settled), settled=app.trades.filter(t=>t.settled), pnl=settled.reduce((sum,t)=>sum+(num(t.pnl)||0),0);
    if($('#paper-cash'))$('#paper-cash').textContent=price(app.cash);
    if($('#paper-open'))$('#paper-open').textContent=String(open.length);
    if($('#paper-settled'))$('#paper-settled').textContent=String(settled.length);
    if($('#paper-realized'))$('#paper-realized').textContent=price(pnl);
    if($('#metric-pnl'))$('#metric-pnl').textContent=price(pnl);
    const rows=$('#trade-rows');if(!rows)return;
    rows.innerHTML=app.trades.length?app.trades.slice(0,100).map(t=>`<tr><td><div class="market-name">${esc(t.title)}</div><div class="market-sub">${esc(t.ticker)}</div></td><td>${esc(t.side.toUpperCase())}</td><td>${price(t.entry)}</td><td>${quantity(t.contracts)}</td><td>${t.settled?'Settled':'Open'}</td><td>${t.settled?`${esc(t.result.toUpperCase())} · ${price(t.pnl)}`:'Awaiting result'}</td><td>${esc(t.strategy)}</td><td><a href="${esc(linkFor(t.ticker))}" target="_blank" rel="noreferrer">API ↗</a></td></tr>`).join(''):'<tr><td colspan="8" class="empty-cell">Paper trades will appear after eligible alerts.</td></tr>';
  }
  const page=document.body.dataset.page;
  if(page==='dashboard'){
    $('#topic-filter')?.addEventListener('change',e=>{app.selectedTopic=e.target.value;renderMarkets();});
    $('#chart-window')?.addEventListener('change',drawChart);
    $('#refresh-now')?.addEventListener('click',refresh);
    $('#load-depth')?.addEventListener('click',()=>loadDepth());
    $('#clear-watch')?.addEventListener('click',()=>{app.selectedTopic='all';if($('#topic-filter'))$('#topic-filter').value='all';renderMarkets();});
    $('#auto-paper')?.addEventListener('change',e=>{if(e.target.checked)app.alertEvents.slice(0,10).forEach(e=>simulateAlertTrade(e,e.delta>0?'up':'down'));});
    window.addEventListener('resize',drawChart);
    renderPortfolio();renderResolutions();refresh();app.refreshTimer=setInterval(refresh,REFRESH_MS);
  }
  if(page==='category'){
    const category=document.body.dataset.category;
    const title=$('#category-title');if(title)title.textContent=CATEGORY_NAMES[category]||'Topic';
    const desc=$('#category-description');if(desc)desc.textContent=`Open demo contracts automatically matched to the ${CATEGORY_NAMES[category]||'selected'} topic. Keyword matching is a convenience, not an official Kalshi category classification.`;
    const stat=$('#category-stat');if(stat)stat.textContent='Connecting to Kalshi demo REST API…';
    fetchOpenMarkets().then(markets=>{
      const matches=markets.filter(m=>categoryOf(m)===category).sort((a,b)=>(volumeOf(b)??-1)-(volumeOf(a)??-1));
      if(stat)stat.textContent=`${matches.length} open contracts found in the scanned pages · sorted by reported 24h contract volume`;
      const body=$('#category-rows');if(!body)return;
      body.innerHTML=matches.length?matches.map(m=>`<tr><td><strong>${esc(titleOf(m))}</strong><div class="market-sub">${esc(m.ticker)}${m.event_ticker?` · event ${esc(m.event_ticker)}`:''}</div></td><td>${price(m.yes_bid_dollars)} / ${price(m.yes_ask_dollars)}</td><td>${price(m.last_price_dollars)}</td><td>${volumeOf(m)===null?'':quantity(volumeOf(m))}</td><td>${m.close_time?esc(new Date(m.close_time).toLocaleString()):''}</td><td><a href="${esc(linkFor(m.ticker))}" target="_blank" rel="noreferrer">Official API row ↗</a></td></tr>`).join(''):'<tr><td colspan="6" class="category-empty">No open matching markets were returned. This may reflect limited scan depth or no matching contracts at refresh time.</td></tr>';
    }).catch(error=>{if(stat)stat.textContent=`Feed unavailable: ${error.message}`;const body=$('#category-rows');if(body)body.innerHTML='<tr><td colspan="6" class="category-empty">Could not load demo market data. See flagged limitations and retry later.</td></tr>';});
  }
})();
