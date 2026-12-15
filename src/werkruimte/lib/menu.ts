// Wat dit doet: de portalen van MANET en hun menu's, zoals in de schermvoorbeelden (artifact "Schermvoorbeelden").
// Elk soort organisatie heeft een eigen portaal met een eigen kleur. Magazijnrollen werken in het Magazijnportaal.
// Een menu-onderdeel is een gebouwd scherm, een link naar een ander portaal, of "Later" (nog niet gebouwd).
// De database controleert elke handeling zelf (RLS en de functies in het schema manet); dit menu laat alleen
// niet zien wat toch niet mag.

import { MAG, niveau, type Context, type Lidmaatschap, type Magazijn } from './api'
import { dashboardsInPortaal } from './dashboards'

export type PortaalId = 'it' | 'groothandel' | 'leverancier' | 'transport' | 'winkel' | 'magazijn'

/** De schermen die echt gebouwd zijn. */
export type Scherm =
  | 'organisaties' | 'magazijnen' | 'accounts' | 'rollen' | 'integraties'
  | 'overzicht' | 'plattegrond' | 'taken' | 'scanner' | 'orders' | 'transport' | 'artikelen' | 'leveranciers' | 'ritten'

/** Menu-onderdeel. Met scherm: gebouwd. Met naar: link naar een ander portaal. Zonder beide: Later. */
export interface Item { naam: string; slug?: string; scherm?: Scherm; naar?: PortaalId; naarSlug?: string }
export interface Groep { kop: string; items: Item[]; onder?: boolean }
export interface Portaal {
  id: PortaalId
  titel: string
  kort: string
  omschrijving: string
  kleur: { acc: string; accd: string; soft: string }
  groepen: Groep[]
}

const L = (naam: string): Item => ({ naam })
const S = (naam: string, slug: string, scherm: Scherm): Item => ({ naam, slug, scherm })
const N = (naam: string, naar: PortaalId, naarSlug?: string): Item => ({ naam, naar, naarSlug })
const organisatie = (aanvragen = true): Groep => ({ kop: 'Organisatie', onder: true, items: aanvragen ? [L('Berichten'), L('Account aanvragen')] : [L('Berichten')] })

