import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react'
import type { Session } from '@supabase/supabase-js'
import { removerTokenPush } from '../lib/push'
import { supabase } from '../lib/supabase'

type ContextoSessao = {
  session: Session | null
  loading: boolean
  erroInicial: string | null
  entrar: (email: string, senha: string) => Promise<void>
  sair: () => Promise<string | null>
}

const ContextoSessao = createContext<ContextoSessao | null>(null)

export function SessionProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [erroInicial, setErroInicial] = useState<string | null>(null)

  useEffect(() => {
    if (!supabase) {
      setErroInicial('Configure EXPO_PUBLIC_SUPABASE_URL e EXPO_PUBLIC_SUPABASE_ANON_KEY.')
      setLoading(false)
      return
    }

    let ativo = true
    let eventoAutenticacaoRecebido = false
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_evento, novaSessao) => {
      eventoAutenticacaoRecebido = true
      if (!ativo) return
      setSession(novaSessao)
      setLoading(false)
    })

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!ativo || eventoAutenticacaoRecebido) return
      if (error) setErroInicial(`Não foi possível recuperar a sessão: ${error.message}`)
      setSession(data.session)
      setLoading(false)
    }).catch((error: unknown) => {
      if (!ativo) return
      const detalhe = error instanceof Error ? error.message : 'erro inesperado'
      setErroInicial(`Não foi possível recuperar a sessão: ${detalhe}`)
      setLoading(false)
    })

    return () => {
      ativo = false
      subscription.unsubscribe()
    }
  }, [])

  const entrar = useCallback(async (email: string, senha: string) => {
    if (!supabase) throw new Error('Supabase não configurado.')
    const { error } = await supabase.auth.signInWithPassword({ email, password: senha })
    if (error) throw error
  }, [])

  const sair = useCallback(async () => {
    if (!supabase) throw new Error('Supabase não configurado.')

    let avisoPush: string | null = null
    if (session?.user.id) {
      try {
        await removerTokenPush(session.user.id)
      } catch (error) {
        const detalhe = error instanceof Error ? error.message : 'erro inesperado'
        avisoPush = `A sessão será encerrada, mas não foi possível remover o token push: ${detalhe}`
      }
    }

    const { error } = await supabase.auth.signOut()
    if (error) throw error
    return avisoPush
  }, [session?.user.id])

  const value = useMemo(
    () => ({ session, loading, erroInicial, entrar, sair }),
    [session, loading, erroInicial, entrar, sair],
  )

  return <ContextoSessao.Provider value={value}>{children}</ContextoSessao.Provider>
}

export function useSession() {
  const contexto = useContext(ContextoSessao)
  if (!contexto) throw new Error('useSession precisa estar dentro de SessionProvider.')
  return contexto
}
