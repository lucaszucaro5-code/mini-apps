"""Migración Forma by Luxx: Sistema Maestro v8.0 -> v9.0 (Split 3+1 V-Shape).

Fuente: pestañas 'Rutina Gym, Postura y Cardio' y 'Alimentación y Equivalencias'
del Sheet 'Sistema Maestro v9.0', volcadas en migration/input/v9_*.json.

Qué hace con --apply (transaccional):
  - Consolida plan_versions a UNA fila activa v9.0 (valid_from 2026-12-17) y borra
    duplicados v8.0 sin días asociados.
  - Actualiza los 4 routine_days (mismos day_key permitidos por el schema):
      torso_a  = LUNES — TORSO A + ABDOMEN 1
      pierna_a = MARTES — PIERNA ÚNICA CORREDOR
      torso_b  = JUEVES — TORSO B + ABDOMEN 2
      pierna_b = VIERNES/SÁBADO — ESPECIALIZACIÓN V-SHAPE
  - Reemplaza routine_exercises por los 39 ejercicios de la v9 (sets, reps, RIR,
    peso objetivo, modo de peso, notas).
  - Marca como rejected la revisión parcial automática de Gemini del 2026-12-17
    (las 52 filas de migración de Auditorías que el puente viejo no supo mapear).

Uso:
  python migrate_v9.py --show     # solo parsea y muestra resumen (sin DB)
  python migrate_v9.py --apply    # aplica + verifica contra DB
  python migrate_v9.py --verify   # solo verifica DB actual contra el dump v9
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from migrate_supabase import load_secrets, psql_connect, num_es, parse_date_es  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
INPUT = ROOT / "migration" / "input"

PLAN_VERSION = "v9.0"
VALID_FROM = "2026-12-17"

# day_key (los 4 permitidos por el schema) -> etiqueta oficial de la hoja v9.0
DAY_LABELS = {
    "torso_a": "LUNES — TORSO A + ABDOMEN 1",
    "pierna_a": "MARTES — PIERNA ÚNICA CORREDOR",
    "torso_b": "JUEVES — TORSO B + ABDOMEN 2",
    "pierna_b": "VIERNES/SÁBADO — ESPECIALIZACIÓN V-SHAPE",
}
EXPECTED_COUNTS = {"torso_a": 12, "pierna_a": 8, "torso_b": 9, "pierna_b": 10}


def _norm(s: str) -> str:
    import unicodedata

    t = unicodedata.normalize("NFD", str(s or ""))
    t = "".join(ch for ch in t if unicodedata.category(ch) != "Mn")
    return re.sub(r"\s+", " ", t).strip().lower()


def day_key_for_label(label: str) -> str | None:
    n = _norm(label)
    if n.startswith("lunes"):
        return "torso_a"
    if n.startswith("martes"):
        return "pierna_a"
    if n.startswith("jueves"):
        return "torso_b"
    if n.startswith("viernes"):
        # La hoja v9.0 usa 'VIERNES/SÁBADO — ESPECIALIZACIÓN V-SHAPE'
        return "pierna_b"
    return None


def parse_reps(sets_expr: str) -> tuple[int | None, int | None]:
    m = re.search(r"\d+\s*x\s*(\d+)(?:\s*-\s*(\d+))?", str(sets_expr or ""), flags=re.I)
    if not m:
        return None, None
    a = int(m.group(1))
    b = int(m.group(2)) if m.group(2) else a
    return min(a, b), max(a, b)


def parse_weight(weight_expr: str) -> tuple[float | None, str | None]:
    """Devuelve (target_weight_kg, weight_mode) con las reglas de la hoja v9."""
    raw = str(weight_expr or "").strip()
    low = _norm(raw)
    if "corporal" in low:
        return None, "bodyweight"
    if "tobillera" in low:
        mode = "ankle"
    elif "c/u" in low or "mancuerna" in low:
        mode = "dumbbell"
    elif "/lado" in low or "por lado" in low:
        mode = "per_side"
    elif "disco" in low:
        mode = "plate"
    else:
        mode = None
    m = re.search(r"(\d+(?:[.,]\d+)?)", raw)
    kg = parse_number_es(m.group(1)) if m else None
    return kg, mode


def parse_rutina_v9(rows: list) -> list[dict]:
    header_idx = None
    for i, row in enumerate(rows):
        if row and str(row[0]).strip() == "Día/Bloque":
            header_idx = i
            break
    if header_idx is None:
        raise SystemExit("ERROR: no se encontró la tabla 'Día/Bloque' en v9_rutina.json")

    out: list[dict] = []
    for row in rows[header_idx + 1:]:
        if not row or not str(row[0]).strip():
            continue
        day_label = str(row[0]).strip()
        day_key = day_key_for_label(day_label)
        if day_key is None:
            raise SystemExit(f"ERROR: día no reconocido en v9_rutina.json: {day_label!r}")
        order_key = str(row[1]).strip()
        name = str(row[2]).strip()
        sets_expr = str(row[3]).strip()
        weight_expr = str(row[4]).strip()
        notes = str(row[5]).strip() if len(row) > 5 else ""

        m_sets = re.search(r"(\d+)\s*x", sets_expr)
        target_sets = int(m_sets.group(1)) if m_sets else None
        rmin, rmax = parse_reps(sets_expr)
        m_rir = re.search(r"RIR\s*([\d.-]+)", sets_expr)
        rir = m_rir.group(1).rstrip(".") if m_rir else None
        wkg, wmode = parse_weight(weight_expr)

        out.append({
            "day_key": day_key,
            "day_label": DAY_LABELS[day_key],
            "order_key": order_key,
            "name": name,
            "sets_expr": sets_expr,
            "target_sets": target_sets,
            "target_reps_min": rmin,
            "target_reps_max": rmax,
            "rir": rir,
            "target_weight_expr": weight_expr,
            "target_weight_kg": wkg,
            "weight_mode": wmode,
            "is_neck": ("cuello" in _norm(name)) or ("chin tuck" in _norm(name)),
            "is_posture": "postura" in _norm(notes),
            "notes": notes,
        })
    return out


def _cell_text(v) -> str | None:
    if v is None:
        return None
    s = str(v).strip()
    return None if s in ("", "-", "—") else s


def parse_pesajes_summary_v9(rows: list) -> dict:
    info: dict = {}
    for row in rows:
        cells = [str(c).strip() if c is not None else "" for c in row]
        joined = " | ".join(cells)
        if any(c.startswith("Estatura:") for c in cells):
            i = next(idx for idx, c in enumerate(cells) if c.startswith("Estatura:"))
            if i + 1 < len(cells):
                info["height_m"] = parse_number_es(cells[i + 1].split()[0] if cells[i + 1].split() else None)
        if "Fecha de Inicio Oficial:" in cells:
            i = cells.index("Fecha de Inicio Oficial:")
            txt = cells[i + 1] if i + 1 < len(cells) else ""
            m0 = re.search(r"(\d{2}/\d{2}/\d{4})", txt)
            if m0:
                info["anchor_date"] = parse_date_es(m0.group(1)).isoformat()
            mv = re.search(r"v9\.0[^/]*?desde\s+(\d{2}/\d{2}/\d{4})", txt)
            if mv:
                info["v9_since"] = parse_date_es(mv.group(1)).isoformat()
        if cells and cells[0].startswith("Objetivo Fase 1"):
            txt = cells[1] if len(cells) > 1 else ""
            mw = re.search(r"([\d,.]+)\s*-\s*([\d,.]+)\s*kg", txt)
            if mw:
                info["goal_weight_min_kg"] = parse_number_es(mw.group(1))
                info["goal_weight_max_kg"] = parse_number_es(mw.group(2))
            mc = re.search(r"Cintura:\s*~?([\d,.]+)\s*-\s*([\d,.]+)\s*cm", txt)
            if mc:
                info["goal_waist_min_cm"] = parse_number_es(mc.group(1))
                info["goal_waist_max_cm"] = parse_number_es(mc.group(2))
        if "v9.0" in joined and "v9_since" not in info:
            mv = re.search(r"v9\.0[^/]*?desde\s+(\d{2}/\d{2}/\d{4})", joined)
            if mv:
                info["v9_since"] = parse_date_es(mv.group(1)).isoformat()
    return info


def parse_weight_v9(raw: str) -> float | None:
    return parse_number_es(raw)


def parse_number_es(raw) -> float | None:
    """Número es-AR con separador de miles: '2.316 kcal' -> 2316; '156,4 g' -> 156.4; '-544 kcal' -> -544."""
    if raw is None:
        return None
    m = re.search(r"-?\d[\d.,]*", str(raw))
    if not m:
        return None
    t = m.group(0).rstrip(".,")
    neg = t.startswith("-")
    if neg:
        t = t[1:]
    if re.fullmatch(r"\d{1,3}(?:\.\d{3})+", t):
        val = float(t.replace(".", ""))  # 2.316 = miles
    elif "." in t and "," in t:
        val = float(t.replace(".", "").replace(",", "."))
    else:
        val = float(t.replace(",", "."))
    return -val if neg else val


def first_num(s: str | None) -> float | None:
    return parse_number_es(s)


def parse_alimentacion_v9(rows: list) -> tuple[dict, list[dict], list[dict]]:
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
            entry = {
                "horario": str(row[3]).strip(),
                "bloque": str(row[4]).strip() if len(row) > 4 else "",
                "alimentos": str(row[5]).strip() if len(row) > 5 else "",
                "regla": str(row[6]).strip() if len(row) > 6 else "",
            }
            # La v9.0 agrega columnas H-K con macros por comida (Kcal, Proteína g, Carbos g, Grasas g)
            for key, idx in (("kcal", 7), ("prot_g", 8), ("carbs_g", 9), ("fat_g", 10)):
                raw = _cell_text(row[idx]) if len(row) > idx else None
                if raw is not None:
                    entry[key] = raw
            schedule.append(entry)
        if c0 and len(row) >= 2 and str(row[1]).strip():
            macros[c0] = str(row[1]).strip()
    return macros, schedule, equivs


def build_constants(alim_rows: list, pes_rows: list) -> dict:
    macros, schedule, equivs = parse_alimentacion_v9(alim_rows)
    summary = parse_pesajes_summary_v9(pes_rows)
    return {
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
    }, summary


def load_inputs() -> dict:
    def load(name: str) -> list:
        p = INPUT / name
        if not p.is_file():
            raise SystemExit(f"ERROR: falta dump {p} (generar desde el Sheet v9.0)")
        return json.loads(p.read_text(encoding="utf-8-sig"))

    rutina_rows = load("v9_rutina.json")
    alim_rows = load("v9_alimentacion.json")
    pes_rows = load("v9_pesajes.json")
    exercises = parse_rutina_v9(rutina_rows)
    constants, summary = build_constants(alim_rows, pes_rows)
    validations = validate_parsed(exercises, summary, constants)
    return {"exercises": exercises, "constants": constants, "summary": summary, "validations": validations}


def validate_parsed(exercises: list[dict], summary: dict, constants: dict | None = None) -> list[str]:
    errors: list[str] = []
    if constants is not None:
        expected_consts = {
            "base_kcal": 2316.0,
            "tdee_kcal": 2860.0,
            "deficit_kcal": -544.0,
            "prot_g": 156.4,
            "carbs_g": 288.0,
            "fiber_g": 36.0,
            "height_m": 1.75,
            "goal_weight_min_kg": 69.9,
            "goal_weight_max_kg": 70.7,
            "goal_waist_min_cm": 81.2,
            "goal_waist_max_cm": 83.5,
        }
        for key, exp in expected_consts.items():
            got = constants.get(key)
            if got is None or abs(float(got) - exp) > 1e-6:
                errors.append(f"constants[{key}]: {got!r} != {exp!r}")
    counts: dict[str, int] = {}
    for ex in exercises:
        counts[ex["day_key"]] = counts.get(ex["day_key"], 0) + 1
        if not ex["name"] or not ex["order_key"]:
            errors.append(f"ejercicio sin nombre/orden: {ex}")
        if not ex["target_sets"]:
            errors.append(f"sin series: {ex['day_key']} {ex['order_key']} {ex['name']}")
        if ex["target_reps_min"] is None or ex["target_reps_max"] is None:
            errors.append(f"sin reps: {ex['day_key']} {ex['order_key']} {ex['name']}")
        if ex["rir"] is None and "control" not in _norm(ex["sets_expr"]) and "5 s" not in ex["sets_expr"]:
            errors.append(f"sin RIR: {ex['day_key']} {ex['order_key']} {ex['name']}")
        if ex["weight_mode"] != "bodyweight" and "peso corporal" not in _norm(ex["target_weight_expr"]):
            wl = _norm(ex["target_weight_expr"])
            if ex["target_weight_kg"] is None and not any(k in wl for k in ("carga base", "carga progresiva", "carga ligera")):
                errors.append(f"peso no interpretado: {ex['day_key']} {ex['order_key']} {ex['name']} -> {ex['target_weight_expr']!r}")
    for dk, expected in EXPECTED_COUNTS.items():
        if counts.get(dk, 0) != expected:
            errors.append(f"cantidad de ejercicios {dk}: {counts.get(dk, 0)} != {expected}")
    if len(exercises) != sum(EXPECTED_COUNTS.values()):
        errors.append(f"total ejercicios {len(exercises)} != {sum(EXPECTED_COUNTS.values())}")
    if summary.get("anchor_date") != "2026-09-21":
        errors.append(f"anchor_date inesperado: {summary.get('anchor_date')}")
    if summary.get("v9_since") != VALID_FROM:
        errors.append(f"v9_since inesperado: {summary.get('v9_since')}")
    return errors


def get_user_id(conn) -> str:
    with conn.cursor() as cur:
        cur.execute("select user_id from public.routine_days group by user_id order by count(*) desc limit 1")
        row = cur.fetchone()
        if row:
            return str(row[0])
        cur.execute("select id from auth.users order by created_at limit 1")
        row = cur.fetchone()
        if not row:
            raise SystemExit("ERROR: no hay usuarios en auth.users")
        return str(row[0])


def apply_migration(conn, uid: str, data: dict) -> dict:
    exercises = data["exercises"]
    constants = data["constants"]
    report: dict = {}
    with conn.transaction():
        with conn.cursor() as cur:
            cur.execute(
                """select plan_version_id, count(*) from public.routine_days
                   where user_id=%s and plan_version_id is not null
                   group by plan_version_id order by count(*) desc limit 1""",
                (uid,),
            )
            row = cur.fetchone()
            if row:
                pid = row[0]
            else:
                cur.execute(
                    """insert into public.plan_versions (user_id, version, active, valid_from, constants, source)
                       values (%s,%s,true,%s,%s::jsonb,'google_sheets') returning id""",
                    (uid, PLAN_VERSION, VALID_FROM, json.dumps(constants, ensure_ascii=False)),
                )
                pid = cur.fetchone()[0]

            cur.execute(
                """delete from public.plan_versions p
                   where p.user_id=%s and p.id<>%s
                     and not exists (select 1 from public.routine_days d where d.plan_version_id=p.id)""",
                (uid, pid),
            )
            report["deleted_duplicate_plans"] = cur.rowcount

            cur.execute(
                """update public.plan_versions
                   set version=%s, active=true, valid_from=%s, constants=%s::jsonb, source='google_sheets'
                   where id=%s""",
                (PLAN_VERSION, VALID_FROM, json.dumps(constants, ensure_ascii=False), pid),
            )

            day_ids: dict[str, object] = {}
            for day_key, label in DAY_LABELS.items():
                cur.execute(
                    "select id from public.routine_days where user_id=%s and plan_version_id=%s and day_key=%s",
                    (uid, pid, day_key),
                )
                r = cur.fetchone()
                if r:
                    day_id = r[0]
                    cur.execute("update public.routine_days set label=%s, active=true where id=%s", (label, day_id))
                else:
                    cur.execute(
                        """insert into public.routine_days (user_id, plan_version_id, day_key, label, active)
                           values (%s,%s,%s,%s,true) returning id""",
                        (uid, pid, day_key, label),
                    )
                    day_id = cur.fetchone()[0]
                day_ids[day_key] = day_id

            cur.execute("delete from public.routine_exercises where day_id = any(%s)", (list(day_ids.values()),))
            report["deleted_exercises"] = cur.rowcount
            for ex in exercises:
                cur.execute(
                    """insert into public.routine_exercises
                       (day_id, order_key, name, sets_expr, target_sets, target_reps_min, target_reps_max,
                        rir, target_weight_expr, target_weight_kg, weight_mode, is_neck, is_posture, notes)
                       values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                    (
                        day_ids[ex["day_key"]], ex["order_key"], ex["name"], ex["sets_expr"],
                        ex["target_sets"], ex["target_reps_min"], ex["target_reps_max"], ex["rir"],
                        ex["target_weight_expr"], ex["target_weight_kg"], ex["weight_mode"],
                        ex["is_neck"], ex["is_posture"], ex["notes"],
                    ),
                )
            report["inserted_exercises"] = len(exercises)

            # La revisión parcial del 2026-12-17 nació de las filas de migración de
            # 'Auditorías' que el puente no supo mapear; no es una propuesta real.
            cur.execute(
                """update public.weekly_reviews
                   set status='rejected'
                   where user_id=%s and created_by='gemini' and period_start=%s
                     and source_key like %s and status='proposed'""",
                (uid, VALID_FROM, "gemini:2026-12-17:%"),
            )
            report["rejected_reviews"] = cur.rowcount
            cur.execute(
                """update public.review_changes c set status='rejected'
                   from public.weekly_reviews r
                   where c.review_id=r.id and r.user_id=%s and r.created_by='gemini'
                     and r.period_start=%s and r.source_key like %s and c.status='proposed'""",
                (uid, VALID_FROM, "gemini:2026-12-17:%"),
            )
            report["rejected_review_changes"] = cur.rowcount
    return report


