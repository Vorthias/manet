// Wat dit doet: test welke portalen en schermen bij welke rollen en rechten horen. Fictieve gebruikers, geen echte gegevens.

import { describe, expect, it } from "vitest";
import type { Context, Lidmaatschap, Magazijn, Niveau } from "./api";
import {
  heeftManet, leesPad, padNaarScherm, PORTALEN, portaalVan, portalenVoor, startPad, startSlug, thuisVoorMagazijn, VOLGORDE, zichtbareGroepen,
} from "./menu";

const magazijn: Magazijn = {
  id: "m1", code: "VB-DC", naam: "Voorbeeldmagazijn", uitvoerder_id: "org-gh",
  testmodus: true, controle_na_picken: true, heeft_plattegrond: true,
};

function lid(rol_code: string, groep: string, soort: string, rechten: Record<string, Niveau>, organisatie_id = "org-gh"): Lidmaatschap {
  return { organisatie_id, organisatie: "Voorbeeld", soort, testmodus: true, rol_code, rol: rol_code, groep, rechten };
}

function ctx(lidmaatschappen: Lidmaatschap[], platformbeheerder = false): Context {
  return { gebruiker_id: "u1", profiel: null, platformbeheerder, lidmaatschappen, magazijnen: [magazijn] };
}

const eigenaar = lid("gh_eigenaar", "bedrijf", "groothandel", {
  bedrijf_overzicht: "wijzigen", assortiment: "wijzigen", verkooporders: "wijzigen", plattegrond: "bekijken", magazijntaken: "bekijken", transport: "bekijken",
});
const medewerker = lid("magazijn_medewerker", "magazijn", "groothandel", { plattegrond: "eigen_taken", taak_uitvoeren: "eigen_taken" });
const chauffeur = lid("chauffeur", "transport", "vervoerder", { ritten: "eigen_taken" }, "org-tl");

const items = (c: Context, p: Parameters<typeof zichtbareGroepen>[2]) =>
  zichtbareGroepen(c, magazijn, p).flatMap((g) => g.items.map((i) => (i.scherm || i.naar ? i.naam : `${i.naam} (Later)`)));

describe("portalen", () => {
  it("heeft voor elk portaal een eigen kleur en titel", () => {
    const kleuren = VOLGORDE.map((p) => PORTALEN[p].kleur.acc);
    expect(new Set(kleuren).size).toBe(VOLGORDE.length);
    expect(PORTALEN.it.kleur.acc).toBe("#5B3FA8");
    expect(PORTALEN.magazijn.kleur.acc).toBe("#0F6A73");
  });

  it("zet magazijnrollen in het Magazijnportaal en de rest bij het portaal van hun soort organisatie", () => {
    expect(portaalVan(medewerker)).toBe("magazijn");
    expect(portaalVan(eigenaar)).toBe("groothandel");
    expect(portaalVan(chauffeur)).toBe("transport");
    expect(portaalVan({ soort: "platform", groep: "bedrijf" })).toBeNull();
  });

  it("geeft de platformbeheerder zonder rol alleen het Portaal IT-eigenaar", () => {
    expect(portalenVoor(ctx([], true), null)).toEqual(["it"]);
  });

  it("geeft de eigenaar van een groothandel ook het Magazijnportaal", () => {
    expect(portalenVoor(ctx([eigenaar], true), magazijn)).toEqual(["it", "groothandel", "magazijn"]);
  });

  it("geeft een magazijnmedewerker alleen het Magazijnportaal", () => {
    expect(portalenVoor(ctx([medewerker]), magazijn)).toEqual(["magazijn"]);
  });

  it("geeft niemand zonder rol een portaal", () => {
    expect(portalenVoor(ctx([]), magazijn)).toEqual([]);
    expect(heeftManet(ctx([]))).toBe(false);
  });
});

