set search_path = manet, extensions;   -- alles hieronder komt in schema manet
-- MANET basis (14 dec 2026)
-- Organisaties, rollen en rechten, magazijn en plattegrond, producten en leveranciers, voorraad, orders, taken,
-- docks, zendingen en transport, scanners en printers, logboek.
-- Regels die hier vastliggen:
--  * Elke organisatie ziet alleen eigen gegevens (RLS). De platformbeheerder beheert organisaties, accounts en rollen,
--    maar ziet niet automatisch de operationele gegevens van een organisatie.
--  * Voorraad verandert alleen via boek_mutatie(): idempotent op idempotentie_sleutel, met reden, taak, locatie,
--    gebruiker, apparaat en tijdstip. Testmodus en echte gegevens raken elkaar nooit.
--  * Een order krijgt per soort maar een magazijntaak; een zending wordt maar een keer aangemaakt.
--  * Barcodes zijn tekst (voorloopnullen blijven staan).
--  * Een printopdracht is pas geslaagd na bevestiging; status "bevestigd" zet alleen de printerkoppeling.


-- ============================================================ organisaties en accounts
create table organisatie (
  id uuid primary key default gen_random_uuid(),
  soort text not null check (soort in ('platform', 'groothandel', 'leverancier', 'vervoerder', 'winkel')),
  naam text not null,
  land text check (land in ('NL', 'MA')),
  status text not null default 'actief' check (status in ('aangevraagd', 'actief', 'geblokkeerd', 'beeindigd')),
  testmodus boolean not null default false,
  aangemaakt_op timestamptz not null default now()
);
comment on table organisatie is 'Organisatie op het platform. soort vervoerder = Transport & Logistiek of een externe vervoerder.';

create table vestiging (
  id uuid primary key default gen_random_uuid(),
  organisatie_id uuid not null references organisatie on delete restrict,
  naam text not null,
  land text check (land in ('NL', 'MA')),
  adres text,
  testmodus boolean not null default false
);

create table platformbeheerder (
  gebruiker_id uuid primary key references auth.users on delete restrict,
  sinds timestamptz not null default now()
);
comment on table platformbeheerder is 'Globale platformrechten. Los van rollen binnen een organisatie, ook als het dezelfde persoon is.';

create table profiel (
  gebruiker_id uuid primary key references auth.users on delete cascade,
  weergavenaam text not null,
  taal text not null default 'nl' check (taal in ('nl', 'fr', 'en', 'ar'))
);

create table rol (
  code text primary key,
  organisatie_soorten text[] not null check (organisatie_soorten <@ array['groothandel', 'leverancier', 'vervoerder', 'winkel']),
  groep text not null check (groep in ('bedrijf', 'kantoor', 'planning', 'magazijn', 'transport', 'boekhouding', 'winkel')),
  naam text not null,
  omschrijving text,
  volgorde int not null default 100
);
comment on table rol is 'Configureerbare rol. Een persoon kan meerdere rollen combineren via meerdere lidmaatschappen.';

create table rol_recht (
  rol_code text not null references rol on update cascade on delete cascade,
  recht text not null,
  niveau text not null check (niveau in ('wijzigen', 'bekijken', 'eigen_taken', 'geen')),
  primary key (rol_code, recht)
);

