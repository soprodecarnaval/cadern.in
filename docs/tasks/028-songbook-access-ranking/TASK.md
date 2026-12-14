---
title: Ordenar a Biblioteca por "Mais acessados" com dados do analytics
status: open
type: feature
milestone: carnaval-2026
---

# 028 — Ranking de acessos dos caderninhos

Issue: #500.

## Objetivo

A Biblioteca deve poder ordenar os caderninhos publicados pelos mais
acessados. Os acessos vêm do analytics que já medimos
([025](../025-analytics/TASK.md)), sem uma escrita no banco a cada visita.

## Contexto

A primeira versão (#508, removida antes do merge) chamava uma função a cada
visita a um caderninho e incrementava `songbookStats/{id}` no Firestore. A
Biblioteca lia a coleção inteira a cada visita. O custo cresce com o tráfego
(uma função e duas operações por visita) e com o catálogo (N leituras por
visita à Biblioteca).

```
Antes (#508, descartado)
  visita ao caderninho ──callable──▶ recordSongbookAccess ──▶ songbookStats/{id} += 1
  visita à Biblioteca  ──getDocs──▶ songbookStats/*            (N leituras)
```

```
Agora
  visita ao caderninho ──evento view_songbook {songbook_id}──▶ GA4 (com consentimento)

  1× por dia (onSchedule, só produção)
    refreshSongbookRanking ──runReport──▶ GA4 Data API
          └──set──▶ _meta/songbookRanking { counts, windowDays, updatedAt }

  visita à Biblioteca ──getDoc──▶ _meta/songbookRanking         (1 leitura)
```

## Decisões

- **Fonte dos dados: GA4.** O GA4 já recebe as visitas de quem aceita o aviso
  de consentimento. Uma função agendada lê os totais pela GA4 Data API uma vez
  por dia e grava um único documento.
- **Identificar o caderninho pelo id, não pelo caminho.** A página pública
  envia um evento `view_songbook` com `songbook_id` pelo mesmo `AnalyticsSink`
  das visitas. Caminhos mudam quando o slug do projeto ou do caderninho muda;
  o id não.
- **Um documento para a Biblioteca.** `_meta/songbookRanking` guarda
  `counts: { [songbookId]: number }`, `windowDays` e `updatedAt`. Leitura
  pública (`get`), escrita só pela função.
- **Só caderninhos publicados.** A função descarta ids de rascunhos,
  apagados ou desconhecidos antes de gravar.
- **Sem dados, "Mais recentes".** Se o documento não existir ou não carregar
  (staging, local, falha), a ordem cai para os mais recentes, como empates.

## Requisitos e plano

1. **Evento no cliente.** Adicionar `songbookView({ songbook_id, page_path })`
   ao `AnalyticsSink` (só Firebase; o Cloudflare não tem eventos) e dispará-lo
   uma vez quando `SongbookPageView` carrega um caderninho publicado. Nada é
   enviado sem consentimento ou em builds sem `VITE_ANALYTICS`.
2. **Função agendada.** `refreshSongbookRanking` (`onSchedule`, diária) usa
   `@google-analytics/data` para somar `eventCount` de `view_songbook` por
   `customEvent:songbook_id` na janela escolhida, filtra os publicados e grava
   `_meta/songbookRanking`. Sem o parâmetro do ID da propriedade GA4
   configurado, não faz nada (staging e emuladores).
3. **Regras.** Permitir `get` em `_meta/songbookRanking`; nenhuma escrita
   pelo cliente.
4. **Biblioteca.** `LibraryPage` lê o documento junto com os caderninhos;
   `LibraryPageView` mostra "Mais acessados" e ordena por contagem, empates
   dos mais recentes aos mais antigos.

## Configuração fora do código (produção)

1. No GA4, registrar `songbook_id` como dimensão personalizada de evento.
   Sem isso a Data API não agrupa por ela.
2. Dar acesso de Leitor na propriedade GA4 à conta de serviço das Functions.
3. Ativar a Google Analytics Data API no projeto do GCP.
4. Definir o ID numérico da propriedade GA4 (não o `G-…`) como parâmetro da
   função.

## Limitações aceitas

- Só conta quem aceitou o analytics. Para ordenar, importa a proporção.
- O GA4 processa os dados com 24–48 h de atraso; a ordem muda uma vez por dia.
- Staging e local não têm dados: "Mais acessados" mostra os mais recentes.
- A contagem começa com o deploy do evento, salvo se houver backfill (ver
  questões em aberto).

## Validação

- Vitest: o evento é enviado uma vez por carregamento, só com consentimento e
  só para caderninhos publicados; a ordem com contagens, empates e sem dados.
- Emuladores (Functions): com o cliente GA4 simulado, a função grava só
  publicados, substitui o ranking anterior e não faz nada sem configuração.
- Regras: qualquer um lê `_meta/songbookRanking`; ninguém escreve.
- Storybook: `Screens/Library` com "Mais acessados" (com e sem contagens).
- Produção: conferir o evento no DebugView do GA4 e o documento depois da
  primeira execução.

## Questões em aberto

1. **Janela:** todo o histórico ou os últimos N dias? Proposta: 90 dias.
2. **Forma do evento:** um `view_songbook` próprio (proposta) ou um parâmetro
   `songbook_id` no `page_view`?
3. **Ordem padrão:** "Mais acessados" vira a ordem padrão da Biblioteca?
4. **Backfill:** na primeira execução, somar visitas antigas por `page_path`,
   mapeadas aos slugs atuais?
