// Wat dit doet: het inrichtscherm van MANET, alleen voor de platformbeheerder. Hier maak je organisaties
// en magazijnen aan, lees je de plattegrond in, maak je inlogaccounts en geef je accounts een rol. Organisaties
// kunnen dit zelf niet: de database weigert het voor iedereen behalve de platformbeheerder.
// Er staat niets ingevuld: alle namen, codes en adressen komen van de eigenaar.

import { useState, type FormEvent } from 'react'
import { api, type Beheer as BeheerData } from '../lib/api'
import { LOKAAL, lokaalVerzoek } from '../lib/supabase'
import { Laden, Leeg, Melding, Pil, tijd, useData } from '../components/ui'

const SOORT: Record<string, string> = { groothandel: 'Groothandel', leverancier: 'Leverancier', vervoerder: 'Transport en logistiek', winkel: 'Winkel' }

type Uitkomst = { soort: 'ok' | 'err'; tekst: string } | null

export function Beheer({ naInrichten }: { naInrichten: () => void }) {
  const data = useData(() => api.beheer(), [])
  const [uitkomst, setUitkomst] = useState<Uitkomst>(null)

  // Na elke handeling: overzicht en context opnieuw ophalen, zodat menu en magazijnkeuze meteen kloppen.
  const doe = async (werk: () => Promise<string>) => {
    try {
      const tekst = await werk()
      setUitkomst({ soort: 'ok', tekst })
      await data.ververs()
      naInrichten()
      return true
    } catch (e) {
      setUitkomst({ soort: 'err', tekst: (e as Error).message })
      return false
    }
  }

  return (
    <>
      <Melding soort="info">
        Alleen jij als platformbeheerder richt MANET in. Jouw rechten als eigenaar van je eigen groothandel staan los hiervan:
        die geef je jezelf hieronder bij <strong>Accounts</strong>, met de rol Eigenaar bij je groothandel.
      </Melding>
      {uitkomst && <Melding soort={uitkomst.soort}>{uitkomst.tekst}</Melding>}
      <Laden fout={data.fout} bezig={data.bezig} leeg={!data.data} />
      {data.data && (
        <>
          <Organisaties data={data.data} doe={doe} />
          <Magazijnen data={data.data} doe={doe} />
          <Inlogaccounts doe={doe} />
          <Accounts data={data.data} doe={doe} />
          <Aanvragen doe={doe} />
          <section className="kaart">
            <h2>Koppelingen</h2>
            <ul style={{ paddingLeft: 18, marginTop: 8 }}>
              <li>Uitnodigen per e-mail: <Pil status="geblokkeerd">Outlook nog niet gekoppeld</Pil></li>
              <li>Database: {LOKAAL
                ? <><Pil status="actief">Ingebouwd op deze computer</Pil> Alles staat in de map <code>.lokale-database</code> in de MANET-map.</>
                : <Pil status="actief">Eigen Supabase-project</Pil>}</li>
              <li>Vorth: <Pil>Nog niet ingericht</Pil> MANET staat los van Vorth. Er gaat niets naar Vorth.</li>
              <li>Talen: Nederlands. Frans, Engels en Arabisch: <Pil>Nog niet vertaald</Pil></li>
            </ul>
          </section>
        </>
      )}
    </>
  )
}

type Doe = (werk: () => Promise<string>) => Promise<boolean>

