-- Test voor manet.accounts_voor_vorth (migratie 20261215000000): accounts naar Vorth, zoals Autoservice Aker.
-- Lokaal draaien: zie README (tools/auth_stub.sql, alle migraties, dan dit bestand). Alles wordt teruggedraaid.
-- De tabellen public.product en public.product_api_key van Vorth worden hier nagebootst met alleen de kolommen
-- die de functie leest.

begin;

create table if not exists public.product (id uuid primary key, organization_id uuid not null, slug text not null);
create table if not exists public.product_api_key (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null, product_id uuid not null,
  key_hash text not null, revoked_at timestamptz);

insert into public.product values
  ('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'manet'),
  ('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'autoservice-aker');
-- Drie sleutels: geldig voor manet, ingetrokken voor manet, geldig maar voor een ander product.
insert into public.product_api_key (organization_id, product_id, key_hash, revoked_at) values
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   encode(sha256(convert_to('vorth_' || repeat('a', 64), 'UTF8')), 'hex'), null),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   encode(sha256(convert_to('vorth_' || repeat('b', 64), 'UTF8')), 'hex'), now()),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002',
   encode(sha256(convert_to('vorth_' || repeat('c', 64), 'UTF8')), 'hex'), null);

insert into auth.users (id, email, last_sign_in_at) values
  ('c0000000-0000-4000-8000-000000000001', 'Eigenaar@Voorbeeld.test', '2026-12-15 00:10+01'),
  ('c0000000-0000-4000-8000-000000000002', 'magazijn@voorbeeld.test', null),
  ('c0000000-0000-4000-8000-000000000003', 'nieuw@voorbeeld.test', null),
  ('c0000000-0000-4000-8000-000000000004', 'testpersoon@voorbeeld.test', null);
insert into manet.platformbeheerder (gebruiker_id) values ('c0000000-0000-4000-8000-000000000001');
insert into manet.profiel (gebruiker_id, weergavenaam, taal) values
  ('c0000000-0000-4000-8000-000000000002', 'Voorbeeld Medewerker', 'nl');
insert into manet.organisatie (id, soort, naam, land, status, testmodus) values
  ('d0000000-0000-4000-8000-000000000001', 'groothandel', 'Voorbeeld Groothandel', 'MA', 'actief', false),
  ('d0000000-0000-4000-8000-000000000002', 'groothandel', 'Testmodus BV', 'MA', 'actief', true);
insert into manet.lidmaatschap (id, gebruiker_id, organisatie_id, rol_code, status) values
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'gh_eigenaar', 'actief'),
  ('e0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'magazijn_medewerker', 'actief'),
  ('e0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000001', 'magazijn_teamleider', 'aangevraagd'),
  ('e0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000002', 'magazijn_medewerker', 'actief');

-- anon en authenticated mogen de functie niet aanroepen, ook niet met de goede sleutel.
do $$
begin
  assert not has_function_privilege('anon', 'manet.accounts_voor_vorth(text)', 'EXECUTE'), 'anon mag niet';
  assert not has_function_privilege('authenticated', 'manet.accounts_voor_vorth(text)', 'EXECUTE'), 'authenticated mag niet';
  assert has_function_privilege('service_role', 'manet.accounts_voor_vorth(text)', 'EXECUTE'), 'service_role mag wel';
end $$;

-- Zonder geldige sleutel: fout 28000 en geen gegevens. Als service_role, zoals de functie manet-accounts.
grant usage on schema manet to service_role;
set local role service_role;
do $$
declare
  v_sleutel text;
  v_code text;
begin
  foreach v_sleutel in array array[null, '', 'vorth_kort', 'vorth_' || repeat('b', 64), 'vorth_' || repeat('c', 64),
                                   'vorth_' || repeat('d', 64), 'VORTH_' || repeat('a', 64)] loop
    v_code := null;
    begin
      perform manet.accounts_voor_vorth(v_sleutel);
    exception when others then
      v_code := sqlstate;
    end;
    assert v_code = '28000', format('Sleutel %s moet geweigerd worden (kreeg %s)', coalesce(v_sleutel, 'null'), v_code);
  end loop;
end $$;

-- Met de geldige sleutel: de lijst, zonder testmodus.
do $$
declare
  v jsonb := manet.accounts_voor_vorth('vorth_' || repeat('a', 64));
  v_ids text[] := array(select x ->> 'external_id' from jsonb_array_elements(v) x order by 1);
  v_eig jsonb := (select x from jsonb_array_elements(v) x where x ->> 'external_id' = 'lidmaatschap:e0000000-0000-4000-8000-000000000001');
  v_mw jsonb := (select x from jsonb_array_elements(v) x where x ->> 'external_id' = 'lidmaatschap:e0000000-0000-4000-8000-000000000002');
  v_nieuw jsonb := (select x from jsonb_array_elements(v) x where x ->> 'external_id' = 'lidmaatschap:e0000000-0000-4000-8000-000000000003');
  v_pb jsonb := (select x from jsonb_array_elements(v) x where x ->> 'external_id' like 'platformbeheerder:%');
begin
  assert jsonb_array_length(v) = 4, 'Drie lidmaatschappen buiten testmodus en één platformbeheerder, kreeg ' || v::text;
  assert not v::text like '%testpersoon%' and not v::text like '%Testmodus BV%', 'Testmodus gaat nooit naar Vorth';
  assert v_eig ->> 'kind' = 'eigenaar' and v_eig ->> 'role_in_product' = 'Eigenaar groothandel', 'Eigenaar: ' || v_eig::text;
  assert v_eig ->> 'email' = 'eigenaar@voorbeeld.test', 'E-mailadres in kleine letters';
  assert v_eig ->> 'external_org_name' = 'Voorbeeld Groothandel' and v_eig ? 'last_seen_at', 'Organisatie en laatst ingelogd';
  assert v_mw ->> 'kind' = 'overig' and v_mw ->> 'display_name' = 'Voorbeeld Medewerker' and v_mw ->> 'status' = 'actief',
    'Medewerker: ' || v_mw::text;
  assert not (v_mw ? 'last_seen_at') and not (v_mw ? 'company_name'), 'Lege velden gaan niet mee';
  assert v_nieuw ->> 'status' = 'uitgenodigd', 'Aangevraagd wordt uitgenodigd';
  assert v_pb ->> 'kind' = 'beheerder' and v_pb ->> 'status' = 'actief', 'Platformbeheerder: ' || v_pb::text;
  assert not v::text ~* 'wachtwoord|password|token|sleutel|key_hash', 'Geen geheimen in de lijst';
end $$;

reset role;

-- Een organisatie die niet actief is: haar actieve leden tellen als geblokkeerd. Beeindigd wordt verwijderd.
update manet.organisatie set status = 'geblokkeerd' where id = 'd0000000-0000-4000-8000-000000000001';
update manet.lidmaatschap set status = 'beeindigd' where id = 'e0000000-0000-4000-8000-000000000003';
do $$
declare
  v jsonb := manet.accounts_voor_vorth('vorth_' || repeat('a', 64));
begin
  assert (select x ->> 'status' from jsonb_array_elements(v) x
          where x ->> 'external_id' = 'lidmaatschap:e0000000-0000-4000-8000-000000000002') = 'geblokkeerd',
    'Actief lid van een geblokkeerde organisatie is geblokkeerd';
  assert (select x ->> 'status' from jsonb_array_elements(v) x
          where x ->> 'external_id' = 'lidmaatschap:e0000000-0000-4000-8000-000000000003') = 'verwijderd',
    'Beeindigd wordt verwijderd';
end $$;

select 'OK accounts_voor_vorth' as uitslag;
rollback;
