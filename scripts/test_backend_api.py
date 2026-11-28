#!/usr/bin/env python3
"""Smoke-test the actual local PostgREST boundary without logging credentials."""
import base64
import hashlib
import hmac
import json
import subprocess
import time
from urllib.error import HTTPError
from urllib.parse import urlparse
from urllib.request import Request, urlopen


def encode(value):
    return base64.urlsafe_b64encode(json.dumps(value, separators=(",", ":")).encode()).decode().rstrip("=")


def main():
    state = subprocess.run(["supabase", "status", "--output", "json"], check=True, text=True, capture_output=True)
    config = json.loads(state.stdout)
    base = config["API_URL"].rstrip("/")
    if urlparse(base).hostname not in ("localhost", "127.0.0.1", "::1"):
        raise RuntimeError("Refusing to run against a non-local API")

    def request(path, token, method="POST", body=None, schema="api"):
        req = Request(base + "/rest/v1/" + path, method=method,
            data=None if method == "GET" else json.dumps(body or {}).encode(),
            headers={"apikey": config["ANON_KEY"], "Authorization": "Bearer " + token,
                "Content-Type": "application/json", "Accept-Profile": schema, "Content-Profile": schema})
        try:
            with urlopen(req, timeout=15) as response:
                return response.status, json.load(response)
        except HTTPError as error:
            return error.code, json.load(error)

    anon = config["ANON_KEY"]
    status, menu = request("rpc/get_menu", anon)
    assert status == 200 and menu["business"]["status"] == "closed", (status, menu)
    assert "products" in menu and "combos" in menu
    print("PASS: anonymous get_menu works through the exposed api schema; seed remains closed")
    for token, label in [(anon, "anonymous"), (config["SERVICE_ROLE_KEY"], "service role")]:
        status, result = request("orders?select=*", token, method="GET")
        assert status in (401, 403, 404), (label, status, result)
        status, result = request("orders?select=*", token, method="GET", schema="churru_private")
        assert status == 406 and result.get("code") == "PGRST106", (label, status, result)
        print(f"PASS: {label} cannot query domain tables or expose the private schema")
    for rpc in ["admin_get_configuration", "worker_expire_reservations"]:
        status, result = request("rpc/" + rpc, anon)
        assert status in (401, 403, 404), (rpc, status, result)
    print("PASS: anonymous callers cannot invoke staff or backend RPCs")
    header = encode({"alg": "HS256", "typ": "JWT"})
    payload = encode({"role": "authenticated", "sub": "b0000000-0000-0000-0000-000000000001", "aud": "authenticated", "exp": int(time.time()) + 60})
    signature = base64.urlsafe_b64encode(hmac.new(config["JWT_SECRET"].encode(), (header + "." + payload).encode(), hashlib.sha256).digest()).decode().rstrip("=")
    status, result = request("rpc/admin_get_configuration", header + "." + payload + "." + signature)
    assert status == 403 and result.get("message") == "Staff permission required", (status, result)
    print("PASS: a valid signed-in non-staff JWT still cannot administer the business")
    status, result = request("rpc/worker_expire_reservations", config["SERVICE_ROLE_KEY"])
    assert status == 200 and "expired" in result, (status, result)
    print("PASS: backend capability works without direct table access")


if __name__ == "__main__":
    main()
