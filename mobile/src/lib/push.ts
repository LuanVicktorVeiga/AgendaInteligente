import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import * as Device from 'expo-device'
import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'
import { supabase } from './supabase'

const CHAVE_TOKEN_PUSH = 'agenda-inteligente:expo-push-token'

export async function registrarTokenPush(usuarioId: string) {
  if (!supabase) throw new Error('Supabase não configurado.')
  if (!Device.isDevice) throw new Error('O registro de push precisa de um dispositivo físico.')

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('mensagens', {
      name: 'Mensagens',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      sound: 'default',
    })
  }

  const permissaoAtual = await Notifications.getPermissionsAsync()
  let status = permissaoAtual.status
  if (status !== 'granted') {
    const permissaoSolicitada = await Notifications.requestPermissionsAsync()
    status = permissaoSolicitada.status
  }
  if (status !== 'granted') throw new Error('Permissão para notificações não concedida.')

  const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId
  if (!projectId) {
    throw new Error('Configure o projectId do Expo EAS em mobile/app.json antes de registrar push.')
  }

  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data
  const { error } = await supabase
    .from('push_tokens')
    .upsert({ token, user_id: usuarioId }, { onConflict: 'token' })
  if (error) throw new Error(`Não foi possível registrar o dispositivo: ${error.message}`)

  await AsyncStorage.setItem(CHAVE_TOKEN_PUSH, token)
  return token
}

export async function removerTokenPush(usuarioId: string) {
  if (!supabase) throw new Error('Supabase não configurado.')
  const token = await AsyncStorage.getItem(CHAVE_TOKEN_PUSH)
  if (!token) return

  const { error } = await supabase
    .from('push_tokens')
    .delete()
    .eq('token', token)
    .eq('user_id', usuarioId)
  if (error) throw new Error(`Não foi possível remover o dispositivo: ${error.message}`)

  await AsyncStorage.removeItem(CHAVE_TOKEN_PUSH)
}
