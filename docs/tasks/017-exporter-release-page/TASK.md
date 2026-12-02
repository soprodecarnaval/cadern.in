---
title: Atualizar a página do Exportador a cada release
status: open
type: feature
milestone: export-app
priority: P1
---

# 017 — Release do Exportador e ícones de sistema

## Objetivo

Fazer a publicação de uma release do Exportador atualizar `/exportador`
automaticamente e facilitar a identificação dos downloads de macOS, Windows e
Linux com ícones.

Marco: [Exportador desktop](../../milestones/export-app/PLAN.md).

## Estado atual

`src/lib/exporterRelease.ts` fixa a versão e os nomes dos arquivos. A tela
compartilhada por `/exportador` e `/:slug/exportador` usa esses dados. O workflow
`.github/workflows/release-export-app.yaml` envia os artefatos em etapas
separadas, com macOS depois de Windows e Linux. A release pode ficar disponível
antes de todos os arquivos.

## Requisitos

- Uma release estável e completa do Exportador atualiza a versão exibida, o
  link das notas e os downloads nas duas rotas, sem editar a versão no
  TypeScript ou disparar manualmente um deploy do site.
- Rascunhos, pré-releases, tags de outros produtos e falhas parciais não
  substituem a última versão completa. Os links apontam para os artefatos
  publicados de fato, não para nomes presumidos.
- Incluir um ícone por sistema ao lado do rótulo textual. O ícone é decorativo
  para leitores de tela. Manter as indicações de arquitetura, o fluxo de abrir
  no Exportador e a opção de copiar o link contextual.

## Plano proposto

1. Reunir e validar os três artefatos antes de publicar a release e atualizar
   os dados da página. Usar o tag `export-app-v*` e os nomes dos arquivos da
   própria release como fontes da versão e dos links.
2. Definir como entregar ao site os dados da última release completa.
   Preferir um manifesto pequeno gerado pelo pipeline a uma consulta da API
   pública do GitHub por visitante. Preservar a última versão válida se a
   atualização falhar; não dar ao pipeline permissão para escrever em `main`.
3. Mostrar os ícones com os controles e tokens existentes, e injetar dados
   de release nas stories sem depender do GitHub.

## Validação

- Simular uma nova versão com nomes de artefato diferentes, rascunho,
  pré-release, falta de um artefato e reexecução. Conferir que somente uma
  publicação completa atualiza a versão e que os três links baixam os arquivos.
- Testar a página pública e a contextual com o mesmo conjunto de dados,
  incluindo indisponibilidade da atualização, rótulos acessíveis e layout
  estreito no Storybook. Não publicar uma release real como teste local.

## A confirmar

Onde hospedar o manifesto e como atualizá-lo com o fluxo existente de deploy
do site. Confirmar o investimento no desktop em paralelo ao
[rollout do envio pelo navegador](../015-browser-score-upload/TASK.md).
