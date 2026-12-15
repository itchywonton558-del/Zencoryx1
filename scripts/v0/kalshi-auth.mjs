// Kalshi demo REST client with Ed25519/RSA-PSS request signing.
// Spec: https://docs.kalshi.com/getting_started/api_keys
//   pre-sign text = timestampMs + METHOD + full path from API root, query string stripped.
// Credentials come only from the environment; nothing is read from the repo.
//   KALSHI_DEMO_KEY_ID           API key id
//   KALSHI_DEMO_PRIVATE_KEY      PEM text, or
//   KALSHI_DEMO_PRIVATE_KEY_FILE path to a PEM file outside the repo
import crypto from "node:crypto";
import fs from "node:fs";

export const DEMO_ROOT = "https://external-api.demo.kalshi.co";
export const API_PREFIX = "/trade-api/v2";

function loadKey() {
  const pem =
    process.env.KALSHI_DEMO_PRIVATE_KEY ||
    (process.env.KALSHI_DEMO_PRIVATE_KEY_FILE &&
      fs.readFileSync(process.env.KALSHI_DEMO_PRIVATE_KEY_FILE, "utf8"));
  if (!process.env.KALSHI_DEMO_KEY_ID || !pem) {
    throw new Error("Missing KALSHI_DEMO_KEY_ID and KALSHI_DEMO_PRIVATE_KEY(_FILE)");
  }
  return { keyId: process.env.KALSHI_DEMO_KEY_ID, key: crypto.createPrivateKey(pem.trim()) };
}

let cached;
function creds() {
  cached ??= loadKey();
  return cached;
}

function sign(key, text) {
  const msg = Buffer.from(text, "utf8");
  if (key.asymmetricKeyType === "ed25519") return crypto.sign(null, msg, key).toString("base64");
  return crypto
    .sign("sha256", msg, {
      key,
      padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
    })
    .toString("base64");
}

export async function kalshi(method, endpoint, { body, auth = true } = {}) {
  const path = API_PREFIX + endpoint;
  const headers = { Accept: "application/json" };
  if (auth) {
    const { keyId, key } = creds();
    const ts = String(Date.now());
    headers["KALSHI-ACCESS-KEY"] = keyId;
    headers["KALSHI-ACCESS-TIMESTAMP"] = ts;
    headers["KALSHI-ACCESS-SIGNATURE"] = sign(key, ts + method + path.split("?")[0]);
  }
  if (body) headers["Content-Type"] = "application/json";
  const res = await fetch(DEMO_ROOT + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const err = new Error(`${method} ${path.split("?")[0]} -> ${res.status} ${text.slice(0, 300)}`);
    err.status = res.status;
    err.body = json;
    throw err;
  }
  return json;
}

export async function paginate(endpoint, listKey, { auth = true, maxPages = 20 } = {}) {
  const out = [];
  let cursor = "";
  for (let i = 0; i < maxPages; i++) {
    const sep = endpoint.includes("?") ? "&" : "?";
    const data = await kalshi("GET", endpoint + (cursor ? `${sep}cursor=${encodeURIComponent(cursor)}` : ""), { auth });
    out.push(...(data?.[listKey] ?? []));
    cursor = data?.cursor ?? "";
    if (!cursor) break;
  }
  return out;
}
