---
title: Curadoria dos caderninhos em destaque na página inicial
status: in-progress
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

1. Revisar a [tela e a proposta técnica](DESIGN.md) com busca, lista ordenada
   e controles de ordem acessíveis por teclado. Confirmar o ponto de entrada.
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
- No Storybook e no navegador, revisar seleção, arrastar por mouse, toque e
  teclado, cancelamento, vazio, erro de leitura e falha ao salvar. Testar
  os estados em telas estreitas e largas.

## Execução

Escopo aprovado em conversa: [design da tela](DESIGN.md), com limite de 12
e seleção atual até a primeira gravação. Uma lista salva vazia não usa
a seleção automática.

Base: `461ac647`, branch `feat/016-home-songbook-curation`. Primeiro passo:
validação da escrita no servidor, leitura de caderninhos públicos, tela
de curadoria e integração no carrossel. Validar com emuladores e Storybook.

### Entrega para revisão

- `/curadoria` permite buscar, adicionar, remover e reordenar até 12
  caderninhos. O link **Editar destaques** aparece na página inicial só para
  a conta cadern.in. `saveFeaturedSongbooks` valida a identidade e a
  disponibilidade em uma transação; as regras negam escritas diretas.
- O carrossel omite itens despublicados, excluídos ou de projetos arquivados,
  sem substituir por outros. A página inicial preserva o fallback anterior
  antes da primeira gravação, mas não depois de salvar uma lista vazia.
  `/biblioteca` não usa a seleção.
- Passaram: lint do site e do Functions, `npx tsc --noEmit`,
  `npm run typecheck:storybook`, build do site com configuração demo,
  `npm run build-storybook`, 707 testes unitários, 121 testes de regras
  e 27 testes do Functions.
- Chromium com Auth, Firestore e Functions em `demo-cadernin`: visitante e
  admin de projeto não abriram a tela; a conta configurada salvou a ordem.
  A página anônima refletiu a ordem, a despublicação e a lista vazia;
  a biblioteca manteve os caderninhos fora da seleção. Layouts conferidos
  em 390 e 1280 px.
- `npm run test:storybook`: 275 de 277 stories passaram, incluindo toda a
  curadoria. Duas stories fora da tarefa falharam em asserções de
  visibilidade: `review-request-inbox` e `print-with-fallback`.
- Sem teste em Firebase real. A implantação e a seleção inicial em produção
  continuam como passos do plano 023.

### Ajuste após revisão

Os botões de ordenação deram lugar a uma alça de arraste do `@dnd-kit`.
A ordem muda no rascunho; **Salvar destaques** continua gravando a lista.
Espaço e setas movem pelo teclado, Escape cancela e o foco volta para a alça.
Adicionar e remover usam ícones de mais e de lixeira, com nomes acessíveis
e alvos de 44 px. A lixeira é a mesma do editor de caderninhos.

- Chromium: arraste com mouse e com toque simulado a 390 px, alteração do
  rascunho e gravação via callback de Storybook. As stories também verificam
  confirmação por teclado, foco e cancelamento.
- Lint, tipagem do site e Storybook, builds e `git diff --check` passaram.
  `npm run test:storybook`: 277 de 279 stories passaram, incluindo todas as
  da curadoria; as duas falhas fora do escopo continuam as mesmas.

## Implantação

- Os workflows usam a variável `CADERNIN_UID` do ambiente GitHub tanto no
  site (`VITE_CADERNIN_UID`) quanto nos parâmetros do Functions (`CADERNIN_UID`).
  Para deploy manual, configurar também `CADERNIN_UID` em
  `functions/.env.<project-id>`. Sem o parâmetro no servidor, não há escritas.
- Implantar regras, função e site juntos. Não há migração: a ausência de
  `siteSettings/featuredSongbooks` mantém a seleção automática.
- No ensaio da 023, verificar que não existe projeto com o slug reservado
  `curadoria`. Salvar a seleção inicial depois de publicar o catálogo final;
  conferir ordem e links com a sessão encerrada.
