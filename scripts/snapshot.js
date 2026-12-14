#!/usr/bin/env node
/* Export the deterministic simulator's event definitions to data/markets_simulated.csv. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const simPath = path.join(__dirname, '..', 'docs', 'assets', 'sim.js');
const source = fs.readFileSync(simPath, 'utf8');
const context = { globalThis: {}, console, Date, Math, Buffer };
vm.createContext(context);
vm.runInContext(source, context);
const S = context.globalThis.ZencoryxSim;
if (!S) throw new Error('Could not load simulator');
const e = S.createEngine({ seed: 'zencoryx1-v1' });
const sources = { gas:'https://www.eia.gov/petroleum/', elections:'https://www.fec.gov/introduction/campaign-finance/election-and-voting-information/', culture:'https://www.billboard.com/charts/', crypto:'https://www.coinbase.com/price', golf:'https://www.pgatour.com/leaderboard' };
const rows = ['ticker,topic,title,volume_simulated,model_prob,base_price,status,result,source_url,verified'];
e.events.sort((a,b)=>b.volume-a.volume).forEach(ev => {
  const csv = v => '"' + String(v).replace(/"/g,'""') + '"';
  rows.push([ev.ticker,ev.topic,csv(ev.title),ev.volume,ev.modelProb,ev.price,ev.status,'',sources[ev.topic],'SIMULATED'].join(','));
});
fs.writeFileSync(path.join(__dirname, '..', 'data', 'markets_simulated.csv'), rows.join('\n')+'\n');
console.log(`Wrote ${e.events.length} simulated rows.`);
