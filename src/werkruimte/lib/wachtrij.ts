import { useSyncExternalStore } from 'react'
import { sb } from './supabase'

/**
 * Wachtrij voor boekingen vanaf de scanner. Elke boeking krijgt een vaste sleutel en blijft bewaard
 * tot de server haar heeft bevestigd. Valt het wifi weg, dan wordt ze later met DEZELFDE sleutel
 * opnieuw verstuurd; de server herkent de sleutel en boekt niets dubbel.
 * Boekingen en tellingen blijven na bevestiging even staan tot het scherm de nieuwe stand heeft opgehaald.
 * Een fout van MANET zelf (bijvoorbeeld "Te weinig voorraad") blijft zichtbaar tot de medewerker haar wegklikt.
 *
 * Scanners uit een pool wisselen van hand. Elke boeking onthoudt daarom wie haar deed, en wordt alleen verstuurd
 * onder de sessie van diezelfde persoon. Logt iemand anders in op hetzelfde apparaat, dan blijven die boekingen
 * bewaard (en zichtbaar als aantal) tot de eerste persoon weer inlogt. Zo komt nooit een scan op de verkeerde naam.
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
  gebruiker?: string    // wie de boeking deed (Supabase-gebruiker); alleen onder diens sessie versturen
}

const OPSLAG = 'manet.wachtrij.v1'
let items: Item[] = laad()
let huidige: string | null = null
let zichtbaar: Item[] = []
const luisteraars = new Set<() => void>()

const vanMij = (i: Item) => !i.gebruiker || i.gebruiker === huidige

/** Wie er nu op dit apparaat is ingelogd. Zet de werkruimte bij het openen. */
export function zetGebruiker(id: string) {
  if (huidige === id) return
  huidige = id
  zichtbaar = items.filter(vanMij)
  luisteraars.forEach((f) => f())
  void verwerk()
}

function laad(): Item[] {
  try { return JSON.parse(localStorage.getItem(OPSLAG) || '[]') } catch { return [] }
}
function bewaar() {
  zichtbaar = items.filter(vanMij)
  try { localStorage.setItem(OPSLAG, JSON.stringify(items)) } catch { /* vol of privémodus: blijft in het geheugen van dit tabblad */ }
  luisteraars.forEach((f) => f())
}

export function voegToe(item: Omit<Item, 'aangemaakt' | 'pogingen'>) {
  if (items.some((i) => i.sleutel === item.sleutel)) return
  items = [...items, { ...item, gebruiker: huidige ?? undefined, aangemaakt: new Date().toISOString(), pogingen: 0 }]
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
  if (!huidige) return Promise.resolve()
  lopend = (async () => {
    for (const item of [...items]) {
      if (item.fout || item.bevestigd || !vanMij(item)) continue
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
  const na = items.filter((i) => !(vanMij(i) && i.bevestigd && (bekend.has(String(i.args.idempotentie_sleutel)) || i.args.taak_id !== taakId)))
  if (na.length !== items.length) { items = na; bewaar() }
}

/** Hoeveel boekingen nog niet door de server zijn bevestigd (fouten niet meegeteld). Altijd de actuele stand. */
export function nogOpen(): number {
  return zichtbaar.filter((i) => !i.fout && !i.bevestigd).length
}

/** Boekingen van een andere gebruiker op dit apparaat die nog niet verstuurd zijn. */
export function vanAnderen(): number {
  return items.filter((i) => !vanMij(i) && !i.fout && !i.bevestigd).length
}

/** De boekingen van de ingelogde gebruiker. */
export function useWachtrij(): Item[] {
  return useSyncExternalStore((f) => { luisteraars.add(f); return () => { luisteraars.delete(f) } }, () => zichtbaar, () => zichtbaar)
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void verwerk())
  setInterval(() => { if (nogOpen() > 0) void verwerk() }, 15000)
}
