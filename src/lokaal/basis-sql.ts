// Wat dit doet: de onderdelen die Supabase anders zelf levert, voor de ingebouwde database op de Mac.
// Een kleine tabel met accounts (auth.users), de functie auth.uid() en de rollen anon, authenticated en
// service_role. Daarnaast het schema "lokaal": wachtwoorden (alleen als scrypt-hash), sleutels om ingelogd
// te blijven (alleen als sha256), welke migraties al zijn uitgevoerd en welke bestanden zijn opgeslagen.
// De rol authenticated kan niets in het schema lokaal lezen.

export const BASIS_SQL = `
create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  created_at timestamptz not null default now(),
  last_sign_in_at timestamptz
);
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;

create schema if not exists lokaal;
revoke all on schema lokaal from public;
create table if not exists lokaal.wachtwoord (
  gebruiker_id uuid primary key references auth.users on delete cascade,
  hash text not null,
  gewijzigd_op timestamptz not null default now()
);
create table if not exists lokaal.ververssleutel (
  sleutel_hash text primary key,
  gebruiker_id uuid not null references auth.users on delete cascade,
  verloopt_op timestamptz not null,
  ingetrokken_op timestamptz
);
create table if not exists lokaal.migratie (
  bestand text primary key,
  toegepast_op timestamptz not null default now()
);
create table if not exists lokaal.opslag (
  bucket text not null,
  pad text not null,
  eigenaar uuid,
  soort text,
  grootte integer not null,
  aangemaakt_op timestamptz not null default now(),
  primary key (bucket, pad)
);
`;
