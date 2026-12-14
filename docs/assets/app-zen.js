/* Zencoryx Kalshi Demo — dashboard logic.
 * Data sources (official): Kalshi demo Trade API v2
 *  - Markets:  https://docs.kalshi.com/api-reference/market/get-markets
 *  - Orderbook:https://docs.kalshi.com/api-reference/market/get-market-orderbook
 *  - Candles:  https://docs.kalshi.com/api-reference/market/get-market-candlesticks
 *  - Events:   https://docs.kalshi.com/api-reference/events/get-events
 *  - Balance:  https://docs.kalshi.com/api-reference/portfolio/get-balance
 *  - Orders:   https://docs.kalshi.com/api-reference/orders/create-order-v2
 * Demo hosts (official): https://docs.kalshi.com/getting_started/api_environments
 * If no live host is reachable (CORS / network / GitHub Pages), the app falls
 * back to a clearly-labelled SIMULATION with synthetic prices. Simulated
 * values are never presented as Kalshi market data.
 */
'use strict';
const $ = s => document.querySelector(s);
const fmt$ = (n, d=2) => (n===null||n===undefined||isNaN(n)) ? '—' : '$' + Number(n).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const fmtN = n => (n===null||n===undefined||isNaN(n)) ? '—' : Number(n).toLocaleString('en-US',{maximumFractionDigits:2});
const fmtP = n => (n===null||n===undefined||isNaN(n)) ? '—' : Number(n).toFixed(4).replace(/0$/,'');
const esc = s => String(s??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = v => { const x = parseFloat(v); return isNaN(x)? null : x; };

const TOPICS = {
  'gas-prices': {label:'Gas Prices', icon:'⛽', desc:'Gasoline / diesel price markets.', re:/(gas price|gasoline|petrol|diesel|unleaded|\bgas\b.*\$|avg.*gas)/i},
  'elections':  {label:'Elections', icon:'🗳️', desc:'Elections, races and officeholders.', re:/(election|president|senate|congress|governor|ballot|electoral|democrat|republican|mayor|primary election|midterm)/i},
  'culture':    {label:'Culture', icon:'🎬', desc:'Film, music, awards and entertainment.', re:/(oscar|grammy|movie|film|album|actor|actress|singer|netflix|tv show|emmy|tony award|box office|song of the year|best picture)/i},
  'crypto':     {label:'Crypto', icon:'₿', desc:'Bitcoin, Ethereum and other crypto.', re:/(bitcoin|\bbtc\b|ethereum|\beth\b|crypto|solana|\bsol\b|dogecoin|\bdoge\b|coinbase|xrp)/i},
  'golf':       {label:'Golf', icon:'⛳', desc:'Golf tournaments and players.', re:/(golf|pga tour|masters tournament|ryder cup|golfer|the open championship)/i},
};
const SWING = 0.10;            // alert threshold required by the brief (>= $0.10 either direction)
const ROI_THRESHOLD = 45;      // project-defined model cut-off (documented in UI)
const POLL_MS = 15000;
const LIVE_BASES = [
  '', // same-origin server proxy (/api/...) when served by server/server.js or Vercel
  'https://external-api.demo.kalshi.co/trade-api/v2',
  'https://demo-api.kalshi.co/trade-api/v2',
];

const state = {
  mode: 'pending',           // live | sim
  markets: new Map(),        // ticker -> normalized market
  prevPrice: new Map(),
  ticks: new Map(),          // ticker -> [{t, price}]
  alerts: [],                // newest first
  selected: null,
  range: 'minutes',          // seconds | minutes | hours
  topicLock: document.body?.dataset?.topic || null,
  trades: JSON.parse(localStorage.getItem('zencoryx_trades_v1') || '[]'),
  serverSigned: false, ordersEnabled: false,
  simTimer: null, pollTimer: null, seq: 0,
};
const saveTrades = () => localStorage.setItem('zencoryx_trades_v1', JSON.stringify(state.trades.slice(0,300)));
const mid = m => {
  if (m.lastPrice !== null && m.lastPrice !== undefined) return m.lastPrice;
  if (m.yesBid!==null && m.yesAsk!==null) return (m.yesBid+m.yesAsk)/2;
  return m.yesBid ?? m.yesAsk ?? null;
};
function classify(m){
  const text = [m.title,m.subtitle,m.eventTitle,m.seriesTicker,m.category,m.yesSubTitle,m.noSubTitle].join(' ');
  let best=null, bestScore=0;
  for (const [slug,t] of Object.entries(TOPICS)){
    const hits = (text.match(new RegExp(t.re.source,'gi'))||[]).length;
    if (hits>bestScore){bestScore=hits;best=slug;}
  }
  return bestScore>0 ? best : null;
}
function roiScore(m, delta=0){
  // Transparent project model (not a Kalshi figure). Points:
  //  volume/liquidity up to 30, notional rank handled by caller bonus, tight spread up to 20,
  //  swing size up to 30, mid-price sanity (0.10-0.90) 10.
  let s=0;
  s += Math.min((m.volume24h||0)/500, 30);
  const spread = (m.yesBid!==null&&m.yesAsk!==null)? Math.abs(m.yesAsk-m.yesBid) : null;
  if (spread!==null) s += spread<=0.02?20 : spread<=0.05?14 : spread<=0.10?7 : 0;
  s += Math.min(Math.abs(delta)*300, 30);
  const p = mid(m); if (p!==null && p>=0.10 && p<=0.90) s += 10;
  return Math.round(s);
}
function normalize(raw, eventTitle){
  const m = {
    ticker: raw.ticker, eventTicker: raw.event_ticker, seriesTicker: raw.series_ticker,
    title: raw.title||'', subtitle: raw.subtitle||'', eventTitle: eventTitle||'',
    category: raw.category||'', yesSubTitle: raw.yes_sub_title||'', noSubTitle: raw.no_sub_title||'',
    status: raw.status||'', result: raw.result||'',
    yesBid: num(raw.yes_bid_dollars), yesAsk: num(raw.yes_ask_dollars),
    noBid: num(raw.no_bid_dollars), noAsk: num(raw.no_ask_dollars),
    lastPrice: num(raw.last_price_dollars),
    volume: num(raw.volume_fp), volume24h: num(raw.volume_24h_fp),
    openInterest: num(raw.open_interest_fp), notional: num(raw.notional_value_dollars),
    closeTime: raw.close_time||'', settlementTs: raw.settlement_ts||'',
    rulesPrimary: raw.rules_primary||'', settlementSources: raw.settlement_sources||[],
    updatedAt: raw.updated_time||'',
  };
  m.topic = classify(m);
  m.price = mid(m);
  return m;
}
function apiUrlFor(ticker){ return 'https://demo-api.kalshi.co/trade-api/v2/markets/' + encodeURIComponent(ticker); }

/* ---------- fetching ---------- */
async function fetchJson(url, timeoutMs=8000){
  const ctrl = new AbortController(); const to = setTimeout(()=>ctrl.abort(), timeoutMs);
  try { const r = await fetch(url, {signal: ctrl.signal, headers:{'Accept':'application/json'}});
    if (!r.ok) throw new Error('HTTP '+r.status+' '+url);
    return await r.json();
  } finally { clearTimeout(to); }
}
async function fetchLiveMarkets(){
  let lastErr;
  for (const base of LIVE_BASES){
    try {
      const q = '/markets?status=open&limit=100';
      let page = await fetchJson(base + q);
      let all = page.markets||[];
      let cursor = page.cursor||'';
      let pages=1;
      while (cursor && pages<3){ page = await fetchJson(base + '/markets?status=open&limit=100&cursor='+encodeURIComponent(cursor)); all = all.concat(page.markets||[]); cursor = page.cursor||''; pages++; }
      if (!all.length) throw new Error('empty markets response');
      return {markets: all, base: base||'(same-origin proxy)'};
    } catch(e){ lastErr=e; }
  }
  throw lastErr || new Error('no live base reachable');
}
async function fetchSettled(){
  for (const base of LIVE_BASES){
    try { const d = await fetchJson(base + '/markets?status=settled&limit=50'); return d.markets||[]; } catch(e){/* try next */}
  }
  return [];
}
async function fetchOrderbook(ticker){
  for (const base of LIVE_BASES){ try { return await fetchJson(base + '/markets/'+encodeURIComponent(ticker)+'/orderbook'); } catch(e){} }
  return null;
}
async function fetchCandles(m){
  if (!m.seriesTicker) return null;
  const now = Math.floor(Date.now()/1000);
  const span = state.range==='hours' ? 24*3600 : 3600;
  const period = state.range==='hours' ? 60 : 1;
  const route = `/series/${encodeURIComponent(m.seriesTicker)}/markets/${encodeURIComponent(m.ticker)}/candlesticks?start_ts=${now-span}&end_ts=${now}&period_interval=${period}`;
  for (const base of LIVE_BASES){ try { const d = await fetchJson(base+route); const arr = d.candlesticks||d; if (Array.isArray(arr)) return arr; } catch(e){} }
  return null;
}
async function checkServer(){
  try { const h = await fetchJson('/api/health', 3000); state.serverSigned=!!h.signedConfigured; state.ordersEnabled=!!h.ordersEnabled; } catch(e){}
}

/* ---------- simulation (explicitly synthetic) ---------- */
const SIM_SEED = [
  ['gas-prices','SIM · Will the US avg gas price be above $3.50?','SIM-GAS-1',0.48],
  ['gas-prices','SIM · Will diesel fall below $4.00 this week?','SIM-GAS-2',0.31],
  ['elections','SIM · Will the incumbent win re-election?','SIM-ELEC-1',0.55],
  ['elections','SIM · Will turnout exceed 60%?','SIM-ELEC-2',0.62],
  ['culture','SIM · Will a sequel top the box office?','SIM-CULT-1',0.27],
  ['culture','SIM · Will the favorite win Best Picture?','SIM-CULT-2',0.71],
  ['crypto','SIM · Will Bitcoin close above $100k?','SIM-CRYPT-1',0.44],
  ['crypto','SIM · Will Ethereum beat $4,000?','SIM-CRYPT-2',0.58],
  ['golf','SIM · Will the world No.1 win the Masters?','SIM-GOLF-1',0.19],
  ['golf','SIM · Will a golfer shoot under 270?','SIM-GOLF-2',0.66],
];
function startSimulation(){
  state.mode='sim'; state.markets.clear(); state.ticks.clear(); state.prevPrice.clear();
  let forcedJumpUsed=false;
  for (const [topic,title,ticker,p0] of SIM_SEED){
    const m = {ticker,eventTicker:ticker+'-EV',seriesTicker:'SIM',title,subtitle:'Synthetic test market — not real Kalshi data',eventTitle:'',category:'',yesSubTitle:'Yes',noSubTitle:'No',status:'open',result:'',yesBid:+(p0-0.02).toFixed(4),yesAsk:+(p0+0.03).toFixed(4),noBid:+(1-p0-0.03).toFixed(4),noAsk:+(1-p0+0.02).toFixed(4),lastPrice:p0,volume:5000+Math.random()*20000,volume24h:300+Math.random()*2000,openInterest:1000,notional:1000+Math.random()*9000,closeTime:'',settlementTs:'',rulesPrimary:'',settlementSources:[{name:'SIMULATION — no real settlement source',url:'https://docs.kalshi.com/getting_started/demo_env'}],topic,price:p0};
    state.markets.set(ticker,m); pushTick(m); state.prevPrice.set(ticker,p0);
  }
  renderStatus(); renderAll();
  state.simTimer = setInterval(()=>{
    for (const m of state.markets.values()){
      const prev=m.price;
      let drift=(Math.random()-0.5)*0.03;
      // Guarantee at least one >=$0.10 jump early so alerts/strategies are demonstrable in sim.
      if(!forcedJumpUsed && m.ticker==='SIM-CRYPT-1' && state.ticks.get(m.ticker).length>=6){ drift += 0.12; forcedJumpUsed=true; }
      let p=Math.min(0.98,Math.max(0.02,+(prev+drift).toFixed(4)));
      m.lastPrice=p; m.yesBid=+(p-0.02).toFixed(4); m.yesAsk=+(p+0.03).toFixed(4); m.price=p;
      pushTick(m); checkSwing(m, prev);
    }
    renderAll();
  }, 2000);
}
function pushTick(m){
  const arr = state.ticks.get(m.ticker)||[]; arr.push({t:Date.now(), price:m.price, bid:m.yesBid, ask:m.yesAsk});
  state.ticks.set(m.ticker, arr.slice(-600));
}

/* ---------- alerts + strategies ---------- */
function contextLinks(m){
  const links=[];
  for (const s of (m.settlementSources||[])) if (s && s.url) links.push({label:s.name||s.url, url:s.url});
  const urls = String(m.rulesPrimary||'').match(/https?:\/\/[^\s"')\]]+/g)||[];
  for (const u of urls.slice(0,3)) links.push({label:'Rules source', url:u});
  links.push({label:'Kalshi demo API (this market)', url:apiUrlFor(m.ticker)});
  return links;
}
function checkSwing(m, prev){
  if (prev===null||prev===undefined||m.price===null) return;
  const delta = +(m.price-prev).toFixed(4);
  if (Math.abs(delta) < SWING) return;
  const score = roiScore(m, delta);
  const alert = {id:++state.seq, ts:new Date().toISOString(), ticker:m.ticker, title:m.title, topic:m.topic, from:prev, to:m.price, delta, score, highRoi: score>=ROI_THRESHOLD, links: contextLinks(m)};
  state.alerts.unshift(alert); state.alerts=state.alerts.slice(0,120);
  autoStrategies(m, alert);
  renderChats(); renderAlertsTable();
}
function paperTrade(m, strategyId, sideFriendly){
  // sideFriendly: 'yes'|'no'. Size: $10 notional.
  const price = sideFriendly==='yes' ? (m.yesAsk??m.price) : (1-(m.yesBid??m.price));
  if (price===null||price<=0||price>=1) return null;
  const count = Math.max(1, Math.floor(10/price));
  const t = {id:'paper-'+Date.now()+'-'+Math.random().toString(36).slice(2,8), strategyId, ticker:m.ticker, title:m.title, topic:m.topic, mode:'paper', side:sideFriendly, price:+price.toFixed(4), count, status:'open', category:`${m.topic||'unknown'} × ${strategyId}`, createdAt:new Date().toISOString(), pnl:null, resolution:''};
  state.trades.unshift(t); saveTrades(); return t;
}
function autoStrategies(m, alert){
  if (strategyOff('momentum')) {} else {
    paperTrade(m,'momentum', alert.delta>0 ? 'yes' : 'no');
  }
  if (!strategyOff('fade')) paperTrade(m,'fade', alert.delta>0 ? 'no' : 'yes');
  renderTrades();
}
// per-session strategy toggles (checkboxes) — default on
const stratToggles = {};
function strategyOff(id){ return stratToggles[id]===false; }
function scanStaticStrategies(){
  for (const m of state.markets.values()){
    if (m.price===null) continue;
    const done = (id)=> state.trades.some(t=>t.ticker===m.ticker&&t.strategyId===id&&t.mode==='paper');
    if (!strategyOff('longshot_value') && m.price<=0.15 && !done('longshot_value')) paperTrade(m,'longshot_value','yes');
    if (!strategyOff('favorite_hold') && m.price>=0.85 && !done('favorite_hold')) paperTrade(m,'favorite_hold','yes');
  }
}
function markPaper(){
  for (const t of state.trades.filter(x=>x.mode==='paper'&&x.status==='open')){
    const m = state.markets.get(t.ticker); if(!m||m.price===null) continue;
    const exit = t.side==='yes'? m.price : (1-m.price);
    t.pnl = +((exit-t.price)*t.count).toFixed(2);
  }
}
function settlePaperWithResults(results){ // results: Map ticker->'yes'|'no'
  let changed=false;
  for (const t of state.trades.filter(x=>x.mode==='paper'&&x.status==='open')){
    const r = results.get(t.ticker); if(!r) continue;
    const payoff = (t.side===r)?1:0;
    t.pnl = +((payoff-t.price)*t.count).toFixed(2); t.status='resolved'; t.resolution=r; t.closedAt=new Date().toISOString(); changed=true;
  }
  if (changed){ saveTrades(); renderTrades(); }
}

/* ---------- rendering ---------- */
function renderStatus(){
  const el = $('#mode-badge'); if(!el) return;
  if (state.mode==='live'){ el.className='badge live'; el.textContent='● LIVE — Kalshi demo API'; }
  else if (state.mode==='sim'){ el.className='badge sim'; el.textContent='● SIMULATION — synthetic test data, not Kalshi prices'; }
  else { el.className='badge off'; el.textContent='○ connecting…'; }
  const simNote = $('#sim-note'); if (simNote) simNote.style.display = state.mode==='sim' ? '' : 'none';
  const lb = $('#live-base'); if (lb) lb.textContent = state.liveBase ? ('Source: '+state.liveBase) : '';
}
function sortedMarkets(){
  let arr=[...state.markets.values()].filter(m=>m.topic);
  if (state.topicLock) arr=arr.filter(m=>m.topic===state.topicLock);
  arr.sort((a,b)=>((b.notional??-1)-(a.notional??-1)) || ((b.volume??0)-(a.volume??0)));
  return arr;
}
function renderMarkets(){
  const wrap=$('#markets-wrap'); if(!wrap) return;
  const arr=sortedMarkets();
  if (!arr.length){ wrap.innerHTML='<p class="small">No markets yet. Waiting for data…</p>'; return; }
  const groups={};
  for (const m of arr) (groups[m.topic]=groups[m.topic]||[]).push(m);
  wrap.innerHTML = Object.entries(groups).map(([topic,ms])=>`
    <h3>${TOPICS[topic].icon} ${esc(TOPICS[topic].label)} <span class="small">(${ms.length})</span></h3>
    <div style="overflow-x:auto"><table><thead><tr>
      <th>Market</th><th class="num">Yes bid/ask</th><th class="num">Price</th><th class="num">24h vol</th><th class="num">Notional $ *</th><th class="num">Open int.</th><th>ROI score †</th><th>Trade</th><th>Source</th>
    </tr></thead><tbody>
    ${ms.slice(0,25).map(m=>`<tr data-ticker="${esc(m.ticker)}" style="cursor:pointer" title="Click to chart">
      <td><strong>${esc(m.title||m.ticker)}</strong><br><span class="small">${esc(m.ticker)}${m.subtitle?' · '+esc(m.subtitle):''}</span></td>
      <td class="num">${fmtP(m.yesBid)} / ${fmtP(m.yesAsk)}</td>
      <td class="num"><strong>${m.price===null?'—':fmtP(m.price)}</strong></td>
      <td class="num">${fmtN(m.volume24h)}</td>
      <td class="num">${fmt$(m.notional)}</td>
      <td class="num">${fmtN(m.openInterest)}</td>
      <td>${roiScore(m)} ${roiScore(m)>=ROI_THRESHOLD?'<span class="badge roi">HIGH ROI</span>':''}</td>
      <td style="white-space:nowrap"><button class="btn sm" data-paper="yes" data-act="paper-yes">Paper YES $10</button> <button class="btn sm" data-paper="no" data-act="paper-no">Paper NO $10</button></td>
      <td><a href="${apiUrlFor(m.ticker)}" target="_blank" rel="noopener">API ↗</a></td></tr>`).join('')}
    </tbody></table></div>`).join('');
  wrap.querySelectorAll('tr[data-ticker]').forEach(tr=>{ tr.addEventListener('click', e=>{ if(e.target.closest('button,a'))return; selectTicker(tr.dataset.ticker); }); });
  wrap.querySelectorAll('[data-act]').forEach(b=>b.addEventListener('click', e=>{ e.stopPropagation(); const tr=b.closest('tr'); const m=state.markets.get(tr.dataset.ticker); if(m){ const t=paperTrade(m,'manual', b.dataset.act==='paper-yes'?'yes':'no'); renderTrades(); flashTradeRow(t?.id); } }));
  const count=$('#market-count'); if(count) count.textContent = arr.length;
}
function flashTradeRow(id){ const el=document.querySelector(`[data-trade-id="${id}"]`); if(el){el.classList.add('flash'); el.scrollIntoView({block:'nearest'});} }
function alertMsg(a){
  const dir = a.delta>0?'▲':'▼'; const cls=a.delta>0?'up':'down';
  const links = a.links.map(l=>`<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join(' · ');
  return `<div class="msg"><time>${new Date(a.ts).toLocaleTimeString()}</time> <span class="${cls}">${dir} ${a.delta>0?'+':''}${a.delta.toFixed(2)}</span> <strong>${esc(a.title||a.ticker)}</strong> <span class="small">${esc(a.ticker)} · ${esc(TOPICS[a.topic]?.label||a.topic||'')}</span><br><span class="small">${fmtP(a.from)} → ${fmtP(a.to)} · ROI score ${a.score}${a.highRoi?' · <span class="badge roi">HIGH ROI</span>':''}</span><br><span class="small">Possible context: ${links}</span></div>`;
}
function renderChats(){
  const all=$('#chat-all'), hi=$('#chat-roi'); if(!all||!hi) return;
  const newestFirst=all.dataset.paused==='1' ? null : all;
  all.innerHTML = state.alerts.length? state.alerts.map(alertMsg).join('') : '<div class="msg small">No ≥ $0.10 swings yet in this session. Alerts appear here the moment a tracked price moves ≥ $0.10 between polls.</div>';
  const roi = state.alerts.filter(a=>a.highRoi);
  hi.innerHTML = roi.length? roi.map(alertMsg).join('') : '<div class="msg small">No high-ROI alerts yet. The ROI filter (score ≥ '+ROI_THRESHOLD+') is described in the model note below the chart.</div>';
}
function renderAlertsTable(){
  const el=$('#alerts-table'); if(!el) return;
  el.innerHTML = state.alerts.length? `<table><thead><tr><th>Time</th><th>Market</th><th>Topic</th><th class="num">From → To</th><th class="num">Δ</th><th class="num">ROI</th></tr></thead><tbody>${state.alerts.slice(0,30).map(a=>`<tr><td>${new Date(a.ts).toLocaleTimeString()}</td><td>${esc(a.title||a.ticker)}<br><span class="small">${esc(a.ticker)}</span></td><td>${esc(TOPICS[a.topic]?.label||a.topic||'—')}</td><td class="num">${fmtP(a.from)} → ${fmtP(a.to)}</td><td class="num ${a.delta>0?'up':'down'}">${a.delta>0?'+':''}${a.delta.toFixed(2)}</td><td class="num">${a.score}</td></tr>`).join('')}</tbody></table>` : '<p class="small">No alerts yet.</p>';
}
function renderTrades(){
  markPaper();
  const el=$('#trades-wrap'); if(el){
    const rows=state.trades.slice(0,60);
    el.innerHTML = rows.length? `<table><thead><tr><th>Time</th><th>Strategy / category</th><th>Market</th><th>Side</th><th class="num">Entry</th><th class="num">Contracts</th><th class="num">P&amp;L $</th><th>Status</th></tr></thead><tbody>${rows.map(t=>`<tr data-trade-id="${esc(t.id)}"><td>${new Date(t.createdAt).toLocaleString()}</td><td>${esc(t.strategyId)}<br><span class="small">${esc(t.category||'')}</span></td><td>${esc(t.title||t.ticker)}<br><span class="small">${esc(t.ticker)} · ${esc(TOPICS[t.topic]?.label||t.topic||'')}</span></td><td>${esc(t.side.toUpperCase())}</td><td class="num">${fmtP(t.price)}</td><td class="num">${fmtN(t.count)}</td><td class="num ${t.pnl>0?'up':t.pnl<0?'down':''}">${t.pnl===null||t.pnl===undefined?'—':fmt$(t.pnl)}</td><td>${esc(t.status)}${t.resolution?' ('+esc(t.resolution)+')':''}</td></tr>`).join('')}</tbody></table>` : '<p class="small">No paper trades yet. Use “Paper YES/NO $10” on any market, or enable auto-strategies — they fire on ≥ $0.10 swings.</p>';
  }
  // summary by strategy x topic
  const sum=$('#trade-summary'); if(sum){
    const map={};
    for(const t of state.trades){ const k=`${t.strategyId} × ${t.topic||'unknown'}`; map[k]=map[k]||{n:0,real:0,open:0,cap:0}; map[k].n++; map[k].cap+=t.price*t.count; if(t.status==='resolved') map[k].real+=t.pnl||0; else map[k].open+=t.pnl||0; }
    sum.innerHTML = Object.keys(map).length? `<table><thead><tr><th>Strategy × topic</th><th class="num">Trades</th><th class="num">Capital deployed</th><th class="num">Realized P&amp;L</th><th class="num">Unrealized P&amp;L</th></tr></thead><tbody>${Object.entries(map).map(([k,v])=>`<tr><td>${esc(k)}</td><td class="num">${v.n}</td><td class="num">${fmt$(v.cap)}</td><td class="num ${v.real>0?'up':v.real<0?'down':''}">${fmt$(v.real)}</td><td class="num ${v.open>0?'up':v.open<0?'down':''}">${fmt$(v.open)}</td></tr>`).join('')}</tbody></table>` : '<p class="small">Grouped performance appears after the first paper trade.</p>';
  }
  const kpi=$('#kpi-paper'); if(kpi){ const open=state.trades.filter(t=>t.status==='open'); kpi.textContent=fmt$(state.trades.reduce((s,t)=>s+(t.pnl||0),0)); const n=$('#kpi-paper-n'); if(n)n.textContent=state.trades.length+' paper trades · '+open.length+' open'; }
}
function renderResolutions(rows){
  const el=$('#resolutions-wrap'); if(!el) return;
  const list=(rows||[]).filter(m=>m.topic).slice(0,30);
  el.innerHTML = list.length? `<table><thead><tr><th>Market</th><th>Topic</th><th>Result</th><th class="num">Last price</th><th>Source</th></tr></thead><tbody>${list.map(raw=>{const m=normalize(raw); return `<tr><td><strong>${esc(m.title||m.ticker)}</strong><br><span class="small">${esc(m.ticker)}</span></td><td>${esc(TOPICS[m.topic]?.label||'')}</td><td><span class="badge ${m.result==='yes'?'live':'off'}">${esc((m.result||'').toUpperCase()||'—')}</span></td><td class="num">${fmtP(m.lastPrice)}</td><td><a href="${apiUrlFor(m.ticker)}" target="_blank" rel="noopener">API ↗</a></td></tr>`;}).join('')}</tbody></table>` : '<p class="small">No settled markets loaded yet (live mode polls settled markets too; simulation mode has no resolutions until a SIM market is settled manually).</p>';
}
function renderOrderbook(ob, ticker){
  const el=$('#orderbook-wrap'); if(!el) return;
  if(!ob){ el.innerHTML='<p class="small">Order book unavailable (live mode only, or empty book).</p>'; return; }
  const book = ob.orderbook_fp||ob;
  const renderSide=(label, arr, cls)=>{
    const levels=(arr||[]).slice().sort((a,b)=>parseFloat(b[0])-parseFloat(a[0])).slice(0,12);
    const max=Math.max(1,...levels.map(l=>parseFloat(l[1])));
    const total=(arr||[]).reduce((s,l)=>s+parseFloat(l[1]),0);
    return `<h4>${label} bids — ${fmtN(total)} contracts</h4>`+ (levels.length? levels.map(l=>`<div class="ob-bar ${cls}"><span style="width:64px" class="num">${fmtP(parseFloat(l[0]))}</span><div class="bar" style="width:${(parseFloat(l[1])/max*55).toFixed(1)}%"></div><span>${fmtN(parseFloat(l[1]))}</span></div>`).join('') : '<p class="small">No bids.</p>');
  };
  el.innerHTML = renderSide('YES', book.yes_dollars,'') + renderSide('NO', book.no_dollars,'no') + '<p class="small">Kalshi returns bids only: a YES bid at price X ≡ a NO ask at 1−X. <a href="https://docs.kalshi.com/api-reference/market/get-market-orderbook" target="_blank" rel="noopener">Official docs ↗</a></p>';
}
async function selectTicker(ticker){
  state.selected=ticker;
  const m=state.markets.get(ticker); if(!m) return;
  const title=$('#chart-title'); if(title) title.textContent = `${m.title||ticker} · ${ticker}`;
  const meta=$('#chart-meta'); if(meta) meta.innerHTML = `<span class="badge topic">${esc(TOPICS[m.topic]?.label||m.topic||'')}</span> ${m.price!==null?('Price <strong>'+fmtP(m.price)+'</strong>'):''} · Yes ${fmtP(m.yesBid)}/${fmtP(m.yesAsk)} · Vol24h ${fmtN(m.volume24h)} · Notional ${fmt$(m.notional)}`;
  drawChart();
  if (state.mode==='live'){
    const candles = await fetchCandles(m);
    if (candles){ state.candlePts = candlesToPoints(candles); drawChart(); }
    const ob = await fetchOrderbook(ticker); renderOrderbook(ob, ticker);
  } else renderOrderbook(null, ticker);
}
function candlesToPoints(arr){
  return arr.map(c=>{
    const close = num(c.price?.close_dollars ?? c.close_dollars ?? c.price?.open_dollars ?? c.close);
    const t = (c.end_period_ts||c.start_ts||0)*1000;
    return (close!==null&&t)? {t, price:close}: null;
  }).filter(Boolean);
}
function drawChart(){
  const cv=$('#price-chart'); if(!cv) return;
  const dpr=window.devicePixelRatio||1;
  const W=cv.clientWidth||800, H=300;
  cv.width=W*dpr; cv.height=H*dpr;
  const ctx=cv.getContext('2d'); ctx.scale(dpr,dpr); ctx.clearRect(0,0,W,H);
  let pts=[];
  if (state.mode==='live' && state.candlePts && state.candlePts.length>2 && state.range!=='seconds') pts=state.candlePts;
  else {
    const raw=state.ticks.get(state.selected)||[];
    const now=Date.now();
    const span = state.range==='seconds'? 5*60*1000 : state.range==='minutes'? 60*60*1000 : 24*3600*1000;
    pts = raw.filter(p=>now-p.t<=span);
    if (pts.length<2) pts=raw;
    if (state.range==='minutes' && pts.length>120) pts=pts.filter((_,i)=>i%Math.ceil(pts.length/120)===0);
  }
  const L=52,R=14,T=14,B=34, iw=W-L-R, ih=H-T-B;
  ctx.strokeStyle='#233458'; ctx.fillStyle='#93a7cc'; ctx.font='11px sans-serif';
  [0,0.25,0.5,0.75,1].forEach(v=>{ const y=T+ih*(1-v); ctx.beginPath(); ctx.moveTo(L,y); ctx.lineTo(L+iw,y); ctx.stroke(); ctx.fillText(v.toFixed(2), 8, y+4); });
  ctx.fillText('Price ($, YES)', 8, 12);
  if (pts.length<2){ ctx.fillStyle='#93a7cc'; ctx.fillText('Waiting for price ticks… (select a market; live candles load here)', L+10, T+24); return; }
  const t0=pts[0].t, t1=pts[pts.length-1].t||t0+1;
  // x labels
  for(let i=0;i<=4;i++){ const t=t0+(t1-t0)*i/4; const x=L+iw*i/4; const d=new Date(t); ctx.fillText(state.range==='seconds'? d.toLocaleTimeString() : d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}), x-22, H-10); }
  // line
  ctx.strokeStyle='#39d98a'; ctx.lineWidth=2; ctx.beginPath();
  pts.forEach((p,i)=>{ const x=L+iw*(p.t-t0)/Math.max(1,t1-t0); const y=T+ih*(1-p.price); i?ctx.lineTo(x,y):ctx.moveTo(x,y); });
  ctx.stroke();
  // swing markers: ticks where step >= .10 vs previous point
  ctx.fillStyle='#ffb020';
  for(let i=1;i<pts.length;i++){ if(Math.abs(pts[i].price-pts[i-1].price)>=SWING){ const x=L+iw*(pts[i].t-t0)/Math.max(1,t1-t0); const y=T+ih*(1-pts[i].price); ctx.beginPath(); ctx.arc(x,y,4,0,7); ctx.fill(); } }
  // last point
  const last=pts[pts.length-1]; const lx=L+iw*(last.t-t0)/Math.max(1,t1-t0), ly=T+ih*(1-last.price);
  ctx.fillStyle='#4da3ff'; ctx.beginPath(); ctx.arc(lx,ly,4,0,7); ctx.fill();
  const note=$('#chart-note'); if(note) note.textContent = `X = time (${state.range} view) · Y = contract price ($0–$1) · ● amber dots = ≥ $0.10 step between points · ${pts.length} points · ${state.mode==='sim'?'SIMULATION ticks':'source: Kalshi demo API / candlesticks where available'}`;
}
function renderAll(){ renderMarkets(); renderChats(); renderAlertsTable(); renderTrades(); if(state.selected) drawChart(); const lc=$('#last-updated'); if(lc) lc.textContent=new Date().toLocaleTimeString(); }

/* ---------- live loop ---------- */
async function livePoll(first=false){
  try {
    const {markets:raw, base} = await fetchLiveMarkets();
    state.liveBase=base;
    const fresh=new Map();
    for(const r of raw){ const m=normalize(r); if(!m.topic) continue; if(state.topicLock && m.topic!==state.topicLock) continue; fresh.set(m.ticker,m); }
    // compare vs previous prices for swing alerts
    for(const m of fresh.values()){
      const prev=state.prevPrice.get(m.ticker);
      pushTick(m); checkSwing(m, prev);
      state.prevPrice.set(m.ticker, m.price);
    }
    state.markets=fresh;
    if (!state.selected || !state.markets.has(state.selected)){ const top=sortedMarkets()[0]; if(top) state.selected=top.ticker; }
    if (first){ state.mode='live'; renderStatus(); }
    scanStaticStrategies();
    renderAll();
    if (state.selected){ const m=state.markets.get(state.selected); if(m) selectTicker(m.ticker); }
  } catch(e){
    console.warn('Live poll failed:', e);
    if (state.mode!=='sim'){ startSimulation(); const n=$('#sim-note'); if(n) n.innerHTML='Live Kalshi demo API was not reachable from this browser/session ('+esc(e.message||'error')+'), so the dashboard switched to the labelled <strong>SIMULATION</strong>. Retry live any time with the button below — no simulated value is presented as a real price.'; }
  }
}
async function refreshResolutions(){
  if (state.mode!=='live') return;
  const rows=await fetchSettled(); renderResolutions(rows);
  const results=new Map(rows.filter(r=>r.result).map(r=>[r.ticker, r.result]));
  if (results.size) settlePaperWithResults(results);
}
async function executeDemoOrder(sideBook){
  // sideBook: 'bid' buys YES at ask-ish limit; we send current yesAsk as limit price (documented Create Order V2 shape).
  const m=state.markets.get(state.selected); if(!m) return;
  const out=$('#demo-order-result');
  const price = sideBook==='bid' ? m.yesAsk : m.yesBid;
  if (price===null){ if(out) out.textContent='No executable price right now.'; return; }
  try {
    const r=await fetch('/api/portfolio/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticker:m.ticker, side:sideBook, count:'1.00', price:String(price.toFixed(4)), time_in_force:'immediate_or_cancel', self_trade_prevention_type:'taker_at_cross'})});
    const j=await r.json();
    if(out) out.textContent = r.ok? ('Demo order response: '+JSON.stringify(j).slice(0,400)) : ('Demo order not placed: '+(j.error?.message||r.status));
  } catch(e){ if(out) out.textContent='Demo order failed: '+e.message; }
}

/* ---------- init ---------- */
function bindControls(){
  $('#btn-retry-live')?.addEventListener('click', async ()=>{ clearInterval(state.simTimer); state.ticks.clear(); state.prevPrice.clear(); state.mode='pending'; state.candlePts=null; renderStatus(); await livePoll(true); });
  $('#btn-clear-paper')?.addEventListener('click', ()=>{ if(confirm('Clear all paper trades in this browser?')){ state.trades=[]; saveTrades(); renderTrades(); }});
  $('#btn-export')?.addEventListener('click', ()=>{
    const head='id,createdAt,strategy,ticker,topic,mode,side,price,count,status,pnl,resolution\n';
    const body=state.trades.map(t=>[t.id,t.createdAt,t.strategyId,t.ticker,t.topic,t.mode,t.side,t.price,t.count,t.status,t.pnl??'',t.resolution??''].join(',')).join('\n');
    const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([head+body],{type:'text/csv'})); a.download='zencoryx-paper-trades.csv'; a.click();
  });
  document.querySelectorAll('[data-range]').forEach(b=>b.addEventListener('click', async ()=>{ state.range=b.dataset.range; document.querySelectorAll('[data-range]').forEach(x=>x.classList.toggle('primary',x===b)); state.candlePts=null; drawChart(); if(state.mode==='live'&&state.selected) selectTicker(state.selected); }));
  document.querySelectorAll('[data-strat]').forEach(c=>c.addEventListener('change', ()=>{ stratToggles[c.dataset.strat]=c.checked; scanStaticStrategies(); renderTrades(); }));
  ['#chat-all','#chat-roi'].forEach(id=>{ const el=$(id); if(el){ el.addEventListener('mouseenter',()=>el.dataset.paused='1'); el.addEventListener('mouseleave',()=>{el.dataset.paused=''; renderChats();}); }});
  $('#btn-demo-refresh')?.addEventListener('click', async ()=>{
    const el=$('#demo-portfolio');
    try { const b=await (await fetch('/api/portfolio/balance')).json();
      el.innerHTML = b.balance_dollars!==undefined? `<p>Demo balance: <strong>${fmt$(b.balance_dollars)}</strong> · Portfolio value: <strong>${fmt$(b.portfolio_value_dollars)}</strong> <span class="small">(source: GET /portfolio/balance via server proxy)</span></p>` : `<p class="small">${esc(b.error?.message||JSON.stringify(b))}</p>`;
    } catch(e){ el.innerHTML='<p class="small">Demo portfolio needs the server proxy with Kalshi demo credentials configured (see Limitations). Paper portfolio below always works.</p>'; }
  });
  $('#btn-demo-buy')?.addEventListener('click', ()=>executeDemoOrder('bid'));
  $('#btn-demo-sell')?.addEventListener('click', ()=>executeDemoOrder('ask'));
  window.addEventListener('resize', drawChart);
}
async function init(){
  if(!$('#price-chart') && !$('#markets-wrap')) return; // static page
  bindControls();
  renderStatus();
  await checkServer();
  const dBuy=$('#btn-demo-buy'), dSell=$('#btn-demo-sell');
  if (dBuy&&dSell){ const ok=state.serverSigned&&state.ordersEnabled; dBuy.disabled=!ok; dSell.disabled=!ok; dBuy.title=dSell.title= ok?'Send demo BUY YES order via server proxy':'Requires server proxy env: KALSHI_ALLOW_DEMO_ORDERS=1 + demo keys (see Limitations)'; }
  renderTrades(); renderChats(); renderAlertsTable();
  await livePoll(true);
  state.pollTimer=setInterval(()=>{ if(state.mode==='live') livePoll(false); }, POLL_MS);
  setInterval(refreshResolutions, 60000); refreshResolutions();
  setInterval(()=>{ if(state.mode==='live'&&state.selected) selectTicker(state.selected); }, POLL_MS);
}
document.addEventListener('DOMContentLoaded', init);
