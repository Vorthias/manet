import { useMemo, useRef, useState, type PointerEvent as RPointerEvent, type WheelEvent } from 'react'
import type { PlattegrondData, Plek, Zone } from '../lib/api'

// Kleuren per groep: de portaalkleuren van MANET, zoals op de plattegrond in de schermvoorbeelden.
export const GROEP: Record<string, { kleur: string; naam: string }> = {
  in: { kleur: '#1B6B3A', naam: 'Inbound' },
  opsl: { kleur: '#1F5FBF', naam: 'Opslag droog' },
  temp: { kleur: '#0F6A73', naam: 'Temperatuur' },
  out: { kleur: '#A8275A', naam: 'Outbound' },
  tl: { kleur: '#A8480A', naam: 'Transport & Logistiek' },
  sup: { kleur: '#5B3FA8', naam: 'Ondersteuning' },
  apart: { kleur: '#B42318', naam: 'Apart' },
  weg: { kleur: '#5B6876', naam: 'Hoofdpad' },
}
export const DOCK: Record<string, { kleur: string; naam: string }> = {
  vrij: { kleur: '#1B6B3A', naam: 'Vrij' },
  gepland: { kleur: '#1F5FBF', naam: 'Gepland' },
  in_gebruik: { kleur: '#A8480A', naam: 'In gebruik' },
  geblokkeerd: { kleur: '#B42318', naam: 'Geblokkeerd' },
}

function meng(hex: string, a: number) {
  const h = hex.replace('#', '')
  const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))
  return '#' + c.map((v) => Math.round(255 * (1 - a) + v * a).toString(16).padStart(2, '0')).join('')
}

export type Filter = 'alles' | 'docks' | 'taken' | 'uitzonderingen' | 'geblokkeerd'

interface Props {
  data: PlattegrondData
  gekozen: string | null
  onKies: (id: string, soort: 'zone' | 'plek') => void
  markeer?: string[]          // locaties van een taak of route, in looprichting
  filter?: Filter
  compact?: boolean           // tablet en MC2200: grotere raakvlakken, minder tekst
}

