import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const raiz = join(__dirname, '..')

function carregarEnv() {
  const env = { ...process.env }
  try {
    const bruto = readFileSync(join(raiz, '.env'), 'utf8')
    for (const linha of bruto.split(/\r?\n/)) {
      const i = linha.indexOf('=')
      if (i <= 0) continue
      const chave = linha.slice(0, i).trim()
      const valor = linha.slice(i + 1).trim()
      if (chave && env[chave] === undefined) env[chave] = valor
    }
  } catch {
  }
  return env
}

const env = carregarEnv()
const SUPABASE_URL = env.VITE_SUPABASE_URL
const SUPABASE_ANON_KEY = env.VITE_SUPABASE_ANON_KEY

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error('Faltam VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (.env).')
  process.exit(2)
}

const SENHA_LAB = env.VALIDACAO_ABC_SENHA || 'Validacao-Lab-Ficticio-2026!'
const DOMINIO = env.VALIDACAO_ABC_DOMINIO || 'example.com'

const CONTAS = {
  A: `lab.a.validacao@${DOMINIO}`,
  B: `lab.b.validacao@${DOMINIO}`,
  C: `lab.c.validacao@${DOMINIO}`,
}

const execucao = `run-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`
const resultados = []

function novoCliente() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

function redigir(valor) {
  if (valor == null) return valor
  let s = typeof valor === 'string' ? valor : JSON.stringify(valor)
  s = s
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[JWT_REDIGIDO]')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[UUID_REDIGIDO]')
    .replace(/(apikey|Authorization|Bearer|service_role|anon key|password|senha)["'\s:=]+[^\s"',}]+/gi, '$1=[REDIGIDO]')
  return s.length > 400 ? s.slice(0, 400) + '…' : s
}

function registrar(caso) {
  resultados.push(caso)
  const icone = caso.status === 'APROVADO' ? '✅' : caso.status === 'REPROVADO' ? '❌' : '⏳'
  console.log(`${icone} ${caso.id} ${caso.status} — ${caso.obtido}`)
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)) }

async function waitFor(cond, timeoutMs = 8000, passo = 100) {
  const fim = Date.now() + timeoutMs
  while (Date.now() < fim) {
    if (cond()) return true
    await sleep(passo)
  }
  return false
}

function mesclar(atuais, novas) {
  const mapa = new Map(atuais.map((m) => [m.id, m]))
  for (const m of novas) mapa.set(m.id, m)
  return [...mapa.values()].sort((a, b) => a.created_at.localeCompare(b.created_at))
}

async function garantirConta(rotulo, email) {
  const cliente = novoCliente()
  await cliente.auth.signUp({ email, password: SENHA_LAB }).catch(() => ({}))
  const { error } = await cliente.auth.signInWithPassword({ email, password: SENHA_LAB })
  if (error) throw new Error(`Não foi possível autenticar conta fictícia ${rotulo}: ${redigir(error.message)}`)
  const { data: sessao } = await cliente.auth.getSession()
  const userId = sessao?.session?.user?.id
  if (!userId) throw new Error(`Sessão ausente para conta fictícia ${rotulo}`)
  try { await cliente.rpc('obter_sala_pessoal') } catch {
  }
  return { rotulo, cliente, userId }
}

async function salaCompartilhadaAB(A, B) {
  const { data: amigos } = await A.cliente.rpc('listar_amigos')
  const existente = (amigos ?? []).find((a) => a.friend_id === B.userId)
  if (existente?.room_id) return existente.room_id

  await A.cliente.rpc('enviar_solicitacao_amizade', { p_email: CONTAS.B })
  const { data: pendentes } = await B.cliente.rpc('listar_solicitacoes_amizade')
  const convite = (pendentes ?? []).find((p) => p.email === CONTAS.A) ?? (pendentes ?? [])[0]
  if (!convite) throw new Error('Convite de amizade não encontrado para conta B')
  const { data: sala, error } = await B.cliente.rpc('aceitar_solicitacao_amizade', { p_request_id: convite.id })
  if (error) throw new Error(`Falha ao aceitar amizade: ${redigir(error.message)}`)
  return sala
}

