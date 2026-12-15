import { useState } from 'react'
import { api, SOORT_NL, type Context, MAG, niveau } from '../lib/api'
import { DOCK } from './plattegrond'
import { Laden, Leeg, Melding, Pil, tijd, useData } from './ui'

interface Props { ctx: Context; organisatie: string; locatieId: string; onWijziging: () => void; onSluit: () => void }

export function LocatieDetail({ ctx, organisatie, locatieId, onWijziging, onSluit }: Props) {
  const { data, fout, bezig, ververs } = useData(() => api.locatie(locatieId), [locatieId])
  const [reden, setReden] = useState('')
  const [melding, setMelding] = useState<{ soort: 'ok' | 'err'; tekst: string } | null>(null)
  const magInrichten = niveau(ctx, 'magazijn_inrichting', organisatie) >= MAG.wijzigen
  const magDocks = niveau(ctx, 'docks_planning', organisatie) >= MAG.wijzigen

  const zet = async (status: 'actief' | 'geblokkeerd') => {
    try {
      await api.zetStatus(locatieId, status, status === 'geblokkeerd' ? reden : undefined)
      setMelding({ soort: 'ok', tekst: status === 'geblokkeerd' ? 'Geblokkeerd. De reden staat in het logboek.' : 'Vrijgegeven voor gebruik.' })
      setReden(''); await ververs(); onWijziging()
    } catch (e) { setMelding({ soort: 'err', tekst: (e as Error).message }) }
  }

  if (!data) return <div className="kaart detail"><Laden fout={fout} bezig={bezig} leeg /></div>
  const l = data.locatie
  const totaal = data.voorraad.reduce((s, v) => s + Number(v.aantal), 0)
  const res = data.voorraad.reduce((s, v) => s + Number(v.gereserveerd), 0)

  return (
    <aside className="kaart detail" aria-label={`Details ${l.code}`}>
      <div className="kop" style={{ marginBottom: 6 }}>
        <div>
          <h2 style={{ fontFamily: 'ui-monospace, Menlo, monospace' }}>{l.code}</h2>
          <p className="sub">{l.zone ?? ''} · {l.soort}</p>
        </div>
        <button className="m-knop licht" onClick={onSluit} aria-label="Sluiten">Sluiten</button>
      </div>
      {melding && <Melding soort={melding.soort}>{melding.tekst}</Melding>}
      <dl>
        <dt>Status</dt><dd><Pil status={data.dock?.status ?? l.status} /></dd>
        {l.blokkade_reden && <><dt>Reden</dt><dd>{l.blokkade_reden}</dd></>}
        <dt>Voorraad</dt><dd>{totaal}</dd>
        <dt>Gereserveerd</dt><dd>{res}</dd>
        <dt>Open taken</dt><dd>{data.taken.length}</dd>
        <dt>Uitzonderingen</dt><dd>{data.uitzonderingen.length}</dd>
      </dl>

      {data.dock && (
        <>
          <h3 style={{ marginTop: 14 }}>Dock ({data.dock.richting === 'in' ? 'inbound' : 'outbound'})</h3>
          {data.dock.afspraken.length === 0 ? <Leeg>Geen afspraken.</Leeg> : (
            <div className="t-wrap"><table className="t" style={{ marginTop: 8 }}><thead><tr><th>Van</th><th>Tot</th><th>Status</th></tr></thead>
              <tbody>{data.dock.afspraken.map((a, i) => <tr key={i}><td>{tijd(a.van)}</td><td>{tijd(a.tot)}</td><td><Pil status={a.status} /></td></tr>)}</tbody></table></div>
          )}
          {magDocks && <p className="hint">Een dock plannen doe je bij Docks en transport, zodat de opdracht er direct aan vastzit.</p>}
        </>
      )}

      {data.vakken.length > 0 && (
        <>
          <h3 style={{ marginTop: 14 }}>Vakken ({data.vakken.length})</h3>
          <div className="t-wrap"><table className="t" style={{ marginTop: 8 }}><thead><tr><th>Vak</th><th>Voorraad</th><th>Status</th></tr></thead>
            <tbody>{data.vakken.slice(0, 40).map((v) => <tr key={v.id}><td className="m-code">{v.code}</td><td>{v.voorraad}{Number(v.gereserveerd) > 0 ? ` (${v.gereserveerd} res.)` : ''}</td><td><Pil status={v.status} /></td></tr>)}</tbody></table></div>
        </>
      )}

      <h3 style={{ marginTop: 14 }}>Voorraad</h3>
      {data.voorraad.length === 0 ? <Leeg>Geen voorraad op deze plek.</Leeg> : (
        <div className="t-wrap"><table className="t" style={{ marginTop: 8 }}><thead><tr><th>Artikel</th><th>Aantal</th><th>Eigenaar</th></tr></thead>
          <tbody>{data.voorraad.map((v, i) => <tr key={i}><td><strong>{v.sku}</strong><div className="sub">{v.product}{v.tht ? ` · THT ${v.tht}` : ''}{data.vakken.length ? ` · ${v.locatie}` : ''}</div></td><td>{v.aantal}{Number(v.gereserveerd) > 0 ? <div className="sub">{v.gereserveerd} gereserveerd</div> : null}</td><td>{v.eigenaar}</td></tr>)}</tbody></table></div>
      )}

      <h3 style={{ marginTop: 14 }}>Open taken</h3>
      {data.taken.length === 0 ? <Leeg>Geen open taken.</Leeg> : (
        <ul style={{ paddingLeft: 18, margin: '8px 0' }}>{data.taken.map((t) => <li key={t.id}>#{t.nummer} {SOORT_NL[t.soort] ?? t.soort} · <Pil status={t.status} />{t.toegewezen ? ` · ${t.toegewezen}` : ''}{t.order ? ` · ${t.order}` : ''}</li>)}</ul>
      )}

      <h3 style={{ marginTop: 14 }}>Uitzonderingen</h3>
      {data.uitzonderingen.length === 0 ? <Leeg>Geen open uitzonderingen.</Leeg> : (
        <ul style={{ paddingLeft: 18, margin: '8px 0' }}>{data.uitzonderingen.map((u) => <li key={u.id}>{u.soort}: {u.toelichting ?? '-'} ({tijd(u.gemeld_op)})</li>)}</ul>
      )}

      {data.mutaties.length > 0 && (
        <>
          <h3 style={{ marginTop: 14 }}>Laatste boekingen</h3>
          <ul style={{ paddingLeft: 18, margin: '8px 0', fontSize: 13 }}>{data.mutaties.map((m, i) => <li key={i}>{tijd(m.tijd)} · {m.soort} {m.aantal} × {m.sku}{m.door ? ` · ${m.door}` : ''}{m.reden ? ` · ${m.reden}` : ''}</li>)}</ul>
        </>
      )}

      {magInrichten && (
        <div style={{ marginTop: 16, borderTop: '1px solid var(--line2)', paddingTop: 14 }}>
          <h3>Beheer</h3>
          {(l.status === 'geblokkeerd' || data.dock?.status === 'geblokkeerd') ? (
            <button className="m-knop" style={{ marginTop: 10 }} onClick={() => zet('actief')}>Vrijgeven</button>
          ) : (
            <>
              <div className="m-veld" style={{ marginTop: 10 }}>
                <label htmlFor="reden">Reden van blokkeren</label>
                <input id="reden" value={reden} onChange={(e) => setReden(e.target.value)} placeholder="Bijvoorbeeld: deur defect, schade aan stelling" />
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="m-knop gevaar" disabled={reden.trim().length < 3} onClick={() => zet('geblokkeerd')}>Blokkeren</button>
                {l.status === 'concept' && <button className="m-knop" onClick={() => zet('actief')}>In gebruik nemen</button>}
              </div>
              {l.status === 'concept' && <p className="hint">Deze plek staat nog op concept: er kan nog niets naartoe geboekt worden.</p>}
            </>
          )}
        </div>
      )}
      {data.dock && <p className="hint" style={{ marginTop: 12 }}>Kleur van het dock: {DOCK[data.dock.status]?.naam}. Status komt uit de dockplanning in MANET, niet uit een sensor.</p>}
    </aside>
  )
}
