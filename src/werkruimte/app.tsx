"use client";

// Wat dit doet: de MANET-app op zijn eigen site. Eerst kijken of je ingelogd bent:
//   - nog helemaal geen account (ingebouwde database): het eerste account maken, dat wordt platformbeheerder;
//   - niet ingelogd: inloggen;
//   - ingelogd: je eigen portaal (zoals in de schermvoorbeelden), met het menu links in de kleur van dat portaal
//     (op tablet en scanner achter de knop Menu) en het scherm dat bij het adres hoort. Wie meer portalen heeft,
//     kiest bij Alle portalen. De platformbeheerder komt na het inloggen meteen in het Portaal IT-eigenaar.
// Rechten komen altijd uit de database; het menu laat alleen niet zien wat toch niet mag.

import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { api, type Context, type Magazijn } from "./lib/api";
import { LOKAAL, lokaalVerzoek, sb } from "./lib/supabase";
import { useGekozenMagazijn, useManetContext } from "./lib/context";
import { zetGebruiker } from "./lib/wachtrij";
import {
  heeftManet, leesPad, lidmaatschappenIn, magScherm, padVoor, PORTALEN, portalenVoor, startPad, startSlug, thuisVoorMagazijn,
  vindItem, zichtbareGroepen, type PortaalId,
} from "./lib/menu";
import { Kop, Melding } from "./components/ui";
import { Logo } from "./components/logo";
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
  if (sessie === undefined) return <div className="laadscherm" role="status">MANET laden…</div>;
  // Al ingelogd (bijvoorbeeld na herladen): dan is de vraag "is er al een account?" niet nodig.
  if (sessie) return <Schil sessie={sessie} />;
  if (eersteNodig === null) return <div className="laadscherm" role="status">MANET laden…</div>;
  return eersteNodig ? <EersteAccount /> : <Inloggen />;
}

