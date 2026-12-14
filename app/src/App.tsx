import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, verbonden } from './lib/supabase'
import { api, MAG, niveau, type Context } from './lib/api'
import { Melding } from './components/ui'
import { Overzicht, dashboardsVoor, DASH_NAAM, type Dashboard } from './pages/Overzicht'
import { PlattegrondPagina } from './pages/PlattegrondPagina'
import { Taken } from './pages/Taken'
import { Scanner } from './pages/Scanner'
import { Orders } from './pages/Orders'
import { Transport } from './pages/Transport'
import { Producten } from './pages/Producten'
import { Accounts } from './pages/Accounts'

export type Pagina = 'overzicht' | 'plattegrond' | 'taken' | 'scanner' | 'orders' | 'transport' | 'producten' | 'accounts'
const TITEL: Record<Pagina, string> = {
  overzicht: 'Overzicht', plattegrond: 'Plattegrond', taken: 'Taken', scanner: 'Scanner', orders: 'Orders',
  transport: 'Docks en transport', producten: 'Producten en leveranciers', accounts: 'Accounts',
}

function useHash(): [Pagina, (p: Pagina) => void] {
  const lees = () => (location.hash.replace('#/', '') || 'overzicht') as Pagina
  const [p, setP] = useState<Pagina>(lees)
  useEffect(() => { const f = () => setP(lees()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  return [p, (n: Pagina) => { location.hash = `#/${n}` }]
}

export default function App() {
  const [sessie, setSessie] = useState<Session | null>(null)
  const [klaar, setKlaar] = useState(false)
  useEffect(() => {
    if (!supabase) { setKlaar(true); return }
    supabase.auth.getSession().then(({ data }) => { setSessie(data.session); setKlaar(true) })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSessie(s))
    return () => data.subscription.unsubscribe()
  }, [])

  if (!verbonden) return (
    <div style={{ maxWidth: 560, margin: '80px auto', padding: 20 }}>
      <h1>MANET</h1>
      <Melding soort="warn"><strong>Nog niet verbonden.</strong> Deze app heeft het adres en de publieke sleutel van de MANET-database nodig (VITE_SUPABASE_URL en VITE_SUPABASE_PUBLISHABLE_KEY). Er worden geen voorbeeldgegevens getoond.</Melding>
    </div>
  )
  if (!klaar) return null
  if (!sessie) return <Inloggen />
  return <Werkruimte key={sessie.user.id} />
}

function Inloggen() {
  const [email, setEmail] = useState('')
  const [wachtwoord, setWachtwoord] = useState('')
  const [fout, setFout] = useState<string | null>(null)
  const [bezig, setBezig] = useState(false)
  const login = async (e: React.FormEvent) => {
    e.preventDefault(); setBezig(true); setFout(null)
    const { error } = await supabase!.auth.signInWithPassword({ email, password: wachtwoord })
    setBezig(false)
    if (error) setFout(error.message === 'Invalid login credentials' ? 'E-mail of wachtwoord klopt niet.' : error.message)
  }
  return (
    <div style={{ minHeight: '100%', display: 'grid', placeItems: 'center', padding: 20 }}>
      <form className="kaart" style={{ width: '100%', maxWidth: 400 }} onSubmit={login}>
        <h1 style={{ marginBottom: 4 }}>MANET</h1>
        <p className="sub" style={{ marginTop: 0, marginBottom: 18 }}>Inloggen met je eigen account. Accounts maakt alleen de platformbeheerder aan.</p>
        <div className="veld"><label htmlFor="email">E-mail</label><input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        <div className="veld"><label htmlFor="ww">Wachtwoord</label><input id="ww" type="password" autoComplete="current-password" value={wachtwoord} onChange={(e) => setWachtwoord(e.target.value)} required /></div>
        {fout && <Melding soort="err">{fout}</Melding>}
        <button className="knop" style={{ width: '100%' }} disabled={bezig}>{bezig ? 'Bezig…' : 'Inloggen'}</button>
        <p className="hint" style={{ marginTop: 12 }}>Wachtwoord vergeten? Vraag de platformbeheerder om een nieuwe link.</p>
      </form>
    </div>
  )
}

function Werkruimte() {
  const [ctx, setCtx] = useState<Context | null>(null)
  const [fout, setFout] = useState<string | null>(null)
  const [pagina, ga] = useHash()
  const [magId, setMagId] = useState<string | null>(null)
  const [dash, setDash] = useState<Dashboard | null>(null)
  useEffect(() => { api.zorgVoorProfiel().then(() => api.context()).then(setCtx).catch((e) => setFout(e.message)) }, [])

  if (fout) return <div style={{ padding: 24 }}><Melding soort="err">Kon je gegevens niet laden: {fout}</Melding></div>
  if (!ctx) return null
  const magazijn = ctx.magazijnen.find((m) => m.id === magId) ?? ctx.magazijnen[0] ?? null
  const dashboards = dashboardsVoor(ctx)
  const actiefDash = dash && dashboards.includes(dash) ? dash : dashboards[0]
  const org = magazijn?.uitvoerder_id
  const mag = (recht: string, min: number) => niveau(ctx, recht, org) >= min || niveau(ctx, recht) >= min
  const menu: [Pagina, boolean][] = [
    ['overzicht', true],
    ['plattegrond', Boolean(magazijn) && mag('plattegrond', MAG.eigen)],
    ['taken', Boolean(magazijn) && mag('magazijntaken', MAG.bekijken)],
    ['scanner', niveau(ctx, 'taak_uitvoeren') >= MAG.eigen],
    ['orders', niveau(ctx, 'verkooporders') >= MAG.bekijken],
    ['transport', niveau(ctx, 'transport') >= MAG.bekijken || niveau(ctx, 'docks_planning') >= MAG.bekijken],
    ['producten', niveau(ctx, 'assortiment') >= MAG.bekijken],
    ['accounts', ctx.platformbeheerder],
  ]
  const toegestaan = menu.filter(([, ok]) => ok).map(([p]) => p)
  const huidig = toegestaan.includes(pagina) ? pagina : 'overzicht'
  const test = ctx.lidmaatschappen.some((l) => l.testmodus) || Boolean(magazijn?.testmodus)

  return (
    <>
      {test && <div className="testband" role="status">Testmodus: fictieve gegevens. Niets hiervan is echte voorraad, echte klant of echte order.</div>}
      <div className="shell">
        <nav className="zij" aria-label="Hoofdmenu">
          <div className="merk">MANET<small>{ctx.profiel?.weergavenaam ?? ''}</small></div>
          {toegestaan.map((p) => <button key={p} aria-current={huidig === p ? 'page' : undefined} onClick={() => ga(p)}>{TITEL[p]}</button>)}
          <div className="voet">
            {ctx.platformbeheerder && <div style={{ marginBottom: 6 }}><span className="pil" style={{ background: '#5B3FA8', color: '#fff' }}>Platformbeheerder</span></div>}
            {ctx.lidmaatschappen.map((l) => <div key={l.organisatie_id + l.rol_code}>{l.rol} · {l.organisatie}</div>)}
            <div style={{ marginTop: 8 }}>Taal: Nederlands (Frans, Engels en Arabisch volgen)</div>
            <button onClick={() => supabase!.auth.signOut()} style={{ marginTop: 8, minHeight: 36, padding: 0 }}>Uitloggen</button>
          </div>
        </nav>
        <main>
          <div className="kop">
            <div>
              <h1>{huidig === 'overzicht' && actiefDash ? DASH_NAAM[actiefDash] : TITEL[huidig]}</h1>
              {magazijn && huidig !== 'producten' && huidig !== 'accounts' && <p>{magazijn.naam}</p>}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {ctx.magazijnen.length > 1 && (
                <select aria-label="Magazijn" value={magazijn?.id} onChange={(e) => setMagId(e.target.value)} style={{ width: 'auto' }}>
                  {ctx.magazijnen.map((m) => <option key={m.id} value={m.id}>{m.naam}</option>)}
                </select>
              )}
              {huidig === 'overzicht' && dashboards.length > 1 && (
                <div className="filters" role="group" aria-label="Dashboard" style={{ margin: 0 }}>
                  {dashboards.map((d) => <button key={d} aria-pressed={d === actiefDash} onClick={() => setDash(d)}>{DASH_NAAM[d]}</button>)}
                </div>
              )}
            </div>
          </div>
          {huidig === 'overzicht' && (actiefDash ? <Overzicht ctx={ctx} magazijn={magazijn} dashboard={actiefDash} ga={ga} /> : <Melding soort="info">Je account heeft nog geen actieve rol. De platformbeheerder keurt rollen goed.</Melding>)}
          {huidig === 'plattegrond' && magazijn && <PlattegrondPagina ctx={ctx} magazijn={magazijn} compact={matchMedia('(max-width: 760px)').matches} />}
          {huidig === 'taken' && magazijn && <Taken ctx={ctx} magazijn={magazijn} />}
          {huidig === 'scanner' && <Scanner />}
          {huidig === 'orders' && <Orders ctx={ctx} />}
          {huidig === 'transport' && <Transport ctx={ctx} magazijn={magazijn} />}
          {huidig === 'producten' && <Producten ctx={ctx} />}
          {huidig === 'accounts' && <Accounts />}
        </main>
      </div>
    </>
  )
}
