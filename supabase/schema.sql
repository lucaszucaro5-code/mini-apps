-- ============================================================
-- Forma by Luxx v3 — Esquema Supabase (Postgres)
-- Requisito: toda tabla con RLS y política auth.uid() = user_id.
-- Autor: OpenCode | 2026-12-05 | spec: specs/2026-12-05-forma-v3-supabase.md
-- ============================================================

create extension if not exists pgcrypto;

-- ============================================================
-- PLAN (Sistema Maestro) — estructura oficial, versionada
-- ============================================================

create table if not exists public.plan_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  version text not null,
  active boolean not null default true,
  valid_from date not null,
  constants jsonb not null default '{}'::jsonb,
  source text not null default 'manual',
  created_at timestamptz not null default now()
);
create index if not exists plan_versions_user_idx on public.plan_versions (user_id);

create table if not exists public.routine_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  plan_version_id uuid references public.plan_versions(id) on delete set null,
  day_key text not null check (day_key in ('torso_a','pierna_a','torso_b','pierna_b')),
  label text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (user_id, plan_version_id, day_key)
);

create table if not exists public.routine_exercises (
  id uuid primary key default gen_random_uuid(),
  day_id uuid not null references public.routine_days(id) on delete cascade,
  order_key text not null,
  name text not null,
  sets_expr text,
  target_sets int,
  target_reps_min int,
  target_reps_max int,
  rir text,
  target_weight_expr text,
  target_weight_kg numeric,
  weight_mode text,
  is_neck boolean not null default false,
  is_posture boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  unique (day_id, order_key)
);

-- ============================================================
-- SESIÓN (real) — lo que pasó cada día, incluye cambios puntuales
-- ============================================================

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  day_key text not null check (day_key in ('torso_a','pierna_a','torso_b','pierna_b')),
  date date not null,
  started_at timestamptz,
  ended_at timestamptz,
  duration_min int,
  notes text,
  source text not null default 'forma',
  created_at timestamptz not null default now(),
  unique (user_id, date, day_key)
);
create index if not exists sessions_user_date_idx on public.sessions (user_id, date desc);

create table if not exists public.session_sets (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  exercise_ref text not null,
  set_index int not null,
  reps int,
  weight_kg numeric,
  rir text,
  done boolean not null default false,
  notes text,
  unique (session_id, exercise_ref, set_index)
);

-- ============================================================
-- DIARIO — cuerpo, NEAT, comidas, fotos
-- ============================================================

create table if not exists public.body_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  date date not null,
  weight_kg numeric,
  waist_cm numeric,
  bodyfat_pct numeric,
  steps int,
  notes text,
  source text not null default 'forma',
  updated_at timestamptz not null default now(),
  unique (user_id, date)
);

create table if not exists public.neat_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  date date not null,
  activity text,
  steps int,
  kcal numeric,
  notes text,
  created_at timestamptz not null default now(),
  unique (user_id, date, activity)
);

create table if not exists public.meal_extras (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  date date not null,
  item text,
  kcal numeric,
  carbs_g numeric,
  notes text,
  created_at timestamptz not null default now(),
  unique (user_id, date, item)
);

create table if not exists public.progress_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  date date not null,
  storage_path text not null,
  caption text,
  created_at timestamptz not null default now()
);

-- ============================================================
-- REVISIÓN SEMANAL — propuestas de sobrecarga (aceptar/rechazar)
-- ============================================================

create table if not exists public.weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  week_label text,
  period_start date,
  period_end date,
  analysis text,
  status text not null default 'proposed'
    check (status in ('proposed','accepted','rejected','partial')),
  created_by text not null default 'opencode',
  source_key text,
  created_at timestamptz not null default now()
);
create unique index if not exists weekly_reviews_source_key_idx on public.weekly_reviews (source_key);

create table if not exists public.review_changes (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.weekly_reviews(id) on delete cascade,
  day_key text,
  exercise_ref text,
  field text not null,
  from_value text,
  to_value text,
  rationale text,
  status text not null default 'proposed'
    check (status in ('proposed','accepted','rejected')),
  unique (review_id, day_key, exercise_ref, field)
);

