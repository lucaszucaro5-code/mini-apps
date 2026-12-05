"""Chequeo rápido de conexión a Supabase (no imprime secretos)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from migrate_supabase import load_secrets, psql_connect

secrets = load_secrets()
conn = psql_connect(secrets)
with conn.cursor() as cur:
    cur.execute("select version()")
    print("DB OK:", cur.fetchone()[0][:70])
    cur.execute("select count(*) from pg_tables where schemaname='public'")
    print("tablas public existentes:", cur.fetchone()[0])
conn.close()
print("CONEXION EXITOSA")
