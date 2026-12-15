// Wat dit doet: test welke MANET-schermen bij welke rechten horen. Fictieve gebruikers, geen echte gegevens.

import { describe, expect, it } from "vitest";
import type { Context, Lidmaatschap, Magazijn, Niveau } from "./api";
import { heeftManet, padVoor, paginaUitPad, toegestanePaginas } from "./menu";

const magazijn: Magazijn = {
  id: "m1", code: "VB-DC", naam: "Voorbeeldmagazijn", uitvoerder_id: "org-dc",
  testmodus: true, controle_na_picken: true, heeft_plattegrond: true,
};

function lid(rol_code: string, rechten: Record<string, Niveau>, organisatie_id = "org-dc"): Lidmaatschap {
  return { organisatie_id, organisatie: "Voorbeeld", soort: "groothandel", testmodus: true, rol_code, rol: rol_code, groep: "magazijn", rechten };
}

function ctx(lidmaatschappen: Lidmaatschap[], platformbeheerder = false): Context {
  return { gebruiker_id: "u1", profiel: null, platformbeheerder, lidmaatschappen, magazijnen: [magazijn] };
}

describe("toegestanePaginas", () => {
  it("geeft een gebruiker zonder rol alleen het overzicht", () => {
    expect(toegestanePaginas(ctx([]), magazijn)).toEqual(["overzicht"]);
  });

  it("geeft de platformbeheerder het inrichtscherm, ook zonder rol", () => {
    expect(toegestanePaginas(ctx([], true), null)).toEqual(["overzicht", "beheer"]);
  });

  it("geeft een medewerker plattegrond en scanner, maar geen orders of beheer", () => {
    const p = toegestanePaginas(ctx([lid("magazijn_medewerker", { plattegrond: "eigen_taken", taak_uitvoeren: "eigen_taken" })]), magazijn);
    expect(p).toEqual(["overzicht", "plattegrond", "scanner"]);
  });

  it("toont geen plattegrond en taken zonder magazijn", () => {
    const p = toegestanePaginas(ctx([lid("magazijn_manager", { plattegrond: "wijzigen", magazijntaken: "wijzigen" })]), null);
    expect(p).toEqual(["overzicht"]);
  });

  it("geeft transport bij alleen docks_planning", () => {
    const p = toegestanePaginas(ctx([lid("planner_dispatcher", { docks_planning: "bekijken" })]), magazijn);
    expect(p).toContain("transport");
  });
});

describe("adressen", () => {
  it("leest de pagina uit het adres", () => {
    expect(paginaUitPad("/")).toBe("overzicht");
    expect(paginaUitPad("/scanner")).toBe("scanner");
    expect(paginaUitPad("/taken/123")).toBe("taken");
    expect(paginaUitPad("/bestaat-niet")).toBe("overzicht");
    expect(paginaUitPad(null)).toBe("overzicht");
  });

  it("maakt het adres voor een pagina", () => {
    expect(padVoor("overzicht")).toBe("/");
    expect(padVoor("taken")).toBe("/taken");
  });
});

describe("heeftManet", () => {
  it("is waar voor de platformbeheerder of iemand met een rol", () => {
    expect(heeftManet({ platformbeheerder: true, lidmaatschappen: [] })).toBe(true);
    expect(heeftManet({ platformbeheerder: false, lidmaatschappen: [lid("chauffeur", {})] })).toBe(true);
    expect(heeftManet({ platformbeheerder: false, lidmaatschappen: [] })).toBe(false);
    expect(heeftManet(null)).toBe(false);
  });
});
