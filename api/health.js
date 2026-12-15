// Health endpoint — reports ACTUAL server configuration from env, never a hardcoded claim.
// Before 2026-12-15 this file hardcoded `authConfigured:false` / "No private key stored"
// even when the same Vercel project served signed demo-account data (finding F-45-01).
// KALSHI_DEMO_* aliases match the env names provisioned on the relay project
// (session 1ee6eb68) — without them this endpoint under-reports authConfigured.
const hasKeyId = Boolean(process.env.KALSHI_KEY_ID || process.env.KALSHI_API_KEY_ID || process.env.KALSHI_DEMO_KEY_ID);
const hasPrivateKey = Boolean(process.env.KALSHI_PRIVATE_KEY || process.env.KALSHI_PRIVATE_KEY_PEM || process.env.KALSHI_DEMO_PRIVATE_KEY);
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