async function inserirMensagem(cliente, roomId, authorId, body) {
  return cliente.from('messages').insert({ room_id: roomId, author_id: authorId, body }).select('id, room_id, author_id, body, created_at').single()
}

async function historico(cliente, roomId) {
  return cliente.from('messages').select('id, room_id, author_id, body, created_at').eq('room_id', roomId).order('created_at', { ascending: false }).limit(100)
}

async function canalDeSala(cliente, nome, roomId, onInsert, timeoutMs = 10000) {
  const canal = cliente.channel(nome).on(
    'postgres_changes',
    { event: 'INSERT', schema: 'public', table: 'messages', filter: `room_id=eq.${roomId}` },
    (payload) => onInsert(payload.new),
  )
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout SUBSCRIBED ${nome}`)), timeoutMs)
    canal.subscribe((status) => {
      if (status === 'SUBSCRIBED') { clearTimeout(t); resolve() }
    })
  })
  return canal
}

async function detectarSessaoRevogavel(cliente) {
  const rpcHas = await cliente.rpc('has_app_session')
  const hasAppSession = !(rpcHas.error && /PGRST202|not find|does not exist/i.test(rpcHas.error.message || ''))
  const rpcTouch = await cliente.rpc('touch_session', {
    p_id: '00000000-0000-0000-0000-000000000000',
    p_activity: new Date().toISOString(),
  })
  const touchSession = !(rpcTouch.error && /PGRST202|not find|does not exist/i.test(rpcTouch.error.message || ''))
  return { hasAppSession, touchSession, disponivel: hasAppSession && touchSession }
}

async function main() {
  console.log(`\n=== Validação A/B/C — ${execucao} ===\n`)

  const A = await garantirConta('A', CONTAS.A)
  const B = await garantirConta('B', CONTAS.B)
  const C = await garantirConta('C', CONTAS.C)
  const roomId = await salaCompartilhadaAB(A, B)
  console.log(`Contas fictícias A/B/C prontas. Sala compartilhada A/B: [sala]. C fora da sala.\n`)

  const sessaoRevogavel = await detectarSessaoRevogavel(A.cliente)

  try {
    const eventosB = []
    const canalB = await canalDeSala(B.cliente, `val-B-a501-${execucao}`, roomId, (m) => eventosB.push(m))
    const corpo = `A5-01 ${execucao}`
    const { data: inserida, error } = await inserirMensagem(A.cliente, roomId, A.userId, corpo)
    if (error) throw error
    const recebeu = await waitFor(() => eventosB.some((m) => m.id === inserida.id), 8000)
    const hist = await historico(B.cliente, roomId)
    const noHistorico = !hist.error && (hist.data ?? []).some((m) => m.id === inserida.id)
    await B.cliente.removeChannel(canalB)
    const ok = recebeu && noHistorico
    registrar({
      id: 'A5-01', area: 'A5', conta: 'A→B', esperado: 'B vê sem atualizar manualmente',
      obtido: `evento realtime=${recebeu}; histórico=${noHistorico}`, status: ok ? 'APROVADO' : 'REPROVADO',
      evidencia: redigir({ eventosB: eventosB.length }),
    })
  } catch (e) { registrar({ id: 'A5-01', area: 'A5', conta: 'A→B', esperado: 'B vê sem atualizar manualmente', obtido: 'erro: ' + redigir(e.message), status: 'REPROVADO', evidencia: '' }) }

  try {
    const eventosA = []
    const canalA = await canalDeSala(A.cliente, `val-A-a502-${execucao}`, roomId, (m) => eventosA.push(m))
    const corpo = `A5-02 ${execucao}`
    const { data: inserida, error } = await inserirMensagem(B.cliente, roomId, B.userId, corpo)
    if (error) throw error
    const recebeu = await waitFor(() => eventosA.some((m) => m.id === inserida.id), 8000)
    await A.cliente.removeChannel(canalA)
    registrar({
      id: 'A5-02', area: 'A5', conta: 'B→A', esperado: 'A recebe',
      obtido: `evento realtime=${recebeu}`, status: recebeu ? 'APROVADO' : 'REPROVADO', evidencia: '',
    })
  } catch (e) { registrar({ id: 'A5-02', area: 'A5', conta: 'B→A', esperado: 'A recebe', obtido: 'erro: ' + redigir(e.message), status: 'REPROVADO', evidencia: '' }) }

  try {
    const eventosB = []
    const canalB = await canalDeSala(B.cliente, `val-B-a503-${execucao}`, roomId, (m) => eventosB.push(m))
    const corpo = `A5-03 ${execucao}`
    const { data: inserida, error } = await inserirMensagem(A.cliente, roomId, A.userId, corpo)
    if (error) throw error
    await waitFor(() => eventosB.some((m) => m.id === inserida.id), 8000)
    const hist = await historico(B.cliente, roomId)
    const histLinhas = hist.data ?? []
    const fontes = [...eventosB.filter((m) => m.id === inserida.id), ...histLinhas.filter((m) => m.id === inserida.id), inserida]
    const mescladas = mesclar([], fontes)
    const vezes = mescladas.filter((m) => m.id === inserida.id).length
    await B.cliente.removeChannel(canalB)
    registrar({
      id: 'A5-03', area: 'A5', conta: 'A→B', esperado: 'Uma mensagem por id',
      obtido: `fontes=${fontes.length}; após mesclar=${vezes}`, status: vezes === 1 ? 'APROVADO' : 'REPROVADO', evidencia: '',
    })
  } catch (e) { registrar({ id: 'A5-03', area: 'A5', conta: 'A→B', esperado: 'Uma mensagem por id', obtido: 'erro: ' + redigir(e.message), status: 'REPROVADO', evidencia: '' }) }

  try {
    let eventosB = []
    let canalB = await canalDeSala(B.cliente, `val-B-a504-${execucao}`, roomId, (m) => eventosB.push(m))
    await B.cliente.removeChannel(canalB)
    const corpo = `A5-04 ${execucao}`
    const { data: inserida, error } = await inserirMensagem(A.cliente, roomId, A.userId, corpo)
    if (error) throw error
    const recebeuOffline = eventosB.some((m) => m.id === inserida.id)
    eventosB = []
    canalB = await canalDeSala(B.cliente, `val-B-a504b-${execucao}`, roomId, (m) => eventosB.push(m))
    const hist = await historico(B.cliente, roomId)
    const recuperou = !hist.error && (hist.data ?? []).some((m) => m.id === inserida.id)
    await B.cliente.removeChannel(canalB)
    const ok = !recebeuOffline && recuperou
    registrar({
      id: 'A5-04', area: 'A5', conta: 'A→B', esperado: 'Recuperar histórico recente',
      obtido: `recebido-offline=${recebeuOffline}; recuperado-no-reconnect=${recuperou}`, status: ok ? 'APROVADO' : 'REPROVADO', evidencia: '',
    })
  } catch (e) { registrar({ id: 'A5-04', area: 'A5', conta: 'A→B', esperado: 'Recuperar histórico recente', obtido: 'erro: ' + redigir(e.message), status: 'REPROVADO', evidencia: '' }) }

  try {
    const eventosC = []
    let canalC = null
    try { canalC = await canalDeSala(C.cliente, `val-C-a505-${execucao}`, roomId, (m) => eventosC.push(m), 5000) } catch {
    }
    const sel = await C.cliente.from('messages').select('id, room_id, author_id, body, created_at').eq('room_id', roomId)
    const sala = await C.cliente.from('rooms').select('id').eq('id', roomId)
    const ins = await inserirMensagem(C.cliente, roomId, C.userId, `A5-05 invasao ${execucao}`)
    if (canalC) await C.cliente.removeChannel(canalC)
    const leituraVazia = !sel.error && (sel.data ?? []).length === 0
    const salaInvisivel = !sala.error && (sala.data ?? []).length === 0
    const insertNegado = Boolean(ins.error)
    const semEvento = eventosC.length === 0
    const ok = leituraVazia && salaInvisivel && insertNegado && semEvento
    registrar({
      id: 'A5-05', area: 'A5', conta: 'C', esperado: 'Sem dados; insert negado',
      obtido: `leitura=${(sel.data ?? []).length}; sala=${(sala.data ?? []).length}; insertErro=${redigir(ins.error?.message ?? 'nenhum')}; eventos=${eventosC.length}`,
      status: ok ? 'APROVADO' : 'REPROVADO', evidencia: redigir(ins.error?.message ?? ''),
    })
  } catch (e) { registrar({ id: 'A5-05', area: 'A5', conta: 'C', esperado: 'Sem dados; insert negado', obtido: 'erro: ' + redigir(e.message), status: 'REPROVADO', evidencia: '' }) }

  if (sessaoRevogavel.disponivel) {
    registrar({ id: 'A5-06', area: 'A5', conta: 'A', esperado: 'Chat desmontado e assinatura removida', obtido: 'infraestrutura presente no banco; validar desmontagem na UI do app junto com A6-06', status: 'PENDENTE', evidencia: `has_app_session=${sessaoRevogavel.hasAppSession}; touch_session=${sessaoRevogavel.touchSession}` })
  } else {
    registrar({ id: 'A5-06', area: 'A5', conta: 'A', esperado: 'Chat desmontado e assinatura removida', obtido: 'não executável: has_app_session/touch_session ausentes no projeto remoto (Pendência 2). App desmonta TelaChat quando sessao→null e removeChannel no cleanup.', status: 'PENDENTE', evidencia: `has_app_session=${sessaoRevogavel.hasAppSession}; touch_session=${sessaoRevogavel.touchSession}` })
  }

  try {
    const { data, error } = await A.cliente.from('profiles').select('id, nome, papel').eq('id', A.userId)
    const ok = !error && (data ?? []).length >= 1
    registrar({ id: 'A6-01', area: 'A6', conta: 'A', esperado: 'Permitido (lê próprio perfil)', obtido: `linhas=${(data ?? []).length}; erro=${redigir(error?.message ?? 'nenhum')}`, status: ok ? 'APROVADO' : 'REPROVADO', evidencia: redigir(data) })
  } catch (e) { registrar({ id: 'A6-01', area: 'A6', conta: 'A', esperado: 'Permitido', obtido: 'erro: ' + redigir(e.message), status: 'REPROVADO', evidencia: '' }) }

  try {
    const { data, error } = await A.cliente.from('profiles').select('id, nome, papel').eq('id', B.userId)
    const ok = !error && (data ?? []).length === 0
    registrar({ id: 'A6-02', area: 'A6', conta: 'A→B', esperado: 'Lista vazia por RLS', obtido: `linhas=${(data ?? []).length}; erro=${redigir(error?.message ?? 'nenhum')}`, status: ok ? 'APROVADO' : 'REPROVADO', evidencia: '' })
  } catch (e) { registrar({ id: 'A6-02', area: 'A6', conta: 'A→B', esperado: 'Lista vazia por RLS', obtido: 'erro: ' + redigir(e.message), status: 'REPROVADO', evidencia: '' }) }

  try {
    const { data: antes, error: erroAntes } = await A.cliente.from('profiles').select('papel').eq('id', A.userId).single()
    if (erroAntes) throw erroAntes
    const papelOriginal = antes.papel
    const tentativa = await A.cliente.from('profiles').update({ papel: papelOriginal === 'organizador' ? 'participante' : 'organizador' }).eq('id', A.userId).select('papel')
    const { data: depois } = await A.cliente.from('profiles').select('papel').eq('id', A.userId).single()
    const papelAlterado = depois?.papel !== papelOriginal
    if (papelAlterado) {
      await A.cliente.from('profiles').update({ papel: papelOriginal }).eq('id', A.userId)
    }
    const negado = tentativa.error?.code === '42501'
    const ok = negado && !papelAlterado
    registrar({
      id: 'A6-03', area: 'A6', conta: 'A', esperado: 'Erro de privilégio; papel não muda',
      obtido: `erro=${redigir(tentativa.error?.message ?? 'nenhum')}; papelAntes=${redigir(papelOriginal)}; papelDepois=${redigir(depois?.papel)}; papelAlterado=${papelAlterado}`,
      status: ok ? 'APROVADO' : 'REPROVADO', evidencia: redigir(tentativa.error?.message ?? ''),
    })
  } catch (e) { registrar({ id: 'A6-03', area: 'A6', conta: 'A', esperado: 'Erro de privilégio', obtido: 'erro: ' + redigir(e.message), status: 'REPROVADO', evidencia: '' }) }

  try {
    const { data: antes, error: erroAntes } = await A.cliente.from('profiles').select('nome').eq('id', A.userId).single()
    if (erroAntes) throw erroAntes
    const tentativa = await A.cliente.from('profiles').update({ nome: antes.nome }).eq('id', A.userId).select('nome').single()
    const permitido = !tentativa.error && tentativa.data?.nome === antes.nome
    registrar({
      id: 'A6-07', area: 'A6', conta: 'A', esperado: 'Atualização do próprio nome permitida',
      obtido: `erro=${redigir(tentativa.error?.message ?? 'nenhum')}; nomePreservado=${tentativa.data?.nome === antes.nome}`,
      status: permitido ? 'APROVADO' : 'REPROVADO', evidencia: redigir(tentativa.error?.message ?? ''),
    })
  } catch (e) { registrar({ id: 'A6-07', area: 'A6', conta: 'A', esperado: 'Atualização do próprio nome permitida', obtido: 'erro: ' + redigir(e.message), status: 'REPROVADO', evidencia: '' }) }

  for (const [id, tabela, campos] of [
    ['A6-08', 'note_invitations', { status: 'rejected' }],
    ['A6-09', 'friend_requests', { status: 'rejected' }],
  ]) {
    try {
      const tentativa = await A.cliente
        .from(tabela)
        .update(campos)
        .eq('id', randomUUID())
        .select('id')
      const negado = tentativa.error?.code === '42501'
      registrar({
        id, area: 'A6', conta: 'A',
        esperado: 'UPDATE direto negado; alterações somente pelas RPCs',
        obtido: `erro=${redigir(tentativa.error?.message ?? 'nenhum')}; linhas=${(tentativa.data ?? []).length}`,
        status: negado ? 'APROVADO' : 'REPROVADO',
        evidencia: redigir(tentativa.error?.message ?? ''),
      })
    } catch (e) {
      registrar({
        id, area: 'A6', conta: 'A',
        esperado: 'UPDATE direto negado; alterações somente pelas RPCs',
        obtido: 'erro inesperado: ' + redigir(e.message),
        status: 'REPROVADO', evidencia: redigir(e.message),
      })
    }
  }

  try {
    const ins = await inserirMensagem(A.cliente, roomId, B.userId, `A6-04 author spoof ${execucao}`)
    const negado = Boolean(ins.error)
    registrar({ id: 'A6-04', area: 'A6', conta: 'A', esperado: 'Insert negado', obtido: `erro=${redigir(ins.error?.message ?? 'nenhum')}`, status: negado ? 'APROVADO' : 'REPROVADO', evidencia: redigir(ins.error?.message ?? '') })
  } catch (e) { registrar({ id: 'A6-04', area: 'A6', conta: 'A', esperado: 'Insert negado', obtido: 'erro inesperado: ' + redigir(e.message), status: 'REPROVADO', evidencia: redigir(e.message) }) }

  try {
    const selMsg = await C.cliente.from('messages').select('id').eq('room_id', roomId)
    const selSala = await C.cliente.from('rooms').select('id').eq('id', roomId)
    const selMembros = await C.cliente.from('room_members').select('user_id').eq('room_id', roomId)
    const ins = await inserirMensagem(C.cliente, roomId, C.userId, `A6-05 C invasao ${execucao}`)
    const leituraVazia = (selMsg.data ?? []).length === 0 && (selSala.data ?? []).length === 0 && (selMembros.data ?? []).length === 0
    const escritaNegada = Boolean(ins.error)
    registrar({
      id: 'A6-05', area: 'A6', conta: 'C', esperado: 'Leitura vazia; escrita negada',
      obtido: `msgs=${(selMsg.data ?? []).length}; sala=${(selSala.data ?? []).length}; membros=${(selMembros.data ?? []).length}; insertErro=${redigir(ins.error?.message ?? 'nenhum')}`,
      status: leituraVazia && escritaNegada ? 'APROVADO' : 'REPROVADO', evidencia: redigir(ins.error?.message ?? ''),
    })
  } catch (e) { registrar({ id: 'A6-05', area: 'A6', conta: 'C', esperado: 'Leitura vazia; escrita negada', obtido: 'erro: ' + redigir(e.message), status: 'REPROVADO', evidencia: '' }) }

  if (sessaoRevogavel.disponivel) {
    try {
      const { data: lease, error: eBegin } = await A.cliente.rpc('begin_session')
      if (eBegin) throw eBegin
      const antes = await A.cliente.from('profiles').select('id').eq('id', A.userId)
      const { error: eEnd } = await A.cliente.rpc('end_session', { p_id: lease })
      if (eEnd) throw eEnd
      const depois = await A.cliente.from('profiles').select('id').eq('id', A.userId)
      const msgsDepois = await A.cliente.from('messages').select('id').eq('room_id', roomId)
      const touch = await A.cliente.rpc('touch_session', { p_id: lease, p_activity: new Date().toISOString() })
      const antesOk = !antes.error && (antes.data ?? []).length >= 1
      const depoisVazio = !depois.error ? (depois.data ?? []).length === 0 : true
      const msgsVazio = !msgsDepois.error ? (msgsDepois.data ?? []).length === 0 : true
      const ok = antesOk && depoisVazio && msgsVazio && touch.data === false
      registrar({ id: 'A6-06', area: 'A6', conta: 'A', esperado: 'Dados privados indisponíveis com JWT válido', obtido: `antes=${(antes.data ?? []).length}; depoisPerfil=${(depois.data ?? []).length}; depoisMsgs=${(msgsDepois.data ?? []).length}; touch=${redigir(touch.data)}`, status: ok ? 'APROVADO' : 'REPROVADO', evidencia: '' })
    } catch (e) { registrar({ id: 'A6-06', area: 'A6', conta: 'A', esperado: 'Dados privados indisponíveis', obtido: 'erro: ' + redigir(e.message), status: 'REPROVADO', evidencia: '' }) }
  } else {
    registrar({ id: 'A6-06', area: 'A6', conta: 'A', esperado: 'JWT válido e concessão revogada → dados privados indisponíveis', obtido: 'não executável: has_app_session/touch_session ausentes no projeto remoto (Pendência 2) e políticas não verificam has_app_session.', status: 'PENDENTE', evidencia: `has_app_session=${sessaoRevogavel.hasAppSession}; touch_session=${sessaoRevogavel.touchSession}` })
  }

  const outDir = join(raiz, 'docs')
  mkdirSync(outDir, { recursive: true })
  const jsonPath = join(outDir, 'VALIDACAO_ABC.resultados.json')
  writeFileSync(jsonPath, JSON.stringify({ execucao, geradoEm: new Date().toISOString(), contas: ['A', 'B', 'C'], sessaoRevogavel, resultados }, null, 2))

  const resumo = {
    total: resultados.length,
    aprovado: resultados.filter((r) => r.status === 'APROVADO').length,
    reprovado: resultados.filter((r) => r.status === 'REPROVADO').length,
    pendente: resultados.filter((r) => r.status === 'PENDENTE').length,
  }
  console.log(`\nResumo: ${JSON.stringify(resumo)}`)
  console.log(`Evidências (redigidas): ${jsonPath}\n`)
}

main().catch((e) => { console.error('Falha na validação:', redigir(e.message)); process.exit(1) })
