---
title: Servir o acervo publicado como um arquivo único
status: in-progress
type: feature
---

# 037 — Servir o acervo publicado como um arquivo único

**Plano aprovado em 2026-12-24.**

## Objetivo

Reduzir as leituras do Firestore e o tempo de carga do acervo. O navegador
baixa um arquivo pronto em vez de montar o acervo documento por documento.

## Contexto

`CollectionProvider` envolve o app inteiro (`src/main.tsx`). Toda carga de
página, em qualquer rota, lê todos os projetos, todas as partituras e a
versão publicada de cada partitura.

Medido em produção em 2026-12-24, com leitura pública:

| Item | Valor |
|---|---|
| Projetos + partituras + versões publicadas | 55 + 1.065 + 418 |
| **Leituras por carga de página** | **1.538** |
| Partituras excluídas lidas à toa | 397 |
| Arquivo gerado com esses dados | 2,3 MB; 276 KB com gzip |

## Fluxo

Antes:

```text
 cada página ─► Firestore: projetos + partituras + 418 versões
                (1.538 leituras) ─► agrupa ─► busca / Montar
```

Depois:

```text
 publicar, despublicar, corrigir metadados, renomear ou excluir projeto
        │ gatilho
        ▼
 rebuildCatalog ─► lê projetos e partituras (~1.120 leituras)
        │          reaproveita do arquivo anterior as versões já incluídas
        ▼
 Storage: catalog/v1.json (gzip, cache de 60 s)
        │
 cada página ─► baixa o arquivo (0 leituras) ─► agrupa ─► busca / Montar
        └─ arquivo ausente ou inválido ─► caminho atual no Firestore
```

## Requisitos

1. **Mesmo resultado.** Busca, ordem, agrupamento de derivações e lista
   restaurada em Montar ficam iguais aos de hoje.
2. **Só conteúdo público.** O arquivo não inclui títulos nem arquivos de
   partituras não publicadas, excluídas ou de projetos excluídos. Delas entram
   só o `id` e o `id` de origem da derivação, e só quando o agrupamento precisa.
3. **Atualização em até 2 minutos** após publicar ou despublicar, somando
   reconstrução e cache. Hoje são alguns segundos.
4. **Muitas mudanças, poucas reconstruções.** Publicar um caderninho com 119
   partituras gera 119 gatilhos e não pode gerar 119 reconstruções.
5. **Falha não derruba o acervo.** Sem arquivo válido, o cliente usa o
   Firestore e registra o erro no console.

## Desenho

- **Formato.** `{ version, builtAt, projects, scores, parents }`, com datas em
  milissegundos; cada partitura traz sua versão publicada, com os campos como
  estão no Firestore. O contrato fica em `functions/src/catalogFormat.ts`, sem
  SDK do Firebase, como `siteIdentity.ts`. O cliente valida com zod
  (`src/lib/publishedCatalog.ts`); view models e agrupamento continuam num
  lugar só. O número no nome permite mudar o formato sem quebrar
  abas abertas.
- **Gatilhos.** Escrita em `scores/{id}` quando a partitura está ou estava
  publicada e muda um campo usado no arquivo. Escrita em `projects/{id}` quando
  muda título ou exclusão. Envios e rascunhos não publicados não disparam.
- **Agrupar eventos.** Uma instância por gatilho recebe os eventos juntos: os
  que chegam em até 10 s dividem uma reconstrução. Ela lê tudo num só instante
  e grava esse instante em `builtAt`. Se o documento foi gravado antes do
  `builtAt` do arquivo atual, o evento termina sem ler o Firestore. A
  comparação usa o `updateTime` do documento: o horário do evento pode vir
  cortado no segundo e esconder uma mudança. Falhas são repetidas por até 1 h. A gravação exige a geração do arquivo que foi
  lida, para uma execução atrasada não sobrescrever outra mais nova.
- **Reaproveitar versões.** Revisões são imutáveis; só as que não estão no
  arquivo anterior são lidas. Migrações que alteram revisões no lugar precisam
  da reconstrução completa.
- **Reconstrução manual.** `npm --prefix functions run rebuild:catalog`,
  simulação por padrão, `--execute` para gravar. Sempre completa. Os workflows
  de deploy a executam no fim: cria o primeiro arquivo e corrige desvios.
- **Regras do Storage.** `catalog/{arquivo}`: leitura pública, escrita negada.

## Plano

Uma frente, um branch: `feat/037-published-catalog-file`, a partir de `main`
(`fc60bfd3`). Um commit por passo.

1. Formato e montagem, com testes: conteúdo público, derivações por
   intermediários não publicados, reaproveitamento de versões.
2. Função, regras do Storage e testes nos emuladores: filtro de gatilhos,
   evento repetido ou antigo, gravação concorrente. `test:functions` passa a
   iniciar também o Storage.
3. Script de reconstrução e passo nos dois workflows de deploy.
4. Cliente: carregar o arquivo em `CollectionContext`, com alternativa no
   Firestore. Testes para arquivo ausente, inválido e de versão desconhecida.
5. Documentação e `CHANGELOG.md`.

Implantação: staging primeiro. Conferir se a conta de execução das Functions
pode gravar no bucket. Reverter é publicar o cliente anterior; o arquivo pode
ficar no bucket.

## Validação

- Teste de equivalência: com os mesmos dados, o caminho do arquivo e o do
  Firestore produzem o mesmo `allScores` e `searchScores`.
- `test:functions`, `test:rules`, `npm test -- --run`, `npm run lint`,
  `npx tsc --noEmit`, lint e build das Functions, `test:e2e`,
  `git diff --check`.
- Em staging: publicar e despublicar um caderninho grande, contar as
  reconstruções nos logs e medir o tempo até a busca mudar.
- Em staging, no navegador: carregar a página inicial e Montar sem pedidos ao
  Firestore para o acervo.
- Em produção: comparar as leituras diárias uma semana antes e depois.

## Fora do escopo

- Carregar o acervo só na página inicial e em Montar. Com o arquivo, isso
  economiza download, não leituras.
- Outras leituras: capas, biblioteca, leitor e o seletor de partituras em
  **Gerenciar**, que lê todas as partituras e só aparece para membros.
- O caminho com `FEATURE_FLAG_COLLAB_FLOW` desligada.

## Situação

Passos 1 a 5 implementados e integrados em 2026-12-24
([#559](https://github.com/soprodecarnaval/cadern.in/pull/559)). Implantado em
staging; produção pendente.

- **Dados reais:** com os documentos públicos de produção, o arquivo e o
  caminho pelo Firestore deram o mesmo resultado, nas mesmas 418 partituras e
  na mesma ordem.
- **Emuladores, com Functions e navegador:** 60 publicações seguidas geraram
  uma reconstrução e apareceram em 13 s; despublicar e renomear projeto, em
  cerca de 10 s. Montar encontrou a partitura sem consultar `scores`; com o
  arquivo bloqueado, usou o Firestore.
- **Staging:** o deploy criou o arquivo (662 partituras, 438 KB). Montar buscou
  por ele, sem ler `scores`. O primeiro deploy falhou até as duas funções serem
  publicadas uma vez com `--force`, por causa dos retries; produção precisa do
  mesmo passo ([checklist](../../PROD_DEPLOY_CHECKLIST.md#arquivo-do-acervo-publicado)).
- **Falta em staging:** publicar ou despublicar e conferir que as funções, com a
  conta delas, atualizam o arquivo.
