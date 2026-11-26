import { useState } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useSession } from '../session/SessionProvider'

export default function LoginScreen() {
  const { entrar, erroInicial } = useSession()
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [entrando, setEntrando] = useState(false)

  async function enviar() {
    setErro(null)
    setEntrando(true)
    try {
      await entrar(email.trim(), senha)
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Não foi possível entrar.')
    } finally {
      setEntrando(false)
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.conteudo}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.cartao}>
          <Text style={styles.marca}>
            Agenda Inteligente
          </Text>
          <Text style={styles.titulo}>Entrar</Text>
          <Text style={styles.descricao}>
            Use a mesma conta da aplicação web.
          </Text>

          {(erroInicial || erro) && (
            <Text accessibilityRole="alert" style={styles.erro}>
              {erro ?? erroInicial}
            </Text>
          )}

          <TextInput
            accessibilityLabel="E-mail"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
            placeholder="E-mail"
            placeholderTextColor="#77746d"
            style={styles.campo}
          />
          <TextInput
            accessibilityLabel="Senha"
            autoComplete="password"
            secureTextEntry
            value={senha}
            onChangeText={setSenha}
            onSubmitEditing={() => void enviar()}
            placeholder="Senha"
            placeholderTextColor="#77746d"
            style={[styles.campo, styles.campoSenha]}
          />
          <Pressable
            accessibilityRole="button"
            disabled={entrando || !email.trim() || !senha}
            onPress={() => void enviar()}
            style={({ pressed }) => [
              styles.botao,
              (entrando || !email.trim() || !senha) && styles.desabilitado,
              pressed && styles.pressionado,
            ]}
          >
            {entrando
              ? <ActivityIndicator color="#292825" />
              : <Text style={styles.textoBotao}>Entrar</Text>}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1d1d1b' },
  conteudo: { flex: 1, justifyContent: 'center', paddingHorizontal: 24 },
  cartao: {
    padding: 24,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#3b3a36',
    backgroundColor: '#292825',
  },
  marca: {
    color: '#c8bda9',
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  titulo: { marginTop: 16, color: '#eee9df', fontSize: 30, fontWeight: '600' },
  descricao: { marginTop: 8, color: '#aaa59c', fontSize: 14 },
  erro: {
    marginTop: 20,
    padding: 12,
    overflow: 'hidden',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#744d48',
    backgroundColor: '#382725',
    color: '#e2a99d',
    fontSize: 14,
  },
  campo: {
    marginTop: 24,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#4a4842',
    backgroundColor: '#1d1d1b',
    color: '#eee9df',
  },
  campoSenha: { marginTop: 12 },
  botao: {
    minHeight: 48,
    marginTop: 20,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#c8bda9',
  },
  desabilitado: { opacity: 0.5 },
  pressionado: { opacity: 0.8 },
  textoBotao: { color: '#292825', fontWeight: '600' },
})
