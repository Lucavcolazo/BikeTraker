-- BikeTraker · parte 2: Strava y notificaciones.
-- Tablas aparte (no toca nada existente). Sólo las lee/escribe la Edge Function con la service role:
-- RLS activado y sin políticas = nadie más puede verlas (los tokens de Strava quedan protegidos).

create table if not exists public.biketraker_strava (
  user_id uuid primary key references auth.users(id) on delete cascade,
  athlete_id bigint,
  athlete_name text,
  access_token text not null,
  refresh_token text not null,
  expires_at bigint not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.biketraker_push (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subscription jsonb not null,
  lat double precision,
  lon double precision,
  tz text not null default 'America/Argentina/Buenos_Aires',
  hour int not null default 7 check (hour between 0 and 23),
  last_sent date,
  created_at timestamptz not null default now()
);

alter table public.biketraker_strava enable row level security;
alter table public.biketraker_push enable row level security;
revoke all on public.biketraker_strava from anon, authenticated;
revoke all on public.biketraker_push from anon, authenticated;
