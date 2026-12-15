// Health endpoint — reports configuration derived from env, never a hardcoded claim.
// Kept in sync with the root api/health.js after finding F-45-01 (2026-12-15): the old
// static response claimed "No private key stored" while sibling routes were serving
// signed demo-account data. A health endpoint must not make claims it cannot verify.
const hasKeyId = Boolean(process.env.KALSHI_KEY_ID || process.env.KALSHI_API_KEY_ID);
const hasPrivateKey = Boolean(process.env.KALSHI_PRIVATE_KEY || process.env.KALSHI_PRIVATE_KEY_PEM);
const privateRoutesToken = Boolean(process.env.DESK_ACCESS_TOKEN && String(process.env.DESK_ACCESS_TOKEN).trim());

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(200).send(JSON.stringify({
    ok: true,
    service: 'zencoryx1-readonly-kalshi-relay',
    environment: 'demo',
    authConfigured: Boolean(hasKeyId && hasPrivateKey),
    privateRoutesLocked: !privateRoutesToken,
    note: 'Public market-data reads need no auth. Signed demo-account routes answer only with DESK_ACCESS_TOKEN.',
    source: 'https://docs.kalshi.com/getting_started/api_environments'
  }));
};
