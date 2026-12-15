// Wat dit doet: test dat een scan uit de wachtrij alleen verstuurd wordt onder de sessie van wie hem deed.
// Pooltoestellen wisselen van hand; een scan mag nooit op de naam van de volgende medewerker komen.

import { beforeEach, describe, expect, it, vi } from "vitest";

const verstuurd: string[] = [];
let netwerkWeg = false;

vi.mock("./supabase", () => ({
  sb: () => ({
    rpc: async (_functie: string, { p }: { p: { idempotentie_sleutel: string } }) => {
      if (netwerkWeg) return { error: { message: "Failed to fetch" } };
      verstuurd.push(p.idempotentie_sleutel);
      return { error: null };
    },
  }),
}));

const { nogOpen, vanAnderen, verwerk, voegToe, zetGebruiker } = await import("./wachtrij");

function boeking(sleutel: string) {
  voegToe({ sleutel, functie: "boek_mutatie", omschrijving: "voorbeeld", args: { idempotentie_sleutel: sleutel, taak_id: "t1" } });
}

describe("wachtrij op een gedeeld toestel", () => {
  beforeEach(() => { verstuurd.length = 0; });

  it("houdt de scan van medewerker A vast als B inlogt, en verstuurt hem pas weer onder A", async () => {
    zetGebruiker("medewerker-a");
    netwerkWeg = true;
    boeking("a-1");
    await verwerk();
    expect(nogOpen()).toBe(1);

    zetGebruiker("medewerker-b");
    netwerkWeg = false;
    await verwerk();
    expect(verstuurd).toEqual([]);
    expect(nogOpen()).toBe(0);
    expect(vanAnderen()).toBe(1);

    zetGebruiker("medewerker-a");
    await verwerk();
    expect(verstuurd).toEqual(["a-1"]);
    expect(nogOpen()).toBe(0);
  });

  it("verstuurt dezelfde boeking niet twee keer", async () => {
    zetGebruiker("medewerker-c");
    boeking("c-1");
    boeking("c-1");
    await verwerk();
    await verwerk();
    expect(verstuurd).toEqual(["c-1"]);
  });
});
