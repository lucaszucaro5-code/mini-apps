"""Análisis semanal de Forma by Luxx sobre Supabase.

  python weekly_review.py pull --since 2026-11-30        # resumen compacto de la semana
  python weekly_review.py push-proposals <json_file>    # escribe weekly_reviews + review_changes

El análisis con criterio lo hace el agente (no matemática básica); este script solo
lee datos y persiste propuestas. Secretos vía .secrets.json (nunca impresos).
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from migrate_supabase import load_secrets, psql_connect


def pull(since: str) -> None:
    secrets = load_secrets()
    conn = psql_connect(secrets)
    email = secrets.get("supabase_app_email")
    with conn.cursor() as cur:
        if email:
            cur.execute("select id from auth.users where email=%s", (email,))
            row = cur.fetchone()
            if not row:
                raise SystemExit("ERROR: usuario de la app no existe aún en Auth.")
            uid = str(row[0])
        else:
            raise SystemExit("ERROR: falta supabase_app_email en .secrets.json")

        cur.execute(
            """select date, day_key, duration_min, notes from public.sessions
               where user_id=%s and date >= %s order by date""", (uid, since))
        sessions = [{"date": str(r[0]), "day": r[1], "min": r[2], "notes": r[3]} for r in cur.fetchall()]

        cur.execute(
            """select s.date, ss.exercise_ref, ss.set_index, ss.reps, ss.weight_kg, ss.rir, ss.done
               from public.session_sets ss join public.sessions s on s.id = ss.session_id
               where s.user_id=%s and s.date >= %s order by s.date, ss.exercise_ref, ss.set_index""",
            (uid, since))
        sets = [{"date": str(r[0]), "ex": r[1], "set": r[2], "reps": r[3], "w": float(r[4]) if r[4] is not None else None,
                 "rir": r[5], "done": r[6]} for r in cur.fetchall()]

        cur.execute(
            """select date, weight_kg, waist_cm, bodyfat_pct, steps, notes from public.body_logs
               where user_id=%s and date >= %s order by date""", (uid, since))
        body = [{"date": str(r[0]), "w": float(r[1]) if r[1] is not None else None,
                 "waist": float(r[2]) if r[2] is not None else None,
                 "bf": float(r[3]) if r[3] is not None else None,
                 "steps": r[4], "notes": r[5]} for r in cur.fetchall()]

    print(json.dumps({"sessions": sessions, "sets": sets, "body": body}, ensure_ascii=False, indent=1))
    conn.close()


def push_proposals(path: str) -> None:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    secrets = load_secrets()
    conn = psql_connect(secrets)
    email = secrets.get("supabase_app_email")
    with conn.cursor() as cur:
        cur.execute("select id from auth.users where email=%s", (email,))
        row = cur.fetchone()
        if not row:
            raise SystemExit("ERROR: usuario de la app no existe aún en Auth.")
        uid = str(row[0])
        cur.execute(
            """insert into public.weekly_reviews (user_id, week_label, period_start, period_end, analysis, created_by)
               values (%s,%s,%s,%s,%s,'opencode') returning id""",
            (uid, data.get("week_label"), data.get("period_start"), data.get("period_end"), data.get("analysis")),
        )
        review_id = cur.fetchone()[0]
        n = 0
        for ch in data.get("changes", []):
            cur.execute(
                """insert into public.review_changes
                   (review_id, day_key, exercise_ref, field, from_value, to_value, rationale)
                   values (%s,%s,%s,%s,%s,%s,%s)""",
                (review_id, ch.get("day_key"), ch.get("exercise_ref"), ch.get("field"),
                 str(ch.get("from_value")), str(ch.get("to_value")), ch.get("rationale", "")),
            )
            n += 1
        print(f"Revisión creada: {review_id} con {n} propuestas (status proposed).")
    conn.close()


def main() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    p_pull = sub.add_parser("pull")
    p_pull.add_argument("--since", required=True, help="fecha ISO desde donde leer (ej 2026-11-30)")
    p_push = sub.add_parser("push-proposals")
    p_push.add_argument("json_file", help="archivo JSON con week_label, analysis y changes[]")
    args = ap.parse_args()

    if args.cmd == "pull":
        pull(args.since)
    elif args.cmd == "push-proposals":
        push_proposals(args.json_file)


if __name__ == "__main__":
    main()
