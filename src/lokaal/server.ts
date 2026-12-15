// Wat dit doet: de server-kant van MANET met de ingebouwde database. De app praat met deze server op precies
// dezelfde manier als straks met Supabase (inloggen, functies aanroepen, bestanden opslaan), alleen op het adres
// /lokaal van MANET zelf. Zo hoeven de schermen niets te weten van waar de database staat.
//
// Wat hier gebeurt:
//   auth/v1/token, auth/v1/user, auth/v1/logout   inloggen, wie ben ik, uitloggen
//   rest/v1/rpc/<functie>                          een functie uit het schema manet, als de ingelogde gebruiker
//   rest/v1/product_foto                           een foto aan een product koppelen (row level security geldt)
//   storage/v1/object/<map>/<pad>                  POD-bestand of productfoto opslaan, met dezelfde regels als in Supabase
//   eerste-account                                 alleen zolang er nog geen enkel account is: het eerste account wordt platformbeheerder
//   account                                        de platformbeheerder maakt een inlogaccount of zet een nieuw wachtwoord
//   wachtwoord                                     je eigen wachtwoord wijzigen
//
// Veiligheid: alleen verzoeken van deze computer (localhost) en van MANET zelf. Wachtwoorden alleen als scrypt-hash,
// sleutels om ingelogd te blijven alleen als sha256. Geen sleutels of wachtwoorden in de code.

import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { alsGebruiker, alsServer, lokaal, type Lokaal, type Tx } from "./database";
import {
  TOEGANG_SECONDEN, VERVERS_DAGEN, emailFout, hashWachtwoord, leesToegang, maakToegang, naamFout,
  nieuweVerversSleutel, vingerafdruk, wachtwoordFout, wachtwoordKlopt, type Claims,
} from "./tokens";
import { FUNCTIE_SQL, NAAM, RpcFout, leesFunctie, maakAanroep, statusVoor, type FunctieInfo, type FunctieRij } from "./rpc";

const MAX_BESTAND = 20 * 1024 * 1024; // 20 MB per bestand (POD of foto)
const MAX_JSON = 2 * 1024 * 1024; // 2 MB voor gewone verzoeken (een plattegrond kan groot zijn)

const VASTE_KOPPEN = { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };

function antwoord(status: number, data?: unknown): Response {
  if (data === undefined) return new Response(null, { status, headers: VASTE_KOPPEN });
  return new Response(JSON.stringify(data), { status, headers: { ...VASTE_KOPPEN, "content-type": "application/json; charset=utf-8" } });
}

/** Fout in de vorm die supabase-js bij inloggen verwacht (msg wordt de melding). */
function authFout(status: number, code: string, melding: string): Response {
  return antwoord(status, { code: status, error_code: code, msg: melding });
}

class Weigering extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// ------------------------------------------------------------ alleen deze computer, alleen MANET zelf

