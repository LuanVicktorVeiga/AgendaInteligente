import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react'
import { AppState } from 'react-native'
import type { Session } from '@supabase/supabase-js'
import { removerTokenPush } from '../lib/push'
import { supabase } from '../lib/supabase'

type ContextoSessao = {
  session: Session | null
  loading: boolean
  erroInicial: string | null
  entrar: (email: string, senha: string) => Promise<void>
  sair: () => Promise<string | null>
  touch: () => void
}

const ContextoSessao = createContext<ContextoSessao | null>(null)

function rpcAusente(erro: { code?: string; message?: string } | null | undefined) {
  if (!erro) return false
  return erro.code === 'PGRST202' || /PGRST202|not find|does not exist/i.test(erro.message ?? '')
}

export function SessionProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [erroInicial, setErroInicial] = useState<string | null>(null)
  const leaseIdRef = useRef<string | null>(null)
  const ultimaAtividadeRef = useRef(0)
  const ultimoTouchRef = useRef(0)

  const encerrarConcessao = useCallback(async (revogarNoServidor: boolean, motivo?: string) => {
    const cliente = supabase
    const leaseId = leaseIdRef.current
    leaseIdRef.current = null
    if (cliente && revogarNoServidor && leaseId) {
      try {
        await cliente.rpc('end_session', { p_id: leaseId })
      } catch {
      }
    }
    if (cliente) {
      try {
        await cliente.auth.signOut()
      } catch {
      }
    }
    if (motivo) setErroInicial(motivo)
    setSession(null)
  }, [])

  const touch = useCallback(() => {
    const agora = Date.now()
    ultimaAtividadeRef.current = agora
    const cliente = supabase
    const leaseId = leaseIdRef.current
    if (!cliente || !leaseId || agora - ultimoTouchRef.current < 30_000) return
    ultimoTouchRef.current = agora
    void cliente.rpc('touch_session', { p_id: leaseId, p_activity: new Date(agora).toISOString() }).then(({ data, error }) => {
      if (!error && data === false) void encerrarConcessao(false, 'Sessão expirada ou revogada.')
    })
  }, [encerrarConcessao])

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

  useEffect(() => {
    const cliente = supabase
    if (!session?.user.id || !cliente) {
      leaseIdRef.current = null
      return
    }

    let ativo = true
    ultimaAtividadeRef.current = Date.now()
    ultimoTouchRef.current = Date.now()

    async function iniciarConcessao() {
      if (!cliente) return
      try {
        const { data, error } = await cliente.rpc('begin_session')
        if (!ativo) return
        if (error) {
          if (rpcAusente(error)) {
            leaseIdRef.current = null
            return
          }
          await encerrarConcessao(false, error.message)
          return
        }
        leaseIdRef.current = data
      } catch (error) {
        if (ativo) {
          await encerrarConcessao(false, error instanceof Error ? error.message : 'Sessão inválida.')
        }
      }
    }

    void iniciarConcessao()

    const appState = AppState.addEventListener('change', (estado) => {
      if (estado !== 'active') return
      const leaseId = leaseIdRef.current
      if (!leaseId) return
      if (Date.now() - ultimaAtividadeRef.current >= 120_000) {
        void encerrarConcessao(true, 'Sessão expirada por inatividade.')
        return
      }
      touch()
    })

    const intervalo = setInterval(() => {
      const leaseId = leaseIdRef.current
      if (!leaseId) return
      const agora = Date.now()
      if (agora - ultimaAtividadeRef.current >= 120_000) {
        void encerrarConcessao(true, 'Sessão expirada por inatividade.')
        return
      }
      ultimoTouchRef.current = agora
      void cliente.rpc('touch_session', {
        p_id: leaseId,
        p_activity: new Date(ultimaAtividadeRef.current).toISOString(),
      }).then(({ data, error }) => {
        if (ativo && !error && data === false) {
          void encerrarConcessao(false, 'Sessão expirada ou revogada.')
        }
      })
    }, 30_000)

    return () => {
      ativo = false
      clearInterval(intervalo)
      appState.remove()
    }
  }, [encerrarConcessao, session?.user.id, touch])

  const entrar = useCallback(async (email: string, senha: string) => {
    if (!supabase) throw new Error('Supabase não configurado.')
    setErroInicial(null)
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

    await encerrarConcessao(true)
    return avisoPush
  }, [encerrarConcessao, session?.user.id])

  const value = useMemo(
    () => ({ session, loading, erroInicial, entrar, sair, touch }),
    [session, loading, erroInicial, entrar, sair, touch],
  )

  return <ContextoSessao.Provider value={value}>{children}</ContextoSessao.Provider>
}

export function useSession() {
  const contexto = useContext(ContextoSessao)
  if (!contexto) throw new Error('useSession precisa estar dentro de SessionProvider.')
  return contexto
}
