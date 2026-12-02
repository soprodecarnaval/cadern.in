---
title: Normalizar tags e capitalização dos metadados de partituras
status: open
type: maintenance
milestone: collab-flow
priority: P1
---

# 022 — Normalização de tags e capitalização

## Objetivo

Fazer uma varredura pontual no catálogo para unificar variantes de tags e
corrigir a capitalização dos metadados exibidos nas partituras.

Marco: [migração e revisão do catálogo](../../milestones/collab-flow/007-data-migration.md).
As correções aprovadas entram no [plano de produção](../023-production-deployment-plan/TASK.md).

## Estado atual

`resolveScoreMetadata` aplica `metadataOverride` campo a campo sobre os
metadados enviados. A primeira tag é usada como estilo musical na ordenação
e no agrupamento de caderninhos. A migração M6 já contém decisões revisadas
de estilo; a varredura não deve desfazê-las.

## Requisitos

- Inventariar tags e definir um mapa revisado de variantes para valores
  canônicos. Deduplicar sem reordenar as tags restantes nem promover uma
  tag secundária a estilo por acidente. Sinalizar tags desconhecidas e casos
  ambíguos em vez de inferir um gênero pelo título.
- Corrigir a capitalização de títulos e créditos com convenções de pt-BR
  acordadas. Preservar acentos, nomes próprios, siglas e grafias intencionais.
  Não aplicar uma regra cega de iniciais maiúsculas nem alterar trechos de
  letra em `sub` sem revisão explícita.
- Gerar primeiro um relatório sem escritas, com ID, valores antes/depois,
  regra aplicada e casos que exigem revisão. Preservar correções manuais não
  afetadas e a possibilidade de reverter cada mudança.
- Corrigir os metadados de exibição sem alterar arquivos `.mscz`, tags
  internas dos arquivos, conteúdo das revisões ou a estrutura e numeração
  dos caderninhos existentes. Não mudar a política de futuros envios nesta
  tarefa.

## Plano proposto

1. Inventariar os valores efetivamente exibidos, incluindo overrides, e
   confrontar as sugestões com o vocabulário de estilos e as decisões da M6.
2. Revisar o mapa de tags e exemplos de capitalização. Gerar um manifesto
   por ID e campo, com valores esperados antes da alteração. Escrever somente
   os campos aprovados, usando overrides de exibição e verificando se a
   leitura legada precisa de compatibilidade durante a transição.
3. Ensaiar com dados de teste e revisar o resultado em staging. Entregar o
   manifesto aprovado para reaplicação em produção pela tarefa 023.

## Validação

- Testar diferenças de caixa, espaços, acentos, aliases e duplicatas;
  preservar estilo primário, ordem, siglas e exceções revisadas.
- Confirmar que a simulação não escreve, que alterações concorrentes viram
  conflitos e que uma reexecução não produz novas mudanças. Ensaiar reversão.
- Conferir amostras na busca, detalhe da partitura e agrupamento de novas
  listas, além dos pins e da numeração dos caderninhos já publicados.

## A confirmar

Definir o vocabulário canônico de tags e a convenção de caixa para títulos e
créditos. Confirmar se vale revisar também trechos de letra em `sub`.
