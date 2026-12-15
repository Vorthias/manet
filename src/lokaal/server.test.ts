// Wat dit doet: test de ingebouwde database van begin tot eind, met de echte migraties in het geheugen.
// Eerste account, inloggen, functies aanroepen met row level security, accounts, wachtwoord, uitloggen,
// bestanden opslaan en de beveiliging (alleen localhost, geen vreemde argumenten). Alleen fictieve gegevens.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openLokaal, type Lokaal } from "./database";
import { behandel } from "./server";

const BASIS = "http://localhost:3001/lokaal/";
let l: Lokaal;
let opslag: string;

type Sessie = { access_token: string; refresh_token: string; user: { id: string; email: string } };

function verzoek(pad: string, opties: { methode?: string; body?: unknown; token?: string; kop?: Record<string, string>; basis?: string } = {}) {
  const kop: Record<string, string> = { ...(opties.kop ?? {}) };
  if (opties.body !== undefined && !(opties.body instanceof FormData)) kop["content-type"] = "application/json";
  if (opties.token) kop.authorization = `Bearer ${opties.token}`;
  const body = opties.body === undefined ? undefined : opties.body instanceof FormData ? opties.body : JSON.stringify(opties.body);
  const req = new Request((opties.basis ?? BASIS) + pad, { method: opties.methode ?? (body === undefined ? "GET" : "POST"), headers: kop, body });
  const delen = new URL(req.url).pathname.replace(/^\/lokaal\//, "").split("/").filter(Boolean);
  return behandel(req, delen, l);
}

async function json<T>(r: Response | Promise<Response>): Promise<{ status: number; data: T }> {
  const a = await r;
  const tekst = await a.text();
  return { status: a.status, data: (tekst ? JSON.parse(tekst) : null) as T };
}

const rpc = (naam: string, token: string, args: unknown = {}) => json<unknown>(verzoek(`rest/v1/rpc/${naam}`, { body: args, token }));
const inloggen = (email: string, password: string) =>
  json<Sessie & { msg?: string }>(verzoek("auth/v1/token?grant_type=password", { body: { email, password } }));

let beheerder: Sessie;

beforeAll(async () => {
  l = await openLokaal({ map: null, migraties: path.join(process.cwd(), "supabase", "migrations") });
  opslag = fs.mkdtempSync(path.join(os.tmpdir(), "manet-opslag-"));
  l.opslagMap = opslag;
}, 120_000);

afterAll(async () => {
  await l?.db.close();
  fs.rmSync(opslag, { recursive: true, force: true });
});

describe("eerste account", () => {
  it("is nodig zolang er geen account is, en maakt dan een platformbeheerder", async () => {
    expect((await json<{ nodig: boolean }>(verzoek("eerste-account"))).data.nodig).toBe(true);
    const r = await json<Sessie>(verzoek("eerste-account", { body: { email: "Beheer@Voorbeeld.test", naam: "Voorbeeld Beheerder", wachtwoord: "lang-genoeg-1" } }));
    expect(r.status).toBe(200);
    beheerder = r.data;
    expect(beheerder.user.email).toBe("beheer@voorbeeld.test");
    expect((await json<{ nodig: boolean }>(verzoek("eerste-account"))).data.nodig).toBe(false);
    const ctx = await rpc("mijn_context", beheerder.access_token);
    expect(ctx.status).toBe(200);
    expect(ctx.data).toMatchObject({ platformbeheerder: true, profiel: { weergavenaam: "Voorbeeld Beheerder" } });
  });

  it("kan maar één keer", async () => {
    const r = await json<{ message: string }>(verzoek("eerste-account", { body: { email: "ander@voorbeeld.test", naam: "Ander", wachtwoord: "lang-genoeg-2" } }));
    expect(r.status).toBe(409);
  });

  it("weigert een te kort wachtwoord", async () => {
    const r = await json<{ message: string }>(verzoek("eerste-account", { body: { email: "x@voorbeeld.test", naam: "X", wachtwoord: "kort" } }));
    expect(r.status).toBe(400);
  });
});

describe("inloggen en sessies", () => {
  it("weigert een verkeerd wachtwoord met een duidelijke melding", async () => {
    const r = await inloggen("beheer@voorbeeld.test", "fout-wachtwoord");
    expect(r.status).toBe(400);
    expect(r.data.msg).toBe("E-mailadres of wachtwoord klopt niet.");
    expect((await inloggen("bestaat-niet@voorbeeld.test", "fout-wachtwoord")).status).toBe(400);
  });

  it("logt in, kent de gebruiker en ververst de sessie", async () => {
    const r = await inloggen("BEHEER@voorbeeld.test", "lang-genoeg-1");
    expect(r.status).toBe(200);
    const wie = await json<{ id: string; email: string }>(verzoek("auth/v1/user", { token: r.data.access_token }));
    expect(wie.data).toMatchObject({ id: beheerder.user.id, email: "beheer@voorbeeld.test" });
    const nieuw = await json<Sessie>(verzoek("auth/v1/token?grant_type=refresh_token", { body: { refresh_token: r.data.refresh_token } }));
    expect(nieuw.status).toBe(200);
    expect(nieuw.data.refresh_token).not.toBe(r.data.refresh_token);
  });

  it("weigert een vervalste of ontbrekende sleutel", async () => {
    const t = beheerder.access_token;
    const vervalst = t.slice(0, -4) + (t.endsWith("AAAA") ? "BBBB" : "AAAA");
    expect((await verzoek("auth/v1/user", { token: vervalst })).status).toBe(401);
    expect((await rpc("mijn_context", "")).status).toBe(401);
  });

  it("uitloggen trekt de verversingssleutels in", async () => {
    const r = await inloggen("beheer@voorbeeld.test", "lang-genoeg-1");
    expect((await verzoek("auth/v1/logout", { methode: "POST", token: r.data.access_token })).status).toBe(204);
    await l.db.query("update lokaal.ververssleutel set ingetrokken_op = now() - interval '1 minute' where ingetrokken_op is not null");
    const ververs = await verzoek("auth/v1/token?grant_type=refresh_token", { body: { refresh_token: r.data.refresh_token } });
    expect(ververs.status).toBe(400);
  });
});

describe("functies uit het schema manet", () => {
  it("weigert argumenten die de functie niet heeft (geen SQL via de naam)", async () => {
    const r = await rpc("plattegrond_data", beheerder.access_token, { 'p_magazijn => null); drop table manet.organisatie; --': 1 });
    expect(r.status).toBe(404);
    const t = await l.db.query("select count(*)::int as n from manet.organisatie");
    expect(t.rows.length).toBe(1);
  });

  it("weigert functies die niet bestaan of niet voor gebruikers zijn", async () => {
    expect((await rpc("bestaat_niet", beheerder.access_token)).status).toBe(404);
    expect((await rpc("log_wijziging", beheerder.access_token)).status).toBe(404);
    expect((await rpc("accounts_voor_vorth", beheerder.access_token, { p_sleutel: "x" })).status).toBe(404);
    expect((await verzoek("rest/v1/rpc/mijn_context", { body: {}, token: beheerder.access_token, kop: { "content-profile": "public" } })).status).toBe(406);
  });

  it("geeft een regel van MANET terug als melding", async () => {
    const r = await rpc("maak_organisatie", beheerder.access_token, { p: { naam: "", soort: "groothandel", land: "NL" } });
    expect(r.status).toBe(403); // eis() gebruikt foutcode 42501, net als in Supabase
    expect(r.data).toMatchObject({ code: "42501", message: "Geef een naam" });
  });
});

describe("accounts en organisaties", () => {
  let orgA: string;
  let orgB: string;
  let medewerker: Sessie;

  it("de platformbeheerder maakt organisaties en een inlogaccount", async () => {
    orgA = (await rpc("maak_organisatie", beheerder.access_token, { p: { naam: "Voorbeeld Groothandel A (test)", soort: "groothandel", land: "NL" } })).data as string;
    orgB = (await rpc("maak_organisatie", beheerder.access_token, { p: { naam: "Voorbeeld Groothandel B (test)", soort: "groothandel", land: "MA" } })).data as string;
    expect(orgA).toMatch(/^[0-9a-f-]{36}$/);
    const a = await json<{ id: string }>(verzoek("account", { body: { email: "medewerker@voorbeeld.test", naam: "Voorbeeld Medewerker", wachtwoord: "eerste-wachtwoord" }, token: beheerder.access_token }));
    expect(a.status).toBe(200);
    const dubbel = await verzoek("account", { body: { email: "medewerker@voorbeeld.test", naam: "Nog een", wachtwoord: "eerste-wachtwoord" }, token: beheerder.access_token });
    expect(dubbel.status).toBe(409);
    const k = await rpc("koppel_account", beheerder.access_token, { p: { email: "medewerker@voorbeeld.test", organisatie_id: orgA, rol_code: "gh_eigenaar" } });
    expect(k.status).toBe(200);
    medewerker = (await inloggen("medewerker@voorbeeld.test", "eerste-wachtwoord")).data;
    expect(medewerker.access_token).toBeTruthy();
  });

  it("een organisatie ziet alleen haar eigen gegevens", async () => {
    const ctx = (await rpc("mijn_context", medewerker.access_token)).data as { platformbeheerder: boolean; lidmaatschappen: { organisatie_id: string }[] };
    expect(ctx.platformbeheerder).toBe(false);
    expect(ctx.lidmaatschappen.map((x) => x.organisatie_id)).toEqual([orgA]);
    const eigen = await rpc("producten", medewerker.access_token, { p_eigenaar: orgA });
    expect(eigen.status).toBe(200);
    const ander = await rpc("producten", medewerker.access_token, { p_eigenaar: orgB });
    expect(ander.status === 200 ? ander.data : []).toEqual([]);
  });

  it("alleen de platformbeheerder maakt accounts en organisaties", async () => {
    const a = await verzoek("account", { body: { email: "nog@voorbeeld.test", naam: "Nog", wachtwoord: "eerste-wachtwoord" }, token: medewerker.access_token });
    expect(a.status).toBe(403);
    const o = await rpc("maak_organisatie", medewerker.access_token, { p: { naam: "Mag niet (test)", soort: "winkel", land: "NL" } });
    expect(o.status).toBeGreaterThanOrEqual(400);
  });

  it("rollen en rechten: alleen de platformbeheerder kan ze bekijken", async () => {
    const r = await rpc("rollen_overzicht", beheerder.access_token);
    expect(r.status).toBe(200);
    const rollen = r.data as { code: string; soorten: string[]; rechten: Record<string, string> }[];
    const eigenaar = rollen.find((x) => x.code === "gh_eigenaar");
    expect(eigenaar?.soorten).toEqual(["groothandel"]);
    expect(eigenaar?.rechten.verkooporders).toBe("wijzigen");
    expect((await rpc("rollen_overzicht", medewerker.access_token)).status).toBe(403);
  });

  it("wachtwoord wijzigen vraagt het huidige wachtwoord", async () => {
    const fout = await verzoek("wachtwoord", { body: { huidig: "fout", nieuw: "nieuw-wachtwoord-1" }, token: medewerker.access_token });
    expect(fout.status).toBe(400);
    const goed = await json<Sessie>(verzoek("wachtwoord", { body: { huidig: "eerste-wachtwoord", nieuw: "nieuw-wachtwoord-1" }, token: medewerker.access_token }));
    expect(goed.status).toBe(200);
    expect((await inloggen("medewerker@voorbeeld.test", "eerste-wachtwoord")).status).toBe(400);
    expect((await inloggen("medewerker@voorbeeld.test", "nieuw-wachtwoord-1")).status).toBe(200);
  });

  it("bestanden: alleen wie het assortiment mag wijzigen, en nooit buiten de map", async () => {
    const bestand = () => { const f = new FormData(); f.append("", new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }), "foto.png"); return f; };
    const product = "00000000-0000-4000-8000-000000000001";
    const eigen = await verzoek(`storage/v1/object/manet-productfoto/${orgA}/${product}/foto.png`, { body: bestand(), token: medewerker.access_token });
    expect(eigen.status).toBe(200);
    expect(fs.existsSync(path.join(opslag, "manet-productfoto", orgA, product, "foto.png"))).toBe(true);
    const nogmaals = await json<{ message: string }>(verzoek(`storage/v1/object/manet-productfoto/${orgA}/${product}/foto.png`, { body: bestand(), token: medewerker.access_token }));
    expect(nogmaals.status).toBe(409);
    expect(nogmaals.data.message).toMatch(/exists/);
    const ander = await verzoek(`storage/v1/object/manet-productfoto/${orgB}/${product}/foto.png`, { body: bestand(), token: medewerker.access_token });
    expect(ander.status).toBe(403);
    const omhoog = await verzoek(`storage/v1/object/manet-productfoto/${orgA}/..%2F..%2Fx/foto.png`, { body: bestand(), token: medewerker.access_token });
    expect(omhoog.status).toBe(400);
  });
});

describe("alleen deze computer", () => {
  it("weigert een andere host en een andere website", async () => {
    expect((await verzoek("eerste-account", { basis: "http://aanvaller.voorbeeld:3001/lokaal/" })).status).toBe(403);
    expect((await verzoek("eerste-account", { kop: { origin: "http://aanvaller.voorbeeld" } })).status).toBe(403);
    expect((await verzoek("eerste-account", { kop: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
    expect((await verzoek("eerste-account", { kop: { origin: "http://localhost:3001", "sec-fetch-site": "same-origin" } })).status).toBe(200);
  });

  it("wil JSON voor gewone verzoeken", async () => {
    const r = await behandel(new Request(BASIS + "auth/v1/token?grant_type=password", { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" }), ["auth", "v1", "token"], l);
    expect(r.status).toBe(415);
  });
});
