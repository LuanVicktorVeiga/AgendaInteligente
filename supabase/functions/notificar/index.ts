import { createClient } from 'npm:@supabase/supabase-js@2'

const supabaseUrl = Deno.env.get('SUPABASE_URL')
const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
  throw new Error('Configure SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY na Edge Function.')
}

const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
})

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type Mensagem = {
  id: string
  room_id: string
  author_id: string
  created_at: string
}

type TicketExpo = {
  status?: string
  details?: { error?: string }
}

function respostaJson(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (requisicao) => {
  if (requisicao.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (requisicao.method !== 'POST') {
    return respostaJson({ error: 'Método inválido.' }, 405)
  }

  const authorization = requisicao.headers.get('Authorization')
  if (!authorization) return respostaJson({ error: 'Não autenticado.' }, 401)

  const cliente = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const { data: { user }, error: erroAuth } = await cliente.auth.getUser()
  if (erroAuth || !user) return respostaJson({ error: 'Não autenticado.' }, 401)

  let corpo: { messageId?: unknown }
  try {
    corpo = await requisicao.json()
  } catch {
    return respostaJson({ error: 'Corpo JSON inválido.' }, 400)
  }
  if (typeof corpo.messageId !== 'string' || !corpo.messageId.trim()) {
    return respostaJson({ error: 'Identificador de mensagem inválido.' }, 400)
  }

  const { data: mensagem, error: erroMensagem } = await cliente
    .from('messages')
    .select('id, room_id, author_id, created_at')
    .eq('id', corpo.messageId)
    .maybeSingle<Mensagem>()
  if (erroMensagem || !mensagem || mensagem.author_id !== user.id) {
    return respostaJson({ error: 'Mensagem não encontrada ou acesso negado.' }, 403)
  }

  const idade = Date.now() - Date.parse(mensagem.created_at)
  if (!Number.isFinite(idade) || idade < -10_000 || idade > 60_000) {
    return respostaJson({ error: 'Evento antigo ou data inválida.' }, 400)
  }

  const { data: membros, error: erroMembros } = await admin
    .from('room_members')
    .select('user_id')
    .eq('room_id', mensagem.room_id)
    .neq('user_id', user.id)
  if (erroMembros) {
    console.error('Falha ao consultar membros da sala:', erroMembros.message)
    return respostaJson({ error: 'Não foi possível consultar os destinatários.' }, 500)
  }

  const destinatarios = [...new Set((membros ?? []).map((membro) => membro.user_id))]
  if (destinatarios.length === 0) return respostaJson({ sent: 0, failed: 0 })

  const { data: registros, error: erroTokens } = await admin
    .from('push_tokens')
    .select('token')
    .in('user_id', destinatarios)
  if (erroTokens) {
    console.error('Falha ao consultar tokens push:', erroTokens.message)
    return respostaJson({ error: 'Não foi possível consultar dispositivos.' }, 500)
  }

  const tokens = (registros ?? []).map((registro) => registro.token)
  if (tokens.length === 0) return respostaJson({ sent: 0, failed: 0 })

  let enviados = 0
  let falhas = 0
  const tokensInvalidos: string[] = []

  try {
    for (let inicio = 0; inicio < tokens.length; inicio += 100) {
      const lote = tokens.slice(inicio, inicio + 100)
      const notificacoes = lote.map((token) => ({
        to: token,
        title: 'Nova mensagem',
        body: 'Há uma nova mensagem em uma das suas conversas.',
        sound: 'default',
        channelId: 'mensagens',
        data: { type: 'message', roomId: mensagem.room_id },
      }))
      const resposta = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(notificacoes),
      })
      if (!resposta.ok) throw new Error(`Expo Push respondeu ${resposta.status}.`)

      const resultado = await resposta.json() as { data?: TicketExpo[] }
      const tickets = resultado.data ?? []
      tickets.forEach((ticket, indice) => {
        if (ticket.status === 'ok') enviados += 1
        else {
          falhas += 1
          if (ticket.details?.error === 'DeviceNotRegistered' && lote[indice]) {
            tokensInvalidos.push(lote[indice])
          }
        }
      })
    }
  } catch (error) {
    console.error('Falha no envio de notificações:', error instanceof Error ? error.message : 'erro desconhecido')
    return respostaJson({ error: 'O provedor de notificações não concluiu o envio.' }, 502)
  }

  if (tokensInvalidos.length > 0) {
    const { error } = await admin.from('push_tokens').delete().in('token', tokensInvalidos)
    if (error) console.error('Falha ao limpar tokens inválidos:', error.message)
  }

  return respostaJson({ sent: enviados, failed: falhas })
})
