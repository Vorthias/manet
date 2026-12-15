import { MijnRitten } from './ritten'
import { api, SOORT_NL, type Context, type Magazijn } from '../lib/api'
import { Laden, Leeg, Pil, tijd, useData } from '../components/ui'
import type { Scherm } from '../lib/menu'
import type { Dashboard } from '../lib/dashboards'

export { dashboardsVoor, DASH_NAAM, type Dashboard } from '../lib/dashboards'

export function Overzicht({ ctx, magazijn, dashboard, ga }: { ctx: Context; magazijn: Magazijn | null; dashboard: Dashboard; ga: (p: Scherm) => void }) {
  if (dashboard === 'kantoor') return <Kantoor ga={ga} />
  if (dashboard === 'planning') return <Planning ga={ga} magazijn={magazijn} />
  if ((dashboard === 'manager' || dashboard === 'teamleider') && magazijn) return <Magazijnleiding ctx={ctx} magazijn={magazijn} manager={dashboard === 'manager'} ga={ga} />
  if (dashboard === 'medewerker') return <Medewerker ga={ga} />
  if (dashboard === 'chauffeur') return <Chauffeur />
  if (dashboard === 'platform') return <Platform ctx={ctx} ga={ga} />
  return <div className="kaart"><Leeg>Er is nog geen magazijn gekoppeld aan jouw organisatie.</Leeg></div>
}

function Tegel({ titel, waarde, status, onClick }: { titel: string; waarde: number | string; status?: string; onClick?: () => void }) {
  return (
    onClick ? (
      <button type="button" className="tegel klikbaar" onClick={onClick}>
        <span className="tegel-titel">{titel}</span><span className="tegel-cijfer">{waarde}</span>{status && <span className="tegel-sub"><Pil status={status} /></span>}
      </button>
    ) : (
      <div className="tegel"><div className="tegel-titel">{titel}</div><div className="tegel-cijfer">{waarde}</div></div>
    )
  )
}

function Kantoor({ ga }: { ga: (p: Scherm) => void }) {
  const o = useData(() => api.orders(), [], 60)
  const n = (s: string[]) => (o.data ?? []).filter((x) => s.includes(x.orderstatus)).length
  return (
    <>
      <Laden fout={o.fout} bezig={o.bezig} leeg={!o.data} />
      <div className="tegels">
        <Tegel titel="Te controleren" waarde={n(['ingediend'])} status="ingediend" onClick={() => ga('orders')} />
        <Tegel titel="Vrij te geven" waarde={n(['gecontroleerd'])} onClick={() => ga('orders')} />
        <Tegel titel="In het magazijn" waarde={n(['vrijgegeven', 'in_uitvoering', 'klaar_voor_verzending'])} onClick={() => ga('orders')} />
        <Tegel titel="Onderweg" waarde={n(['verzonden'])} onClick={() => ga('orders')} />
        <Tegel titel="Geleverd met POD" waarde={(o.data ?? []).filter((x) => x.pod_aanwezig).length} status="geleverd" onClick={() => ga('orders')} />
      </div>
      <div className="kaart" style={{ marginTop: 16 }}>
        <h2>Snel naar</h2>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <button className="m-knop" onClick={() => ga('orders')}>Verkooporders</button>
          <button className="m-knop licht" onClick={() => ga('artikelen')}>Artikelen en prijzen</button>
        </div>
      </div>
    </>
  )
}

function Planning({ ga, magazijn }: { ga: (p: Scherm) => void; magazijn: Magazijn | null }) {
  const t = useData(() => api.transport(), [], 60)
  const p = useData(() => magazijn ? api.plattegrond(magazijn.id) : Promise.resolve(null), [magazijn?.id], 60)
  const docks = (p.data?.locaties ?? []).filter((x) => x.dock)
  const d = (s: string) => docks.filter((x) => x.dock!.status === s).length
  const op = (s: string[]) => (t.data?.opdrachten ?? []).filter((x) => s.includes(x.status)).length
  return (
    <>
      <Laden fout={t.fout} bezig={t.bezig} leeg={!t.data} />
      <div className="tegels">
        <Tegel titel="Docks vrij" waarde={d('vrij')} status="vrij" onClick={() => ga('transport')} />
        <Tegel titel="Docks gepland" waarde={d('gepland')} status="gepland" onClick={() => ga('transport')} />
        <Tegel titel="Docks geblokkeerd" waarde={d('geblokkeerd')} status="geblokkeerd" onClick={() => ga('plattegrond')} />
        <Tegel titel="Opdrachten zonder rit" waarde={op(['concept', 'gepland'])} onClick={() => ga('transport')} />
        <Tegel titel="Onderweg" waarde={op(['onderweg'])} onClick={() => ga('transport')} />
      </div>
    </>
  )
}

