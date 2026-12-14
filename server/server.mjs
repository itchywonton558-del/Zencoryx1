import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {createPrivateKey,sign} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.env.KALSHI_BASE_URL || 'https://external-api.demo.kalshi.co';
const keyId = process.env.KALSHI_API_KEY_ID;
const pem = process.env.KALSHI_PRIVATE_KEY_PEM?.replace(/\\n/g, '\n');
const port = Number(process.env.PORT || 8080);
const mime = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml'};

function authHeaders(method, fullPath) {
  if (!keyId || !pem) throw new Error('Backend credentials are not configured');
  const timestamp = Date.now().toString();
  const signPath = fullPath.split('?')[0];
  const signature = sign(null, Buffer.from(`${timestamp}${method}${signPath}`), createPrivateKey(pem)).toString('base64');
  return {'KALSHI-ACCESS-KEY':keyId,'KALSHI-ACCESS-TIMESTAMP':timestamp,'KALSHI-ACCESS-SIGNATURE':signature};
}

const server = http.createServer(async (req,res) => {
  res.setHeader('Access-Control-Allow-Origin', process.env.ALLOWED_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Methods','GET,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  if(req.method==='OPTIONS'){res.writeHead(204).end();return;}
  const url = new URL(req.url,'http://localhost');
  if(url.pathname==='/api/status') {
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({configured:!!(keyId&&pem),environment:'demo',serverTime:new Date().toISOString()}));return;
  }
  if(url.pathname.startsWith('/api/kalshi/')) {
    if(!['GET'].includes(req.method)){res.writeHead(405).end();return;}
    const relativePath=url.pathname.slice('/api/kalshi/'.length);
    // Expose only public market-data reads. Never proxy account/portfolio or write endpoints.
    if(!/^(markets|events)(\/|$)/.test(relativePath)) {res.writeHead(403,{'Content-Type':'application/json'}).end(JSON.stringify({error:'This proxy is restricted to public market and event data.'}));return;}
    const apiPath='/trade-api/v2/'+relativePath+url.search;
    try {
      const upstream=await fetch(base+apiPath,{headers:authHeaders(req.method,apiPath),signal:AbortSignal.timeout(12000)});
      const body=await upstream.text();
      res.writeHead(upstream.status,{'Content-Type':upstream.headers.get('content-type')||'application/json','Cache-Control':'no-store'}).end(body);
    } catch(error) {res.writeHead(502,{'Content-Type':'application/json'}).end(JSON.stringify({error:'Kalshi demo request failed',detail:error.message}));}
    return;
  }
  let file=path.resolve(root,`.${decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname)}`);
  if(!file.startsWith(root+path.sep)&&file!==root){res.writeHead(403).end();return;}
  try {const data=await readFile(file);res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'}).end(data);}
  catch {res.writeHead(404,{'Content-Type':'text/plain'}).end('Not found');}
});
server.listen(port,'0.0.0.0',()=>console.log(`Kalshi dashboard backend listening on 0.0.0.0:${port}; demo=${base}`));
