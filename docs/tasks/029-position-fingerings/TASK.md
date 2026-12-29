---
title: Adotar piratas por posição
status: in-progress
type: feature
milestone: musescore-plugin
---

# 029 — Adotar piratas por posição

## Objetivo

Usar posições de 1 a 7 por padrão no plugin do MuseScore e migrar um
caderninho existente para novas versões das partituras, com uma opção de
impressão de transição para trompete.

## Plugin do MuseScore

- O plugin de distribuição (`plugin/`) usa posições em todos os metais que já
  suporta. No trombone, a posição da vara e a opção dinâmica não mudam.
- A opção «Usar digitação de pistos» restaura as combinações de pistos para os
  instrumentos valvulados. A correspondência entre combinações e posições segue
  a do editor no navegador: de 0 → 1 a 123 → 7, sem mudar a tessitura do plugin.
  Isso também corrige a exceção da tabela antiga de tuba: o pistão 1 passa a
  corresponder à posição 3 em toda a tabela.
- Ao adicionar piratas, o plugin carimba cada partitura com a propriedade
  `cadernin-pirata` (`valves` ou `positions`); ao limpar, apaga o valor. O site
  só usa o carimbo quando a digitação serve para os dois piratas (só 1, 2 e 3).
  Vale a partir da próxima versão do plugin, ainda não lançada.
  Antes de lançar, conferir no MuseScore, com «todas as partes», se o valor
  fica salvo na partitura e em cada parte.
