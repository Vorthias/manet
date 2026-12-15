// Wat dit doet: welk overzicht (dashboard) bij welke rol hoort, en in welk portaal dat overzicht staat.
// Losgehaald uit schermen/overzicht.tsx zodat het menu en de tests het ook kunnen gebruiken.

import type { Context } from './api'

export type Dashboard = 'kantoor' | 'planning' | 'manager' | 'teamleider' | 'medewerker' | 'chauffeur' | 'platform'

/** Welk dashboard hoort bij welke rol. Iemand met meer rollen krijgt meer dashboards. */
export function dashboardsVoor(ctx: Context): Dashboard[] {
  const rollen = new Set(ctx.lidmaatschappen.map((l) => l.rol_code))
  const uit: Dashboard[] = []
  if (['gh_eigenaar', 'kantoororderbeheerder', 'inkoper_productbeheerder', 'winkel_eigenaar', 'winkelmanager'].some((r) => rollen.has(r))) uit.push('kantoor')
  if (['planner_dispatcher', 'transportmanager', 'tl_eigenaar'].some((r) => rollen.has(r))) uit.push('planning')
  if (rollen.has('magazijn_manager')) uit.push('manager')
  if (rollen.has('magazijn_teamleider')) uit.push('teamleider')
  if (rollen.has('magazijn_medewerker')) uit.push('medewerker')
  if (rollen.has('chauffeur')) uit.push('chauffeur')
  if (ctx.platformbeheerder) uit.push('platform')
  return uit
}

export const DASH_NAAM: Record<Dashboard, string> = {
  kantoor: 'Kantoor', planning: 'Planning en dispatch', manager: 'Magazijn Manager', teamleider: 'Teamleider', medewerker: 'Medewerker', chauffeur: 'Chauffeur', platform: 'Platformbeheer',
}

/** In welke portalen een dashboard op de pagina Overzicht staat. */
export const DASH_PORTAAL: Record<Dashboard, string[]> = {
  kantoor: ['groothandel', 'winkel'],
  planning: ['transport', 'groothandel'],
  manager: ['magazijn'],
  teamleider: ['magazijn'],
  medewerker: ['magazijn'],
  chauffeur: ['transport'],
  platform: ['it'],
}

export function dashboardsInPortaal(ctx: Context, portaal: string): Dashboard[] {
  return dashboardsVoor(ctx).filter((d) => DASH_PORTAAL[d].includes(portaal))
}
