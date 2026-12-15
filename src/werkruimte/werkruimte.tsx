"use client";

// Wat dit doet: toont het scherm dat bij het adres /<portaal>/<scherm> hoort, met de paginakop zoals in de
// schermvoorbeelden (grote titel, uitleg, keuzes rechts). Het menu en de portaalkleur staan in app.tsx.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Context, Magazijn } from "./lib/api";
import { kiesMagazijn } from "./lib/context";
import { dashboardsInPortaal, DASH_NAAM, type Dashboard } from "./lib/dashboards";
import { padNaarScherm, PORTALEN, type Item, type PortaalId, type Scherm } from "./lib/menu";
import { Kop, Pillen } from "./components/ui";
import { Overzicht } from "./schermen/overzicht";
import { PlattegrondPagina } from "./schermen/plattegrond";
import { Taken } from "./schermen/taken";
import { Scanner } from "./schermen/scanner";
import { Orders } from "./schermen/orders";
import { Transport } from "./schermen/transport";
import { Producten } from "./schermen/producten";
import { MijnRitten } from "./schermen/ritten";
import { ItScherm } from "./schermen/beheer";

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

const IT: Scherm[] = ["organisaties", "magazijnen", "accounts", "rollen", "integraties"];
const MET_MAGAZIJN: Scherm[] = ["plattegrond", "taken", "scanner", "transport"];

const UITLEG: Partial<Record<Scherm, string>> = {
  plattegrond: "Zones, docks en plekken. Kies een plek voor de details.",
  taken: "Taken in dit magazijn verdelen en volgen.",
  scanner: "Je eigen taken uitvoeren: locatie, artikel en aantal scannen.",
  orders: "Van bestelling tot afleverbewijs: controleren, vrijgeven en volgen.",
  transport: "Docks plannen, transportopdrachten maken en ritten uitzetten.",
  artikelen: "Je eigen artikelen met barcodes en prijzen. MANET verzint geen artikelen, prijzen of voorraad.",
  leveranciers: "Je leveranciers. Bestellen bij een leverancier gaat nooit automatisch.",
  ritten: "Alleen de ritten die aan jou zijn toegewezen.",
};
const DASH_UITLEG: Record<Dashboard, string> = {
  kantoor: "Orders per stap, van bestelling tot afleverbewijs. Kies een tegel om de orders te openen.",
  planning: "Docks en transportopdrachten op dit moment.",
  manager: "Het werk in dit magazijn op dit moment.",
  teamleider: "Het werk in dit magazijn op dit moment.",
  medewerker: "Je volgende taak. Open de scanner om te beginnen.",
  chauffeur: "De ritten die aan jou zijn toegewezen.",
  platform: "Platformbeheer.",
};

export default function Werkruimte({ ctx, magazijn, portaal, item, ververs }: {
  ctx: Context; magazijn: Magazijn | null; portaal: PortaalId; item: Item; ververs: () => void;
}) {
  const router = useRouter();
  const smal = useSmal();
  const [dash, setDash] = useState<Dashboard | null>(null);
  const scherm = item.scherm as Scherm;

  useEffect(() => {
    document.title = `${item.naam} · ${PORTALEN[portaal].kort} · MANET`;
  }, [item.naam, portaal]);

  if (IT.includes(scherm)) return <ItScherm scherm={scherm} naInrichten={ververs} />;

  const ga = (s: Scherm) => {
    const p = padNaarScherm(ctx, magazijn, portaal, s);
    if (p) router.push(p);
  };
  const dashboards = dashboardsInPortaal(ctx, portaal);
  const actiefDash = dash && dashboards.includes(dash) ? dash : dashboards[0];
  const test = ctx.lidmaatschappen.some((l) => l.testmodus) || Boolean(magazijn?.testmodus);
  const toonMagazijn = Boolean(magazijn) && (MET_MAGAZIJN.includes(scherm) || (scherm === "overzicht" && portaal !== "groothandel"));
  const uitleg = scherm === "overzicht" && actiefDash ? DASH_UITLEG[actiefDash]
    : item.slug === "bestellingen" ? "Je bestellingen bij de groothandel en hoe ver ze zijn." : UITLEG[scherm];

  return (
    <>
      {test && (
        <div className="testband" role="status">
          Testmodus: fictieve gegevens. Niets hiervan is echte voorraad, echte klant of echte order.
        </div>
      )}
      <Kop
        titel={item.naam}
        uitleg={uitleg}
        boven={toonMagazijn && magazijn ? <><span className="m-code">{magazijn.code}</span> {magazijn.naam}</> : undefined}
        acties={toonMagazijn && ctx.magazijnen.length > 1 ? (
          <div className="m-veld" style={{ margin: 0, minWidth: 220 }}>
            <label htmlFor="kies-magazijn">Magazijn</label>
            <select id="kies-magazijn" value={magazijn?.id} onChange={(e) => kiesMagazijn(e.target.value)}>
              {ctx.magazijnen.map((m) => <option key={m.id} value={m.id}>{m.naam}</option>)}
            </select>
          </div>
        ) : undefined}
      />

      {scherm === "overzicht" && dashboards.length > 1 && actiefDash && (
        <Pillen label="Overzicht voor" keuzes={dashboards.map((d) => ({ id: d, naam: DASH_NAAM[d] }))} waarde={actiefDash} kies={setDash} />
      )}

      {scherm === "overzicht" && actiefDash && <Overzicht ctx={ctx} magazijn={magazijn} dashboard={actiefDash} ga={ga} />}
      {scherm === "plattegrond" && magazijn && <PlattegrondPagina ctx={ctx} magazijn={magazijn} compact={smal} />}
      {scherm === "taken" && magazijn && <Taken ctx={ctx} magazijn={magazijn} />}
      {scherm === "scanner" && <Scanner />}
      {scherm === "orders" && <Orders ctx={ctx} />}
      {scherm === "transport" && <Transport ctx={ctx} magazijn={magazijn} />}
      {scherm === "artikelen" && <Producten ctx={ctx} deel="artikelen" />}
      {scherm === "leveranciers" && <Producten ctx={ctx} deel="leveranciers" />}
      {scherm === "ritten" && <MijnRitten />}
    </>
  );
}
