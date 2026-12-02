---
title: Configurar o UID cadern.in no Firestore
status: in-progress
type: maintenance
milestone: collab-flow
priority: P0
---

# 024 — UID cadern.in no banco

## Objetivo

Definir a conta cadern.in uma vez por banco Firestore, em um documento da coleção
`_meta`. Trocar a conta não deve exigir rebuild, redeploy ou um novo valor de
configuração para o site, o Exportador ou o Functions.

Marco: [fluxo colaborativo](../../milestones/collab-flow/PLAN.md).
Requisito da [implantação em produção (023)](../023-production-deployment-plan/TASK.md).

## Estado atual

`VITE_CADERNIN_UID` é embutido nos builds e usado na coleção legada e na
curadoria. `saveFeaturedSongbooks` autoriza via parâmetro do Functions.
`SCRIPTS_CADERNIN_UID` configura scripts de migração, cópia e manutenção.
O workflow injeta a mesma variável GitHub em lugares diferentes.

## Requisitos

- Uma única fonte de verdade por ambiente. Proposta: `_meta/site.caderninUid`,
  em documento dedicado, sem misturar outros metadados operacionais ou segredos.
  Remover a dependência dos valores de build e env depois do bootstrap.
- Permitir que o site leia somente o documento que contém o UID, se necessário
  para a interface e para o fluxo legado. Nenhuma escrita de cliente, nem para
  a própria conta cadern.in. A função de curadoria consulta o UID no servidor e
  exige sessão verificada; o valor lido pelo cliente nunca concede permissão.
- Se a configuração estiver ausente, inválida ou indisponível, negar ações
  exclusivas. Não voltar silenciosamente ao UID antigo nem tratar um operador
  genérico como proprietário. Scripts que dependem do UID devem falhar antes
  de fazer escritas. Operações que não usam o UID não devem exigi-lo.
- Alterar o campo não cria a conta no Auth nem transfere `owner` nos projetos.
  Documentar e ensaiar a ordem de bootstrap e rotação. Cópias de dados entre
  ambientes não podem substituir o UID do destino pelo da origem.

## Plano proposto

1. Inventariar consumidores no site, no Exportador, no Functions e nos scripts.
   Definir leitura e tipo do documento, permissões exatas e comportamento de
   inicialização/cache. O servidor deve usar a configuração vigente em cada
   operação privilegiada.
2. Preparar um bootstrap administrativo idempotente por ambiente. Em produção,
   iniciar com o proprietário legado enquanto M6/M7 ainda dependem dele. Na
   [023](../023-production-deployment-plan/TASK.md), depois de criar a conta
   nova e transferir os papéis aprovados, trocar o campo do banco sem redeploy.
3. Migrar os consumidores e testes, remover as injeções de UID de build,
   Functions e CI, e atualizar o runbook, os scripts de cópia e os dados demo.
   Não reaplicar migrações já registradas apenas pela troca da configuração.

## Validação

- Nos emuladores, a conta antiga perde e a nova ganha o acesso exclusivo
  após mudar o documento, usando o mesmo build. Verificar a função de curadoria,
  a tela e o caminho de coleção legada sem alterar os papéis por projeto.
- Visitantes podem ler só a configuração necessária; não podem listar `_meta`,
  ler outros documentos ou escrever nele. Cobrir UID ausente e inválido.
- Ensaiar migração a partir do esquema legado, bootstrap repetido e cópia para
  outro ambiente sem sobrescrever a identidade do destino. Confirmar que os
  builds e o deploy não exigem a variável removida.

## Execução

Base: `origin/main` em `64c9bc78`. A implementação usa `_meta/site.caderninUid`,
com bootstrap administrativo explícito e sem dependência dos valores de build.

```text
Antes: env → build do site / parâmetro do Functions / scripts
Depois: _meta/site → interface e scripts; curadoria consulta na transação
```

A decisão sobre o acesso remanescente da conta legada continua na 023.

### Entrega para revisão

- Site, Functions e scripts usam o UID do banco. O Functions lê a
  configuração na mesma transação que salva a curadoria. As regras só
  liberam `get` no documento dedicado; o cliente não pode alterá-lo.
- [`configureSiteIdentity.ts`](../../../scripts/maintenance/configureSiteIdentity.ts)
  verifica a conta no Auth, simula por padrão, não repete o bootstrap e
  exige o UID esperado para rotacionar. Preparar o documento nos ambientes
  antes do deploy; não trocar o proprietário legado antes da M6/M7.
- O runner valida o UID antes de qualquer escrita se M6/M7 estiverem no
  caminho pendente. Esquema sem essas etapas não exige o UID. A cópia
  lê a identidade de cada banco e mantém intacto o documento do destino.
- Passaram: 709 testes unitários, 30 de migração, 122 de regras e 28 de
  Functions, lint do site e do Functions, tipagem do site e do Storybook,
  builds do site e do Exportador com configuração demo sem flags de UID.
- Chromium com Auth, Firestore e Functions no `demo-cadernin`: bootstrap
  sem escrita na simulação, reexecução idempotente e troca de acesso da
  curadoria em duas sessões abertas no mesmo build, com gravação pelo
  novo UID e papéis de projeto inalterados. Com o fluxo legado, o UID
  controla os rótulos na busca; a ausência dele não oculta as partituras.
- Nenhum bootstrap, rotação, clone ou deploy em Firebase real nesta tarefa.
