# MANET

Platform voor groothandel, magazijn (distributiecentrum Marokko) en transport: van winkelbestelling tot bewijs van aflevering (POD).
Een eigen app op een eigen adres: **http://localhost:3001**. Los van Vorth (besluit van de eigenaar, 15-12-2026).

## Starten op je Mac

Eenmalig:

```bash
git clone -b los-van-vorth https://github.com/Vorthias/manet.git ~/manet
cd ~/manet
npm install
```

(`-b los-van-vorth`: deze versie staat nog op die branch, niet op main.)

Elke keer:

```bash
cd ~/manet
npm run dev
```

Open daarna http://localhost:3001. Stoppen: Ctrl+C in het terminalvenster.
In VS Code: open de map `manet`, dan Terminal, Run Task, **MANET starten**.

De eerste keer vraagt MANET om het **eerste account**. Dat account wordt platformbeheerder en komt na het inloggen meteen in
het paarse **Portaal IT-eigenaar**: daar maak je organisaties, magazijnen, inlogaccounts en rollen. Dat eerste-accountscherm
verschijnt maar één keer.

## Portalen

Net als in de schermvoorbeelden heeft elke soort gebruiker een eigen portaal met een eigen kleur en menu:

| Portaal | Adres begint met | Kleur | Voor wie |
| --- | --- | --- | --- |
| IT-eigenaar | `/it/` | paars | alleen de platformbeheerder |
| Groothandel | `/groothandel/` | blauw | rollen bij een groothandel |
| Leverancier | `/leverancier/` | groen | rollen bij een leverancier |
| Transport & Logistiek | `/transport/` | oranje | rollen bij een vervoerder, ook chauffeurs |
| Winkel | `/winkel/` | roze | rollen bij een winkel |
| Magazijnportaal | `/magazijn/` | petrol | magazijnrollen (manager, teamleider, medewerker) |

- Wie één portaal heeft, komt daar meteen in. Wie er meer heeft, kiest op `/portalen` (**Kies je portaal**).
- Menu-onderdelen met **Later** staan in het ontwerp maar zijn nog niet gebouwd. Er staan geen verzonnen gegevens achter.
- Oude adressen zoals `/beheer` en `/plattegrond` sturen door naar het nieuwe adres.
- Het logo staat in `public/manet-logo.svg`; het tabblad-icoon (alleen de M) in `src/app/icon.svg`.
- De menu's staan in `src/werkruimte/lib/menu.ts`.

## Database

Zolang er geen eigen Supabase-project is, gebruikt MANET een **ingebouwde database**: een echte PostgreSQL (PGlite) die in de
MANET-server meedraait. Dezelfde migraties, rollen, rechten en row level security als straks in Supabase.

- Alles staat in de map `.lokale-database/` in de MANET-map: de gegevens, het geheim voor de inlogsleutels en opgeslagen bestanden
  (POD en productfoto's, maximaal 20 MB per bestand). Die map gaat nooit naar GitHub.
- Reservekopie: stop MANET (Ctrl+C) en kopieer de hele map `.lokale-database` naar een veilige plek.
- MANET is alleen bereikbaar op deze computer (127.0.0.1). Tablet en scanner via wifi komen later, met een beveiligde verbinding.
- Wachtwoorden worden alleen als hash bewaard (scrypt). Er wordt geen e-mail verstuurd.
- Later naar Supabase: vul `.env.local` in (zie `.env.example`) en zet de migraties in het nieuwe project. De schermen blijven gelijk.

## Waar wat staat

| Map | Inhoud |
| --- | --- |
| `src/werkruimte/` | De schermen: overzicht per rol, plattegrond, taken, scanner, orders, transport, producten, de IT-schermen (`schermen/beheer.tsx`). Plus `app.tsx` (inloggen, portalen, zijbalk, Mijn account) en `lib/menu.ts` (portalen en menu's). |
| `src/lokaal/` | De ingebouwde database en de kleine server ervoor (inloggen, functies, bestanden). Met tests. |
| `src/app/` | De Next.js-buitenkant: één pagina voor alle adressen, en `/lokaal` voor de database. |
| `supabase/migrations/` | Database: tabellen, rollen en rechten, functies, row level security. Alles in het schema `manet`. |
| `data/plattegrond.json` | De plattegrond van het DC (zones, gangen, 18 docks, banen, yard), gelijk aan de goedgekeurde tekening. |
| `tests/stroom_test.sql` | Ketentest van de hele orderstroom en de rechten (78 controles), fictieve gegevens. |
| `tools/` | Hulpscripts: rollen, plattegrond, de ketentest tegen de ingebouwde database. |
| `src/server/`, `src/werkruimte/menu-uit-vorth.tsx.txt`, `tests/lokaal/` | Oud, uit de tijd in Vorth. Wordt niet gebruikt. |

## Controleren

```bash
npm run controleer   # typen, lint, codetests en de ketentest
```

## Wat getest is en wat niet (15-12-2026)

Getest in de cloud: 54 codetests (waaronder de ingebouwde database: eerste account, inloggen, rechten per organisatie,
wachtwoord, bestanden, alleen localhost, rollen en rechten alleen voor de platformbeheerder; en de portalen en menu's),
de ketentest tegen de ingebouwde database (78 controles, 0 fout), en een rondgang in Chromium met fictieve gegevens:
eerste account, meteen in Portaal IT-eigenaar, organisaties, magazijn en plattegrond, inlogaccounts en rollen, Kies je portaal,
Groothandel, Magazijnportaal, oude adressen, tablet (820 px), een MC2200-formaat (360 x 640) en een chauffeur op een telefoon.

Niet getest: op jouw Mac zelf, Zebra MC2200 en DataWedge op het echte toestel, ZD421-printer, wifi in het DC, Outlook, Supabase.
Vorth: er gaat niets naar Vorth (nog niet ingericht).
