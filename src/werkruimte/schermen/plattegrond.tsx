import { useState } from 'react'
import { api, type Context, type Magazijn } from '../lib/api'
import { Legenda, Plattegrond, type Filter } from '../components/plattegrond'
import { LocatieDetail } from '../components/locatie-detail'
import { Laden, Leeg, Pil, useData } from '../components/ui'

const FILTERS: [Filter, string][] = [['alles', 'Alles'], ['docks', 'Docks en banen'], ['taken', 'Open taken'], ['uitzonderingen', 'Uitzonderingen'], ['geblokkeerd', 'Geblokkeerd']]

export function PlattegrondPagina({ ctx, magazijn, markeer, compact }: { ctx: Context; magazijn: Magazijn; markeer?: string[]; compact?: boolean }) {
  const { data, fout, bezig, ververs } = useData(() => api.plattegrond(magazijn.id), [magazijn.id], 30)
  const [gekozen, setGekozen] = useState<{ id: string; soort: 'zone' | 'plek' } | null>(null)
  const [filter, setFilter] = useState<Filter>('alles')

  if (!data) return <Laden fout={fout} bezig={bezig} leeg />
  if (!data.zones.length) return (
    <div className="kaart">
      <h2>Nog geen plattegrond ingelezen</h2>
      <Leeg>De Magazijn Manager leest de plattegrond in (zones, gangen, docks en locatiecodes). Daarna staat alles hier, eerst als concept.</Leeg>
    </div>
  )
  const zone = gekozen?.soort === 'zone' ? data.zones.find((z) => z.id === gekozen.id) : null
  const docks = data.locaties.filter((p) => p.dock)
  const tel = (s: string) => docks.filter((d) => d.dock!.status === s).length

  return (
    <>
      <div className="raster" style={{ marginBottom: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        {(['vrij', 'gepland', 'in_gebruik', 'geblokkeerd'] as const).map((s) => (
          <div className="kaart" key={s} style={{ padding: 14 }}><div className="sub">Docks <Pil status={s} /></div><div className="cijfer">{tel(s)}</div></div>
        ))}
      </div>
      <div className="filters" role="group" aria-label="Filter op de plattegrond">
        {FILTERS.map(([f, naam]) => <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>{naam}</button>)}
      </div>
      <div className="plan-wrap">
        <div>
          <Plattegrond data={data} gekozen={gekozen?.id ?? null} onKies={(id, soort) => setGekozen({ id, soort })} markeer={markeer} filter={filter} compact={compact} />
          <Legenda />
          {data.magazijn?.bron && <p className="hint">Bron: {data.magazijn.bron}. Maten, aantallen en codes zijn een voorstel tot ze zijn bevestigd.</p>}
        </div>
        {gekozen?.soort === 'plek' ? (
          <LocatieDetail ctx={ctx} organisatie={magazijn.uitvoerder_id} locatieId={gekozen.id} onWijziging={ververs} onSluit={() => setGekozen(null)} />
        ) : zone ? (
          <aside className="kaart detail">
            <h2>Zone {zone.code}</h2>
            <p className="sub">{zone.naam}</p>
            <dl>
              <dt>Status</dt><dd><Pil status={zone.status} /></dd>
              {zone.temperatuur && <><dt>Temperatuur</dt><dd>{zone.temperatuur}</dd></>}
              <dt>Open taken</dt><dd>{zone.open_taken}</dd>
              <dt>Uitzonderingen</dt><dd>{zone.open_uitzonderingen}</dd>
              <dt>Plekken</dt><dd>{data.locaties.filter((p) => p.zone === zone.code).length}</dd>
            </dl>
            <p className="hint">Kies een gang, dock of baan voor voorraad en taken per plek.</p>
          </aside>
        ) : (
          <aside className="kaart detail">
            <h2>Kies een plek</h2>
            <p className="sub">Tik op een zone, gang, dock of baan. Je ziet dan voorraad, reserveringen, open taken en uitzonderingen.</p>
          </aside>
        )}
      </div>
    </>
  )
}
