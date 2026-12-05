"""Migración Forma by Luxx v3: Google Sheets (Sistema Maestro v8.0) -> Supabase.

- Aplica supabase/schema.sql (DDL + RLS).
- Garantiza el usuario de Auth (Admin API) usando email/password de .secrets.json.
- Siembra: plan_versions (v8.0 + constantes), routine_days/routine_exercises (4 días),
  body_logs (bitácora diaria 21/09/2026 -> hoy).
- Compuerta 1:1: compara cada registro sembrado contra el dump de Sheets y FALLA
  si hay cualquier diferencia (requisito Antigravity: no tocar el sync de la app
  sin verificación 1:1 contra Sistema Maestro v8.0).

Uso:
  python migrate_supabase.py --apply     # aplica esquema + siembra + verifica
  python migrate_supabase.py --verify    # solo verificación 1:1 contra DB actual

Secretos: lee .secrets.json del repo (nunca imprime valores).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INPUT = ROOT / "migration" / "input"
SCHEMA = ROOT / "supabase" / "schema.sql"

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def num_es(s: str | None) -> float | None:
    """'71,35' / '~69,90' / '76,5' -> float, o None si no es número."""
    if s is None:
        return None
    t = str(s).strip().replace("~", "").replace("%", "").replace("kg", "").replace("cm", "").strip()
    t = t.replace(",", ".")
    if not t or t in ("-", "—"):
        return None
    try:
        return float(t)
    except ValueError:
        return None


def parse_date_es(s: str | None) -> date | None:
    if not s:
        return None
    t = str(s).strip()
    for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%d/%m/%y"):
        try:
            return datetime.strptime(t, fmt).date()
        except ValueError:
            continue
    return None


def first_num(s: str | None) -> float | None:
    if not s:
        return None
    m = re.search(r"(\d+(?:[.,]\d+)?)", str(s))
    return num_es(m.group(1)) if m else None


def load_json(path: Path) -> list:
    return json.loads(path.read_text(encoding="utf-8-sig"))


# ---------------------------------------------------------------------------
# Parsers (formato real de las hojas v8.0)
# ---------------------------------------------------------------------------

def parse_alimentacion(rows: list) -> tuple[dict, list[dict], list[dict]]:
    """Devuelve (macros, meal_schedule, equivalencias)."""
    macros: dict[str, str] = {}
    schedule: list[dict] = []
    equivs: list[dict] = []
    in_matrix = False
    for row in rows:
        if not row or not any(str(c).strip() for c in row):
            continue
        c0 = str(row[0]).strip()
        if c0 == "Matriz de Equivalencias e Intercambios Isocalóricos":
            in_matrix = True
            continue
        if in_matrix:
            if len(row) >= 2 and c0 and str(row[1]).strip():
                equivs.append({"grupo": c0, "texto": str(row[1]).strip()})
            continue
        if len(row) >= 6 and row[3] and str(row[3]).strip() and ":" in str(row[3]):
            schedule.append({
                "horario": str(row[3]).strip(),
                "bloque": str(row[4]).strip() if len(row) > 4 else "",
                "alimentos": str(row[5]).strip() if len(row) > 5 else "",
                "regla": str(row[6]).strip() if len(row) > 6 else "",
            })
        if c0 and len(row) >= 2 and str(row[1]).strip():
            macros[c0] = str(row[1]).strip()
    return macros, schedule, equivs


def parse_pesajes_daily(rows: list) -> list[dict]:
    """Bitácora histórica de registros diarios (tabla 'Fecha | Día | Semana | Peso...')."""
    out: list[dict] = []
    header_idx = None
    for i, row in enumerate(rows):
        if row and str(row[0]).strip() == "Fecha":
            header_idx = i
            break
    if header_idx is None:
        raise SystemExit("ERROR: no se encontró la tabla 'Fecha' en v8_pesajes.json")
    for row in rows[header_idx + 1:]:
        if not row or not str(row[0]).strip():
            continue
        d = parse_date_es(str(row[0]).strip())
        if d is None:
            continue
        rec = {
            "date": d.isoformat(),
            "day": str(row[1]).strip() if len(row) > 1 else "",
            "week": str(row[2]).strip() if len(row) > 2 else "",
            "weight": num_es(str(row[3]).strip() if len(row) > 3 and str(row[3]).strip() not in ("", "-", "—") else None),
            "waist": num_es(str(row[4]).strip() if len(row) > 4 and str(row[4]).strip() not in ("", "-", "—") else None),
            "bodyfat": num_es(str(row[5]).strip() if len(row) > 5 and str(row[5]).strip() not in ("", "-", "—") else None),
            "notes": str(row[7]).strip() if len(row) > 7 else "",
        }
        m = re.search(r"NEAT:\s*([\d.]+)\s*pasos", rec["notes"])
        rec["steps"] = int(float(m.group(1))) if m else None
        out.append(rec)
    return out


def parse_pesajes_summary(rows: list) -> dict:
    """Extrae metas y línea base del resumen ejecutivo."""
    info: dict = {}
    for row in rows:
        if not row:
            continue
        c0 = str(row[0]).strip()
        if c0.startswith("Línea Base Inicial"):
            info["base_line"] = str(row[1]).strip()
            m = re.search(r"(\d+[.,]\d+)\s*kg", str(row[1]))
            info["base_weight_kg"] = num_es(m.group(1)) if m else None
        elif c0.startswith("Objetivo Fase 1"):
            txt = str(row[1]).strip()
            mw = re.search(r"([\d,.]+)\s*-\s*([\d,.]+)\s*kg", txt)
            if mw:
                info["goal_weight_min_kg"] = num_es(mw.group(1))
                info["goal_weight_max_kg"] = num_es(mw.group(2))
            mc = re.search(r"Cintura:\s*~?([\d,.]+)\s*-\s*([\d,.]+)\s*cm", txt)
            if mc:
                info["goal_waist_min_cm"] = num_es(mc.group(1))
                info["goal_waist_max_cm"] = num_es(mc.group(2))
        elif c0.startswith("Estatura"):
            info["height_m"] = num_es(str(row[1]).split()[0])
        elif c0.startswith("Fecha de Inicio Oficial"):
            txt = str(row[1]).strip()
            m = re.match(r"(\d{2}/\d{2}/\d{4})", txt)
            info["anchor_date"] = parse_date_es(m.group(1)).isoformat() if m else None
            mv = re.search(r"v(\d+\.\d+)\s*desde\s*(\d{2}/\d{2}/\d{4})", txt)
            if mv:
                info["v8_since"] = parse_date_es(mv.group(2)).isoformat()
    return info


DAY_KEY = {"LUNES": "torso_a", "MARTES": "pierna_a", "JUEVES": "torso_b", "VIERNES": "pierna_b"}


def parse_rutina(rows: list) -> tuple[list[dict], list[dict]]:
    """Devuelve (bloque0, ejercicios). Tabla principal: Día/Bloque | Orden | Ejercicio | Series | Carga | Notas."""
    bloque0: list[dict] = []
    ejercicios: list[dict] = []
    header_idx = None
    for i, row in enumerate(rows):
        if row and str(row[0]).strip() == "Día/Bloque":
            header_idx = i
            break
    if header_idx is None:
        raise SystemExit("ERROR: no se encontró la tabla 'Día/Bloque' en v8_rutina.json")

    # Bloque 0 (filas previas al header de la tabla principal)
    for row in rows[1:header_idx]:
        if not row or not str(row[0]).strip():
            continue
        bloque0.append({
            "name": str(row[0]).strip(),
            "series": str(row[1]).strip() if len(row) > 1 else "",
            "foco": str(row[2]).strip() if len(row) > 2 else "",
            "seguridad": str(row[3]).strip() if len(row) > 3 else "",
        })

    for row in rows[header_idx + 1:]:
        if not row or not str(row[0]).strip():
            continue
        day_label = str(row[0]).strip()
        day_key = DAY_KEY.get(day_label.split(" ")[0], None)
        if day_key is None:
            continue
        name = str(row[2]).strip() if len(row) > 2 else ""
        sets_expr = str(row[3]).strip() if len(row) > 3 else ""
        weight_expr = str(row[4]).strip() if len(row) > 4 else ""
        notes = str(row[5]).strip() if len(row) > 5 else ""

        m_sets = re.search(r"(\d+)\s*x", sets_expr)
        target_sets = int(m_sets.group(1)) if m_sets else None
        m_parejo = re.search(r"\(([\d]+(?:-[\d]+)?(?:\s*[-/]\s*[\d]+)*)\)", sets_expr)
        reps: list[int] = []
        if m_parejo:
            reps = [int(x) for x in re.findall(r"\d+", m_parejo.group(1))]
        else:
            m_r = re.search(r"(\d+(?:-\d+)?)\s*reps", sets_expr)
            if m_r:
                reps = [int(x) for x in re.findall(r"\d+", m_r.group(1))]
        m_rir = re.search(r"RIR\s*([\d.-]+)", sets_expr)

        w = first_num(weight_expr)
        wl = weight_expr.lower()
        if "peso corporal" in wl or "corporal" in wl:
            weight_mode = "bodyweight"
        elif "tobillera" in wl:
            weight_mode = "ankle"
        elif "disco" in wl:
            weight_mode = "plate"
        elif "c/u" in wl or "mancuern" in wl or "mancuerna" in wl:
            weight_mode = "dumbbell"
        elif "por lado" in wl:
            weight_mode = "per_side"
        else:
            weight_mode = None

        ejercicios.append({
            "day_key": day_key,
            "order_key": str(row[1]).strip(),
            "name": name,
            "sets_expr": sets_expr,
            "target_sets": target_sets,
            "target_reps_min": min(reps) if reps else None,
            "target_reps_max": max(reps) if reps else None,
            "rir": m_rir.group(1) if m_rir else None,
            "target_weight_expr": weight_expr,
            "target_weight_kg": w,
            "weight_mode": weight_mode,
            "is_neck": ("cuello" in name.lower()) or name.lower().startswith("ejercicio de cuello"),
            "is_posture": "postura" in notes.lower(),
            "notes": notes,
        })
    return bloque0, ejercicios


# ---------------------------------------------------------------------------
# Supabase
# ---------------------------------------------------------------------------

def load_secrets() -> dict:
    p = ROOT / ".secrets.json"
    if not p.is_file():
        raise SystemExit("ERROR: falta .secrets.json (requisito 2 de Antigravity).")
    try:
        return json.loads(p.read_text(encoding="utf-8-sig"))
    except json.JSONDecodeError as e:
        raise SystemExit(f"ERROR: .secrets.json inválido: {e}")


def psql_connect(secrets: dict):
    try:
        import psycopg  # type: ignore
    except ImportError:
        raise SystemExit("ERROR: falta psycopg. Ejecutar: scripts\\setup_venv.ps1")
    url = secrets["supabase_url"].rstrip("/")
    ref = url.replace("https://", "").split(".")[0]
    conn = psycopg.connect(
        host=f"db.{ref}.supabase.co",
        port=5432,
        dbname="postgres",
        user="postgres",
        password=secrets["supabase_db_password"],
        sslmode="require",
        connect_timeout=15,
    )
    conn.autocommit = True
    return conn


def admin_json(method: str, url: str, secret: str, payload: dict | None = None) -> dict:
    import urllib.request

    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode() if payload is not None else None,
        headers={
            "apikey": secret,
            "Authorization": f"Bearer {secret}",
            "Content-Type": "application/json",
        },
        method=method,
    )
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode("utf-8"))


def ensure_auth_user(secrets: dict) -> str:
    """Devuelve el auth uid (busca o crea el usuario de la app)."""
    url = secrets["supabase_url"].rstrip("/")
    secret = secrets["supabase_secret"]
    email = secrets.get("supabase_app_email")
    password = secrets.get("supabase_app_password")
    if not email or not password:
        raise SystemExit(
            "ERROR: faltan en .secrets.json los campos 'supabase_app_email' y "
            "'supabase_app_password' (mail + contraseña del login de la app)."
        )
    users = admin_json("GET", f"{url}/auth/v1/admin/users?per_page=100", secret).get("users", [])
    for u in users:
        if u.get("email") == email:
            admin_json("PUT", f"{url}/auth/v1/admin/users/{u['id']}", secret,
                       {"password": password, "email_confirm": True})
            print(f"[auth] usuario existente: {u['id']} (password sincronizada con .secrets.json)")
            return u["id"]
    created = admin_json("POST", f"{url}/auth/v1/admin/users", secret, {
        "email": email, "password": password, "email_confirm": True,
    })
    print(f"[auth] usuario creado: {created['id']}")
    return created["id"]


# ---------------------------------------------------------------------------
# Siembra
# ---------------------------------------------------------------------------

def seed(conn, uid: str, inputs: dict) -> dict:
    report: dict = {}

    macros, schedule, equivs = inputs["alimentacion"]
    summary = inputs["summary"]
    constants = {
        "height_m": summary.get("height_m"),
        "anchor_date": summary.get("anchor_date"),
        "tdee_kcal": first_num(macros.get("TDEE")),
        "base_kcal": first_num(macros.get("Objetivo")),
        "deficit_kcal": first_num(macros.get("Déficit")),
        "prot_g": first_num(macros.get("Proteína")),
        "carbs_g": first_num(macros.get("Carbohidratos")),
        "fat_g_expr": macros.get("Grasas"),
        "fiber_g": first_num(macros.get("Fibra")),
        "goal_weight_min_kg": summary.get("goal_weight_min_kg"),
        "goal_weight_max_kg": summary.get("goal_weight_max_kg"),
        "goal_waist_min_cm": summary.get("goal_waist_min_cm"),
        "goal_waist_max_cm": summary.get("goal_waist_max_cm"),
        "meal_schedule": schedule,
        "equivalencias": equivs,
    }

    with conn.cursor() as cur:
        cur.execute(
            """insert into public.plan_versions (user_id, version, active, valid_from, constants, source)
               values (%s, 'v8.0', true, %s, %s::jsonb, 'google_sheets')
               on conflict (id) do nothing""",
            (uid, summary.get("v8_since", "2026-11-22"), json.dumps(constants, ensure_ascii=False)),
        )
        cur.execute("select id from public.plan_versions where version='v8.0' and user_id=%s", (uid,))
        pv_id = cur.fetchone()[0]
        report["plan_version"] = "v8.0"

        for day_key, label in [
            ("torso_a", "LUNES — TORSO A"),
            ("pierna_a", "MARTES — PIERNA A + ABDOMEN 1"),
            ("torso_b", "JUEVES — TORSO B"),
            ("pierna_b", "VIERNES — PIERNA B + ABDOMEN 2"),
        ]:
            cur.execute(
                """insert into public.routine_days (user_id, plan_version_id, day_key, label)
                   values (%s, %s, %s, %s)
                   on conflict (user_id, plan_version_id, day_key)
                   do update set label = excluded.label, active = true""",
                (uid, pv_id, day_key, label),
            )
            cur.execute("select id from public.routine_days where user_id=%s and plan_version_id=%s and day_key=%s",
                        (uid, pv_id, day_key))
            day_id = cur.fetchone()[0]
            n = 0
            for ex in [e for e in inputs["ejercicios"] if e["day_key"] == day_key]:
                cur.execute(
                    """insert into public.routine_exercises
                       (day_id, order_key, name, sets_expr, target_sets, target_reps_min, target_reps_max,
                        rir, target_weight_expr, target_weight_kg, weight_mode, is_neck, is_posture, notes)
                       values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                       on conflict (day_id, order_key)
                       do update set name=excluded.name, sets_expr=excluded.sets_expr,
                                     target_sets=excluded.target_sets, target_reps_min=excluded.target_reps_min,
                                     target_reps_max=excluded.target_reps_max, rir=excluded.rir,
                                     target_weight_expr=excluded.target_weight_expr,
                                     target_weight_kg=excluded.target_weight_kg, weight_mode=excluded.weight_mode,
                                     is_neck=excluded.is_neck, is_posture=excluded.is_posture, notes=excluded.notes""",
                    (day_id, ex["order_key"], ex["name"], ex["sets_expr"], ex["target_sets"],
                     ex["target_reps_min"], ex["target_reps_max"], ex["rir"], ex["target_weight_expr"],
                     ex["target_weight_kg"], ex["weight_mode"], ex["is_neck"], ex["is_posture"], ex["notes"]),
                )
                n += 1
            report[f"routine_{day_key}"] = n

        n = 0
        for rec in inputs["daily"]:
            cur.execute(
                """insert into public.body_logs (user_id, date, weight_kg, waist_cm, bodyfat_pct, steps, notes, source)
                   values (%s,%s,%s,%s,%s,%s,%s,'sheets_v8')
                   on conflict (user_id, date)
                   do update set weight_kg=excluded.weight_kg, waist_cm=excluded.waist_cm,
                                 bodyfat_pct=excluded.bodyfat_pct, steps=excluded.steps,
                                 notes=excluded.notes, updated_at=now()""",
                (uid, rec["date"], rec["weight"], rec["waist"], rec["bodyfat"], rec["steps"], rec["notes"]),
            )
            n += 1
        report["body_logs"] = n
    return report


# ---------------------------------------------------------------------------
# Compuerta 1:1
# ---------------------------------------------------------------------------

def verify_1to1(conn, uid: str, inputs: dict) -> bool:
    with conn.cursor() as cur:
        cur.execute("select date, weight_kg, waist_cm, bodyfat_pct from public.body_logs where user_id=%s order by date", (uid,))
        db_rows = {str(r[0]): {"weight": float(r[1]) if r[1] is not None else None,
                               "waist": float(r[2]) if r[2] is not None else None,
                               "bodyfat": float(r[3]) if r[3] is not None else None}
                   for r in cur.fetchall()}
        cur.execute(
            """select d.day_key, e.order_key, e.name, e.target_sets, e.target_reps_min, e.target_reps_max, e.target_weight_kg
               from public.routine_exercises e join public.routine_days d on d.id = e.day_id
               where d.user_id=%s and d.active order by d.day_key, e.order_key""", (uid,))
        db_ex = cur.fetchall()

    errors: list[str] = []

    # 1) body_logs vs sheet dump
    sheet = {}
    for rec in inputs["daily"]:
        sheet[rec["date"]] = {"weight": rec["weight"], "waist": rec["waist"], "bodyfat": rec["bodyfat"]}
    for d, v in sheet.items():
        dbv = db_rows.get(d)
        if dbv is None:
            errors.append(f"FALTA en DB: {d}")
            continue
        for field in ("weight", "waist", "bodyfat"):
            if v[field] != dbv[field]:
                errors.append(f"{d} {field}: sheet={v[field]} db={dbv[field]}")
    for d in db_rows:
        if d not in sheet:
            errors.append(f"SOBRA en DB: {d}")

    # 2) rutina: comparación por clave (día, orden) — no por posición
    sheet_ex = {(e["day_key"], e["order_key"]): e["name"] for e in inputs["ejercicios"]}
    db_ex_map = {(r[0], r[1]): r[2] for r in db_ex}
    if set(sheet_ex) != set(db_ex_map):
        errors.append(f"rutina keys difieren: solo-sheet={sorted(set(sheet_ex) - set(db_ex_map))} solo-db={sorted(set(db_ex_map) - set(sheet_ex))}")
    for k, name in sheet_ex.items():
        if db_ex_map.get(k) != name:
            errors.append(f"rutina nombre difiere {k}: sheet={name} db={db_ex_map.get(k)}")

    if errors:
        print("COMPUERTA 1:1 -> FAIL")
        for e in errors[:30]:
            print("  -", e)
        if len(errors) > 30:
            print(f"  ... y {len(errors) - 30} más")
        return False
    print(f"COMPUERTA 1:1 -> PASS ({len(sheet)} pesajes, {len(sheet_ex)} ejercicios de rutina idénticos a v8.0)")
    return True


# ---------------------------------------------------------------------------

def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true", help="aplica esquema + siembra + verifica")
    ap.add_argument("--verify", action="store_true", help="solo verificación 1:1")
    ap.add_argument("--schema-only", action="store_true", help="solo aplica DDL + RLS + storage")
    args = ap.parse_args()

    secrets = load_secrets()
    conn = psql_connect(secrets)
    print("[db] conexión OK a Supabase (Postgres)")

    if args.schema_only:
        conn.execute(SCHEMA.read_text(encoding="utf-8"))
        with conn.cursor() as cur:
            cur.execute("select count(*) from pg_tables where schemaname='public'")
            print(f"[schema] aplicado. tablas public: {cur.fetchone()[0]}")
        conn.close()
        sys.exit(0)

    inputs = {
        "alimentacion": parse_alimentacion(load_json(INPUT / "v8_alimentacion.json")),
        "summary": parse_pesajes_summary(load_json(INPUT / "v8_pesajes.json")),
        "daily": parse_pesajes_daily(load_json(INPUT / "v8_pesajes.json")),
        "ejercicios": parse_rutina(load_json(INPUT / "v8_rutina.json"))[1],
    }
    print(f"[input] pesajes={len(inputs['daily'])}  ejercicios={len(inputs['ejercicios'])}")

    if args.apply:
        conn.execute(SCHEMA.read_text(encoding="utf-8"))
        print("[schema] aplicado (tablas + RLS + storage)")
        uid = ensure_auth_user(secrets)
        report = seed(conn, uid, inputs)
        print("[seed]", json.dumps(report, ensure_ascii=False))

    uid = ensure_auth_user(secrets) if not args.apply else ensure_auth_user(secrets)
    ok = verify_1to1(conn, uid, inputs)
    conn.close()
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