-- ============================================================
-- RLS — Row Level Security obligatorio (auth.uid() = user_id)
-- ============================================================

alter table public.plan_versions    enable row level security;
alter table public.routine_days     enable row level security;
alter table public.routine_exercises enable row level security;
alter table public.sessions         enable row level security;
alter table public.session_sets     enable row level security;
alter table public.body_logs        enable row level security;
alter table public.neat_logs        enable row level security;
alter table public.meal_extras      enable row level security;
alter table public.progress_photos  enable row level security;
alter table public.weekly_reviews   enable row level security;
alter table public.review_changes   enable row level security;

drop policy if exists "own_plan_versions" on public.plan_versions;
drop policy if exists "own_routine_days" on public.routine_days;
drop policy if exists "own_routine_exercises" on public.routine_exercises;
drop policy if exists "own_sessions" on public.sessions;
drop policy if exists "own_session_sets" on public.session_sets;
drop policy if exists "own_body_logs" on public.body_logs;
drop policy if exists "own_neat_logs" on public.neat_logs;
drop policy if exists "own_meal_extras" on public.meal_extras;
drop policy if exists "own_progress_photos" on public.progress_photos;
drop policy if exists "own_weekly_reviews" on public.weekly_reviews;
drop policy if exists "own_review_changes" on public.review_changes;
drop policy if exists "photos_insert_own_folder" on storage.objects;
drop policy if exists "photos_select_own_folder" on storage.objects;

create policy "own_plan_versions"    on public.plan_versions    for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own_routine_days"     on public.routine_days     for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own_routine_exercises" on public.routine_exercises for all using (
  auth.uid() = (select user_id from public.routine_days where id = day_id)
) with check (
  auth.uid() = (select user_id from public.routine_days where id = day_id)
);
create policy "own_sessions"         on public.sessions         for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own_session_sets"     on public.session_sets     for all using (
  auth.uid() = (select user_id from public.sessions where id = session_id)
) with check (
  auth.uid() = (select user_id from public.sessions where id = session_id)
);
create policy "own_body_logs"        on public.body_logs        for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own_neat_logs"        on public.neat_logs        for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own_meal_extras"      on public.meal_extras      for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own_progress_photos"  on public.progress_photos  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own_weekly_reviews"   on public.weekly_reviews   for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own_review_changes"   on public.review_changes   for all using (
  auth.uid() = (select user_id from public.weekly_reviews where id = review_id)
) with check (
  auth.uid() = (select user_id from public.weekly_reviews where id = review_id)
);

-- ============================================================
-- GRANTS — roles de la API (RLS protege filas; grants protegen tablas)
-- ============================================================

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table
  public.plan_versions,
  public.routine_days,
  public.routine_exercises,
  public.sessions,
  public.session_sets,
  public.body_logs,
  public.neat_logs,
  public.meal_extras,
  public.progress_photos,
  public.weekly_reviews,
  public.review_changes
to authenticated;

-- El puente Apps Script usa la secret key (rol service_role).
-- service_role salta RLS, pero igual necesita permisos de tabla.
grant usage on schema public to service_role;
grant select, insert, update on table
  public.routine_days,
  public.routine_exercises,
  public.sessions,
  public.session_sets,
  public.body_logs,
  public.weekly_reviews,
  public.review_changes
to service_role;
-- Lectura de solo lectura para Muse (forma_read.py: plan activo, NEAT y extras de comidas)
grant select on table
  public.plan_versions,
  public.neat_logs,
  public.meal_extras
to service_role;

-- ============================================================
-- STORAGE — bucket privado de fotos de progreso (por carpeta de usuario)
-- ============================================================

insert into storage.buckets (id, name, public)
values ('progress-photos', 'progress-photos', false)
on conflict (id) do nothing;

create policy "photos_insert_own_folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'progress-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "photos_select_own_folder" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'progress-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
