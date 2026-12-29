---
name: release
description: Conduz uma release do cadern.in, das novidades aos downloads e ao deploy. Use para preparar o changelog desde o último deploy, publicar o plugin do MuseScore ou o Exportador quando necessário e promover main para production.
---

# Publicar uma release do cadern.in

Use o remoto GitHub do projeto e confirme o repositório antes de usar `gh`.
Esta skill descreve o fluxo; peça autorização para abrir e mesclar os PRs
da release e, quando necessário, publicar os artefatos, se a solicitação
atual ainda não autorizar essas ações. Respeite as revisões, os checks e
as proteções das branches e dos ambientes.

## 1. Preparar e mesclar as notas de Novidades

1. Atualize as referências remotas de `main` e `production`. Em Actions,
   identifique o último deploy de produção bem-sucedido pelo workflow
   [`deploy-production.yaml`](../../../.github/workflows/deploy-production.yaml).
   Use o SHA dessa execução, não a ponta de `production`, a data do changelog
   ou a última tag. Se houver um deploy mais recente pendente ou com falha,
   confirme o que está no ar antes de definir a base: uma execução pode
   falhar depois de já ter aplicado migrações ou publicado no Firebase.

   ```sh
   gh run list --workflow deploy-production.yaml --branch production --limit 10 \
     --json databaseId,headSha,status,conclusion,url
   ```

2. Fixe o SHA atual de `main` como `MAIN_SHA` e o SHA implantado como
   `DEPLOYED_SHA`. Use `git log --first-parent --oneline "$DEPLOYED_SHA..$MAIN_SHA"`
   para levantar os PRs integrados a `main` e `git diff "$DEPLOYED_SHA" "$MAIN_SHA"`
   para conferir o que de fato mudou. Leia os PRs relevantes; agrupe mudanças
   relacionadas e não anuncie alterações revertidas ou indisponíveis em
   produção.
3. No topo de [`CHANGELOG.md`](../../../CHANGELOG.md), acrescente as novidades
   com a data prevista da publicação (`AAAA-MM-DD`), agrupadas por assunto,
   em português do Brasil e com links para os PRs de origem (`[#123](…)`).
   Descreva o que muda para quem usa o produto, incluindo correções visíveis.
   Inclua a versão do plugin ou do Exportador se for publicada neste ciclo.
   Esse arquivo é a única fonte editável de **Novidades**: o build do site
   gera `/novidades` a partir dele. Não edite o HTML gerado nem mantenha uma
   segunda cópia das notas.
4. A partir de `main` atualizado, abra um PR de changelog com base em `main`.
   Revise o texto e os links, rode `npm run build` e `git diff --check` e
   confira a entrada e seu link `#AAAA-MM-DD` na página gerada. Mescle o PR
   após a revisão e os checks exigidos. Registre o link do PR.

## 2. Publicar o plugin ou o Exportador, se necessário

Compare cada componente com a última release completa dele, pelas tags
`plugin-v*` e `export-app-v*`. Verifique mudanças entregues no componente,
inclusive em código compartilhado; um deploy do site não publica os
downloads. Se não houver nova versão a publicar, registre o motivo e siga.
Se faltar um ajuste de versão ou de links, inclua-o em um PR para `main` e
mescle antes de disparar a release.

| Componente | Ajustes antes de publicar | Workflow e artefatos esperados |
|---|---|---|
| Plugin do MuseScore | Siga o [guia de contribuição](../../../CONTRIBUTING.md#plugin-do-musescore): alinhe a versão no QML e os dois links de `/plugin`. | [`release-plugin.yaml`](../../../.github/workflows/release-plugin.yaml) → `plugin-v<versão>` com `caderninhoFormatter-<versão>.zip`. |
| Exportador desktop | Confira a versão e os nomes dos downloads em [`src/lib/exporterRelease.ts`](../../../src/lib/exporterRelease.ts). O workflow define a versão do pacote a partir da versão informada. | [`release-export-app.yaml`](../../../.github/workflows/release-export-app.yaml) → `export-app-v<versão>` com DMG, instalador `.exe` e AppImage. |

Use um commit revisado que já esteja em `main`. Confira se a tag e a release
já existem: reaproveite uma publicação completa do commit esperado; se a tag
apontar para outro commit ou a publicação estiver incompleta, investigue antes
de disparar novamente. Dispare o workflow correspondente com
`gh workflow run "$WORKFLOW" --ref main -f "version=$VERSION"` após conferir
que `main` aponta para o commit revisado, **ou** publique a tag correspondente
apontando explicitamente para esse commit. Não use os dois gatilhos.

Acompanhe a execução, confirme o SHA e verifique na release do GitHub que
todos os arquivos esperados foram publicados e batem com os links do site.
O GitHub pode mostrar a release do Exportador antes de o job de macOS terminar.
Não promova links de downloads ausentes; registre os links das releases
confirmadas.

## 3. Promover `main` para `production` e acompanhar o deploy

1. Atualize as referências remotas novamente. Se novos PRs entraram no
   candidato, revise essas mudanças antes de prosseguir: atualize o changelog
   ou os artefatos se necessário. Confira os checks, o deploy de staging do
   candidato e os pré-requisitos de produção aplicáveis, incluindo as
   [migrações](../../../docs/milestones/collab-flow/CI-DATA.md#deployment).
2. Abra ou reutilize o PR com base `production` e origem `main`. Inclua os
   links do changelog, das releases de componentes e da validação em staging.
   Mescle pelo PR com um merge commit para preservar o histórico da promoção;
   confirme que o SHA de `main` continua sendo o revisado antes de mesclar.
3. O push resultante em `production` dispara **Deploy to Firebase (production)**.
   Use o SHA do merge em `production` (`PRODUCTION_SHA`), não o SHA de `main`,
   para localizar a execução. Registre a URL, acompanhe até terminar e faça uma
   verificação rápida no site dos fluxos afetados, inclusive dos downloads
   que mudaram. Após o deploy bem-sucedido, abra **Novidades** pelo rodapé,
   sem login, e confira a entrada prevista e seu link direto
   (`/novidades#AAAA-MM-DD`). Não anuncie a entrada como publicada se o
   deploy falhar.

   ```sh
   gh run list --workflow deploy-production.yaml --branch production \
     --event push --commit "$PRODUCTION_SHA" \
     --json databaseId,headSha,status,conclusion,url
   gh run watch "$RUN_ID" --exit-status
   ```

   Use o `databaseId` da execução encontrada como `RUN_ID`. Se ela não
   aparecer imediatamente, confira Actions antes de considerar um disparo
   manual. Se falhar, reporte a etapa e confira o estado do ambiente antes
   de reexecutar; a falha não desfaz migrações nem publicações anteriores.
4. Feche o acompanhamento com os links do PR de changelog, das releases (ou
   a decisão de não publicar), do PR de produção e da execução, com o resultado
   do deploy e da verificação no site. PR mesclado não significa deploy concluído.
