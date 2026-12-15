// Wat dit doet: de ene verbinding van de app met de database.
// Zonder instellingen praat MANET met de ingebouwde database op deze computer (het adres /lokaal van MANET zelf).
// Met NEXT_PUBLIC_SUPABASE_URL en NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.local praat MANET met een eigen
// Supabase-project. De schermen merken het verschil niet: dezelfde functies in het schema manet.

import { createClient } from "@supabase/supabase-js";

export const SCHEMA = "manet";

const URL_INSTELLING = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
const SLEUTEL_INSTELLING = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || "";

/** true: de ingebouwde database op deze computer. false: een eigen Supabase-project. */
export const LOKAAL = !URL_INSTELLING;

// De ingebouwde database heeft geen publieke sleutel nodig; supabase-js wil wel iets meesturen. Dit is geen geheim.
const GEEN_SLEUTEL = "lokaal-geen-sleutel";

function maak() {
  const url = LOKAAL ? `${window.location.origin}/lokaal` : URL_INSTELLING;
  return createClient(url, LOKAAL ? GEEN_SLEUTEL : SLEUTEL_INSTELLING, {
    db: { schema: SCHEMA },
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "manet-sessie" },
  });
}

let client: ReturnType<typeof maak> | null = null;

export function sb(): ReturnType<typeof maak> {
  client ??= maak();
  return client;
}

/** Een aanroep naar de ingebouwde database die niet in supabase-js zit (eerste account, accounts, wachtwoord). */
export async function lokaalVerzoek<T>(pad: "eerste-account" | "account" | "wachtwoord", body?: unknown): Promise<T> {
  const kop: Record<string, string> = { accept: "application/json" };
  if (body !== undefined) kop["content-type"] = "application/json";
  if (pad !== "eerste-account") {
    const { data } = await sb().auth.getSession();
    if (data.session) kop.authorization = `Bearer ${data.session.access_token}`;
  }
  let r: Response;
  try {
    r = await fetch(`/lokaal/${pad}`, { method: body === undefined ? "GET" : "POST", headers: kop, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store" });
  } catch {
    throw new Error("Geen verbinding met MANET. Draait npm run dev nog?");
  }
  const tekst = await r.text();
  let data: unknown = null;
  try { data = tekst ? JSON.parse(tekst) : null; } catch { /* geen JSON */ }
  if (!r.ok) {
    const melding = (data as { message?: string; msg?: string } | null)?.message ?? (data as { msg?: string } | null)?.msg;
    throw new Error(melding || `Fout ${r.status}.`);
  }
  return data as T;
}
