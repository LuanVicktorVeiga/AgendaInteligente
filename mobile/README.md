# Agenda Inteligente Mobile

Cliente Android/iOS em Expo, separado da aplicação web. Ele usa as mesmas contas, amigos e salas do Supabase.

## Configuração local

1. Copie `.env.sample` para `.env` e preencha `EXPO_PUBLIC_SUPABASE_URL` e `EXPO_PUBLIC_SUPABASE_ANON_KEY` com os valores públicos do projeto Supabase. Nunca coloque a `service_role` neste arquivo.
2. No diretório `mobile`, execute `npm install` e `npx expo start`.
3. Crie ou associe um projeto Expo com `npx eas-cli@latest init`. O `projectId` precisa ficar em `extra.eas.projectId` na configuração do app.
4. Configure as credenciais de push do Android/iOS no Expo EAS.
5. Push remoto requer um development build; no Android, o Expo Go não recebe push remoto desde SDK 53. Para gerar o build Android: `npx eas-cli@latest build --profile development --platform android`.

## Supabase

- Execute somente o bloco `Tabela de tokens para notificações push da aplicação móvel` no final de `../supabase/migracao_colaboracao.sql` pelo SQL Editor. Ele cria `push_tokens` com RLS para que cada usuário gerencie apenas os próprios dispositivos.
- Faça login na Supabase CLI, vincule o projeto e publique a Edge Function: `supabase functions deploy notificar`.
- A função usa `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` no ambiente do servidor. A chave `service_role` nunca deve ser copiada para o app.
- O chat envia a mensagem primeiro e chama a função depois. Uma falha no push não desfaz a mensagem persistida.

## Escopo desta etapa

O cliente móvel permite entrar com uma conta existente, registrar o dispositivo para push, abrir conversas aceitas e enviar/receber mensagens com som local. O ciclo de sessão revogável e os testes A/B/C serão tratados nas etapas seguintes da lista de pendências.
