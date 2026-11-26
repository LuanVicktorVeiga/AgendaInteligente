import { useEffect, useRef } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { Redirect, router, Stack, useSegments } from 'expo-router'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import * as Notifications from 'expo-notifications'
import { SessionProvider, useSession } from '../session/SessionProvider'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

function AbrirConversaDaNotificacao() {
  const { session } = useSession()
  const ultimaResposta = useRef<string | null>(null)

  useEffect(() => {
    if (!session) return

    function abrirConversa(resposta: Notifications.NotificationResponse) {
      const identificador = resposta.notification.request.identifier
      if (ultimaResposta.current === identificador) return
      ultimaResposta.current = identificador

      const roomId = resposta.notification.request.content.data?.roomId
      if (typeof roomId === 'string') {
        router.push({ pathname: '/chat/[roomId]', params: { roomId } })
      }
    }

    const inicial = Notifications.getLastNotificationResponse()
    if (inicial) abrirConversa(inicial)
    const subscription = Notifications.addNotificationResponseReceivedListener(abrirConversa)
    return () => subscription.remove()
  }, [session])

  return null
}

function NavegacaoProtegida() {
  const { session, loading } = useSession()
  const segmentos = useSegments()
  const rotaDeLogin = segmentos[0] === 'login'

  if (loading) {
    return (
      <View style={styles.carregando}>
        <ActivityIndicator color={styles.texto.color as string} />
        <Text style={styles.texto}>Verificando sessão...</Text>
      </View>
    )
  }

  if (!session && !rotaDeLogin) {
    return <><AbrirConversaDaNotificacao /><Redirect href="/login" /></>
  }
  if (session && rotaDeLogin) return <Redirect href="/" />

  return (
    <>
      <AbrirConversaDaNotificacao />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#1d1d1b' } }} />
    </>
  )
}

export default function RootLayout() {
  return (
    <SessionProvider>
      <SafeAreaProvider>
        <NavegacaoProtegida />
      </SafeAreaProvider>
    </SessionProvider>
  )
}

const styles = StyleSheet.create({
  carregando: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1d1d1b',
  },
  texto: {
    marginTop: 12,
    color: '#c8bda9',
  },
})