def verify_db(conn, uid: str, data: dict) -> list[str]:
    exercises = data["exercises"]
    constants = data["constants"]
    errors: list[str] = []
    with conn.cursor() as cur:
        cur.execute(
            """select id, version, active, valid_from, source, constants from public.plan_versions
               where user_id=%s order by created_at""",
            (uid,),
        )
        plans = cur.fetchall()
        if len(plans) != 1:
            errors.append(f"plan_versions: se esperaba 1 fila y hay {len(plans)}: {[(str(p[0])[:8], p[1], p[2]) for p in plans]}")
        if not plans:
            return errors
        pid, version, active, valid_from, source, db_const = plans[0]
        if version != PLAN_VERSION or not active or str(valid_from) != VALID_FROM:
            errors.append(f"plan activo inesperado: version={version} active={active} valid_from={valid_from}")
        for k in ("base_kcal", "prot_g", "carbs_g", "fiber_g", "tdee_kcal", "fat_g_expr",
                  "goal_weight_min_kg", "goal_weight_max_kg", "goal_waist_min_cm", "goal_waist_max_cm",
                  "height_m", "anchor_date"):
            if db_const.get(k) != constants.get(k):
                errors.append(f"constants[{k}]: db={db_const.get(k)!r} esperado={constants.get(k)!r}")
        db_sched = db_const.get("meal_schedule") or []
        exp_sched = constants["meal_schedule"]
        if len(db_sched) != len(exp_sched):
            errors.append(f"meal_schedule len db={len(db_sched)} esperado={len(exp_sched)}")
        else:
            for i, (a, b) in enumerate(zip(db_sched, exp_sched)):
                if a != b:
                    errors.append(f"meal_schedule[{i}] difiere: db={a} esperado={b}")
        if (db_const.get("equivalencias") or []) != constants["equivalencias"]:
            errors.append("equivalencias difieren de v9")

        cur.execute(
            """select day_key, label, active from public.routine_days
               where user_id=%s and plan_version_id=%s order by day_key""",
            (uid, pid),
        )
        days = cur.fetchall()
        if len(days) != 4:
            errors.append(f"routine_days del plan v9: {len(days)} != 4")
        for day_key, label, active in days:
            if DAY_LABELS.get(day_key) != label:
                errors.append(f"label {day_key}: db={label!r} esperado={DAY_LABELS.get(day_key)!r}")
            if not active:
                errors.append(f"day {day_key} inactivo")
        cur.execute("select count(*) from public.routine_days where user_id=%s", (uid,))
        total_days = cur.fetchone()[0]
        if total_days != 4:
            errors.append(f"routine_days totales del usuario: {total_days} != 4")

        cur.execute(
            """select d.day_key, e.order_key, e.name, e.sets_expr, e.target_sets,
                      e.target_reps_min, e.target_reps_max, e.rir, e.target_weight_expr,
                      e.target_weight_kg, e.weight_mode, e.is_neck, e.is_posture, e.notes
               from public.routine_exercises e join public.routine_days d on d.id=e.day_id
               where d.user_id=%s order by d.day_key, e.order_key""",
            (uid,),
        )
        db_rows = cur.fetchall()
        exp_map = {(e["day_key"], e["order_key"]): e for e in exercises}
        db_map = {(r[0], r[1]): r for r in db_rows}
        if len(db_rows) != len(exercises):
            errors.append(f"routine_exercises total: {len(db_rows)} != {len(exercises)}")
        if set(exp_map) != set(db_map):
            errors.append(f"claves difieren: solo_exp={sorted(set(exp_map)-set(db_map))} solo_db={sorted(set(db_map)-set(exp_map))}")
        for key, e in exp_map.items():
            r = db_map.get(key)
            if not r:
                continue
            fields = [
                ("name", r[2], e["name"]),
                ("sets_expr", r[3], e["sets_expr"]),
                ("target_sets", r[4], e["target_sets"]),
                ("target_reps_min", r[5], e["target_reps_min"]),
                ("target_reps_max", r[6], e["target_reps_max"]),
                ("rir", r[7], e["rir"]),
                ("target_weight_expr", r[8], e["target_weight_expr"]),
                ("target_weight_kg", None if r[9] is None else float(r[9]), e["target_weight_kg"]),
                ("weight_mode", r[10], e["weight_mode"]),
                ("is_neck", bool(r[11]), bool(e["is_neck"])),
                ("is_posture", bool(r[12]), bool(e["is_posture"])),
                ("notes", r[13], e["notes"]),
            ]
            for name, got, exp in fields:
                if got != exp:
                    errors.append(f"{key} {name}: db={got!r} esperado={exp!r}")

        cur.execute(
            """select count(*) from public.weekly_reviews
               where user_id=%s and created_by='gemini' and period_start=%s
                 and source_key like %s and status='proposed'""",
            (uid, VALID_FROM, "gemini:2026-12-17:%"),
        )
        if cur.fetchone()[0] != 0:
            errors.append("quedan weekly_reviews propuestas de la migración 2026-12-17")
    return errors