function toegestaneHosts(): Set<string> {
  const extra = (process.env.MANET_TOEGESTANE_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  return new Set(["localhost", "127.0.0.1", "[::1]", ...extra]);
}

function hostnaam(host: string): string {
  const h = host.trim().toLowerCase();
  if (h.startsWith("[")) return h.slice(0, h.indexOf("]") + 1);
  return h.split(":")[0] ?? "";
}

/** Weigert verzoeken die niet via localhost binnenkomen (tegen DNS-rebinding) en verzoeken van andere websites. */
export function controleerHerkomst(req: Request): void {
  const host = req.headers.get("host") ?? new URL(req.url).host;
  if (!toegestaneHosts().has(hostnaam(host))) throw new Weigering(403, "MANET is alleen bereikbaar via localhost op deze computer.");
  const origin = req.headers.get("origin");
  if (origin && origin !== "null") {
    let o: URL;
    try { o = new URL(origin); } catch { throw new Weigering(403, "Verzoek van een onbekende herkomst."); }
    if (o.host.toLowerCase() !== host.trim().toLowerCase()) throw new Weigering(403, "Verzoeken van andere websites worden geweigerd.");
  }
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") throw new Weigering(403, "Verzoeken van andere websites worden geweigerd.");
}

async function leesJson(req: Request): Promise<unknown> {
  const soort = req.headers.get("content-type") ?? "";
  if (!soort.toLowerCase().startsWith("application/json")) throw new Weigering(415, "Stuur dit verzoek als JSON.");
  const tekst = await req.text();
  if (tekst.length > MAX_JSON) throw new Weigering(413, "Dit verzoek is te groot.");
  if (!tekst.trim()) return {};
  try { return JSON.parse(tekst) as unknown; } catch { throw new Weigering(400, "Dit verzoek is geen geldige JSON."); }
}

function veld(data: unknown, naam: string): unknown {
  return data && typeof data === "object" ? (data as Record<string, unknown>)[naam] : undefined;
}

function bearer(req: Request, l: Lokaal): Claims | null {
  const kop = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(kop);
  return leesToegang(l.geheim, m?.[1]?.trim());
}

// ------------------------------------------------------------ te veel pogingen

const pogingen = new Map<string, { aantal: number; tot: number }>();
const MAX_POGINGEN = 10;
const WACHT_MS = 15 * 60 * 1000;

function geblokkeerd(sleutel: string): boolean {
  const p = pogingen.get(sleutel);
  if (!p) return false;
  if (p.tot < Date.now()) { pogingen.delete(sleutel); return false; }
  return p.aantal >= MAX_POGINGEN;
}
function mislukt(sleutel: string) {
  const p = pogingen.get(sleutel);
  if (!p || p.tot < Date.now()) pogingen.set(sleutel, { aantal: 1, tot: Date.now() + WACHT_MS });
  else p.aantal += 1;
}
function gelukt(sleutel: string) { pogingen.delete(sleutel); }

// ------------------------------------------------------------ accounts en sessies

type GebruikerRij = { id: string; email: string; created_at: string | Date; last_sign_in_at: string | Date | null };

const iso = (d: string | Date | null) => (d === null ? null : new Date(d).toISOString());

function gebruikerJson(u: GebruikerRij) {
  return {
    id: u.id, aud: "authenticated", role: "authenticated", email: u.email,
    email_confirmed_at: iso(u.created_at), confirmed_at: iso(u.created_at), last_sign_in_at: iso(u.last_sign_in_at),
    app_metadata: { provider: "email", providers: ["email"] }, user_metadata: {}, identities: [],
    created_at: iso(u.created_at), updated_at: iso(u.last_sign_in_at ?? u.created_at), is_anonymous: false,
  };
}

/** Maakt een nieuwe sessie (toegang van een uur, verversen 30 dagen). Binnen een transactie van de server. */
async function nieuweSessie(tx: Tx, l: Lokaal, gebruikerId: string) {
  const r = await tx.query<GebruikerRij>(
    "update auth.users set last_sign_in_at = now() where id = $1 returning id, email, created_at, last_sign_in_at", [gebruikerId]);
  const u = r.rows[0];
  if (!u) throw new Weigering(400, "Dit account bestaat niet meer.");
  const ververs = nieuweVerversSleutel();
  await tx.query(
    `insert into lokaal.ververssleutel (sleutel_hash, gebruiker_id, verloopt_op) values ($1, $2, now() + make_interval(days => $3))`,
    [vingerafdruk(ververs), u.id, VERVERS_DAGEN]);
  // Oude, verlopen sleutels opruimen.
  await tx.query("delete from lokaal.ververssleutel where verloopt_op < now() - interval '1 day'");
  const nu = Math.floor(Date.now() / 1000);
  return {
    access_token: maakToegang(l.geheim, { id: u.id, email: u.email }, nu),
    token_type: "bearer", expires_in: TOEGANG_SECONDEN, expires_at: nu + TOEGANG_SECONDEN,
    refresh_token: ververs, user: gebruikerJson(u),
  };
}

// Een vaste hash om de tijd gelijk te houden als een e-mailadres niet bestaat (zo verraadt de server niet welke adressen er zijn).
let nepHash: Promise<string> | null = null;

async function inloggen(req: Request, l: Lokaal): Promise<Response> {
  const data = await leesJson(req);
  const email = String(veld(data, "email") ?? "").trim().toLowerCase();
  const wachtwoord = String(veld(data, "password") ?? "");
  const sleutel = `inloggen:${email}`;
  if (geblokkeerd(sleutel)) return authFout(429, "over_request_rate_limit", "Te veel pogingen. Wacht een kwartier en probeer het opnieuw.");
  const r = await alsServer(l, (tx) => tx.query<{ id: string; hash: string }>(
    "select u.id, w.hash from auth.users u join lokaal.wachtwoord w on w.gebruiker_id = u.id where lower(u.email) = $1", [email]));
  const rij = r.rows[0];
  nepHash ??= hashWachtwoord("geen-account-" + randomUUID());
  const klopt = await wachtwoordKlopt(wachtwoord, rij?.hash ?? (await nepHash));
  if (!rij || !klopt) {
    mislukt(sleutel);
    return authFout(400, "invalid_credentials", "E-mailadres of wachtwoord klopt niet.");
  }
  gelukt(sleutel);
  return antwoord(200, await alsServer(l, (tx) => nieuweSessie(tx, l, rij.id)));
}

async function verversen(req: Request, l: Lokaal): Promise<Response> {
  const data = await leesJson(req);
  const sleutel = String(veld(data, "refresh_token") ?? "");
  if (!/^[a-f0-9]{64}$/.test(sleutel)) return authFout(400, "refresh_token_not_found", "Je sessie is verlopen. Log opnieuw in.");
  const sessie = await alsServer(l, async (tx) => {
    // Een sleutel werkt één keer. Binnen 10 seconden mag hij nog een keer (twee tabbladen tegelijk).
    const r = await tx.query<{ gebruiker_id: string }>(
      `update lokaal.ververssleutel set ingetrokken_op = coalesce(ingetrokken_op, now())
        where sleutel_hash = $1 and verloopt_op > now() and (ingetrokken_op is null or ingetrokken_op > now() - interval '10 seconds')
        returning gebruiker_id`, [vingerafdruk(sleutel)]);
    const g = r.rows[0];
    return g ? nieuweSessie(tx, l, g.gebruiker_id) : null;
  });
  if (!sessie) return authFout(400, "refresh_token_not_found", "Je sessie is verlopen. Log opnieuw in.");
  return antwoord(200, sessie);
}

async function wieBenIk(req: Request, l: Lokaal): Promise<Response> {
  const c = bearer(req, l);
  if (!c) return authFout(401, "bad_jwt", "Je bent niet (meer) ingelogd.");
  const r = await alsServer(l, (tx) => tx.query<GebruikerRij>("select id, email, created_at, last_sign_in_at from auth.users where id = $1", [c.sub]));
  const u = r.rows[0];
  if (!u) return authFout(403, "user_not_found", "Dit account bestaat niet meer.");
  return antwoord(200, gebruikerJson(u));
}

async function uitloggen(req: Request, l: Lokaal): Promise<Response> {
  const c = bearer(req, l);
  if (c) {
    await alsServer(l, (tx) => tx.query(
      "update lokaal.ververssleutel set ingetrokken_op = now() where gebruiker_id = $1 and ingetrokken_op is null", [c.sub]));
  }
  return antwoord(204);
}

type NieuwAccount = { email: string; naam: string; wachtwoord: string };

function leesNieuwAccount(data: unknown, metWachtwoord = true): NieuwAccount {
  const email = String(veld(data, "email") ?? "").trim().toLowerCase();
  const naam = String(veld(data, "naam") ?? "").trim();
  const wachtwoord = String(veld(data, "wachtwoord") ?? "");
  const fout = emailFout(email) ?? naamFout(naam) ?? (metWachtwoord ? wachtwoordFout(wachtwoord) : null);
  if (fout) throw new Weigering(400, fout);
  return { email, naam, wachtwoord };
}

async function log(tx: Tx, actie: string, door: string | null, rij: string) {
  await tx.query("insert into manet.logboek (gebruiker_id, actie, tabel, rij_id) values ($1, $2, 'auth.users', $3)", [door, actie, rij]);
}

async function maakGebruiker(tx: Tx, a: NieuwAccount, hash: string): Promise<string> {
  const r = await tx.query<{ id: string }>("insert into auth.users (email) values ($1) returning id", [a.email]);
  const id = r.rows[0]?.id;
  if (!id) throw new Error("Account niet aangemaakt.");
  await tx.query("insert into lokaal.wachtwoord (gebruiker_id, hash) values ($1, $2)", [id, hash]);
  await tx.query("insert into manet.profiel (gebruiker_id, weergavenaam) values ($1, $2)", [id, a.naam]);
  return id;
}

async function eersteAccount(req: Request, l: Lokaal): Promise<Response> {
  if (req.method === "GET") {
    const r = await alsServer(l, (tx) => tx.query<{ n: number }>("select count(*)::int as n from auth.users"));
    return antwoord(200, { nodig: (r.rows[0]?.n ?? 0) === 0 });
  }
  if (req.method !== "POST") return antwoord(405, { message: "Niet toegestaan." });
  const a = leesNieuwAccount(await leesJson(req));
  const hash = await hashWachtwoord(a.wachtwoord);
  const sessie = await alsServer(l, async (tx) => {
    const r = await tx.query<{ n: number }>("select count(*)::int as n from auth.users");
    if ((r.rows[0]?.n ?? 0) > 0) throw new Weigering(409, "Er is al een account. Log in, of vraag de platformbeheerder om een account.");
    const id = await maakGebruiker(tx, a, hash);
    await tx.query("insert into manet.platformbeheerder (gebruiker_id) values ($1)", [id]);
    await log(tx, "eerste_account_platformbeheerder", id, id);
    return nieuweSessie(tx, l, id);
  });
  return antwoord(200, sessie);
}

async function accountBeheer(req: Request, l: Lokaal): Promise<Response> {
  if (req.method !== "POST") return antwoord(405, { message: "Niet toegestaan." });
  const c = bearer(req, l);
  if (!c) return antwoord(401, { message: "Je bent niet (meer) ingelogd." });
  const data = await leesJson(req);
  const soort = veld(data, "soort") === "wachtwoord" ? "wachtwoord" : "nieuw";
  const a = leesNieuwAccount(data);
  const hash = await hashWachtwoord(a.wachtwoord);
  const id = await alsServer(l, async (tx) => {
    const b = await tx.query("select 1 from manet.platformbeheerder where gebruiker_id = $1", [c.sub]);
    if (!b.rows.length) throw new Weigering(403, "Alleen de platformbeheerder maakt inlogaccounts.");
    const bestaand = await tx.query<{ id: string }>("select id from auth.users where lower(email) = $1", [a.email]);
    const oud = bestaand.rows[0]?.id;
    if (soort === "nieuw") {
      if (oud) throw new Weigering(409, "Dit e-mailadres heeft al een inlogaccount. Kies \"Nieuw wachtwoord\" als dat nodig is.");
      const nieuw = await maakGebruiker(tx, a, hash);
      await log(tx, "inlogaccount_aangemaakt", c.sub, nieuw);
      return nieuw;
    }
    if (!oud) throw new Weigering(404, "Geen inlogaccount met dit e-mailadres.");
    await tx.query(
      `insert into lokaal.wachtwoord (gebruiker_id, hash) values ($1, $2)
       on conflict (gebruiker_id) do update set hash = excluded.hash, gewijzigd_op = now()`, [oud, hash]);
    await tx.query("update lokaal.ververssleutel set ingetrokken_op = now() where gebruiker_id = $1 and ingetrokken_op is null", [oud]);
    await log(tx, "wachtwoord_opnieuw_ingesteld", c.sub, oud);
    return oud;
  });
  return antwoord(200, { id });
}

async function eigenWachtwoord(req: Request, l: Lokaal): Promise<Response> {
  if (req.method !== "POST") return antwoord(405, { message: "Niet toegestaan." });
  const c = bearer(req, l);
  if (!c) return antwoord(401, { message: "Je bent niet (meer) ingelogd." });
  const sleutel = `wachtwoord:${c.sub}`;
  if (geblokkeerd(sleutel)) return antwoord(429, { message: "Te veel pogingen. Wacht een kwartier en probeer het opnieuw." });
  const data = await leesJson(req);
  const huidig = String(veld(data, "huidig") ?? "");
  const nieuw = String(veld(data, "nieuw") ?? "");
  const fout = wachtwoordFout(nieuw);
  if (fout) return antwoord(400, { message: fout });
  const r = await alsServer(l, (tx) => tx.query<{ hash: string }>("select hash from lokaal.wachtwoord where gebruiker_id = $1", [c.sub]));
  if (!r.rows[0] || !(await wachtwoordKlopt(huidig, r.rows[0].hash))) {
    mislukt(sleutel);
    return antwoord(400, { message: "Je huidige wachtwoord klopt niet." });
  }
  gelukt(sleutel);
  const hash = await hashWachtwoord(nieuw);
  const sessie = await alsServer(l, async (tx) => {
    await tx.query("update lokaal.wachtwoord set hash = $2, gewijzigd_op = now() where gebruiker_id = $1", [c.sub, hash]);
    await tx.query("update lokaal.ververssleutel set ingetrokken_op = now() where gebruiker_id = $1 and ingetrokken_op is null", [c.sub]);
    await log(tx, "eigen_wachtwoord_gewijzigd", c.sub, c.sub);
    return nieuweSessie(tx, l, c.sub);
  });
  return antwoord(200, sessie);
}

// ------------------------------------------------------------ functies uit het schema manet

const functies = new WeakMap<Lokaal, Map<string, FunctieInfo | null>>();

async function functieInfo(l: Lokaal, naam: string): Promise<FunctieInfo | null> {
  let cache = functies.get(l);
  if (!cache) { cache = new Map(); functies.set(l, cache); }
  if (!cache.has(naam)) {
    const r = await alsServer(l, (tx) => tx.query<FunctieRij>(FUNCTIE_SQL, [naam]));
    // Meer dan één functie met dezelfde naam (overloading) gebruikt MANET niet; dan liever niets dan de verkeerde.
    cache.set(naam, r.rows.length === 1 && r.rows[0] ? leesFunctie(r.rows[0]) : null);
  }
  return cache.get(naam) ?? null;
}

function controleerSchema(req: Request) {
  const schema = req.headers.get("content-profile") ?? req.headers.get("accept-profile");
  if (schema && schema !== "manet") throw new RpcFout(406, "PGRST106", "Alleen het schema manet is beschikbaar.");
}

type PgFout = { code?: string; message?: string; detail?: string; hint?: string };

function databaseFout(e: unknown): Response {
  if (e instanceof RpcFout) return antwoord(e.status, { code: e.code, message: e.message, details: null, hint: null });
  if (e instanceof Weigering) throw e;
  const f = e as PgFout;
  if (typeof f?.code === "string" && typeof f.message === "string") {
    return antwoord(statusVoor(f.code), { code: f.code, message: f.message, details: f.detail ?? null, hint: f.hint ?? null });
  }
  throw e;
}

async function rpc(req: Request, l: Lokaal, naam: string): Promise<Response> {
  if (req.method !== "POST") return antwoord(405, { code: "PGRST117", message: "Gebruik POST.", details: null, hint: null });
  const c = bearer(req, l);
  if (!c) return antwoord(401, { code: "PGRST301", message: "Je bent niet (meer) ingelogd.", details: null, hint: null });
  try {
    controleerSchema(req);
    if (!NAAM.test(naam)) throw new RpcFout(404, "PGRST202", "Deze functie bestaat niet in MANET.");
    const info = await functieInfo(l, naam);
    if (!info) throw new RpcFout(404, "PGRST202", `De functie ${naam} bestaat niet in MANET.`);
    const aanroep = maakAanroep(info, await leesJson(req));
    const r = await alsGebruiker(l, c.sub, (tx) => tx.query<{ r: unknown }>(aanroep.sql, aanroep.waarden));
    if (aanroep.void) return antwoord(204);
    return antwoord(200, r.rows[0]?.r ?? null);
  } catch (e) {
    return databaseFout(e);
  }
}

async function productFoto(req: Request, l: Lokaal): Promise<Response> {
  if (req.method !== "POST") return antwoord(405, { code: "PGRST117", message: "Alleen toevoegen kan hier.", details: null, hint: null });
  const c = bearer(req, l);
  if (!c) return antwoord(401, { code: "PGRST301", message: "Je bent niet (meer) ingelogd.", details: null, hint: null });
  try {
    controleerSchema(req);
    const data = await leesJson(req);
    const rijen = (Array.isArray(data) ? data : [data]) as unknown[];
    if (!rijen.length || rijen.length > 50) throw new RpcFout(400, "PGRST102", "Geef één tot vijftig foto's tegelijk.");
    const goed = rijen.map((rij) => {
      const productId = String(veld(rij, "product_id") ?? "");
      const pad = String(veld(rij, "pad") ?? "");
      const volgorde = Number(veld(rij, "volgorde") ?? 0);
      if (!/^[0-9a-f-]{36}$/i.test(productId) || !pad || pad.length > 500 || !Number.isInteger(volgorde)) {
        throw new RpcFout(400, "PGRST102", "Product, pad of volgorde ontbreekt of is ongeldig.");
      }
      return [productId, pad, volgorde] as const;
    });
    await alsGebruiker(l, c.sub, async (tx) => {
      for (const [productId, pad, volgorde] of goed) {
        await tx.query("insert into manet.product_foto (product_id, pad, volgorde) values ($1, $2, $3)", [productId, pad, volgorde]);
      }
    });
    return antwoord(201);
  } catch (e) {
    return databaseFout(e);
  }
}

// ------------------------------------------------------------ bestanden (POD en productfoto's)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Dezelfde regels als de opslagpolicies in supabase/migrations/20261214200700_transport_schermen.sql.
const MAPPEN: Record<string, { delen: number; regel: string }> = {
  "manet-pod": {
    delen: 2,
    regel: `select exists (select 1 from manet.transportopdracht t left join manet.rit r on r.id = t.rit_id
             where t.id::text = $1 and (r.chauffeur_id = auth.uid() or manet.heeft_recht(t.uitvoerder_id, 'ritten', 'wijzigen'))) as mag`,
  },
  "manet-productfoto": {
    delen: 3,
    regel: `select exists (select 1 from manet.organisatie g where g.id::text = $1
             and manet.heeft_recht(g.id, 'assortiment', 'wijzigen')) as mag`,
  },
};

function opslagFout(status: number, fout: string, melding: string): Response {
  return antwoord(status, { statusCode: String(status), error: fout, message: melding });
}

async function leesBestand(req: Request): Promise<{ inhoud: Buffer; soort: string | null }> {
  const lengte = Number(req.headers.get("content-length") ?? 0);
  if (lengte > MAX_BESTAND + 64 * 1024) throw new Weigering(413, "Dit bestand is groter dan 20 MB.");
  const soort = (req.headers.get("content-type") ?? "").toLowerCase();
  if (soort.startsWith("multipart/form-data")) {
    const form = await req.formData();
    for (const [, waarde] of form.entries()) {
      if (typeof waarde !== "string") {
        return { inhoud: Buffer.from(await waarde.arrayBuffer()), soort: waarde.type || null };
      }
    }
    throw new Weigering(400, "Er zit geen bestand in dit verzoek.");
  }
  return { inhoud: Buffer.from(await req.arrayBuffer()), soort: soort || null };
}

async function opslaan(req: Request, l: Lokaal, map: string, delen: string[]): Promise<Response> {
  if (req.method !== "POST" && req.method !== "PUT") return opslagFout(405, "Method not allowed", "Alleen uploaden kan hier.");
  const c = bearer(req, l);
  if (!c) return opslagFout(401, "Unauthorized", "Je bent niet (meer) ingelogd.");
  const regel = MAPPEN[map];
  if (!regel) return opslagFout(404, "Bucket not found", "Deze opslagmap bestaat niet in MANET.");
  const goedPad = delen.length === regel.delen && UUID.test(delen[0] ?? "")
    && delen.every((d) => /^[\w.-]{1,200}$/.test(d) && d !== "." && d !== "..");
  if (!goedPad) return opslagFout(400, "Invalid key", "Dit pad mag niet.");
  const pad = delen.join("/");

  const mag = await alsGebruiker(l, c.sub, (tx) => tx.query<{ mag: boolean }>(regel.regel, [delen[0]]));
  if (!mag.rows[0]?.mag) return opslagFout(403, "Unauthorized", "Je mag hier geen bestand opslaan (row-level security).");

  const { inhoud, soort } = await leesBestand(req);
  if (!inhoud.length) return opslagFout(400, "Empty", "Het bestand is leeg.");
  if (inhoud.length > MAX_BESTAND) return opslagFout(413, "Payload too large", "Dit bestand is groter dan 20 MB.");

  return alsServer(l, async (tx) => {
    const bestaat = await tx.query("select 1 from lokaal.opslag where bucket = $1 and pad = $2", [map, pad]);
    if (bestaat.rows.length) return opslagFout(409, "Duplicate", "The resource already exists");
    if (l.opslagMap) {
      const basis = path.resolve(l.opslagMap, map);
      const doel = path.resolve(basis, ...delen);
      if (!doel.startsWith(basis + path.sep)) return opslagFout(400, "Invalid key", "Dit pad mag niet.");
      fs.mkdirSync(path.dirname(doel), { recursive: true, mode: 0o700 });
      fs.writeFileSync(doel, inhoud, { flag: "wx", mode: 0o600 });
    }
    await tx.query("insert into lokaal.opslag (bucket, pad, eigenaar, soort, grootte) values ($1, $2, $3, $4, $5)",
      [map, pad, c.sub, soort?.slice(0, 100) ?? null, inhoud.length]);
    return antwoord(200, { Key: `${map}/${pad}`, Id: randomUUID() });
  });
}

// ------------------------------------------------------------ de wegwijzer

export async function behandel(req: Request, pad: string[], gegeven?: Lokaal): Promise<Response> {
  try {
    controleerHerkomst(req);
    if (req.method === "OPTIONS") return antwoord(204);
    const l = gegeven ?? (await lokaal());
    const [a, b, c, ...rest] = pad;
    const route = [a, b, c].filter(Boolean).join("/");

    if (route === "auth/v1/token" && req.method === "POST") {
      const soort = new URL(req.url).searchParams.get("grant_type");
      if (soort === "password") return await inloggen(req, l);
      if (soort === "refresh_token") return await verversen(req, l);
      return authFout(400, "unsupported_grant_type", "Deze manier van inloggen bestaat niet in MANET.");
    }
    if (route === "auth/v1/user" && req.method === "GET") return await wieBenIk(req, l);
    if (route === "auth/v1/logout" && req.method === "POST") return await uitloggen(req, l);
    if (a === "auth") return authFout(404, "not_found", "Dit kan nog niet met de ingebouwde database.");

    if (a === "rest" && b === "v1" && c === "rpc" && rest.length === 1) return await rpc(req, l, rest[0] ?? "");
    if (route === "rest/v1/product_foto" && !rest.length) return await productFoto(req, l);
    if (a === "rest") return antwoord(404, { code: "PGRST205", message: "Dit kan nog niet met de ingebouwde database.", details: null, hint: null });

    if (a === "storage" && b === "v1" && c === "object" && rest.length >= 2) return await opslaan(req, l, rest[0] ?? "", rest.slice(1));
    if (a === "storage") return opslagFout(404, "Not found", "Dit kan nog niet met de ingebouwde database.");

    if (route === "eerste-account") return await eersteAccount(req, l);
    if (route === "account") return await accountBeheer(req, l);
    if (route === "wachtwoord") return await eigenWachtwoord(req, l);
    return antwoord(404, { message: "Onbekend adres." });
  } catch (e) {
    if (e instanceof Weigering) return antwoord(e.status, { message: e.message, msg: e.message });
    console.error("MANET lokale database:", e);
    return antwoord(500, { message: "Er ging iets mis in de ingebouwde database. Kijk in het venster waar npm run dev draait.", msg: "Er ging iets mis in de ingebouwde database." });
  }
}
