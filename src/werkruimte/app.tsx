"use client";

// Wat dit doet: de MANET-app op zijn eigen site. Eerst kijken of je ingelogd bent:
//   - nog helemaal geen account (ingebouwde database): het eerste account maken, dat wordt platformbeheerder;
//   - niet ingelogd: inloggen;
//   - ingelogd: het menu links (op tablet en scanner achter de knop Menu) en het scherm dat bij het adres hoort.
// Rechten komen altijd uit de database; het menu laat alleen niet zien wat toch niet mag.

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { LOKAAL, lokaalVerzoek, sb } from "./lib/supabase";
import { useGekozenMagazijn, useManetContext } from "./lib/context";
import { heeftManet, padVoor, TITEL, toegestanePaginas, type Pagina } from "./lib/menu";
import { Melding } from "./components/ui";
import Werkruimte from "./werkruimte";

type SessieAntwoord = { access_token: string; refresh_token: string };

function netjes(e: unknown): string {
  const m = (e as Error)?.message ?? String(e);
  if (/fetch|network|load failed/i.test(m)) return "Geen verbinding met MANET. Draait npm run dev nog?";
  return m;
}

export default function App() {
  const [sessie, setSessie] = useState<Session | null | undefined>(undefined);
  const [eersteNodig, setEersteNodig] = useState<boolean | null>(LOKAAL ? null : false);
  const [fout, setFout] = useState<string | null>(null);

  useEffect(() => {
    const { data } = sb().auth.onAuthStateChange((_gebeurtenis, s) => setSessie(s));
    return () => data.subscription.unsubscribe();
  }, []);

  // Is er al een account? Opnieuw vragen zodra je niet (meer) ingelogd bent, bijvoorbeeld na uitloggen.
  const ingelogd = sessie === undefined ? null : Boolean(sessie);
  useEffect(() => {
    if (!LOKAAL || ingelogd) return;
    let weg = false;
    lokaalVerzoek<{ nodig: boolean }>("eerste-account")
      .then((r) => { if (!weg) setEersteNodig(r.nodig); })
      .catch((e) => { if (!weg) setFout(netjes(e)); });
    return () => { weg = true; };
  }, [ingelogd]);

  if (fout) return <Losstaand><Melding soort="err">{fout}</Melding></Losstaand>;
  if (sessie === undefined || eersteNodig === null) return <div className="laadscherm" role="status">MANET laden…</div>;
  if (!sessie) return eersteNodig ? <EersteAccount /> : <Inloggen />;
  return <Schil sessie={sessie} />;
}

function Losstaand({ children }: { children: ReactNode }) {
  return (
    <main className="los">
      <div className="los-kaart">
        <div className="merk-groot">MANET<span>Groothandel, magazijn en transport</span></div>
        {children}
      </div>
    </main>
  );
}

function DatabaseRegel() {
  return LOKAAL
    ? <p className="hint">Ingebouwde database op deze computer. Alles blijft op deze Mac, in de map .lokale-database.</p>
    : null;
}

function Inloggen() {
  const [email, setEmail] = useState("");
  const [wachtwoord, setWachtwoord] = useState("");
  const [bezig, setBezig] = useState(false);
  const [fout, setFout] = useState<string | null>(null);

  const verstuur = async (e: FormEvent) => {
    e.preventDefault();
    setBezig(true);
    setFout(null);
    const { error } = await sb().auth.signInWithPassword({ email: email.trim(), password: wachtwoord });
    setBezig(false);
    if (error) setFout(netjes(error));
  };

  return (
    <Losstaand>
      <h1>Inloggen</h1>
      {fout && <Melding soort="err">{fout}</Melding>}
      <form onSubmit={verstuur} style={{ marginTop: 14 }}>
        <div className="m-veld"><label htmlFor="li-email">E-mailadres</label>
          <input id="li-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" autoFocus /></div>
        <div className="m-veld"><label htmlFor="li-ww">Wachtwoord</label>
          <input id="li-ww" type="password" value={wachtwoord} onChange={(e) => setWachtwoord(e.target.value)} required autoComplete="current-password" /></div>
        <button className="m-knop" style={{ width: "100%" }} disabled={bezig}>{bezig ? "Bezig…" : "Inloggen"}</button>
      </form>
      <p className="hint" style={{ marginTop: 14 }}>Wachtwoord vergeten? De platformbeheerder zet een nieuw wachtwoord voor je.</p>
      <DatabaseRegel />
    </Losstaand>
  );
}

