---
title: Eliminar forks redundantes com o mesmo conteúdo MSCZ
status: open
type: maintenance
milestone: collab-flow
priority: P2
---

# 019 — Varredura de forks idênticos por MSCZ

## Objetivo

Fazer uma varredura pontual para encontrar forks de partituras que não mudaram
o conteúdo do `.mscz` e eliminar apenas redundâncias confirmadas. Isso é uma
limpeza dos dados, não a [deduplicação de resultados de busca](../002-search-deduplication/TASK.md)
ou uma mudança na regra de futuros envios.

Marco: [forks e linhagem](../../milestones/collab-flow/006-forks.md).

## Requisitos

- Usar a linhagem para escolher candidatos e comparar arquivos `.mscz` das
  revisões correspondentes. Não inferir igualdade por nome ou compositor.
  A comparação deve ignorar diferenças de empacotamento ZIP e os carimbos
  `cadernin-score-id` e `cadernin-revision-id`; manter diferenças em notas,
  partes, estilo, metadados musicais e outros conteúdos como motivo para
  não consolidar automaticamente.
- Igualdade do `.mscz` não basta para aprovar uma consolidação. Inventariar
  histórico, versões fixadas em caderninhos, derivados (SVG/MIDI), linhagem,
  comentários, links públicos e permissões. Preservar o conteúdo visto pelos
  leitores, a possibilidade de rastrear a origem e o acesso vigente. Casos
  ambíguos ou com revisões divergentes ficam fora da aplicação automática.
- Gerar por padrão um relatório sem escritas: grupos, revisões, evidência da
  igualdade, destino proposto, referências afetadas e casos excluídos.
  Nenhuma mudança ou remoção de arquivos em produção sem revisão do relatório,
  ensaio de reversão e autorização específica.

## Plano proposto

1. Criar a comparação conservadora e rodar um inventário somente leitura.
   Começar com forks e sua revisão de origem; separar arquivos ausentes,
   ilegíveis ou divergentes.
2. Revisar os grupos e aprovar a revisão canônica e o tratamento de cada tipo
   de referência. Preferir arquivamento reversível a apagar documentos e blobs.
3. Ensaiar com dados de teste. Aplicar somente o plano aprovado, com backup,
   verificação de que as revisões ainda são as do relatório e um procedimento
   de reversão documentado. Conferir ligações após a aplicação.

## Validação

- Arquivos equivalentes com ZIP reempacotado e carimbos distintos são
  detectados. Variações de conteúdo, forks editados, homônimos não relacionados
  e arquivos ilegíveis não são consolidados.
- A simulação não altera dados; uma revisão modificada após o relatório
  impede a aplicação daquele item. Ensaiar reexecução e reversão.
- Verificar caderninhos publicados e suas versões fixadas, comentários,
  downloads e links antigos, permissões e linhagem antes e depois do ensaio.

## A confirmar

Quais projetos entram na primeira varredura e qual destino dar a forks
idênticos com referências próprias. Decidir após o inventário, antes de
escrever qualquer plano de aplicação em produção.
