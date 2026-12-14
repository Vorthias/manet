set search_path = manet, extensions;   -- alles hieronder komt in schema manet
-- MANET inrichten door de platformbeheerder: organisaties, magazijnen en accounts met een rol.
-- Alleen de platformbeheerder. Er worden hier geen gegevens verzonnen: alles komt uit het scherm, ingevuld door de eigenaar.

create or replace function beheer_overzicht() returns jsonb
language plpgsql stable security definer set search_path = manet, pg_temp as $$
begin
  perform eis(is_platformbeheerder(), 'Alleen de platformbeheerder');
  return jsonb_build_object(
    'organisaties', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'soort', o.soort, 'naam', o.naam, 'land', o.land, 'status', o.status,
          'testmodus', o.testmodus, 'leden', (select count(*) from lidmaatschap l where l.organisatie_id = o.id and l.status = 'actief'))
          order by o.soort, o.naam) from organisatie o where o.soort <> 'platform'), '[]'::jsonb),
    'rollen', coalesce((select jsonb_agg(jsonb_build_object('code', r.code, 'naam', r.naam, 'groep', r.groep, 'soorten', r.organisatie_soorten) order by r.volgorde)
          from rol r), '[]'::jsonb),
    'magazijnen', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'code', m.code, 'naam', m.naam, 'testmodus', m.testmodus,
          'uitvoerder', (select o.naam from organisatie o where o.id = m.uitvoerder_id),
          'plattegrond', exists (select 1 from zone z where z.magazijn_id = m.id)) order by m.code) from magazijn m), '[]'::jsonb),
    'leden', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'naam', coalesce(p.weergavenaam, u.email), 'email', u.email,
          'organisatie', o.naam, 'rol', r.naam, 'status', l.status) order by o.naam, r.volgorde)
          from lidmaatschap l join organisatie o on o.id = l.organisatie_id join rol r on r.code = l.rol_code
          join auth.users u on u.id = l.gebruiker_id left join profiel p on p.gebruiker_id = l.gebruiker_id
         where l.status in ('actief', 'geblokkeerd')), '[]'::jsonb));
end $$;

-- Organisatie aanmaken. Twee keer op de knop drukken geeft geen tweede organisatie met dezelfde naam en soort.
create or replace function maak_organisatie(p jsonb) returns uuid
language plpgsql security definer set search_path = manet, pg_temp as $$
declare v uuid;
begin
  perform eis(is_platformbeheerder(), 'Alleen de platformbeheerder maakt organisaties aan');
  perform eis(length(trim(coalesce(p ->> 'naam', ''))) > 1, 'Geef een naam');
  perform eis(coalesce(p ->> 'soort', '') in ('groothandel', 'leverancier', 'vervoerder', 'winkel'), 'Kies een soort organisatie');
  perform eis(coalesce(p ->> 'land', '') in ('NL', 'MA'), 'Kies NL of MA');
  select id into v from organisatie where lower(naam) = lower(trim(p ->> 'naam')) and soort = p ->> 'soort';
  if v is not null then return v; end if;
  insert into organisatie (soort, naam, land) values (p ->> 'soort', trim(p ->> 'naam'), p ->> 'land') returning id into v;
  return v;
end $$;

-- Magazijn aanmaken: vestiging plus magazijn, met de organisatie die het werk doet en de organisaties die er voorraad hebben.
create or replace function maak_magazijn(p jsonb) returns uuid
language plpgsql security definer set search_path = manet, pg_temp as $$
declare v_ves uuid; v uuid; uitv organisatie; k text;
begin
  perform eis(is_platformbeheerder(), 'Alleen de platformbeheerder richt magazijnen in');
  select * into uitv from organisatie where id = nullif(p ->> 'uitvoerder_id', '')::uuid;
  perform eis(uitv.id is not null, 'Kies de organisatie die het magazijnwerk doet');
  perform eis(coalesce(p ->> 'code', '') ~ '^[A-Z0-9-]{2,20}$', 'Code: 2 tot 20 hoofdletters, cijfers of streepjes');
  perform eis(length(trim(coalesce(p ->> 'naam', ''))) > 1, 'Geef een naam');
  select id into v from magazijn where code = p ->> 'code';
  if v is not null then return v; end if;
  insert into vestiging (organisatie_id, naam, land, adres)
  values (uitv.id, trim(p ->> 'naam'), coalesce(nullif(p ->> 'land', ''), uitv.land), nullif(trim(coalesce(p ->> 'adres', '')), '')) returning id into v_ves;
  insert into magazijn (vestiging_id, uitvoerder_id, code, naam) values (v_ves, uitv.id, p ->> 'code', trim(p ->> 'naam')) returning id into v;
  for k in select jsonb_array_elements_text(coalesce(p -> 'klanten', '[]'::jsonb)) loop
    insert into magazijn_klant values (v, k::uuid) on conflict do nothing;
  end loop;
  return v;
end $$;

-- Een bestaand account (aangemaakt in Supabase Authentication) een rol geven bij een organisatie.
-- Direct actief, want de platformbeheerder doet het zelf. Uitnodigen via Outlook is nog niet gekoppeld.
create or replace function koppel_account(p jsonb) returns uuid
language plpgsql security definer set search_path = manet, pg_temp as $$
declare u uuid; o organisatie; r rol; v uuid;
begin
  perform eis(is_platformbeheerder(), 'Alleen de platformbeheerder wijst rollen toe');
  select id into u from auth.users where lower(email) = lower(trim(coalesce(p ->> 'email', '')));
  perform eis(u is not null, 'Geen account met dit e-mailadres. Maak het eerst aan in Supabase (Authentication, Add user).');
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

-- Een rol intrekken (blokkeren). Het account zelf blijft bestaan; alleen deze rol werkt niet meer.
create or replace function blokkeer_lidmaatschap(p_id uuid) returns void
language plpgsql security definer set search_path = manet, pg_temp as $$
begin
  perform eis(is_platformbeheerder(), 'Alleen de platformbeheerder blokkeert rollen');
  update lidmaatschap set status = 'geblokkeerd' where id = p_id and status = 'actief';
end $$;

revoke all on function beheer_overzicht(), maak_organisatie(jsonb), maak_magazijn(jsonb), koppel_account(jsonb), blokkeer_lidmaatschap(uuid) from public, anon;
grant execute on function beheer_overzicht(), maak_organisatie(jsonb), maak_magazijn(jsonb), koppel_account(jsonb), blokkeer_lidmaatschap(uuid) to authenticated;

reset search_path;