function Organisaties({ data, doe }: { data: BeheerData; doe: Doe }) {
  const [naam, setNaam] = useState('')
  const [soort, setSoort] = useState('groothandel')
  const [land, setLand] = useState('NL')
  const bewaar = async (e: FormEvent) => {
    e.preventDefault()
    if (await doe(async () => { await api.maakOrganisatie({ naam, soort, land }); return `Organisatie ${naam.trim()} staat erin.` })) setNaam('')
  }
  return (
    <section className="kaart">
      <h2>Organisaties</h2>
      {data.organisaties.length === 0 ? <Leeg>Nog geen organisaties. Begin met je eigen groothandel.</Leeg> : (
        <div className="t-wrap"><table className="t" style={{ marginTop: 10 }}>
          <thead><tr><th>Naam</th><th>Soort</th><th>Land</th><th>Actieve rollen</th></tr></thead>
          <tbody>{data.organisaties.map((o) => (
            <tr key={o.id}><td><strong>{o.naam}</strong> {o.testmodus && <Pil status="gepland">Testmodus</Pil>}</td><td>{SOORT[o.soort] ?? o.soort}</td><td>{o.land ?? '-'}</td><td>{o.leden}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      <form onSubmit={bewaar} className="raster" style={{ marginTop: 14, alignItems: 'end' }}>
        <div className="m-veld"><label htmlFor="org-naam">Naam</label><input id="org-naam" value={naam} onChange={(e) => setNaam(e.target.value)} required minLength={2} /></div>
        <div className="m-veld"><label htmlFor="org-soort">Soort</label>
          <select id="org-soort" value={soort} onChange={(e) => setSoort(e.target.value)}>
            {Object.entries(SOORT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></div>
        <div className="m-veld"><label htmlFor="org-land">Land</label>
          <select id="org-land" value={land} onChange={(e) => setLand(e.target.value)}><option value="NL">Nederland</option><option value="MA">Marokko</option></select></div>
        <div className="m-veld"><button className="m-knop" style={{ width: '100%' }}>Organisatie toevoegen</button></div>
      </form>
    </section>
  )
}

function Magazijnen({ data, doe }: { data: BeheerData; doe: Doe }) {
  const uitvoerders = data.organisaties.filter((o) => o.soort === 'groothandel' || o.soort === 'vervoerder')
  const [code, setCode] = useState('')
  const [naam, setNaam] = useState('')
  const [adres, setAdres] = useState('')
  const [uitvoerder, setUitvoerder] = useState('')
  const [klanten, setKlanten] = useState<string[]>([])
  const [bezig, setBezig] = useState<string | null>(null)

  const bewaar = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await doe(async () => {
      await api.maakMagazijn({ code: code.trim().toUpperCase(), naam, uitvoerder_id: uitvoerder, adres, klanten })
      return `Magazijn ${code.trim().toUpperCase()} staat erin. Lees nu de plattegrond in.`
    })
    if (ok) { setCode(''); setNaam(''); setAdres(''); setKlanten([]) }
  }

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
    <section className="kaart">
      <h2>Magazijnen</h2>
      {data.magazijnen.length === 0 ? <Leeg>Nog geen magazijnen.</Leeg> : (
        <div className="t-wrap"><table className="t" style={{ marginTop: 10 }}>
          <thead><tr><th>Code</th><th>Naam</th><th>Werk gedaan door</th><th>Plattegrond</th></tr></thead>
          <tbody>{data.magazijnen.map((m) => (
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
      {uitvoerders.length === 0 ? <p className="sub" style={{ marginTop: 12 }}>Maak eerst een groothandel of vervoerder aan; die doet het werk in het magazijn.</p> : (
        <form onSubmit={bewaar} style={{ marginTop: 14 }}>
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
          <button className="m-knop">Magazijn toevoegen</button>
        </form>
      )}
    </section>
  )
}

// Inlogaccounts in de ingebouwde database: e-mail, naam en een eerste wachtwoord. Die persoon kiest daarna zelf een
// nieuw wachtwoord bij Mijn account. Met een eigen Supabase-project gaat dit via Supabase zelf.
function Inlogaccounts({ doe }: { doe: Doe }) {
  const [soort, setSoort] = useState<'nieuw' | 'wachtwoord'>('nieuw')
  const [email, setEmail] = useState('')
  const [naam, setNaam] = useState('')
  const [wachtwoord, setWachtwoord] = useState('')
  if (!LOKAAL) return null

  const bewaar = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await doe(async () => {
      await lokaalVerzoek('account', { soort, email, naam, wachtwoord })
      return soort === 'nieuw'
        ? `Inlogaccount voor ${email.trim()} staat erin. Geef het nu hieronder een rol, en geef het wachtwoord persoonlijk door.`
        : `Nieuw wachtwoord ingesteld voor ${email.trim()}. Die persoon is overal uitgelogd en logt in met het nieuwe wachtwoord.`
    })
    if (ok) { setEmail(''); setNaam(''); setWachtwoord('') }
  }

  return (
    <section className="kaart">
      <h2>Inlogaccounts</h2>
      <p className="sub">Voor iedereen die in MANET werkt. Geef het eerste wachtwoord persoonlijk door, niet per e-mail.</p>
      <form onSubmit={bewaar} style={{ marginTop: 12 }}>
        <div className="filters" role="group" aria-label="Wat wil je doen?">
          <button type="button" aria-pressed={soort === 'nieuw'} onClick={() => setSoort('nieuw')}>Nieuw account</button>
          <button type="button" aria-pressed={soort === 'wachtwoord'} onClick={() => setSoort('wachtwoord')}>Nieuw wachtwoord voor bestaand account</button>
        </div>
        <div className="raster" style={{ alignItems: 'end' }}>
          <div className="m-veld"><label htmlFor="in-email">E-mailadres</label><input id="in-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" /></div>
          <div className="m-veld"><label htmlFor="in-naam">Naam</label><input id="in-naam" value={naam} onChange={(e) => setNaam(e.target.value)} required autoComplete="off" /></div>
          <div className="m-veld"><label htmlFor="in-ww">{soort === 'nieuw' ? 'Eerste wachtwoord' : 'Nieuw wachtwoord'}</label>
            <input id="in-ww" type="password" value={wachtwoord} onChange={(e) => setWachtwoord(e.target.value)} required minLength={10} autoComplete="new-password" />
            <div className="hint">Minstens 10 tekens.</div></div>
          <div className="m-veld"><button className="m-knop" style={{ width: '100%' }}>{soort === 'nieuw' ? 'Account maken' : 'Wachtwoord instellen'}</button></div>
        </div>
      </form>
    </section>
  )
}

function Accounts({ data, doe }: { data: BeheerData; doe: Doe }) {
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
      <h2>Accounts en rollen</h2>
      {data.leden.length === 0 ? <Leeg>Nog niemand heeft een rol.</Leeg> : (
        <div className="t-wrap"><table className="t" style={{ marginTop: 10 }}>
          <thead><tr><th>Persoon</th><th>Organisatie</th><th>Rol</th><th>Status</th><th></th></tr></thead>
          <tbody>{data.leden.map((l) => (
            <tr key={l.id}>
              <td><strong>{l.naam}</strong><div className="sub">{l.email}</div></td><td>{l.organisatie}</td><td>{l.rol}</td>
              <td><Pil status={l.status} /></td>
              <td>{l.status === 'actief' && <button className="m-knop licht" onClick={() => doe(async () => { await api.blokkeer(l.id); return `Rol ${l.rol} van ${l.naam} is ingetrokken. Het account zelf blijft bestaan.` })}>Rol intrekken</button>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <Melding soort="info">
        {LOKAAL
          ? 'Maak eerst een inlogaccount (hierboven). Daarna geef je dat account hier een rol.'
          : 'Een nieuw account maak je eerst aan in Supabase: Authentication, Add user. Daarna geef je het hier een rol.'}
      </Melding>
      {data.organisaties.length === 0 ? <p className="sub">Maak eerst een organisatie aan.</p> : (
        <form onSubmit={bewaar} className="raster" style={{ alignItems: 'end' }}>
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
          <div className="m-veld"><button className="m-knop" style={{ width: '100%' }}>Rol geven</button></div>
        </form>
      )}
    </section>
  )
}

function Aanvragen({ doe }: { doe: Doe }) {
  const lijst = useData(() => api.aanvragen(), [])
  const keur = (id: string, actie: 'goedkeuren' | 'afwijzen') =>
    doe(async () => { await api.keur(id, actie); await lijst.ververs(); return actie === 'goedkeuren' ? 'Aanvraag goedgekeurd, de rol is actief.' : 'Aanvraag afgewezen.' })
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
