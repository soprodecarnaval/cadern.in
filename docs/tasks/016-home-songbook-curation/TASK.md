---
title: Curadoria dos caderninhos em destaque na página inicial
status: open
type: feature
milestone: collab-flow
priority: P1
---

# 016 — Curadoria do carrossel da página inicial

## Objetivo

Permitir que apenas a conta cadern.in escolha quais caderninhos aparecem no
carrossel de `/`, e em que ordem, sem editar código nem fazer um deploy.

Marco: [fluxo colaborativo](../../milestones/collab-flow/PLAN.md).
Requisito da [primeira implantação em produção (023)](../023-production-deployment-plan/TASK.md).

## Estado atual

`LandingPage.tsx` pede até 12 resultados a `getPublishedSongbooks`. O limite
é aplicado antes da ordenação por data, então a seleção depende dos IDs dos
documentos. `/biblioteca` usa a mesma consulta sem limite.

## Requisitos

- Oferecer uma tela para selecionar, remover, reordenar e salvar caderninhos
  publicados de qualquer projeto. A ordem salva é a exibida; sem duplicatas.
- Restringir a tela e a escrita no backend à conta cadern.in. Usar o UID
  configurado para o ambiente como referência de identidade, com verificação
  no servidor ou nas regras. `VITE_CADERNIN_UID` pode orientar a interface,
  mas não autoriza uma escrita. Ser administrador de um projeto não dá acesso.
- O público continua podendo ler o carrossel. Se um item selecionado for
  despublicado ou excluído, ele some da página inicial sem expor dados privados
  e sem substituição automática. A tela de curadoria deve permitir removê-lo.
- Preservar capas, links públicos e o catálogo completo de `/biblioteca`.

## Plano proposto

1. Propor uma tela com busca, prévia da lista ordenada e controles de ordem
   acessíveis por teclado. Confirmar onde a conta cadern.in encontra a tela.
2. Usar uma configuração de destaque com uma lista ordenada de IDs, separada
   dos documentos de publicação. Definir a autorização, a validação e a
   diferença entre configuração ainda inexistente e lista salva vazia.
3. Ligar a tela à configuração e o carrossel aos itens ainda públicos. Atualizar
   `docs/APP_FLOWS.md` com a nova rota e suas permissões.

## Validação

- Nos emuladores, a conta cadern.in salva; visitante, usuário comum e admin de
  projeto não acessam a tela por URL direta nem alteram a seleção pelo backend.
- Em uma sessão anônima, conferir seleção e ordem após recarregar, remoção de
  itens despublicados/excluídos e catálogo completo na biblioteca.
- No Storybook, revisar seleção, ordem por teclado, vazio, erro de leitura e
  falha ao salvar. Testar os estados em telas estreitas e largas.

## A confirmar

Proposta: manter o limite de 12 e a seleção atual até a primeira gravação.
Uma lista salva vazia não deve voltar a mostrar a seleção automática.
