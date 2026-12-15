import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const root = process.cwd();
const pages = ['index','gas','elections','culture','crypto','golf','strategies','portfolio','executive-summary','flagged','connections','sources'];
const snapshots = Object.fromEntries(['status','markets','alerts','resolutions','ticks','orderbooks','backtest','paper','account'].map((name) => [name, JSON.parse(fs.readFileSync(path.join(root,`docs/research/data/${name}.json`),'utf8'))]));
const app = fs.readFileSync(path.join(root,'docs/research/app.js'),'utf8');
const context = new Proxy({ canvas: {}, measureText: () => ({ width: 0 }) }, { get: (target, key) => key in target ? target[key] : () => {}, set: (target,key,value) => (target[key]=value,true) });
const windows = []; after(() => windows.forEach((window) => window.close()));
function open(page, overrides = {}) {
  const dom = new JSDOM(fs.readFileSync(path.join(root,`docs/research/${page}.html`),'utf8'), { url:`https://example.test/docs/research/${page}.html`, runScripts:'outside-only', pretendToBeVisual:true });
  const { window } = dom; windows.push(window); const errors=[];
  window.addEventListener('error',(e)=>errors.push(e.message));
  window.fetch=async (url) => { const match=String(url).match(/^data\/([a-z]+)\.json$/); if(match) return {ok:true,json:async()=>overrides[match[1]] ?? snapshots[match[1]]}; return {ok:false,status:503,json:async()=>({})}; };
  window.HTMLCanvasElement.prototype.getContext=()=>context;
  window.HTMLElement.prototype.scrollIntoView=()=>{};
  window.URL.createObjectURL=()=> 'blob:test'; window.URL.revokeObjectURL=()=>{};
  window.eval(app);
  return { dom, window, document:window.document, errors };
}
async function waitFor(check) { for(let i=0;i<500;i++){if(check())return;await new Promise((resolve)=>setTimeout(resolve,10));} throw new Error('dashboard did not render'); }

test('all 12 generated pages execute without runtime errors and static evidence rows are source-linked', async () => {
  for(const page of pages){const x=open(page);await waitFor(()=>x.document.body.dataset.ready==='true'&&x.document.body.dataset.polling!=='busy');assert.deepEqual(x.errors,[],page);const staticRows=[...x.document.querySelectorAll('tbody tr')].filter((r)=>!r.querySelector('[colspan]'));if(['flagged','connections','sources'].includes(page)){assert.ok(staticRows.length>0,page);for(const row of staticRows)assert.ok(row.querySelector('a[href^="https://"]'),page);}x.window.close();}
});

test('overview renders 25 strict events, grouped contracts, both chats and source-linked orderbook', async () => {
  const x=open('index');await waitFor(()=>x.document.querySelector('#kpiMarkets')?.textContent==='25');
  assert.equal(x.document.querySelectorAll('#marketRows tr').length,25);
  assert.equal(x.document.querySelectorAll('#marketRows details').length,25);
  assert.ok(x.document.querySelector('#marketRows details a[data-chart]'));
  assert.equal(x.document.querySelector('#marketRows details a[data-chart]').getAttribute('href'),'#priceChart');
  assert.ok(x.document.querySelector('#marketRows').textContent.includes('Event API'));
  assert.ok(x.document.querySelector('#marketRows').textContent.includes('KXAAAGASM'));
  assert.ok(!x.document.querySelector('#marketRows').textContent.includes('KXWTIMAX'));
  assert.ok(x.document.querySelector('#chatAll .message'));
  assert.ok(x.document.querySelector('#chatRoi .message'));
  assert.ok(x.document.querySelector('#chartMarket option'));
  assert.ok(x.document.querySelector('#chartSource a[href^="https://"]'));
  assert.ok(x.document.querySelector('#orderbook').textContent.includes('Official book'));
  assert.ok(x.document.querySelector('#orderbook a[href^="https://"]'));
  assert.ok(x.document.querySelector('#feedStatus').textContent.includes('browser polling unavailable'));
  x.window.close();
});

test('topic filtering, market search and chart ranges are interactive', async () => {
  const x=open('index');await waitFor(()=>x.document.querySelector('#kpiMarkets')?.textContent==='25');
  x.document.querySelector('#topicTabs [data-topic="gas"]').click();assert.equal(x.document.querySelectorAll('#marketRows tr').length,5);assert.equal(x.document.querySelector('#kpiMarkets').textContent,'5');
  const input=x.document.querySelector('#marketSearch');input.value='diesel';input.dispatchEvent(new x.window.Event('input',{bubbles:true}));assert.ok(x.document.querySelectorAll('#marketRows tr').length>=1);assert.ok(!x.document.querySelector('#marketRows').textContent.includes('KXAAAGASM'));
  const button=x.document.querySelector('[data-window="60"]');button.click();assert.equal(button.classList.contains('active'),true);assert.equal(x.document.querySelector('[data-window="86400"]').classList.contains('active'),false);
  const chartLink=x.document.querySelector('#marketRows details a[data-chart]');if(chartLink){chartLink.click();assert.equal(x.document.querySelector('#chartMarket').value,chartLink.dataset.chart);await waitFor(()=>x.document.body.dataset.polling==='idle');}
  x.window.close();
});

test('topic page stays scoped and strategy/portfolio evidence remains distinct', async () => {
  const gas=open('gas');await waitFor(()=>gas.document.querySelector('#kpiMarkets')?.textContent==='5');assert.equal(gas.document.querySelectorAll('#marketRows tr').length,5);assert.ok(!gas.document.querySelector('#marketRows').textContent.includes('KXBTC'));gas.window.close();
  const strategy=open('strategies');await waitFor(()=>strategy.document.querySelector('#topicRows')?.textContent.includes('Gas prices'));assert.equal(strategy.document.querySelectorAll('#topicRows tr').length,5);assert.ok(strategy.document.querySelector('#strategyRows').textContent.includes('series-fee'));strategy.window.close();
  const portfolio=open('portfolio');await waitFor(()=>portfolio.document.body.dataset.ready==='true'&&(portfolio.document.querySelector('#paperRows')?.textContent||'').trim().length>0);const paperBody=portfolio.document.querySelector('#paperRows');const paperRows=[...paperBody.querySelectorAll('tr')];const placeholder=paperBody.querySelector('tr td[colspan]');if(placeholder){assert.ok(paperBody.textContent.includes('No forward'),'empty ledger keeps the explicit placeholder');}else{assert.ok(paperRows.length>0,'forward ledger renders rows once ready');for(const row of paperRows)assert.ok(row.querySelector('a[href^="https://"]'),'every forward paper row keeps its official source link');}assert.equal(portfolio.document.querySelector('#accountBalance').textContent,'—');assert.ok(portfolio.document.querySelector('#accountRows').textContent.includes('Account not verified'));assert.ok(portfolio.document.querySelector('#fillRows').textContent.includes('Account not verified'));assert.ok(portfolio.document.querySelector('#orderRows').textContent.includes('Account not verified'));portfolio.window.close();
});
