---
title: Revisar novas versões antes de atualizar o caderninho
status: completed
type: feature
milestone: collab-flow
---

# 029 — Revisar novas versões antes de atualizar o caderninho

## Objetivo

Hoje, “Atualizar todas (N)” na página de detalhes do caderninho fixa todas as
partituras desatualizadas na versão mais recente e salva uma nova versão do
caderninho em um clique, sem comparação. Isso deve virar um modal que lista as
partituras com nova versão, com links para a versão do caderninho e para a mais
recente, e deixa quem administra marcar quais atualizar.

Mockup interativo: [mockup.html](mockup.html).

## Requisitos

- O botão “Atualizar todas (N)” passa a ser “Novas versões (N)”. Ele só abre o
  modal e não salva nada. Aparece nas mesmas condições de hoje: versão atual do
  caderninho, `canRepinSongbook(role)` e pelo menos uma partitura com nova
  versão (`hasNewerVersion`).
- O modal “Partituras com nova versão” lista essas partituras na ordem do
  caderninho, com número, título e compositor. Cada linha mostra:
  - “No caderninho”: rótulo da versão fixada (`songbookScoreVersionLabel`),
    data de envio e quem enviou, com link para `scoreRevisionPath`;
  - “Mais recente”: o mesmo para `latestRevisionId`, mais “N versões depois”
    quando a diferença de `revisionNumber` for maior que 1;
  - a nota da versão mais recente (`notes`), se houver, e a etiqueta
    “só reformatação” quando `kind === "reformat"`.
- Os dois links abrem em outra aba (`target="_blank"`, `rel="noopener"`), com
  nome acessível que indique a partitura e a versão.
- Cada linha tem uma caixa de seleção, todas desmarcadas ao abrir. O título da
  partitura é o rótulo da caixa. Não há “marcar todas”.
- Campo opcional “O que mudou nesta versão? (opcional)”, como em “Salvar
  versão” do editor. Enquanto vazio, o placeholder mostra a nota automática das
  marcadas (`atualiza: <títulos>`); vazio ao salvar, essa nota é usada.
- Rodapé: “Nenhuma marcada.” ou “N de M marcadas”, “Cancelar” e “Atualizar N”.
  “Atualizar” fica desabilitado sem seleção e durante o envio.
- “Atualizar N” cria **uma** versão do caderninho com as partituras marcadas
  fixadas na versão mais recente. Depois de salvar, o modal continua aberto,
  mostra “Caderninho salvo como versão #N: <títulos>.”, tira da lista as
  atualizadas, limpa seleção e nota, e a página recarrega ao fundo. Sem
  partituras restantes, mostra “Todas as partituras estão na versão mais
  recente.” e só “Fechar”.
- Em erro, nada muda: a seleção e a nota ficam e aparece “Não foi possível
  salvar. Nada foi alterado; tente de novo.”
- Durante o carregamento dos dados das versões mais recentes, mostrar estado de
  carregamento; se falhar, mensagem de erro com nova tentativa.
- Na tabela de conteúdo, sai o botão “atualizar” de cada linha. Para quem pode
  atualizar, o selo “nova versão” abre o modal, rola até a partitura, destaca a
  linha e foca a caixa dela, sem marcá-la. Para os demais revisores, o selo
  continua um link para a partitura.
- Partituras de outros projetos aparecem como as demais; só o rótulo da versão
  traz o projeto, como já acontece.
- Não há desfazer.

### Fora do escopo

- Visualização lado a lado ou diff de partituras.
- Detectar conflito com outra versão do caderninho salva ao mesmo tempo
  (comportamento atual de `createSongbookRevision` mantido).
- Mudanças em regras do Firestore, Functions ou modelo de dados.

## Arquitetura

```
Antes
SongbookManagePageView
 ├─ [Atualizar todas (N)] ──▶ handleRepin(todas) ──▶ createSongbookRevision
 └─ SongbookContents
     └─ linha: (nova versão → scorePath) [atualizar] ──▶ handleRepin([id])

Depois
SongbookManagePageView
 ├─ [Novas versões (N)] ──▶ abre modal (focusScoreId = null)
 └─ SongbookContents
     └─ linha: (nova versão) ──▶ abre modal (focusScoreId = id)
SongbookNewVersionsModal (components/songbooks/new-versions)
 ├─ carrega getScoreRevision(scoreId, latestRevisionId) por partitura
 │   e getProjectMembers(projectId) para nomes
 └─ SongbookNewVersionsModalView (seleção, nota, estados)
       └─ onSave(ids, note) ──▶ repinnedContent(rev, items, ids, note)
                                 ──▶ createSongbookRevision (uma versão)
```

- `repinnedContent` ganha `note?: string`: usa a nota aparada quando não vazia,
  senão a automática. Extrair `repinNote(titles)` para o placeholder usar a
  mesma regra.
- A view é pura (linhas já resolvidas, `onSave`, `onClose`, estado de
  carregamento/erro) e tem stories. O wrapper conectado recebe os serviços
  da página (`getScoreRevision` já existe nela; acrescentar
  `getProjectMembers`).
- Quem enviou: nome dos membros do projeto do caderninho, como em
  `ScoreRevisionListView`. Sem nome conhecido (ex.: partitura de outro
  projeto), mostrar só a data.
- `handleRepin` passa a receber a nota e a devolver a versão criada (número),
  para a mensagem de sucesso. O recarregamento da página não pode desmontar o
  modal.
- Estilos com o átomo `Modal` (`brand-modal`), `Button`, `Badge`, `Checkbox`/
  `Choice` e `Input` existentes; sem variantes novas.

## Plano

Um único fluxo, uma branch: `feat/029-songbook-new-versions-modal`, a partir
do commit de planejamento (ver Execução). Um commit por passo concluído.

