// Wat dit doet: bepaalt welke MANET-schermen iemand mag openen. De database controleert elke handeling
// zelf ook (RLS en de functies in het schema manet); dit menu laat alleen niet zien wat toch niet mag.

import { MAG, niveau, type Context, type Magazijn } from "./api";

export type Pagina = "overzicht" | "plattegrond" | "taken" | "scanner" | "orders" | "transport" | "producten" | "beheer";

export const PAGINAS: Pagina[] = ["overzicht", "plattegrond", "taken", "scanner", "orders", "transport", "producten", "beheer"];

export const TITEL: Record<Pagina, string> = {
  overzicht: "Overzicht",
  plattegrond: "Plattegrond",
  taken: "Taken",
  scanner: "Scanner",
  orders: "Orders",
  transport: "Docks en transport",
  producten: "Producten en leveranciers",
  beheer: "Inrichten en accounts",
};

/** Leest de pagina uit het adres /<pagina> (MANET heeft zijn eigen site). Een onbekend adres wordt het overzicht. */
export function paginaUitPad(pad: string | null | undefined): Pagina {
  const deel = (pad ?? "").replace(/^\/+/, "").split("/")[0] ?? "";
  return (PAGINAS as string[]).includes(deel) ? (deel as Pagina) : "overzicht";
}

export function padVoor(p: Pagina): string {
  return p === "overzicht" ? "/" : `/${p}`;
}

/** De schermen die bij de rechten van deze gebruiker en het gekozen magazijn horen, in menuvolgorde. */
export function toegestanePaginas(ctx: Context, magazijn: Magazijn | null): Pagina[] {
  const org = magazijn?.uitvoerder_id;
  const mag = (recht: string, min: number) => niveau(ctx, recht, org) >= min || niveau(ctx, recht) >= min;
  const menu: [Pagina, boolean][] = [
    ["overzicht", true],
    ["plattegrond", Boolean(magazijn) && mag("plattegrond", MAG.eigen)],
    ["taken", Boolean(magazijn) && mag("magazijntaken", MAG.bekijken)],
    ["scanner", niveau(ctx, "taak_uitvoeren") >= MAG.eigen],
    ["orders", niveau(ctx, "verkooporders") >= MAG.bekijken],
    ["transport", niveau(ctx, "transport") >= MAG.bekijken || niveau(ctx, "docks_planning") >= MAG.bekijken],
    ["producten", niveau(ctx, "assortiment") >= MAG.bekijken],
    ["beheer", ctx.platformbeheerder],
  ];
  return menu.filter(([, ok]) => ok).map(([p]) => p);
}

/** Heeft deze gebruiker iets in MANET te doen? Platformbeheerder, of minstens één actieve rol. */
export function heeftManet(ctx: Pick<Context, "platformbeheerder" | "lidmaatschappen"> | null): boolean {
  return Boolean(ctx && (ctx.platformbeheerder || ctx.lidmaatschappen.length > 0));
}
