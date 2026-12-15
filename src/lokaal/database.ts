// Wat dit doet: de ingebouwde database van MANET, zolang er geen eigen Supabase-project is.
// Het is een echte PostgreSQL (PGlite) die in de MANET-server meedraait en alles bewaart in de map
// .lokale-database/ in de MANET-map op je Mac. Dezelfde migraties, rollen, rechten en row level security
// als straks in Supabase: alleen de login is hier een eenvoudige eigen versie (zie server.ts).
//
// Eén verbinding, dus alles loopt hier na elkaar (één rij). Zo kan het ene verzoek nooit de rol of de
// gebruiker van een ander verzoek overnemen.

import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { BASIS_SQL } from "./basis-sql";

export type Tx = Transaction;

export type Lokaal = {
  db: PGlite;
  /** Geheim voor de toegangssleutels. Staat in .lokale-database/geheim, niet in de code. */
  geheim: string;
  /** Map met opgeslagen bestanden (POD en productfoto's), of null bij een database in het geheugen. */
  opslagMap: string | null;
  rij: Promise<unknown>;
};

export type OpenOpties = {
  /** Map voor de gegevens. null: alleen in het geheugen (voor tests). */
  map: string | null;
  /** Map met de migraties. Standaard supabase/migrations in de MANET-map. */
  migraties?: string;
};

export function standaardMap(): string {
  return process.env.MANET_DATABASE_MAP?.trim() || path.join(process.cwd(), ".lokale-database");
}

function leesOfMaakGeheim(map: string | null): string {
  if (!map) return randomBytes(48).toString("base64url");
  const bestand = path.join(map, "geheim");
  if (fs.existsSync(bestand)) return fs.readFileSync(bestand, "utf8").trim();
  const geheim = randomBytes(48).toString("base64url");
  fs.writeFileSync(bestand, geheim + "\n", { mode: 0o600 });
  return geheim;
}

/** Voert de migraties uit die nog niet in deze database staan, elk in een eigen transactie. */
async function migreer(db: PGlite, map: string): Promise<string[]> {
  await db.exec(BASIS_SQL);
  const gedaan = new Set((await db.query<{ bestand: string }>("select bestand from lokaal.migratie")).rows.map((r) => r.bestand));
  const bestanden = fs.readdirSync(map).filter((f) => f.endsWith(".sql")).sort();
  const nieuw: string[] = [];
  for (const bestand of bestanden) {
    if (gedaan.has(bestand)) continue;
    const sql = fs.readFileSync(path.join(map, bestand), "utf8");
    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.exec("reset search_path");
      await tx.query("insert into lokaal.migratie (bestand) values ($1)", [bestand]);
      await tx.query("insert into manet.migratie (versie) values ($1) on conflict do nothing", [bestand.replace(/\.sql$/, "")]);
    });
    nieuw.push(bestand);
  }
  return nieuw;
}

export async function openLokaal(opties: OpenOpties): Promise<Lokaal> {
  const { map } = opties;
  if (map) fs.mkdirSync(map, { recursive: true, mode: 0o700 });
  const db = await PGlite.create({ dataDir: map ? path.join(map, "pg") : undefined, extensions: { btree_gist } });
  const nieuw = await migreer(db, opties.migraties ?? path.join(process.cwd(), "supabase", "migrations"));
  if (nieuw.length) console.log(`MANET lokale database: ${nieuw.length} migratie(s) uitgevoerd.`);
  const opslagMap = map ? path.join(map, "opslag") : null;
  return { db, geheim: leesOfMaakGeheim(map), opslagMap, rij: Promise.resolve() };
}

// Eén database per server, ook als Next.js tijdens het ontwikkelen code opnieuw laadt.
const SLEUTEL = Symbol.for("manet.lokale-database");
type Houder = { [SLEUTEL]?: Promise<Lokaal> };

export function lokaal(): Promise<Lokaal> {
  const g = globalThis as Houder;
  g[SLEUTEL] ??= openLokaal({ map: standaardMap() }).catch((e) => {
    delete g[SLEUTEL];
    throw e;
  });
  return g[SLEUTEL];
}

/** Zet werk achter in de rij: nooit twee dingen tegelijk op de ene verbinding. */
export function inRij<T>(l: Lokaal, werk: () => Promise<T>): Promise<T> {
  const volgende = l.rij.then(werk, werk);
  l.rij = volgende.catch(() => undefined);
  return volgende;
}

/** Werk als ingelogde gebruiker: rol authenticated en auth.uid() = deze gebruiker. Row level security geldt. */
export function alsGebruiker<T>(l: Lokaal, gebruikerId: string, werk: (tx: Tx) => Promise<T>): Promise<T> {
  return inRij(l, () =>
    l.db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: gebruikerId, role: "authenticated" })]);
      return werk(tx);
    }),
  );
}

/** Werk van de server zelf (inloggen, accounts), zonder row level security. Alleen voor de code in deze map. */
export function alsServer<T>(l: Lokaal, werk: (tx: Tx) => Promise<T>): Promise<T> {
  return inRij(l, () => l.db.transaction(werk));
}