1. `repinnedContent` com nota opcional e `repinNote`, com testes em
   `src/lib/songbook.test.ts` (nota manual, nota vazia/espaços, títulos).
2. `SongbookNewVersionsModalView` + stories em `Components/SongbookNewVersionsModal`:
   padrão (nada marcado, botão desabilitado), marcação e nota automática no
   placeholder, salvando, erro mantendo seleção, salvo com restantes, todas
   atualizadas, carregamento, erro de carregamento, foco inicial em uma
   partitura, reformatação e partitura de outro projeto. `play` verifica que
   `onSave` recebe só as marcadas e a nota.
3. Wrapper conectado e integração na página: botão “Novas versões (N)”, selo
   abrindo o modal na partitura, remoção do “atualizar” por linha e do
   “Atualizar todas”. Atualizar stories de `Screens/SongbookManagePage` com
   fixture de partituras desatualizadas (dono vê o botão, selo abre o modal,
   revisor sem permissão vê o link).
4. Verificação visual no navegador (1200 px e 390 px, foco, cores forçadas) e
   atualização de `docs/APP_FLOWS.md` se a jornada de atualização estiver
   descrita.

## Critérios de aceite

- Nenhum clique na página salva versão do caderninho sem passar pelo modal com
  ao menos uma partitura marcada.
- Abrir o modal nunca marca partituras.
- Salvar N partituras cria exatamente uma versão, com a nota digitada ou a
  automática.
- Os links levam às páginas das duas versões certas em outra aba.
- Teclado: abrir, navegar, marcar, escrever a nota, salvar e fechar sem mouse;
  foco volta ao botão que abriu o modal.

## Validação

- `VITE_USE_EMULATORS=true npm test -- --run src/lib/songbook.test.ts`
- `npm run typecheck:storybook`, `npm run lint`, `npx tsc --noEmit`,
  `git diff --check`
- `npm run storybook` + `npm run test:storybook` (Chromium)
- Inspeção visual das stories novas e alteradas.

## Execução

- Plano aprovado por brunoro em 2026-12-19, incluindo o commit destes
  documentos, a branch e a worktree abaixo.
- Origem: `main` em `2ce3415a34a2fa7412fa1ec21cdde8ae345c68ac`.
- Coordenação: `docs/029-songbook-new-versions-modal` (este documento).
- Fluxo único: worktree
  `/Users/beise/soprodecarnaval/cadern.in/.delta/worktrees/jf4xvn0wjfjq/cadern.in-029`,
  branch `feat/029-songbook-new-versions-modal`, criada no commit de
  planejamento. Escopo: todo o plano acima.
- PR futuro para `main`. Push, PR e merge exigem autorização separada.

### Checkpoints

O agente do fluxo registra aqui o passo atual, evidências de validação,
decisões/desvios, bloqueios e próximo passo, nos commits de cada passo. Não
marca a tarefa como `completed`.

- Implementação feita nesta checkout, a pedido de brunoro, em vez da
  worktree separada (removida sem alterações).
- Passo 1 concluído: `repinNote` e nota opcional em `repinnedContent`; 17
  testes de `src/lib/songbook.test.ts` passam.
- Passo 2 concluído: `SongbookNewVersionsModalView`, wrapper conectado e 9
  stories em `Components/SongbookNewVersionsModal`.
- Passo 3 concluído: “Novas versões (N)” e o selo “nova versão” abrem o modal;
  saem “Atualizar todas” e o “atualizar” por linha. Stories da página:
  `NewerScoreRevision`, `…Save`, `…Badge`, `…Reviewer`.
- Passo 4: conferido no Chromium a 1200 px e 390 px, foco no selo e na caixa,
  retorno do foco ao fechar e cores forçadas. `docs/APP_FLOWS.md` não descreve
  esse fluxo; sem mudança.
- Desvios: a etiqueta é “reformatação” (como na lista de versões da
  partitura), não “só reformatação”; depois de salvar, “Cancelar” vira
  “Fechar”.
- Validação: lint, `tsc --noEmit`, `typecheck:storybook`, `git diff --check`,
  17 testes de `songbook.test.ts`; `test:storybook` com 331/359. As 28 falhas
  não vêm desta tarefa: 27 por falta de `browser-score/manifest.json`
  (artefato gerado, ausente nesta checkout) e
  `Screens/PublicProjectPage/PrintWithFallback`, que falha também sem estas
  mudanças.
- Próximo: revisão local do planejador.

## Aceite

Aceita pelo planejador em 2026-12-19, com autorização de brunoro, na ponta
`e23b41af` de `feat/029-songbook-new-versions-modal` (`main` em `2ce3415a`
como base). Não publicada: push, PR e merge ainda dependem de autorização.

- Revisão local de `2ce3415a..e23b41af`. A revisão achou que uma falha ao
  ler a versão criada ou ao recarregar a página mostrava “Nada foi alterado”
  com a versão já salva; corrigido em `e23b41af`, com a story
  `NewerScoreRevisionSavedReadFails`, que falha sem a correção.
- Validação na ponta aceita: lint, `tsc --noEmit`, `typecheck:storybook`,
  `git diff --check`, 17 testes de `songbook.test.ts`; `test:storybook` com
  332/360, incluindo as 39 stories do modal e da página. As 28 falhas são
  as mesmas de antes e não vêm desta tarefa (ver Checkpoints).
- Limites: o retorno do foco ao selo “nova versão” não foi conferido no
  navegador (só a partir do botão “Novas versões”); nada foi testado contra o
  Firebase real. Abrir com `?versao=` igual à versão atual ainda recarrega a
  versão antiga depois de salvar, como antes desta tarefa.
