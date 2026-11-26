import 'react-native-url-polyfill/auto'
import { createClient } from '@supabase/supabase-js'

export type Amigo = {
  friend_id: string
  email: string
  room_id: string
}

export type Mensagem = {
  id: string
  room_id: string
  author_id: string
  body: string
  created_at: string
}

type BancoMobile = {
  public: {
    Tables: {
      messages: {
        Row: Mensagem
        Insert: {
          id?: string
          room_id: string
          author_id: string
          body: string
          created_at?: string
        }
        Update: {
          body?: string
        }
        Relationships: []
      }
      push_tokens: {
        Row: {
          token: string
          user_id: string
          created_at: string
        }
        Insert: {
          token: string
          user_id: string
          created_at?: string
        }
        Update: {
          token?: string
          user_id?: string
          created_at?: string
        }
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      listar_amigos: {
        Args: Record<string, never>
        Returns: Amigo[]
      }
      has_app_session: {
        Args: Record<string, never>
        Returns: boolean
      }
      begin_session: {
        Args: Record<string, never>
        Returns: string
      }
      touch_session: {
        Args: { p_id: string; p_activity: string }
        Returns: boolean
      }
      end_session: {
        Args: { p_id: string }
        Returns: undefined
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY

export const supabase =
  supabaseUrl && supabaseAnonKey
    ? createClient<BancoMobile>(supabaseUrl, supabaseAnonKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
      })
    : null
