---
title: Admins publicam caderninhos e partituras
status: completed
type: feature
milestone: collab-flow
---

# 035 — Admins publicam caderninhos e partituras

## Objetivo

Admins de projeto passam a publicar, despublicar e renomear caderninhos e a
publicar partituras sem caderninho, como o dono. Altera a
[matriz de permissões do fluxo colaborativo](../../milestones/collab-flow/PLAN.md#41-role-capability-matrix)
e as decisões das tarefas [027](../027-direct-score-publish/TASK.md) e
[034](../034-songbook-publication/TASK.md).

Admins já criam caderninhos (regras, botão **Novo caderninho** e teste de
regras existentes); esta tarefa só confere esse comportamento.

## Requisitos

| Ação | Antes | Depois |
|---|---|---|
| Criar caderninho | admin | admin (sem mudança) |
| Publicar / despublicar caderninho | dono | admin |
| Enviar PDFs da publicação (`songbookPdfs/**`) | dono | admin |
| Renomear caderninho (título) | dono | admin |
| Publicar / despublicar partitura sem caderninho (027) | dono | admin |
| Excluir caderninho ou partitura | dono | dono (sem mudança) |

"Admin" inclui o dono, como nas demais permissões. Editores e revisores
continuam sem essas ações. Projetos excluídos continuam congelados para
todos. As validações de conteúdo continuam iguais: publicar só a versão
atual com PDFs, `publishedAt == request.time`, slug imutável, sem exclusão
definitiva. A despublicação pela conta do site (030) não muda.

## Plano

Uma frente, um branch: `feat/035-admin-publication-permissions` a partir
de `main` (`63c75060`). Plano aprovado em 2026-12-21.

1. **Regras.** `firestore.rules`: em `songbooks/{id}`, mover
   `publishCurrent()`, a despublicação e a edição de `title` de `isOwner`
   para `isAdmin`. `deletedAt` continua com o dono. Em `scores/{id}`, mover
   `directPublish` para `isAdmin`. `storage.rules`: aceitar `owner` ou
   `admin` em `songbookPdfs`. Atualizar os comentários das regras. Testes:
   admin publica, despublica e renomeia; editor, revisor e visitante não;
   admin não exclui; projeto excluído bloqueia o admin; PDF enviado por
   admin e negado a editor.
2. **Cliente.** Em `src/lib/roles.ts`, mudar `canPublishSongbook`,
   `canRenameSongbook` e `canPublishScore` para `isAdmin`, com casos em
   `roles.test.ts`. Ajustar comentários "owner-only" em
   `SongbookManagePageView.tsx`. Stories com papel admin em
   `Screens/SongbookManagePage` e `Screens/ScorePage`, com `play` que
   confere publicar, despublicar e renomear visíveis e excluir ausente.
3. **Documentação e textos.** Matriz §4.1 e delta #4 do `PLAN.md`,
   comentário de §2.2.1 sobre `directPublish`, `docs/APP_FLOWS.md`
   (`Publicar · dono` e o texto do fluxo) e o modal de despublicação em
   `SiteAdminPageView.tsx` ("os admins do projeto poderão publicá-lo
   novamente"). As tarefas 027, 030 e 034 ficam como registro histórico.

Sem mudanças em Functions nem migração: `syncPublishedScores*` e
`recomputePublished` não dependem de quem escreve.

## Validação

- Testes de regras do Firestore e do Storage com emuladores de demonstração.
- `VITE_USE_EMULATORS=true npm test -- --run`, `npm run lint`,
  `npx tsc --noEmit`, `npm run typecheck:storybook`, `git diff --check`.
- `npm run test:storybook` e inspeção no Chromium das stories de admin em
  390 e 1200 px.
- Fluxo com dados de demonstração: um admin publica um caderninho com PDFs,
  despublica, renomeia e publica uma partitura avulsa.

## Validação local

- Regras com emuladores de demonstração (Firestore na porta 28081 e
  Storage na 29199, porque a 8080 estava ocupada; JDK 21): 136 testes
  passaram, 3 novos.
- Vitest: 979 testes passaram. `migrationKinds.test.ts` não carregou porque
  `sharp` não está instalado neste ambiente; o mesmo motivo afeta
  `npx tsc --noEmit` em dois arquivos de migração. Nenhum dos dois foi
  alterado.
- `npm run lint`, `npm run typecheck:storybook` e `git diff --check`
  passaram.
- Storybook: 390 histórias passaram contra o build estático (o servidor de
  desenvolvimento desta worktree não serve `node_modules` de fora dela).
  Histórias de admin conferidas no Chromium em 390 e 1200 px, sem rolagem
  horizontal.
- Fluxo com dados de demonstração (emuladores com Functions, Chromium,
  `admin@dev.cadern.in`): o admin publicou a v1 de "Carnaval Dev" com três
  PDFs e não viu **Excluir caderninho**; um visitante abriu o caderninho;
  o admin despublicou, mantendo `publication` e os PDFs acessíveis; renomeou
  sem mudar o slug; publicou e retirou a publicação direta de "Olha pro Céu",
  com o marcador `published.direct` atualizado pela função e sem
  **Excluir partitura**.

## Aceite

Aceito em 2026-12-21 sobre `8eafd222`, com as validações acima.

## Implantação

Implantar as regras do Firestore e do Storage antes do site. As novas regras
só ampliam permissões, então o cliente atual continua funcionando entre as
duas etapas.
