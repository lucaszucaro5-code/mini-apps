"""Puente Muse (Hermes/Telegram) -> Supabase para Forma by Luxx.

Comandos (determinísticos, sin exponer secretos):
  python forma_write.py peso 71,8
  python forma_write.py cintura 84
  python forma_write.py pasos 9500
  python forma_write.py foto "C:\\ruta\\foto.jpg" "Cintura relajada"
  python forma_write.py ver            # muestra el registro de hoy

Reglas:
- Lee .secrets.json del repo (ACL restringida); nunca imprime valores secretos.
- Escribe con la key Secret (confiable, local) y RLS intacto para los clientes de la app.
- Usuario de filas: el auth user configurado en .secrets.json (supabase_app_email).
"""

from __future__ import annotations

import json
import sys
import time
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load_secrets() -> dict:
    return json.loads((ROOT / ".secrets.json").read_text(encoding="utf-8-sig"))


def req_json(method: str, url: str, secret: str, payload=None, headers=None) -> dict:
    h = {"apikey": secret, "Authorization": f"Bearer {secret}", "Content-Type": "application/json"}
    if headers:
        h.update(headers)
    r = urllib.request.Request(url, data=json.dumps(payload).encode() if payload is not None else None,
                               headers=h, method=method)
    with urllib.request.urlopen(r, timeout=25) as resp:
        raw = resp.read().decode("utf-8")
    return json.loads(raw) if raw else {}


def get_uid(secrets: dict) -> str:
    url = secrets["supabase_url"].rstrip("/")
    email = secrets.get("supabase_app_email")
    if not email:
        raise SystemExit("ERROR: falta supabase_app_email en .secrets.json")
    users = req_json("GET", f"{url}/auth/v1/admin/users?per_page=100", secrets["supabase_secret"])
    for u in users.get("users", []):
        if u.get("email") == email:
            return u["id"]
    raise SystemExit("ERROR: usuario de la app no encontrado en Auth. Corré migrate_supabase.py --apply primero.")


def upsert_body_log(secrets: dict, uid: str, fields: dict) -> dict:
    url = secrets["supabase_url"].rstrip("/")
    payload = {"user_id": uid, "date": date.today().isoformat(), "source": "muse", **fields}
    return req_json(
        "POST",
        f"{url}/rest/v1/body_logs?on_conflict=user_id,date",
        secrets["supabase_secret"],
        payload,
        headers={"Prefer": "resolution=merge-duplicates"},
    )


def read_today(secrets: dict, uid: str) -> dict:
    url = secrets["supabase_url"].rstrip("/")
    today = date.today().isoformat()
    rows = req_json("GET", f"{url}/rest/v1/body_logs?select=*&user_id=eq.{uid}&date=eq.{today}",
                    secrets["supabase_secret"])
    if rows:
        r = rows[0]
        parts = [f"{k}={v}" for k, v in r.items() if k not in ("id", "user_id", "source", "updated_at") and v is not None]
        return {"found": True, "resumen": "; ".join(parts)}
    return {"found": False, "resumen": "sin registro hoy"}


def upload_photo(secrets: dict, uid: str, path: str, caption: str | None) -> None:
    p = Path(path)
    if not p.is_file():
        raise SystemExit(f"ERROR: no existe la foto {path}")
    url = secrets["supabase_url"].rstrip("/")
    secret = secrets["supabase_secret"]
    filename = f"{int(time.time())}_{p.name}"
    obj_path = f"{uid}/{filename}"
    data = p.read_bytes()
    r = urllib.request.Request(
        f"{url}/storage/v1/object/progress-photos/{obj_path}",
        data=data,
        headers={
            "Authorization": f"Bearer {secret}",
            "apikey": secret,
            "Content-Type": "application/octet-stream",
            "x-upsert": "true",
        },
        method="POST",
    )
    with urllib.request.urlopen(r, timeout=60) as resp:
        resp.read()
    req_json(
        "POST",
        f"{url}/rest/v1/progress_photos",
        secret,
        {"user_id": uid, "date": date.today().isoformat(),
         "storage_path": obj_path, "caption": caption or ""},
        headers={"Prefer": "return=minimal"},
    )


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("Uso: forma_write.py [peso|cintura|pasos|foto|ver] <valor>")
    cmd = sys.argv[1].lower()
    secrets = load_secrets()
    uid = get_uid(secrets)

    if cmd == "ver":
        print("Hoy:", read_today(secrets, uid)["resumen"])
        return

    if cmd == "foto":
        if len(sys.argv) < 3:
            raise SystemExit("Uso: forma_write.py foto <ruta> [caption]")
        upload_photo(secrets, uid, sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
        print("Foto guardada en bucket privado progress-photos y registrada en progress_photos.")
        return

    if len(sys.argv) < 3:
        raise SystemExit("Falta el valor. Ej: forma_write.py peso 71,8")
    raw = sys.argv[2].replace(",", ".")
    try:
        value = float(raw)
    except ValueError:
        raise SystemExit(f"Valor no numérico: {sys.argv[2]}")

    field_map = {"peso": "weight_kg", "cintura": "waist_cm", "pasos": "steps"}
    if cmd not in field_map:
        raise SystemExit("Comando desconocido. Usar: peso | cintura | pasos | foto | ver")
    upsert_body_log(secrets, uid, {field_map[cmd]: int(value) if cmd == "pasos" else value})
    unidad = {"peso": "kg", "cintura": "cm", "pasos": "pasos"}[cmd]
    print(f"Guardado en Forma: {cmd} {value:g} {unidad} ({date.today().strftime('%d/%m/%Y')}).")


if __name__ == "__main__":
    main()
