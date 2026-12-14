// Wat dit doet: geeft de server van MANET de lijst accounts die naar Vorth gaat. Net als bij Autoservice Aker
// stuurt de server die lijst daarna zelf naar de functie product-accounts van Vorth.
//
// Aanroep: POST https://<project>.supabase.co/functions/v1/manet-accounts
//   Authorization: Bearer vorth_...   (de sleutel die de eigenaar in Vorth bij Producten, MANET maakt)
// Antwoord 200: { "accounts": [ ... ] }. 401: sleutel ontbreekt, is onbekend of ingetrokken.
//
// De sleutel staat nergens in MANET. De database vergelijkt de sha256 met de vingerafdruk in Vorth
// (manet.accounts_voor_vorth). Deze functie gebruikt de serversleutel die Supabase zelf klaarzet; die komt nooit
// in de browser. verify_jwt staat uit: de server van MANET heeft geen Supabase-login, de Vorth-sleutel is de controle.

import { createClient } from "npm:@supabase/supabase-js@2";

const SLEUTEL = /^vorth_[a-f0-9]{64}$/;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function serverSleutel(): string {
  let key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const nieuw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (nieuw) {
    try {
      const parsed = JSON.parse(nieuw) as Record<string, string>;
      if (parsed.default) key = parsed.default;
    } catch {
      // Dan blijft de oude sleutel staan.
    }
  }
  return key;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { fout: "Alleen POST." });

  const auth = req.headers.get("authorization") ?? "";
  const sleutel = (auth.toLowerCase().startsWith("bearer ") ? auth.slice(7) : "").trim();
  if (!SLEUTEL.test(sleutel)) return json(401, { fout: "Sleutel ontbreekt of heeft de verkeerde vorm." });

  const url = Deno.env.get("SUPABASE_URL");
  const key = serverSleutel();
  if (!url || !key) return json(500, { fout: "De functie mist zijn instellingen." });

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.schema("manet").rpc("accounts_voor_vorth", { p_sleutel: sleutel });
  if (error) {
    if (error.code === "28000") return json(401, { fout: "Onbekende of ingetrokken sleutel." });
    console.error("manet-accounts:", error.code, error.message);
    return json(500, { fout: "Er ging iets mis in MANET. Probeer het later opnieuw." });
  }
  return json(200, { accounts: Array.isArray(data) ? data : [] });
});
