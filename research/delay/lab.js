function replay(state, fade, delay, stress, topic) {
  const rows = []
  for (const a of state.alerts) {
    if (a.basis !== 'last_price' || !(Math.abs(a.delta) >= .1) ||
        (topic !== 'All' && topic !== a.topic)) continue
    const yes = (a.delta < 0) === fade
    const ticks = (state.history[a.ticker] || []).filter(t => t[0] > a.ts).sort((a,b)=>a[0]-b[0])
    const price = (tick, buy) => {
      if (!tick) return null
      const [,,bid,ask] = tick
      if (![bid,ask].every(Number.isFinite) || !(0 < bid && bid <= ask && ask < 1)) return null
      return (yes ? (buy ? ask : bid) : 1 - (buy ? bid : ask)) * 100
    }
    const entry = price(ticks[delay-1], true)
    const exit = price(ticks[delay], false)
    const net = entry == null || exit == null ? null : exit-entry-stress
    rows.push([a.ticker,a.iso,yes?'YES':'NO',entry,exit,net,net==null?'Unverified · incomplete':'Simulation'])
  }
  return rows.reverse()
}
if (typeof document === 'undefined') module.exports = replay
else {
  const summary = document.querySelector('#summary')
  fetch('../../data/live/engine-state.json',{cache:'no-store'}).then(r=>r.json()).then(state=>{
    function draw() {
      const [mode,lag,cost,topic] = Array.from(document.querySelectorAll('select'),s=>s.value)
      const rows = replay(state, mode==='Fade', +lag, +cost, topic)
      const complete = rows.filter(r=>r[5]!=null)
      const total = complete.reduce((n,r)=>n+r[5],0)
      summary.textContent = `${new Date(state.updatedAt*1000).toISOString()} · ${complete.length}/${rows.length} paired · ${complete.length ? total.toFixed(2)+'¢ simulated net' : 'Insufficient evidence'}`
      const body = document.querySelector('tbody')
      body.replaceChildren()
      for (const [ticker,...values] of rows) {
        const row = body.insertRow()
        const link = document.createElement('a')
        link.href = 'https://external-api.demo.kalshi.co/trade-api/v2/markets/'+encodeURIComponent(ticker)
        link.textContent = ticker
        row.insertCell().append(link)
        for (const v of values) row.insertCell().textContent = typeof v==='number'?v.toFixed(2):v??''
      }
    }
    document.addEventListener('change',draw)
    draw()
  }).catch(()=>summary.textContent='Snapshot unavailable · unverified')
}
