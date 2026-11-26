import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { Amigo } from '../lib/supabase'
import { registrarTokenPush } from '../lib/push'
import { supabase } from '../lib/supabase'
import { useSession } from '../session/SessionProvider'

export default function InicioScreen() {
  const { session, sair } = useSession()
  const [amigos, setAmigos] = useState<Amigo[]>([])
  const [carregando, setCarregando] = useState(true)
  const [registrandoPush, setRegistrandoPush] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [statusPush, setStatusPush] = useState<string | null>(null)

  const carregarAmigos = useCallback(async () => {
    if (!supabase) {
      setErro('Supabase não configurado.')
      setCarregando(false)
      return
    }
    setCarregando(true)
    setErro(null)
    try {
      const { data, error } = await supabase.rpc('listar_amigos')
      if (error) throw new Error(error.message)
      setAmigos(data)
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Não foi possível carregar as conversas.')
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    void carregarAmigos()
  }, [carregarAmigos])

  async function ativarPush() {
    if (!session?.user.id) return
    setRegistrandoPush(true)
    setStatusPush(null)
    try {
      await registrarTokenPush(session.user.id)
      setStatusPush('Este dispositivo está registrado para receber notificações.')
    } catch (error) {
      setStatusPush(error instanceof Error ? error.message : 'Não foi possível registrar push.')
    } finally {
      setRegistrandoPush(false)
    }
  }

  async function encerrarSessao() {
    try {
      const aviso = await sair()
      if (aviso) Alert.alert('Sessão encerrada', aviso)
    } catch (error) {
      Alert.alert('Falha ao sair', error instanceof Error ? error.message : 'Não foi possível encerrar a sessão.')
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.conteudo}>
        <View style={styles.cabecalho}>
          <View style={styles.titulos}>
            <Text style={styles.marca}>
              Agenda Inteligente
            </Text>
            <Text style={styles.titulo}>Conversas</Text>
            <Text style={styles.email}>{session?.user.email}</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => void encerrarSessao()} style={styles.botaoSair}>
            <Text style={styles.textoSair}>Sair</Text>
          </Pressable>
        </View>

        <View style={styles.cartao}>
          <Text style={styles.tituloCartao}>Notificações neste dispositivo</Text>
          <Text style={styles.descricao}>
            O push funciona em um build de desenvolvimento instalado em dispositivo compatível.
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={registrandoPush}
            onPress={() => void ativarPush()}
            style={({ pressed }) => [
              styles.botaoPrimario,
              registrandoPush && styles.desabilitado,
              pressed && styles.pressionado,
            ]}
          >
            {registrandoPush
              ? <ActivityIndicator color="#292825" />
              : <Text style={styles.textoBotao}>Registrar dispositivo</Text>}
          </Pressable>
          {statusPush && <Text accessibilityLiveRegion="polite" style={styles.statusPush}>{statusPush}</Text>}
        </View>

        <View style={styles.cartao}>
          <View style={styles.linhaTitulo}>
            <Text style={styles.tituloCartao}>Amigos</Text>
            <Pressable accessibilityRole="button" onPress={() => void carregarAmigos()}>
              <Text style={styles.link}>Atualizar</Text>
            </Pressable>
          </View>

          {carregando ? (
            <ActivityIndicator style={styles.carregando} color="#c8bda9" />
          ) : erro ? (
            <Text accessibilityRole="alert" style={styles.erro}>{erro}</Text>
          ) : amigos.length === 0 ? (
            <Text style={styles.descricaoLista}>Nenhuma amizade aceita ainda.</Text>
          ) : (
            <View style={styles.lista}>
              {amigos.map((amigo) => (
                <Pressable
                  accessibilityRole="button"
                  key={amigo.friend_id}
                  onPress={() => router.push({
                    pathname: '/chat/[roomId]',
                    params: { roomId: amigo.room_id, amigo: amigo.email },
                  })}
                  style={({ pressed }) => [styles.itemAmigo, pressed && styles.pressionado]}
                >
                  <Text style={styles.textoAmigo}>{amigo.email}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1d1d1b' },
  conteudo: { width: '100%', maxWidth: 672, alignSelf: 'center', gap: 20, padding: 20 },
  cabecalho: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 },
  titulos: { flex: 1 },
  marca: { color: '#c8bda9', fontSize: 12, fontWeight: '600', letterSpacing: 2, textTransform: 'uppercase' },
  titulo: { marginTop: 8, color: '#eee9df', fontSize: 24, fontWeight: '600' },
  email: { marginTop: 4, color: '#aaa59c', fontSize: 14 },
  botaoSair: { paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: '#744d48', borderRadius: 8 },
  textoSair: { color: '#d89a8d', fontSize: 14, fontWeight: '600' },
  cartao: { padding: 16, borderWidth: 1, borderColor: '#3b3a36', borderRadius: 12, backgroundColor: '#292825' },
  tituloCartao: { color: '#eee9df', fontWeight: '600' },
  descricao: { marginTop: 4, color: '#aaa59c', fontSize: 14 },
  botaoPrimario: { minHeight: 44, marginTop: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8, backgroundColor: '#c8bda9' },
  desabilitado: { opacity: 0.5 },
  pressionado: { opacity: 0.8 },
  textoBotao: { color: '#292825', fontWeight: '600' },
  statusPush: { marginTop: 12, color: '#c8bda9', fontSize: 14 },
  linhaTitulo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  link: { color: '#c8bda9', fontSize: 14 },
  carregando: { marginTop: 20 },
  erro: { marginTop: 16, color: '#e2a99d', fontSize: 14 },
  descricaoLista: { marginTop: 16, color: '#aaa59c', fontSize: 14 },
  lista: { marginTop: 12, gap: 8 },
  itemAmigo: { paddingHorizontal: 16, paddingVertical: 12, borderWidth: 1, borderColor: '#4a4842', borderRadius: 8 },
  textoAmigo: { color: '#eee9df' },
})
