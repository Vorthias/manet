import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { STATUS_NL, statusToon } from '../lib/api'

export function Pil({ status, children }: { status?: string | null; children?: ReactNode }) {
  return <span className={`pil ${statusToon(status)}`}>{children ?? STATUS_NL[status ?? ''] ?? status ?? '-'}</span>
}

export function Melding({ soort, children }: { soort: 'ok' | 'warn' | 'err' | 'info'; children: ReactNode }) {
  return <div className={`melding ${soort}`} role={soort === 'err' ? 'alert' : 'status'}>{children}</div>
}

export function Leeg({ children }: { children: ReactNode }) {
  return <p className="sub" style={{ margin: '8px 0' }}>{children}</p>
}

/** Haalt gegevens op en ververst ze op verzoek of elke `elke` seconden. */
export function useData<T>(laad: () => Promise<T>, deps: unknown[], elke?: number) {
  const [data, setData] = useState<T | null>(null)
  const [fout, setFout] = useState<string | null>(null)
  const [bezig, setBezig] = useState(true)
  const ververs = useCallback(async () => {
    setBezig(true)
    try { setData(await laad()); setFout(null) } catch (e) { setFout((e as Error).message) } finally { setBezig(false) }
    // `deps` bepaalt wanneer opnieuw geladen wordt; `laad` is elke keer een nieuwe functie.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { void ververs() }, [ververs])
  useEffect(() => {
    if (!elke) return
    const t = setInterval(() => void ververs(), elke * 1000)
    return () => clearInterval(t)
  }, [ververs, elke])
  return { data, fout, bezig, ververs }
}

export function Laden({ fout, bezig, leeg }: { fout: string | null; bezig: boolean; leeg?: boolean }) {
  if (fout) return <Melding soort="err">Kon de gegevens niet ophalen: {fout}</Melding>
  if (bezig && leeg) return <div className="skel" style={{ height: 120 }} aria-label="Laden" />
  return null
}

export function tijd(s: string | null | undefined) {
  if (!s) return '-'
  return new Date(s).toLocaleString('nl-NL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

/** Paginakop zoals in de schermvoorbeelden: een regel erboven (optioneel), grote titel, uitleg en knoppen rechts. */
export function Kop({ titel, uitleg, boven, acties }: { titel: string; uitleg?: ReactNode; boven?: ReactNode; acties?: ReactNode }) {
  return (
    <div className="kop">
      <div className="kop-tekst">
        {boven && <div className="boven">{boven}</div>}
        <h1>{titel}</h1>
        {uitleg && <p>{uitleg}</p>}
      </div>
      {acties && <div className="kop-acties">{acties}</div>}
    </div>
  )
}

/** Tegels met een cijfer, zoals bovenaan de schermen in de schermvoorbeelden. */
export function Tegels({ items }: { items: { titel: string; waarde: ReactNode; sub?: ReactNode }[] }) {
  return (
    <div className="tegels">
      {items.map((t) => (
        <div className="tegel" key={t.titel}>
          <div className="tegel-titel">{t.titel}</div>
          <div className="tegel-cijfer">{t.waarde}</div>
          {t.sub && <div className="tegel-sub">{t.sub}</div>}
        </div>
      ))}
    </div>
  )
}

/** Keuzeknoppen in de vorm van pillen (filters). */
export function Pillen<T extends string>({ label, keuzes, waarde, kies }: { label: string; keuzes: { id: T; naam: string }[]; waarde: T; kies: (id: T) => void }) {
  return (
    <div className="pillen" role="group" aria-label={label}>
      {keuzes.map((k) => <button key={k.id} type="button" aria-pressed={k.id === waarde} onClick={() => kies(k.id)}>{k.naam}</button>)}
    </div>
  )
}
