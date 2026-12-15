"""Kalshi DEMO signed client. Keys ONLY from env, never commit keys.
Signing per official docs: sign f"{ts_ms}{METHOD}{path_without_query}" (full path from API root, e.g. /trade-api/v2/...)
Ed25519 directly, RSA via RSA-PSS/SHA-256. https://docs.kalshi.com/getting_started/api_keys
Usage: KALSHI_DRY_RUN=1 python3 kalshi_client.py balance|markets|order TICKER bid|ask COUNT PRICE
Order placement uses Create Order (V2) POST /portfolio/events/orders and is blocked unless KALSHI_DRY_RUN=0 explicitly."""
import os, sys, time, base64, json, urllib.request, urllib.parse, uuid

BASE = os.getenv("KALSHI_BASE", "https://external-api.demo.kalshi.co/trade-api/v2").rstrip("/")
KEY_ID = os.getenv("KALSHI_KEY_ID", "")
KEY_PATH = os.getenv("KALSHI_PRIVATE_KEY_PATH", "")

def sign(ts, method, path):
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    from cryptography.hazmat.primitives.asymmetric import padding
    from cryptography.hazmat.primitives import hashes, serialization
    key = serialization.load_pem_private_key(open(KEY_PATH, "rb").read(), password=None)
    msg = f"{ts}{method.upper()}{path.split('?')[0]}".encode()
    sig = key.sign(msg) if isinstance(key, Ed25519PrivateKey) else key.sign(msg, padding.PSS(mgf=padding.MGF1(hashes.SHA256()), salt_length=padding.PSS.DIGEST_LENGTH), hashes.SHA256())
    return base64.b64encode(sig).decode()

def build_v2_order(ticker, side, qty, price):
    """Build a Create Order (V2) payload: https://docs.kalshi.com/api-reference/orders/create-order-v2."""
    side_norm = str(side).lower()
    if side_norm not in ("bid", "ask"):
        raise ValueError("Create Order (V2) requires side='bid' (buy YES) or 'ask' (sell YES)")
    count_val = float(qty)
    price_val = float(price)
    if count_val <= 0 or not (0.0 < price_val < 1.0):
        raise ValueError("count must be > 0 and price must be strictly between 0 and 1 dollars")
    return {
        "ticker": ticker,
        "client_order_id": str(uuid.uuid4()),
        "side": side_norm,
        "count": f"{count_val:.2f}",
        "price": f"{price_val:.4f}",
        "time_in_force": "good_till_canceled",
        "self_trade_prevention_type": "taker_at_cross",
        "post_only": False,
        "cancel_order_on_pause": False,
        "reduce_only": False,
    }

def call(method, path, body=None, auth=False):
    url = BASE + path; headers = {"Content-Type": "application/json"}
    if auth:
        if not KEY_ID or not KEY_PATH: raise SystemExit("Set KALSHI_KEY_ID and KALSHI_PRIVATE_KEY_PATH (see .env.example)")
        sign_path = urllib.parse.urlparse(url).path
        ts = str(int(time.time() * 1000)); headers.update({"KALSHI-ACCESS-KEY": KEY_ID, "KALSHI-ACCESS-TIMESTAMP": ts, "KALSHI-ACCESS-SIGNATURE": sign(ts, method, sign_path)})
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body else None, method=method, headers=headers)
    with urllib.request.urlopen(req, timeout=20) as r: return json.loads(r.read() or b"{}")

if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "markets"
    if cmd == "markets": print(json.dumps(call("GET", "/markets?status=open&limit=5"), indent=1)[:2000])
    elif cmd == "balance": print(call("GET", "/portfolio/balance", auth=True))
    elif cmd == "order":
        _, _, ticker, side, qty, price = sys.argv
        body = build_v2_order(ticker, side, qty, price)
        if os.getenv("KALSHI_DRY_RUN", "1") != "0": print("DRY_RUN: would POST /portfolio/events/orders", body)
        else: print(call("POST", "/portfolio/events/orders", body, auth=True))
    else: raise SystemExit(__doc__)
