import { useEffect, useRef, useState } from 'react'
import { AppState, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useAudioPlayer } from 'expo-audio'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { Mensagem } from '../../lib/supabase'
import { supabase } from '../../lib/supabase'
import { useSession } from '../../session/SessionProvider'

export default function ChatScreen() {
  const { roomId, amigo } = useLocalSearchParams<{ roomId: string; amigo?: string }>()
  const { session, touch } = useSession()
  const [mensagens, setMensagens] = useState<Mensagem[]>([])
  const [texto, setTexto] = useState('')
  const [status, setStatus] = useState('Conectando...')
  const [enviando, setEnviando] = useState(false)
  const lista = useRef<FlatList<Mensagem>>(null)
  const player = useAudioPlayer(require('../../../assets/message.wav'))

  useEffect(() => {
    let ativo = true
    let revisao = 0
    const cliente = supabase
    setMensagens([])

    const mesclar = (novas: Mensagem[]) => setMensagens((atuais) => {
      const mapa = new Map(atuais.map((mensagem) => [mensagem.id, mensagem]))
      novas.forEach((mensagem) => mapa.set(mensagem.id, mensagem))
      return [...mapa.values()].sort((a, b) => a.created_at.localeCompare(b.created_at))
    })

    async function recuperar() {
      if (!cliente) {
        setStatus('Supabase não configurado.')
        return
      }

      const revisaoAtual = ++revisao
      setStatus('Recuperando mensagens...')
      try {
        const { data, error } = await cliente
          .from('messages')
          .select('id, room_id, author_id, body, created_at')
          .eq('room_id', roomId)
          .order('created_at', { ascending: false })
          .limit(100)
        if (!ativo || revisaoAtual !== revisao) return
        if (error) throw new Error(error.message)
        mesclar(data)
        setStatus('Conectado')
      } catch (error) {
        if (ativo && revisaoAtual === revisao) {
          setStatus(`Falha ao recuperar mensagens: ${error instanceof Error ? error.message : 'erro de rede'}`)
        }
      }
    }

    void recuperar()
    if (!cliente) return () => { ativo = false }

    const canal = cliente
      .channel(`chat-${roomId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `room_id=eq.${roomId}`,
      }, (evento) => {
        if (ativo) mesclar([evento.new as Mensagem])
      })
      .subscribe((estado) => {
        if (!ativo) return
        if (estado === 'SUBSCRIBED') void recuperar()
        else if (estado === 'CHANNEL_ERROR' || estado === 'TIMED_OUT') setStatus('Reconectando...')
      })

    const appState = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') void recuperar()
    })

    return () => {
      ativo = false
      ++revisao
      appState.remove()
      void cliente.removeChannel(canal)
    }
  }, [roomId])

  useEffect(() => {
    if (mensagens.length > 0) {
      requestAnimationFrame(() => lista.current?.scrollToEnd({ animated: true }))
    }
  }, [mensagens])

  async function enviar() {
    touch()
    const corpo = texto.trim()
    if (!supabase || !session?.user.id || !corpo || enviando) return

    setEnviando(true)
    setStatus('Enviando mensagem...')
    try {
      const { data, error } = await supabase
        .from('messages')
        .insert({ room_id: roomId, author_id: session.user.id, body: corpo })
        .select('id')
        .single()
      if (error) throw error

      setTexto('')
      player.seekTo(0)
      player.play()
      const { data: resultadoPush, error: erroPush } = await supabase.functions.invoke('notificar', {
        body: { messageId: data.id },
      })
      const falhasPush = dataPushFalhas(resultadoPush)
      setStatus(erroPush
        ? `Mensagem salva; notificação não enviada: ${erroPush.message}`
        : falhasPush > 0
          ? `Mensagem salva; ${falhasPush} dispositivo(s) não receberam a notificação.`
          : 'Mensagem salva; notificação solicitada.')
    } catch (error) {
      setStatus(`Falha ao enviar: ${error instanceof Error ? error.message : 'erro de rede'}`)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView style={styles.teclado} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.cabecalho}>
          <Pressable accessibilityRole="button" accessibilityLabel="Voltar às conversas" onPress={() => router.back()} style={styles.botaoVoltar}>
            <Text style={styles.setaVoltar}>←</Text>
          </Pressable>
          <View style={styles.tituloConversa}>
            <Text style={styles.nomeAmigo}>{amigo || 'Conversa'}</Text>
            <Text accessibilityLiveRegion="polite" style={styles.status}>{status}</Text>
          </View>
        </View>

        <FlatList
          ref={lista}
          style={styles.lista}
          contentContainerStyle={styles.conteudoLista}
          data={mensagens}
          keyExtractor={(mensagem) => mensagem.id}
          keyboardShouldPersistTaps="handled"
          onScrollBeginDrag={touch}
          renderItem={({ item }) => {
            const propria = item.author_id === session?.user.id
            return (
              <View style={[styles.balao, propria ? styles.balaoProprio : styles.balaoRecebido]}>
                <Text style={propria ? styles.textoProprio : styles.textoRecebido}>
                  {propria ? 'Você' : amigo || 'Amigo'}: {item.body}
                </Text>
              </View>
            )
          }}
        />

        <View style={styles.compositor}>
          <TextInput
            accessibilityLabel="Mensagem"
            value={texto}
            onChangeText={(valor) => { touch(); setTexto(valor) }}
            onSubmitEditing={() => void enviar()}
            maxLength={1000}
            multiline
            placeholder="Digite uma mensagem"
            placeholderTextColor="#77746d"
            style={styles.campo}
          />
          <Pressable
            accessibilityRole="button"
            disabled={enviando || !texto.trim()}
            onPress={() => void enviar()}
            style={({ pressed }) => [
              styles.botaoEnviar,
              (enviando || !texto.trim()) && styles.desabilitado,
              pressed && styles.pressionado,
            ]}
          >
            <Text style={styles.textoEnviar}>{enviando ? '...' : 'Enviar'}</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

function dataPushFalhas(resultado: unknown) {
  if (typeof resultado !== 'object' || resultado === null || !('failed' in resultado)) return 0
  return typeof resultado.failed === 'number' ? resultado.failed : 0
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1d1d1b' },
  teclado: { flex: 1 },
  cabecalho: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#3b3a36' },
  botaoVoltar: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  setaVoltar: { color: '#c8bda9', fontSize: 18 },
  tituloConversa: { flex: 1 },
  nomeAmigo: { color: '#eee9df', fontWeight: '600' },
  status: { color: '#9b978e', fontSize: 12 },
  lista: { flex: 1 },
  conteudoLista: { gap: 12, padding: 16 },
  balao: { maxWidth: '85%', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  balaoProprio: { alignSelf: 'flex-end', backgroundColor: '#c8bda9' },
  balaoRecebido: { alignSelf: 'flex-start', backgroundColor: '#292825' },
  textoProprio: { color: '#292825' },
  textoRecebido: { color: '#eee9df' },
  compositor: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 12, borderTopWidth: 1, borderTopColor: '#3b3a36' },
  campo: { maxHeight: 112, minHeight: 44, flex: 1, paddingHorizontal: 16, paddingVertical: 12, borderWidth: 1, borderColor: '#4a4842', borderRadius: 12, backgroundColor: '#292825', color: '#eee9df' },
  botaoEnviar: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, backgroundColor: '#c8bda9' },
  desabilitado: { opacity: 0.5 },
  pressionado: { opacity: 0.8 },
  textoEnviar: { color: '#292825', fontWeight: '600' },
})
