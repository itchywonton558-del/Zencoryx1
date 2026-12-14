#!/usr/bin/env node
/* Measurement probe — run in GitHub Actions (normal egress; sandbox has none, F-01).
 * Measures, never infers:
 *  1) Public REST GET: status + Access-Control-Allow-Origin (browser-readable?)
 *  2) Preflight for signed headers (KALSHI-ACCESS-*): allow-headers listing?
 *  3) WebSocket handshake WITHOUT auth headers (browsers cannot send custom
 *     WS headers — does Kalshi accept anonymous public-channel connections?)
 *     Raw HTTP(S) upgrade via node:tls to observe the real status code.
 *
 * Writes data/cors-probe.json. Exit 0 (evidence is data, not a gate).
 */
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import tls from "node:tls";

const REST = process.env.KALSHI_REST || "https://external-api.demo.kalshi.co/trade-api/v2";
const WS = process.env.KALSHI_WS || "wss://external-api-ws.demo.kalshi.co/trade-api/ws/v2";
const ORIGIN = process.env.PROBE_ORIGIN || "https://example.github.io";
const OUT = path.resolve("data/cors-probe.json");

const restUrl = new URL(REST);
const wsUrl = new URL(WS);

const result = {
  probedAt: new Date().toISOString(),
  restBase: REST,
  wsBase: WS,
  originSent: ORIGIN,
  publicReads: null,
  publicReadStatus: null,
  allowOriginHeader: null,
  allowHeaders: null,
  allowMethods: null,
  preflightStatus: null,
  signedRequests: null,
  wsAnonymous: null,
  wsAnonymousDetail: null,
  runId: process.env.GITHUB_RUN_ID || null,
  runUrl: process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
    ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : null,
  note: "Measured from this GitHub Actions runner. null = not measured."
};

async function simpleGet() {
  const res = await fetch(`${REST}/exchange/status`, {
    headers: { Origin: ORIGIN, Accept: "application/json" }
  });
  result.publicReadStatus = res.status;
  result.allowOriginHeader = res.headers.get("access-control-allow-origin");
  const aah = res.headers.get("access-control-allow-headers");
  const aam = res.headers.get("access-control-allow-methods");
  if (aam) result.allowMethods = aam;
  const body = await res.text();
  result.publicReadBodySnippet = body.slice(0, 200);
  const echoed = result.allowOriginHeader === ORIGIN || result.allowOriginHeader === "*";
  result.publicReads = res.ok && echoed
    ? `Allowed — status ${res.status}, access-control-allow-origin: ${result.allowOriginHeader}`
    : `Blocked or non-200 — status ${res.status}, ACAO: ${result.allowOriginHeader ?? "(none)"}`;
  return aah;
}

async function preflightSigned() {
  const res = await fetch(`${REST}/portfolio/balance`, {
    method: "OPTIONS",
    headers: {
      Origin: ORIGIN,
      "Access-Control-Request-Method": "GET",
      "Access-Control-Request-Headers": "KALSHI-ACCESS-KEY,KALSHI-ACCESS-SIGNATURE,KALSHI-ACCESS-TIMESTAMP"
    }
  });
  result.preflightStatus = res.status;
  const allow = res.headers.get("access-control-allow-headers") || "";
  result.allowHeaders = allow || "(none)";
  result.preflightAllowOrigin = res.headers.get("access-control-allow-origin");
  const need = ["kalshi-access-key", "kalshi-access-signature", "kalshi-access-timestamp"];
  const lower = allow.toLowerCase();
  const allListed = need.every(h => lower.includes(h));
  const acaoOk = result.preflightAllowOrigin === ORIGIN || result.preflightAllowOrigin === "*";
  result.signedRequests = allListed && acaoOk && res.ok
    ? `Allowed — preflight ${res.status} lists all KALSHI-ACCESS-* headers`
    : `Blocked by preflight — status ${res.status}, allow-headers: "${allow}", ACAO: ${result.preflightAllowOrigin ?? "(none)"}`;
}

/* Raw TLS socket: send an HTTP/1.1 WebSocket upgrade with NO KALSHI headers,
 * read the response status line + a few headers, then destroy. */
function wsHandshakeAnonymous(timeoutMs = 8000) {
  return new Promise((resolve) => {
    const path = (wsUrl.pathname || "/trade-api/ws/v2") + (wsUrl.search || "");
    const key = Buffer.from(Math.random().toString(36).slice(2) + "kalshi-probe").toString("base64").slice(0, 24).padEnd(24, "=");
    const socket = tls.connect({
      host: wsUrl.hostname,
      port: wsUrl.port ? Number(wsUrl.port) : 443,
      servername: wsUrl.hostname,
      rejectUnauthorized: false // measurement only; record separately
    }, () => {
      socket.write(
        `GET ${path} HTTP/1.1\r\n` +
        `Host: ${wsUrl.hostname}\r\n` +
        `Upgrade: websocket\r\n` +
        `Connection: Upgrade\r\n` +
        `Sec-WebSocket-Key: ${key}\r\n` +
        `Sec-WebSocket-Version: 13\r\n` +
        `Origin: ${ORIGIN}\r\n` +
        `\r\n`
      );
    });
    let buf = "";
    const done = (val) => { try { socket.destroy(); } catch {} resolve(val); };
    socket.setTimeout(timeoutMs, () => done({ error: "timeout" }));
    socket.on("data", (d) => {
      buf += d.toString("latin1");
      const idx = buf.indexOf("\r\n\r\n");
      if (idx >= 0) {
        const head = buf.slice(0, idx);
        const statusLine = head.split("\r\n")[0];
        const m = statusLine.match(/HTTP\/1\.[01]\s+(\d{3})/);
        const headers = {};
        for (const line of head.split("\r\n").slice(1)) {
          const i = line.indexOf(":");
          if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
        }
        done({ status: m ? Number(m[1]) : null, statusLine, headers });
      }
    });
    socket.on("error", (e) => done({ error: e.message }));
    socket.on("close", () => resolve({ error: "closed-before-response" }));
  });
}

try {
  const aah = await simpleGet().catch(e => { result.publicReads = `Fetch error: ${e.message}`; return null; });
  await preflightSigned().catch(e => { result.signedRequests = `Preflight error: ${e.message}`; });
  if (aah && !result.allowHeaders) result.allowHeaders = aah;

  const ws = await wsHandshakeAnonymous();
  if (ws.error) {
    result.wsAnonymous = `Handshake failed at transport: ${ws.error}`;
    result.wsAnonymousDetail = ws.error;
  } else if (ws.status === 101) {
    result.wsAnonymous = "Accepted — HTTP 101 Switching Protocols without KALSHI-ACCESS-* headers";
    result.wsAnonymousDetail = JSON.stringify(ws.headers);
  } else if (ws.status === 401 || ws.status === 403) {
    result.wsAnonymous = `Rejected — HTTP ${ws.status} without KALSHI-ACCESS-* headers (auth required for browser WS; F-09)`;
    result.wsAnonymousDetail = ws.statusLine;
  } else {
    result.wsAnonymous = `Unexpected — ${ws.statusLine || JSON.stringify(ws)}`;
    result.wsAnonymousDetail = JSON.stringify(ws.headers || {});
  }
} catch (e) {
  result.probeError = String(e);
}

await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
