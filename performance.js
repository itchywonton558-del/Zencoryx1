(() => {
  'use strict';
  const get=key=>{try{return JSON.parse(localStorage.getItem(`signaldesk:${key}`))||[];}catch{return[];}};
  const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const sourceUrl=x=>{const s=String(x??'');return /^https:\/\/external-api\.demo\.kalshi\.co\/trade-api\/v2\/markets\/[A-Za-z0-9_-]+$/.test(s)?esc(s):'#';};
  const money=x=>`${Number(x)>=0?'+':''}$${Number(x||0).toFixed(2)}`;
  const topic=x=>({gas:'Gas prices',elections:'Elections',culture:'Culture',crypto:'Crypto',golf:'Golf'}[x]||'Unclassified');
  const trades=get('trades'),positions=get('positions');
  const resolved=positions.filter(p=>p.status==='settled'&&['yes','no'].includes(p.resolution));
  const open=positions.filter(p=>p.status==='open');
  const settledPnl=resolved.reduce((s,p)=>s+Number(p.pnl||0),0);
  const wins=resolved.filter(p=>Number(p.pnl)>0).length;
  const buys=trades.filter(t=>t.type==='buy');
  const set=(id,value)=>{const n=document.getElementById(id);if(n)n.textContent=value;};
  set('analysis-trades',buys.length.toLocaleString());set('analysis-resolved',resolved.length.toLocaleString());set('analysis-pnl',money(settledPnl));set('analysis-win',resolved.length?`${Math.round(wins/resolved.length*100)}%`:'—');
  const keys=new Map();for(const p of resolved){const k=`${p.strategy||'Untagged'}|${p.category||''}`;const v=keys.get(k)||{strategy:p.strategy||'Untagged',category:p.category,count:0,wins:0,pnl:0};v.count++;if(Number(p.pnl)>0)v.wins++;v.pnl+=Number(p.pnl||0);keys.set(k,v);}
  const strategies=document.getElementById('strategy-rows');if(strategies)strategies.innerHTML=keys.size?[...keys.values()].sort((a,b)=>b.pnl-a.pnl).map(x=>`<tr><td>${esc(x.strategy)}</td><td>${esc(topic(x.category))}</td><td>${x.count}</td><td>${x.wins}</td><td>${money(x.pnl)}</td><td>${x.count<30?'Small sample; not predictive':'Historical paper sample only'}</td></tr>`).join(''):'<tr><td colspan="6">No settled paper positions recorded in this browser.</td></tr>';
  const openRows=document.getElementById('open-rows');if(openRows)openRows.innerHTML=open.length?open.map(p=>`<tr><td>${esc(p.title)}<br><code>${esc(p.ticker)}</code></td><td>${esc(String(p.side||'').toUpperCase())}</td><td>${Number(p.quantity)||''}</td><td>$${Number(p.entry||0).toFixed(2)}</td><td>${esc(p.strategy)}</td><td>Unresolved</td><td><a href="${sourceUrl(p.source)}" target="_blank" rel="noopener">Official market API ↗</a></td></tr>`).join(''):'<tr><td colspan="7">No open paper positions.</td></tr>';
  const history=document.getElementById('trade-rows');if(history)history.innerHTML=trades.length?trades.slice(0,300).map(t=>`<tr><td>${esc(new Date(t.at).toLocaleString())}</td><td>${esc(t.type==='settle'?'Settlement':'Paper buy')}</td><td>${esc(t.title)}<br><code>${esc(t.ticker)}</code></td><td>${esc(topic(t.category))}</td><td>${esc(String(t.side||'').toUpperCase())}${t.resolution?` → ${esc(t.resolution.toUpperCase())}`:''}</td><td>${Number(t.quantity)||''}</td><td>${t.type==='settle'?`${money(t.pnl)} P&amp;L`:`$${Number(t.price||0).toFixed(2)} entry`}</td><td>${esc(t.strategy||'Unspecified')}</td><td><a href="${sourceUrl(t.source)}" target="_blank" rel="noopener">Official market API ↗</a></td></tr>`).join(''):'<tr><td colspan="9">No simulated trades recorded in this browser.</td></tr>';
})();
