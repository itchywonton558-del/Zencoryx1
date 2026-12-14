(() => {
  'use strict';
  const API = 'https://external-api.demo.kalshi.co/trade-api/v2';
  const DOCS = {
    markets: 'https://docs.kalshi.com/api-reference/market/get-markets',
    market: 'https://docs.kalshi.com/api-reference/market/get-market',
    orderbook: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook',
    keys: 'https://docs.kalshi.com/getting_started/api_keys',
    environments: 'https://docs.kalshi.com/getting_started/api_environments',
    websocket: 'https://docs.kalshi.com/getting_started/quick_start_websockets',
    orders: 'https://docs.kalshi.com/getting_started/quick_start_create_order',
    rateLimits: 'https://docs.kalshi.com/getting_started/rate_limits',
    settlement: 'https://docs.kalshi.com/api-reference/market/get-market'
  };
  const CATEGORIES = {
    gas: {label:'Gas prices', icon:'◉', terms:/\b(gasoline|gas prices?|crude|oil prices?|wti|brent|henry hub|natural gas|diesel|eia)\b/i},
    elections: {label:'Elections', icon:'◎', terms:/\b(election|president|presidential|senate|congress|governor|mayor|primary|democrat|republican|nominee|vote|midterm)\b/i},
    culture: {label:'Culture', icon:'✳', terms:/\b(grammy|oscar|academy awards|emmy|celebrity|box office|movie|film|music|album|spotify|taylor swift|culture|entertainment|tv show)\b/i},
    crypto: {label:'Crypto', icon:'₿', terms:/\b(bitcoin|btc|ethereum|ether|eth|solana|crypto|cryptocurrency|dogecoin|xrp|token)\b/i},
    golf: {label:'Golf', icon:'◌', terms:/\b(golf|pga|masters|ryder cup|the open|us open golf|pga championship|lpga|golfer)\b/i}
  };
  const PAGE_CATEGORY = document.body.dataset.category || 'all';
  const ROOT = PAGE_CATEGORY === 'all' ? './' : '../';
  const PAGE_NAMES = {all:'Overview',gas:'Gas prices',elections:'Elections',culture:'Culture',crypto:'Crypto',golf:'Golf'};
  const el = id => document.getElementById(id);
  const n = (v, fallback=0) => { const x = Number(v); return Number.isFinite(x) ? x : fallback; };
  const price = v => { if (v === null || v === undefined || v === '') return null; const x = Number(v); return Number.isFinite(x) ? x : null; };
  const dollars = x => x === null || x === undefined ? '—' : `$${x.toFixed(2)}`;
  const formatNumber = x => Number.isFinite(Number(x)) ? Number(x).toLocaleString('en-US',{maximumFractionDigits:0}) : '—';
  const formatSigned = x => `${x>=0?'+':'−'}$${Math.abs(x).toFixed(2)}`;
  const isoNow = () => new Date().toISOString();
  const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const storage = {
    get(key, fallback) { try { const v=JSON.parse(localStorage.getItem(`signaldesk:${key}`)); return v ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(`signaldesk:${key}`,JSON.stringify(value)); } catch {} }
  };
  let markets = [], cursor = '', selectedTicker = '', selectedCategory = PAGE_CATEGORY, refreshTimer, polling = false, sortDesc = true;
  let history = storage.get('history',{}), alerts = storage.get('alerts',[]), trades = storage.get('trades',[]), positions = storage.get('positions',[]), resolved = storage.get('resolved',[]);
  let cash = storage.get('cash',10000), autoPaper = storage.get('auto',false), alertCount = 0;
  const RANGE_MS = {seconds:5*60*1000, minutes:60*60*1000, hours:24*60*60*1000};
  let chartRange = 'minutes';

  function classify(m) {
    const text = `${m.title} ${m.subtitle} ${m.event_title} ${m.event_subtitle} ${m.ticker} ${m.event_ticker} ${m.series_ticker}`;
    for (const [key, spec] of Object.entries(CATEGORIES)) if(spec.terms.test(text)) return key;
    return '';
  }
  function midpoint(m) {
    const b=price(m.yes_bid_dollars), a=price(m.yes_ask_dollars), last=price(m.last_price_dollars);
    if (b !== null && a !== null) return (b+a)/2;
    if (last !== null) return last;
    if (b !== null) return b;
    if (a !== null) return a;
    const bidC=price(m.yes_bid), askC=price(m.yes_ask), lastC=price(m.last_price);
    if (bidC!==null && askC!==null) return (bidC+askC)/200;
    if (lastC!==null) return lastC/100;
    if (bidC!==null) return bidC/100;
    if (askC!==null) return askC/100;
    return null;
  }
  function field(m, ...keys) { for(const key of keys) if(m[key]!==undefined&&m[key]!==null&&m[key]!=='') return m[key]; return null; }
  function normalizeMarket(m) {
    const ticker=field(m,'ticker') || '';
    const yesMid=midpoint(m);
    const vol=field(m,'volume_24h_fp','volume_24h','volume_fp','volume');
    const oi=field(m,'open_interest_fp','open_interest');
    const name=field(m,'title','subtitle','yes_sub_title') || ticker;
    return {raw:m,ticker,eventTicker:field(m,'event_ticker')||ticker,title:name,eventTitle:field(m,'event_title')||'',subtitle:field(m,'subtitle','yes_sub_title')||'',category:classify({...m,title:name}),yesMid,volume:vol===null?null:n(vol),openInterest:oi===null?null:n(oi),status:String(field(m,'status')||'open').toLowerCase(),result:String(field(m,'result')||'').toLowerCase(),closeTime:field(m,'close_time','latest_expiration_time'),updatedTime:field(m,'updated_time'),source:`${API}/markets/${encodeURIComponent(ticker)}`};
  }
  async function fetchJson(url) {
    const response=await fetch(url,{headers:{Accept:'application/json'},cache:'no-store'});
    if(!response.ok) throw new Error(`Kalshi public API returned HTTP ${response.status}`);
    return response.json();
  }
  async function fetchMarkets(append=false) {
    if(polling) return; polling=true;
    try {
      const params=new URLSearchParams({limit:'200',status:'open',mve_filter:'exclude'});
      if(append&&cursor) params.set('cursor',cursor);
      const body=await fetchJson(`${API}/markets?${params}`);
      const rows=(body.markets||[]).map(normalizeMarket).filter(x=>x.ticker&&x.category);
      if(append) { const seen=new Set(markets.map(m=>m.ticker)); markets=markets.concat(rows.filter(m=>!seen.has(m.ticker))); }
      else markets=rows;
      cursor=body.cursor||'';
      noteMarketMovement(markets);
      renderAll();
      setConnected(true);
      if(el('last-updated')) el('last-updated').textContent=`Updated ${new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'})}`;
      if(el('feed-note')) el('feed-note').textContent=`Public demo market data · ${new Date().toLocaleTimeString()} · Source links on every row`;
      settlePositions(markets).catch(()=>{});
    } catch(err) {
      setConnected(false,err.message);
      if(!markets.length && el('market-rows')) el('market-rows').innerHTML=`<tr><td colspan="7" class="empty-row">Could not reach Kalshi's public demo feed. ${esc(err.message)}. Use refresh to retry.</td></tr>`;
    } finally { polling=false; }
  }
  function setConnected(ok, message='') {
    const label=el('connection-label'); if(label) label.textContent=ok?'Demo feed live':'Feed unavailable';
    const dot=document.querySelector('.connection-card .live-dot'); if(dot) {dot.style.background=ok?'#28bb91':'#db7769';dot.style.boxShadow=ok?'0 0 0 3px #28bb9120':'0 0 0 3px #db776920';}
    const banner=el('status-banner'); if(banner&&message) banner.innerHTML=`<span class="notice-icon">!</span><span><strong>Market feed unavailable.</strong> ${esc(message)}. The dashboard will retry automatically; cached browser data is not substituted for live quotes.</span><a href="${ROOT}flagged-review.html">Review limitations →</a>`;
    else if(banner) banner.innerHTML=`<span class="notice-icon">i</span><span><strong>Read-only market data.</strong> This static site cannot sign authenticated account requests. Paper trades are local simulations, never orders sent to Kalshi.</span><a href="${ROOT}flagged-review.html">Review limitations →</a>`;
  }
  function noteMarketMovement(rows) {
    const now=Date.now();
    for(const m of rows) {
      if(m.yesMid===null) continue;
      const track=history[m.ticker]||(history[m.ticker]=[]);
      const previous=track[track.length-1];
      track.push({t:now,p:m.yesMid});
      while(track.length>1800) track.shift();
      if(previous && Math.abs(m.yesMid-previous.p)>=.10) {
        const delta=m.yesMid-previous.p;
        const alert={id:`${m.ticker}-${now}`,ticker:m.ticker,eventTicker:m.eventTicker,title:m.title,category:m.category,delta,from:previous.p,to:m.yesMid,t:now,source:m.source,volume:m.volume};
        alerts.unshift(alert); alerts=alerts.slice(0,250); alertCount++;
        storage.set('alerts',alerts);
        if(autoPaper) maybeAutoPaper(alert,m);
      }
    }
    storage.set('history',history);
  }
  function scoreAlert(a) {
    // Transparent prioritization heuristic, not an ROI estimate: meaningful move + observed 24h activity + usable price.
    const activity=Math.min(1,Math.log10(Math.max(1,a.volume||0)+1)/5);
    const move=Math.min(1,Math.abs(a.delta)/.25);
    const centrality=Math.max(0,1-Math.abs(a.to-.5)*1.6);
    return Math.round((move*.5+activity*.25+centrality*.25)*100);
  }
  function categorizedRows() {
    return markets.filter(m=>!selectedCategory||selectedCategory==='all'||m.category===selectedCategory);
  }
  function visibleRows() {
    const q=(el('market-search')?.value||'').trim().toLowerCase();
    const filter=el('category-filter')?.value||selectedCategory;
    return markets.filter(m=>(!filter||filter==='all'||m.category===filter) && (!q||`${m.title} ${m.ticker} ${m.eventTicker}`.toLowerCase().includes(q))).sort((a,b)=>sortDesc?(b.volume??-1)-(a.volume??-1):(a.volume??-1)-(b.volume??-1));
  }
  function renderAll() {
    renderMetrics(); renderTable(); renderAlerts(); renderChart(); renderPortfolio(); renderTradePanel();
  }
  function renderMetrics() {
    const rows=categorizedRows(), eventCount=new Set(rows.map(m=>m.eventTicker)).size, volume=rows.reduce((sum,m)=>sum+(m.volume||0),0);
    if(el('metric-markets')) el('metric-markets').textContent=formatNumber(rows.length);
    if(el('metric-events')) el('metric-events').textContent=formatNumber(eventCount);
    if(el('metric-volume')) el('metric-volume').textContent=formatNumber(volume);
    if(el('metric-alerts')) el('metric-alerts').textContent=formatNumber(alertCount);
  }
  function renderTable() {
    if(!el('market-rows')) return;
    const rows=visibleRows().slice(0,200);
    if(el('result-count')) el('result-count').textContent=`${rows.length} market${rows.length===1?'':'s'}`;
    if(!rows.length){el('market-rows').innerHTML=`<tr><td colspan="7" class="empty-row">${markets.length?'No matching open markets in the selected topics.':'No matching live markets returned.'}</td></tr>`;return;}
    el('market-rows').innerHTML=rows.map(m=>`<tr data-ticker="${esc(m.ticker)}" class="${selectedTicker===m.ticker?'selected':''}"><td><span class="market-name" title="${esc(m.title)}">${esc(m.title)}</span><span class="market-ticker">${esc(m.eventTicker)} · ${esc(m.ticker)}</span></td><td><span class="topic-pill ${m.category}">${esc(CATEGORIES[m.category]?.label||m.category)}</span></td><td class="price-cell">${dollars(m.yesMid)}</td><td class="volume-cell">${m.volume===null?'—':formatNumber(m.volume)}</td><td class="oi-cell">${m.openInterest===null?'—':formatNumber(m.openInterest)}</td><td><span class="status-pill">${esc(m.status)}</span></td><td><a class="source-link" href="${esc(m.source)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">API ↗</a></td></tr>`).join('');
    el('market-rows').querySelectorAll('tr[data-ticker]').forEach(row=>row.addEventListener('click',()=>selectMarket(row.dataset.ticker)));
    if(!selectedTicker&&rows.length) selectMarket(rows[0].ticker,false);
  }
  function renderAlerts() {
    const all=el('all-alerts'), short=el('shortlist-alerts'); if(!all||!short) return;
    if(el('all-alert-count')) el('all-alert-count').textContent=String(alerts.length);
    const shortlist=alerts.filter(a=>scoreAlert(a)>=55).slice(0,40);
    if(el('shortlist-count')) el('shortlist-count').textContent=String(shortlist.length);
    const item=(a,isShort=false)=>`<article class="alert-item"><div class="alert-line"><span class="alert-direction ${a.delta>=0?'up':'down'}">${a.delta>=0?'↑':'↓'} ${formatSigned(a.delta)}</span><div class="alert-copy"><b>${esc(a.title)}</b><small>${esc(CATEGORIES[a.category]?.label||'Market')} · ${esc(a.ticker)}</small></div><span class="alert-values">${dollars(a.to)}</span></div><div class="alert-footer"><span>${new Date(a.t).toLocaleTimeString()}</span>${isShort?`<span class="shortlist-reason">Priority ${scoreAlert(a)} · heuristic</span>`:`<a href="${esc(a.source)}" target="_blank" rel="noopener">Official market API ↗</a>`}</div>${isShort?`<div class="alert-footer"><span>Context link is not evidence of causation.</span><a target="_blank" rel="noopener" href="${newsUrl(a.title)}">Research coverage ↗</a></div>`:''}</article>`;
    all.innerHTML=alerts.length?alerts.slice(0,60).map(a=>item(a)).join(''):`<div class="empty-chat"><span>⌁</span><b>Watching for sharp moves</b><small>Alerts appear here when observed.</small></div>`;
    short.innerHTML=shortlist.length?shortlist.map(a=>item(a,true)).join(''):`<div class="empty-chat"><span>✦</span><b>Shortlist is warming up</b><small>Signals appear after live price changes.</small></div>`;
  }
  function renderChart() {
    const svg=el('price-chart'); if(!svg)return;
    const ticker=selectedTicker, m=markets.find(x=>x.ticker===ticker), points=(history[ticker]||[]).filter(x=>Date.now()-x.t<=RANGE_MS[chartRange]);
    const width=800,height=260,left=52,right=14,top=12,bottom=30,iw=width-left-right,ih=height-top-bottom;
    const ys=[0,0.25,0.5,0.75,1];
    const defs='<defs><linearGradient id="areaFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#1aa382" stop-opacity=".18"/><stop offset="1" stop-color="#1aa382" stop-opacity="0"/></linearGradient></defs>';
    const grid=ys.map(y=>{const py=top+(1-y)*ih;return `<line x1="${left}" y1="${py}" x2="${width-right}" y2="${py}" class="chart-grid"/><text x="${left-9}" y="${py+3}" text-anchor="end" class="chart-label">${Math.round(y*100)}¢</text>`}).join('');
    if(!m||!points.length){svg.innerHTML=defs+grid+`<text x="${width/2}" y="${height/2}" text-anchor="middle" class="chart-label">${m?'Waiting for live price snapshots':'Select a market to chart'}</text>`;if(el('chart-title'))el('chart-title').textContent=m?m.title:'Select a market';if(el('chart-subtitle'))el('chart-subtitle').textContent=m?'New snapshots appear on each feed refresh. Historical values begin when you open the dashboard.':'Live snapshots begin when this dashboard is opened.';if(el('chart-current'))el('chart-current').textContent=dollars(m?.yesMid);return;}
    const start=Date.now()-RANGE_MS[chartRange], end=Date.now();
    const coords=points.map(p=>({x:left+Math.max(0,Math.min(1,(p.t-start)/(end-start)))*iw,y:top+(1-Math.max(0,Math.min(1,p.p)))*ih}));
    const path=coords.map((p,i)=>`${i?'L':'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const area=`${path} L${coords[coords.length-1].x.toFixed(1)},${(top+ih).toFixed(1)} L${coords[0].x.toFixed(1)},${(top+ih).toFixed(1)} Z`;
    const ticks=[0,.25,.5,.75,1].map(frac=>{const d=new Date(start+RANGE_MS[chartRange]*frac);let label=chartRange==='seconds'?d.toLocaleTimeString([],{minute:'2-digit',second:'2-digit'}):chartRange==='minutes'?d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):d.toLocaleTimeString([],{hour:'2-digit'});return `<text x="${left+iw*frac}" y="${height-6}" text-anchor="middle" class="chart-label">${label}</text>`}).join('');
    const last=coords[coords.length-1];
    svg.innerHTML=defs+grid+`<path d="${area}" class="chart-area"/><path d="${path}" class="chart-line"/><circle cx="${last.x}" cy="${last.y}" r="4" class="chart-point"/>${ticks}`;
    el('chart-title').textContent=m.title; el('chart-subtitle').textContent=`${m.ticker} · observed snapshots on this device · ${chartRange==='seconds'?'last 5 minutes':chartRange==='minutes'?'last 60 minutes':'last 24 hours'}`;el('chart-current').textContent=dollars(m.yesMid);
  }
  function selectMarket(ticker, fetchBook=true) {
    selectedTicker=ticker;const m=markets.find(x=>x.ticker===ticker);if(!m)return;
    if(el('trade-market-title'))el('trade-market-title').textContent=m.title;
    if(el('book-label'))el('book-label').textContent=`${m.ticker} · prices from current public order book`;
    renderTable();renderChart();renderTradePanel();renderContext(m);
    if(fetchBook) loadOrderbook(m).catch(err=>{if(el('yes-book'))el('yes-book').innerHTML=`<div class="book-empty">Order book unavailable: ${esc(err.message)}</div>`;});
  }
  async function loadOrderbook(m) {
    if(!el('yes-book'))return;
    el('yes-book').innerHTML='<div class="book-empty">Loading live depth…</div>';el('no-book').innerHTML='<div class="book-empty">Loading live depth…</div>';
    const data=await fetchJson(`${API}/markets/${encodeURIComponent(m.ticker)}/orderbook`);
    const ob=data.orderbook_fp||data.orderbook||{};
    const yes=ob.yes_dollars||ob.yes||[], no=ob.no_dollars||ob.no||[];
    drawBook('yes-book',yes);drawBook('no-book',no);
  }
  function drawBook(id,levels) {
    const node=el(id);if(!node)return;
    const parsed=levels.map(level=>Array.isArray(level)?{p:n(level[0]),q:n(level[1])}:null).filter(Boolean).sort((a,b)=>b.p-a.p).slice(0,6);
    if(!parsed.length){node.innerHTML='<div class="book-empty">No bids currently reported</div>';return;}
    const max=Math.max(...parsed.map(x=>x.q),1);
    node.innerHTML=parsed.map(x=>`<div class="book-row" style="--bar:${Math.max(3,x.q/max*100)}%"><span>${dollars(x.p)}</span><span>${formatNumber(x.q)} contracts</span></div>`).join('');
  }
  function renderContext(m) {
    const target=el('context-links');if(!target)return;
    const query=encodeURIComponent(`"${m.title}" Kalshi event`), topic=encodeURIComponent(`${CATEGORIES[m.category]?.label||''} ${m.title} news`);
    target.innerHTML=`<a href="${esc(m.source)}" target="_blank" rel="noopener">Official market data <span>↗</span></a><a href="https://news.google.com/search?q=${query}" target="_blank" rel="noopener">Search news for this event <span>↗</span></a><a href="https://news.google.com/search?q=${topic}" target="_blank" rel="noopener">Search category coverage <span>↗</span></a>`;
  }
  function newsUrl(title) {return `https://news.google.com/search?q=${encodeURIComponent(`"${title}"`)}`;}
  function renderTradePanel() {
    const m=markets.find(x=>x.ticker===selectedTicker);if(!m)return;
    const side=el('trade-side')?.value||'yes'; const quote=m.yesMid===null?null:side==='yes'?m.yesMid:1-m.yesMid;
    if(el('trade-price'))el('trade-price').textContent=dollars(quote);
    if(el('paper-buy'))el('paper-buy').disabled=quote===null;
  }
  function renderPortfolio() {
    if(!el('paper-cash'))return;
    const open=positions.filter(p=>p.status==='open');
    const realized=trades.filter(t=>t.type==='settle').reduce((sum,t)=>sum+t.pnl,0);
    const win=trades.filter(t=>t.type==='settle');
    const wins=win.filter(t=>t.pnl>0).length;
    const openValue=open.reduce((sum,p)=>{const m=markets.find(x=>x.ticker===p.ticker);const px=m?.yesMid===null||m?.yesMid===undefined?p.entry:p.side==='yes'?m.yesMid:1-m.yesMid;return sum+(px||0)*p.quantity;},0);
    const pnl=realized+openValue-open.reduce((s,p)=>s+p.cost,0);
    el('paper-cash').textContent=`$${cash.toFixed(2)}`;el('paper-pnl').textContent=`${pnl>=0?'+':''}$${pnl.toFixed(2)}`;el('paper-pnl').style.color=pnl>=0?'#158a6e':'#cf625a';
    el('open-position-count').textContent=String(open.length);el('win-rate').textContent=win.length?`${Math.round(wins/win.length*100)}%`:'—';el('trade-count').textContent=String(trades.filter(t=>t.type==='buy').length);
    if(el('auto-paper-toggle'))el('auto-paper-toggle').textContent=autoPaper?'Stop auto-paper':'Start auto-paper';
    if(el('auto-paper-status'))el('auto-paper-status').textContent=autoPaper?'Auto-paper is on · 1-contract entries · max 5 open simulated positions · never submits orders.':'Auto-paper is off. Uses a capped rule-based demo strategy.';
    storage.set('cash',cash);storage.set('positions',positions);storage.set('trades',trades);storage.set('resolved',resolved);storage.set('auto',autoPaper);
  }
  function paperBuy(m,side,qty,strategy,automatic=false) {
    const px=m.yesMid===null?null:side==='yes'?m.yesMid:1-m.yesMid;
    if(px===null||px<=0||px>=1){return {ok:false,message:'No usable indicative price is available for this paper order.'};}
    const cost=px*qty;
    if(qty<1||qty>100||!Number.isInteger(qty))return {ok:false,message:'Contract count must be a whole number between 1 and 100.'};
    if(cost>cash)return {ok:false,message:'Not enough simulated cash.'};
    if(automatic&&positions.filter(p=>p.status==='open').length>=5)return {ok:false,message:'Auto-paper position cap reached.'};
    cash-=cost;
    const id=`paper-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;
    positions.unshift({id,ticker:m.ticker,eventTicker:m.eventTicker,title:m.title,category:m.category,side,quantity:qty,entry:px,cost,strategy,openedAt:isoNow(),status:'open',source:m.source});
    trades.unshift({id,type:'buy',ticker:m.ticker,title:m.title,category:m.category,side,quantity:qty,price:px,cost,strategy,at:isoNow(),paper:true,source:m.source});
    storage.set('positions',positions);storage.set('trades',trades);storage.set('cash',cash);
    renderPortfolio();return {ok:true,message:`Paper buy recorded: ${qty} ${side.toUpperCase()} × ${dollars(px)}. No live order sent.`};
  }
  function maybeAutoPaper(alert,m) {
    if(scoreAlert(alert)<65||positions.filter(p=>p.status==='open').length>=5)return;
    const dup=positions.some(p=>p.status==='open'&&p.ticker===m.ticker);
    if(dup)return;
    const side=alert.delta>=0?'yes':'no';
    paperBuy(m,side,1,'Auto momentum (paper)',true);
  }
  async function settlePositions(rows) {
    const open=positions.filter(p=>p.status==='open').slice(0,12);if(!open.length)return;
    const stale=open.filter(p=>!rows.some(m=>m.ticker===p.ticker));
    if(!stale.length)return;
    const tickers=[...new Set(stale.map(p=>p.ticker))].slice(0,20);
    try {
      const query=new URLSearchParams({tickers:tickers.join(',')});
      const data=await fetchJson(`${API}/markets?${query}`);
      for(const raw of data.markets||[]) {
        const m=normalizeMarket(raw);if(!['settled'].includes(m.status)||!['yes','no'].includes(m.result))continue;
        for(const p of positions.filter(x=>x.status==='open'&&x.ticker===m.ticker)) {
          const win=p.side===m.result, payout=win?p.quantity:0, pnl=payout-p.cost;
          cash+=payout;p.status='settled';p.resolution=m.result;p.resolvedAt=isoNow();p.pnl=pnl;
          trades.unshift({id:`settle-${p.id}`,type:'settle',ticker:p.ticker,title:p.title,category:p.category,side:p.side,quantity:p.quantity,price:win?1:0,payout,pnl,resolution:m.result,strategy:p.strategy,at:isoNow(),paper:true,source:`${API}/markets/${encodeURIComponent(p.ticker)}`});
          resolved.unshift({ticker:p.ticker,title:p.title,category:p.category,resolution:m.result,side:p.side,pnl,strategy:p.strategy,source:`${API}/markets/${encodeURIComponent(p.ticker)}`,at:isoNow()});
        }
      }
      storage.set('resolved',resolved);storage.set('positions',positions);storage.set('trades',trades);storage.set('cash',cash);renderPortfolio();
    } catch {}
  }
  function renderTopic() {
    if(PAGE_CATEGORY==='all')return;
    const spec=CATEGORIES[PAGE_CATEGORY];if(!spec)return;
    if(el('page-title'))el('page-title').textContent=`${spec.label} markets`;
    if(el('page-crumb'))el('page-crumb').textContent=spec.label;
    if(el('page-description'))el('page-description').textContent=`Active open ${spec.label.toLowerCase()} contracts from Kalshi's public demo feed; every market row links to its official API record.`;
    if(el('table-title'))el('table-title')&&(el('table-title').textContent=`${spec.label} activity`);
    if(el('table-caption'))el('table-caption').textContent='Sorted by reported 24-hour contract volume. Dollar turnover is not displayed unless directly provided.';
    const filter=el('category-filter');if(filter){filter.value=PAGE_CATEGORY;filter.disabled=true;}
    document.querySelectorAll('.nav-link').forEach(a=>a.classList.toggle('active',a.getAttribute('href').endsWith(`${PAGE_CATEGORY}.html`)));
  }
  function bind() {
    renderTopic();
    el('refresh-button')?.addEventListener('click',()=>fetchMarkets(false));
    el('sort-button')?.addEventListener('click',()=>{sortDesc=!sortDesc;el('sort-button').textContent=sortDesc?'Volume ↓':'Volume ↑';renderTable();});
    el('market-search')?.addEventListener('input',renderTable);
    el('category-filter')?.addEventListener('change',renderTable);
    el('trade-side')?.addEventListener('change',renderTradePanel);
    el('paper-buy')?.addEventListener('click',()=>{const m=markets.find(x=>x.ticker===selectedTicker);if(!m)return;const qty=Number(el('trade-quantity').value);const result=paperBuy(m,el('trade-side').value,qty,el('trade-strategy').value);el('trade-feedback').textContent=result.message;el('trade-feedback').style.color=result.ok?'#14886d':'#c45c53';});
    el('auto-paper-toggle')?.addEventListener('click',()=>{autoPaper=!autoPaper;storage.set('auto',autoPaper);renderPortfolio();});
    el('reset-paper')?.addEventListener('click',()=>{cash=10000;positions=[];trades=[];resolved=[];autoPaper=false;storage.set('positions',positions);storage.set('trades',trades);storage.set('resolved',resolved);storage.set('cash',cash);storage.set('auto',autoPaper);renderPortfolio();});
    el('load-more')?.addEventListener('click',()=>{if(cursor)fetchMarkets(true);});
    document.querySelectorAll('.range-button').forEach(b=>b.addEventListener('click',()=>{chartRange=b.dataset.range;document.querySelectorAll('.range-button').forEach(x=>x.classList.toggle('active',x===b));if(el('chart-time-label'))el('chart-time-label').textContent=`(${chartRange==='seconds'?'5-minute window':chartRange==='minutes'?'1-hour window':'24-hour window'})`;renderChart();}));
    document.querySelectorAll('.nav-link').forEach(a=>{if(PAGE_CATEGORY==='all'&&a.getAttribute('href')==='./index.html')a.classList.add('active');});
    updateClock();setInterval(updateClock,1000);
    fetchMarkets(false);refreshTimer=setInterval(()=>fetchMarkets(false),30000);
  }
  function updateClock(){const clock=el('clock');if(clock)clock.textContent=new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'});}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bind);else bind();
})();
