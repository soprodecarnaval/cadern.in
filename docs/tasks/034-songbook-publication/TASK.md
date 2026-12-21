---
title: Publicar caderninhos com PDFs por instrumento
status: in-progress
type: feature
milestone: collab-flow
---

# 034 — Publicar caderninhos com PDFs por instrumento

## Objetivo e requisitos

Atualizar a [publicação do fluxo colaborativo](../../milestones/collab-flow/PLAN.md#44-publishing).
O dono confirma a publicação da versão atual em **Gerenciar**. O modal
mostra a geração e o envio de cada PDF, depois os links do leitor e dos
PDFs. Usar as capas, partes e configurações de impressão salvas.

O leitor baixa o arquivo publicado, sem gerá-lo novamente. Manter a geração
local para prévias e caderninhos antigos sem arquivos publicados. Salvar v2
mantém v1 pública até o dono publicar v2 ou despublicar explicitamente.
O cabeçalho compacto mostra `v2`, `Versão publicada: v1`, `Prévia da v2`,
`Publicar v2` e `Despublicar v1`. O histórico distingue a versão mais
recente da publicada. Os links dos PDFs já distribuídos continuam válidos.

## Plano e validação

1. Separar a versão mais recente da publicação, inclusive nas trocas de
   derivação e no primeiro salvamento de caderninhos antigos. Conferir
   regras, leitor, capas, impressão e marcadores das partituras publicadas.
2. Gerar e enviar os PDFs em sequência. Só publicar após concluir todos os
   envios e conferir a versão na transação. Testar falhas, troca de versão,
   falta de partes e configurações por instrumento.
3. Conferir no Storybook a confirmação, o cancelamento, o progresso, o erro
   com nova tentativa, os links e o download no leitor. Validar em telas
   estreitas e largas e testar o fluxo com dados de demonstração.

## Persistência

`currentRevisionId` identifica a versão mais recente. Enquanto `isPublished`
for verdadeiro, `publication.revisionId` aponta para a versão pública.
`publication` também registra o número da versão e os links dos PDFs por
instrumento. Os leitores, as capas e os marcadores de partituras seguem a
mesma versão. Despublicar desativa `isPublished` sem remover `publication`.

Caderninhos antigos publicados sem `publication` usam `currentRevisionId`
até a primeira edição. Essa edição registra a versão pública anterior na
mesma transação que cria a nova versão, sem inventar links de PDFs.

## Validação local e implantação

- Emuladores de demonstração: 133 testes de regras e 61 de Functions
  passaram sobre a #545. O Firestore usou a porta 28081 porque a 8080
  já estava ocupada.
- Chromium: publicar v1 com três PDFs, salvar v2 com tuba e confirmar que
  visitantes continuam vendo v1 no leitor e na impressão, mesmo ao abrir a
  URL da prévia. Publicar v2 no mesmo endereço, despublicar e conferir que
  os sete PDFs continuam acessíveis e o leitor fica restrito a membros.
- Vitest: 980 testes e Storybook: 388 histórias passaram sobre a #545.
  Cabeçalho e modais conferidos em 390 e 1200 px.
- Implantar o site, as regras do Firestore e do Storage e as funções
  `swapSongbookEntryToFork`, `syncPublishedScoresOnSongbook`,
  `syncPublishedScoresOnScore` e `syncPublishedScoresOnProject` em conjunto.
  Não houve implantação nem geração retroativa dos PDFs.
- Cada tentativa usa um caminho novo no Storage. Se a publicação falhar após
  algum envio, esses arquivos podem ficar sem referência. Não apagar PDFs
  antigos com base apenas no estado atual do caderninho: os links anteriores
  devem continuar válidos.
