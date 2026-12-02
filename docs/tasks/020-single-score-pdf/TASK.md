---
title: Baixar PDF de uma partitura individual
status: open
type: feature
milestone: ux-improvements
priority: P3
---

# 020 — PDF de uma partitura

## Objetivo

Adicionar um botão para baixar o PDF de uma partitura na própria tela, sem
precisar montar, editar ou baixar um caderninho inteiro.

Marco: [melhorias de experiência de uso](../../milestones/ux-improvements/PLAN.md).

## Estado atual

As telas de detalhe atual e de revisão específica compartilham a visualização
da partitura. `ScoreDisplayView` já oferece **Imprimir arranjo** dentro de
**Arranjo completo**, quando há SVGs da grade. A ação usa `createArrangementPdf`
e não cobre a parte selecionada. A exportação dos caderninhos é separada.

## Requisitos

- Oferecer **Baixar PDF** na área de ações da partitura, sem exigir abrir a
  prévia do arranjo. Deixar claro qual conteúdo será exportado.
- Usar a revisão que a pessoa está vendo, incluindo a URL de uma revisão
  histórica. Respeitar as permissões de visualização já vigentes e não buscar
  arquivos de outra revisão como substituição.
- Incluir todas as páginas na ordem original, com um nome de arquivo que
  identifique a partitura e, se aplicável, a parte. Dar feedback durante a
  geração. Se faltar uma página ou falhar a leitura, não baixar um PDF parcial
  e permitir tentar de novo.
- Preservar a prévia do arranjo e a exportação de caderninhos.

## Plano proposto

1. Confirmar o conteúdo inicial. Proposta: um botão que oferece **Arranjo
   completo** quando houver grade e **Parte selecionada** quando houver páginas
   dessa parte. Não exigir grade para baixar uma parte de uma versão antiga.
2. Reaproveitar o caminho de PDF que já consome SVGs, sem reexportar o `.mscz`.
   Definir estados com stories e evitar dois fluxos independentes para baixar
   a grade na mesma página.
3. Testar a geração no detalhe público e em uma revisão específica com acesso.

## Validação

- Conferir conteúdo, número e ordem das páginas em PDFs de uma partitura
  multipágina, de uma revisão antiga e de uma versão que só tem partes.
- Cobrir falta de SVGs, erro em uma página, tentativa repetida, teclado e
  layout estreito. Conferir que os PDFs de caderninhos continuam funcionando.

## A confirmar

O botão deve oferecer a grade, a parte selecionada, ou ambos? Um PDF reunindo
todas as partes não faz parte da proposta inicial.
