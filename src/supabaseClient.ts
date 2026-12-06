import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/**
 * Mensaje de error si faltan las variables de entorno de Supabase, o `null`
 * si la configuración está completa. No se hace `throw` al importar: la UI
 * lee este valor y muestra una pantalla de error clara.
 */
export const supabaseConfigError: string | null = !url || !anonKey
  ? 'Faltan VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY. Copiá .env.local.example a .env.local y completá los valores de tu proyecto Supabase.'
  : null

export const isSupabaseConfigured = supabaseConfigError === null

function createUnconfiguredClient(message: string): SupabaseClient {
  // Cualquier uso del cliente sin configuración falla con un mensaje claro,
  // en vez de romper la app entera al importar este módulo.
  return new Proxy({} as SupabaseClient, {
    get() {
      throw new Error(message)
    },
  })
}

/**
 * Cliente de Supabase. Solo se crea de verdad si hay configuración; si no,
 * es un stub que lanza `supabaseConfigError` al usarse.
 *
 * La sesión se guarda en localStorage y se renueva sola, así que en la PWA
 * del celular queda iniciada entre aperturas hasta que se cierre sesión.
 */
export const supabase: SupabaseClient = supabaseConfigError
  ? createUnconfiguredClient(supabaseConfigError)
  : createClient(url!, anonKey!, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  })
