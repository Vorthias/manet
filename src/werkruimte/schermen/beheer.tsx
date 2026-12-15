// Wat dit doet: de schermen van het Portaal IT-eigenaar, alleen voor de platformbeheerder. Zoals in de
// schermvoorbeelden: losse pagina's voor Organisaties, Magazijnen, Accounts en aanvragen, Rollen en rechten en
// Integraties. Organisaties kunnen dit zelf niet: de database weigert het voor iedereen behalve de platformbeheerder.
// Er staat niets ingevuld: alle namen, codes en adressen komen van de eigenaar.

import { useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { api, type Aanvraag, type Beheer as BeheerData, type Niveau } from '../lib/api'
import { LOKAAL, lokaalVerzoek } from '../lib/supabase'
import { PORTALEN, portaalVan, type PortaalId, type Scherm } from '../lib/menu'
import { Kop, Laden, Leeg, Melding, Pil, Pillen, Tegels, tijd, useData } from '../components/ui'

const SOORT: Record<string, string> = { groothandel: 'Groothandel', leverancier: 'Leverancier', vervoerder: 'Transport & Logistiek', winkel: 'Winkel' }
const LAND: Record<string, string> = { NL: 'Nederland', MA: 'Marokko' }

type Uitkomst = { soort: 'ok' | 'err'; tekst: string } | null
type Doe = (werk: () => Promise<string>) => Promise<boolean>

/** Het scherm van het IT-portaal dat bij het adres hoort. */
export function ItScherm({ scherm, naInrichten }: { scherm: Scherm; naInrichten: () => void }) {
  switch (scherm) {
    case 'organisaties': return <OrganisatiesPagina naInrichten={naInrichten} />
    case 'magazijnen': return <MagazijnenPagina naInrichten={naInrichten} />
    case 'accounts': return <AccountsPagina naInrichten={naInrichten} />
    case 'rollen': return <RollenPagina />
    case 'integraties': return <IntegratiesPagina />
    default: return null
  }
}

/** Gegevens van het inrichten, plus: na elke handeling opnieuw ophalen, zodat menu en magazijnkeuze meteen kloppen. */
function useBeheer(naInrichten: () => void) {
  const data = useData(() => api.beheer(), [])
  const [uitkomst, setUitkomst] = useState<Uitkomst>(null)
  const doe: Doe = async (werk) => {
    try {
      const tekst = await werk()
      await data.ververs()
      naInrichten()
      setUitkomst({ soort: 'ok', tekst })
      return true
    } catch (e) {
      setUitkomst({ soort: 'err', tekst: (e as Error).message })
      return false
    }
  }
  return { data, doe, uitkomst }
}

function portaalVanSoort(soort: string): PortaalId | null {
  return portaalVan({ soort, groep: '' })
}

/** Soort organisatie als label in de kleur van het portaal. */
function Soort({ soort }: { soort: string }) {
  const p = portaalVanSoort(soort)
  const stijl = p ? ({ background: PORTALEN[p].kleur.soft, color: PORTALEN[p].kleur.acc } as CSSProperties) : undefined
  return <span className="pil" style={stijl}>{SOORT[soort] ?? soort}</span>
}

// ------------------------------------------------------------------ Organisaties

function OrganisatiesPagina({ naInrichten }: { naInrichten: () => void }) {
  const { data, doe, uitkomst } = useBeheer(naInrichten)
  const aanvragen = useData(() => api.aanvragen(), [])
  const [open, setOpen] = useState(false)
  const [zoek, setZoek] = useState('')
  const [filter, setFilter] = useState('alle')
  const d = data.data
  const orgs = d?.organisaties ?? []
  const personen = new Set((d?.leden ?? []).filter((l) => l.status === 'actief').map((l) => l.email)).size
  const tellen = (s: string) => orgs.filter((o) => o.soort === s).length
  const keuzes = [{ id: 'alle', naam: `Alle (${orgs.length})` }, ...Object.entries(SOORT).map(([id, naam]) => ({ id, naam: `${naam} (${tellen(id)})` }))]
  const lijst = orgs.filter((o) => (filter === 'alle' || o.soort === filter) && o.naam.toLowerCase().includes(zoek.trim().toLowerCase()))
  const formulierOpen = open || (d !== null && orgs.length === 0)

  return (
    <>
      <Kop
        titel="Organisaties"
        uitleg="Alle organisaties op MANET. Alleen jij maakt organisaties aan; elke organisatie krijgt het portaal van haar soort."
        acties={<button className="m-knop" aria-expanded={formulierOpen} onClick={() => setOpen(!open)}>Organisatie toevoegen</button>}
      />
      {uitkomst && <Melding soort={uitkomst.soort}>{uitkomst.tekst}</Melding>}
      <Laden fout={data.fout} bezig={data.bezig} leeg={!d} />
      {d && (
        <>
          <Tegels items={[
            { titel: 'Organisaties', waarde: orgs.length, sub: 'groothandel, leverancier, vervoerder, winkel' },
            { titel: 'Personen met een rol', waarde: personen, sub: 'met minstens één actieve rol' },
            { titel: 'Open aanvragen', waarde: aanvragen.data?.length ?? '-', sub: 'wachten op jou bij Accounts en aanvragen' },
            { titel: 'Magazijnen', waarde: d.magazijnen.length, sub: `${d.magazijnen.filter((m) => m.plattegrond).length} met plattegrond` },
          ]} />
          {formulierOpen && <NieuweOrganisatie doe={doe} klaar={() => setOpen(false)} />}
          <div className="zoekbalk">
            <div className="m-veld"><label htmlFor="org-zoek">Zoek op naam</label>
              <input id="org-zoek" type="search" value={zoek} onChange={(e) => setZoek(e.target.value)} placeholder="Typ om te zoeken" /></div>
            <Pillen label="Soort organisatie" keuzes={keuzes} waarde={filter} kies={setFilter} />
          </div>
          {orgs.length === 0 ? <div className="kaart"><Leeg>Nog geen organisaties. Begin met je eigen groothandel.</Leeg></div>
            : lijst.length === 0 ? <div className="kaart"><Leeg>Geen organisaties gevonden met deze zoekopdracht.</Leeg></div> : (
            <div className="t-wrap"><table className="t">
              <thead><tr><th>Organisatie</th><th>Soort</th><th>Portaal</th><th>Land</th><th>Actieve rollen</th><th>Status</th></tr></thead>
              <tbody>{lijst.map((o) => {
                const p = portaalVanSoort(o.soort)
                return (
                  <tr key={o.id}>
                    <td><strong>{o.naam}</strong> {o.testmodus && <Pil status="gepland">Testmodus</Pil>}</td>
                    <td><Soort soort={o.soort} /></td>
                    <td>{p ? PORTALEN[p].titel : '-'}</td>
                    <td>{o.land ? LAND[o.land] ?? o.land : '-'}</td>
                    <td>{o.leden}</td>
                    <td><Pil status={o.status} /></td>
                  </tr>
                )
              })}</tbody>
            </table></div>
          )}
        </>
      )}
    </>
  )
}

function NieuweOrganisatie({ doe, klaar }: { doe: Doe; klaar: () => void }) {
  const [naam, setNaam] = useState('')
  const [soort, setSoort] = useState('groothandel')
  const [land, setLand] = useState('NL')
  const bewaar = async (e: FormEvent) => {
    e.preventDefault()
    if (await doe(async () => { await api.maakOrganisatie({ naam, soort, land }); return `Organisatie ${naam.trim()} staat erin.` })) { setNaam(''); klaar() }
  }
  return (
    <section className="kaart" aria-label="Nieuwe organisatie">
      <h2>Nieuwe organisatie</h2>
      <form onSubmit={bewaar} className="raster" style={{ marginTop: 12, alignItems: 'end' }}>
        <div className="m-veld"><label htmlFor="org-naam">Naam</label><input id="org-naam" value={naam} onChange={(e) => setNaam(e.target.value)} required minLength={2} /></div>
        <div className="m-veld"><label htmlFor="org-soort">Soort</label>
          <select id="org-soort" value={soort} onChange={(e) => setSoort(e.target.value)}>
            {Object.entries(SOORT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></div>
        <div className="m-veld"><label htmlFor="org-land">Land</label>
          <select id="org-land" value={land} onChange={(e) => setLand(e.target.value)}><option value="NL">Nederland</option><option value="MA">Marokko</option></select></div>
        <div className="m-veld"><button className="m-knop" style={{ width: '100%' }}>Organisatie opslaan</button></div>
      </form>
    </section>
  )
}

// ------------------------------------------------------------------ Magazijnen

function MagazijnenPagina({ naInrichten }: { naInrichten: () => void }) {
  const { data, doe, uitkomst } = useBeheer(naInrichten)
  const [open, setOpen] = useState(false)
  const [bezig, setBezig] = useState<string | null>(null)
  const d = data.data
  const formulierOpen = open || (d !== null && d.magazijnen.length === 0)

  const leesIn = async (id: string) => {
    setBezig(id)
    await doe(async () => {
      const plan = (await import('@data/plattegrond.json')).default
      const n = await api.importeerPlattegrond(id, plan)
      return `Plattegrond ingelezen: ${n.zones} zones, ${n.locaties} plekken, ${n.docks} docks. Vakken in de gangen komen pas als de aantallen van de stellingleverancier bekend zijn.`
    })
    setBezig(null)
  }

  return (
    <>
      <Kop
        titel="Magazijnen"
        uitleg="Magazijnen, de organisatie die er het werk doet, en de plattegrond. Alleen jij richt magazijnen in."
        acties={<button className="m-knop" aria-expanded={formulierOpen} onClick={() => setOpen(!open)}>Magazijn toevoegen</button>}
      />
      {uitkomst && <Melding soort={uitkomst.soort}>{uitkomst.tekst}</Melding>}
      <Laden fout={data.fout} bezig={data.bezig} leeg={!d} />
      {d && (
        <>
          {formulierOpen && <NieuwMagazijn data={d} doe={doe} klaar={() => setOpen(false)} />}
          {d.magazijnen.length === 0 ? <div className="kaart"><Leeg>Nog geen magazijnen.</Leeg></div> : (
            <div className="t-wrap"><table className="t">
              <thead><tr><th>Code</th><th>Naam</th><th>Werk gedaan door</th><th>Plattegrond</th></tr></thead>
              <tbody>{d.magazijnen.map((m) => (
                <tr key={m.id}>
                  <td className="m-code">{m.code}</td>
                  <td>{m.naam} {m.testmodus && <Pil status="gepland">Testmodus</Pil>}</td>
                  <td>{m.uitvoerder ?? '-'}</td>
                  <td>{m.plattegrond ? <Pil status="actief">Ingelezen</Pil> : (
                    <button className="m-knop licht" disabled={bezig === m.id} onClick={() => leesIn(m.id)}>{bezig === m.id ? 'Bezig…' : 'Plattegrond inlezen'}</button>
                  )}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          <p className="hint">
            De plattegrond is die uit de schermvoorbeelden (PlattegrondDC), met 8 inbound- en 10 outbound-docks, zoals je op 14-12 koos.
            De gelijkvloerse deur heeft nog geen code en wordt overgeslagen tot jij die code geeft.
          </p>
        </>
      )}
    </>
  )
}

function NieuwMagazijn({ data, doe, klaar }: { data: BeheerData; doe: Doe; klaar: () => void }) {
  const uitvoerders = data.organisaties.filter((o) => o.soort === 'groothandel' || o.soort === 'vervoerder')
  const [code, setCode] = useState('')
  const [naam, setNaam] = useState('')
  const [adres, setAdres] = useState('')
  const [uitvoerder, setUitvoerder] = useState('')
  const [klanten, setKlanten] = useState<string[]>([])

  const bewaar = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await doe(async () => {
      await api.maakMagazijn({ code: code.trim().toUpperCase(), naam, uitvoerder_id: uitvoerder, adres, klanten })
      return `Magazijn ${code.trim().toUpperCase()} staat erin. Lees nu de plattegrond in.`
    })
    if (ok) { setCode(''); setNaam(''); setAdres(''); setKlanten([]); klaar() }
  }

  return (
    <section className="kaart" aria-label="Nieuw magazijn">
      <h2>Nieuw magazijn</h2>
      {uitvoerders.length === 0 ? <p className="sub" style={{ marginTop: 8 }}>Maak eerst bij Organisaties een groothandel of vervoerder aan; die doet het werk in het magazijn.</p> : (
        <form onSubmit={bewaar} style={{ marginTop: 12 }}>
          <div className="raster">
            <div className="m-veld"><label htmlFor="mag-code">Code</label>
              <input id="mag-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required pattern="[A-Z0-9\-]{2,20}" />
              <div className="hint">2 tot 20 hoofdletters, cijfers of streepjes.</div></div>
            <div className="m-veld"><label htmlFor="mag-naam">Naam</label><input id="mag-naam" value={naam} onChange={(e) => setNaam(e.target.value)} required minLength={2} /></div>
            <div className="m-veld"><label htmlFor="mag-adres">Adres (mag leeg)</label><input id="mag-adres" value={adres} onChange={(e) => setAdres(e.target.value)} /></div>
            <div className="m-veld"><label htmlFor="mag-uitv">Werk gedaan door</label>
              <select id="mag-uitv" value={uitvoerder} onChange={(e) => setUitvoerder(e.target.value)} required>
                <option value="">Kies…</option>
                {uitvoerders.map((o) => <option key={o.id} value={o.id}>{o.naam}</option>)}
              </select></div>
          </div>
          <fieldset style={{ border: 0, padding: 0, margin: '0 0 14px' }}>
            <legend className="sub" style={{ marginBottom: 6 }}>Organisaties met voorraad in dit magazijn</legend>
            {data.organisaties.map((o) => (
              <label key={o.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 500 }}>
                <input type="checkbox" checked={klanten.includes(o.id)} onChange={(e) => setKlanten(e.target.checked ? [...klanten, o.id] : klanten.filter((k) => k !== o.id))} />
                {o.naam} <span className="sub">({SOORT[o.soort] ?? o.soort})</span>
              </label>
            ))}
          </fieldset>
          <button className="m-knop">Magazijn opslaan</button>
        </form>
      )}
    </section>
  )
}

// ------------------------------------------------------------------ Accounts en aanvragen

function AccountsPagina({ naInrichten }: { naInrichten: () => void }) {
  const { data, doe, uitkomst } = useBeheer(naInrichten)
  const aanvragen = useData(() => api.aanvragen(), [])
  const d = data.data
  const actief = (d?.leden ?? []).filter((l) => l.status === 'actief')
  const doeEnVerversAanvragen: Doe = async (werk) => { const ok = await doe(werk); await aanvragen.ververs(); return ok }

  return (
    <>
      <Kop
        titel="Accounts en aanvragen"
        uitleg="Inlogaccounts, rollen en aanvragen van organisaties. Organisaties kunnen zelf geen accounts maken of rollen veranderen."
      />
      {uitkomst && <Melding soort={uitkomst.soort}>{uitkomst.tekst}</Melding>}
      <Laden fout={data.fout} bezig={data.bezig} leeg={!d} />
      {d && (
        <>
          <Tegels items={[
            { titel: 'Personen met een rol', waarde: new Set(actief.map((l) => l.email)).size },
            { titel: 'Actieve rollen', waarde: actief.length, sub: 'een persoon kan meer rollen hebben' },
            { titel: 'Ingetrokken rollen', waarde: d.leden.length - actief.length },
            { titel: 'Open aanvragen', waarde: aanvragen.data?.length ?? '-' },
          ]} />
          <div className="naast">
            <Inlogaccounts doe={doe} />
            <RolGeven data={d} doe={doe} />
          </div>
          <section className="kaart">
            <h2>Accounts en rollen</h2>
            {d.leden.length === 0 ? <Leeg>Nog niemand heeft een rol.</Leeg> : (
              <div className="t-wrap"><table className="t" style={{ marginTop: 10 }}>
                <thead><tr><th>Persoon</th><th>Organisatie</th><th>Rol</th><th>Status</th><th></th></tr></thead>
                <tbody>{d.leden.map((l) => (
                  <tr key={l.id}>
                    <td><strong>{l.naam}</strong><div className="sub">{l.email}</div></td><td>{l.organisatie}</td><td>{l.rol}</td>
                    <td><Pil status={l.status} /></td>
                    <td>{l.status === 'actief' && <button className="m-knop licht" onClick={() => doe(async () => { await api.blokkeer(l.id); return `Rol ${l.rol} van ${l.naam} is ingetrokken. Het account zelf blijft bestaan.` })}>Rol intrekken</button>}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
          <Aanvragen lijst={aanvragen} doe={doeEnVerversAanvragen} />
        </>
      )}
    </>
  )
}

// Inlogaccounts in de ingebouwde database: e-mail, naam en een eerste wachtwoord. Die persoon kiest daarna zelf een
// nieuw wachtwoord bij Mijn account. Met een eigen Supabase-project gaat dit via Supabase zelf.
function Inlogaccounts({ doe }: { doe: Doe }) {
  const [soort, setSoort] = useState<'nieuw' | 'wachtwoord'>('nieuw')
  const [email, setEmail] = useState('')
  const [naam, setNaam] = useState('')
  const [wachtwoord, setWachtwoord] = useState('')
  if (!LOKAAL) {
    return (
      <section className="kaart">
        <h2>1. Inlogaccount</h2>
        <p className="sub" style={{ marginTop: 8 }}>Een nieuw account maak je eerst aan in Supabase: Authentication, Add user. Daarna geef je het hiernaast een rol.</p>
      </section>
    )
  }

  const bewaar = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await doe(async () => {
      await lokaalVerzoek('account', { soort, email, naam, wachtwoord })
      return soort === 'nieuw'
        ? `Inlogaccount voor ${email.trim()} staat erin. Geef het nu een rol, en geef het wachtwoord persoonlijk door.`
        : `Nieuw wachtwoord ingesteld voor ${email.trim()}. Die persoon is overal uitgelogd en logt in met het nieuwe wachtwoord.`
    })
    if (ok) { setEmail(''); setNaam(''); setWachtwoord('') }
  }

  return (
    <section className="kaart">
      <h2>1. Inlogaccount</h2>
      <p className="sub">Voor iedereen die in MANET werkt. Geef het eerste wachtwoord persoonlijk door, niet per e-mail.</p>
      <form onSubmit={bewaar} style={{ marginTop: 12 }}>
        <div className="filters" role="group" aria-label="Wat wil je doen?">
          <button type="button" aria-pressed={soort === 'nieuw'} onClick={() => setSoort('nieuw')}>Nieuw account</button>
          <button type="button" aria-pressed={soort === 'wachtwoord'} onClick={() => setSoort('wachtwoord')}>Nieuw wachtwoord</button>
        </div>
        <div className="m-veld"><label htmlFor="in-email">E-mailadres</label><input id="in-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" /></div>
        <div className="m-veld"><label htmlFor="in-naam">Naam</label><input id="in-naam" value={naam} onChange={(e) => setNaam(e.target.value)} required autoComplete="off" /></div>
        <div className="m-veld"><label htmlFor="in-ww">{soort === 'nieuw' ? 'Eerste wachtwoord' : 'Nieuw wachtwoord'}</label>
          <input id="in-ww" type="password" value={wachtwoord} onChange={(e) => setWachtwoord(e.target.value)} required minLength={10} autoComplete="new-password" />
          <div className="hint">Minstens 10 tekens.</div></div>
        <button className="m-knop">{soort === 'nieuw' ? 'Account maken' : 'Wachtwoord instellen'}</button>
      </form>
    </section>
  )
}

function RolGeven({ data, doe }: { data: BeheerData; doe: Doe }) {
  const [email, setEmail] = useState('')
  const [naam, setNaam] = useState('')
  const [org, setOrg] = useState('')
  const [rol, setRol] = useState('')
  const soort = data.organisaties.find((o) => o.id === org)?.soort
  const rollen = data.rollen.filter((r) => soort && r.soorten.includes(soort))

  const bewaar = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await doe(async () => {
      await api.koppelAccount({ email, naam, organisatie_id: org, rol_code: rol })
      return `${email.trim()} heeft nu deze rol. Bij de volgende keer inloggen ziet die persoon de bijbehorende schermen.`
    })
    if (ok) { setEmail(''); setNaam(''); setRol('') }
  }

  return (
    <section className="kaart">
      <h2>2. Rol geven</h2>
      <p className="sub">Geef een inlogaccount een rol bij een organisatie. De rol bepaalt het portaal en de schermen.</p>
      {data.organisaties.length === 0 ? <p className="sub" style={{ marginTop: 12 }}>Maak eerst bij Organisaties een organisatie aan.</p> : (
        <form onSubmit={bewaar} style={{ marginTop: 12 }}>
          <div className="m-veld"><label htmlFor="acc-email">E-mail van het account</label><input id="acc-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" /></div>
          <div className="m-veld"><label htmlFor="acc-naam">Naam (mag leeg)</label><input id="acc-naam" value={naam} onChange={(e) => setNaam(e.target.value)} autoComplete="off" /></div>
          <div className="m-veld"><label htmlFor="acc-org">Organisatie</label>
            <select id="acc-org" value={org} onChange={(e) => { setOrg(e.target.value); setRol('') }} required>
              <option value="">Kies…</option>
              {data.organisaties.map((o) => <option key={o.id} value={o.id}>{o.naam}</option>)}
            </select></div>
          <div className="m-veld"><label htmlFor="acc-rol">Rol</label>
            <select id="acc-rol" value={rol} onChange={(e) => setRol(e.target.value)} required disabled={!org}>
              <option value="">{org ? 'Kies…' : 'Kies eerst een organisatie'}</option>
              {rollen.map((r) => <option key={r.code} value={r.code}>{r.naam}</option>)}
            </select></div>
          <button className="m-knop">Rol geven</button>
        </form>
      )}
    </section>
  )
}

function Aanvragen({ lijst, doe }: { lijst: { data: Aanvraag[] | null; fout: string | null; bezig: boolean }; doe: Doe }) {
  const keur = (id: string, actie: 'goedkeuren' | 'afwijzen') =>
    doe(async () => { await api.keur(id, actie); return actie === 'goedkeuren' ? 'Aanvraag goedgekeurd, de rol is actief.' : 'Aanvraag afgewezen.' })
  return (
    <section className="kaart">
      <h2>Aanvragen van organisaties</h2>
      <p className="sub">Een eigenaar van een organisatie kan een rol aanvragen voor een medewerker. Jij keurt goed of af.</p>
      <Laden fout={lijst.fout} bezig={lijst.bezig} leeg={!lijst.data} />
      {lijst.data && lijst.data.length === 0 && <Leeg>Geen open aanvragen.</Leeg>}
      {lijst.data && lijst.data.length > 0 && (
        <div className="t-wrap"><table className="t" style={{ marginTop: 10 }}>
          <thead><tr><th>Persoon</th><th>Organisatie</th><th>Rol</th><th>Aangevraagd</th><th></th></tr></thead>
          <tbody>{lijst.data.map((a) => (
            <tr key={a.id}><td><strong>{a.naam}</strong></td><td>{a.organisatie}<div className="sub">{SOORT[a.soort] ?? a.soort}</div></td><td>{a.rol}</td>
              <td>{tijd(a.aangemaakt_op)}<div className="sub">door {a.aangevraagd_door ?? '-'}</div></td>
              <td style={{ whiteSpace: 'nowrap' }}><button className="m-knop" onClick={() => keur(a.id, 'goedkeuren')}>Goedkeuren</button> <button className="m-knop licht" onClick={() => keur(a.id, 'afwijzen')}>Afwijzen</button></td></tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  )
}

// ------------------------------------------------------------------ Rollen en rechten

const RECHT_NL: [string, string][] = [
  ['bedrijf_overzicht', 'Bedrijfsoverzicht'], ['medewerkers', 'Medewerkers'], ['assortiment', 'Artikelen en assortiment'], ['inkoopprijs', 'Inkoopprijs'],
  ['verkoopprijs', 'Verkoopprijs'], ['verkooporders', 'Verkooporders'], ['order_vrijgeven', 'Order vrijgeven'], ['inkooporders', 'Inkooporders'],
  ['plattegrond', 'Plattegrond'], ['magazijn_inrichting', 'Magazijn inrichten'], ['magazijntaken', 'Magazijntaken verdelen'], ['taak_uitvoeren', 'Taken uitvoeren'],
  ['voorraad', 'Voorraad'], ['voorraadcorrectie', 'Voorraadcorrectie'], ['uitzonderingen', 'Uitzonderingen'], ['docks_planning', 'Docks plannen'],
  ['transport', 'Transport'], ['ritten', 'Ritten'], ['scanners', 'Scanners'], ['printers', 'Printers'], ['labelsjablonen', 'Labelsjablonen'],
  ['boekhouding', 'Boekhouding'], ['logboek', 'Logboek'],
]
const NIVEAU_NL: Record<Niveau, [string, string]> = {
  wijzigen: ['Wijzigen', 'ok'], bekijken: ['Bekijken', 'info'], eigen_taken: ['Alleen eigen taken', 'warn'], geen: ['Geen toegang', ''],
}

function RollenPagina() {
  const rollen = useData(() => api.rollen(), [])
  const [soort, setSoort] = useState('groothandel')
  const hier = (rollen.data ?? []).filter((r) => r.soorten.includes(soort))
  const rechten = RECHT_NL.filter(([k]) => hier.some((r) => r.rechten[k]))
  return (
    <>
      <Kop titel="Rollen en rechten" uitleg="Welke rol wat mag, per soort organisatie. De database controleert dit bij elke handeling." />
      <Melding soort="info">Dit is het voorstel uit de schermvoorbeelden. Aanpassen kan nog niet in dit scherm.</Melding>
      <Laden fout={rollen.fout} bezig={rollen.bezig} leeg={!rollen.data} />
      {rollen.data && (
        <>
          <Pillen label="Soort organisatie" keuzes={Object.entries(SOORT).map(([id, naam]) => ({ id, naam }))} waarde={soort} kies={setSoort} />
          <div className="t-wrap"><table className="t">
            <thead><tr><th>Rol</th><th>Wat deze rol doet</th><th>Werkt in</th></tr></thead>
            <tbody>{hier.map((r) => {
              const p = portaalVan({ soort, groep: r.groep })
              return <tr key={r.code}><td><strong>{r.naam}</strong></td><td>{r.omschrijving ?? '-'}</td><td>{p ? PORTALEN[p].titel : '-'}</td></tr>
            })}</tbody>
          </table></div>
          <section className="kaart">
            <h2>Rechten per rol</h2>
            <div className="t-wrap"><table className="t tabel-rechten" style={{ marginTop: 10 }}>
              <thead><tr><th>Onderdeel</th>{hier.map((r) => <th key={r.code}>{r.naam}</th>)}</tr></thead>
              <tbody>{rechten.map(([k, naam]) => (
                <tr key={k}><td><strong>{naam}</strong></td>{hier.map((r) => {
                  const [tekst, kleur] = NIVEAU_NL[r.rechten[k] ?? 'geen']
                  return <td key={r.code}><span className={`pil ${kleur}`}>{tekst}</span></td>
                })}</tr>
              ))}</tbody>
            </table></div>
          </section>
        </>
      )}
    </>
  )
}

// ------------------------------------------------------------------ Integraties

function IntegratiesPagina() {
  const rijen: [string, ReactNode, string][] = [
    ['Database', LOKAAL ? <Pil status="actief">Ingebouwd op deze computer</Pil> : <Pil status="actief">Eigen Supabase-project</Pil>,
      LOKAAL ? 'Alles staat in de map .lokale-database in de MANET-map. Reservekopie: kopieer die map.' : 'Gegevens staan in het eigen Supabase-project van MANET.'],
    ['Uitnodigen per e-mail (Outlook)', <Pil key="o" status="geblokkeerd">Outlook nog niet gekoppeld</Pil>, 'Er gaan geen e-mails uit. Geef een eerste wachtwoord persoonlijk door.'],
    ['Vorth', <Pil key="v">Nog niet ingericht</Pil>, 'MANET staat los van Vorth. Er gaat niets naar Vorth.'],
    ['Labelprinter (Zebra ZD421)', <Pil key="p">Nog niet geconfigureerd</Pil>, 'MANET toont nooit Geprint zonder bevestiging van de printer.'],
    ['GPS en tracking', <Pil key="g">Nog niet geconfigureerd</Pil>, 'Er wordt geen live locatie of vluchtstatus getoond.'],
    ['Talen', <Pil key="t">Nog niet vertaald</Pil>, 'Nederlands. Frans, Engels en Arabisch volgen.'],
  ]
  return (
    <>
      <Kop titel="Integraties" uitleg="Koppelingen met andere systemen en hun status. Wat nog niet is ingericht, staat er zo bij." />
      <div className="t-wrap"><table className="t">
        <thead><tr><th>Koppeling</th><th>Status</th><th>Toelichting</th></tr></thead>
        <tbody>{rijen.map(([naam, status, uitleg]) => <tr key={naam}><td><strong>{naam}</strong></td><td>{status}</td><td>{uitleg}</td></tr>)}</tbody>
      </table></div>
    </>
  )
}
