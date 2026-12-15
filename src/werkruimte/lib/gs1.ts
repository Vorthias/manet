/**
 * Barcodes lezen zoals de MC2200 ze via DataWedge als tekst doorgeeft.
 * Alles blijft tekst: voorloopnullen gaan nooit verloren.
 * GS1-128: met haakjes "(01)…(10)…" of met het scheidingsteken GS (ASCII 29) tussen velden van wisselende lengte.
 */
const GS = String.fromCharCode(29)

// Vaste lengtes van de AI's die MANET gebruikt (GS1 General Specifications); de rest heeft een variabele lengte tot GS.
const VAST: Record<string, number> = { '00': 18, '01': 14, '02': 14, '11': 6, '13': 6, '15': 6, '17': 6 }
const VARIABEL = new Set(['10', '21', '37'])

export function controlecijferGoed(code: string): boolean {
  if (!/^\d{8}$|^\d{12,14}$|^\d{18}$/.test(code)) return false
  const cijfers = code.split('').map(Number)
  const laatste = cijfers.pop()!
  const som = cijfers.reverse().reduce((s, c, i) => s + c * (i % 2 === 0 ? 3 : 1), 0)
  return (10 - (som % 10)) % 10 === laatste
}

/** GTIN-8/12/13 naar GTIN-14 (links aanvullen met nullen), voor vergelijken. */
export const gtin14 = (code: string) => code.padStart(14, '0')

export interface Gelezen {
  ruw: string
  soort: 'gtin' | 'sscc' | 'gs1_128' | 'tekst'
  gtin?: string; sscc?: string; partij?: string; tht?: string; aantal?: string
  geldig: boolean
}

export function leesBarcode(invoer: string): Gelezen {
  // DataWedge kan een prefix ]C1 (symbologie-ID) meesturen; die hoort niet bij de gegevens
  let ruw = invoer.replace(/[\r\n]+$/, '')
  if (ruw.startsWith(']C1')) ruw = ruw.slice(3)
  if (/^\d{8}$|^\d{12,14}$/.test(ruw)) return { ruw, soort: 'gtin', gtin: gtin14(ruw), geldig: controlecijferGoed(ruw) }
  if (/^\d{18}$/.test(ruw)) return { ruw, soort: 'sscc', sscc: ruw, geldig: controlecijferGoed(ruw) }

  const velden: Record<string, string> = {}
  let rest = ruw.trim()
  const haakjes = rest.startsWith('(')
  let ok = true
  while (rest.length && ok) {
    if (rest.startsWith(GS)) { rest = rest.slice(1); continue }
    let ai: string
    if (haakjes) {
      const m = rest.match(/^\((\d{2,4})\)/)
      if (!m) { ok = false; break }
      ai = m[1] ?? ''; rest = rest.slice(m[0].length)
      const volgende = rest.indexOf('(')
      velden[ai] = volgende === -1 ? rest : rest.slice(0, volgende)
      rest = volgende === -1 ? '' : rest.slice(volgende)
      continue
    }
    ai = rest.slice(0, 2)
    const lengte = VAST[ai]
    if (lengte) { velden[ai] = rest.slice(2, 2 + lengte); rest = rest.slice(2 + lengte) }
    else if (VARIABEL.has(ai)) { const eind = rest.indexOf(GS, 2); velden[ai] = eind === -1 ? rest.slice(2) : rest.slice(2, eind); rest = eind === -1 ? '' : rest.slice(eind) }
    else ok = false
  }
  if (ok && Object.keys(velden).length) {
    const tht = velden['17'] ?? velden['15']
    return {
      ruw, soort: velden['00'] ? 'sscc' : 'gs1_128',
      gtin: velden['01'] ?? velden['02'], sscc: velden['00'], partij: velden['10'], aantal: velden['37'],
      tht: tht ? datum(tht) : undefined,
      geldig: [velden['01'], velden['02'], velden['00']].filter(Boolean).every((c) => controlecijferGoed(c!)),
    }
  }
  return { ruw, soort: 'tekst', geldig: true }
}

/** JJMMDD naar JJJJ-MM-DD. Dag 00 betekent volgens GS1 de laatste dag van de maand. */
function datum(j: string): string {
  const jaar = 2000 + Number(j.slice(0, 2)), maand = Number(j.slice(2, 4))
  const dag = j.slice(4, 6) === '00' ? new Date(jaar, maand, 0).getDate() : Number(j.slice(4, 6))
  return `${jaar}-${String(maand).padStart(2, '0')}-${String(dag).padStart(2, '0')}`
}

/** Past een gelezen barcode bij een van de barcodes of de SKU van een artikel? */
export function pastBij(g: Gelezen, barcodes: string[] | null, sku: string): boolean {
  if (g.ruw.toUpperCase() === sku.toUpperCase()) return true
  for (const b of barcodes ?? []) {
    if (b === g.ruw) return true
    if (g.gtin && /^\d+$/.test(b) && gtin14(b) === g.gtin) return true
  }
  return false
}