export function Plattegrond({ data, gekozen, onKies, markeer = [], filter = 'alles', compact = false }: Props) {
  const grens = useMemo(() => {
    const alle = [...data.zones, ...data.locaties]
    if (!alle.length) return { x: 0, y: 0, w: 100, h: 60 }
    const x0 = Math.min(...alle.map((r) => r.x)), y0 = Math.min(...alle.map((r) => r.y))
    const x1 = Math.max(...alle.map((r) => r.x + r.w)), y1 = Math.max(...alle.map((r) => r.y + r.h))
    return { x: x0 - 2, y: y0 - 2, w: x1 - x0 + 4, h: y1 - y0 + 4 }
  }, [data])
  const [vb, setVb] = useState(grens)
  const sleep = useRef<{ x: number; y: number; vb: typeof vb } | null>(null)
  const svg = useRef<SVGSVGElement>(null)

  const zoom = (f: number, cx = vb.x + vb.w / 2, cy = vb.y + vb.h / 2) => {
    const w = Math.min(grens.w * 1.2, Math.max(12, vb.w * f)), h = (w / vb.w) * vb.h
    setVb({ x: cx - (cx - vb.x) * (w / vb.w), y: cy - (cy - vb.y) * (h / vb.h), w, h })
  }
  const opWiel = (e: WheelEvent<SVGSVGElement>) => {
    const r = svg.current!.getBoundingClientRect()
    zoom(e.deltaY > 0 ? 1.15 : 0.87, vb.x + ((e.clientX - r.left) / r.width) * vb.w, vb.y + ((e.clientY - r.top) / r.height) * vb.h)
  }
  const omlaag = (e: RPointerEvent<SVGSVGElement>) => { sleep.current = { x: e.clientX, y: e.clientY, vb } }
  const beweeg = (e: RPointerEvent<SVGSVGElement>) => {
    if (!sleep.current) return
    const r = svg.current!.getBoundingClientRect()
    const dx = ((e.clientX - sleep.current.x) / r.width) * sleep.current.vb.w, dy = ((e.clientY - sleep.current.y) / r.height) * sleep.current.vb.h
    if (Math.abs(dx) + Math.abs(dy) > 0.5) { svg.current!.setPointerCapture(e.pointerId); setVb({ ...sleep.current.vb, x: sleep.current.vb.x - dx, y: sleep.current.vb.y - dy }) }
  }
  const los = () => { sleep.current = null }

  const zichtbaar = (p: Plek) => {
    if (filter === 'docks') return p.soort === 'dock' || p.soort === 'baan'
    if (filter === 'taken') return p.open_taken > 0
    if (filter === 'uitzonderingen') return p.open_uitzonderingen > 0
    if (filter === 'geblokkeerd') return p.status === 'geblokkeerd' || p.dock?.status === 'geblokkeerd' || p.vakken_geblokkeerd > 0
    return true
  }
  const dim = filter !== 'alles'
  const fs = compact ? 1.9 : 1.5
  const kies = (id: string, soort: 'zone' | 'plek') => (e: { stopPropagation: () => void }) => { e.stopPropagation(); onKies(id, soort) }
  const toets = (id: string, soort: 'zone' | 'plek') => (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onKies(id, soort) } }
  const volgorde = new Map(markeer.map((id, i) => [id, i + 1]))

  const zoneVlak = (z: Zone) => {
    const g = GROEP[z.groep] ?? GROEP.weg!
    const sel = gekozen === z.id
    return (
      <g key={z.id} role="button" tabIndex={0} aria-label={`Zone ${z.code}, ${z.naam}${z.status === 'concept' ? ', concept' : ''}`}
         onClick={kies(z.id, 'zone')} onKeyDown={toets(z.id, 'zone')} style={{ cursor: 'pointer' }} opacity={dim ? 0.55 : 1}>
        <rect x={z.x} y={z.y} width={z.w} height={z.h} fill={meng(g.kleur, z.groep === 'weg' ? 0.08 : 0.12)} stroke={sel ? '#16202B' : g.kleur}
              strokeWidth={sel ? 0.6 : 0.25} strokeDasharray={z.status === 'concept' ? '1 0.6' : undefined} />
        {z.w > 8 && z.h > 4 && (
          <text x={z.x + 1} y={z.y + fs + 0.6} fontSize={fs} fontWeight={700} fill={g.kleur} style={{ pointerEvents: 'none' }}>
            {z.code}{!compact && z.w > 22 ? ` · ${z.naam}` : ''}
          </text>
        )}
      </g>
    )
  }

  const plekVlak = (p: Plek) => {
    const z = data.zones.find((q) => q.code === p.zone)
    const g = GROEP[z?.groep ?? 'weg'] ?? GROEP.weg!
    const sel = gekozen === p.id
    const route = volgorde.get(p.id)
    const isDock = p.soort === 'dock'
    const ds = p.dock ? DOCK[p.dock.status] : null
    const geblokkeerd = p.status === 'geblokkeerd' || p.dock?.status === 'geblokkeerd'
    const kleur = ds?.kleur ?? (p.soort === 'gang' ? meng(g.kleur, 0.35) : g.kleur)
    const zicht = zichtbaar(p)
    const raak = compact && (isDock || p.soort === 'gang') ? 0.8 : 0   // groter raakvlak op tablet en scanner
    return (
      <g key={p.id} role="button" tabIndex={0} onClick={kies(p.id, 'plek')} onKeyDown={toets(p.id, 'plek')} style={{ cursor: 'pointer' }}
         aria-label={`${p.code}${ds ? ', dock ' + ds.naam.toLowerCase() : ''}${p.status === 'concept' ? ', concept' : ''}${p.open_taken ? `, ${p.open_taken} open taken` : ''}`}
         opacity={dim && !zicht ? 0.25 : 1}>
        {raak > 0 && <rect x={p.x - raak} y={p.y - raak} width={p.w + raak * 2} height={p.h + raak * 2} fill="transparent" />}
        <rect x={p.x} y={p.y} width={p.w} height={p.h} rx={isDock ? 0.3 : 0.15}
              fill={isDock ? kleur : p.soort === 'gang' ? kleur : meng(kleur, 0.18)}
              stroke={route && !sel ? '#16202B' : kleur} strokeWidth={route && !sel ? Math.min(0.3, Math.min(p.w, p.h) * 0.15) : 0.15}
              strokeDasharray={p.status === 'concept' && !isDock ? '0.8 0.5' : p.dock?.status === 'gepland' ? '0.7 0.4' : undefined} />
        {sel && <rect x={p.x - 0.35} y={p.y - 0.35} width={p.w + 0.7} height={p.h + 0.7} rx={0.4} fill="none" stroke="#0F6A73" strokeWidth={0.25} style={{ pointerEvents: 'none' }} />}
        {geblokkeerd && <path d={`M${p.x} ${p.y}L${p.x + p.w} ${p.y + p.h}M${p.x + p.w} ${p.y}L${p.x} ${p.y + p.h}`} stroke={isDock ? '#fff' : '#B42318'} strokeWidth={0.3} />}
        {isDock && (
          <text x={p.x + p.w / 2} y={p.y + p.h / 2 + 0.45} fontSize={1.1} textAnchor="middle" fill="#fff" fontWeight={700} style={{ pointerEvents: 'none' }}>
            {p.code.replace('DOCK-', '').replace('-', ' ')}
          </text>
        )}
        {(p.soort === 'baan' || p.soort === 'werkplek' || p.soort === 'bulkvak' || p.soort === 'yard' || p.soort === 'poort') && p.h > 3 && !compact && (
          <text x={p.x + p.w / 2} y={p.y + p.h / 2} fontSize={0.9} textAnchor="middle" fill={kleur} fontWeight={600} style={{ pointerEvents: 'none' }}
                transform={p.h > p.w * 2 ? `rotate(-90 ${p.x + p.w / 2} ${p.y + p.h / 2})` : undefined}>
            {p.code}
          </text>
        )}
        {p.open_taken > 0 && !route && (
          <g style={{ pointerEvents: 'none' }}>
            <circle cx={p.x + p.w} cy={p.y} r={1.1} fill="#16202B" />
            <text x={p.x + p.w} y={p.y + 0.45} fontSize={1.2} textAnchor="middle" fill="#fff" fontWeight={700}>{p.open_taken}</text>
          </g>
        )}
        {p.open_uitzonderingen > 0 && <circle cx={p.x} cy={p.y} r={0.8} fill="#B42318" stroke="#fff" strokeWidth={0.2} style={{ pointerEvents: 'none' }} />}
        {route && (
          <g style={{ pointerEvents: 'none' }}>
            <circle cx={p.x + p.w / 2} cy={p.y - 1.6} r={1.4} fill="#16202B" />
            <text x={p.x + p.w / 2} y={p.y - 1.1} fontSize={1.5} textAnchor="middle" fill="#fff" fontWeight={800}>{route}</text>
          </g>
        )}
      </g>
    )
  }

  // route tussen gemarkeerde plekken, in looprichting
  const routePunten = markeer.map((id) => data.locaties.find((p) => p.id === id)).filter(Boolean) as Plek[]

  return (
    <div className="plan">
      <svg ref={svg} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} role="group" aria-label={`Plattegrond ${data.magazijn?.naam ?? ''}`}
           onWheel={opWiel} onPointerDown={omlaag} onPointerMove={beweeg} onPointerUp={los} onPointerLeave={los}>
        <rect x={grens.x} y={grens.y} width={grens.w} height={grens.h} fill="#FAFBFC" />
        {data.zones.map(zoneVlak)}
        {data.locaties.filter((p) => p.soort === 'gang').map(plekVlak)}
        {data.locaties.filter((p) => p.soort !== 'gang').map(plekVlak)}
        {routePunten.length > 1 && (
          <polyline points={routePunten.map((p) => `${p.x + p.w / 2},${p.y + p.h / 2}`).join(' ')} fill="none" stroke="#16202B" strokeWidth={0.35} strokeDasharray="1 0.6" style={{ pointerEvents: 'none' }} />
        )}
      </svg>
      <div className="bediening">
        <button type="button" aria-label="Inzoomen" onClick={() => zoom(0.75)}>+</button>
        <button type="button" aria-label="Uitzoomen" onClick={() => zoom(1.33)}>−</button>
        <button type="button" aria-label="Hele plattegrond" onClick={() => setVb(grens)} style={{ fontSize: 14 }}>⤢</button>
      </div>
    </div>
  )
}

export function Legenda() {
  return (
    <div className="plan-legenda" aria-label="Legenda">
      {Object.entries(GROEP).map(([k, g]) => <span key={k}><i style={{ background: meng(g.kleur, 0.25), border: `1px solid ${g.kleur}` }} />{g.naam}</span>)}
      {Object.entries(DOCK).map(([k, d]) => <span key={k}><i style={{ background: d.kleur }} />Dock {d.naam.toLowerCase()}</span>)}
      <span><i style={{ background: '#fff', border: '1px dashed #5B6876' }} />Concept (nog niet in gebruik)</span>
      <span><i style={{ background: '#16202B', borderRadius: 7 }} />Open taken</span>
      <span><i style={{ background: '#B42318', borderRadius: 7 }} />Uitzondering</span>
    </div>
  )
}
