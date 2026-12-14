set search_path = manet, extensions;   -- alles hieronder komt in schema manet
-- MANET: ritten, laden en afleveren (POD). Geen GPS-, telematica- of trackingkoppeling: die zijn nog niet geconfigureerd.

-- Een rit plannen voor een eigen chauffeur. Alleen wie ritten mag wijzigen bij de vervoerder.
create or replace function plan_rit(p_uitvoerder uuid, p_datum date, p_chauffeur uuid default null, p_voertuig text default null) returns uuid
language plpgsql security definer set search_path = manet, pg_temp as $$
declare v uuid;
begin
  perform eis(heeft_recht(p_uitvoerder, 'ritten', 'wijzigen'), 'Geen recht om ritten te plannen');
  perform eis(p_chauffeur is null or exists (select 1 from lidmaatschap where gebruiker_id = p_chauffeur and organisatie_id = p_uitvoerder
                                                and rol_code = 'chauffeur' and status = 'actief'), 'Deze persoon is geen actieve chauffeur van deze vervoerder');
  insert into rit (uitvoerder_id, datum, chauffeur_id, voertuig) values (p_uitvoerder, p_datum, p_chauffeur, p_voertuig) returning id into v;
  return v;
end $$;

-- Een transportopdracht aan een rit koppelen. Alleen de eigen vervoerder; een opdracht hoort bij hooguit een rit.
create or replace function koppel_rit(p_opdracht uuid, p_rit uuid) returns void
language plpgsql security definer set search_path = manet, pg_temp as $$
declare o transportopdracht; r rit;
begin
  select * into o from transportopdracht where id = p_opdracht for update;
  select * into r from rit where id = p_rit;
  perform eis(o.id is not null and r.id is not null, 'Onbekende opdracht of rit');
  perform eis(o.uitvoerder_id = r.uitvoerder_id, 'Rit en opdracht horen bij een andere vervoerder');
  perform eis(heeft_recht(o.uitvoerder_id, 'ritten', 'wijzigen'), 'Geen recht om ritten te plannen');
  perform eis(o.status in ('concept', 'gepland', 'toegewezen'), 'Opdracht is al onderweg of afgerond');
  update transportopdracht set rit_id = p_rit, status = 'toegewezen' where id = p_opdracht;
end $$;

-- Vertrek: de chauffeur van de rit (of de planner) zet rit, opdrachten en zendingen op onderweg. Alleen geladen zendingen.
create or replace function start_rit(p_rit uuid) returns int
language plpgsql security definer set search_path = manet, pg_temp as $$
declare r rit; n int;
begin
  select * into r from rit where id = p_rit for update;
  perform eis(r.chauffeur_id = auth.uid() or heeft_recht(r.uitvoerder_id, 'ritten', 'wijzigen'), 'Dit is niet jouw rit');
  perform eis(r.status in ('gepland', 'onderweg'), 'Rit is afgerond of geannuleerd');
  perform eis(not exists (select 1 from transportopdracht t join zending z on z.id = t.zending_id
                          where t.rit_id = p_rit and t.status = 'toegewezen' and z.status <> 'geladen'), 'Niet alle zendingen van deze rit zijn geladen');
  update rit set status = 'onderweg' where id = p_rit;
  update transportopdracht set status = 'onderweg' where rit_id = p_rit and status = 'toegewezen';
  get diagnostics n = row_count;
  update zending set status = 'onderweg' where id in (select zending_id from transportopdracht where rit_id = p_rit and status = 'onderweg') and status = 'geladen';
  return n;
end $$;

-- Afleveren met bewijs (POD). Het bestand (foto of handtekening) staat in de opslag die MANET daarvoor gebruikt;
-- hier staat alleen het pad. Dezelfde POD twee keer versturen (netwerk viel weg) maakt geen tweede document.
create or replace function registreer_pod(p jsonb) returns jsonb
language plpgsql security definer set search_path = manet, pg_temp as $$
declare o transportopdracht; r rit; z zending; v_doc uuid; open_zendingen int;
begin
  select * into o from transportopdracht where id = (p ->> 'transportopdracht_id')::uuid for update;
  perform eis(o.id is not null, 'Onbekende transportopdracht');
  select * into r from rit where id = o.rit_id;
  perform eis(r.chauffeur_id = auth.uid() or heeft_recht(o.uitvoerder_id, 'ritten', 'wijzigen'), 'Dit is niet jouw rit');
  select id into v_doc from document where transportopdracht_id = o.id and soort = 'pod' order by aangemaakt_op limit 1;
  if o.status = 'afgeleverd' then return jsonb_build_object('document', v_doc, 'dubbel', true); end if;
  perform eis(o.status = 'onderweg', 'Rit is nog niet vertrokken');
  perform eis(length(coalesce(p ->> 'pad', '')) > 0, 'Voeg een foto of handtekening toe als bewijs van aflevering');
  select * into z from zending where id = o.zending_id;
  insert into document (soort, verkooporder_id, zending_id, transportopdracht_id, pad)
  values ('pod', z.verkooporder_id, z.id, o.id, p ->> 'pad') returning id into v_doc;
  update transportopdracht set status = 'afgeleverd' where id = o.id;
  update zending set status = 'afgeleverd' where id = z.id;
  select count(*) into open_zendingen from zending where verkooporder_id = z.verkooporder_id and status not in ('afgeleverd', 'geannuleerd');
  if open_zendingen = 0 then update verkooporder set status = 'geleverd' where id = z.verkooporder_id and status = 'verzonden'; end if;
  if not exists (select 1 from transportopdracht where rit_id = r.id and status in ('toegewezen', 'onderweg')) then
    update rit set status = 'afgerond' where id = r.id;
  end if;
  return jsonb_build_object('document', v_doc, 'dubbel', false);
end $$;

-- Een orderstatus voor alle portalen. security_invoker: iedereen ziet alleen de delen waar de eigen rechten bij kunnen.
create or replace view order_volgen with (security_invoker = true) as
select o.id as order_id, o.nummer, o.bron, o.status as orderstatus, o.verkoper_id, o.koper_id, o.leverdatum, o.testmodus,
       (select t.soort || ':' || t.status from magazijntaak t where t.verkooporder_id = o.id order by t.nummer desc limit 1) as laatste_taak,
       z.id as zending_id, z.status as zendingstatus, tr.status as transportstatus, r.datum as ritdatum,
       exists (select 1 from document d where d.verkooporder_id = o.id and d.soort = 'pod') as pod_aanwezig
  from verkooporder o
  left join zending z on z.verkooporder_id = o.id and z.volgnummer = 1
  left join transportopdracht tr on tr.zending_id = z.id and tr.status <> 'geannuleerd'
  left join rit r on r.id = tr.rit_id;
grant select on order_volgen to authenticated;

revoke all on function plan_rit(uuid, date, uuid, text), koppel_rit(uuid, uuid), start_rit(uuid), registreer_pod(jsonb) from public, anon;
grant execute on function plan_rit(uuid, date, uuid, text), koppel_rit(uuid, uuid), start_rit(uuid), registreer_pod(jsonb) to authenticated;

reset search_path;
