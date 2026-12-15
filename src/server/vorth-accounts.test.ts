import { afterEach, describe, expect, it, vi } from "vitest";
import { leesInstellingen, startAccountsNaarVorth, stuurAccountsNaarVorth, type Instellingen } from "./vorth-accounts";

const SLEUTEL = `vorth_${"a".repeat(64)}`;
const GOED = {
  VORTH_ACCOUNTS_URL: "https://voorbeeld.supabase.co/functions/v1/product-accounts",
  VORTH_ACCOUNTS_KEY: SLEUTEL,
  NEXT_PUBLIC_SUPABASE_URL: "https://voorbeeld.supabase.co",
};

function antwoord(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("accounts naar Vorth: instellingen", () => {
  it("staat aan met een goede sleutel en adressen, en haalt de lijst bij manet-accounts", () => {
    const u = leesInstellingen(GOED);
    expect(u.aan).toBe(true);
    if (u.aan) {
      expect(u.instellingen.lijstUrl).toBe("https://voorbeeld.supabase.co/functions/v1/manet-accounts");
      expect(u.instellingen.vorthUrl).toBe(GOED.VORTH_ACCOUNTS_URL);
    }
  });

  it("staat uit zonder sleutel of adres, en zegt waarom zonder de sleutel te noemen", () => {
    for (const env of [
      {},
      { ...GOED, VORTH_ACCOUNTS_KEY: "" },
      { ...GOED, VORTH_ACCOUNTS_URL: "  " },
      { ...GOED, VORTH_ACCOUNTS_KEY: "vorth_kort" },
      { ...GOED, VORTH_ACCOUNTS_KEY: `VORTH_${"a".repeat(64)}` },
      { ...GOED, VORTH_ACCOUNTS_URL: "http://voorbeeld.supabase.co/functions/v1/product-accounts" },
      { ...GOED, VORTH_ACCOUNTS_URL: "https://ergens.example/iets-anders" },
      { ...GOED, VORTH_ACCOUNTS_URL: "https://a:b@voorbeeld.supabase.co/functions/v1/product-accounts" },
      { ...GOED, NEXT_PUBLIC_SUPABASE_URL: "" },
    ]) {
      const u = leesInstellingen(env);
      expect(u.aan).toBe(false);
      if (!u.aan) expect(u.reden).not.toContain("aaaa");
    }
  });
});

describe("accounts naar Vorth: een ronde", () => {
  const inst: Instellingen = {
    lijstUrl: "https://voorbeeld.supabase.co/functions/v1/manet-accounts",
    vorthUrl: GOED.VORTH_ACCOUNTS_URL,
    sleutel: SLEUTEL,
  };

  it("haalt de lijst op en stuurt hem als hele lijst naar Vorth, met dezelfde sleutel", async () => {
    const accounts = [{ external_id: "lidmaatschap:1", kind: "eigenaar", email: "voorbeeld@test" }];
    const doeFetch = vi.fn(async (url: string) =>
      url.endsWith("/manet-accounts") ? antwoord(200, { accounts }) : antwoord(200, { verwerkt: 1, nieuwe_personen: 0, verwijderd: 2 }),
    );
    const u = await stuurAccountsNaarVorth(inst, doeFetch);
    expect(u).toEqual({ aantal: 1, verwerkt: 1, nieuwePersonen: 0, verwijderd: 2 });
    expect(doeFetch).toHaveBeenCalledTimes(2);
    const [eerste, tweede] = doeFetch.mock.calls as unknown as [[string, RequestInit], [string, RequestInit]];
    expect(eerste[0]).toBe(inst.lijstUrl);
    expect(tweede[0]).toBe(inst.vorthUrl);
    expect((tweede[1].headers as Record<string, string>).Authorization).toBe(`Bearer ${SLEUTEL}`);
    expect(JSON.parse(String(tweede[1].body))).toEqual({ accounts, full_snapshot: true });
  });

  it("stuurt niets naar Vorth als de lijst niet lukt (anders zou Vorth accounts op verwijderd zetten)", async () => {
    for (const fout of [antwoord(401, { fout: "Onbekende of ingetrokken sleutel." }), antwoord(200, { iets: 1 })]) {
      const doeFetch = vi.fn(async () => fout.clone());
      await expect(stuurAccountsNaarVorth(inst, doeFetch)).rejects.toThrow(/Lijst ophalen bij MANET/);
      expect(doeFetch).toHaveBeenCalledTimes(1);
    }
  });

  it("meldt een weigering van Vorth zonder de sleutel", async () => {
    const doeFetch = vi.fn(async (url: string) =>
      url.endsWith("/manet-accounts") ? antwoord(200, { accounts: [] }) : antwoord(401, { fout: "Onbekende of ingetrokken sleutel." }),
    );
    const fout = await stuurAccountsNaarVorth(inst, doeFetch).catch((e: unknown) => e as Error);
    expect(fout).toBeInstanceOf(Error);
    expect((fout as Error).message).toContain("Naar Vorth sturen: HTTP 401");
    expect((fout as Error).message).not.toContain(SLEUTEL);
  });
});

describe("accounts naar Vorth: starten", () => {
  afterEach(() => {
    delete (globalThis as unknown as Record<symbol, unknown>)[Symbol.for("manet.accountsNaarVorth")];
    vi.useRealTimers();
  });

  it("zegt uit zonder sleutel en start niets", () => {
    const log = { info: vi.fn(), error: vi.fn() };
    expect(startAccountsNaarVorth({}, log)).toBe(false);
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining("Accounts naar Vorth: uit"));
  });

  it("zegt aan, start één keer, en zet nooit de sleutel in het logboek", () => {
    vi.useFakeTimers();
    const log = { info: vi.fn(), error: vi.fn() };
    expect(startAccountsNaarVorth(GOED, log)).toBe(true);
    expect(startAccountsNaarVorth(GOED, log)).toBe(false);
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining("Accounts naar Vorth: aan"));
    expect(JSON.stringify(log.info.mock.calls)).not.toContain(SLEUTEL);
  });
});
