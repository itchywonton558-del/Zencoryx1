module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(200).send(JSON.stringify({
    ok: true,
    service: 'zencoryx1-readonly-kalshi-relay',
    environment: 'demo',
    authConfigured: false,
    note: 'No private key stored. Public Kalshi demo market-data reads only.'
  }));
};
