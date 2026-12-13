-- BikeTraker · parte 3: enlace para conectar Claude (MCP).
-- Tabla aparte (no toca nada existente). Guarda sólo el hash del enlace secreto; la lee la Edge Function
-- con la service role: RLS activado y sin políticas = nadie más puede verla.

create table if not exists public.biketraker_mcp (
  token_hash text primary key,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

alter table public.biketraker_mcp enable row level security;
revoke all on public.biketraker_mcp from anon, authenticated;
