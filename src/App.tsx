import { useCallback, useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { TelaAutenticacao } from './componentes/TelaAutenticacao'
import { TelaEditor } from './componentes/TelaEditor'
import { TelaNotas } from './componentes/TelaNotas'
import { TelaPerfil } from './componentes/TelaPerfil'
import { TelaClima } from './componentes/TelaClima'
import { TelaChat } from './componentes/TelaChat'
import type { Nota, TipoConteudo } from './tipos'
import type { PrevisaoClima } from './lib/clima'
import { supabase } from './lib/supabase'

function converterNota(nota: { id: string; titulo: string; conteudo: string; tipo: TipoConteudo; room_id?: string | null; atualizado_em: string }, salaPessoalId?: string | null): Nota {
  return { id: nota.id, title: nota.titulo, content: nota.conteudo, type: nota.tipo, updatedAt: nota.atualizado_em, compartilhada: Boolean(salaPessoalId && nota.room_id && nota.room_id !== salaPessoalId) }
}

const CHAVE_CLIMA_RASCUNHO = 'agenda-inteligente:clima:rascunho'

function chaveClimaNota(id: string) {
  return `agenda-inteligente:clima:${id}`
}

function carregarConsultaClima(chave: string): PrevisaoClima | null {
  const valor = localStorage.getItem(chave)
  if (!valor) return null
  try {
    return JSON.parse(valor) as PrevisaoClima
  } catch {
    localStorage.removeItem(chave)
    return null
  }
}

function rpcAusente(erro: { code?: string; message?: string } | null | undefined) {
  if (!erro) return false
  return erro.code === 'PGRST202' || /PGRST202|not find|does not exist/i.test(erro.message ?? '')
}

function App() {
  const [sessao, setSessao] = useState<Session | null>(null)
  const [concessaoAtiva, setConcessaoAtiva] = useState(false)
  const [verificandoSessao, setVerificandoSessao] = useState(() => Boolean(supabase))
  const [notas, setNotas] = useState<Nota[]>([])
  const [salaId, setSalaId] = useState<string | null>(null)
  const [versaoSalas, setVersaoSalas] = useState(0)
  const [notaSelecionada, setNotaSelecionada] = useState<string | null>(null)
  const [busca, setBusca] = useState('')
  const [titulo, setTitulo] = useState('')
  const [conteudo, setConteudo] = useState('')
  const [tipoConteudo, setTipoConteudo] = useState<TipoConteudo>('nota')
  const [paginaEditor, setPaginaEditor] = useState(false)
  const [paginaPerfil, setPaginaPerfil] = useState(false)
  const [paginaClima, setPaginaClima] = useState(false)
  const [consultaClima, setConsultaClima] = useState<PrevisaoClima | null>(null)
  const [menuFerramentas, setMenuFerramentas] = useState(false)
  const [carregando, setCarregando] = useState(true)
  const [statusSalvamento, setStatusSalvamento] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [convites, setConvites] = useState<Array<{ id: string; note_id: string; status: 'pending' | 'accepted' | 'rejected'; created_at: string; nota?: { titulo: string } | null }>>([])
  const [carregandoConvites, setCarregandoConvites] = useState(false)
  const [solicitacoesAmizade, setSolicitacoesAmizade] = useState<Array<{ id: string; email: string; created_at: string }>>([])
  const [amigos, setAmigos] = useState<Array<{ friend_id: string; email: string; room_id: string }>>([])
  const [amigoSelecionado, setAmigoSelecionado] = useState<{ friend_id: string; email: string; room_id: string } | null>(null)
  const ultimaVersaoSalva = useRef('')
  const temporizadorSalvamentoRef = useRef<number | null>(null)
  const salvandoRef = useRef<Promise<boolean> | null>(null)
  const concessaoIdRef = useRef<string | null>(null)
  const ultimaAtividadeRef = useRef(0)
  const ultimoTouchRef = useRef(0)

  const encerrarConcessao = useCallback(async (revogarNoServidor: boolean) => {
    const cliente = supabase
    const concessaoId = concessaoIdRef.current
    concessaoIdRef.current = null
    setConcessaoAtiva(false)
    setAmigoSelecionado(null)
    setPaginaPerfil(false)
    setPaginaEditor(false)
    if (cliente && revogarNoServidor && concessaoId) {
      try {
        await cliente.rpc('end_session', { p_id: concessaoId })
      } catch {
      }
    }
    if (cliente) {
      try {
        await cliente.auth.signOut()
      } catch {
      }
    }
    setSessao(null)
  }, [])

  const registrarAtividade = useCallback(() => {
    const agora = Date.now()
    ultimaAtividadeRef.current = agora
    const cliente = supabase
    const concessaoId = concessaoIdRef.current
    if (!cliente || !concessaoId || agora - ultimoTouchRef.current < 30_000) return
    ultimoTouchRef.current = agora
    void cliente.rpc('touch_session', { p_id: concessaoId, p_activity: new Date(agora).toISOString() }).then(({ data, error }) => {
      if (!error && data === false) void encerrarConcessao(false)
    })
  }, [encerrarConcessao])

  useEffect(() => {
    if (!supabase) return
    let ativo = true
    void supabase.auth.getSession().then(({ data }) => {
      if (ativo) {
        setSessao(data.session)
        setVerificandoSessao(false)
      }
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, novaSessao) => setSessao(novaSessao))
    return () => { ativo = false; subscription.unsubscribe() }
  }, [])

  useEffect(() => {
    const cliente = supabase
    if (!sessao?.user.id || !cliente) {
      concessaoIdRef.current = null
      setConcessaoAtiva(false)
      setAmigoSelecionado(null)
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
            concessaoIdRef.current = null
            setConcessaoAtiva(true)
            return
          }
          await encerrarConcessao(false)
          return
        }
        concessaoIdRef.current = data
        setConcessaoAtiva(true)
      } catch {
        if (ativo) await encerrarConcessao(false)
      }
    }

    void iniciarConcessao()

    const aoInteragir = () => registrarAtividade()
    const aoAlterarVisibilidade = () => {
      if (document.visibilityState === 'visible') registrarAtividade()
    }
    window.addEventListener('pointerdown', aoInteragir)
    window.addEventListener('keydown', aoInteragir)
    window.addEventListener('touchstart', aoInteragir)
    document.addEventListener('visibilitychange', aoAlterarVisibilidade)

    const intervalo = window.setInterval(() => {
      const concessaoId = concessaoIdRef.current
      if (!concessaoId) return
      const agora = Date.now()
      if (agora - ultimaAtividadeRef.current >= 120_000) {
        void encerrarConcessao(true)
        return
      }
      ultimoTouchRef.current = agora
      void cliente.rpc('touch_session', {
        p_id: concessaoId,
        p_activity: new Date(ultimaAtividadeRef.current).toISOString(),
      }).then(({ data, error }) => {
        if (ativo && !error && data === false) void encerrarConcessao(false)
      })
    }, 30_000)

    return () => {
      ativo = false
      window.clearInterval(intervalo)
      window.removeEventListener('pointerdown', aoInteragir)
      window.removeEventListener('keydown', aoInteragir)
      window.removeEventListener('touchstart', aoInteragir)
      document.removeEventListener('visibilitychange', aoAlterarVisibilidade)
    }
  }, [encerrarConcessao, registrarAtividade, sessao?.user.id])

  useEffect(() => {
    async function prepararSala() {
      if (!sessao || !concessaoAtiva || !supabase) {
        setSalaId(null)
        return
      }
      try {
        const { data, error } = await supabase.rpc('obter_sala_pessoal')
        if (error) {
          setErro(`Não foi possível preparar a sala de notas: ${error.message}`)
          return
        }
        setSalaId(data)
      } catch (error) {
        setErro(`Não foi possível preparar a sala de notas: ${error instanceof Error ? error.message : 'erro de rede'}`)
      }
    }
    void prepararSala()
  }, [concessaoAtiva, sessao])

  useEffect(() => {
    async function carregarNotas() {
      if (!sessao || !concessaoAtiva || !salaId) {
        setNotas([])
        if (!sessao) setCarregando(false)
        return
      }
      if (!supabase) {
        setErro('Supabase não configurado. Verifique VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.')
        setCarregando(false)
        return
      }
      setCarregando(true)
      try {
        const { data: salas, error: salasError } = await supabase.from('rooms').select('id')
        if (salasError) {
          setErro(`Não foi possível carregar as salas: ${salasError.message}`)
          return
        }
        const idsDasSalas = salas.map((sala) => sala.id)
        const { data, error } = await supabase.from('notas').select('id, titulo, conteudo, tipo, room_id, atualizado_em').in('room_id', idsDasSalas).order('atualizado_em', { ascending: false })
        if (error) setErro(`Não foi possível carregar as notas: ${error.message}`)
        else setNotas(data.map((nota) => converterNota(nota, salaId)))
      } catch (error) {
        setErro(`Não foi possível carregar as notas: ${error instanceof Error ? error.message : 'erro de rede'}`)
      } finally {
        setCarregando(false)
      }
    }
    void carregarNotas()
  }, [concessaoAtiva, salaId, sessao, versaoSalas])

  async function carregarConvites() {
    if (!supabase || !sessao) return
    setCarregandoConvites(true)
    try {
      const { data, error } = await supabase.from('note_invitations').select('id, note_id, status, created_at, notas(titulo)').eq('status', 'pending').eq('recipient_id', sessao.user.id).order('created_at', { ascending: false })
      if (error) setErro(`Não foi possível carregar os convites: ${error.message}`)
      else setConvites(data.map((convite) => ({ ...convite, nota: Array.isArray(convite.notas) ? convite.notas[0] : convite.notas })))
    } catch (error) {
      setErro(`Não foi possível carregar os convites: ${error instanceof Error ? error.message : 'erro de rede'}`)
    } finally {
      setCarregandoConvites(false)
    }
  }

  async function carregarAmizades() {
    if (!supabase || !sessao) return
    try {
      const [solicitacoes, lista] = await Promise.all([
        supabase.rpc('listar_solicitacoes_amizade'),
        supabase.rpc('listar_amigos'),
      ])
      if (solicitacoes.error) setErro(`Não foi possível carregar solicitações de amizade: ${solicitacoes.error.message}`)
      else setSolicitacoesAmizade(solicitacoes.data)
      if (lista.error) setErro(`Não foi possível carregar amigos: ${lista.error.message}`)
      else setAmigos(lista.data)
    } catch (error) {
      setErro(`Não foi possível carregar amizades: ${error instanceof Error ? error.message : 'erro de rede'}`)
    }
  }

  async function sair() {
    await encerrarConcessao(true)
  }

  async function excluirNota(id: string) {
    if (!supabase) {
      setErro('Supabase não configurado. Verifique VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.')
      return
    }

    try {
      const { error } = await supabase.from('notas').delete().eq('id', id)
      if (error) {
        setErro(`Não foi possível excluir a nota: ${error.message}`)
        return
      }
      setNotas((atuais) => atuais.filter((nota) => nota.id !== id))
    } catch (error) {
      setErro(`Não foi possível excluir a nota: ${error instanceof Error ? error.message : 'erro de rede'}`)
    }
  }

  async function compartilharNota(id: string, email: string) {
    if (!supabase) {
      setErro('Supabase não configurado. Verifique VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.')
      throw new Error('Supabase não configurado.')
    }
    try {
      const { error } = await supabase.rpc('compartilhar_nota', { p_nota_id: id, p_email: email })
      if (error) {
        setErro(`Não foi possível compartilhar a nota: ${error.message}`)
        throw new Error(error.message)
      }
      setErro(null)
    } catch (error) {
      const mensagem = error instanceof Error ? error.message : 'erro de rede'
      setErro(`Não foi possível compartilhar a nota: ${mensagem}`)
      throw error instanceof Error ? error : new Error(mensagem)
    }
  }

  function voltarParaLista() {
    setNotaSelecionada(null)
    setTitulo('')
    setConteudo('')
    setPaginaEditor(false)
    setPaginaClima(false)
    setMenuFerramentas(false)
    setStatusSalvamento('')
  }

  function abrirPerfil() {
    setPaginaEditor(false)
    setPaginaPerfil(true)
    setMenuFerramentas(false)
    void carregarConvites()
    void carregarAmizades()
  }

  function voltarDoPerfil() {
    setPaginaPerfil(false)
  }

  async function responderConvite(id: string, aceitar: boolean) {
    if (!supabase) return
    try {
      const { error } = await supabase.rpc(aceitar ? 'aceitar_convite' : 'recusar_convite', { p_convite_id: id })
      if (error) {
        setErro(`Não foi possível responder ao convite: ${error.message}`)
        return
      }
      setConvites((atuais) => atuais.filter((convite) => convite.id !== id))
      if (aceitar) setVersaoSalas((versao) => versao + 1)
    } catch (error) {
      setErro(`Não foi possível responder ao convite: ${error instanceof Error ? error.message : 'erro de rede'}`)
    }
  }

  async function enviarSolicitacao(email: string) {
    if (!supabase) return
    try {
      const { error } = await supabase.rpc('enviar_solicitacao_amizade', { p_email: email })
      if (error) {
        setErro(`Não foi possível enviar a solicitação: ${error.message}`)
        throw new Error(error.message)
      }
      setErro(null)
    } catch (error) {
      const mensagem = error instanceof Error ? error.message : 'erro de rede'
      setErro(`Não foi possível enviar a solicitação: ${mensagem}`)
      throw error instanceof Error ? error : new Error(mensagem)
    }
  }

  async function responderSolicitacao(id: string, aceitar: boolean) {
    if (!supabase) return
    try {
      const { error } = await supabase.rpc(aceitar ? 'aceitar_solicitacao_amizade' : 'recusar_solicitacao_amizade', { p_request_id: id })
      if (error) {
        setErro(`Não foi possível responder à solicitação: ${error.message}`)
        return
      }
      await carregarAmizades()
    } catch (error) {
      setErro(`Não foi possível responder à solicitação: ${error instanceof Error ? error.message : 'erro de rede'}`)
    }
  }

  function abrirClima() {
    setMenuFerramentas(false)
    setPaginaClima(true)
  }

  function voltarDoClima() {
    setPaginaClima(false)
  }

  function removerConsultaClima() {
    if (notaSelecionada) localStorage.removeItem(chaveClimaNota(notaSelecionada))
    else localStorage.removeItem(CHAVE_CLIMA_RASCUNHO)
    setConsultaClima(null)
    setPaginaClima(false)
  }

  function abrirEditor() {
    setNotaSelecionada(null)
    setTitulo('')
    setConteudo('')
    setTipoConteudo('nota')
    setErro(null)
    setStatusSalvamento('')
    ultimaVersaoSalva.current = ''
    setConsultaClima(carregarConsultaClima(CHAVE_CLIMA_RASCUNHO))
    setPaginaEditor(true)
  }

  function abrirNota(nota: Nota) {
    setNotaSelecionada(nota.id)
    setTitulo(nota.title)
    setConteudo(nota.content)
    setTipoConteudo(nota.type ?? 'nota')
    setErro(null)
    setStatusSalvamento('')
    setConsultaClima(carregarConsultaClima(chaveClimaNota(nota.id)))
    ultimaVersaoSalva.current = `${nota.title}\n${nota.content}\n${nota.type ?? 'nota'}`
    setPaginaEditor(true)
  }

  const salvarNoSupabase = useCallback(async (): Promise<boolean> => {
    const tituloTratado = titulo.trim()
    const conteudoTratado = conteudo.trim()
    const versaoAtual = `${tituloTratado}\n${conteudoTratado}\n${tipoConteudo}`
    const usuarioId = sessao?.user.id

    if (!tituloTratado || (!conteudoTratado && !notaSelecionada) || !salaId || !usuarioId || versaoAtual === ultimaVersaoSalva.current) {
      return true
    }

    if (!supabase) {
      setErro('Supabase não configurado. Verifique VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.')
      return false
    }

    const cliente = supabase
    setStatusSalvamento('Salvando...')
    setErro(null)
    let salvou = false

    const operacao = (async () => {
      try {
        if (notaSelecionada) {
          const { data, error } = await cliente.from('notas').update({ titulo: tituloTratado, conteudo: conteudoTratado, tipo: tipoConteudo }).eq('id', notaSelecionada).select('id, titulo, conteudo, tipo, room_id, atualizado_em').single()
          if (error) throw new Error(error.message)
          setNotas((atuais) => atuais.map((nota) => nota.id === notaSelecionada ? converterNota(data, salaId) : nota))
        } else {
          const { data, error } = await cliente.from('notas').insert({ titulo: tituloTratado, conteudo: conteudoTratado, tipo: tipoConteudo, room_id: salaId, autor_id: usuarioId }).select('id, titulo, conteudo, tipo, room_id, atualizado_em').single()
          if (error) throw new Error(error.message)
          const notaCriada = converterNota(data, salaId)
          const consultaRascunho = carregarConsultaClima(CHAVE_CLIMA_RASCUNHO)
          if (consultaRascunho) {
            localStorage.setItem(chaveClimaNota(notaCriada.id), JSON.stringify(consultaRascunho))
            localStorage.removeItem(CHAVE_CLIMA_RASCUNHO)
            setConsultaClima(consultaRascunho)
          }
          setNotas((atuais) => [notaCriada, ...atuais])
          setNotaSelecionada(notaCriada.id)
        }
        ultimaVersaoSalva.current = versaoAtual
        setStatusSalvamento('Salvo')
        salvou = true
        return true
      } catch (error) {
        const mensagem = error instanceof Error ? error.message : 'erro de rede'
        setErro(`Não foi possível ${notaSelecionada ? 'atualizar' : 'criar'} a nota: ${mensagem}`)
        setStatusSalvamento('')
        return false
      } finally {
        if (!salvou) setStatusSalvamento((atual) => atual === 'Salvando...' ? '' : atual)
        salvandoRef.current = null
      }
    })()

    salvandoRef.current = operacao
    return operacao
  }, [conteudo, notaSelecionada, salaId, sessao, tipoConteudo, titulo])

  async function sairDoEditor() {
    if (temporizadorSalvamentoRef.current !== null) {
      window.clearTimeout(temporizadorSalvamentoRef.current)
      temporizadorSalvamentoRef.current = null
    }
    if (salvandoRef.current) {
      const okAnterior = await salvandoRef.current
      if (!okAnterior) return
    }
    const ok = await salvarNoSupabase()
    if (ok) voltarParaLista()
  }

  useEffect(() => {
    if (!paginaEditor || !titulo.trim() || (!conteudo.trim() && !notaSelecionada)) {
      return
    }

    const temporizador = window.setTimeout(() => {
      temporizadorSalvamentoRef.current = null
      void salvarNoSupabase()
    }, 1000)
    temporizadorSalvamentoRef.current = temporizador

    return () => {
      window.clearTimeout(temporizador)
      if (temporizadorSalvamentoRef.current === temporizador) {
        temporizadorSalvamentoRef.current = null
      }
    }
  }, [conteudo, notaSelecionada, paginaEditor, salvarNoSupabase, tipoConteudo, titulo])

  if (verificandoSessao) return <main className="flex min-h-screen items-center justify-center bg-[#1d1d1b] text-[#c8bda9]">Verificando sessão...</main>
  if (!sessao || !concessaoAtiva) return <TelaAutenticacao />
  if (paginaPerfil && amigoSelecionado && sessao) return <TelaChat roomId={amigoSelecionado.room_id} usuarioId={sessao.user.id} amigoEmail={amigoSelecionado.email} aoVoltar={() => setAmigoSelecionado(null)} aoInteragir={registrarAtividade} />
  if (paginaPerfil) return <TelaPerfil aoVoltar={voltarDoPerfil} aoSair={() => void sair()} erro={erro} convites={convites} carregandoConvites={carregandoConvites} aoResponderConvite={responderConvite} solicitacoesAmizade={solicitacoesAmizade} amigos={amigos} aoEnviarSolicitacao={enviarSolicitacao} aoResponderSolicitacao={responderSolicitacao} aoAbrirChat={setAmigoSelecionado} />
  if (paginaEditor) return <><TelaEditor titulo={titulo} conteudo={conteudo} tipoConteudo={tipoConteudo} statusSalvamento={statusSalvamento} erro={erro} menuFerramentas={menuFerramentas} aoMudarTitulo={setTitulo} aoMudarConteudo={setConteudo} aoVoltar={() => void sairDoEditor()} aoAlternarFerramentas={() => setMenuFerramentas((aberto) => !aberto)} aoFecharFerramentas={() => setMenuFerramentas(false)} aoAbrirClima={abrirClima} />{(paginaClima || consultaClima) && <TelaClima key={`${notaSelecionada ?? 'rascunho'}-${paginaClima ? 'aberto' : 'fechado'}`} consultaInicial={consultaClima} formularioAberto={paginaClima} aoSalvarConsulta={(consulta) => { setConsultaClima(consulta); localStorage.setItem(notaSelecionada ? chaveClimaNota(notaSelecionada) : CHAVE_CLIMA_RASCUNHO, JSON.stringify(consulta)) }} aoRemoverConsulta={removerConsultaClima} aoVoltar={voltarDoClima} />}</>
  return <TelaNotas notas={notas} busca={busca} carregando={carregando} erro={erro} aoMudarBusca={setBusca} aoAbrirNota={abrirNota} aoAbrirEditor={abrirEditor} aoAbrirPerfil={abrirPerfil} aoExcluirNota={excluirNota} aoCompartilharNota={compartilharNota} />
}

export default App
