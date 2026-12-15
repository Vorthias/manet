"use client";

// Wat dit doet: de werkruimte van MANET binnen Vorth. Het adres /manet/<scherm> bepaalt welk scherm je ziet;
// het menu staat in de zijbalk van Vorth (src/manet/nav.tsx). Inloggen en uitloggen doet Vorth zelf.
// Bovenaan staan je rechten apart: platformbeheer los van je rol bij een organisatie.

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api } from "./lib/api";
import { kiesMagazijn, useGekozenMagazijn, useManetContext } from "./lib/context";
import { zetGebruiker } from "./lib/wachtrij";
import { heeftManet, padVoor, paginaUitPad, TITEL, toegestanePaginas, type Pagina } from "./lib/menu";
import { Melding } from "./components/ui";
import { Overzicht, dashboardsVoor, DASH_NAAM, type Dashboard } from "./schermen/overzicht";
import { PlattegrondPagina } from "./schermen/plattegrond";
import { Taken } from "./schermen/taken";
import { Scanner } from "./schermen/scanner";
import { Orders } from "./schermen/orders";
import { Transport } from "./schermen/transport";
import { Producten } from "./schermen/producten";
import { Beheer } from "./schermen/beheer";

function useSmal() {
  const [smal, setSmal] = useState(() => window.matchMedia("(max-width: 760px)").matches);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 760px)");
    const f = () => setSmal(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return smal;
}

export default function Werkruimte({ gebruikerId }: { gebruikerId: string }) {
  const { ctx, fout, ververs } = useManetContext(gebruikerId);
  const pad = usePathname();
  const router = useRouter();
  const gekozen = useGekozenMagazijn();
  const [dash, setDash] = useState<Dashboard | null>(null);
  const smal = useSmal();
  const toegang = heeftManet(ctx);

  // De scannerwachtrij verstuurt alleen boekingen van wie nu is ingelogd (pooltoestellen wisselen van hand).
  useEffect(() => { zetGebruiker(gebruikerId); }, [gebruikerId]);

  // Een profiel (alleen de weergavenaam) maken we pas als iemand echt iets in MANET te doen heeft.
  useEffect(() => {
    if (toegang) void api.zorgVoorProfiel().catch(() => undefined);
  }, [toegang]);

  if (fout) return <Melding soort="err">Kon je MANET-gegevens niet laden: {fout}</Melding>;
  if (!ctx) return <div className="skel" style={{ height: 160 }} aria-label="Laden" />;

  if (!toegang) {
    return (
      <>
        <div className="kop"><div><h1>MANET</h1><p>Groothandel, magazijn en transport</p></div></div>
        <Melding soort="info">Je account heeft nog geen rol in MANET. Alleen de platformbeheerder geeft rollen.</Melding>
      </>
    );
  }

  const magazijn = ctx.magazijnen.find((m) => m.id === gekozen) ?? ctx.magazijnen[0] ?? null;
  const dashboards = dashboardsVoor(ctx);
  const actiefDash = dash && dashboards.includes(dash) ? dash : dashboards[0];
  const toegestaan = toegestanePaginas(ctx, magazijn);
  const gevraagd = paginaUitPad(pad);
  const huidig: Pagina = toegestaan.includes(gevraagd) ? gevraagd : "overzicht";
  const ga = (p: Pagina) => router.push(padVoor(p));
  const test = ctx.lidmaatschappen.some((l) => l.testmodus) || Boolean(magazijn?.testmodus);

  return (
    <>
      {test && (
        <div className="testband" role="status">
          Testmodus: fictieve gegevens. Niets hiervan is echte voorraad, echte klant of echte order.
        </div>
      )}
      <div className="kop">
        <div>
          <h1>{huidig === "overzicht" && actiefDash ? DASH_NAAM[actiefDash] : TITEL[huidig]}</h1>
          {magazijn && huidig !== "producten" && huidig !== "beheer" && <p>{magazijn.naam}</p>}
          <div className="rechten" aria-label="Jouw rechten">
            {ctx.platformbeheerder && <span className="pil platform">Platformbeheerder</span>}
            {ctx.lidmaatschappen.map((l) => (
              <span key={l.organisatie_id + l.rol_code} className="pil eigenaar">{l.rol} · {l.organisatie}</span>
            ))}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {ctx.magazijnen.length > 1 && (
            <select aria-label="Magazijn" value={magazijn?.id} onChange={(e) => kiesMagazijn(e.target.value)} style={{ width: "auto" }}>
              {ctx.magazijnen.map((m) => <option key={m.id} value={m.id}>{m.naam}</option>)}
            </select>
          )}
          {huidig === "overzicht" && dashboards.length > 1 && (
            <div className="filters" role="group" aria-label="Dashboard" style={{ margin: 0 }}>
              {dashboards.map((d) => (
                <button key={d} aria-pressed={d === actiefDash} onClick={() => setDash(d)}>{DASH_NAAM[d]}</button>
              ))}
            </div>
          )}
        </div>
      </div>

      {gevraagd !== huidig && (
        <Melding soort="warn">Het scherm {TITEL[gevraagd]} hoort niet bij jouw rol of bij dit magazijn. Je ziet het overzicht.</Melding>
      )}

      {huidig === "overzicht" && (actiefDash
        ? <Overzicht ctx={ctx} magazijn={magazijn} dashboard={actiefDash} ga={ga} />
        : <Melding soort="info">Je account heeft nog geen actieve rol. De platformbeheerder keurt rollen goed.</Melding>)}
      {huidig === "plattegrond" && magazijn && <PlattegrondPagina ctx={ctx} magazijn={magazijn} compact={smal} />}
      {huidig === "taken" && magazijn && <Taken ctx={ctx} magazijn={magazijn} />}
      {huidig === "scanner" && <Scanner />}
      {huidig === "orders" && <Orders ctx={ctx} />}
      {huidig === "transport" && <Transport ctx={ctx} magazijn={magazijn} />}
      {huidig === "producten" && <Producten ctx={ctx} />}
      {huidig === "beheer" && <Beheer naInrichten={ververs} />}

      <p className="hint" style={{ marginTop: 24 }}>Taal: Nederlands. Frans, Engels en Arabisch volgen.</p>
    </>
  );
}
