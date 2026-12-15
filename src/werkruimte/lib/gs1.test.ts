// Wat dit doet: test het lezen van barcodes zoals de MC2200 ze via DataWedge als tekst doorgeeft.
// Alleen voorbeeldcodes; het zijn geen echte producten.

import { describe, expect, it } from "vitest";
import { controlecijferGoed, gtin14, leesBarcode, pastBij } from "./gs1";

// Voorbeeld-GTIN-13 met een geldig controlecijfer (rekenvoorbeeld, geen echt product).
const GTIN13 = "4006381333931";
// Voorbeeld-GTIN-12 met voorloopnul, geldig controlecijfer.
const GTIN12 = "036000291452";
const GS = String.fromCharCode(29);

describe("controlecijfer", () => {
  it("keurt een goede code goed en een fout cijfer af", () => {
    expect(controlecijferGoed(GTIN13)).toBe(true);
    expect(controlecijferGoed("4006381333932")).toBe(false);
    expect(controlecijferGoed("abc")).toBe(false);
  });
});

describe("leesBarcode", () => {
  it("houdt voorloopnullen en maakt er een GTIN-14 van", () => {
    const g = leesBarcode(GTIN12);
    expect(g.soort).toBe("gtin");
    expect(g.ruw).toBe(GTIN12);
    expect(g.gtin).toBe("00" + GTIN12);
    expect(g.geldig).toBe(true);
  });

  it("haalt het symbologie-voorvoegsel en de regeleinde weg", () => {
    expect(leesBarcode(`]C1${GTIN13}\n`).ruw).toBe(GTIN13);
  });

  it("leest GS1-128 met haakjes", () => {
    const g = leesBarcode(`(01)${gtin14(GTIN13)}(10)PARTIJ7(17)270331`);
    expect(g.soort).toBe("gs1_128");
    expect(g.gtin).toBe(gtin14(GTIN13));
    expect(g.partij).toBe("PARTIJ7");
    expect(g.tht).toBe("2027-03-31");
  });

  it("leest GS1-128 met scheidingsteken en dag 00 als laatste dag van de maand", () => {
    const g = leesBarcode(`01${gtin14(GTIN13)}10AB12${GS}17270200`);
    expect(g.partij).toBe("AB12");
    expect(g.tht).toBe("2027-02-28");
  });

  it("herkent een SSCC van 18 cijfers", () => {
    const g = leesBarcode("000000000000000000");
    expect(g.soort).toBe("sscc");
  });
});

describe("pastBij", () => {
  it("vergelijkt GTIN-12 en GTIN-14 als hetzelfde artikel", () => {
    expect(pastBij(leesBarcode("00" + GTIN12), [GTIN12], "VB-1")).toBe(true);
  });

  it("accepteert de SKU, hoofdletters maakt niet uit", () => {
    expect(pastBij(leesBarcode("vb-1"), null, "VB-1")).toBe(true);
  });

  it("weigert een andere code", () => {
    expect(pastBij(leesBarcode(GTIN13), [GTIN12], "VB-1")).toBe(false);
  });
});
