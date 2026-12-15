# MANET

> **Stand 15-12-2026, gepauzeerd.** De eigenaar besloot MANET helemaal los van Vorth te maken: een eigen app op een eigen
> localhost (3001) en straks een eigen Supabase-database, net als Autoservice Aker. Op deze branch (`los-van-vorth`) staat het begin:
> de schermen zijn uit Vorth hierheen gehaald (`src/werkruimte/`), met een eigen `package.json` (Next.js 15.5, poort 3001).
> De app is nog niet af en bouwt nog niet: inlogscherm, menu, verbinding met de eigen database en de koppeling naar Vorth
> (`src/server/vorth-accounts.ts`) moeten nog. Een eigen Supabase-project kon nog niet: de gratis limiet van 2 projecten is vol.
> In Vorth zelf staat MANET niet meer (code, tabellen en product weg). De tekst hieronder beschrijft nog de oude opzet in Vorth.

Platform voor groothandel, magazijn (distributiecentrum Marokko) en transport: van winkelbestelling tot bewijs van aflevering (POD).

## Waar wat staat

| Map | Inhoud |
| --- | --- |
| `supabase/migrations/` | Database: tabellen, rollen en rechten, functies, row level security. Alles in het schema `manet`. |
| `supabase/functions/manet-accounts/` | Functie in Supabase: geeft de server van MANET de lijst accounts voor Vorth (zie Accounts). |
| Vorth `src/manet/` | **De schermen** (Next.js), in de map van Vorth maar met een eigen localhost: http://localhost:3001 (`npm run dev:manet`). Inloggen met het Vorth-account. Desktop, tablet en Zebra MC2200. In Vorth zelf staat MANET alleen bij Producten (15-12-2026). Eigen VS Code-venster: `manet.code-workspace` in de map van Vorth. |
| `app/` | De eerste, losse versie van de schermen (Vite). Alleen nog als proef; nieuwe wijzigingen gaan naar Vorth `src/manet/`. |
| `data/plattegrond.json` | De plattegrond van het DC (zones, gangen, 18 docks, banen, yard), gelijk aan de goedgekeurde tekening. |
| `tests/stroom_test.sql` | Ketentest van de hele orderstroom en de rechten, tegen een lege database. |
| `tests/vorth_accounts_test.sql` | Test van `manet.accounts_voor_vorth`: sleutelcontrole, rechten, testmodus blijft buiten Vorth. |
| `tests/lokaal/` | Alleen voor lokaal testen: testmodus-vulling met fictieve gegevens, een kleine nabootsing van Supabase en de rondgang per rol in de browser (`vorth_schermen.mjs` voor MANET in Vorth, `schermen.mjs` voor de losse proef). |
| `tools/` | Hulpscripts: rollen genereren, plattegrond exporteren, migraties bundelen voor de database. |

## Database

MANET draait in het Supabase-project **vorth**, in een eigen schema `manet`. De tabellen van Vorth (schema `public`) worden niet aangeraakt.
Eén uitzondering, alleen lezen: `manet.accounts_voor_vorth` controleert de Vorth-sleutel tegen `public.product_api_key` (product `manet`).
De migraties staan niet in de migratielijst van Vorth; welke MANET-versies erin staan, staat in `manet.migratie`.

Eenmalig in Supabase: **Project Settings, Data API, Exposed schemas**: voeg `manet` toe. Zonder dat bereikt de app het schema niet.

Opslag: buckets `manet-pod` (bewijs van aflevering) en `manet-productfoto`. Nog niet getest tegen het echte project.

## Schermen

De schermen draaien op hun eigen localhost: `npm run dev:manet` in de map van Vorth, dan http://localhost:3001.
Of open `manet.code-workspace` in VS Code en kies de taak "MANET: eigen server". MANET leest
`NEXT_PUBLIC_SUPABASE_URL` en `NEXT_PUBLIC_SUPABASE_ANON_KEY` uit de `.env.local` van Vorth.

De losse proefversie starten (alleen nog voor vergelijken):

```bash
cd app
cp .env.example .env.local   # vul VITE_SUPABASE_URL en VITE_SUPABASE_PUBLISHABLE_KEY in (nooit de service-role-sleutel)
npm install
npm run dev
```

Zonder `.env.local` toont de app "Nog niet verbonden".

## Accounts

Accounts deelt MANET met Vorth (dezelfde Supabase-login). Alleen de platformbeheerder maakt accounts aan (in Supabase, Authentication) en geeft ze in MANET een rol bij een organisatie. Uitnodigen via Outlook is nog niet gekoppeld.

Accounts naar Vorth (15-12-2026), net als bij Autoservice Aker: de server van MANET haalt elk kwartier met de Vorth-sleutel
(`VORTH_ACCOUNTS_KEY`) de lijst op bij de functie `manet-accounts` en stuurt die naar `product-accounts` van Vorth. Aanzetten en
wat er meegaat: `docs/accounts-koppeling.md` in de Vorth-repo. Organisaties in testmodus gaan nooit mee.

## Wat getest is en wat niet

Getest op een lokale Postgres 16 met dezelfde migraties: de ketentest (`tests/stroom_test.sql`, 78 controles) en een rondgang per rol
in Chromium door Vorth heen (`tests/lokaal/vorth_schermen.mjs`, 29 controles: desktop, tablet 820 px breed en een MC2200-formaat 360 x 640).
Op het echte Supabase-project: de migraties staan erin (zie `manet.migratie`) en de rechten zijn met SQL gecontroleerd.
Niet getest: Zebra MC2200 en DataWedge op het echte toestel, ZD421-printer, wifi in het DC, Supabase Storage met echte bestanden,
en de schermen tegen het echte Supabase-project (dat kan pas als `manet` bij Exposed schemas staat).