function EersteAccount() {
  const [email, setEmail] = useState("");
  const [naam, setNaam] = useState("");
  const [wachtwoord, setWachtwoord] = useState("");
  const [herhaal, setHerhaal] = useState("");
  const [bezig, setBezig] = useState(false);
  const [fout, setFout] = useState<string | null>(null);

  const verstuur = async (e: FormEvent) => {
    e.preventDefault();
    if (wachtwoord !== herhaal) { setFout("De twee wachtwoorden zijn niet gelijk."); return; }
    setBezig(true);
    setFout(null);
    try {
      const s = await lokaalVerzoek<SessieAntwoord>("eerste-account", { email, naam, wachtwoord });
      const { error } = await sb().auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token });
      if (error) throw error;
    } catch (err) {
      setFout(netjes(err));
      setBezig(false);
    }
  };

  return (
    <Losstaand>
      <h1>Eerste account maken</h1>
      <Melding soort="info">
        Er is nog geen account. Dit eerste account wordt de <strong>platformbeheerder</strong>: daarmee richt je MANET in en
        maak je de accounts voor je medewerkers. Dit scherm verschijnt maar één keer.
      </Melding>
      {fout && <Melding soort="err">{fout}</Melding>}
      <form onSubmit={verstuur}>
        <div className="m-veld"><label htmlFor="ea-naam">Je naam</label>
          <input id="ea-naam" value={naam} onChange={(e) => setNaam(e.target.value)} required autoComplete="name" autoFocus /></div>
        <div className="m-veld"><label htmlFor="ea-email">E-mailadres</label>
          <input id="ea-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
          <div className="hint">Hiermee log je in. Er wordt geen e-mail verstuurd.</div></div>
        <div className="m-veld"><label htmlFor="ea-ww">Wachtwoord</label>
          <input id="ea-ww" type="password" value={wachtwoord} onChange={(e) => setWachtwoord(e.target.value)} required minLength={10} autoComplete="new-password" />
          <div className="hint">Minstens 10 tekens.</div></div>
        <div className="m-veld"><label htmlFor="ea-ww2">Wachtwoord nog een keer</label>
          <input id="ea-ww2" type="password" value={herhaal} onChange={(e) => setHerhaal(e.target.value)} required minLength={10} autoComplete="new-password" /></div>
        <button className="m-knop" style={{ width: "100%" }} disabled={bezig}>{bezig ? "Bezig…" : "Account maken"}</button>
      </form>
      <DatabaseRegel />
    </Losstaand>
  );
}

