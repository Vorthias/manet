// Wat dit doet: alle aanroepen van MANET naar de database, met de vormen van de antwoorden.
// Elke handeling is een functie in het schema manet; de database controleert rechten en organisatie zelf.

import { sb } from './supabase'

export type Niveau = 'wijzigen' | 'bekijken' | 'eigen_taken' | 'geen'
const NIVEAU: Record<Niveau, number> = { geen: 0, eigen_taken: 1, bekijken: 2, wijzigen: 3 }

export interface Lidmaatschap {
  organisatie_id: string; organisatie: string; soort: string; testmodus: boolean
  rol_code: string; rol: string; groep: string; rechten: Record<string, Niveau>
}
export interface Magazijn { id: string; code: string; naam: string; uitvoerder_id: string; testmodus: boolean; controle_na_picken: boolean; heeft_plattegrond: boolean }
export interface Context {
  gebruiker_id: string; profiel: { weergavenaam: string; taal: string } | null
  platformbeheerder: boolean; lidmaatschappen: Lidmaatschap[]; magazijnen: Magazijn[]
}
export interface Zone { id: string; code: string; naam: string; groep: string; x: number; y: number; w: number; h: number; status: string; temperatuur: string | null; open_taken: number; open_uitzonderingen: number }
export interface DockInfo { richting: 'in' | 'uit'; status: 'vrij' | 'gepland' | 'in_gebruik' | 'geblokkeerd'; volgende_van: string | null; volgende_tot: string | null }
export interface Plek {
  id: string; code: string; soort: string; status: string; blokkade_reden: string | null
  x: number; y: number; w: number; h: number; zone: string | null
  voorraad: number; gereserveerd: number; open_taken: number; open_uitzonderingen: number
  vakken: number; vakken_geblokkeerd: number; dock: DockInfo | null
}
export interface PlattegrondData { magazijn: { id: string; code: string; naam: string; bron: string | null; testmodus: boolean } | null; zones: Zone[]; locaties: Plek[] }
export interface Taak {
  id: string; nummer: number; soort: string; status: string; prioriteit: number; deadline: string | null
  toegewezen_aan: string | null; toegewezen: string | null; order: string | null
  regels: number; regels_klaar: number; locaties: string[] | null; locatie_ids: string[] | null
}
export interface TaakRegel { id: string; product_id: string; sku: string; product: string; eigenaar_id: string; barcodes: string[] | null; van: string | null; van_id: string | null; naar: string | null; naar_id: string | null; verwacht: number; gedaan: number }
export interface MijnTaak { id: string; nummer: number; soort: string; status: string; magazijn_id: string; organisatie_id: string; sleutels: string[]; verkooporder_id: string | null; testmodus: boolean; zending_id: string | null; order: string | null; regels: TaakRegel[] }
export interface MijnScanner { id: string; serienummer: string; model: string; verbinding: string; pool: string; afdeling: string; organisatie_id: string; sinds: string }
export interface LocatieDetail {
  locatie: { id: string; code: string; soort: string; status: string; blokkade_reden: string | null; magazijn_id: string; zone: string | null }
  vakken: { id: string; code: string; status: string; voorraad: number; gereserveerd: number; open_taken: number }[]
  voorraad: { locatie: string; sku: string; product: string; eigenaar: string; partij: string | null; tht: string | null; aantal: number; gereserveerd: number }[]
  taken: { id: string; nummer: number; soort: string; status: string; prioriteit: number; toegewezen: string | null; order: string | null }[]
  uitzonderingen: { id: string; soort: string; status: string; toelichting: string | null; gemeld_op: string }[]
  dock: { status: string; richting: string; blokkade_reden: string | null; afspraken: { van: string; tot: string; status: string; omschrijving: string | null }[] } | null
  mutaties: { tijd: string; soort: string; aantal: number; reden: string | null; sku: string; door: string | null }[]
}
export interface OrderRegel { order_id: string; nummer: string; bron: string; orderstatus: string; verkoper: string; koper: string; leverdatum: string | null; testmodus: boolean; laatste_taak: string | null; zendingstatus: string | null; transportstatus: string | null; ritdatum: string | null; pod_aanwezig: boolean; regels: number; verkoper_id: string; koper_id: string }
export interface Uitzondering { id: string; soort: string; status: string; toelichting: string | null; gemeld_op: string; locatie: string | null; locatie_id: string | null; taak: number | null; door: string | null }
export interface Uitvoerder { gebruiker_id: string; naam: string; rol: string; open_taken: number }
export interface TransportWerk {
  klaar: { zending_id: string; order: string; ontvanger: string; adres: string | null; buffer: string | null; leverdatum: string | null }[]
  vervoerders: { id: string; naam: string; ritten_plannen: boolean; chauffeurs: { id: string; naam: string }[] }[]
}
export interface MijnRit {
  id: string; datum: string; status: string; voertuig: string | null; vervoerder: string
  opdrachten: { id: string; status: string; order: string; ontvanger: string; adres: string | null; instructies: string | null; leverdatum: string | null; zendingstatus: string; dock: string | null; colli: number; pod: boolean }[]
}
export interface Transport { opdrachten: { id: string; status: string; modaliteit: string; order: string; zendingstatus: string; uitvoerder: string; uitvoerder_id: string; dock: string | null; rit_id: string | null; ritdatum: string | null }[]; ritten: { id: string; datum: string; status: string; voertuig: string | null; uitvoerder_id: string; chauffeur: string | null; opdrachten: number }[] }
export interface Product { id: string; sku: string; naam: string; merk: string | null; categorie: string | null; eenheid: string | null; verpakking: { naam: string; aantal: number }[]; status: string; testmodus: boolean; barcodes: { barcode: string; soort: string; inhoud: number | null }[]; inkoopprijs: { centen: number; valuta: string } | null; verkoopprijs: { centen: number; valuta: string } | null; fotos: number }
export interface Leverancier { id: string; naam: string; land: string | null; contactpersoon: string | null; email: string | null; telefoon: string | null; status: string; testmodus: boolean }
export interface Beheer {
  organisaties: { id: string; soort: string; naam: string; land: string | null; status: string; testmodus: boolean; leden: number }[]
  rollen: { code: string; naam: string; groep: string; soorten: string[] }[]
  magazijnen: { id: string; code: string; naam: string; testmodus: boolean; uitvoerder: string | null; plattegrond: boolean }[]
  leden: { id: string; naam: string; email: string; organisatie: string; rol: string; status: string }[]
}
export interface RolInfo { code: string; naam: string; groep: string; omschrijving: string | null; soorten: string[]; rechten: Record<string, Niveau> }
export interface Aanvraag { id: string; naam: string; organisatie: string; soort: string; rol: string; status: string; aangemaakt_op: string; aangevraagd_door: string | null }

