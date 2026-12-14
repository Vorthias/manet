import { useSyncExternalStore } from 'react'
import { sb } from './supabase'

/**
 * Wachtrij voor boekingen vanaf de scanner. Elke boeking krijgt een vaste sleutel en blijft bewaard
 * tot de server haar heeft bevestigd. Valt het wifi weg, dan wordt ze later met DEZELFDE sleutel
 * opnieuw verstuurd; de server herkent de sleutel en boekt niets dubbel.
 * Boekingen en tellingen blijven na bevestiging even staan tot het scherm de nieuwe stand heeft opgehaald.
 * Een fout van MANET zelf (bijvoorbeeld "Te weinig voorraad") blijft zichtbaar tot de medewerker haar wegklikt.
 */
export interface Item {
  sleutel: string
  functie: 'boek_mutatie' | 'bevestig_telling' | 'registreer_scan'
  args: Record<string, unknown>
  omschrijving: string
  aangemaakt: string
  pogingen: number
  fout?: string
  bevestigd?: boolean   // de server heeft de boeking; blijft staan tot het scherm de nieuwe stand heeft opgehaald
}

const OPSLAG = 'manet.wachtrij.v1'
let items: Item[] = laad()
const luisteraars = new Set<() => void>()

function laad(): Item[] {
  try { return JSON.parse(localStorage.getItem(OPSLAG) || '[]') } catch { return [] }
}
function bewaar() {
  localStorage.setItem(OPSLAG, JSON.stringify(items))
  luisteraars.forEach((f) => f())
}

export function voegToe(item: Omit<Item, 'aangemaakt' | 'pogingen'>) {
  if (items.some((i) => i.sleutel === item.sleutel)) return
  items = [...items, { ...item, aangemaakt: new Date().toISOString(), pogingen: 0 }]
  bewaar()
  void verwerk()
}

export function verwijder(sleutel: string) {
  items = items.filter((i) => i.sleutel !== sleutel)
  bewaar()
}

/** Verstuurt alles wat nog open staat, in volgorde. Stopt bij de eerste netwerkfout. Een tweede aanroep wacht op de lopende ronde. */
let lopend: Promise<void> | null = null
export function verwerk(): Promise<void> {
  if (lopend) return lopend
  lopend = (async () => {
    for (const item of [...items]) {
      if (item.fout || item.bevestigd) continue
      const { error } = await sb().rpc(item.functie, { p: item.args })
      if (!error) {
        items = item.functie !== 'registreer_scan' ? items.map((i) => i.sleutel === item.sleutel ? { ...i, bevestigd: true } : i) : items.filter((i) => i.sleutel !== item.sleutel)
        bewaar(); continue
      }
      const netwerk = !error.code && /fetch|network|load failed|timeout/i.test(error.message)
      items = items.map((i) => i.sleutel === item.sleutel ? { ...i, pogingen: i.pogingen + 1, fout: netwerk ? undefined : error.message } : i)
      bewaar()
      if (netwerk) break
    }
  })().finally(() => { lopend = null })
  return lopend
}

/** Ruimt bevestigde boekingen op zodra de server ze in de opgehaalde stand meetelt. */
export function ruimOp(serverSleutels: string[], taakId: string | null) {
  const bekend = new Set(serverSleutels)
  const na = items.filter((i) => !(i.bevestigd && (bekend.has(String(i.args.idempotentie_sleutel)) || i.args.taak_id !== taakId)))
  if (na.length !== items.length) { items = na; bewaar() }
}

export function useWachtrij(): Item[] {
  return useSyncExternalStore((f) => { luisteraars.add(f); return () => luisteraars.delete(f) }, () => items)
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void verwerk())
  setInterval(() => { if (items.some((i) => !i.fout && !i.bevestigd)) void verwerk() }, 15000)
}