// Kleuren en menu's komen uit de schermvoorbeelden (ds.py: PORT, NAV_GROUPS en het menu van het Magazijnportaal).
export const PORTALEN: Record<PortaalId, Portaal> = {
  it: {
    id: 'it', titel: 'Portaal IT-eigenaar', kort: 'IT-eigenaar',
    omschrijving: 'Beheer van het platform: organisaties, magazijnen, accounts, rollen en koppelingen.',
    kleur: { acc: '#5B3FA8', accd: '#46308A', soft: '#F2EEFA' },
    groepen: [
      { kop: 'Organisaties en toegang', items: [
        S('Organisaties', 'organisaties', 'organisaties'), S('Magazijnen', 'magazijnen', 'magazijnen'), L('Uitnodigingen'),
        S('Accounts en aanvragen', 'accounts', 'accounts'), S('Rollen en rechten', 'rollen', 'rollen'), L('Boekhouding toewijzen'),
        L('Portaalweergave bekijken'), L('Logboek'),
      ] },
      { kop: 'Systeem', items: [S('Integraties', 'integraties', 'integraties'), L('Scannerpools'), L('Status en storingen'), L('Updates')] },
      { kop: 'Administratie', items: [L('Boekhouding')] },
      organisatie(false),
    ],
  },
  groothandel: {
    id: 'groothandel', titel: 'Portaal Groothandel', kort: 'Groothandel',
    omschrijving: 'Verkooporders, artikelen en prijzen, leveranciers, ritten uitzetten en het magazijn.',
    kleur: { acc: '#1F5FBF', accd: '#174A96', soft: '#EDF3FC' },
    groepen: [
      { kop: '', items: [S('Overzicht', 'overzicht', 'overzicht')] },
      { kop: 'Verkoop', items: [L('Klanten'), L('Webshop'), S('Verkooporders', 'verkooporders', 'orders')] },
      { kop: 'Inkoop', items: [S('Leveranciers', 'leveranciers', 'leveranciers'), L('Leveranciersaanbod'), L('Inkooporders')] },
      { kop: 'Catalogus', items: [S('Artikelen en prijzen', 'artikelen', 'artikelen'), L('Productlabels'), L('Voorraad')] },
      { kop: 'Logistiek', items: [S('Ritten uitzetten', 'ritten-uitzetten', 'transport'), N('Magazijnportaal', 'magazijn')] },
      { kop: 'Administratie', items: [L('Boekhouding'), L('Rapportages')] },
      organisatie(),
    ],
  },
  leverancier: {
    id: 'leverancier', titel: 'Portaal Leverancier', kort: 'Leverancier',
    omschrijving: 'Artikelen, orders van groothandels, leveringen en het magazijn.',
    kleur: { acc: '#1B6B3A', accd: '#14522C', soft: '#EAF5EE' },
    groepen: [
      { kop: 'Verkoop aan groothandels', items: [L('Inkooporders'), L('Leveringen'), N('Magazijnportaal', 'magazijn')] },
      { kop: 'Catalogus', items: [L('Mijn shop'), L('Mijn aanbod'), S('Artikelen', 'artikelen', 'artikelen'), L('Certificaten')] },
      { kop: 'Administratie', items: [L('Boekhouding')] },
      organisatie(),
    ],
  },
  transport: {
    id: 'transport', titel: 'Portaal Transport & Logistiek', kort: 'Transport & Logistiek',
    omschrijving: 'Planning en dispatch, ritten, docks en het magazijn.',
    kleur: { acc: '#A8480A', accd: '#853907', soft: '#FCF1E7' },
    groepen: [
      { kop: 'Regie', items: [S('Overzicht', 'overzicht', 'overzicht'), S('Planning en dispatch', 'planning', 'transport'), L('Zendingen')] },
      { kop: 'Pand', items: [L('Poort, yard en docks'), N('Magazijnportaal', 'magazijn'), N('Plattegrond en zones', 'magazijn', 'plattegrond'), L('Scanners')] },
      { kop: 'Klantenservice', items: [L('Aanvragen en offertes')] },
      { kop: 'Wegtransport', items: [L('Vervoersopdrachten'), S('Ritten', 'ritten', 'ritten'), L('Ritmarkt'), L('Afleverbewijzen'), L('Voertuigen en chauffeurs')] },
      { kop: 'Lucht en zee', items: [L('Luchtvracht'), L('Zeevracht')] },
      { kop: 'Douane', items: [L('Douane en documenten')] },
      { kop: 'Administratie', items: [L('Boekhouding')] },
      organisatie(),
    ],
  },
  winkel: {
    id: 'winkel', titel: 'Portaal Winkel', kort: 'Winkel en kassa',
    omschrijving: 'Vestigingen, tablet-kassa, bevoorrading en bestellen bij de groothandel.',
    kleur: { acc: '#A8275A', accd: '#861E48', soft: '#FCF1F5' },
    groepen: [
      { kop: 'Winkel', items: [L('Tablet-kassa'), L('Vestigingen'), L('Artikelen'), L('Dagrapport')] },
      { kop: 'Inkoop', items: [L('Bevoorrading'), L('Bestellen bij groothandel'), S('Mijn bestellingen', 'bestellingen', 'orders')] },
      { kop: 'Administratie', items: [L('Boekhouding')] },
      organisatie(),
    ],
  },
  magazijn: {
    id: 'magazijn', titel: 'Magazijnportaal', kort: 'Magazijnportaal',
    omschrijving: 'Plattegrond van het magazijn, taken verdelen en taken uitvoeren met de scanner.',
    kleur: { acc: '#0F6A73', accd: '#0B5259', soft: '#E8F4F5' },
    groepen: [
      { kop: 'Werk', items: [S('Overzicht', 'overzicht', 'overzicht'), S('Taken verdelen', 'taken', 'taken'), S('Mijn taken', 'mijn-taken', 'scanner'), L('Uitzonderingen en retouren')] },
      { kop: 'Inrichting', items: [S('Gebouw en locaties', 'plattegrond', 'plattegrond')] },
      { kop: 'Apparaten en labels', items: [L('Scanners'), L('Printers'), L('Labelsjablonen'), L('Scannerinstelling')] },
    ],
  },
}

