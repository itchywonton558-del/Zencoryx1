/**
 * Vercel serverless entrypoint — re-exports the Kalshi demo backend.
 * Keep logic in server/index.js so it can also run locally (`node server/index.js`).
 */
const app = require('../server/index.js');
module.exports = app;
