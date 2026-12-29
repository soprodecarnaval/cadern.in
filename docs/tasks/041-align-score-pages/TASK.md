---
title: Alinhar a partitura do caderninho à página da partitura
status: completed
type: feature
---

# 041 — Alinhar a partitura do caderninho à página da partitura

## Objetivo e escopo

Usar o mesmo cabeçalho e a mesma disposição de ações em `/partituras/:scoreId`
e em `/:slug/:songbookSlug/gerenciar/partituras/:scoreId`, e levar à página do
caderninho as ferramentas de revisão que faltam. Base: `39ffa090`.

Fora do escopo: publicar, despublicar, excluir e linhagem na página do
caderninho; rotas, regras do Firestore, Functions e dados persistidos.

## Critérios de aceite

- As duas páginas usam um cabeçalho compartilhado: título, versão e selos;
  contexto; ações de edição à esquerda e downloads à direita, quebrando linha
  em telas estreitas.
- A página do caderninho continua mostrando a versão fixada, mantém o contexto
  do caderninho nos envios e ganha:
  - **Baixar .mscz** e **Baixar MusicXML** da versão fixada, com o nome do
    projeto da partitura no arquivo. Sem MusicXML, o segundo botão não aparece.
  - **Editar metadados**, só para admins do projeto da partitura. A correção
    vale para a partitura inteira, não só para este caderninho; a janela avisa
    isso quando aberta pelo caderninho.
  - **Abrir página da partitura**, na mesma versão fixada.
  - **Solicitações de revisão** da versão fixada, para membros do projeto da
    partitura.
  - Contagem de comentários no histórico, para quem pode ler os comentários.
- Em partituras de outro projeto, metadados e solicitações usam o papel no
  projeto da partitura, nunca o papel no projeto do caderninho. Enquanto esse
  papel carrega, os controles não aparecem.
- As duas páginas usam "Histórico de versões" e o selo "Mais recente".
- As ações existentes da página da partitura não mudam de comportamento.

## Plano

Um fluxo de trabalho, um branch (`feat/041-align-score-pages`) e um PR para
`main`.

1. Extrair o cabeçalho compartilhado e os downloads para
   `src/tsx/components/scores/detail`, com histórias; adotá-lo na página da
   partitura e unificar os rótulos do histórico.
2. Adotar o cabeçalho na página do caderninho; incluir downloads, link para a
   página da partitura e contagem de comentários.
3. Incluir metadados e solicitações de revisão na página do caderninho,
   conforme o papel no projeto da partitura; atualizar `docs/APP_FLOWS.md`.

## Validação

- Histórias: papéis (revisor, editor, admin e dono), partitura de outro projeto
  com e sem acesso, MusicXML ausente, metadados salvos, contagem de comentários.
- `npm run lint`, `npx tsc --noEmit`, `npm run typecheck:storybook`,
  `VITE_USE_EMULATORS=true npm test -- --run`, `npm run test:storybook`,
  `npm run build-storybook` e `git diff --check`.
- Inspeção no navegador das duas páginas, em larguras estreita e larga, com
  foco visível.

### Evidências locais

- `VITE_USE_EMULATORS=true npm test -- --run`: 1.042 testes passaram.
- As 406 histórias passaram no Chromium, com o executor do repositório dividido
  em dois grupos.
- Passaram `npm run lint`, `npx tsc --noEmit`, `npm run typecheck:storybook`,
  `npm run build-storybook` e `git diff --check`.
- No Chromium, as duas páginas ficaram sem rolagem horizontal a 390 px e a
  1.200 px; foco visível em **Editar metadados**.
- `VITE_USE_EMULATORS=true npm run build` passou.
- Nos emuladores do Firebase, com o envio pelo navegador ativado: versão fixada,
  download, metadados salvos e mantidos após recarregar, pedido e conclusão de
  revisão, e partitura de outro projeto sem metadados nem solicitações.
- Corrigido também na página da partitura: apagar um arranjador corrigido que o
  arquivo nunca teve deixava o nome antigo na tela até recarregar. A história
  `ClearCorrectedArranger` falhava antes da correção.