function Losstaand({ children }: { children: ReactNode }) {
  return (
    <main className="los">
      <div className="los-kaart">
        <div className="merk-groot"><Logo hoogte={48} /><span>Groothandel, magazijn en transport</span></div>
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

const kleurVan = (p: PortaalId) => ({ "--acc": PORTALEN[p].kleur.acc, "--accd": PORTALEN[p].kleur.accd, "--soft": PORTALEN[p].kleur.soft }) as CSSProperties;
const uniek = (xs: string[]) => [...new Set(xs)];

function Schil({ sessie }: { sessie: Session }) {
  const gebruikerId = sessie.user.id;
  const { ctx, fout, ververs } = useManetContext(gebruikerId);
  const gekozen = useGekozenMagazijn();
  const pad = usePathname() ?? "/";
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [laatste, setLaatste] = useState<PortaalId | null>(null);
  const toegang = heeftManet(ctx);

  useEffect(() => { setMenuOpen(false); }, [pad]);
  // De scannerwachtrij verstuurt alleen boekingen van wie nu is ingelogd (pooltoestellen wisselen van hand).
  useEffect(() => { zetGebruiker(gebruikerId); }, [gebruikerId]);
  // Een profiel (alleen de weergavenaam) maken we pas als iemand echt iets in MANET te doen heeft.
  useEffect(() => { if (toegang) void api.zorgVoorProfiel().catch(() => undefined); }, [toegang]);

  const magazijn = ctx ? (ctx.magazijnen.find((m) => m.id === gekozen) ?? ctx.magazijnen[0] ?? null) : null;
  const route = leesPad(pad);
  const mijn = ctx ? portalenVoor(ctx, magazijn) : [];

  // Doorsturen: de startpagina, oude adressen, onbekende adressen en een portaal zonder scherm in het adres.
  let doel: string | null = null;
  if (ctx) {
    if (route.soort === "start" || route.soort === "onbekend") doel = startPad(ctx, magazijn);
    else if (route.soort === "oud") doel = route.naar === "/" ? startPad(ctx, magazijn) : route.naar;
    else if (route.soort === "portaal" && route.slug === null && mijn.includes(route.portaal)) {
      const s = startSlug(ctx, magazijn, route.portaal);
      if (s) doel = padVoor(route.portaal, s);
    }
  }
  useEffect(() => { if (doel && doel !== pad) router.replace(doel); }, [doel, pad, router]);
  const hierPortaal = route.soort === "portaal" && mijn.includes(route.portaal) ? route.portaal : null;
  useEffect(() => { if (hierPortaal) setLaatste(hierPortaal); }, [hierPortaal]);

  const naam = ctx?.profiel?.weergavenaam ?? sessie.user.email ?? "";
  const email = sessie.user.email ?? "";

  if (fout) {
    return (
      <Losstaand>
        <Melding soort="err">Kon je MANET-gegevens niet laden: {fout}</Melding>
        <button className="m-knop licht" onClick={() => void sb().auth.signOut()}>Uitloggen</button>
      </Losstaand>
    );
  }
  if (!ctx || (doel && doel !== pad)) return <div className="laadscherm" role="status">MANET laden…</div>;

  if (route.soort === "portalen") return <KiesPortaal ctx={ctx} magazijn={magazijn} mijn={mijn} naam={naam} />;

  const schil = (portaal: PortaalId, actief: string | null, inhoud: ReactNode) => (
    <PortaalSchil ctx={ctx} magazijn={magazijn} portaal={portaal} actief={actief} naam={naam} email={email}
      menuOpen={menuOpen} setMenuOpen={setMenuOpen} opAccount={route.soort === "account"}>
      {inhoud}
    </PortaalSchil>
  );

  if (route.soort === "account") {
    const p = laatste && mijn.includes(laatste) ? laatste : mijn[0];
    const inhoud = <MijnAccount sessie={sessie} naam={naam} />;
    if (p) return schil(p, null, inhoud);
    return <Losstaand>{inhoud}<p style={{ marginTop: 16 }}><Link href="/portalen">Terug</Link></p></Losstaand>;
  }

  if (route.soort !== "portaal") return <div className="laadscherm" role="status">MANET laden…</div>;
  const portaal = route.portaal;
  if (!mijn.includes(portaal)) {
    return (
      <Losstaand>
        <h1>{PORTALEN[portaal].titel}</h1>
        <Melding soort="warn">Dit portaal hoort niet bij jouw account. Alleen de platformbeheerder geeft rollen.</Melding>
        <Link className="m-knop" href="/portalen">Naar je portalen</Link>
      </Losstaand>
    );
  }
  if (route.slug === null) {
    return schil(portaal, null, (
      <>
        <Kop titel={PORTALEN[portaal].titel} uitleg={PORTALEN[portaal].omschrijving} />
        <Melding soort="info">Voor jouw rol zijn in dit portaal nog geen schermen gebouwd. De onderdelen met Later in het menu volgen.</Melding>
      </>
    ));
  }
  const item = vindItem(portaal, route.slug);
  if (!item?.scherm || !magScherm(ctx, magazijn, portaal, item.scherm)) {
    const start = startSlug(ctx, magazijn, portaal);
    return schil(portaal, null, (
      <>
        <Kop titel={item?.naam ?? "Onbekend scherm"} />
        <Melding soort="warn">Dit scherm hoort niet bij jouw rol of bij dit magazijn.</Melding>
        {start && <Link className="m-knop" href={padVoor(portaal, start)}>Naar het begin van dit portaal</Link>}
      </>
    ));
  }
  return schil(portaal, route.slug, <Werkruimte ctx={ctx} magazijn={magazijn} portaal={portaal} item={item} ververs={ververs} />);
}

/** Taalknoppen zoals in de schermvoorbeelden. Alleen Nederlands is er; de andere talen zijn nog niet vertaald. */
function Talen({ licht = false }: { licht?: boolean }) {
  return (
    <div className={`talen${licht ? " licht" : ""}`} role="group" aria-label="Taal">
      <span className="taal aan" aria-current="true">NL</span>
      {["FR", "EN", "AR"].map((t) => <span key={t} className="taal" title="Nog niet vertaald">{t}<span className="vh"> (nog niet vertaald)</span></span>)}
    </div>
  );
}

function PortaalSchil({ ctx, magazijn, portaal, actief, naam, email, menuOpen, setMenuOpen, opAccount, children }: {
  ctx: Context; magazijn: Magazijn | null; portaal: PortaalId; actief: string | null; naam: string; email: string;
  menuOpen: boolean; setMenuOpen: (open: boolean) => void; opAccount: boolean; children: ReactNode;
}) {
  const P = PORTALEN[portaal];
  const groepen = zichtbareGroepen(ctx, magazijn, portaal);
  const thuis = portaal === "magazijn" ? thuisVoorMagazijn(ctx, magazijn) : null;
  const leden = lidmaatschappenIn(ctx, magazijn, portaal);
  const org = portaal === "it" ? "Platformbeheer" : uniek(leden.map((l) => l.organisatie)).join(", ");
  const rol = portaal === "it" ? "platformbeheerder" : uniek(leden.map((l) => l.rol)).join(", ");
  const scope = portaal === "it" ? "Alleen jij beheert organisaties, accounts en rollen." : "Je ziet alleen gegevens van je eigen organisatie.";

  return (
    <div className="app" style={kleurVan(portaal)} data-portaal={portaal}>
      <header className="balk">
        <span className="merk-klein"><Logo licht alleenTeken hoogte={26} />{P.kort}</span>
        <button type="button" className="menu-knop" aria-expanded={menuOpen} aria-controls="hoofdmenu" onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? "Sluiten" : "Menu"}
        </button>
      </header>
      <nav id="hoofdmenu" className={`zijbalk${menuOpen ? " open" : ""}`} aria-label="Hoofdmenu">
        <div className="merk"><Logo licht hoogte={44} /></div>
        <Link className="terug" href="/portalen">Alle portalen</Link>
        {thuis && <Link className="terug" href={padVoor(thuis, startSlug(ctx, magazijn, thuis))}>Naar {PORTALEN[thuis].titel}</Link>}
        <div className="portaal-titel">{P.titel}</div>
        {groepen.map((g) => (
          <div key={g.kop || "begin"} className={`groep${g.onder ? " onderaan" : ""}${g.items.every((i) => !i.scherm && !i.naar) ? " alleen-later" : ""}`}>
            {g.kop && <div className="kopje">{g.kop}</div>}
            <ul>
              {g.items.map((i) => (
                <li key={i.naam} className={!i.scherm && !i.naar ? "later-li" : undefined}>
                  {i.scherm && i.slug ? (
                    <Link href={padVoor(portaal, i.slug)} aria-current={!opAccount && actief === i.slug ? "page" : undefined}>{i.naam}</Link>
                  ) : i.naar ? (
                    <Link href={padVoor(i.naar, i.naarSlug ?? startSlug(ctx, magazijn, i.naar))}>{i.naam}</Link>
                  ) : (
                    <span className="nog-niet">{i.naam}<span className="later" aria-hidden="true">Later</span><span className="vh"> (nog niet gebouwd)</span></span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="voet">
          <Talen />
          <div className="org">{org}{portaal === "magazijn" && magazijn ? <span>{magazijn.naam}</span> : null}</div>
          <div className="rol">Rol: {rol}</div>
          <div className="scope">{scope}</div>
        </div>
        <div className="onder">
          <div className="wie"><strong>{naam}</strong>{naam !== email && <span>{email}</span>}</div>
          <Link href="/account" aria-current={opAccount ? "page" : undefined}>Mijn account</Link>
          <button type="button" onClick={() => void sb().auth.signOut()}>Uitloggen</button>
          {LOKAAL && <p className="db">Ingebouwde database op deze computer</p>}
        </div>
      </nav>
      <main className="inhoud">{children}</main>
    </div>
  );
}

/** Kies je portaal: alle portalen waar deze gebruiker toegang toe heeft, elk in de eigen kleur. */
function KiesPortaal({ ctx, magazijn, mijn, naam }: { ctx: Context; magazijn: Magazijn | null; mijn: PortaalId[]; naam: string }) {
  useEffect(() => { document.title = "Kies je portaal · MANET"; }, []);
  return (
    <main className="kies">
      <div className="kies-balk">
        <Logo hoogte={40} />
        <div className="kies-wie">
          <span>{naam}</span>
          {mijn.length > 0 && <Link href="/account">Mijn account</Link>}
          <button type="button" className="m-knop licht" onClick={() => void sb().auth.signOut()}>Uitloggen</button>
        </div>
      </div>
      <Kop titel="Kies je portaal" uitleg="Na het inloggen kom je automatisch in je eigen portaal. Hier staan alle portalen waar jij toegang toe hebt." />
      <Talen licht />
      {mijn.length === 0 ? (
        <Melding soort="info">Je account heeft nog geen rol in MANET. Alleen de platformbeheerder geeft rollen.</Melding>
      ) : (
        <div className="portaal-kaarten">
          {mijn.map((p) => {
            const leden = lidmaatschappenIn(ctx, magazijn, p);
            const rollen = p === "it" ? "Platformbeheerder" : uniek(leden.map((l) => `${l.rol} bij ${l.organisatie}`)).join(", ");
            return (
              <section key={p} className="portaal-kaart" style={kleurVan(p)} aria-labelledby={`kaart-${p}`}>
                <h2 id={`kaart-${p}`}>{PORTALEN[p].kort}</h2>
                <p>{PORTALEN[p].omschrijving}</p>
                <p className="sub">Jouw rol: {rollen || "via je organisatie"}</p>
                <Link className="m-knop" href={padVoor(p, startSlug(ctx, magazijn, p))} aria-label={`Open ${PORTALEN[p].titel}`}>Open portaal</Link>
              </section>
            );
          })}
        </div>
      )}
    </main>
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
