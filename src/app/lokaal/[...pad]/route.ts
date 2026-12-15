// Wat dit doet: het adres /lokaal van MANET. Hier praat de app met de ingebouwde database (zie src/lokaal/server.ts).
// Alleen als er geen eigen Supabase-project is ingesteld; met NEXT_PUBLIC_SUPABASE_URL praat de app direct met Supabase.

import { behandel } from "@/lokaal/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ pad: string[] }> };

async function verzoek(req: Request, context: Context): Promise<Response> {
  const { pad } = await context.params;
  return behandel(req, pad);
}

export { verzoek as GET, verzoek as POST, verzoek as PUT, verzoek as OPTIONS };
