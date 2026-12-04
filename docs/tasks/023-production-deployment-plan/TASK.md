---
title: Planejar a implantação do catálogo em produção
status: open
type: maintenance
milestone: collab-flow
priority: P0
---

# 023 — Plano de implantação em produção

## Objetivo

Preparar um plano executável para implantar o fluxo colaborativo e levar a
produção as correções aprovadas do catálogo em staging, sem substituir os
dados de produção nem importar projetos de usuários criados em staging.
Esta tarefa prepara o plano; não autoriza deploy nem escritas em produção.

Marco: [migração e lançamento](../../milestones/collab-flow/007-data-migration.md).
Complementa o [runbook de produção](../../milestones/collab-flow/DEPLOY.md)
e suas [regras de execução em CI](../../milestones/collab-flow/CI-DATA.md).

## Escopo da primeira implantação

- A [curadoria do carrossel (016)](../016-home-songbook-curation/TASK.md)
  é requisito de lançamento. Incluir a tela e a autorização no deploy.
  Definir e salvar a seleção inicial com a conta cadern.in sobre o catálogo
  publicado final, e conferir a ordem em uma sessão anônima antes da abertura.
- O envio pelo Exportador desktop no Linux fica fora desta primeira
  implantação. A [correção do AppImage (021)](../021-linux-exporter-appimage/TASK.md)
  continua aberta, mas não bloqueia o lançamento.

## O que deve ser levado

| Dado | Como chegar a produção |
|---|---|
| Partituras deduplicadas | Reaplicar as decisões aprovadas da [019](../019-identical-score-fork-sweep/TASK.md), conferindo as revisões exatas, pins, linhagem e referências afetadas. |
| Nomes personalizados | Levar os títulos escolhidos para projetos e caderninhos por ID estável, sem derivar novos slugs nem quebrar links. |
| Capas adicionadas aos caderninhos | Copiar os arquivos aprovados por instrumento para o bucket de produção, verificar conteúdo e acesso, e só então gravar as referências em uma revisão do caderninho. Preservar entradas, pins e configurações de impressão. |
| Correções de metadados das partituras | Levar as correções manuais já aprovadas e o manifesto da [022](../022-score-metadata-normalization/TASK.md), sem sobrescrever mudanças independentes em produção. |

## Limites da promoção

- Só promover dados de projetos em que o UID cadern.in de **staging** tem
  papel `owner`. Verificar o papel no documento de membro, não em `memberIds`,
  pelo nome do projeto ou pelo papel `admin`. Mapear o UID da conta cadern.in
  para o UID configurado em produção onde a identidade precisar ser gravada.
  Colaboradores não tornam um projeto inelegível por si só, nem são importados
  com ele. Separar casos com co-propriedade, dados de teste ou divergências
  para revisão explícita.
- Não importar projetos de outros usuários criados em staging, contas Auth,
  membros, convites ou dados de teste. Preservar projetos, contas e conteúdo
  que já existem apenas em produção. Uma referência a um projeto excluído
  da promoção bloqueia o item até ser resolvida, em vez de trazer o projeto
  por dependência.
- Usar produção como base e aplicar um conjunto explícito de mudanças
  revisadas. Não inverter `cloneData.ts`: ele substitui o destino e proíbe
  produção. Não usar o script de purga de staging como filtro de promoção.

## Plano proposto

1. Fixar o commit candidato e inventariar, em modo somente leitura, recursos,
   versão do esquema, flags, projetos elegíveis e divergências entre
   ambientes. Não presumir que o estado atual é o do último ensaio documentado.
   Preparar a 016 em paralelo ao inventário e às varreduras de dados.
2. Preparar um manifesto de promoção com inclusões, exclusões, IDs, versões,
   valores esperados e novos, objetos de Storage e dependências. Comparar
   contra o estado esperado de produção **depois** das migrações necessárias.
   O preparo P0 começa já; a aprovação final da promoção depende dos resultados
   das tarefas 019 e 022. Não truncar o escopo nem sobrescrever conflitos
   silenciosamente se esses resultados atrasarem.
3. Ensaiar sobre uma cópia isolada de produção, sem substituir o staging que
   contém as edições. Validar o caminho de migração e reaplicar o manifesto.
   Incluir a configuração inicial do carrossel depois de montar o catálogo
   publicado. Registrar ordem, responsáveis, janela, critérios para seguir ou
   abortar e evidências de que a reversão funciona.
4. Para a janela aprovada, planejar pausa de escritas e triggers, backups
   verificados de Firestore, Storage e Auth, migrações de dataset pendentes
   executadas separadamente com alvo explícito, aplicação do manifesto e
   deploy pelo workflow de produção. Definir quando ativar as flags, refazer
   os marcadores de publicação e reabrir escritas depois dos testes de
   sanidade. O CI não aplica migrações de dataset. Se a verificação falhar,
   manter a pausa e reverter código e dados conforme a fase, inclusive novas
   escritas que um restore de Firestore sozinho não remove.

### Ativação e remoção das flags

Primeiro, validar o mesmo comportamento em staging e depois em produção.
As variáveis abaixo são lidas no build; mudar o valor no GitHub não altera
um site já publicado.

| Variável de deploy | Valor alvo |
|---|---|
| `FEATURE_FLAG_COLLAB_FLOW` | `true`, após conferir as migrações e o catálogo do ambiente |
| `FEATURE_FLAG_BROWSER_UPLOAD` | `default`, após validar o fluxo de envio e decidir o papel do Exportador |
| `FEATURE_FLAG_SMART_FORMATTING` | `true`, junto com o envio pelo navegador |
| `FEATURE_FLAG_CUSTOM_AUTH_EMAIL` | `true`, após configurar o segredo SMTP e implantar a função ([guia de e-mails](../../email-templates/README.md)) |

O ensaio em staging cobre login, confirmação e recuperação com e-mails
reais, convites, permissões, envio e reformatação, busca, PDFs e links antigos.
Usar as mesmas verificações no lançamento em produção. Só depois remover
as flags e os caminhos alternativos que deixaram de ser necessários. A
remoção das flags não autoriza descartar dados legados, regras de
compatibilidade ou o Exportador; o [plano de migração](../../milestones/collab-flow/007-data-migration.md)
trata essas mudanças separadamente.

## Validação

- No ensaio, conferir que só projetos elegíveis entram, incluindo um com
  colaboradores. Confirmar que projetos de outros usuários e contas de teste
  de staging não são importados e que dados exclusivos de produção não mudam.
- Conferir nomes, capas no leitor e no PDF, metadados na busca, links,
  linhagem e pins afetados pela deduplicação. Usar os arquivos no bucket de
  destino; nenhum link de capa ou asset promovido deve depender de staging.
- Confirmar que apenas a conta cadern.in pode abrir a tela e salvar a seleção
  do carrossel; conferir os caderninhos e a ordem na página inicial anônima.
- Simular uma divergência após o dry run, uma falha parcial, reexecução e
  reversão. Documentar as verificações públicas e autenticadas de biblioteca,
  leitura, PDF, publicação e dos fluxos de envio incluídos no lançamento.

## A confirmar

Fechar a lista de projetos e alterações aprovadas, o tratamento dos casos
de co-propriedade e a janela de manutenção. Confirmar quando o
[envio pelo navegador](../015-browser-score-upload/TASK.md) deixa de mostrar o
Exportador como alternativa, e quem autoriza a execução após o ensaio.
