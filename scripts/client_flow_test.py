"""Valida el flujo que usará la PWA: login email/password con publishable key -> JWT -> RLS.

No imprime secretos ni tokens; solo resultado de cada paso.
"""

from __future__ import annotations

import json
import urllib.request

SUPABASE_URL = "https://eklxzvtujvisvjtblohf.supabase.co"
PUBLISHABLE = "sb_publishable_03Yk50XAz5ydyK5aBjwTSA_w5xtzSMP"


def http(method: str, url: str, body=None, headers=None) -> tuple[int, dict]:
    h = {"apikey": PUBLISHABLE, "Content-Type": "application/json"}
    if headers:
        h.update(headers)
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None,
                                 headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            raw = r.read().decode("utf-8")
            return r.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode("utf-8") or "{}")


def main() -> None:
    import sys
    from pathlib import Path

    secrets = json.loads(Path("C:/dev/apps/mini-apps/.secrets.json").read_text(encoding="utf-8-sig"))
    email = secrets["supabase_app_email"]
    password = secrets["supabase_app_password"]

    # 1) login por password
    code, data = http("POST", f"{SUPABASE_URL}/auth/v1/token?grant_type=password",
                      {"email": email, "password": password})
    print(f"1) login: HTTP {code}")
    if code != 200:
        print("   error:", data)
        sys.exit(1)
    token = data.get("access_token", "")
    print(f"   access_token: {len(token)} chars, expires_in={data.get('expires_in')}")

    # 2) RLS sobre body_logs con JWT del usuario
    code, rows = http("GET", f"{SUPABASE_URL}/rest/v1/body_logs?select=date,weight_kg,source&order=date.desc&limit=5",
                      headers={"Authorization": f"Bearer {token}"})
    print(f"2) body_logs (JWT): HTTP {code}, filas={len(rows) if isinstance(rows, list) else rows}")
    if isinstance(rows, list) and rows:
        print("   últimas:", [f"{r['date']}->{r['weight_kg']}" for r in rows])

    # 3) RLS sin JWT (debe negar: 401)
    code, _ = http("GET", f"{SUPABASE_URL}/rest/v1/body_logs?select=date&limit=1")
    print(f"3) body_logs SIN token: HTTP {code} (esperado 401)")

    # 4) lectura de plan (rutina) con JWT
    code, days = http("GET", f"{SUPABASE_URL}/rest/v1/routine_days?select=id,day_key,label&order=day_key.asc",
                      headers={"Authorization": f"Bearer {token}"})
    print(f"4) routine_days (JWT): HTTP {code}, días={len(days) if isinstance(days, list) else days}")
    if isinstance(days, list):
        for d in days:
            print("   ", d["day_key"], "-", d["label"])

    # 5) revisión semanal vacía (JWT)
    code, revs = http("GET", f"{SUPABASE_URL}/rest/v1/weekly_reviews?select=id,week_label,status",
                      headers={"Authorization": f"Bearer {token}"})
    print(f"5) weekly_reviews (JWT): HTTP {code}, count={len(revs) if isinstance(revs, list) else revs}")


if __name__ == "__main__":
    main()
