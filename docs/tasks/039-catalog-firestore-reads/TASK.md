---
title: Reduzir as leituras do Firestore pelo acervo publicado
status: in-progress
type: feature
---

# 039 — Reduzir as leituras do Firestore pelo acervo publicado

## Objetivo

Evitar consultas do acervo em páginas que não têm busca de partituras e
diminuir o custo da alternativa ao arquivo e das reconstruções. Esta tarefa
continua a [037](../037-published-catalog-file/TASK.md). O leitor público, as
capas, a Caixa de entrada e **Gerenciar** têm custos próprios e ficam para
etapas separadas.

## Contexto

Com o arquivo disponível, o acervo já carrega sem ler o Firestore. Se o
arquivo falha, o carregamento global ainda consulta todos os projetos,
todas as partituras e as revisões publicadas: 1.538 leituras na amostra da
037. Cada reconstrução consulta os mesmos projetos e partituras, cerca de
1.120 documentos antes das revisões. São números da amostra anterior, não
uma medição do tráfego atual.

```text
Hoje      qualquer rota    -> arquivo ou varredura no Firestore
          reconstrução     -> varre todas as partituras

Proposta  início / Montar  -> arquivo ou consulta por publicação + ancestrais
          outras rotas     -> nenhuma leitura do acervo
          reconstrução     -> consulta por publicação + ancestrais
```

## Requisitos

1. Só a página inicial e **Montar** iniciam o carregamento do acervo. Navegar
   entre elas na mesma aba reaproveita o carregamento em curso ou concluído.
   Uma falha total não fica guardada indefinidamente.
2. Manter a alternativa no Firestore quando o arquivo estiver ausente,
   inacessível, ilegível ou incompatível. Consultar partituras com marcador
   de publicação e buscar por ID apenas os ancestrais necessários ao
   agrupamento, sem repetir uma leitura quando os caminhos se cruzam.
3. Aplicar a mesma seleção na reconstrução, mantendo a leitura consistente,
   a proteção contra gravações concorrentes e o reaproveitamento das
   revisões. A reconstrução completa continua relendo todas as revisões
   publicadas. Não mudar o formato do arquivo, o cache nem o prazo de
   atualização de até dois minutos da 037.
4. Manter a ordem, os resultados da busca e a restauração de listas em
   **Montar**, inclusive com ancestrais excluídos ou nunca publicados.
   Não incluir dados privados no arquivo nem ampliar permissões. Preservar
   os resultados do modo legado, sem alterar suas consultas.

## Plano

Escopo aprovado. Uma frente em `feat/039-catalog-firestore-reads`, a partir
de `main` (`3495122b8d90`), no checkout desta conversa.

1. Vincular o carregamento às telas que consomem o acervo e compartilhar
   a carga na aba. Verificar a alternativa antes e depois.
2. Restringir a consulta de partituras do cliente e do reconstruidor a
   documentos com ID de revisão publicada. Percorrer os vínculos de
   derivação com a mesma regra nos dois caminhos, mantendo a ordenação
   anterior apesar da mudança de consulta. Não alterar as demais consultas
   por projeto.
3. Separar as medições: registrar nas Functions quantos projetos,
   partituras, ancestrais e revisões foram solicitados por reconstrução;
   contar cargas pelo arquivo e pela alternativa no Analytics existente,
   só com consentimento e sem IDs, termos de busca ou texto de erros. Não
   gravar telemetria no Firestore.

## Acompanhamento

- O carregamento inicia nas rotas de busca. Navegar pela mesma aba
  reaproveita a promessa; uma falha no arquivo e no Firestore libera a
  próxima tentativa.
- A alternativa e a reconstrução consultam `published.revisionId` e usam
  a mesma travessia de ancestrais. A reconstrução preserva a transação de
  leitura e busca apenas `forkedFrom.scoreId` dos ancestrais.
- O evento `catalog_load` registra `result` (`storage`, `firestore` ou
  `unavailable`). Os dois últimos indicam uma tentativa pelo Firestore.
  Registrar `result` como dimensão de evento no GA4 para segmentar os
  resultados. As contagens `reads` das Functions descrevem os documentos
  solicitados pela reconstrução, não a cobrança.

## Validação

- `npm run test:e2e:catalog`, em Chromium com os emuladores `demo-cadernin`:
  conferir a navegação direta para início, **Montar**, **Biblioteca**, um
  artigo e um caderninho.
  Com o arquivo válido ou bloqueado, verificar zero consultas *do acervo*
  fora das duas telas de busca; com arquivo válido, também verificar zero
  consultas do acervo nessas telas. Conferir reuso ao navegar entre elas.
- Comparar a alternativa e a reconstrução com os resultados anteriores em
  dados de demonstração. Incluir ancestrais compartilhados, ausentes e
  excluídos, revisões ausentes e projetos excluídos. Adicionar partituras
  não publicadas e sem descendentes públicos e verificar que não elevam
  a quantidade de documentos de partitura lidos.
- Executar `VITE_USE_EMULATORS=true npm test -- --run`, `npm run test:functions`,
  `npm run lint`, `npx tsc --noEmit` e `git diff --check`. Em staging, validar
  atualização após publicar e despublicar. Em produção, após implantação
  aprovada, comparar leituras, volume de tráfego e frequência de
  reconstrução; a amostra com consentimento indica frequência da
  alternativa, não o total de visitantes afetados.

Validação local: suíte unitária (1.030 testes), suíte de Functions
(89 testes), lint do site e das Functions, TypeScript e `git diff --check`
passaram. A suíte em Chromium confirmou o reuso na aba, o acesso direto a
**Montar** e as consultas do acervo esperadas com o arquivo disponível ou
bloqueado. Os testes das Functions e do Chromium usaram a porta 28081 para
o Firestore porque a 8080 estava ocupada. Implantação, teste de publicação
em staging, entrega do evento no GA4 e comparação das leituras em produção
seguem pendentes.
