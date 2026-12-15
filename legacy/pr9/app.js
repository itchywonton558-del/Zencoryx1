(() => {
  const baseUrls = [
    'https://external-api.demo.kalshi.co/trade-api/v2',
    'https://demo-api.kalshi.co/trade-api/v2'
  ];
  const storeKey = 'kalshi-monitor-paper-v1';
  const intervalMs = 30_000;
  const alertThreshold = 0.10;
  const topics = {
    gas: {label:'Gas prices', terms:/\b(gas|gasoline|crude oil|oil price|brent|wti|fuel|petrol)\b/i},
    elections: {label:'Elections', terms:/\b(election|president|presidential|senate|house race|governor|primary|vote|congress|candidate|democrat|republican)\b/i},
    culture: {label:'Culture', terms:/\b(movie|film|box office|music|album|grammy|oscar|emmy|celebrity|culture|tv show|television|award show)\b/i},
    crypto: {label:'Crypto', terms:/\b(crypto|bitcoin|btc|ethereum|ether|solana|dogecoin|doge|token)\b/i},
    golf: {label:'Golf', terms:/\b(golf|pga|masters|ryder cup|lpga|open championship|us open golf)\b/i}
  };
  const state = {base:baseUrls[0], markets:[], resolvedMarkets:[], selected:null, history:new Map(), previous:new Map(), alerts:[], shortlist:[], paper:loadPaper(), sortDesc:true, tick:0};
  const $ = id => document.getElementById(id);
  const money = n => Number.isFinite(n) ? '$' + n.toFixed(2) : '—';
  const num = n => Number.isFinite(n) ? new Intl.NumberFormat('en-US',{maximumFractionDigits:0}).format(n) : '—';
  const countText = n => Number.isFinite(n) ? new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(n) : '—';
  const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function loadPaper(){try{return JSON.parse(localStorage.getItem(storeKey))||{positions:[],realized:0,auto:false};}catch{return {positions:[],realized:0,auto:false};}}
  function savePaper(){try{localStorage.setItem(storeKey,JSON.stringify(state.paper));}catch{}}
  function displayPrice(m){
    for(const key of ['last_price_dollars','yes_bid_dollars','yes_ask_dollars','yes_price_dollars']){
      const value=Number(m?.[key]); if(Number.isFinite(value)&&value>=0&&value<=1)return value;
    }
    for(const key of ['last_price','yes_bid','yes_ask','yes_price']){
      const value=Number(m?.[key]); if(Number.isFinite(value)&&value>=0&&value<=100)return value/100;
    }
    return null;
  }
  function categoryFor(m){
    const raw=String(m.category||m.event_category||'').toLowerCase();
    const official={gas:'gas',elections:'elections',culture:'culture',entertainment:'culture',crypto:'crypto',golf:'golf'};
    if(official[raw]) return {key:official[raw],source:'API category'};
    const text=[m.title,m.subtitle,m.ticker,m.event_ticker].filter(Boolean).join(' ');
    for(const [key,item] of Object.entries(topics)) if(item.terms.test(text)) return {key,source:'title/ticker keyword match'};
    return null;
  }
  function getMarkets(payload){
    if(Array.isArray(payload?.markets))return payload.markets;
    if(Array.isArray(payload?.data?.markets))return payload.data.markets;
    return [];
  }
  async function requestMarkets(base,status='open'){
    const all=[]; let cursor='';
    for(let page=0;page<3;page++){
      const params=new URLSearchParams({status,limit:'1000'}); if(cursor)params.set('cursor',cursor);
      const response=await fetch(`${base}/markets?${params}`,{headers:{Accept:'application/json'},cache:'no-store'});
      if(!response.ok)throw new Error(`Public market request returned HTTP ${response.status}`);
      const json=await response.json(); all.push(...getMarkets(json)); cursor=json.cursor||json.data?.cursor||'';
      if(!cursor)break;
    }
    return all;
  }
  async function refresh(){
    if(!$('marketRows'))return;
    $('connectionLabel').textContent='Refreshing public markets';
    let failure;
    for(const base of baseUrls){
      try{
        const raw=await requestMarkets(base,'open');
        const needSettlements=state.paper.positions.some(p=>p.status==='open');
        const settled=needSettlements?await requestMarkets(base,'settled'):[]; state.base=base;
        state.markets=raw.map(m=>({...m,_topic:categoryFor(m)})).filter(m=>m._topic);
        state.resolvedMarkets=settled.map(m=>({...m,_topic:categoryFor(m)})).filter(m=>m._topic);
        state.tick++;
        updateMarkets(); observePrices(); settlePaper();
        $('connectionLabel').textContent='Demo REST connected'; $('updatedAt').textContent=`Snapshot ${new Date().toLocaleTimeString()}`;
        $('apiLed').classList.remove('off'); $('dataMode').textContent='PUBLIC REST';
        return;
      }catch(error){failure=error;}
    }
    $('connectionLabel').textContent='Demo API unavailable'; $('updatedAt').textContent='Network/CORS or API error'; $('apiLed').classList.add('off'); $('dataMode').textContent='OFFLINE';
    if(!$('marketRows').dataset.loaded) $('marketRows').innerHTML=`<tr><td colspan="7" class="empty-cell">Could not load public demo markets.<br><small>${escapeHtml(failure?.message||'Unknown request error')} · Check the demo API host or browser network policy.</small><br><button class="quiet-button" id="retryButton">Retry</button></td></tr>`;
    document.getElementById('retryButton')?.addEventListener('click',refresh);
  }
  function normalizedVolume(m){
    for(const k of ['volume_24h_fp','volume_24h','volume24h']){const n=Number(m[k]);if(Number.isFinite(n)&&n>=0)return n;}
    return null;
  }
  function openInterest(m){
    for(const k of ['open_interest_fp','open_interest']){const n=Number(m[k]);if(Number.isFinite(n)&&n>=0)return n;}
    return null;
  }
  function marketHref(m){const t=encodeURIComponent(m.ticker||'');return t?`${state.base}/markets/${t}`:`${state.base}/markets`;}
  function updateMarkets(){
    const selectedTopic=$('topicFilter')?.value||'all';
    let rows=state.markets.filter(m=>selectedTopic==='all'||m._topic?.key===selectedTopic);
    rows.sort((a,b)=>{const av=normalizedVolume(a),bv=normalizedVolume(b);if(av==null&&bv==null)return String(a.ticker).localeCompare(String(b.ticker));if(av==null)return 1;if(bv==null)return -1;return state.sortDesc?bv-av:av-bv;});
    const tbody=$('marketRows');
    if(!rows.length){tbody.innerHTML=`<tr><td colspan="7" class="empty-cell">No verified open markets were returned for this topic.<br><small>Blank rows are not filled with sample data.</small></td></tr>`;} else {
      tbody.innerHTML=rows.slice(0,100).map(m=>{
        const p=displayPrice(m),v=normalizedVolume(m),oi=openInterest(m),name=m.title||m.subtitle||m.ticker||'Untitled market',key=m._topic?.key||'';
        return `<tr data-ticker="${escapeHtml(m.ticker)}" class="market-row"><td><div class="market-title">${escapeHtml(name)}</div><div class="market-sub">${escapeHtml(m.ticker||'')}</div></td><td><span class="topic-chip ${key}">${escapeHtml(topics[key]?.label||'')}</span></td><td class="price-val">${p==null?'—':money(p)}</td><td class="volume-val">${countText(v)}</td><td class="volume-val">${countText(oi)}</td><td class="book-val"><button class="text-button book-button" data-ticker="${escapeHtml(m.ticker)}">View book</button></td><td><a class="market-link" target="_blank" rel="noopener noreferrer" href="${marketHref(m)}">Official data ↗</a></td></tr>`;
      }).join('');
    }
    tbody.dataset.loaded='true'; $('marketCount').textContent=num(rows.length); $('resultCount').textContent=`Showing ${Math.min(rows.length,100)} of ${num(rows.length)} matching open markets`;
    tbody.querySelectorAll('.market-row').forEach(row=>row.addEventListener('click',e=>{if(e.target.closest('a,button'))return;selectMarket(row.dataset.ticker);}));
    tbody.querySelectorAll('.book-button').forEach(button=>button.addEventListener('click',()=>selectMarket(button.dataset.ticker,true)));
    const topic=$('topicFilter').value; $('eventsHeading').textContent=topic==='all'?'Highest activity markets':`Highest activity · ${topics[topic]?.label||topic}`;
  }
  function observePrices(){
    const now=Date.now();
    for(const m of state.markets){
      const price=displayPrice(m); if(price==null||!m.ticker)continue;
      const prev=state.previous.get(m.ticker);
      const points=state.history.get(m.ticker)||[]; points.push({t:now,p:price}); if(points.length>240)points.shift(); state.history.set(m.ticker,points);
      if(prev!=null&&Math.abs(price-prev)>=alertThreshold){
        const alert={ticker:m.ticker,title:m.title||m.ticker,topic:m._topic?.key||'',from:prev,to:price,delta:price-prev,time:now,href:marketHref(m)};
        state.alerts.unshift(alert); state.alerts=state.alerts.slice(0,80);
        if(['gas','elections','culture','crypto','golf'].includes(alert.topic)){state.shortlist.unshift(alert);state.shortlist=state.shortlist.slice(0,60);}
        if(state.paper.auto && alert.delta>=alertThreshold) makePaperTrade(m,price,alert);
      }
      state.previous.set(m.ticker,price);
    }
    if(state.selected)drawChart(); renderFeeds(); updatePortfolio();
  }
  async function selectMarket(ticker,loadBook=false){
    const market=state.markets.find(m=>m.ticker===ticker); if(!market)return;
    state.selected=ticker; $('chartTitle').textContent=market.title||ticker; drawChart();
    await fetchBook(ticker);
  }
  function parseLevels(book,side,isDollarSide=false){
    const raw=book?.[side];
    if(!Array.isArray(raw))return [];
    return raw.map(level=>{
      if(Array.isArray(level)){
        const quoted=Number(level[0]),qty=Number(level[1]);
        if(!Number.isFinite(quoted)||!Number.isFinite(qty))return null;
        return {price:isDollarSide?quoted:quoted/100,qty};
      }
      if(level&&typeof level==='object'){
        const dollarField=level.price_dollars??level.yes_price_dollars;
        const rawPrice=Number(dollarField??level.price);
        const q=Number(level.quantity_fp??level.quantity??level.count??level.contracts);
        if(!Number.isFinite(rawPrice)||!Number.isFinite(q))return null;
        return {price:dollarField!=null?rawPrice:(isDollarSide?rawPrice:rawPrice/100),qty:q};
      }
      return null;
    }).filter(x=>x&&x.price>=0&&x.price<=1&&x.qty>=0).reverse().slice(0,8);
  }
  async function fetchBook(ticker){
    const info=$('bookInfo'); if(!info)return;
    info.innerHTML='<div class="book-loading">Loading order book…</div>';
    try{
      const r=await fetch(`${state.base}/markets/${encodeURIComponent(ticker)}/orderbook?depth=10`,{headers:{Accept:'application/json'},cache:'no-store'});
      if(!r.ok)throw new Error(`HTTP ${r.status}`);
      const json=await r.json(); const book=json.orderbook_fp||json.orderbook||json.data?.orderbook_fp||json.data?.orderbook||{};
      const yes=Array.isArray(book.yes_dollars)?parseLevels(book,'yes_dollars',true):parseLevels(book,'yes');
      const no=Array.isArray(book.no_dollars)?parseLevels(book,'no_dollars',true):parseLevels(book,'no');
      if(!yes.length&&!no.length){info.innerHTML='<div class="book-loading">Order book has no parseable price levels or is empty.</div>';return;}
      const render=(levels,label)=>`<div class="book-side"><b>${label} bids</b>${levels.length?levels.map(l=>`<div><span>${money(l.price)}</span><span>${countText(l.qty)} contracts</span></div>`).join(''):'<small>No levels returned</small>'}</div>`;
      info.innerHTML=render(yes,'YES')+render(no,'NO');
    }catch(error){info.innerHTML=`<div class="book-loading">Order book unavailable: ${escapeHtml(error.message)}.</div>`;}
  }
  function drawChart(){
    const svg=$('priceChart'); if(!svg||!state.selected)return;
    const all=state.history.get(state.selected)||[]; let factor=$('chartRange').value; let windowMs=factor==='seconds'?60_000:factor==='hours'?3_600_000:300_000;
    const maxPoints=Number($('chartLength').value)||60; let points=all.filter(x=>x.t>=Date.now()-windowMs).slice(-maxPoints);
    if(points.length<2){svg.innerHTML='<text x="360" y="110" text-anchor="middle" class="chart-placeholder">Collecting live samples while this tab is open</text>';return;}
    const W=720,H=220,pad={l:47,r:13,t:14,b:20},min=Math.max(0,Math.min(...points.map(x=>x.p))-.035),max=Math.min(1,Math.max(...points.map(x=>x.p))+.035),range=Math.max(max-min,.01);
    const xy=points.map((x,i)=>({x:pad.l+i/(points.length-1)*(W-pad.l-pad.r),y:pad.t+(max-x.p)/range*(H-pad.t-pad.b),p:x.p,t:x.t}));
    const path=xy.map((x,i)=>`${i?'L':'M'}${x.x.toFixed(1)},${x.y.toFixed(1)}`).join(' '), area=`${path} L ${xy.at(-1).x},${H-pad.b} L ${xy[0].x},${H-pad.b} Z`;
    const grid=[0,1,2,3].map(i=>{const y=pad.t+i*(H-pad.t-pad.b)/3, v=max-i*range/3;return `<line x1="${pad.l}" y1="${y}" x2="${W-pad.r}" y2="${y}" stroke="#252e35" stroke-dasharray="3 5"/><text x="${pad.l-8}" y="${y+3}" text-anchor="end" fill="#75828a" font-size="9" font-family="DM Mono">${money(v)}</text>`;}).join('');
    svg.innerHTML=`${grid}<path d="${area}" fill="url(#fill)" opacity=".65"/><defs><linearGradient id="fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#56d5a0" stop-opacity=".18"/><stop offset="100%" stop-color="#56d5a0" stop-opacity="0"/></linearGradient></defs><path d="${path}" fill="none" stroke="#6ce1b1" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${xy.at(-1).x}" cy="${xy.at(-1).y}" r="3.5" fill="#6ce1b1" stroke="#102018" stroke-width="2"/>`;
    $('chartLatest').textContent=`${money(points.at(-1).p)} · ${new Date(points.at(-1).t).toLocaleTimeString()}`;
    $('axisStart').textContent=new Date(points[0].t).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:factor==='seconds'?'2-digit':undefined});
    $('axisEnd').textContent=new Date(points.at(-1).t).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:factor==='seconds'?'2-digit':undefined});
  }
  function feedHtml(items){
    if(!items.length)return '<div class="feed-empty">Waiting for qualifying price changes.<small>Alerts compare consecutive snapshots from this tab only.</small></div>';
    return items.map(a=>`<div class="feed-item"><div class="feed-item-head"><span class="move-badge ${a.delta>0?'up':'down'}">${a.delta>0?'▲':'▼'} ${a.delta>0?'+':''}${money(a.delta)}</span><span class="feed-time">${new Date(a.time).toLocaleTimeString()}</span></div><div class="feed-market">${escapeHtml(a.title)}</div><div class="feed-detail">${money(a.from)} → ${money(a.to)} · ${escapeHtml(topics[a.topic]?.label||'Market')}</div><a class="feed-source" href="${a.href}" target="_blank" rel="noopener noreferrer">Official market data ↗</a></div>`).join('');
  }
  function renderFeeds(){
    const all=$('allFeed'), shortlist=$('shortlistFeed');
    if(all){all.innerHTML=feedHtml(state.alerts.slice(0,30));$('allFeedCount').textContent=state.alerts.length;}
    if(shortlist){shortlist.innerHTML=state.shortlist.length?state.shortlist.slice(0,20).map(a=>feedHtml([a])).join(''):'<div class="feed-empty">No qualifying shortlist signals yet.<small>Topic matched from market metadata or title/ticker. Not an ROI prediction.</small></div>';}
    $('alertCount').textContent=state.alerts.length;
  }
  function makePaperTrade(m,price,alert){
    const id=`${m.ticker}-${alert.time}`;
    if(state.paper.positions.some(p=>p.id===id))return;
    state.paper.positions.push({id,ticker:m.ticker,title:m.title||m.ticker,topic:m._topic?.key||'',side:'YES',price,qty:1,opened:alert.time,status:'open',href:marketHref(m)}); savePaper();
    addPaperNotice(m,price);
  }
  function addPaperNotice(m,price){
    const a={ticker:m.ticker,title:`Paper buy YES · ${m.title||m.ticker}`,topic:m._topic?.key||'',from:price,to:price,delta:0,time:Date.now(),href:marketHref(m)};
    state.shortlist.unshift(a); state.shortlist=state.shortlist.slice(0,60);renderFeeds();
  }
  function settlePaper(){
    for(const position of state.paper.positions){
      if(position.status!=='open')continue;
      const m=state.resolvedMarkets.find(x=>x.ticker===position.ticker);
      if(!m)continue;
      const result=String(m.result||m.settlement_value||'').toLowerCase();
      if(!['yes','no'].includes(result))continue;
      const payout=result==='yes'?1:0;position.status='settled';position.result=result;position.closed=Date.now();position.pnl=(payout-position.price)*position.qty;state.paper.realized+=position.pnl;
    }
    savePaper();
  }
  function updatePortfolio(){
    if(!$('pnlValue'))return;
    const open=state.paper.positions.filter(p=>p.status==='open').reduce((sum,p)=>{const m=state.markets.find(x=>x.ticker===p.ticker);const current=m?displayPrice(m):null;return sum+(current==null?0:(current-p.price)*p.qty);},0);
    const total=state.paper.realized+open;
    $('pnlValue').textContent=(total>=0?'+':'')+money(total); $('pnlValue').style.color=total>=0?'var(--mint)':'var(--red)';
    const cost=state.paper.positions.filter(p=>p.status==='open').reduce((s,p)=>s+p.price*p.qty,0);$('paperCost').textContent=money(cost);
    $('autoPaper').checked=!!state.paper.auto;
  }
  function init(){
    if(document.body.dataset.page==='resolved'){initResolvedPage();return;}
    if(!$('marketRows')){initTopicPage();return;}
    const now=new Date();$('todayLabel').textContent=now.toLocaleDateString([], {weekday:'long',month:'long',day:'numeric'});$('localClock').textContent=now.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',timeZoneName:'short'});
    $('topicFilter').addEventListener('change',updateMarkets);
    $('sortToggle').addEventListener('click',()=>{state.sortDesc=!state.sortDesc;$('sortToggle').textContent=state.sortDesc?'Volume ↓':'Volume ↑';updateMarkets();});
    $('refreshButton').addEventListener('click',refresh); $('chartRange').addEventListener('change',drawChart);$('chartLength').addEventListener('change',drawChart);
    $('autoPaper').addEventListener('change',e=>{state.paper.auto=e.target.checked;savePaper();});
    $('resetPaper').addEventListener('click',()=>{if(confirm('Clear this browser session’s paper positions and simulated P&L?')){state.paper={positions:[],realized:0,auto:false};savePaper();updatePortfolio();renderFeeds();}});
    updatePortfolio(); refresh(); setInterval(refresh,intervalMs);
    window.addEventListener('storage',e=>{if(e.key===storeKey){state.paper=loadPaper();updatePortfolio();}});
  }
  function settledTimeValue(value){
    if(value==null||value==='')return 0;
    const numeric=Number(value);
    if(Number.isFinite(numeric))return numeric<1e12?numeric*1000:numeric;
    const parsed=Date.parse(value);return Number.isFinite(parsed)?parsed:0;
  }
  function settledTimeLabel(value){
    const timestamp=settledTimeValue(value);
    return timestamp?new Date(timestamp).toLocaleString():'—';
  }
  function initResolvedPage(){
    const body=$('resolvedRows');if(!body)return;
    loadResolvedPage(body);
  }
  async function loadResolvedPage(body){
    let error;
    for(const base of baseUrls){
      try{
        const rows=await requestMarkets(base,'settled');state.base=base;
        const markets=rows.map(m=>({...m,_topic:categoryFor(m)})).filter(m=>m._topic);
        markets.sort((a,b)=>settledTimeValue(b)-settledTimeValue(a));
        body.innerHTML=markets.length?markets.slice(0,300).map(m=>{
          const result=String(m.result??m.market_result??'').trim();
          const settled=settledTimeLabel(m.settlement_ts??m.settled_time);
          const status=String(m.status??'');
          return `<tr><td><div class="market-title">${escapeHtml(m.title||m.ticker||'Untitled market')}</div><div class="market-sub">${escapeHtml(m.ticker||'')}</div></td><td><span class="topic-chip ${escapeHtml(m._topic.key)}">${escapeHtml(topics[m._topic.key]?.label||'')}</span></td><td>${escapeHtml(status)}</td><td>${escapeHtml(result)}</td><td>${escapeHtml(settled)}</td><td><a class="market-link" href="${marketHref(m)}" target="_blank" rel="noopener">Official data ↗</a></td></tr>`;
        }).join(''):'<tr><td colspan="6" class="empty-cell">No matching settled markets were returned by the public demo API.<br><small>No resolution values are inferred.</small></td></tr>';
        $('resolvedStatus').textContent=`Public demo snapshot · ${markets.length} matching settled market${markets.length===1?'':'s'} returned · ${new Date().toLocaleTimeString()}`;return;
      }catch(e){error=e;}
    }
    body.innerHTML=`<tr><td colspan="6" class="empty-cell">Could not load settled markets: ${escapeHtml(error?.message||'Unknown error')}</td></tr>`;
    $('resolvedStatus').textContent='Settled market data unavailable';
  }
  function initTopicPage(){
    const topic=document.body.dataset.topic;if(!topic)return;
    const filter=$('topicFilter'); if(filter)filter.value=topic;
    const body=$('topicRows'); if(!body)return;
    fetchTopic(topic,body);
  }
  async function fetchTopic(topic,body){
    for(const base of baseUrls){try{const raw=await requestMarkets(base);state.base=base;const matches=raw.map(m=>({...m,_topic:categoryFor(m)})).filter(m=>m._topic?.key===topic);
      matches.sort((a,b)=>(normalizedVolume(b)??-1)-(normalizedVolume(a)??-1));
      body.innerHTML=matches.length?matches.slice(0,100).map(m=>`<tr><td><div class="market-title">${escapeHtml(m.title||m.subtitle||m.ticker||'Untitled market')}</div><div class="market-sub">${escapeHtml(m.ticker||'')}</div></td><td>${displayPrice(m)==null?'—':money(displayPrice(m))}</td><td>${num(normalizedVolume(m))}</td><td>${num(openInterest(m))}</td><td><a class="market-link" href="${marketHref(m)}" target="_blank" rel="noopener">Official data ↗</a></td></tr>`).join(''):'<tr><td colspan="5" class="empty-cell">No matching open markets returned by the demo API.</td></tr>';
      $('topicStatus').textContent=`Public snapshot · ${matches.length} open market${matches.length===1?'':'s'} returned · refreshed ${new Date().toLocaleTimeString()}`;return;
    }catch(error){failure=error;}}
    body.innerHTML=`<tr><td colspan="5" class="empty-cell">Market data unavailable: ${escapeHtml(failure?.message||'Unknown error')}</td></tr>`;
  }
  let failure;
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