export const VOLGORDE: PortaalId[] = ['it', 'groothandel', 'leverancier', 'transport', 'winkel', 'magazijn']
const IT_SCHERMEN: Scherm[] = ['organisaties', 'magazijnen', 'accounts', 'rollen', 'integraties']
const SOORT_PORTAAL: Record<string, PortaalId> = { groothandel: 'groothandel', leverancier: 'leverancier', vervoerder: 'transport', winkel: 'winkel' }

export function isPortaal(x: string): x is PortaalId {
  return (VOLGORDE as string[]).includes(x)
}

/** Bij welk portaal hoort dit lidmaatschap? Magazijnrollen werken in het Magazijnportaal. */
export function portaalVan(l: Pick<Lidmaatschap, 'soort' | 'groep'>): PortaalId | null {
  if (l.groep === 'magazijn') return 'magazijn'
  return SOORT_PORTAAL[l.soort] ?? null
}

/** Mag deze gebruiker dit scherm in dit portaal openen? (Zelfde regels als het oude menu.) */
export function magScherm(ctx: Context, magazijn: Magazijn | null, portaal: PortaalId, scherm: Scherm): boolean {
  if (IT_SCHERMEN.includes(scherm)) return portaal === 'it' && ctx.platformbeheerder
  const org = magazijn?.uitvoerder_id
  const mag = (recht: string, min: number) => niveau(ctx, recht, org) >= min || niveau(ctx, recht) >= min
  switch (scherm) {
    case 'overzicht': return dashboardsInPortaal(ctx, portaal).length > 0
    case 'plattegrond': return Boolean(magazijn) && mag('plattegrond', MAG.eigen)
    case 'taken': return Boolean(magazijn) && mag('magazijntaken', MAG.bekijken)
    case 'scanner': return niveau(ctx, 'taak_uitvoeren') >= MAG.eigen
    case 'orders': return niveau(ctx, 'verkooporders') >= MAG.bekijken
    case 'transport': return niveau(ctx, 'transport') >= MAG.bekijken || niveau(ctx, 'docks_planning') >= MAG.bekijken
    case 'artikelen':
    case 'leveranciers': return niveau(ctx, 'assortiment') >= MAG.bekijken
    case 'ritten': return ctx.lidmaatschappen.some((l) => l.rol_code === 'chauffeur')
    default: return false
  }
}

/** Heeft deze gebruiker iets in MANET te doen? Platformbeheerder, of minstens één actieve rol. */
export function heeftManet(ctx: Pick<Context, 'platformbeheerder' | 'lidmaatschappen'> | null): boolean {
  return Boolean(ctx && (ctx.platformbeheerder || ctx.lidmaatschappen.length > 0))
}

function heeftGebouwdScherm(ctx: Context, magazijn: Magazijn | null, p: PortaalId): boolean {
  return PORTALEN[p].groepen.some((g) => g.items.some((i) => i.scherm && magScherm(ctx, magazijn, p, i.scherm)))
}

/** De portalen van deze gebruiker, in vaste volgorde. Het Magazijnportaal alleen als er een magazijnscherm open mag. */
export function portalenVoor(ctx: Context, magazijn: Magazijn | null): PortaalId[] {
  const eigen = new Set<PortaalId>()
  if (ctx.platformbeheerder) eigen.add('it')
  for (const l of ctx.lidmaatschappen) {
    const p = portaalVan(l)
    if (p && p !== 'magazijn') eigen.add(p)
  }
  if (heeftGebouwdScherm(ctx, magazijn, 'magazijn')) eigen.add('magazijn')
  return VOLGORDE.filter((p) => eigen.has(p))
}

/** Het menu zoals deze gebruiker het ziet: gebouwde schermen zonder recht en links naar portalen zonder toegang vallen weg. */
export function zichtbareGroepen(ctx: Context, magazijn: Magazijn | null, portaal: PortaalId): Groep[] {
  const mijn = portalenVoor(ctx, magazijn)
  return PORTALEN[portaal].groepen
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => {
        if (i.scherm) return magScherm(ctx, magazijn, portaal, i.scherm)
        if (i.naar) {
          if (!mijn.includes(i.naar)) return false
          if (!i.naarSlug) return true
          const doel = vindItem(i.naar, i.naarSlug)
          return Boolean(doel?.scherm && magScherm(ctx, magazijn, i.naar, doel.scherm))
        }
        return true
      }),
    }))
    .filter((g) => g.items.length > 0)
}

