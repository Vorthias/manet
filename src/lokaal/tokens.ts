// Wat dit doet: sleutels en wachtwoorden voor de ingebouwde database. Een toegangssleutel (JWT, HS256) van
// een uur en een verversingssleutel van 30 dagen, zoals Supabase. Het geheim staat in .lokale-database/geheim
// (alleen leesbaar voor jou, nooit in git). Wachtwoorden bewaren we alleen als scrypt-hash.

import { createHash, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";

export const TOEGANG_SECONDEN = 3600;
export const VERVERS_DAGEN = 30;

export type Claims = { sub: string; email: string; role: "authenticated"; aud: "authenticated"; iat: number; exp: number };

const b64 = (b: string) => Buffer.from(b).toString("base64url");

function scrypt(wachtwoord: string, zout: Buffer, lengte: number): Promise<Buffer> {
  return new Promise((ok, fout) => scryptCb(wachtwoord, zout, lengte, (e, hash) => (e ? fout(e) : ok(hash))));
}

export function maakToegang(geheim: string, gebruiker: { id: string; email: string }, nu = Math.floor(Date.now() / 1000)): string {
  const kop = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const claims: Claims = {
    sub: gebruiker.id, email: gebruiker.email, role: "authenticated", aud: "authenticated", iat: nu, exp: nu + TOEGANG_SECONDEN,
  };
  const inhoud = b64(JSON.stringify(claims));
  const handtekening = createHmac("sha256", geheim).update(`${kop}.${inhoud}`).digest("base64url");
  return `${kop}.${inhoud}.${handtekening}`;
}

/** Controleert handtekening, soort en verloopdatum. Geeft null bij alles wat niet klopt. */
export function leesToegang(geheim: string, token: string | null | undefined, nu = Math.floor(Date.now() / 1000)): Claims | null {
  if (!token) return null;
  const delen = token.split(".");
  if (delen.length !== 3) return null;
  const [kop, inhoud, handtekening] = delen as [string, string, string];
  const verwacht = createHmac("sha256", geheim).update(`${kop}.${inhoud}`).digest();
  const gekregen = Buffer.from(handtekening, "base64url");
  if (gekregen.length !== verwacht.length || !timingSafeEqual(gekregen, verwacht)) return null;
  try {
    const k = JSON.parse(Buffer.from(kop, "base64url").toString()) as { alg?: unknown };
    if (k.alg !== "HS256") return null;
    const c = JSON.parse(Buffer.from(inhoud, "base64url").toString()) as Partial<Claims>;
    if (typeof c.sub !== "string" || typeof c.email !== "string" || typeof c.exp !== "number" || c.exp <= nu) return null;
    if (c.role !== "authenticated") return null;
    return c as Claims;
  } catch {
    return null;
  }
}

export function nieuweVerversSleutel(): string {
  return randomBytes(32).toString("hex");
}

export function vingerafdruk(sleutel: string): string {
  return createHash("sha256").update(sleutel).digest("hex");
}

export async function hashWachtwoord(wachtwoord: string): Promise<string> {
  const zout = randomBytes(16);
  const hash = await scrypt(wachtwoord, zout, 64);
  return `scrypt$${zout.toString("hex")}$${hash.toString("hex")}`;
}

export async function wachtwoordKlopt(wachtwoord: string, opgeslagen: string): Promise<boolean> {
  const [soort, zoutHex, hashHex] = opgeslagen.split("$");
  if (soort !== "scrypt" || !zoutHex || !hashHex) return false;
  const verwacht = Buffer.from(hashHex, "hex");
  const echt = await scrypt(wachtwoord, Buffer.from(zoutHex, "hex"), verwacht.length);
  return echt.length === verwacht.length && timingSafeEqual(echt, verwacht);
}

/** Regels voor een nieuw wachtwoord. Geeft een melding in gewone woorden, of null als het goed is. */
export function wachtwoordFout(wachtwoord: unknown): string | null {
  if (typeof wachtwoord !== "string" || wachtwoord.length < 10) return "Kies een wachtwoord van minstens 10 tekens.";
  if (wachtwoord.length > 200) return "Dat wachtwoord is te lang.";
  return null;
}

export function emailFout(email: unknown): string | null {
  if (typeof email !== "string" || email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return "Vul een geldig e-mailadres in.";
  }
  return null;
}

export function naamFout(naam: unknown): string | null {
  if (typeof naam !== "string" || !naam.trim()) return "Vul een naam in.";
  if (naam.trim().length > 100) return "Die naam is te lang.";
  return null;
}
