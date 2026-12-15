import { useState } from 'react'
import { api, MAG, niveau, SOORT_NL, type Context, type Magazijn, type Taak } from '../lib/api'
import { Plattegrond } from '../components/plattegrond'
import { Laden, Leeg, Melding, Pil, tijd, useData } from '../components/ui'

/** Takenbord voor Magazijn Manager en Teamleider: verdelen, opvolgen, route op de plattegrond. */
export function Taken({ ctx, magazijn }: { ctx: Context; magazijn: Magazijn }) {
  const taken = useData(() => api.taken(magazijn.id), [magazijn.id], 20)
  const mensen = useData(() => api.uitvoerders(magazijn.id), [magazijn.id])
  const plan = useData(() => api.plattegrond(magazijn.id), [magazijn.id])
  const [gekozen, setGekozen] = useState<Taak | null>(null)
  const [melding, setMelding] = useState<{ soort: 'ok' | 'err'; tekst: string } | null>(null)
  const magVerdelen = niveau(ctx, 'magazijntaken', magazijn.uitvoerder_id) >= MAG.wijzigen

  const wijs = async (t: Taak, gebruiker: string) => {
    try { await api.wijsToe(t.id, gebruiker); setMelding({ soort: 'ok', tekst: `Taak #${t.nummer} toegewezen.` }); await taken.ververs(); await mensen.ververs() }
    catch (e) { setMelding({ soort: 'err', tekst: (e as Error).message }) }
  }

  const lijst = taken.data ?? []
  const groepen: [string, Taak[]][] = [
    ['Aandacht nodig', lijst.filter((t) => ['geblokkeerd', 'controle_nodig'].includes(t.status))],
    ['Wacht op toewijzing', lijst.filter((t) => ['vrijgegeven', 'wacht_op_toewijzing'].includes(t.status))],
    ['Bezig', lijst.filter((t) => ['toegewezen', 'in_uitvoering'].includes(t.status))],
  ]

  return (
    <>
      {melding && <Melding soort={melding.soort}>{melding.tekst}</Melding>}
      <Laden fout={taken.fout} bezig={taken.bezig} leeg={!taken.data} />
      <div className="plan-wrap">
        <div>
          {groepen.map(([kop, rijen]) => (
            <section key={kop} style={{ marginBottom: 18 }}>
              <h2 style={{ marginBottom: 8 }}>{kop} <span className="sub">({rijen.length})</span></h2>
              {rijen.length === 0 ? <Leeg>Niets.</Leeg> : (
                <div className="t-wrap"><table className="t">
                  <thead><tr><th>Taak</th><th>Order</th><th>Locaties</th><th>Voortgang</th><th>Status</th><th>Medewerker</th></tr></thead>
                  <tbody>
                    {rijen.map((t) => (
                      <tr key={t.id} className={`klik ${gekozen?.id === t.id ? 'hit' : ''}`} onClick={() => setGekozen(t)}>
                        <td><strong>#{t.nummer}</strong> {SOORT_NL[t.soort] ?? t.soort}<div className="sub">Prio {t.prioriteit}{t.deadline ? ` · voor ${tijd(t.deadline)}` : ''}</div></td>
                        <td>{t.order ?? '-'}</td>
                        <td style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 13 }}>{(t.locaties ?? []).join(', ') || '-'}</td>
                        <td>{t.regels ? `${t.regels_klaar}/${t.regels}` : '-'}</td>
                        <td><Pil status={t.status} /></td>
                        <td onClick={(e) => e.stopPropagation()}>
                          {magVerdelen && !['in_uitvoering', 'controle_nodig'].includes(t.status) ? (
                            <select aria-label={`Medewerker voor taak ${t.nummer}`} value={t.toegewezen_aan ?? ''} onChange={(e) => e.target.value && wijs(t, e.target.value)} style={{ minWidth: 170 }}>
                              <option value="">Kies medewerker</option>
                              {(mensen.data ?? []).map((m) => <option key={m.gebruiker_id} value={m.gebruiker_id}>{m.naam} ({m.open_taken} open)</option>)}
                            </select>
                          ) : (t.toegewezen ?? '-')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              )}
            </section>
          ))}
        </div>
        <aside className="kaart detail">
          <h2>{gekozen ? `Route taak #${gekozen.nummer}` : 'Route op de plattegrond'}</h2>
          <p className="sub">{gekozen ? `${SOORT_NL[gekozen.soort] ?? gekozen.soort}: ${(gekozen.locaties ?? []).join(' → ') || 'geen locaties'}` : 'Kies een taak om de locaties te zien.'}</p>
          {plan.data && plan.data.zones.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <Plattegrond data={plan.data} gekozen={null} onKies={() => {}} markeer={gekozen?.locatie_ids ?? []} compact />
            </div>
          )}
        </aside>
      </div>
    </>
  )
}
