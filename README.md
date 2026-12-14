# MANET

Platform voor groothandel, magazijn (distributiecentrum Marokko) en transport: van winkelbestelling tot bewijs van aflevering (POD).

## Waar wat staat

| Map | Inhoud |
| --- | --- |
| `supabase/migrations/` | Database: tabellen, rollen en rechten, functies, row level security. Alles in het schema `manet`. |
| Vorth `src/manet/` | **De schermen staan sinds 14-12-2026 in het Vorth-portaal**, onder `/manet` (Next.js). Inloggen en navigatie via Vorth. Desktop, tablet en Zebra MC2200. Die code staat in de Vorth-repo, niet hier. |
| `app/` | De eerste, losse versie van de schermen (Vite). Alleen nog als proef; nieuwe wijzigingen gaan naar Vorth `src/manet/`. |
| `data/plattegrond.json` | De plattegrond van het DC (zones, gangen, 18 docks, banen, yard), gelijk aan de goedgekeurde tekening. |
| `tests/stroom_test.sql` | Ketentest van de hele orderstroom en de rechten, tegen een lege database. |
| `tests/lokaal/` | Alleen voor lokaal testen: testmodus-vulling met fictieve gegevens, een kleine nabootsing van Supabase en de rondgang per rol in de browser (`vorth_schermen.mjs` voor MANET in Vorth, `schermen.mjs` voor de losse proef). |
| `tools/` | Hulpscripts: rollen genereren, plattegrond exporteren, migraties bundelen voor de database. |

## Database

MANET draait in het Supabase-project **vorth**, in een eigen schema `manet`. De tabellen van Vorth (schema `public`) worden niet aangeraakt.
De migraties staan niet in de migratielijst van Vorth; welke MANET-versies erin staan, staat in `manet.migratie`.

Eenmalig in Supabase: **Project Settings, Data API, Exposed schemas**: voeg `manet` toe. Zonder dat bereikt de app het schema niet.

Opslag: buckets `manet-pod` (bewijs van aflevering) en `manet-productfoto`. Nog niet getest tegen het echte project.

## Schermen

De schermen draaien in Vorth: start Vorth (`npm run dev` in de Vorth-repo) en open `/manet`. Vorth leest
`NEXT_PUBLIC_SUPABASE_URL` en `NEXT_PUBLIC_SUPABASE_ANON_KEY` uit zijn eigen `.env.local`; MANET gebruikt die ook.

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

## Wat getest is en wat niet

Getest op een lokale Postgres 16 met dezelfde migraties: de ketentest (`tests/stroom_test.sql`, 78 controles) en een rondgang per rol
in Chromium door Vorth heen (`tests/lokaal/vorth_schermen.mjs`, 29 controles: desktop, tablet 820 px breed en een MC2200-formaat 360 x 640).
Op het echte Supabase-project: de migraties staan erin (zie `manet.migratie`) en de rechten zijn met SQL gecontroleerd.
Niet getest: Zebra MC2200 en DataWedge op het echte toestel, ZD421-printer, wifi in het DC, Supabase Storage met echte bestanden,
en de schermen tegen het echte Supabase-project (dat kan pas als `manet` bij Exposed schemas staat).