/** Fout van de server (een regel van MANET) of van het netwerk. */
export class ApiFout extends Error {
  constructor(message: string, public netwerk: boolean) { super(message) }
}

/** Melding als het schema manet nog niet openstaat in de Data API van Supabase (PostgREST-fout PGRST106). */
export const SCHEMA_DICHT =
  'MANET staat nog niet open in de database. Zet in Supabase bij Project Settings, Data API, "Exposed schemas" het schema manet aan.'

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb().rpc(fn, args)
  if (error) {
    if (error.code === 'PGRST106') throw new ApiFout(SCHEMA_DICHT, false)
    const netwerk = !error.code && /fetch|network|load failed|timeout/i.test(error.message)
    throw new ApiFout(error.message, netwerk)
  }
  return data as T
}

export const api = {
  context: () => rpc<Context>('mijn_context'),
  plattegrond: (magazijn: string) => rpc<PlattegrondData>('plattegrond_data', { p_magazijn: magazijn }),
  locatie: (locatie: string) => rpc<LocatieDetail>('locatie_detail', { p_locatie: locatie }),
  taken: (magazijn: string) => rpc<Taak[]>('takenlijst', { p_magazijn: magazijn }),
  zorgVoorProfiel: () => rpc<void>('zorg_voor_profiel'),
  mijnTaak: () => rpc<MijnTaak | null>('mijn_taak'),
  mijnScanner: () => rpc<MijnScanner | null>('mijn_scanner'),
  zoek: (magazijn: string, code: string) => rpc<{ locatie: { id: string; code: string; soort: string; status: string } | null; producten: { id: string; sku: string; naam: string; eigenaar_id: string }[] }>('zoek_code', { p_magazijn: magazijn, p_code: code }),
  uitvoerders: (magazijn: string) => rpc<Uitvoerder[]>('uitvoerders', { p_magazijn: magazijn }),
  orders: () => rpc<OrderRegel[]>('orders_overzicht'),
  uitzonderingen: (magazijn: string) => rpc<Uitzondering[]>('uitzonderingen', { p_magazijn: magazijn }),
  transport: () => rpc<Transport>('transport_overzicht'),
  producten: (eigenaar: string) => rpc<Product[]>('producten', { p_eigenaar: eigenaar }),
  leveranciers: (eigenaar: string) => rpc<Leverancier[]>('leveranciers', { p_eigenaar: eigenaar }),
  aanvragen: () => rpc<Aanvraag[]>('aanvragen'),

  wijsToe: (taak: string, gebruiker: string) => rpc<void>('wijs_taak_toe', { p_taak: taak, p_gebruiker: gebruiker }),
  startTaak: (taak: string) => rpc<void>('start_taak', { p_taak: taak }),
  rondAf: (taak: string) => rpc<{ status: string; volgende_taak?: string | null; zending?: string | null }>('rond_taak_af', { p_taak: taak }),
  zetStatus: (locatie: string, status: string, reden?: string) => rpc<void>('zet_locatiestatus', { p_locatie: locatie, p_status: status, p_reden: reden ?? null }),
  meldUitzondering: (p: Record<string, unknown>) => rpc<string>('meld_uitzondering', { p }),
  controleerOrder: (order: string, magazijn: string) => rpc<void>('controleer_order', { p_order: order, p_magazijn: magazijn }),
  geefVrij: (order: string) => rpc<string>('geef_order_vrij', { p_order: order }),
  transportWerk: () => rpc<TransportWerk>('transport_werk'),
  maakOpdracht: (zending: string, uitvoerder: string) => rpc<string>('maak_transportopdracht', { p_zending: zending, p_uitvoerder: uitvoerder, p_modaliteit: 'weg' }),
  planRit: (uitvoerder: string, datum: string, chauffeur: string | null, voertuig: string | null) => rpc<string>('plan_rit', { p_uitvoerder: uitvoerder, p_datum: datum, p_chauffeur: chauffeur, p_voertuig: voertuig }),
  koppelRit: (opdracht: string, rit: string) => rpc<void>('koppel_rit', { p_opdracht: opdracht, p_rit: rit }),
  mijnRitten: () => rpc<MijnRit[]>('mijn_ritten'),
  startRit: (rit: string) => rpc<number>('start_rit', { p_rit: rit }),
  registreerPod: (opdracht: string, pad: string) => rpc<{ document: string; dubbel: boolean }>('registreer_pod', { p: { transportopdracht_id: opdracht, pad } }),
  planDock: (dock: string, van: string, tot: string, opdracht?: string) => rpc<string>('plan_dock', { p_dock: dock, p_van: van, p_tot: tot, p_opdracht: opdracht ?? null }),
  bewaarProduct: (p: Record<string, unknown>) => rpc<string>('bewaar_product', { p }),
  bewaarLeverancier: (p: Record<string, unknown>) => rpc<string>('bewaar_leverancier', { p }),
  keur: (id: string, actie: 'goedkeuren' | 'afwijzen') => rpc<void>('keur_lidmaatschap', { p_id: id, p_actie: actie }),

  // Inrichten: alleen de platformbeheerder (de database controleert dat).
  beheer: () => rpc<Beheer>('beheer_overzicht'),
  rollen: () => rpc<RolInfo[]>('rollen_overzicht'),
  maakOrganisatie: (p: { naam: string; soort: string; land: string }) => rpc<string>('maak_organisatie', { p }),
  maakMagazijn: (p: { code: string; naam: string; uitvoerder_id: string; adres?: string; klanten: string[] }) => rpc<string>('maak_magazijn', { p }),
  importeerPlattegrond: (magazijn: string, plan: unknown) => rpc<{ zones: number; locaties: number; docks: number }>('importeer_plattegrond', { p_magazijn: magazijn, p_plan: plan }),
  koppelAccount: (p: { email: string; naam?: string; organisatie_id: string; rol_code: string }) => rpc<string>('koppel_account', { p }),
  blokkeer: (id: string) => rpc<void>('blokkeer_lidmaatschap', { p_id: id }),
}