- O código do plugin entrou na [PR #522](https://github.com/soprodecarnaval/cadern.in/pull/522).
  A [PR #524](https://github.com/soprodecarnaval/cadern.in/pull/524) atualizou
  o ZIP e a página de download para 3.4.0 em `main`. A conversão do caderninho
  não altera o plugin, a pasta histórica `plugins/` nem o ZIP.

## Conversão de caderninho

A ação atua no mesmo caderninho, sem criar outra cópia ou mudar sua URL. Cada
execução concluída salva novas versões das partituras reformatadas e gera
uma nova versão do caderninho com as fixações correspondentes. Nenhuma
versão anterior é sobrescrita.

```text
v1 do caderninho: base registrada na primeira conversão
  ├─ 1ª execução, a partir das versões fixadas em v1 → v2 das partituras → v2 do caderninho
  └─ 2ª execução, a partir da origem de cada conversão e das versões
     fixadas depois dela → v3 das partituras → v3 do caderninho
```

### Requisitos

- Registrar como base a última versão do caderninho anterior à primeira
  conversão bem-sucedida. A base identifica a conversão (o pirata antigo das
  partes guarda essa origem), mas não limita as músicas convertidas.
- Em cada rodada, reformatar a versão fixada de cada música. Se ela já for uma
  conversão (`positionConversion`), ler a versão de origem registrada nela,
  na própria partitura ou na partitura de que ela deriva; nunca converter a
  saída de outra rodada nem a versão mais recente da partitura. Conversões
  gravadas antes desse campo usam a fixação da base. O histórico continua
  linear: v3 sucede v2.
- Usar a versão corrente para montar a saída. Preservar seções, ordem, capas
  e configurações de impressão. Reformatar só as músicas que ainda estão no
  caderninho, inclusive as adicionadas depois da base. Não recolocar músicas
  removidas. Manter as fixações cuja versão de origem não se encontra (uma
  conversão antiga sem `positionConversion` fora da base) e listá-las como não
  convertidas.
- Se o caderninho já estiver publicado, a nova versão corrente fica pública
  assim que a conversão termina. Avisar disso antes da confirmação. Não mudar
  o estado de publicação nem criar um fluxo separado de rascunho.
- Reusar a reformatação existente para as partes valvuladas com pirata.
  Preservar partes sem pirata por escolha explícita, trombone de vara,
  instrumentos não valvulados, metadados e demais configurações. Manter as
  posições 8–12 da extensão grave da tuba. Gerar SVGs novos sem regravar os
  piratas no `.mscz` baixável. Para partituras de outro projeto, seguir o fluxo
  de reformatação existente, que usa a cópia da partitura no projeto de destino.
- **Trompete:** a parte por posição fica em **Trompete**, o instrumento padrão.
  **Trompete (pirata antigo)** aparece como opção adicional no leitor e como
  aba nas páginas da partitura e usa a parte da base exatamente como estava.
  Não é um instrumento
  selecionável no envio comum. Vale para qualquer caderninho que fixe a versão
  convertida, mesmo se a conversão foi feita em outro. **Duplicar** mantém a
  variante antiga, que vem com as versões fixadas, mas não leva a base de
  conversão. (Decisão de 2026-12-24; antes, só o caderninho que fez a conversão
  mostrava a variante.)
- **Versões seguintes:** **Reformatar** uma versão convertida leva adiante o
  pirata antigo de cada trompete (pareado pelo nome da parte) e
  `positionConversion`, também em reformatações sucessivas e na cópia de uma
  partitura de outro projeto. A versão grava `reformatOf`, para uma nova
  conversão não a confundir com a saída de uma execução interrompida. Se a
  reformatação volta para pistos ou para a digitação do arquivo, nada é levado:
  a música volta a contar como não convertida. **Enviar nova versão** não leva
  o pirata antigo, porque a música pode ter mudado.
- **Impressão:** para Trompete, escolher o **Verso das páginas** em
  **Configurações de PDF e impressão**: **Página de número** ou **Pirata
  antigo**. A escolha fica salva na versão do caderninho e só vale quando
  alguma música fixada tem o pirata antigo. **Pirata antigo** gera um PDF de frente e verso mesmo se a página
  de número no verso estiver desativada: partitura por posição na frente, parte
  correspondente da base atrás, no lugar da página de número. Vale para o PDF
  do leitor e para **Imprimir teste**. Não oferecer um PDF avulso de
  **Trompete (pirata antigo)**. Outros instrumentos mantêm o fluxo e as opções
  de impressão atuais, incluindo a página de número no verso.

### Banner e configuração do verso

O botão **Refazer piratas por posição** e o modal de confirmação saíram de
**Gerenciar**. No lugar deles:

```text
antes                                   depois
Gerenciar                               Gerenciar
 [Refazer piratas por posição]           ┌ 🏴‍☠️ A mudança para o novo pirata é ┐
        │                                │ totalmente automática!              │
        ▼                                │ [Converter N músicas] [O que muda?] │
 modal: aviso, progresso, resultado      │ progresso · Cancelar · resultado    │
                                         └─────────────────────────────────────┘
Imprimir teste                          Configurações de PDF e impressão
 [x] Pirata antigo no verso              Trompete · Verso das páginas
                                          (•) Página de número  ( ) Pirata antigo
```

- O banner aparece na versão atual de caderninhos com partes de trompete, tuba
  ou bombardino que ainda estão no pirata antigo, para administradores e
  editores, quando o envio pelo navegador está ativo. Editores veem o texto e
  **Peça a um administrador do projeto para converter este caderninho.**
- **O que muda?** abre a explicação no próprio banner: tabela de pistos e
  posições, o que muda e o que não muda, o que continua disponível, a nova
  versão (e que ela fica pública se o caderninho estiver publicado), o tempo
  estimado e o link para o
  [artigo](../../../src/articles.ts) `/artigos/novo-pirata-trompete`.
- **Converter N músicas** começa direto, sem modal: progresso, **Cancelar**,
  erros e resultado ficam no banner.
- Depois da conversão, o cabeçalho mostra o selo **🏴‍☠️ pirata novo**. Se
  músicas forem adicionadas depois, o banner volta listando as que ainda estão
  com o pirata antigo.
- Uma nova rodada converte só as músicas pendentes: sem `positionConversion`
  nem parte com `legacyTrumpet`, e com alguma parte de trompete, tuba ou
  bombardino em pistos ou sem pirata identificado (ver **Pirata de cada
  parte**).
- Para administradores, o selo é um botão que reabre o banner com
  **Reconverter todas as músicas** (opção `redo` de `convertSongbook`): refaz
  todas a partir do pirata antigo, por exemplo depois de uma melhoria na
  formatação, com o mesmo progresso e resultado. Para editores, o selo é só
  texto.
- Músicas com pistos sem marca de digitação verificada (falso positivo) ficam
  fora desta etapa.
- O artigo passou a citar tuba e bombardino; o título continua o mesmo.

### Plano revisto sobre `main` em `e2e05ad3`

1. **Provar o reaproveitamento da reformatação.** Extrair do fluxo
   [Reformatar](../015-browser-score-upload/TASK.md) o carregamento da versão
   fixada, o mapeamento das partes e a renderização, sem duplicar a lógica da
   tela `Enviar`. Usar MusicXML com mapa de partes quando disponível; em
   arquivos antigos, usar `.mscz` apenas se o mapeamento for inequívoco. Ensaiar
   um arquivo do plugin e um envio do navegador. Não aplicar a limpeza de texto
   genérica a marcações alheias à digitação (ver
   [#520](https://github.com/soprodecarnaval/cadern.in/issues/520)). Manter os
   arquivos das partes fora da conversão, sem renderizá-los novamente.
2. **Base e versões.** Registrar o ID da base com o primeiro resultado e
   preservá-lo nas edições comuns, nunca na duplicação. Encontrar a versão de
   origem de cada fixação corrente, incluindo o vínculo entre a partitura de
   outro projeto e sua derivação local. Validar
   permissões, arquivos e mapeamento antes dos envios e mostrar progresso por
   partitura. Só avançar a versão atual quando todos os envios acabarem e a
   versão corrente e o estado de publicação ainda forem os confirmados. Se
   um envio falhar, manter a versão corrente e indicar as versões de
   partituras que já foram gravadas.
3. **Partes e leitura.** Associar a variante antiga à parte lógica no resultado
   da conversão, fora do catálogo global de instrumentos. O leitor público não
   pode depender da leitura do documento de uma versão histórica privada:
   disponibilizar a referência aos artefatos antigos junto ao resultado
   publicado. A versão fixada habilita a variante, em qualquer caderninho.
   Guardar o verso junto da
   parte convertida, com o ID do caderninho e da base que o originaram. Não
   parear frente e verso pelo nome visível nem pela posição na lista. Se a
   origem antiga não identificar uma parte sem ambiguidade, relatar no
   diagnóstico antes de gravar.
4. **PDF de transição.** Isolar a paginação dupla na opção de trompete, sem
   alterar a paginação e a legenda de posições da impressão normal adicionada
   pela [PR #519](https://github.com/soprodecarnaval/cadern.in/pull/519). Usar a
   mesma música, parte e trecho em cada lado da folha; a contagem de páginas,
   sozinha, não garante correspondência. Provar a paridade das folhas após
   capa, índice e páginas extras antes de disponibilizar o PDF.

### Impressão sem verso verificável

Partituras antigas podem não ter informação suficiente para identificar
o trecho de cada página. O pirata antigo vai no verso quando o par é
verificável (partes inteiras de uma página dos dois lados). Se uma parte não
tiver verso correspondente (música não convertida ou parte de várias páginas),
ela sai com o verso em branco, e a próxima parte continua começando numa
frente. **Imprimir teste** lista essas partes antes de gerar o PDF. Antes, a
impressão era bloqueada inteira.

### Execução

Começar pela regressão de texto de pauta ([#520](https://github.com/soprodecarnaval/cadern.in/issues/520)).
O teste de `transformPartMusicXml` reproduz o defeito: a formatação padrão
remove «Solo» e «2x» junto com os piratas. Tornar a limpeza de texto uma
opção explícita, compartilhando o padrão entre formatação e interface.
Continuar substituindo a digitação escrita como `<fingering>`, sem tentar
adivinhar a função de um texto livre. Configurações explícitas de limpeza
continuam valendo. A regressão falhou antes do ajuste e passou depois;
114 testes de `scoreRender` e `enviarState`, lint, TypeScript e a checagem
de tipos do Storybook passaram. A história da opção de texto de pauta e a
compilação do Storybook passaram; a suíte de histórias terminou com 346/347
por uma falha em `PublicProjectPage/PrintWithFallback`.

O carregamento da revisão, a abertura por MusicXML com mapa ou por `.mscz` e a
seleção de partes da conversão já estão separados da tela `Enviar`. Um ensaio
em Chromium com o motor real renderizou 33 piratas por posição de
«Trompete 1» em cada origem: `test-scores/all-instruments.mscz` e o MusicXML
mapeado desse arquivo. A referência à parte anterior permaneceu disponível.
Os testes da seleção cobrem pirata desligado, trombone de vara e mapeamento
ambíguo. A suíte Vitest completa passou: 856 testes em 107 arquivos.

A ação na administração, a gravação, o leitor e o PDF de transição estão
integrados. O carregamento de uma nova versão preserva a publicação e a
base da conversão; o envio reaproveita, sem renderizar de novo, os arquivos
das partes fora do escopo e do arranjo. A duplicação comum não leva a base
(na época, o leitor e a impressão só mostravam o pirata antigo do próprio caderninho).

- Em um ensaio Chromium com Firebase isolado (`demo-cadernin`), uma conversão
  e uma repetição a partir da mesma base confirmaram publicação, preservação
  byte a byte da flauta, referência ao SVG original de trompete, edição de
  seção entre rodadas, música adicionada fora da base e duplicação comum. O
  segundo cenário confirmou a criação da derivação local de uma partitura
  externa e a reutilização dessa derivação na rodada seguinte. Passaram
  130 testes de regras e os 5 testes da troca de partitura por derivação
  nos mesmos emuladores isolados.
- `npm run test:e2e` continua indisponível nas portas padrão porque 8080 já
  está em uso. O ensaio de conversão e os testes de regras usaram portas
  temporárias, sem modificar a configuração de implantação.
- O teste de PDF gera um arquivo com dois trompetes, com e sem a configuração
  de verso numerado, e verifica os pares frente/verso e os destinos do
  índice. Partes de várias páginas sem mapa que comprove a correspondência
  impedem apenas o PDF especial. A prova em papel permanece pendente.
- Vitest: 877 testes passaram. Também passaram lint, TypeScript, o build
  do site e a checagem de tipos do Storybook. As histórias novas cobrem
  confirmação, progresso e erro, o leitor da edição convertida e da
  duplicada, e o bloqueio apenas do verso de transição. A suíte Storybook
  mantém a falha anterior em `PublicProjectPage/PrintWithFallback`.
  O lint geral das Functions aponta linhas longas já presentes em
  `functions/test/siteAdministration.test.ts`.

### Envios antigos (teste em staging de `carnaval-bh/2026`)

A conversão do caderninho em staging recusou 119 partituras com «parte
ambígua». Esses envios antigos guardam rótulos do exportador anterior
(«pete pirata», «bombardino») em vez dos nomes das partes do arquivo
(«PETE PIRATA», «Euphonium», «Trompete em B♭»). Além disso, gravam o
trompete e o trombone com pirata sob o instrumento simples, indicando o
pirata só no nome.

- O pareamento segue esta ordem: nome exato; nome sem diferenças de
  maiúsculas, acentos e separadores; instrumento detectado na parte do
  arquivo. Cada etapa aceita só pares únicos dos dois lados.
- As partes que serão convertidas são pareadas primeiro. Assim, um
  «pete pirata» derivado do único trompete do arquivo fica com essa
  parte, e o trompete simples é copiado sem mudanças.
- Uma parte salva com «pirata» no nome e instrumento `trompete` ou
  `trombone` é tratada como pirata. O «bone pirata» antigo já mostra
  posições de vara e não é convertido.
- Quando há a versão pirata, a cópia simples do mesmo instrumento sai da
  nova versão se tiver o mesmo nome («pete» e «pete pirata», «bone» e
  «bone pirata») ou se não tiver parte própria no arquivo. Uma segunda
  parte com parte própria («Trompete 2») é mantida e também convertida.
- O pirata é pareado antes da cópia simples do mesmo instrumento. Quando
  o arquivo tem uma só parte para os dois, ela fica com o pirata.
- Um segundo nome salvo para um instrumento já pareado («flauta» ao lado
  de «flauta transversal», «sax alto» ao lado de «saxofone alto») sai da
  nova versão.
- Nomes antigos que indicam tom ou extensão são lidos como instrumento:
  «C clavG» como flauta, «Bb - Pirata» como trompete, «Bb» como sax tenor
  (a pauta é de trompete), «Eb» e «Alto» como sax alto.
- Partes fora da conversão que ainda não encontram par são copiadas com
  seus arquivos; só uma parte a converter sem par único interrompe a
  partitura.
- Uma simulação com as 119 versões fixadas e as partes dos `.mscz`
  pareou todas: 303 partes a converter, 19 cópias ou nomes repetidos
  removidos e nenhuma parte copiada sem par. Ainda falta
  repetir a conversão no localhost contra staging, com o motor real.
- Na segunda tentativa em staging, um download veio cortado na 36ª
  partitura («Content-Length header of network response exceeds response
  Body») e a conversão parou. Agora os downloads da conversão (arquivo
  `.mscz`, sidecar, MusicXML e partes copiadas) são repetidos até três
  vezes antes de falhar.
- Cada versão gravada pela conversão registra `positionConversion`
  (caderninho, versão base e versão de origem). Ao converter de novo
  depois de uma falha, a última versão de uma partitura que já é essa
  conversão é reaproveitada, em vez de gravar outra. As versões gravadas
  antes deste campo são reconhecidas pelo pirata antigo com a mesma
  origem; as que não têm trompete convertido são gravadas de novo. Uma
  versão que o caderninho atual já fixa veio de uma conversão concluída:
  converter de novo grava outra.
- O PDF de trompete frente e verso recusou 80 partituras de
  `carnaval-bh/2026`. Nelas o trompete foi salvo como parte simples
  («pete», «trompete em bb»), mas a parte do arquivo tem dedilhados de
  pirata (`0`, `12`, `23`…), e a conversão a deixava como estava, sem
  pirata antigo para o verso. Por enquanto, todo trompete que encontra
  sua parte no arquivo é tratado como pirata antigo, mesmo salvo como
  parte simples: é convertido e guarda o original para o verso.
  Trombones de vara ficam como estão.
- Em algumas partituras (Abre Alas, por exemplo), o plugin antigo
  escreveu o pirata como texto de pauta («0», «12», «23»), não como
  dedilhado. A limpeza mantinha esses textos e o pirata novo saía
  sobreposto ao antigo, numa altura fixa. Nas partes convertidas, a
  limpeza agora também tira textos de pauta que são só uma combinação de
  pistos ou uma posição (`fingeringText`); «2x», «solo» e saltos ficam.
  Envios comuns não mudam.

### Desempenho da conversão

A conversão do caderninho inteiro de `carnaval-bh/2026` demorou muito.
Primeira rodada de otimizações:

- O envio de uma partitura manda até seis arquivos ao mesmo tempo, em vez
  de um por vez. Vale também para envios comuns. A versão só é gravada
  depois que todos os arquivos estão no Storage.
- Uma execução usa o mesmo motor de partituras para todas as partituras,
  nas duas passagens (verificação e gravação), em vez de iniciar e
  encerrar um a cada partitura. O motor é trocado depois de 20 partituras
  ou logo depois de uma falha.
- Ao terminar, com ou sem erro, a conversão escreve no console do
  navegador o tempo por etapa: `check` (verificação inteira),
  `download`, `engine`, `open`, `render` e `upload`, mais o total.
- A nova versão aponta para os arquivos da versão base que não mudam, em
  vez de baixá-los e enviá-los de novo: páginas, MIDI e playback das
  partes não convertidas e das partes sem par, MIDI da partitura, grade
  do arranjo e o MIDI das partes convertidas (o som não muda). O registro
  da versão guarda o caminho e a URL desses arquivos, e o sidecar os
  nomeia pelo caminho completo no Storage. O formato salvo não muda,
  porque o app só encontra os arquivos pelo registro. O playback das
  partes convertidas é gerado de novo: aponta para as notas das páginas
  novas e sai da mesma passagem que as desenha. Envios comuns continuam
  com cópias próprias; estender isso a eles e ao acervo é a
  [031](../031-storage-file-reuse/TASK.md).

A execução seguinte levou 989 s para 119 partituras. O envio ocupou 417 s
(3,5 s por partitura, quase tudo espera de rede), e cada partitura era
baixada e aberta duas vezes, uma na verificação e outra na gravação.
Segunda rodada:

- A gravação virou um pipeline de duas etapas. O motor prepara uma
  partitura por vez (abre, desenha e decide se reaproveita uma versão de
  uma execução interrompida). O envio roda em paralelo para até três
  partituras. Com as três vagas ocupadas, o motor espera, para não
  acumular partituras prontas na memória. Depois de uma falha nada novo
  começa; os envios em andamento terminam, e a mensagem lista as versões
  gravadas, como antes.
- Cada versão é baixada uma vez por execução. A verificação guarda os
  arquivos (sidecar, MusicXML e `.mscz`, baixados juntos) e a gravação os
  reusa; uma partitura sai da memória quando não precisa de conversão ou
  logo depois de desenhada. Enquanto o motor verifica uma partitura, a
  próxima já está baixando. Os registros de partitura e de versão do
  caderninho são lidos antes, seis por vez.
- O console agora separa o envio em `upload files` e `save version`,
  conta os arquivos enviados (`files sent`) e mostra `lookups` (leitura
  dos registros) e `waiting for upload` (tempo em que o motor ficou
  esperando uma vaga de envio). Como as etapas se sobrepõem, a soma das
  linhas passa do total.

A execução com três envios ao mesmo tempo ficou mais lenta: 1286 s. O
download caiu de 232 s para 12 s e a verificação de 208 s para 125 s, mas
o envio de uma partitura passou de 3,5 s para 14 s, e as leituras do banco
e as páginas antigas buscadas durante o desenho também ficaram mais
lentas. A conversão envia 124 MB (1506 arquivos): 61 MB de páginas SVG
(160 KB em média) e 51 MB de MusicXML (428 KB em média; as versões base
não têm MusicXML, então não há o que reaproveitar). A primeira execução já
enviava cerca de 2,4 Mbit/s; mais envios em paralelo encheram a conexão
de saída e atrasaram todo o resto. Agora há um envio por vez, ainda
sobreposto à preparação da partitura seguinte, e a linha `target` mede
as leituras que escolhem o destino da versão.

A conversão agora envia os arquivos de texto (páginas SVG, MusicXML e
JSON) comprimidos com gzip, quando ficam menores. O Storage os serve com
`Content-Encoding: gzip`, e quem lê recebe o arquivo descomprimido, no
staging e no emulador. Numa amostra, o envio cai de 124 MB para cerca de
19 MB. Só a conversão usa isso por enquanto; os outros envios ficam para
a [032](../032-compressed-score-uploads/TASK.md).

Com a compressão, a conversão levou 588 s. As leituras do banco voltaram
ao normal (`target` 0,1 s, `save version` 0,3 s por partitura). O envio
de uma partitura ficou em 3,1 s, quase o mesmo de antes da compressão:
agora o limite são as idas e voltas por arquivo, não o tamanho. O motor
leva cerca de 3 s por partitura, e esperou 103 s por uma vaga de envio.
Parte do desenho também era rede: cada parte convertida baixava a
primeira página antiga, para recuperar ajustes manuais, enquanto o motor
esperava. Terceira rodada:

- Dois envios ao mesmo tempo. Com os arquivos comprimidos isso não enche
  mais a conexão.
- As primeiras páginas antigas das partes com pistos são baixadas juntas,
  uma partitura à frente, enquanto o motor prepara a anterior. Só na
  passagem de gravação, para não guardar as páginas de todo o caderninho
  na memória entre as passagens. A linha `legacy pages` mede quanto o
  motor ainda espera por elas.

Com essas duas mudanças, a conversão levou 490 s, metade dos 989 s da
primeira execução. O motor não esperou mais por envio (`waiting for
upload` não aparece), e as páginas antigas chegaram a tempo (`legacy
pages` somou 1,3 s). Agora o motor é o limite: na passagem de gravação,
`open` (~114 s), `render` (216 s) e `target` (22 s) somam cerca de 361 s, e
a verificação leva cerca de 129 s. O `render` continua em 1,8 s por
partitura, contra 1,2 s na primeira execução, mesmo sem baixar páginas.

### Marcações sobre os piratas novos (#538)

Nas partes convertidas, letras de ensaio, segno, D.S. e as casas de
repetição apareciam por cima dos piratas novos (ex.: «Saca Rolhas»). O
renderizador sobe cada pirata para uma faixa acima da pauta depois que o
Verovio já posicionou as marcações, e a correção dessas colisões é feita
à parte: na tela `Enviar`, o ajuste automático (smart formatting) roda na
importação, escolhe tamanhos de pauta e de pirata e move as marcações da
primeira página. A conversão não rodava o ajuste, e as páginas antigas,
desenhadas pelo plugin, não têm ajustes manuais que sirvam.

Agora a conversão roda o ajuste automático nas partes convertidas (só
nelas) e desenha com o resultado: tamanhos como ajustes da parte e
movimentos da primeira página como posições manuais, como a tela
`Enviar` grava. A linha `smart formatting` mede o custo na tabela de
tempos.

Com o ajuste, a conversão de `carnaval-bh/2026` levou 1362 s (era 490 s).
As 119 partituras receberam o ajuste, e 116 tiveram marcações movidas. O
motor passou a ser o único limite, com cerca de 10 s por partitura:
`smart formatting` 6,2 s, `open` 1,1 s, `render` 0,7 s (as páginas
desenhadas pelo ajuste são reaproveitadas) e `target` 2,2 s. As leituras
de `target` subiram de 0,1 s para 1,1 s por chamada, e envio e gravação
também ficaram 2 a 3 vezes mais lentos, provavelmente porque o código do
ajuste ocupa a thread principal (não medido).

Em textos de duas linhas (`D.C. al Fine`), a geometria do ajuste media
só a primeira linha: a caixa da segunda era pendurada na linha de base do
`<text>` em vez da sua própria (`<tspan y>`), e a colisão com os piratas
não era vista (ex.: «Alalaô»). Corrigido em `geometry.ts`.

### Velocidade da conversão (#543)

Medido com `scripts/smartFormatting/profileConversion.ts` (amostra de 10
partituras, sem envio): o motor ficava ocioso esperando uma partitura de
cada vez, e a thread principal ficava 85% parada. Mudanças:

- duas partituras verificadas e convertidas ao mesmo tempo, cada uma com
  seu motor (`ENGINES = 2`; com três a amostra cai de 22,9 s para 18,0 s,
  e o pico de memória fica em cerca de 300 MB nos três casos);
- o destino (`target`) é buscado antes, junto com o download;
- o ajuste cede a vez entre partes com uma mensagem, não com um timer
  (timers rodam cerca de uma vez por segundo numa aba em segundo plano).

Abrir cada partitura uma só vez (verificação e conversão juntas) ficou de
fora: menos de 20% de ganho, com os envios levados para o fim ou arquivos
órfãos até a limpeza da tarefa 031.

Conversão real de `carnaval-bh/2026` em `localhost` contra staging
(119 partituras):

| etapa | antes (1 motor) | depois (2 motores) |
|---|---|---|
| total | 1361,7 s | 903,4 s (−34%) |
| `open` | 270,3 s | 273,9 s |
| `check` | 141,1 s | 137,3 s |
| `target` | 262,8 s (238 chamadas) | 185,6 s (119), fora do caminho: `waiting for target` 0,5 s |
| `smart formatting` | 732,6 s (6,2 s/partitura) | 1362,9 s (11,5 s/partitura) |
| `render` | 78,0 s | 78,2 s |
| `upload files` | 784,9 s | 619,4 s |
| `save version` | 107,3 s | 68,0 s |
| `waiting for upload` | — | 41,0 s (16 vezes) |

As etapas somam o tempo das duas partituras em andamento, por isso passam
do total. O ajuste por partitura quase dobrou: as duas conversões dividem
a máquina, e (a confirmar) a execução pode ter incluído o dimensionamento
da tarefa 033, que mede mais layouts.

Limites conhecidos, para depois:

- Só a primeira página é ajustada; partes com mais de uma página mantêm
  colisões nas seguintes.
- O ajuste priorizava o maior tamanho de pauta: resolvido na tarefa
  [033](../033-pirata-first-sizing/TASK.md) (#544).

### Pirata de cada parte

Cada parte de metal guarda `fingeringNotation`: `valves`, `positions` ou
`none` (sem pirata). O campo falta quando não dá para saber.

```text
antes                                  depois
envio ─► partes                        envio ─► partes + fingeringNotation
                                         ├─ web: configurações de formatação
                                         └─ plugin/Exportador: digitação do .mscz
banner: metal sem conversão            banner: metal em pistos ou não identificado
conversão: guarda toda parte de        conversão: guarda só a parte em pistos
trompete como pirata antigo            ou não identificada
```

- **Leitura do `.mscz`:** 0, 13, 23 e 123 só existem em pistos; 4 a 7, só em
  posições. Digitação que serve para os dois (só 1, 2 e 3) fica sem o campo, a
  menos que o plugin tenha carimbado a partitura com `cadernin-pirata`. Os
  números valem mais que o carimbo. Arquivos com trompete com e sem pirata são
  pareados pelo nome da parte.
- **Sem pirata** (`none`) não é convertido, mesmo no trompete. Antes, a
  conversão acrescentava posições a todo trompete do arquivo. Para acrescentar
  o pirata a uma dessas partes, usar **Reformatar**.
- **Um trompete em cada pirata, com as mesmas notas** (envio pelo site com só
  uma das cópias em pistos): a parte em posições fica como está, e a parte em
  pistos vira o pirata antigo dela. A comparação usa as notas do arquivo; com
  notas diferentes, são vozes distintas e só a parte em pistos é convertida.
  Com um terceiro trompete de mesmas notas, nada é juntado.
- **Não identificado** se comporta como antes do campo: conta como pendente e a
  conversão guarda a parte antiga.
- **Versões já salvas:** `npm run backfill:notation` lista o que faria e
  `npm run backfill:notation -- --execute` grava só esse campo. Não é uma
  migração, porque as migrações rodam sozinhas no deploy; rodar à mão, depois
  de revisar a simulação. A conversão e **Reformatar** leem o campo que falta
  na hora, então não dependem dele.
- **Simulação de leitura (2026-12-24, última versão de cada partitura pública de
  produção, sem gravar):** ~1.846 partes de metal, 54 não identificadas (~3%).
  As 58 partes de trompete lidas como sem pirata não têm digitação nas páginas
  SVG salvas.

### Próximos passos (adiados)

Por ganho esperado; decidimos fazer depois:

1. **Dois motores em paralelo:** até ~180 s a menos na gravação, com
   cerca de 100–200 MB a mais de memória (não medido).
2. **Abrir cada partitura uma vez só (opção A):** enviar os arquivos já
   na primeira passagem e gravar as versões só no fim, sem a segunda
   abertura; cerca de 115 s a menos. Depende da limpeza recorrente de
   arquivos sem registro da [031](../031-storage-file-reuse/TASK.md), para
   os arquivos de uma execução que falhar.
3. **Medir um `render`** no painel de desempenho do navegador para
   entender por que passou de 1,2 s para 1,8 s (trabalho no worker do
   motor ou no nosso JavaScript na thread principal, talvez disputando
   com os envios). É barato e diz se o passo 1 vale a pena; por isso
   começar por ele.

## Validação

- Plugin: `node --test plugin/tests/*.test.mjs` e
  `VITE_USE_EMULATORS=true npm test -- --run src/lib/instruments/notation.test.ts src/lib/instruments/instruments.test.ts`.
  Ambos passaram (15 e 100 testes, respectivamente). Resta abrir o plugin no
  MuseScore e inspecionar os piratas gerados com a opção de pistos desativada
  e ativada nas duas línguas.
- Baseline do plano (`e2e05ad3`): passaram os 34 testes de `renderForUpload`,
  `songbookPrint`, `songbookIndexLayout` e `positionLegend`, executados com
  `VITE_USE_EMULATORS=true`.
- Conversão: executar duas vezes e provar que v3 lê a origem das conversões de
  v2, inclusive para partituras de outro projeto, e que v1 e v2 não mudam.
  Testar nova ordenação e capas entre rodadas, música removida, música
  adicionada depois da base (convertida) e versão fixada à mão depois de uma
  conversão (convertida no lugar da origem). Cobrir partes fora do escopo, pirata explicitamente desativado,
  falha de envio e edição concorrente. Verificar regras e publicação nos
  emuladores; testar confirmação, progresso e falha no Storybook.
- Leitura e cópia: verificar que todo caderninho que fixa a versão convertida
  expõe o pirata antigo, inclusive o duplicado.
- Impressão: abrir e imprimir em frente e verso um exemplo com índice dividido,
  duas partes de trompete na mesma música e uma parte com várias páginas.
  Conferir pares de páginas, links do índice, opção de frente e verso com a
  página de número desativada e saída normal para os outros instrumentos.

### Músicas adicionadas depois da base

- No caderninho de teste `miscellaneous/teste-conversao-pirata`, a base (v2)
  só fixava Abre Alas; Alalaô e Saca Rolhas, adicionadas depois, ficavam de
  fora em toda nova conversão. Agora a conversão lê a origem pela marca
  `positionConversion` da versão fixada, e não pela base: as músicas
  adicionadas são convertidas, e uma versão fixada à mão depois de uma
  conversão é convertida no lugar da origem antiga. Testado no localhost
  contra staging.
