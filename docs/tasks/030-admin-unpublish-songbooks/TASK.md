---
title: Despublicar caderninhos na administração do site
status: in-progress
type: feature
milestone: collab-flow
---

# 030 — Despublicar caderninhos na administração do site

## Objetivo

Permitir que a conta verificada do site despublique caderninhos de qualquer
projeto a partir da aba **Caderninhos** em `/admin`. Complementa a
[tarefa 028](../028-site-administration/TASK.md).

## Requisitos

- Exibir **Despublicar** apenas em caderninhos publicados. Confirmar a ação
  pelo nome do caderninho, com opção de cancelar, e mostrar o resultado.
- Conferir o UID configurado na mesma transação da escrita. Não conceder essa
  ação a admins de projeto, não alterar as permissões existentes do dono e
  não oferecer publicação, edição ou exclusão em `/admin`.
- Alterar somente `isPublished` e `updatedAt`. Preservar o caderninho e suas
  versões, inclusive se já tiver sido despublicado desde a consulta. Links
  públicos, listagens e marcadores de publicação de partituras devem seguir
  o comportamento já existente.
- Manter a seleção de filtros. Se a escrita falhar, manter o estado exibido
  e oferecer nova tentativa. Não alterar caderninhos excluídos ou sem
  projeto ativo.

## Plano e validação

1. Adicionar uma função de despublicação restrita à conta do site, usando o
   mesmo sinalizador de publicação usado pelo dono do projeto. Testar com
   emuladores: autorização, escrita limitada, repetição e registros
   indisponíveis.
2. Usar `Button` e `Modal` do sistema de design. Conferir no Storybook a
   confirmação, cancelamento, filtro, falha e nova tentativa.
3. Publicar a função junto com o site. Nenhuma migração de dados ou mudança
   nas regras do Firestore.

## Validação local

- Functions com emuladores: 61 testes passaram, incluindo 10 em
  `siteAdministration.test.ts` (autorização, escrita limitada, repetição e
  registros indisponíveis) e 15 em `publishedScores.test.ts`.
- Regras do Firestore: 129 testes passaram, sem mudança nas regras.
- `npm run lint`, `npx tsc --noEmit`, `npm run typecheck:storybook`, lint das
  Functions, build do site e do Storybook passaram.
- Chromium: as 12 stories de `Screens/SiteAdminPage` renderizaram sem erros;
  a confirmação foi inspecionada em 1200 px e 390 px, sem rolagem horizontal,
  e o foco volta ao botão **Despublicar** ao cancelar com Esc.