create table lidmaatschap (
  id uuid primary key default gen_random_uuid(),
  gebruiker_id uuid not null references auth.users on delete restrict,
  organisatie_id uuid not null references organisatie on delete restrict,
  vestiging_id uuid references vestiging on delete restrict,
  rol_code text not null references rol on update cascade,
  status text not null default 'aangevraagd' check (status in ('aangevraagd', 'actief', 'geblokkeerd', 'beeindigd')),
  aangevraagd_door uuid references auth.users default auth.uid(),
  goedgekeurd_door uuid references auth.users,
  goedgekeurd_op timestamptz,
  aangemaakt_op timestamptz not null default now()
);
create unique index lidmaatschap_uniek on lidmaatschap (gebruiker_id, organisatie_id, rol_code, coalesce(vestiging_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status in ('aangevraagd', 'actief');

-- ============================================================ hulpfuncties voor rechten
create or replace function is_platformbeheerder() returns boolean
language sql stable security definer set search_path = manet, pg_temp as $$
  select exists (select 1 from platformbeheerder where gebruiker_id = auth.uid());
$$;

create or replace function niveau_waarde(n text) returns int language sql immutable as $$
  select case n when 'wijzigen' then 3 when 'bekijken' then 2 when 'eigen_taken' then 1 else 0 end;
$$;

-- hoogste niveau dat de ingelogde gebruiker heeft voor een recht binnen een organisatie
create or replace function mijn_niveau(org uuid, r text) returns int
language sql stable security definer set search_path = manet, pg_temp as $$
  select coalesce(max(niveau_waarde(rr.niveau)), 0)
  from lidmaatschap l join rol_recht rr on rr.rol_code = l.rol_code and rr.recht = r
  where l.gebruiker_id = auth.uid() and l.organisatie_id = org and l.status = 'actief';
$$;

create or replace function heeft_recht(org uuid, r text, minimaal text default 'bekijken') returns boolean
language sql stable as $$ select manet.mijn_niveau(org, r) >= manet.niveau_waarde(minimaal); $$;

create or replace function lid_van(org uuid) returns boolean
language sql stable security definer set search_path = manet, pg_temp as $$
  select exists (select 1 from lidmaatschap where gebruiker_id = auth.uid() and organisatie_id = org and status = 'actief');
$$;

-- ============================================================ magazijn en plattegrond
create table magazijn (
  id uuid primary key default gen_random_uuid(),
  vestiging_id uuid not null references vestiging,
  uitvoerder_id uuid not null references organisatie,
  code text not null unique,
  naam text not null,
  plattegrond_bron text,
  plattegrond_versie text,
  controle_na_picken boolean not null default true,
  testmodus boolean not null default false
);
comment on column magazijn.controle_na_picken is 'Voorstel: aan. Nog te bevestigen door de eigenaar.';
comment on column magazijn.uitvoerder_id is 'Organisatie die het magazijnwerk doet (in het DC: Transport & Logistiek).';

create table magazijn_klant (
  magazijn_id uuid not null references magazijn on delete cascade,
  organisatie_id uuid not null references organisatie,
  primary key (magazijn_id, organisatie_id)
);
comment on table magazijn_klant is 'Organisaties met voorraad in dit magazijn. Zij blijven eigenaar van voorraad en orders.';

create or replace function magazijn_org(m uuid) returns uuid language sql stable security definer set search_path = manet, pg_temp as $$
  select uitvoerder_id from magazijn where id = m;
$$;

-- mag de gebruiker dit magazijn zien: uitvoerder of klant met voorraad in het magazijn
create or replace function magazijn_zichtbaar(m uuid) returns boolean
language sql stable security definer set search_path = manet, pg_temp as $$
  select lid_van(magazijn_org(m)) or exists (select 1 from magazijn_klant k where k.magazijn_id = m and lid_van(k.organisatie_id));
$$;

create table zone (
  id uuid primary key default gen_random_uuid(),
  magazijn_id uuid not null references magazijn on delete cascade,
  code text not null,
  naam text not null,
  groep text not null,
  x numeric not null, y numeric not null, w numeric not null, h numeric not null,
  temperatuur text,
  status text not null default 'concept' check (status in ('concept', 'actief', 'geblokkeerd')),
  unique (magazijn_id, code)
);
comment on table zone is 'Zone uit de plattegrond. Geometrie in meters, gelijk aan de tekening. Concept tot de inrichting is bevestigd.';

create table locatie (
  id uuid primary key default gen_random_uuid(),
  magazijn_id uuid not null references magazijn on delete cascade,
  zone_id uuid references zone on delete restrict,
  code text not null,
  soort text not null check (soort in ('gang', 'palletvak', 'pickvak', 'bulkvak', 'dock', 'baan', 'yard', 'poort', 'werkplek', 'quarantaine')),
  gang text, stelling text, schap text, vak text,
  x numeric, y numeric, w numeric, h numeric,
  status text not null default 'concept' check (status in ('concept', 'actief', 'geblokkeerd')),
  blokkade_reden text,
  check (status <> 'geblokkeerd' or blokkade_reden is not null),
  unique (magazijn_id, code)
);
-- Waar gepickte goederen naartoe gaan (inpakwerkplek). Voorstel bij het inlezen van de plattegrond; in te stellen door de Magazijn Manager.
alter table magazijn add column inpak_locatie_id uuid references locatie;

comment on column locatie.code is 'Zelfde code als op de plattegrond en het locatielabel, bijvoorbeeld A-07-12-3-1, DOCK-UIT-7, WACHT-UIT-7, YARD-05.';

create table dock (
  locatie_id uuid primary key references locatie on delete cascade,
  richting text not null check (richting in ('in', 'uit', 'gelijkvloers')),
  geblokkeerd boolean not null default false,
  blokkade_reden text,
  check (not geblokkeerd or blokkade_reden is not null)
);

-- ============================================================ leveranciers en producten (de eigenaar voert ze zelf in)
create table leverancier (
  id uuid primary key default gen_random_uuid(),
  eigenaar_id uuid not null references organisatie,
  naam text not null,
  land text,
  contactpersoon text,
  email text,
  telefoon text,
  gekoppelde_organisatie_id uuid references organisatie,
  status text not null default 'actief' check (status in ('actief', 'inactief')),
  testmodus boolean not null default false,
  aangemaakt_door uuid references auth.users default auth.uid(),
  aangemaakt_op timestamptz not null default now()
);
comment on column leverancier.gekoppelde_organisatie_id is 'Later: leverancier die zelf in MANET werkt. Aanbod verschijnt nooit automatisch in de winkel.';

create table product (
  id uuid primary key default gen_random_uuid(),
  eigenaar_id uuid not null references organisatie,
  sku text not null,
  naam text not null,
  omschrijving text,
  merk text,
  categorie text,
  eenheid text not null default 'stuk',
  verpakking jsonb not null default '[]'::jsonb,
  temperatuur text check (temperatuur in ('droog', 'gekoeld', 'bevroren')),
  gevaarlijk boolean not null default false,
  standaard_locatie_id uuid references locatie,
  status text not null default 'concept' check (status in ('concept', 'actief', 'inactief')),
  testmodus boolean not null default false,
  aangemaakt_door uuid references auth.users default auth.uid(),
  aangemaakt_op timestamptz not null default now(),
  unique (eigenaar_id, sku)
);
comment on column product.verpakking is 'Verpakkingseenheden, bijvoorbeeld [{"naam":"doos","aantal":12},{"naam":"pallet","aantal":480}].';

-- GTIN-controlecijfer (EAN-8, EAN-13, GTIN-14); geeft false bij een fout controlecijfer
create or replace function gtin_geldig(code text) returns boolean language plpgsql immutable as $$
declare s int := 0; i int; n int; d int;
begin
  if code !~ '^[0-9]+$' or length(code) not in (8, 12, 13, 14) then return false; end if;
  n := length(code);
  for i in 1 .. n - 1 loop
    d := substr(code, n - i, 1)::int;
    s := s + case when i % 2 = 1 then d * 3 else d end;
  end loop;
  return (10 - s % 10) % 10 = substr(code, n, 1)::int;
end $$;

create table product_barcode (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references product on delete cascade,
  eigenaar_id uuid not null references organisatie,
  barcode text not null,
  soort text not null check (soort in ('ean8', 'ean13', 'upc', 'gtin14', 'gs1_128', 'intern')),
  inhoud_aantal int not null default 1 check (inhoud_aantal > 0),
  check (soort not in ('ean8', 'ean13', 'upc', 'gtin14') or gtin_geldig(barcode)),
  unique (eigenaar_id, barcode)
);

create table product_foto (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references product on delete cascade,
  pad text not null,
  volgorde int not null default 0
);

create table inkoopprijs (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references product on delete cascade,
  leverancier_id uuid references leverancier,
  prijs_centen bigint not null check (prijs_centen >= 0),
  valuta text not null check (valuta in ('EUR', 'MAD')),
  geldig_van date not null default current_date,
  geldig_tot date
);
create table verkoopprijs (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references product on delete cascade,
  prijs_centen bigint not null check (prijs_centen >= 0),
  valuta text not null check (valuta in ('EUR', 'MAD')),
  geldig_van date not null default current_date,
  geldig_tot date
);
comment on table inkoopprijs is 'Apart van verkoopprijs; alleen zichtbaar met recht inkoopprijs.';

-- ============================================================ orders
create table verkooporder (
  id uuid primary key default gen_random_uuid(),
  nummer text not null,
  verkoper_id uuid not null references organisatie,
  koper_id uuid not null references organisatie,
  bron text not null check (bron in ('winkel', 'kantoor')),
  status text not null default 'ingediend' check (status in ('concept', 'ingediend', 'gecontroleerd', 'vrijgegeven', 'in_uitvoering', 'klaar_voor_verzending', 'verzonden', 'geleverd', 'geannuleerd')),
  magazijn_id uuid references magazijn,
  leverdatum date,
  leverafspraak text,
  prioriteit int not null default 3 check (prioriteit between 1 and 5),
  idempotentie_sleutel text not null unique,
  testmodus boolean not null default false,
  aangemaakt_door uuid references auth.users default auth.uid(),
  aangemaakt_op timestamptz not null default now(),
  unique (verkoper_id, nummer)
);
comment on column verkooporder.idempotentie_sleutel is 'Voorkomt dubbele orders bij opnieuw versturen (winkel of kantoor).';

create table verkooporder_regel (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references verkooporder on delete cascade,
  product_id uuid not null references product,
  aantal numeric(14, 3) not null check (aantal > 0),
  gereserveerd numeric(14, 3) not null default 0,
  gepickt numeric(14, 3) not null default 0,
  verzonden numeric(14, 3) not null default 0
);

create table inkooporder (
  id uuid primary key default gen_random_uuid(),
  nummer text not null,
  koper_id uuid not null references organisatie,
  leverancier_id uuid not null references leverancier,
  magazijn_id uuid references magazijn,
  status text not null default 'concept' check (status in ('concept', 'besteld', 'deels_ontvangen', 'ontvangen', 'geannuleerd')),
  verwacht_op date,
  testmodus boolean not null default false,
  aangemaakt_door uuid references auth.users default auth.uid(),
  aangemaakt_op timestamptz not null default now(),
  unique (koper_id, nummer)
);
create table inkooporder_regel (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references inkooporder on delete cascade,
  product_id uuid not null references product,
  besteld numeric(14, 3) not null check (besteld > 0),
  ontvangen numeric(14, 3) not null default 0
);

-- ============================================================ magazijntaken en uitzonderingen
create table magazijntaak (
  id uuid primary key default gen_random_uuid(),
  nummer bigint generated always as identity,
  magazijn_id uuid not null references magazijn,
  soort text not null check (soort in ('ontvangen', 'wegzetten', 'tellen', 'aanvullen', 'picken', 'controleren', 'inpakken', 'verzenden', 'retour')),
  status text not null default 'vrijgegeven' check (status in ('concept', 'vrijgegeven', 'wacht_op_toewijzing', 'toegewezen', 'in_uitvoering', 'geblokkeerd', 'controle_nodig', 'voltooid', 'verzonden')),
  verkooporder_id uuid references verkooporder,
  inkooporder_id uuid references inkooporder,
  zending_id uuid,
  toegewezen_aan uuid references auth.users,
  prioriteit int not null default 3,
  deadline timestamptz,
  locatie_id uuid references locatie,
  testmodus boolean not null default false,
  aangemaakt_door uuid references auth.users default auth.uid(),
  aangemaakt_op timestamptz not null default now(),
  gewijzigd_op timestamptz not null default now()
);
create unique index taak_een_per_order_en_soort on magazijntaak (verkooporder_id, soort) where verkooporder_id is not null;
create unique index taak_een_per_inkooporder_en_soort on magazijntaak (inkooporder_id, soort) where inkooporder_id is not null and soort = 'ontvangen';

create table taakregel (
  id uuid primary key default gen_random_uuid(),
  taak_id uuid not null references magazijntaak on delete cascade,
  orderregel_id uuid references verkooporder_regel,
  product_id uuid not null references product,
  van_locatie_id uuid references locatie,
  naar_locatie_id uuid references locatie,
  verwacht numeric(14, 3) not null check (verwacht >= 0),
  gedaan numeric(14, 3) not null default 0
);

create table uitzondering (
  id uuid primary key default gen_random_uuid(),
  magazijn_id uuid not null references magazijn,
  soort text not null check (soort in ('schade', 'tekort', 'overschot', 'verkeerd_artikel', 'onbekende_barcode', 'locatie_geblokkeerd', 'overig')),
  status text not null default 'open' check (status in ('open', 'in_behandeling', 'opgelost')),
  taak_id uuid references magazijntaak,
  locatie_id uuid references locatie,
  product_id uuid references product,
  barcode text,
  aantal numeric(14, 3),
  quarantaine_locatie_id uuid references locatie,
  toelichting text,
  gemeld_door uuid references auth.users default auth.uid(),
  gemeld_op timestamptz not null default now(),
  opgelost_door uuid references auth.users,
  oplossing text
);
comment on table uitzondering is 'Een onbekende barcode maakt nooit automatisch een product of voorraadmutatie aan; het wordt een uitzondering.';

-- ============================================================ voorraad
create table voorraad (
  magazijn_id uuid not null references magazijn,
  locatie_id uuid not null references locatie,
  product_id uuid not null references product,
  eigenaar_id uuid not null references organisatie,
  partij text not null default '',
  tht date,
  aantal numeric(14, 3) not null default 0 check (aantal >= 0),
  gereserveerd numeric(14, 3) not null default 0 check (gereserveerd >= 0 and gereserveerd <= aantal),
  testmodus boolean not null default false,
  primary key (locatie_id, product_id, eigenaar_id, partij)
);

create table voorraadmutatie (
  id bigint generated always as identity primary key,
  idempotentie_sleutel text not null unique,
  magazijn_id uuid not null references magazijn,
  product_id uuid not null references product,
  eigenaar_id uuid not null references organisatie,
  partij text not null default '',
  tht date,
  van_locatie_id uuid references locatie,
  naar_locatie_id uuid references locatie,
  aantal numeric(14, 3) not null check (aantal > 0),
  soort text not null check (soort in ('ontvangst', 'wegzetten', 'verplaatsen', 'pick', 'correctie_plus', 'correctie_min', 'retour', 'quarantaine', 'verzending')),
  reden text,
  taak_id uuid references magazijntaak,
  verkooporder_id uuid references verkooporder,
  inkooporder_id uuid references inkooporder,
  gebruiker_id uuid not null references auth.users,
  apparaat_id uuid,
  tijdstip timestamptz not null default now(),
  testmodus boolean not null default false,
  check (soort not in ('correctie_plus', 'correctie_min') or (reden is not null and length(trim(reden)) > 2)),
  check (van_locatie_id is not null or naar_locatie_id is not null)
);
comment on table voorraadmutatie is 'Onveranderlijk. Alleen boek_mutatie() schrijft hierin.';

-- ============================================================ zendingen, docks en transport
create table zending (
  id uuid primary key default gen_random_uuid(),
  verkooporder_id uuid not null references verkooporder,
  volgnummer int not null default 1,
  status text not null default 'in_voorbereiding' check (status in ('in_voorbereiding', 'klaar', 'geladen', 'onderweg', 'afgeleverd', 'mislukt', 'geannuleerd')),
  buffer_locatie_id uuid references locatie,
  testmodus boolean not null default false,
  aangemaakt_op timestamptz not null default now(),
  unique (verkooporder_id, volgnummer)
);
alter table magazijntaak add constraint magazijntaak_zending_fk foreign key (zending_id) references zending;

create table colli (
  id uuid primary key default gen_random_uuid(),
  zending_id uuid not null references zending on delete cascade,
  sscc text not null unique check (sscc ~ '^[0-9]{18}$' and gtin_geldig(sscc)),
  soort text not null check (soort in ('doos', 'pallet', 'rolcontainer')),
  locatie_id uuid references locatie
);

create table rit (
  id uuid primary key default gen_random_uuid(),
  uitvoerder_id uuid not null references organisatie,
  datum date not null,
  chauffeur_id uuid references auth.users,
  voertuig text,
  status text not null default 'gepland' check (status in ('gepland', 'onderweg', 'afgerond', 'geannuleerd'))
);

create table transportopdracht (
  id uuid primary key default gen_random_uuid(),
  zending_id uuid not null references zending,
  opdrachtgever_id uuid not null references organisatie,
  uitvoerder_id uuid not null references organisatie,
  modaliteit text not null default 'weg' check (modaliteit in ('weg', 'lucht', 'zee')),
  status text not null default 'concept' check (status in ('concept', 'gepland', 'toegewezen', 'onderweg', 'afgeleverd', 'geannuleerd')),
  rit_id uuid references rit,
  dock_id uuid references dock,
  aangemaakt_op timestamptz not null default now()
);
create unique index een_actieve_transportopdracht_per_zending on transportopdracht (zending_id) where status <> 'geannuleerd';

create table dock_afspraak (
  id uuid primary key default gen_random_uuid(),
  dock_id uuid not null references dock,
  periode tstzrange not null,
  transportopdracht_id uuid references transportopdracht,
  omschrijving text,
  status text not null default 'gepland' check (status in ('gepland', 'in_gebruik', 'afgerond', 'geannuleerd')),
  aangemaakt_door uuid references auth.users default auth.uid(),
  exclude using gist (dock_id with =, periode with &&) where (status in ('gepland', 'in_gebruik'))
);

create table document (
  id uuid primary key default gen_random_uuid(),
  soort text not null check (soort in ('pod', 'cmr', 'pakbon', 'factuur', 'overig')),
  verkooporder_id uuid references verkooporder,
  zending_id uuid references zending,
  transportopdracht_id uuid references transportopdracht,
  pad text not null,
  aangemaakt_door uuid references auth.users default auth.uid(),
  aangemaakt_op timestamptz not null default now()
);

-- ============================================================ scanners en printers
create table scannerpool (
  id uuid primary key default gen_random_uuid(),
  organisatie_id uuid not null references organisatie,
  vestiging_id uuid references vestiging,
  afdeling text not null,
  naam text not null,
  unique (organisatie_id, naam)
);

create table scanner (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references scannerpool,
  serienummer text not null unique,
  model text not null default 'MC2200',
  variant text,
  android_versie text,
  datawedge_versie text,
  status text not null default 'beschikbaar' check (status in ('beschikbaar', 'toegewezen', 'in_gebruik', 'buiten_gebruik', 'vermist')),
  verbinding text not null default 'nog_niet_getest' check (verbinding in ('nog_niet_verbonden', 'nog_niet_getest', 'getest')),
  testmodus boolean not null default false
);

create table scannertoewijzing (
  id uuid primary key default gen_random_uuid(),
  scanner_id uuid not null references scanner,
  gebruiker_id uuid references auth.users,
  dienst text,
  periode tstzrange not null default tstzrange(now(), null),
  toegewezen_door uuid not null references auth.users default auth.uid(),
  afgesloten_door uuid references auth.users,
  reden text,
  check (gebruiker_id is not null or dienst is not null),
  exclude using gist (scanner_id with =, periode with &&)
);
comment on table scannertoewijzing is 'Een scanner heeft hooguit een open toewijzing. Overdracht = oude periode afsluiten, nieuwe vastleggen.';

create table scannerpool_overdracht (
  id uuid primary key default gen_random_uuid(),
  scanner_id uuid not null references scanner,
  van_pool_id uuid not null references scannerpool,
  naar_pool_id uuid not null references scannerpool,
  reden text not null,
  status text not null default 'aangevraagd' check (status in ('aangevraagd', 'geaccepteerd', 'goedgekeurd', 'afgewezen')),
  aangevraagd_door uuid not null references auth.users default auth.uid(),
  geaccepteerd_door uuid references auth.users,
  goedgekeurd_door uuid references auth.users,
  aangemaakt_op timestamptz not null default now()
);

create table scan (
  id bigint generated always as identity primary key,
  scan_id text not null unique,
  scanner_id uuid references scanner,
  gebruiker_id uuid not null references auth.users,
  organisatie_id uuid not null references organisatie,
  afdeling text,
  taak_id uuid references magazijntaak,
  barcode text not null,
  symbologie text,
  ontleed jsonb,
  resultaat text,
  tijdstip timestamptz not null default now(),
  testmodus boolean not null default false
);
comment on column scan.scan_id is 'Uniek per scan, gemaakt op het apparaat. Een technische herhaling met dezelfde scan_id telt een keer; een nieuwe scan van hetzelfde artikel is een extra artikel.';

create table werkplek (
  id uuid primary key default gen_random_uuid(),
  magazijn_id uuid not null references magazijn,
  locatie_id uuid references locatie,
  code text not null,
  naam text not null,
  unique (magazijn_id, code)
);

create table printer (
  id uuid primary key default gen_random_uuid(),
  werkplek_id uuid not null references werkplek,
  model text not null default 'ZD421',
  variant text check (variant in ('d', 't', 'c')),
  dpi int check (dpi in (203, 300)),
  verbinding text,
  media text,
  status text not null default 'nog_niet_verbonden' check (status in ('nog_niet_verbonden', 'nog_niet_getest', 'getest', 'buiten_gebruik'))
);
comment on table printer is 'Variant, dpi, verbinding en media blijven leeg tot ze op het echte apparaat zijn vastgesteld.';

create table labelsjabloon (
  id uuid primary key default gen_random_uuid(),
  organisatie_id uuid references organisatie,
  soort text not null check (soort in ('product', 'locatie', 'doos', 'pallet', 'sscc', 'pick', 'transport', 'verzend')),
  naam text not null,
  breedte_mm numeric, hoogte_mm numeric, dpi int,
  taal text not null default 'nl',
  aantal int not null default 1,
  zpl text,
  versie int not null default 1,
  actief boolean not null default false
);
comment on column labelsjabloon.zpl is 'Vast sjabloon met plaatshouders, beheerd door de platformbeheerder. Gebruikers voeren geen eigen ZPL in.';

create table printopdracht (
  id uuid primary key default gen_random_uuid(),
  idempotentie_sleutel text not null unique,
  printer_id uuid not null references printer,
  sjabloon_id uuid not null references labelsjabloon,
  bron_soort text not null,
  bron_id uuid not null,
  aantal int not null default 1 check (aantal between 1 and 500),
  status text not null default 'wachtrij' check (status in ('wachtrij', 'verzonden', 'bevestigd', 'mislukt', 'onbekend')),
  bevestigd_op timestamptz,
  foutmelding text,
  aangemaakt_door uuid not null references auth.users default auth.uid(),
  aangemaakt_op timestamptz not null default now(),
  check (status <> 'bevestigd' or bevestigd_op is not null)
);

-- ============================================================ logboek
create table logboek (
  id bigint generated always as identity primary key,
  tijdstip timestamptz not null default now(),
  organisatie_id uuid,
  gebruiker_id uuid,
  apparaat_id uuid,
  actie text not null,
  tabel text,
  rij_id text,
  oud jsonb,
  nieuw jsonb,
  reden text,
  taak_id uuid,
  locatie_id uuid,
  order_id uuid
);
comment on table logboek is 'Alleen triggers en functies schrijven hierin; niemand kan regels wijzigen of verwijderen.';

create or replace function log_wijziging() returns trigger
language plpgsql security definer set search_path = manet, pg_temp as $$
declare rij jsonb; org uuid;
begin
  rij := to_jsonb(coalesce(new, old));
  org := coalesce((rij ->> 'organisatie_id')::uuid, (rij ->> 'eigenaar_id')::uuid, (rij ->> 'verkoper_id')::uuid,
                  case when rij ? 'magazijn_id' then magazijn_org((rij ->> 'magazijn_id')::uuid) end);
  insert into logboek (organisatie_id, gebruiker_id, actie, tabel, rij_id, oud, nieuw, reden, taak_id, locatie_id, order_id)
  values (org, auth.uid(), lower(tg_op), tg_table_name, coalesce(rij ->> 'id', rij ->> 'locatie_id'),
          case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end,
          rij ->> 'reden', nullif(rij ->> 'taak_id', '')::uuid, nullif(rij ->> 'locatie_id', '')::uuid,
          coalesce(nullif(rij ->> 'verkooporder_id', '')::uuid, nullif(rij ->> 'order_id', '')::uuid));
  return coalesce(new, old);
end $$;

do $$ declare t text; begin
  foreach t in array array['organisatie', 'lidmaatschap', 'rol_recht', 'locatie', 'dock', 'zone', 'product', 'product_barcode',
    'leverancier', 'inkoopprijs', 'verkoopprijs', 'verkooporder', 'magazijntaak', 'uitzondering', 'zending', 'transportopdracht',
    'dock_afspraak', 'scanner', 'scannertoewijzing', 'scannerpool_overdracht', 'printer', 'printopdracht', 'labelsjabloon'] loop
    execute format('create trigger %I after insert or update or delete on %I for each row execute function log_wijziging()', 'log_' || t, t);
  end loop;
end $$;

reset search_path;
