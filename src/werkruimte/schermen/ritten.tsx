import { useState } from 'react'
import { api, nieuweSleutel, type MijnRit } from '../lib/api'
import { sb } from '../lib/supabase'
import { Laden, Leeg, Melding, Pil, useData } from '../components/ui'

// Het pad van een POD-bestand blijft bewaard tot MANET de aflevering bevestigt. Valt het bereik weg, dan gebruikt
// de volgende poging hetzelfde pad: geen tweede bestand en, omdat registreer_pod idempotent is, geen tweede POD.
const POD_PAD = (opdracht: string) => `manet.pod.${opdracht}`

/**
 * Chauffeursweergave (telefoon of tablet). Alleen de eigen ritten: ontvanger, adres, afspraken en POD-taken.
 * Geen prijzen, orderregels of voorraad. Geen GPS of tracking: die koppeling is nog niet geconfigureerd.
 */
export function MijnRitten() {
  const ritten = useData(() => api.mijnRitten(), [], 60)
  const [melding, setMelding] = useState<{ soort: 'ok' | 'err' | 'warn'; tekst: string } | null>(null)
  const [bestand, setBestand] = useState<Record<string, File | null>>({})
  const [bezig, setBezig] = useState<string | null>(null)

  const vertrek = async (r: MijnRit) => {
    setBezig(r.id)
    try { await api.startRit(r.id); setMelding({ soort: 'ok', tekst: 'Vertrek vastgelegd. Goede rit.' }); await ritten.ververs() }
    catch (e) { setMelding({ soort: 'err', tekst: (e as Error).message }) }
    finally { setBezig(null) }
  }

  const lever = async (o: MijnRit['opdrachten'][number]) => {
    const f = bestand[o.id]
    if (!f) return
    setBezig(o.id)
    try {
      let pad = localStorage.getItem(POD_PAD(o.id))
      if (!pad) {
        const ext = (f.name.split('.').pop() || 'jpg').replace(/[^\w]/g, '').slice(0, 5) || 'jpg'
        pad = `${o.id}/${nieuweSleutel('pod')}.${ext}`
        localStorage.setItem(POD_PAD(o.id), pad)
      }
      const up = await sb().storage.from('manet-pod').upload(pad, f, { upsert: false, contentType: f.type || undefined })
      if (up.error && !/exist|duplicate/i.test(up.error.message)) {
        throw new Error(/bucket/i.test(up.error.message)
          ? 'De opslag voor POD-bestanden is nog niet ingericht.'
          : `Bestand niet opgeslagen (${up.error.message}).`)
      }
      const r = await api.registreerPod(o.id, pad)
      localStorage.removeItem(POD_PAD(o.id))
      setMelding({ soort: 'ok', tekst: r.dubbel ? `Aflevering ${o.order} was al vastgelegd.` : `Aflevering ${o.order} vastgelegd met bewijs.` })
      setBestand({ ...bestand, [o.id]: null })
      await ritten.ververs()
    } catch (e) {
      setMelding({ soort: 'err', tekst: `${(e as Error).message} De aflevering is nog niet vastgelegd. Probeer opnieuw zodra er bereik is.` })
    } finally { setBezig(null) }
  }

  return (
    <div className="ritten">
      <p className="sub" style={{ marginTop: 0 }}>Je ziet alleen ritten die aan jou zijn toegewezen. Live GPS en tracking zijn nog niet geconfigureerd.</p>
      {melding && <Melding soort={melding.soort}>{melding.tekst}</Melding>}
      <Laden fout={ritten.fout} bezig={ritten.bezig} leeg={!ritten.data} />
      {ritten.data && ritten.data.length === 0 && <Leeg>Geen ritten voor jou.</Leeg>}
      {(ritten.data ?? []).map((r) => {
        const allesGeladen = r.opdrachten.length > 0 && r.opdrachten.every((o) => o.zendingstatus === 'geladen' || o.status !== 'toegewezen')
        return (
          <section key={r.id} className="kaart" style={{ marginBottom: 12 }}>
            <div className="stap">{r.vervoerder}</div>
            <h2 style={{ margin: '4px 0' }}>Rit {r.datum} <Pil status={r.status} /></h2>
            <p className="sub" style={{ marginTop: 0 }}>{r.voertuig ? `Voertuig ${r.voertuig} · ` : ''}{r.opdrachten.length} adres(sen)</p>
            {r.status === 'gepland' && (
              <>
                <button className="m-knop groot" disabled={!allesGeladen || bezig === r.id} onClick={() => vertrek(r)}>Vertrek</button>
                {!allesGeladen && <p className="hint">Vertrekken kan pas als alle zendingen geladen zijn.</p>}
              </>
            )}
            {r.opdrachten.map((o, i) => (
              <div key={o.id} className="regel" style={{ marginTop: 10 }}>
                <div className="stap">Stop {i + 1} · order <span className="m-code">{o.order}</span>{o.dock ? <> · dock <span className="m-code">{o.dock}</span></> : null}</div>
                <strong>{o.ontvanger}</strong>
                <div>{o.adres ?? <span className="sub">Adres nog niet ingevuld: vraag de planner.</span>}</div>
                {o.instructies && <div className="sub">Afspraak: {o.instructies}</div>}
                <div style={{ marginTop: 6 }}><Pil status={o.status} /> {o.pod && <span className="sub">POD aanwezig</span>}</div>
                {o.status === 'onderweg' && !o.pod && (
                  <div style={{ marginTop: 10 }}>
                    <label htmlFor={`pod-${o.id}`}>Foto of handtekening als bewijs van aflevering</label>
                    <input id={`pod-${o.id}`} type="file" accept="image/*" capture="environment" onChange={(e) => setBestand({ ...bestand, [o.id]: e.target.files?.[0] ?? null })} />
                    <button className="m-knop groot" style={{ marginTop: 8 }} disabled={!bestand[o.id] || bezig === o.id} onClick={() => lever(o)}>
                      {bezig === o.id ? 'Bezig…' : 'Aflevering bevestigen'}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}
