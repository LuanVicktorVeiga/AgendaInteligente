# Agenda Inteligente

O Agenda Inteligente é uma plataforma para organizar anotações e listas, compartilhar informações com outras pessoas e manter conversas em um só lugar. Nas notas, também é possível consultar a previsão do tempo para um local e uma data escolhidos.

## Proposta

A aplicação reúne ferramentas do cotidiano em uma experiência simples: registrar ideias e tarefas, colaborar em notas compartilhadas, conversar com colaboradores e consultar o clima sem sair da nota.

## Funcionalidades

### Notas e listas

- Criar, editar e excluir notas de texto e listas de tarefas.
- Marcar itens da lista como concluídos, editar sua descrição, reordená-los e removê-los.
- Pesquisar notas, fixar as mais importantes e alternar entre visualização em grade ou lista.
- Salvar as notas na conta do usuário.

### Notas compartilhadas

- Compartilhar uma nota com uma pessoa cadastrada pelo endereço de e-mail.
- Consultar e responder a convites recebidos.
- Acessar notas compartilhadas na lista de notas.

### Chat

- Enviar e responder a solicitações de amizade.
- Conversar com amigos em salas individuais.
- Receber mensagens em tempo real e consultar o histórico da conversa.

### Consulta de clima nas notas

- Abrir a consulta de clima pelo editor da nota.
- Informar local, data e horário da consulta.
- Ver a previsão em um quadro flutuante, com local, data, horário, temperaturas máxima e mínima e um ícone para a condição do tempo.
- Associar a consulta à nota aberta.
- Consultar geolocalização e previsão usando os serviços da Open-Meteo.

## Tecnologias

### Aplicação web

- **React** e **TypeScript** para a interface.
- **Vite** para desenvolvimento e build.
- **Tailwind CSS** para estilos e layout responsivo.
- **Supabase** para autenticação, banco de dados PostgreSQL, políticas de acesso, funções RPC e comunicação em tempo real.
- **Open-Meteo** para geocodificação e dados de previsão do tempo.

### Cliente móvel

O repositório também contém um cliente móvel desenvolvido com **Expo**, **React Native** e **Expo Router**, integrado ao Supabase. (proposta não concluida 100%)

