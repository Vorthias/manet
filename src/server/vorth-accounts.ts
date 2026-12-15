// Wat dit doet: stuurt de accounts van MANET naar Vorth, precies zoals Autoservice Aker en V-Bot Studio dat doen
// (docs/accounts-koppeling.md). De eigenaar, 15-12-2026: "Koppeling tussen manet & vorth is net als autoservice
// aker & vorth."
//
// Alleen op de server van MANET (npm run dev:manet), gestart vanuit src/instrumentation.ts. Nooit in de browser.
// Instellingen in .env.local, dezelfde namen als bij Aker:
//   VORTH_ACCOUNTS_URL=https://<project>.supabase.co/functions/v1/product-accounts
//   VORTH_ACCOUNTS_KEY=vorth_...   (de sleutel die je in Vorth bij Producten, MANET maakt)
// Staat een van de twee leeg, dan gebeurt er niets en zegt het logboek "Accounts naar Vorth: uit".
//
// Elke ronde: (1) de lijst ophalen bij de functie manet-accounts in Supabase, met de sleutel; (2) die lijst met
// dezelfde sleutel naar product-accounts sturen, als hele lijst (full_snapshot). Lukt stap 1 niet, dan gaat er
// niets naar Vorth: een lege of halve lijst zou in Vorth accounts op "verwijderd" zetten.
// De eerste ronde na een halve minuut, daarna elk kwartier. De sleutel komt nooit in een logregel of foutmelding.

const SLEUTEL = /^vorth_[a-f0-9]{64}$/;
export const EERSTE_RONDE_MS = 30_000;
export const ELK_KWARTIER_MS = 15 * 60_000;
const WACHTTIJD_MS = 30_000;

export type Instellingen = { lijstUrl: string; vorthUrl: string; sleutel: string };
export type InstellingenUitslag = { aan: true; instellingen: Instellingen } | { aan: false; reden: string };
export type Uitslag = { aantal: number; verwerkt: number; nieuwePersonen: number; verwijderd: number };

type Omgeving = Record<string, string | undefined>;
type Fetch = (url: string, init: RequestInit) => Promise<Response>;

function veiligAdres(waarde: string): URL | null {
  try {
    const url = new URL(waarde);
    const lokaal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.username || url.password || url.search || url.hash) return null;
    if (url.protocol === "https:" || (url.protocol === "http:" && lokaal)) return url;
    return null;
  } catch {
    return null;
  }
}

/** Leest de instellingen. Zonder sleutel of adres: uit, met de reden (zonder de sleutel zelf). */
export function leesInstellingen(env: Omgeving): InstellingenUitslag {
  const vorthUrl = (env.VORTH_ACCOUNTS_URL ?? "").trim();
  const sleutel = (env.VORTH_ACCOUNTS_KEY ?? "").trim();
  const supabaseUrl = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  if (!vorthUrl || !sleutel) return { aan: false, reden: "VORTH_ACCOUNTS_URL of VORTH_ACCOUNTS_KEY is leeg" };
  if (!SLEUTEL.test(sleutel)) {
    return { aan: false, reden: "VORTH_ACCOUNTS_KEY heeft niet de vorm vorth_ met 64 tekens erachter" };
  }
  const vorth = veiligAdres(vorthUrl);
  if (!vorth || !vorth.pathname.endsWith("/functions/v1/product-accounts")) {
    return { aan: false, reden: "VORTH_ACCOUNTS_URL is geen adres van de functie product-accounts" };
  }
  const supabase = veiligAdres(supabaseUrl);
  if (!supabase) return { aan: false, reden: "NEXT_PUBLIC_SUPABASE_URL ontbreekt" };
  const lijst = new URL("/functions/v1/manet-accounts", supabase.origin);
  return { aan: true, instellingen: { lijstUrl: lijst.toString(), vorthUrl: vorth.toString(), sleutel } };
}

async function leesJson(antwoord: Response): Promise<Record<string, unknown>> {
  try {
    const data: unknown = await antwoord.json();
    return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function getal(waarde: unknown): number {
  return typeof waarde === "number" && Number.isFinite(waarde) ? waarde : 0;
}

function melding(stap: string, antwoord: Response, body: Record<string, unknown>): Error {
  const fout = typeof body.fout === "string" ? body.fout.slice(0, 200) : "";
  return new Error(`${stap}: HTTP ${antwoord.status}${fout ? ` (${fout})` : ""}`);
}

/** Eén ronde: lijst ophalen bij MANET, dan naar Vorth sturen. Gooit een fout als een van beide niet lukt. */
export async function stuurAccountsNaarVorth(instellingen: Instellingen, doeFetch: Fetch = fetch): Promise<Uitslag> {
  const kop = { Authorization: `Bearer ${instellingen.sleutel}`, "Content-Type": "application/json" };

  const lijstAntwoord = await doeFetch(instellingen.lijstUrl, {
    method: "POST",
    headers: kop,
    body: "{}",
    signal: AbortSignal.timeout(WACHTTIJD_MS),
  });
  const lijst = await leesJson(lijstAntwoord);
  if (!lijstAntwoord.ok) throw melding("Lijst ophalen bij MANET", lijstAntwoord, lijst);
  if (!Array.isArray(lijst.accounts)) throw new Error("Lijst ophalen bij MANET: het antwoord had geen lijst accounts");
  const accounts: unknown[] = lijst.accounts;

  const vorthAntwoord = await doeFetch(instellingen.vorthUrl, {
    method: "POST",
    headers: kop,
    body: JSON.stringify({ accounts, full_snapshot: true }),
    signal: AbortSignal.timeout(WACHTTIJD_MS),
  });
  const vorth = await leesJson(vorthAntwoord);
  if (!vorthAntwoord.ok) throw melding("Naar Vorth sturen", vorthAntwoord, vorth);

  return {
    aantal: accounts.length,
    verwerkt: getal(vorth.verwerkt),
    nieuwePersonen: getal(vorth.nieuwe_personen),
    verwijderd: getal(vorth.verwijderd),
  };
}

type Logboek = Pick<Console, "info" | "error">;
const GESTART = Symbol.for("manet.accountsNaarVorth");

/** Start het versturen: na een halve minuut de eerste keer, daarna elk kwartier. Doet niets als het al loopt. */
export function startAccountsNaarVorth(env: Omgeving = process.env, log: Logboek = console): boolean {
  const opslag = globalThis as unknown as Record<symbol, boolean | undefined>;
  if (opslag[GESTART]) return false;
  opslag[GESTART] = true;

  const uitslag = leesInstellingen(env);
  if (!uitslag.aan) {
    log.info(`Accounts naar Vorth: uit (${uitslag.reden}).`);
    return false;
  }
  log.info("Accounts naar Vorth: aan. Eerste lijst over een halve minuut, daarna elk kwartier.");

  const ronde = async () => {
    try {
      const u = await stuurAccountsNaarVorth(uitslag.instellingen);
      log.info(
        `Accounts naar Vorth: ${u.aantal} verstuurd, ${u.verwerkt} verwerkt, ${u.nieuwePersonen} nieuwe personen, ` +
          `${u.verwijderd} op verwijderd.`,
      );
    } catch (e) {
      const tekst = e instanceof Error ? e.message : "onbekende fout";
      log.error(`Accounts naar Vorth mislukt: ${tekst.split(uitslag.instellingen.sleutel).join("vorth_…")}`);
    }
  };
  setTimeout(ronde, EERSTE_RONDE_MS).unref?.();
  setInterval(ronde, ELK_KWARTIER_MS).unref?.();
  return true;
}
