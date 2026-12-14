-- MANET: accounts naar Vorth, op dezelfde manier als Autoservice Aker en V-Bot Studio.
-- De eigenaar, 15-12-2026: "Koppeling tussen manet & vorth is net als autoservice aker & vorth."
--
-- Hoe het werkt:
--   1. De eigenaar maakt in Vorth bij Producten, MANET een sleutel (vorth_...). Vorth bewaart alleen de sha256.
--   2. Die sleutel staat op de server van MANET in VORTH_ACCOUNTS_KEY (nooit in de browser, nooit in git).
--   3. Elk kwartier vraagt de server met die sleutel de lijst op bij de functie manet-accounts in Supabase
--      (supabase/functions/manet-accounts), die deze databasefunctie aanroept. Daarna stuurt de server de lijst
--      met dezelfde sleutel naar de functie product-accounts van Vorth (full_snapshot). Vorth doet de rest.
--
-- Deze functie controleert de sleutel tegen de vingerafdrukken in public.product_api_key, alleen voor het
-- product met slug 'manet', en alleen als hij niet is ingetrokken. Dat is de enige plek waar MANET iets uit
-- public leest; MANET schrijft niets in public. Zonder geldige sleutel: fout 28000 en geen gegevens.
--
-- Wat er meegaat, per lidmaatschap (persoon x organisatie x rol) en per platformbeheerder:
--   external_id, soort, rol in MANET, naam, e-mailadres, organisatie, status, aangemaakt, laatst ingelogd.
-- Nooit: wachtwoorden, sessies, sleutels, orders, voorraad, prijzen of scans.
-- Organisaties in testmodus gaan nooit mee: testgegevens horen niet in Vorth.
--
-- Soort (Vorth leidt daaruit de rol van de persoon af):
--   platformbeheerder -> beheerder; rol die eindigt op _eigenaar -> eigenaar; alle andere rollen -> overig.
--   In Vorth worden ze daarmee contact, nooit medewerker of klant van de studio: dat verzinnen we niet.
--   De rol en de organisatie uit MANET staan er wel bij (role_in_product, external_org_name).
-- Status: aangevraagd -> uitgenodigd, actief -> actief, geblokkeerd -> geblokkeerd, beeindigd -> verwijderd.
-- Een actief lidmaatschap in een organisatie die niet actief is, telt als geblokkeerd.

create or replace function manet.accounts_voor_vorth(p_sleutel text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_geldig boolean;
  v_lijst jsonb;
begin
  if coalesce(p_sleutel, '') !~ '^vorth_[a-f0-9]{64}$' then
    raise exception 'Sleutel ontbreekt of heeft de verkeerde vorm.' using errcode = '28000';
  end if;

  select exists (
    select 1
    from public.product_api_key k
    join public.product p on p.id = k.product_id and p.organization_id = k.organization_id
    where p.slug = 'manet'
      and k.revoked_at is null
      and k.key_hash = encode(pg_catalog.sha256(convert_to(p_sleutel, 'UTF8')), 'hex')
  ) into v_geldig;
  if not v_geldig then
    raise exception 'Onbekende of ingetrokken sleutel.' using errcode = '28000';
  end if;

  select coalesce(jsonb_agg(a order by a ->> 'external_id'), '[]'::jsonb) into v_lijst
  from (
    select jsonb_strip_nulls(jsonb_build_object(
      'external_id', 'lidmaatschap:' || l.id,
      'kind', case when l.rol_code like '%\_eigenaar' then 'eigenaar' else 'overig' end,
      'role_in_product', r.naam,
      'display_name', nullif(trim(pr.weergavenaam), ''),
      'email', lower(u.email),
      'external_org_id', o.id::text,
      'external_org_name', o.naam,
      'status', case
        when l.status = 'beeindigd' then 'verwijderd'
        when l.status = 'geblokkeerd' then 'geblokkeerd'
        when l.status = 'aangevraagd' then 'uitgenodigd'
        when o.status <> 'actief' then 'geblokkeerd'
        else 'actief' end,
      'created_in_product_at', l.aangemaakt_op,
      'last_seen_at', u.last_sign_in_at
    )) as a
    from manet.lidmaatschap l
    join manet.organisatie o on o.id = l.organisatie_id
    join manet.rol r on r.code = l.rol_code
    join auth.users u on u.id = l.gebruiker_id
    left join manet.profiel pr on pr.gebruiker_id = l.gebruiker_id
    where not o.testmodus
    union all
    select jsonb_strip_nulls(jsonb_build_object(
      'external_id', 'platformbeheerder:' || b.gebruiker_id,
      'kind', 'beheerder',
      'role_in_product', 'Platformbeheerder',
      'display_name', nullif(trim(pr.weergavenaam), ''),
      'email', lower(u.email),
      'status', 'actief',
      'created_in_product_at', b.sinds,
      'last_seen_at', u.last_sign_in_at
    ))
    from manet.platformbeheerder b
    join auth.users u on u.id = b.gebruiker_id
    left join manet.profiel pr on pr.gebruiker_id = b.gebruiker_id
  ) s;

  return v_lijst;
end $$;

comment on function manet.accounts_voor_vorth(text) is
  'Lijst van MANET-accounts voor Vorth (product-accounts). Alleen met een geldige Vorth-sleutel van product manet.';

-- Alleen de functie manet-accounts in Supabase (service_role) roept dit aan. Niet anon, niet authenticated:
-- anon heeft geen toegang tot het schema manet en dat blijft zo.
revoke all on function manet.accounts_voor_vorth(text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function manet.accounts_voor_vorth(text) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function manet.accounts_voor_vorth(text) from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function manet.accounts_voor_vorth(text) to service_role';
  end if;
end $$;