def print_summary(data: dict) -> None:
    print(f"version={PLAN_VERSION} valid_from={VALID_FROM} exercises={len(data['exercises'])}")
    by_day: dict[str, list[dict]] = {}
    for ex in data["exercises"]:
        by_day.setdefault(ex["day_key"], []).append(ex)
    for day_key, label in DAY_LABELS.items():
        print(f"\n[{day_key}] {label} ({len(by_day.get(day_key, []))})")
        for ex in by_day.get(day_key, []):
            print(
                f"  {ex['order_key']:>3} | {ex['name'][:52]:<52} | "
                f"{ex['target_sets']}x{ex['target_reps_min']}-{ex['target_reps_max']} | "
                f"RIR {ex['rir']} | {ex['target_weight_kg']} kg [{ex['weight_mode']}] | {ex['target_weight_expr']}"
            )
    c = data["constants"]
    print("\nconstants:", {k: c[k] for k in c if k not in ("meal_schedule", "equivalencias")})
    print("meal_schedule:", len(c["meal_schedule"]), "comidas; macros por comida:",
          sum(1 for m in c["meal_schedule"] if "kcal" in m), "filas con kcal")
    print("validaciones:", "OK" if not data["validations"] else data["validations"])


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--show", action="store_true", help="solo muestra el parseo v9 (sin DB)")
    ap.add_argument("--apply", action="store_true", help="aplica la migración v9 y verifica")
    ap.add_argument("--verify", action="store_true", help="solo verifica la DB contra el dump v9")
    args = ap.parse_args()

    data = load_inputs()
    if args.show or (not args.apply and not args.verify):
        print_summary(data)
        sys.exit(0 if not data["validations"] else 1)

    if data["validations"]:
        print("ERRORES DE PARSEO:")
        for e in data["validations"]:
            print(" -", e)
        sys.exit(1)

    secrets = load_secrets()
    conn = psql_connect(secrets)
    try:
        uid = get_user_id(conn)
        if args.apply:
            report = apply_migration(conn, uid, data)
            print("[apply]", json.dumps(report, ensure_ascii=False))
        errors = verify_db(conn, uid, data)
        if errors:
            print("VERIFY v9.0 -> FAIL")
            for e in errors[:40]:
                print(" -", e)
            if len(errors) > 40:
                print(f" ... y {len(errors) - 40} más")
            sys.exit(1)
        print(f"VERIFY v9.0 -> PASS ({len(data['exercises'])} ejercicios, 4 días, plan activo v9.0)")
    finally:
        conn.close()
    sys.exit(0)


if __name__ == "__main__":
    main()