function Schil({ sessie }: { sessie: Session }) {
  const gebruikerId = sessie.user.id;
  const { ctx } = useManetContext(gebruikerId);
  const gekozen = useGekozenMagazijn();
  const pad = usePathname() ?? "/";
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => { setMenuOpen(false); }, [pad]);

  const magazijn = ctx ? (ctx.magazijnen.find((m) => m.id === gekozen) ?? ctx.magazijnen[0] ?? null) : null;
  const schermen: Pagina[] = ctx && heeftManet(ctx) ? toegestanePaginas(ctx, magazijn) : ["overzicht"];
  const opAccount = pad === "/account";
  const hier = (p: Pagina) => (p === "overzicht" ? pad === "/" : pad === padVoor(p) || pad.startsWith(`${padVoor(p)}/`));
  const naam = ctx?.profiel?.weergavenaam ?? sessie.user.email ?? "";

  return (
    <div className="app">
      <header className="balk">
        <span className="merk-klein">MANET</span>
        <button type="button" className="menu-knop" aria-expanded={menuOpen} aria-controls="hoofdmenu" onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? "Sluiten" : "Menu"}
        </button>
      </header>
      <nav id="hoofdmenu" className={`zijbalk${menuOpen ? " open" : ""}`} aria-label="MANET">
        <div className="merk">MANET<span>Groothandel, magazijn en transport</span></div>
        <ul>
          {schermen.map((p) => (
            <li key={p}>
              <Link href={padVoor(p)} aria-current={!opAccount && hier(p) ? "page" : undefined}>{TITEL[p]}</Link>
            </li>
          ))}
        </ul>
        <div className="onder">
          <div className="wie"><strong>{naam}</strong>{naam !== sessie.user.email && <span>{sessie.user.email}</span>}</div>
          <Link href="/account" aria-current={opAccount ? "page" : undefined}>Mijn account</Link>
          <button type="button" onClick={() => void sb().auth.signOut()}>Uitloggen</button>
          {LOKAAL && <p className="db">Ingebouwde database op deze computer</p>}
        </div>
      </nav>
      <main className="inhoud">
        {opAccount ? <MijnAccount sessie={sessie} naam={naam} /> : <Werkruimte gebruikerId={gebruikerId} />}
      </main>
    </div>
  );
}

function MijnAccount({ sessie, naam }: { sessie: Session; naam: string }) {
  const [huidig, setHuidig] = useState("");
  const [nieuw, setNieuw] = useState("");
  const [herhaal, setHerhaal] = useState("");
  const [bezig, setBezig] = useState(false);
  const [melding, setMelding] = useState<{ soort: "ok" | "err"; tekst: string } | null>(null);

  const verstuur = async (e: FormEvent) => {
    e.preventDefault();
    if (nieuw !== herhaal) { setMelding({ soort: "err", tekst: "De twee nieuwe wachtwoorden zijn niet gelijk." }); return; }
    setBezig(true);
    setMelding(null);
    try {
      if (LOKAAL) {
        const s = await lokaalVerzoek<SessieAntwoord>("wachtwoord", { huidig, nieuw });
        const { error } = await sb().auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token });
        if (error) throw error;
      } else {
        const { error } = await sb().auth.updateUser({ password: nieuw });
        if (error) throw error;
      }
      setMelding({ soort: "ok", tekst: "Je wachtwoord is gewijzigd. Op andere apparaten log je opnieuw in." });
      setHuidig(""); setNieuw(""); setHerhaal("");
    } catch (err) {
      setMelding({ soort: "err", tekst: netjes(err) });
    }
    setBezig(false);
  };

  return (
    <>
      <div className="kop"><div><h1>Mijn account</h1><p>{naam} · {sessie.user.email}</p></div></div>
      {melding && <Melding soort={melding.soort}>{melding.tekst}</Melding>}
      <section className="kaart" style={{ maxWidth: 520 }}>
        <h2>Wachtwoord wijzigen</h2>
        <form onSubmit={verstuur} style={{ marginTop: 12 }}>
          {LOKAAL && (
            <div className="m-veld"><label htmlFor="ma-huidig">Huidig wachtwoord</label>
              <input id="ma-huidig" type="password" value={huidig} onChange={(e) => setHuidig(e.target.value)} required autoComplete="current-password" /></div>
          )}
          <div className="m-veld"><label htmlFor="ma-nieuw">Nieuw wachtwoord</label>
            <input id="ma-nieuw" type="password" value={nieuw} onChange={(e) => setNieuw(e.target.value)} required minLength={10} autoComplete="new-password" />
            <div className="hint">Minstens 10 tekens.</div></div>
          <div className="m-veld"><label htmlFor="ma-herhaal">Nieuw wachtwoord nog een keer</label>
            <input id="ma-herhaal" type="password" value={herhaal} onChange={(e) => setHerhaal(e.target.value)} required minLength={10} autoComplete="new-password" /></div>
          <button className="m-knop" disabled={bezig}>{bezig ? "Bezig…" : "Wachtwoord wijzigen"}</button>
        </form>
      </section>
    </>
  );
}
