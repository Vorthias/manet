set search_path = manet, extensions;   -- alles hieronder komt in schema manet
-- MANET los van Vorth (15-12-2026). De eigenaar: "Trek alles wat met vorth te maken heeft eruit."
--
-- 1. De functie accounts_voor_vorth las sleutels uit de database van Vorth (public.product_api_key). MANET heeft nu een
--    eigen database, dus die tabel bestaat hier niet. De functie gaat weg. De koppeling "accounts naar Vorth" komt pas
--    terug als de eigenaar daarom vraagt; dan met een nieuwe migratie die in de eigen database van MANET werkt.
-- 2. koppel_account verwees bij een onbekend e-mailadres naar het Supabase-dashboard. Nu: maak eerst een inlogaccount
--    aan (in MANET bij Inrichten en accounts, of later in Supabase). Verder werkt de functie precies hetzelfde.

drop function if exists manet.accounts_voor_vorth(text);

create or replace function koppel_account(p jsonb) returns uuid
language plpgsql security definer set search_path = manet, pg_temp as $$
declare u uuid; o organisatie; r rol; v uuid;
begin
  perform eis(is_platformbeheerder(), 'Alleen de platformbeheerder wijst rollen toe');
  select id into u from auth.users where lower(email) = lower(trim(coalesce(p ->> 'email', '')));
  perform eis(u is not null, 'Geen inlogaccount met dit e-mailadres. Maak eerst een inlogaccount aan.');
  select * into o from organisatie where id = nullif(p ->> 'organisatie_id', '')::uuid;
  select * into r from rol where code = p ->> 'rol_code';
  perform eis(o.id is not null and r.code is not null, 'Kies organisatie en rol');
  perform eis(o.soort = any (r.organisatie_soorten), 'Deze rol hoort niet bij dit soort organisatie');
  insert into profiel (gebruiker_id, weergavenaam)
  values (u, coalesce(nullif(trim(coalesce(p ->> 'naam', '')), ''), split_part(p ->> 'email', '@', 1)))
  on conflict (gebruiker_id) do update set weergavenaam = coalesce(nullif(trim(coalesce(p ->> 'naam', '')), ''), profiel.weergavenaam);
  select id into v from lidmaatschap where gebruiker_id = u and organisatie_id = o.id and rol_code = r.code and vestiging_id is null;
  if v is not null then
    update lidmaatschap set status = 'actief', goedgekeurd_door = auth.uid(), goedgekeurd_op = now() where id = v and status <> 'actief';
    return v;
  end if;
  insert into lidmaatschap (gebruiker_id, organisatie_id, rol_code, status, goedgekeurd_door, goedgekeurd_op)
  values (u, o.id, r.code, 'actief', auth.uid(), now()) returning id into v;
  return v;
end $$;

revoke all on function koppel_account(jsonb) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function manet.koppel_account(jsonb) from anon';
  end if;
end $$;
grant execute on function koppel_account(jsonb) to authenticated;

reset search_path;
