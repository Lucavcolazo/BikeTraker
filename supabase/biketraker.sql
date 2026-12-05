-- BikeTraker · tablas propias dentro del proyecto de Supabase.
-- Sólo crea tablas nuevas con prefijo biketraker_: no modifica ni lee nada que ya exista.
-- Pegalo en Supabase → SQL Editor → New query → Run. Se puede correr más de una vez.

-- Estado de la app (salidas, planes, bici, componentes, perfil…): una fila por usuario.
create table if not exists public.biketraker_state (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  state      jsonb       not null,
  updated_at timestamptz not null default now()
);

-- Recorridos GPS y fotos: JSON comprimido (gzip + base64), una fila por archivo.
create table if not exists public.biketraker_blobs (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  key        text        not null,
  data       text        not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- Cada usuario ve y edita sólo lo suyo.
alter table public.biketraker_state enable row level security;
alter table public.biketraker_blobs enable row level security;

drop policy if exists "biketraker_state: solo lo propio" on public.biketraker_state;
create policy "biketraker_state: solo lo propio" on public.biketraker_state
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "biketraker_blobs: solo lo propio" on public.biketraker_blobs;
create policy "biketraker_blobs: solo lo propio" on public.biketraker_blobs
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.biketraker_state to authenticated;
grant select, insert, update, delete on public.biketraker_blobs to authenticated;