function Magazijnleiding({ ctx, magazijn, manager, ga }: { ctx: Context; magazijn: Magazijn; manager: boolean; ga: (p: Scherm) => void }) {
  const taken = useData(() => api.taken(magazijn.id), [magazijn.id], 20)
  const uitz = useData(() => api.uitzonderingen(magazijn.id), [magazijn.id], 30)
  const mensen = useData(() => api.uitvoerders(magazijn.id), [magazijn.id], 60)
  const n = (s: string[]) => (taken.data ?? []).filter((x) => s.includes(x.status)).length
  void ctx
  return (
    <>
      <div className="tegels">
        <Tegel titel="Wacht op toewijzing" waarde={n(['vrijgegeven', 'wacht_op_toewijzing'])} status="wacht_op_toewijzing" onClick={() => ga('taken')} />
        <Tegel titel="Bezig" waarde={n(['toegewezen', 'in_uitvoering'])} onClick={() => ga('taken')} />
        <Tegel titel="Controle nodig" waarde={n(['controle_nodig', 'geblokkeerd'])} status="controle_nodig" onClick={() => ga('taken')} />
        <Tegel titel="Open uitzonderingen" waarde={(uitz.data ?? []).length} onClick={() => ga('plattegrond')} />
      </div>
      <div className="raster" style={{ marginTop: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))' }}>
        <section className="kaart">
          <h2>Uitzonderingen</h2>
          {(uitz.data ?? []).length === 0 ? <Leeg>Geen open uitzonderingen.</Leeg> : (
            <ul style={{ paddingLeft: 18 }}>{uitz.data!.map((u) => <li key={u.id}><strong>{u.soort}</strong> {u.locatie ? `op ${u.locatie}` : ''} · {u.toelichting ?? ''} <span className="sub">({tijd(u.gemeld_op)}{u.door ? `, ${u.door}` : ''})</span></li>)}</ul>
          )}
        </section>
        <section className="kaart">
          <h2>Bezetting vandaag</h2>
          {(mensen.data ?? []).length === 0 ? <Leeg>Nog geen medewerkers met magazijntaken.</Leeg> : (
            <div className="t-wrap"><table className="t" style={{ marginTop: 10 }}><thead><tr><th>Naam</th><th>Rol</th><th>Open taken</th></tr></thead>
              <tbody>{mensen.data!.map((m) => <tr key={m.gebruiker_id}><td>{m.naam}</td><td>{m.rol}</td><td>{m.open_taken}</td></tr>)}</tbody></table></div>
          )}
        </section>
      </div>
      <div className="kaart" style={{ marginTop: 16 }}>
        <h2>Snel naar</h2>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <button className="m-knop" onClick={() => ga('taken')}>Taken verdelen</button>
          <button className="m-knop licht" onClick={() => ga('plattegrond')}>Plattegrond</button>
          {manager && <button className="m-knop licht" onClick={() => ga('transport')}>Docks</button>}
        </div>
      </div>
    </>
  )
}

function Medewerker({ ga }: { ga: (p: Scherm) => void }) {
  const t = useData(() => api.mijnTaak(), [], 30)
  return (
    <div className="kaart" style={{ maxWidth: 560 }}>
      <Laden fout={t.fout} bezig={t.bezig} leeg={!t.data && t.bezig} />
      {t.data ? (
        <>
          <div className="sub">Jouw taak</div>
          <h2 style={{ margin: '4px 0' }}>#{t.data.nummer} {SOORT_NL[t.data.soort] ?? t.data.soort} <Pil status={t.data.status} /></h2>
          <p className="sub">{t.data.regels.length} regel(s){t.data.order ? ` · ${t.data.order}` : ''}</p>
        </>
      ) : !t.bezig && <><h2>Geen taak</h2><p className="sub">Je teamleider wijst je volgende taak toe.</p></>}
      <button className="m-knop groot" style={{ marginTop: 12 }} onClick={() => ga('scanner')}>Open scanner</button>
    </div>
  )
}

function Chauffeur() {
  return <MijnRitten />
}

function Platform({ ctx, ga }: { ctx: Context; ga: (p: Scherm) => void }) {
  const a = useData(() => api.aanvragen(), [], 60)
  return (
    <div className="tegels">
      <Tegel titel="Open accountaanvragen" waarde={(a.data ?? []).length} status={(a.data ?? []).length ? 'aangevraagd' : undefined} onClick={() => ga('accounts')} />
      <Tegel titel="Jouw organisaties" waarde={new Set(ctx.lidmaatschappen.map((l) => l.organisatie_id)).size} />
      <Tegel titel="Magazijnen" waarde={ctx.magazijnen.length} />
    </div>
  )
}