describe("menu", () => {
  it("toont in het IT-portaal de gebouwde schermen en de rest als Later", () => {
    const m = items(ctx([], true), "it");
    expect(m).toContain("Organisaties");
    expect(m).toContain("Accounts en aanvragen");
    expect(m).toContain("Uitnodigingen (Later)");
    expect(m).toContain("Berichten (Later)");
  });

  it("verbergt gebouwde schermen waar de rol geen recht op heeft, maar laat Later staan", () => {
    const m = items(ctx([medewerker]), "magazijn");
    expect(m).toEqual(expect.arrayContaining(["Overzicht", "Mijn taken", "Gebouw en locaties", "Scanners (Later)"]));
    expect(m).not.toContain("Taken verdelen");
  });

  it("toont de link Magazijnportaal alleen als je dat portaal mag openen", () => {
    expect(items(ctx([eigenaar]), "groothandel")).toContain("Magazijnportaal");
    const zonder = lid("gh_eigenaar", "bedrijf", "groothandel", { verkooporders: "wijzigen" });
    expect(items(ctx([zonder]), "groothandel")).not.toContain("Magazijnportaal");
  });

  it("geeft een chauffeur Ritten in Transport & Logistiek", () => {
    expect(items(ctx([chauffeur]), "transport")).toEqual(expect.arrayContaining(["Overzicht", "Ritten"]));
  });
});

describe("startplek", () => {
  it("stuurt de platformbeheerder meteen naar Organisaties in het Portaal IT-eigenaar", () => {
    expect(startPad(ctx([eigenaar], true), magazijn)).toBe("/it/organisaties");
  });

  it("stuurt iemand met één portaal naar het eerste scherm daarvan", () => {
    expect(startPad(ctx([medewerker]), magazijn)).toBe("/magazijn/overzicht");
    expect(startPad(ctx([chauffeur]), magazijn)).toBe("/transport/overzicht");
  });

  it("laat iemand met meer portalen kiezen", () => {
    expect(startPad(ctx([eigenaar]), magazijn)).toBe("/portalen");
  });

  it("geeft null als er voor deze rol nog niets gebouwd is", () => {
    const winkel = lid("kassamedewerker", "winkel", "winkel", {}, "org-w");
    expect(startSlug(ctx([winkel]), magazijn, "winkel")).toBeNull();
  });

  it("weet waar een magazijnmedewerker van een groothandel naar terug kan", () => {
    expect(thuisVoorMagazijn(ctx([eigenaar]), magazijn)).toBe("groothandel");
    expect(thuisVoorMagazijn(ctx([medewerker]), magazijn)).toBeNull();
  });
});

describe("adressen", () => {
  it("leest portaal en scherm uit het adres", () => {
    expect(leesPad("/")).toEqual({ soort: "start" });
    expect(leesPad(null)).toEqual({ soort: "start" });
    expect(leesPad("/portalen")).toEqual({ soort: "portalen" });
    expect(leesPad("/account")).toEqual({ soort: "account" });
    expect(leesPad("/it")).toEqual({ soort: "portaal", portaal: "it", slug: null });
    expect(leesPad("/magazijn/mijn-taken")).toEqual({ soort: "portaal", portaal: "magazijn", slug: "mijn-taken" });
    expect(leesPad("/bestaat-niet")).toEqual({ soort: "onbekend" });
  });

  it("stuurt oude adressen naar hun nieuwe plek", () => {
    expect(leesPad("/beheer")).toEqual({ soort: "oud", naar: "/it/organisaties" });
    expect(leesPad("/scanner")).toEqual({ soort: "oud", naar: "/magazijn/mijn-taken" });
  });

  it("vindt een scherm eerst in het huidige portaal en anders in een ander eigen portaal", () => {
    const c = ctx([eigenaar], true);
    expect(padNaarScherm(c, magazijn, "groothandel", "orders")).toBe("/groothandel/verkooporders");
    expect(padNaarScherm(c, magazijn, "groothandel", "plattegrond")).toBe("/magazijn/plattegrond");
    expect(padNaarScherm(c, magazijn, "magazijn", "scanner")).toBeNull();
  });
});
