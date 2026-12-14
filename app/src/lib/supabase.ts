import { createClient } from '@supabase/supabase-js'

// De verbinding komt uit de omgeving (.env.local). Geen sleutels in de code.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const sleutel = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

export const verbonden = Boolean(url && sleutel)
// MANET staat in een eigen schema "manet", los van de andere tabellen in dezelfde database.
export const SCHEMA = 'manet'
export const supabase = verbonden ? createClient(url!, sleutel!, { db: { schema: SCHEMA } }) : null

export function sb(): NonNullable<typeof supabase> {
  if (!supabase) throw new Error('MANET is nog niet verbonden met een database')
  return supabase
}
