// Wat dit doet: zet een aanroep uit de app (sb().rpc("naam", { p_x: ... })) om in veilige SQL voor de ingebouwde
// database, zoals de Data API van Supabase dat doet. Alleen functies uit het schema manet, alleen argumentnamen die
// de functie echt heeft, en elke waarde gaat als parameter mee ($1, $2, ...), nooit als tekst in de SQL.

export type FunctieInfo = {
  naam: string;
  /** Wat de functie teruggeeft, zoals Postgres het noemt (void, jsonb, uuid, integer ...). */
  terug: string;
  meerdereRijen: boolean;
  /** Namen en typen van de invoer, in volgorde. */
  namen: string[];
  typen: string[];
  /** Hoeveel argumenten (vooraan) verplicht zijn. */
  verplicht: number;
  magUitvoeren: boolean;
};

export class RpcFout extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export const NAAM = /^[a-z_][a-z0-9_]{0,62}$/;

/** De SQL om een functie op te zoeken. Één rij per functie met deze naam in het schema manet. */
export const FUNCTIE_SQL = `
  select p.proname as naam,
         p.prorettype::regtype::text as terug,
         p.proretset as meerdere,
         coalesce(p.proargnames, '{}') as alle_namen,
         p.proargmodes::text[] as modi,
         array(select format_type(t, null) from unnest(p.proargtypes) t) as typen,
         p.pronargs as aantal,
         p.pronargdefaults as standaard,
         has_function_privilege('authenticated', p.oid, 'execute') as mag
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'manet' and p.proname = $1 and p.prokind = 'f'`;

export type FunctieRij = {
  naam: string; terug: string; meerdere: boolean; alle_namen: string[]; modi: string[] | null;
  typen: string[]; aantal: number; standaard: number; mag: boolean;
};

export function leesFunctie(rij: FunctieRij): FunctieInfo {
  // Zonder modi zijn alle argumenten invoer. Met modi tellen alleen i (in), b (inout) en v (variadic) als invoer.
  const namen = rij.modi
    ? rij.alle_namen.filter((_, i) => ["i", "b", "v"].includes(rij.modi?.[i] ?? "i"))
    : rij.alle_namen.slice(0, rij.aantal);
  return {
    naam: rij.naam,
    terug: rij.terug,
    meerdereRijen: rij.meerdere,
    namen,
    typen: rij.typen,
    verplicht: rij.aantal - rij.standaard,
    magUitvoeren: rij.mag,
  };
}

const JSON_TYPEN = new Set(["json", "jsonb"]);

/** Bouwt de aanroep. Gooit een RpcFout bij een onbekend of verkeerd argument. */
export function maakAanroep(info: FunctieInfo, args: unknown): { sql: string; waarden: unknown[]; void: boolean } {
  if (!NAAM.test(info.naam)) throw new RpcFout(404, "PGRST202", "Deze functie bestaat niet in MANET.");
  if (!info.magUitvoeren || info.terug === "trigger") throw new RpcFout(404, "PGRST202", `De functie ${info.naam} bestaat niet in MANET.`);
  if (info.meerdereRijen) throw new RpcFout(400, "PGRST000", `De functie ${info.naam} geeft meerdere rijen; dat kan de ingebouwde database nog niet.`);
  if (args === null || typeof args !== "object" || Array.isArray(args)) {
    throw new RpcFout(400, "PGRST102", "De argumenten moeten een object zijn.");
  }
  const delen: string[] = [];
  const waarden: unknown[] = [];
  for (const [naam, waarde] of Object.entries(args as Record<string, unknown>)) {
    const plek = info.namen.indexOf(naam);
    if (!NAAM.test(naam) || plek < 0) {
      throw new RpcFout(404, "PGRST202", `De functie ${info.naam} heeft geen argument ${naam.slice(0, 64)}.`);
    }
    const type = info.typen[plek] ?? "text";
    let w: unknown;
    if (waarde === null || waarde === undefined) w = null;
    else if (JSON_TYPEN.has(type)) w = JSON.stringify(waarde);
    else if (typeof waarde === "object") throw new RpcFout(400, "22P02", `Het argument ${naam} heeft de verkeerde vorm.`);
    else w = String(waarde);
    waarden.push(w);
    delen.push(`"${naam}" => $${waarden.length}::${type}`);
  }
  const aanroep = `manet."${info.naam}"(${delen.join(", ")})`;
  const leeg = info.terug === "void";
  return { sql: leeg ? `select ${aanroep}` : `select to_jsonb(${aanroep}) as r`, waarden, void: leeg };
}

/** HTTP-status voor een databasefout, ongeveer zoals de Data API van Supabase. */
export function statusVoor(code: string | undefined): number {
  if (!code) return 400;
  if (code === "42501") return 403; // geen recht
  if (code === "42883" || code === "42P01") return 404; // functie of tabel bestaat niet
  if (code === "23505" || code === "23503") return 409; // bestaat al, of verwijst naar iets dat er niet is
  if (code.startsWith("08") || code.startsWith("53") || code.startsWith("57")) return 503;
  return 400;
}
