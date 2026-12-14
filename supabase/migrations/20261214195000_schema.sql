-- MANET krijgt een eigen schema in de database. Zo staat MANET los van Vorth (schema public):
-- Vorth heeft eigen tabellen met dezelfde namen (product, document) en die blijven onaangeroerd.
-- In Supabase moet "manet" daarna bij Data API > Exposed schemas staan, anders bereikt de app het schema niet.
create schema if not exists manet;
comment on schema manet is 'MANET: groothandel, magazijn en transport. Los van Vorth (schema public).';
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;   -- voor: een dock of scanner nooit dubbel ingepland
-- welke MANET-migraties in deze database staan (los van de migratielijst van Vorth)
create table if not exists manet.migratie (versie text primary key, toegepast_op timestamptz not null default now());
alter table manet.migratie enable row level security;
grant usage on schema manet to authenticated, service_role;
revoke all on schema manet from anon;
