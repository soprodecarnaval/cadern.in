---
title: Publicar partitura sem caderninho
status: in-progress
type: feature
milestone: collab-flow
---

# 027 — Publicar partitura sem caderninho

## Objetivo

O dono do projeto publica uma versão de uma partitura diretamente na página
dela, sem precisar colocá-la em um caderninho publicado.

## Decisões

- **Quem:** só o dono do projeto, como na publicação de caderninhos.
- **Qual versão:** a versão aberta na página ("Publicar esta versão"). Novas
  versões continuam privadas até serem publicadas de novo.
- **Precedência:** vale a mais recente entre a publicação direta
  (`publishedAt`) e as versões dos caderninhos publicados que fixam a
  partitura (`createdAt` da versão do caderninho) — a mesma regra que já valia
  entre caderninhos. Publicar ou republicar um caderninho não conta como
  decisão nova: uma versão de caderninho criada antes da publicação direta
  continua perdendo para ela, mesmo que o caderninho seja publicado depois.

## Requisitos e plano

- `scores/{id}.directPublish: { revisionId, publishedAt } | null`, escrito pelo
  cliente. As regras aceitam só o dono, partitura não excluída, versão
  existente, `publishedAt == request.time` e nenhum outro campo; ninguém cria
  uma partitura já publicada.
- `recomputePublished` trata `directPublish` como mais uma fonte do marcador
  `published` (collab-flow PLAN §2.2.1). O marcador ganha `direct: true` quando
  a fonte direta participa; `songbookIds` pode ficar vazio. Marcadores
  existentes não mudam.
- `syncPublishedScoresOnScore` também recalcula quando `directPublish` muda.
- `firstPublished.songbookId` passa a aceitar `null` (primeira publicação
  direta); a linhagem mostra "Publicada avulsa".
- Página da partitura: botão "Publicar esta versão" / "Despublicar versão"
  para o dono, com aviso de que leva alguns segundos (consistência eventual).
  "Despublicar versão" só aparece quando a versão aberta é a pública pela
  publicação direta; se um caderninho mais recente a sobrepõe, o botão volta a
  ser "Publicar esta versão". Ao despublicar com um caderninho publicado, a
  página não marca nenhuma versão como publicada até recarregar, porque só o
  servidor sabe qual fixação passa a valer.
- Tudo que já lê `published` (Montar, página pública da partitura, leitura de
  comentários) passa a incluir as partituras publicadas diretamente sem
  mudanças.

## Fora do escopo

- Listar partituras avulsas em `/biblioteca` (hoje só caderninhos).
- Publicar pela lista de partituras do projeto.

## Validação

- `npm run test:functions`: publicar/despublicar sem caderninho, precedência
  com caderninho nos dois sentidos, exclusão e restauração, `rebuildPublished`.
- `npm run test:rules`: só o dono, versão inexistente, horário do cliente,
  campos extras, partitura excluída, criação já publicada.
- Vitest: linhagem com `firstPublished.songbookId == null`.
- Storybook `Screens/ScorePage`: `PublishDirectly`, `DirectlyPublished`,
  `PublishFailed`, `Reviewer` (sem botão).

## Implantação

Exige deploy conjunto de `firestore.rules` e das Functions. Sem migração: a
ausência de `directPublish` equivale a `null`.