export function vindItem(portaal: PortaalId, slug: string): Item | undefined {
  for (const g of PORTALEN[portaal].groepen) for (const i of g.items) if (i.slug === slug) return i
  return undefined
}

/** Het eerste scherm in dit portaal dat deze gebruiker mag openen, of null als er (nog) niets gebouwd is voor die rol. */
export function startSlug(ctx: Context, magazijn: Magazijn | null, portaal: PortaalId): string | null {
  for (const g of PORTALEN[portaal].groepen) for (const i of g.items) if (i.scherm && i.slug && magScherm(ctx, magazijn, portaal, i.scherm)) return i.slug
  return null
}

export function padVoor(portaal: PortaalId, slug?: string | null): string {
  return slug ? `/${portaal}/${slug}` : `/${portaal}`
}

/** Na het inloggen: de platformbeheerder in het Portaal IT-eigenaar, wie één portaal heeft daar, anders Kies je portaal. */
export function startPad(ctx: Context, magazijn: Magazijn | null): string {
  const mijn = portalenVoor(ctx, magazijn)
  const eerste = ctx.platformbeheerder ? 'it' : mijn.length === 1 ? mijn[0] : null
  return eerste ? padVoor(eerste, startSlug(ctx, magazijn, eerste)) : '/portalen'
}

/** Het portaal waar een medewerker van een magazijnrol naar terug kan (Naar Portaal Groothandel). */
export function thuisVoorMagazijn(ctx: Context, magazijn: Magazijn | null): PortaalId | null {
  const mijn = portalenVoor(ctx, magazijn)
  return (['groothandel', 'transport', 'leverancier'] as PortaalId[]).find((p) => mijn.includes(p)) ?? null
}

// Adressen van vóór de portalen (bijvoorbeeld een bladwijzer of een open tabblad).
const OUD: Record<string, string> = {
  overzicht: '/', beheer: '/it/organisaties', plattegrond: '/magazijn/plattegrond', taken: '/magazijn/taken',
  scanner: '/magazijn/mijn-taken', orders: '/groothandel/verkooporders', producten: '/groothandel/artikelen',
}

export type Route =
  | { soort: 'start' }
  | { soort: 'portalen' }
  | { soort: 'account' }
  | { soort: 'portaal'; portaal: PortaalId; slug: string | null }
  | { soort: 'oud'; naar: string }
  | { soort: 'onbekend' }

/** Leest het adres: /, /portalen, /account, /<portaal> of /<portaal>/<scherm>. */
export function leesPad(pad: string | null | undefined): Route {
  const delen = (pad ?? '').split('/').filter(Boolean)
  if (delen.length === 0) return { soort: 'start' }
  const a = delen[0] ?? ''
  const b = delen[1]
  if (a === 'portalen' && delen.length === 1) return { soort: 'portalen' }
  if (a === 'account' && delen.length === 1) return { soort: 'account' }
  if (isPortaal(a) && delen.length <= 2) return { soort: 'portaal', portaal: a, slug: b ?? null }
  const oud = OUD[a]
  if (oud && delen.length === 1) return { soort: 'oud', naar: oud }
  return { soort: 'onbekend' }
}

/** Waar een knop als "Naar orders" heen gaat: eerst in het huidige portaal, anders in een ander portaal van deze gebruiker. */
export function padNaarScherm(ctx: Context, magazijn: Magazijn | null, huidig: PortaalId, scherm: Scherm): string | null {
  const mijn = portalenVoor(ctx, magazijn)
  for (const p of [huidig, ...mijn.filter((x) => x !== huidig)]) {
    if (!mijn.includes(p)) continue
    for (const g of PORTALEN[p].groepen) for (const i of g.items) {
      if (i.scherm === scherm && i.slug && magScherm(ctx, magazijn, p, scherm)) return padVoor(p, i.slug)
    }
  }
  return null
}

/** De lidmaatschappen die bij een portaal horen (voor de regel onderaan het menu). */
export function lidmaatschappenIn(ctx: Context, magazijn: Magazijn | null, portaal: PortaalId): Lidmaatschap[] {
  const hier = ctx.lidmaatschappen.filter((l) => portaalVan(l) === portaal)
  if (hier.length || portaal !== 'magazijn') return hier
  return ctx.lidmaatschappen.filter((l) => l.organisatie_id === magazijn?.uitvoerder_id)
}
