export function stress(rows,cents){
 const events=new Map(), ids=new Set()
 let gross=0, net=0
 for(const t of rows){
  if(!t.event_ticker || !t.id || ids.has(t.id) || t.mode!=='sim' || !Number.isInteger(t.contracts) || t.contracts<=0 || !Number.isFinite(t.pnl) || !Number.isFinite(t.cost) || !['yes','no'].includes(t.resolution) || !['yes','no'].includes(t.side) || Math.abs((t.side===t.resolution?t.contracts:0)-t.cost-t.pnl)>0.00001) throw Error('Unverified ledger')
  ids.add(t.id)
  gross+=t.pnl
  const p=t.pnl-cents*t.contracts/100
  net+=p
  events.set(t.event_ticker,(events.get(t.event_ticker)||0)+p)
 }
 return {gross,net,count:events.size,worst:events.size>1?net-Math.max(...events.values()):null}
}
