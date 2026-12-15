import { useState } from 'react'
import { api, MAG, niveau, type Context, type Magazijn } from '../lib/api'
import { DOCK } from '../components/plattegrond'
import { Laden, Leeg, Melding, Pil, tijd, useData } from '../components/ui'

/** Planning en dispatch: docks, transportopdrachten en ritten. Geen GPS of tracking: die koppeling is nog niet geconfigureerd. */
export function Transport({ ctx, magazijn }: { ctx: Context; magazijn: Magazijn | null }) {
  const tr = useData(() => api.transport(), [], 30)
  const werk = useData(() => api.transportWerk(), [], 30)
  const [vervoerderVoor, setVervoerderVoor] = useState<Record<string, string>>({})
  const [ritVoor, setRitVoor] = useState<Record<string, string>>({})
  const vandaag = new Date().toLocaleDateString('sv-SE')
  const [nieuweRit, setNieuweRit] = useState({ uitvoerder: '', datum: vandaag, chauffeur: '', voertuig: '' })
  const plan = useData(() => magazijn ? api.plattegrond(magazijn.id) : Promise.resolve(null), [magazijn?.id], 30)
  const [melding, setMelding] = useState<{ soort: 'ok' | 'err'; tekst: string } | null>(null)
  const [keuze, setKeuze] = useState({ opdracht: '', dock: '', van: '', tot: '' })
  const magPlannen = magazijn ? niveau(ctx, 'docks_planning', magazijn.uitvoerder_id) >= MAG.wijzigen : false
  const docks = (plan.data?.locaties ?? []).filter((p) => p.dock)

  const planDock = async () => {
    try {
      await api.planDock(keuze.dock, new Date(keuze.van).toISOString(), new Date(keuze.tot).toISOString(), keuze.opdracht || undefined)
      setMelding({ soort: 'ok', tekst: 'Dock gepland.' }); setKeuze({ opdracht: '', dock: '', van: '', tot: '' })
      await tr.ververs(); await plan.ververs()
    } catch (e) { setMelding({ soort: 'err', tekst: (e as Error).message.includes('exclusion') ? 'Dit dock is in die tijd al gepland.' : (e as Error).message }) }
  }

  const magTransport = niveau(ctx, 'transport') >= MAG.wijzigen
  const vervoerders = werk.data?.vervoerders ?? []
  const planbaar = vervoerders.filter((v) => v.ritten_plannen)
  const ritVervoerder = planbaar.find((v) => v.id === nieuweRit.uitvoerder) ?? planbaar[0]
  const doe = async (actie: () => Promise<unknown>, ok: string) => {
    try { await actie(); setMelding({ soort: 'ok', tekst: ok }); await Promise.all([tr.ververs(), werk.ververs(), plan.ververs()]) }
    catch (e) { setMelding({ soort: 'err', tekst: (e as Error).message }) }
  }

  return (
    <>
      <Melding soort="info">Ritstatus komt van de chauffeur in MANET (vertrek en POD). Live GPS, telematica en trackingkoppelingen zijn nog niet geconfigureerd.</Melding>
      {melding && <Melding soort={melding.soort}>{melding.tekst}</Melding>}
      {magazijn && (
        <section className="kaart" style={{ marginBottom: 16 }}>
          <h2>Docks {magazijn.naam}</h2>
          {!plan.data ? <Laden fout={plan.fout} bezig={plan.bezig} leeg /> : docks.length === 0 ? <Leeg>Nog geen docks: de plattegrond is nog niet ingelezen.</Leeg> : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8, marginTop: 10 }}>
              {docks.map((d) => (
                <div key={d.id} style={{ border: `2px solid ${DOCK[d.dock!.status]?.kleur ?? '#5B6876'}`, borderRadius: 10, padding: 10 }}>
                  <strong style={{ fontFamily: 'ui-monospace, Menlo, monospace' }}>{d.code}</strong>
                  <div><Pil status={d.dock!.status} /></div>
                  <div className="sub">{d.dock!.volgende_van ? `${tijd(d.dock!.volgende_van)} tot ${tijd(d.dock!.volgende_tot)}` : d.status === 'concept' ? 'concept' : ''}</div>
                </div>
              ))}
            </div>
          )}
          {magPlannen && docks.length > 0 && (
            <div style={{ marginTop: 16, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, alignItems: 'end' }}>
              <div><label htmlFor="d-op">Opdracht</label>
                <select id="d-op" value={keuze.opdracht} onChange={(e) => setKeuze({ ...keuze, opdracht: e.target.value })}>
                  <option value="">Zonder opdracht (bijvoorbeeld leverancier)</option>
                  {(tr.data?.opdrachten ?? []).filter((o) => ['concept', 'gepland', 'toegewezen'].includes(o.status)).map((o) => <option key={o.id} value={o.id}>{o.order} · {o.uitvoerder}</option>)}
                </select></div>
              <div><label htmlFor="d-dock">Dock</label>
                <select id="d-dock" value={keuze.dock} onChange={(e) => setKeuze({ ...keuze, dock: e.target.value })}>
                  <option value="">Kies dock</option>
                  {docks.filter((d) => d.dock!.status !== 'geblokkeerd').map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}
                </select></div>
              <div><label htmlFor="d-van">Van</label><input id="d-van" type="datetime-local" value={keuze.van} onChange={(e) => setKeuze({ ...keuze, van: e.target.value })} /></div>
              <div><label htmlFor="d-tot">Tot</label><input id="d-tot" type="datetime-local" value={keuze.tot} onChange={(e) => setKeuze({ ...keuze, tot: e.target.value })} /></div>
              <button className="m-knop" disabled={!keuze.dock || !keuze.van || !keuze.tot} onClick={planDock}>Dock plannen</button>
            </div>
          )}
        </section>
      )}
      {magTransport && (
        <section className="kaart" style={{ marginBottom: 16 }}>
          <h2>Klaar voor transport</h2>
          <p className="sub">Ingepakte zendingen op de verzendbuffer, nog zonder transportopdracht. Een zending krijgt nooit een tweede opdracht.</p>
          {!werk.data ? <Laden fout={werk.fout} bezig={werk.bezig} leeg /> : werk.data.klaar.length === 0 ? <Leeg>Niets klaar voor transport.</Leeg> : (
            <div className="t-wrap"><table className="t" style={{ marginTop: 10 }}>
              <thead><tr><th>Order</th><th>Ontvanger</th><th>Buffer</th><th>Vervoerder</th><th></th></tr></thead>
              <tbody>{werk.data.klaar.map((z) => {
                const gekozen = vervoerderVoor[z.zending_id] ?? (vervoerders.length === 1 ? (vervoerders[0]?.id ?? '') : '')
                return (
                  <tr key={z.zending_id}>
                    <td className="m-code">{z.order}<div className="sub">{z.leverdatum ? `leveren ${z.leverdatum}` : ''}</div></td>
                    <td>{z.ontvanger}<div className="sub">{z.adres ?? 'Adres nog niet ingevuld'}</div></td>
                    <td className="m-code">{z.buffer ?? '-'}</td>
                    <td>{vervoerders.length === 0 ? <span className="sub">Geen vervoerder beschikbaar</span> : (
                      <select aria-label={`Vervoerder voor ${z.order}`} value={gekozen} onChange={(e) => setVervoerderVoor({ ...vervoerderVoor, [z.zending_id]: e.target.value })}>
                        <option value="">Kies vervoerder</option>
                        {vervoerders.map((v) => <option key={v.id} value={v.id}>{v.naam}</option>)}
                      </select>)}</td>
                    <td><button className="m-knop" disabled={!gekozen} onClick={() => doe(() => api.maakOpdracht(z.zending_id, gekozen), `Transportopdracht voor ${z.order} gemaakt. Plan nu een dock voor het laden.`)}>Transportopdracht maken</button></td>
                  </tr>
                )
              })}</tbody>
            </table></div>
          )}
          <p className="hint" style={{ marginTop: 8 }}>Externe vervoerders en hun tarieven zijn nog niet ingericht. Er is geen koppeling met systemen van vervoerders.</p>
        </section>
      )}
      {ritVervoerder && (
        <section className="kaart" style={{ marginBottom: 16 }}>
          <h2>Rit plannen</h2>
          <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, alignItems: 'end' }}>
            {planbaar.length > 1 && <div><label htmlFor="r-uit">Vervoerder</label>
              <select id="r-uit" value={ritVervoerder.id} onChange={(e) => setNieuweRit({ ...nieuweRit, uitvoerder: e.target.value, chauffeur: '' })}>
                {planbaar.map((v) => <option key={v.id} value={v.id}>{v.naam}</option>)}
              </select></div>}
            <div><label htmlFor="r-datum">Datum</label><input id="r-datum" type="date" value={nieuweRit.datum} onChange={(e) => setNieuweRit({ ...nieuweRit, datum: e.target.value })} /></div>
            <div><label htmlFor="r-ch">Chauffeur</label>
              <select id="r-ch" value={nieuweRit.chauffeur} onChange={(e) => setNieuweRit({ ...nieuweRit, chauffeur: e.target.value })}>
                <option value="">Nog niet bekend</option>
                {ritVervoerder.chauffeurs.map((c) => <option key={c.id} value={c.id}>{c.naam}</option>)}
              </select></div>
            <div><label htmlFor="r-voertuig">Voertuig</label><input id="r-voertuig" placeholder="Kenteken of naam" value={nieuweRit.voertuig} onChange={(e) => setNieuweRit({ ...nieuweRit, voertuig: e.target.value })} /></div>
            <button className="m-knop" disabled={!nieuweRit.datum} onClick={() => doe(() => api.planRit(ritVervoerder.id, nieuweRit.datum, nieuweRit.chauffeur || null, nieuweRit.voertuig.trim() || null), 'Rit gepland. Koppel er nu transportopdrachten aan.')}>Rit plannen</button>
          </div>
          {ritVervoerder.chauffeurs.length === 0 && <p className="hint" style={{ marginTop: 8 }}>Nog geen actieve chauffeurs. Accounts maakt alleen de platformbeheerder aan.</p>}
        </section>
      )}
      <Laden fout={tr.fout} bezig={tr.bezig} leeg={!tr.data} />
      {tr.data && (
        <div className="raster" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))' }}>
          <section className="kaart">
            <h2>Transportopdrachten</h2>
            {tr.data.opdrachten.length === 0 ? <Leeg>Geen opdrachten.</Leeg> : (
              <div className="t-wrap"><table className="t" style={{ marginTop: 10 }}><thead><tr><th>Order</th><th>Vervoerder</th><th>Dock</th><th>Rit</th><th>Status</th></tr></thead>
                <tbody>{tr.data.opdrachten.map((o) => {
                  const ritten = tr.data!.ritten.filter((r) => r.status === 'gepland' && r.uitvoerder_id === o.uitvoerder_id)
                  const kanKoppelen = !o.rit_id && ['concept', 'gepland'].includes(o.status) && planbaar.some((v) => v.id === o.uitvoerder_id)
                  const gekozen = ritVoor[o.id] ?? (ritten.length === 1 ? (ritten[0]?.id ?? '') : '')
                  return (
                    <tr key={o.id}>
                      <td className="m-code">{o.order}<div className="sub">{o.modaliteit}</div></td>
                      <td>{o.uitvoerder}</td>
                      <td className="m-code">{o.dock ?? '-'}</td>
                      <td>{o.ritdatum ?? (kanKoppelen ? (ritten.length === 0 ? <span className="sub">Plan eerst een rit</span> : (
                        <span style={{ display: 'flex', gap: 6 }}>
                          <select aria-label={`Rit voor ${o.order}`} value={gekozen} onChange={(e) => setRitVoor({ ...ritVoor, [o.id]: e.target.value })} style={{ minWidth: 120 }}>
                            <option value="">Kies rit</option>
                            {ritten.map((r) => <option key={r.id} value={r.id}>{r.datum}{r.chauffeur ? ` · ${r.chauffeur}` : ''}</option>)}
                          </select>
                          <button className="m-knop licht" disabled={!gekozen} onClick={() => doe(() => api.koppelRit(o.id, gekozen), `Opdracht ${o.order} aan de rit gekoppeld.`)}>Koppel</button>
                        </span>)) : '-')}</td>
                      <td><Pil status={o.status} /></td>
                    </tr>
                  )
                })}</tbody></table></div>
            )}
          </section>
          <section className="kaart">
            <h2>Ritten</h2>
            {tr.data.ritten.length === 0 ? <Leeg>Geen ritten.</Leeg> : (
              <div className="t-wrap"><table className="t" style={{ marginTop: 10 }}><thead><tr><th>Datum</th><th>Chauffeur</th><th>Opdrachten</th><th>Status</th></tr></thead>
                <tbody>{tr.data.ritten.map((r) => <tr key={r.id}><td>{r.datum}<div className="sub">{r.voertuig ?? ''}</div></td><td>{r.chauffeur ?? '-'}</td><td>{r.opdrachten}</td><td><Pil status={r.status} /></td></tr>)}</tbody></table></div>
            )}
          </section>
        </div>
      )}
    </>
  )
}