/** Hoogste niveau dat de gebruiker heeft voor een recht, bij een organisatie of bij een van alle organisaties. */
export function niveau(ctx: Context, recht: string, organisatie?: string): number {
  let n = 0
  for (const l of ctx.lidmaatschappen) {
    if (organisatie && l.organisatie_id !== organisatie) continue
    n = Math.max(n, NIVEAU[l.rechten?.[recht] ?? 'geen'])
  }
  return n
}
export const MAG = { eigen: 1, bekijken: 2, wijzigen: 3 }

/** Een sleutel die bij opnieuw versturen gelijk blijft, zodat de server niets dubbel boekt. */
export function nieuweSleutel(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`
}

export const STATUS_NL: Record<string, string> = {
  concept: 'Concept', vrijgegeven: 'Vrijgegeven', wacht_op_toewijzing: 'Wacht op toewijzing', toegewezen: 'Toegewezen',
  in_uitvoering: 'In uitvoering', geblokkeerd: 'Geblokkeerd', controle_nodig: 'Controle nodig', voltooid: 'Voltooid', verzonden: 'Verzonden',
  ingediend: 'Ingediend', gecontroleerd: 'Gecontroleerd', klaar_voor_verzending: 'Klaar voor verzending', geleverd: 'Geleverd', geannuleerd: 'Geannuleerd',
  vrij: 'Vrij', gepland: 'Gepland', in_gebruik: 'In gebruik', actief: 'Actief', in_voorbereiding: 'In voorbereiding', klaar: 'Klaar',
  geladen: 'Geladen', onderweg: 'Onderweg', afgeleverd: 'Afgeleverd', toegewezen_rit: 'Toegewezen', open: 'Open', in_behandeling: 'In behandeling',
  afgerond: 'Afgerond', aangevraagd: 'Aangevraagd',
}
export const SOORT_NL: Record<string, string> = {
  picken: 'Picken', controleren: 'Controle na picken', inpakken: 'Inpakken en labelen', verzenden: 'Laden en verzenden',
  ontvangen: 'Ontvangen', wegzetten: 'Wegzetten', tellen: 'Tellen', retour: 'Retour', verplaatsen: 'Verplaatsen',
}
export function statusToon(s: string | null | undefined): 'ok' | 'warn' | 'err' | 'info' | '' {
  if (!s) return ''
  if (['geblokkeerd', 'controle_nodig', 'mislukt', 'open'].includes(s)) return 'err'
  if (['wacht_op_toewijzing', 'gepland', 'ingediend', 'concept', 'in_behandeling', 'aangevraagd'].includes(s)) return 'warn'
  if (['voltooid', 'verzonden', 'geleverd', 'afgeleverd', 'vrij', 'actief', 'klaar'].includes(s)) return 'ok'
  return 'info'
}
