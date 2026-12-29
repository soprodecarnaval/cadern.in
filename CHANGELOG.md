# Novidades

Mudanças do cadern.in publicadas em produção, da mais recente para a mais antiga.

## 2026-12-28

### Partituras

- Ao enviar uma nova versão pelo site, **Dados** começa com o que já está salvo
  no cadern.in. Os dados do arquivo aparecem ao lado, para comparar e copiar.
  Campos corrigidos por um admin ficam somente leitura.
  ([#575](https://github.com/soprodecarnaval/cadern.in/pull/575))
- Um arquivo enviado a partir de «nova versão» continua sendo versão daquela
  partitura mesmo com outro título, a menos que o arquivo já seja de outra
  partitura do cadern.in.
  ([#575](https://github.com/soprodecarnaval/cadern.in/pull/575))
- Em um caderninho, a página da partitura ganha downloads da versão fixada,
  **Editar metadados**, solicitações de revisão e link para a página da
  partitura. Editar e solicitar dependem do seu papel no projeto da partitura.
  ([#574](https://github.com/soprodecarnaval/cadern.in/pull/574))
- Apagar um arranjador corrigido não deixa mais o nome antigo na página da
  partitura. ([#574](https://github.com/soprodecarnaval/cadern.in/pull/574))

### Caderninhos

- **Gerenciar** mostra as músicas em cartões, em seções que podem ser
  recolhidas, com a contagem de comentários por música, por seção e no total.
  ([#570](https://github.com/soprodecarnaval/cadern.in/pull/570))
- A biblioteca não mostra mais caderninhos de projetos excluídos.
  ([#568](https://github.com/soprodecarnaval/cadern.in/pull/568))

### Piratas

- O Sol4 do trombone volta à 2ª posição no pirata padrão, no site e no plugin.
  ([#569](https://github.com/soprodecarnaval/cadern.in/pull/569))
- Converter uma partitura que tem o mesmo trompete em pistos e em posições não
  gera mais dois trompetes iguais: a parte em pistos vira o pirata antigo.
  ([#567](https://github.com/soprodecarnaval/cadern.in/pull/567))

### Plugin do MuseScore

- Nova versão 3.4.2 do plugin, para baixar em [cadern.in/plugin](https://cadern.in/plugin).
  Inclui a correção do Sol4 do trombone.
  ([#569](https://github.com/soprodecarnaval/cadern.in/pull/569))
- Ao adicionar piratas, o plugin registra na partitura se são de pistos ou de
  posições, para o cadern.in reconhecer o pirata certo no envio.
  ([#566](https://github.com/soprodecarnaval/cadern.in/pull/566))

### Site

- O histórico de mudanças ganha uma página pública, **Novidades**, com link no
  rodapé. ([#573](https://github.com/soprodecarnaval/cadern.in/pull/573))
- O acervo carrega só na página inicial e em **Montar**, e não mais em todas as
  páginas. ([#571](https://github.com/soprodecarnaval/cadern.in/pull/571))

## 2026-12-24

### Acervo

- A busca da página inicial e do **Montar** carrega o acervo de um arquivo
  único, em vez de mais de mil consultas ao banco por página. Publicar ou
  despublicar pode levar até 2 minutos para aparecer na busca.
  ([#559](https://github.com/soprodecarnaval/cadern.in/pull/559))

### Novo pirata por posição

- Partituras convertidas mostram a aba **Trompete (pirata antigo)** também na
  página da partitura. O leitor e o PDF frente e verso aceitam o pirata antigo
  em qualquer caderninho que use a versão convertida.
  ([#561](https://github.com/soprodecarnaval/cadern.in/pull/561))
- Reformatar uma partitura convertida mantém o pirata antigo.
  ([#561](https://github.com/soprodecarnaval/cadern.in/pull/561))
- Cada parte de metal guarda qual pirata usa. O banner e a conversão
  consideram só as partes no pirata antigo ou não identificadas, e trompetes
  sem pirata não são mais convertidos: para acrescentar posições, use
  **Reformatar**. ([#562](https://github.com/soprodecarnaval/cadern.in/pull/562))

### Partituras

- Em um caderninho, a página da partitura mostra o **Histórico de versões**,
  com etiquetas para a mais recente e a fixada no caderninho. Abrir outra
  versão não muda a que está fixada.
  ([#563](https://github.com/soprodecarnaval/cadern.in/pull/563))
- No envio, o título e o compositor aparecem acima das etapas e acompanham as
  mudanças feitas em **Dados**.
  ([#563](https://github.com/soprodecarnaval/cadern.in/pull/563))

## 2026-12-21

### Caderninhos

- Publicar um caderninho gera e envia um PDF por instrumento. Uma janela pede
  confirmação, mostra o progresso de cada PDF e, no fim, os links do
  caderninho e dos PDFs. O botão **PDF** do leitor e a impressão baixam esses
  arquivos, sem gerá-los de novo.
  ([#546](https://github.com/soprodecarnaval/cadern.in/pull/546))
- Salvar uma nova versão não muda o que está publicado. Em **Gerenciar**, o
  cabeçalho mostra, por exemplo, `v2 · Versão publicada: v1`, com
  **Prévia da v2**, **Publicar v2** e **Despublicar v1**. O histórico marca a
  versão mais recente e a publicada.
  ([#546](https://github.com/soprodecarnaval/cadern.in/pull/546))
- Despublicar esconde o caderninho de quem não é membro, mas os links dos
  PDFs já compartilhados continuam funcionando.
  ([#546](https://github.com/soprodecarnaval/cadern.in/pull/546))
- Administradores do projeto, além do dono, podem publicar, despublicar e
  renomear caderninhos. Excluir continua só com o dono.
  ([#549](https://github.com/soprodecarnaval/cadern.in/pull/549))

### Novo pirata por posição

- Administradores do projeto podem converter um caderninho inteiro para os
  piratas por posição (1 a 7) numa nova versão. Trompete, tuba e bombardino
  são reformatados; trombone de vara e os outros instrumentos ficam como
  estão. ([#540](https://github.com/soprodecarnaval/cadern.in/pull/540))
- Um banner em **Gerenciar** avisa quando há músicas no pirata antigo, explica
  o que muda e converte com progresso e opção de cancelar. Depois, o selo
  **🏴‍☠️ pirata novo** aparece no cabeçalho, e administradores podem
  reconverter todas as músicas. ([#545](https://github.com/soprodecarnaval/cadern.in/pull/545))
- Músicas adicionadas depois da primeira conversão também são convertidas.
  ([#542](https://github.com/soprodecarnaval/cadern.in/pull/542))
- O trompete com o pirata antigo continua no leitor, como «Trompete (pirata
  antigo)». Em **Configurações de PDF e impressão**, o verso das páginas do
  PDF de trompete pode trazer o pirata antigo. ([#540](https://github.com/soprodecarnaval/cadern.in/pull/540)) ([#545](https://github.com/soprodecarnaval/cadern.in/pull/545))
- A conversão ficou mais rápida: converte duas partituras ao mesmo tempo e
  reaproveita os arquivos que não mudam. ([#540](https://github.com/soprodecarnaval/cadern.in/pull/540)) ([#543](https://github.com/soprodecarnaval/cadern.in/pull/543))

### Partituras

- As partes convertidas passam pelo ajuste automático, para que letras de
  ensaio, segno, D.S., D.C. e casas de repetição não fiquem sobre os
  piratas. ([#541](https://github.com/soprodecarnaval/cadern.in/pull/541))
- No ajuste automático, os números do pirata ficam maiores (mediana de cerca
  de 2,9 mm para 4,1 mm) e as linhas são distribuídas por igual, com uma
  linha a mais quando estão apertadas. ([#544](https://github.com/soprodecarnaval/cadern.in/pull/544))
- Administradores do projeto também podem publicar uma versão de uma
  partitura sem caderninho, em **Publicar esta versão**.
  ([#549](https://github.com/soprodecarnaval/cadern.in/pull/549))

### Plugin do MuseScore

- O ZIP do plugin passa a ser baixado das releases do GitHub; o link em
  [cadern.in/plugin](https://cadern.in/plugin) continua o mesmo.
  ([#539](https://github.com/soprodecarnaval/cadern.in/pull/539))

## 2026-12-19

### Caderninhos

- Para membros do projeto, o nome do caderninho abre a página de
  gerenciamento, em `/:projeto/:caderninho/gerenciar`. O editor ganhou
  endereço próprio, `/:projeto/:caderninho/editar`.
  ([#534](https://github.com/soprodecarnaval/cadern.in/pull/534))
- "Abrir no leitor" leva à página pública do caderninho. Membros também leem
  ali caderninhos não publicados e versões antigas.
  ([#534](https://github.com/soprodecarnaval/cadern.in/pull/534))
- "Atualizar todas" virou **Novas versões**: um modal lista as partituras com
  versão nova, com links para comparar, e atualiza só as que forem marcadas,
  numa única versão do caderninho, com uma nota opcional.
  ([#532](https://github.com/soprodecarnaval/cadern.in/pull/532))

### Navegação

- A aba do navegador mostra o nome da tela, do caderninho e do projeto, como
  `Carnaval 2026 · Bloco de exemplo · cadern.in`.
  ([#531](https://github.com/soprodecarnaval/cadern.in/pull/531))
- Nas telas de caderninho, o caminho no topo mostra o nome do projeto em vez
  do endereço dele. ([#531](https://github.com/soprodecarnaval/cadern.in/pull/531))

### Partituras

- No envio pelo navegador, os piratas de trombone saem certos em Mi2 (7ª),
  Sol4 (4ª), Lá4 (2ª) e Si♭4 (1ª). Antes, duas dessas notas ficavam sem
  pirata e as outras duas tinham a posição errada.
  ([#527](https://github.com/soprodecarnaval/cadern.in/pull/527))

### Plugin do MuseScore

- Nova versão 3.4.1 do plugin, para baixar em [cadern.in/plugin](https://cadern.in/plugin).
- Os piratas de trombone saem certos em Mi2 (7ª), Sol4 (4ª), Lá4 (2ª) e
  Si♭4 (1ª). ([#527](https://github.com/soprodecarnaval/cadern.in/pull/527))
- O ajuste de página não trava mais o MuseScore em partes que não cabem numa
  página. ([#528](https://github.com/soprodecarnaval/cadern.in/pull/528))
- Limpar os piratas antigos não apaga mais os textos de pauta, como
  indicações de andamento e avisos do arranjo.
  ([#528](https://github.com/soprodecarnaval/cadern.in/pull/528))

### Administração

- Em `/admin`, as abas seguem o visual do site, a lista de projetos mostra o
  dono e a de perfis lista as contas cadastradas, ainda sem e-mails.
  ([#530](https://github.com/soprodecarnaval/cadern.in/pull/530))
- A conta do cadern.in pode despublicar um caderninho na aba **Caderninhos**,
  sem apagar o conteúdo. ([#533](https://github.com/soprodecarnaval/cadern.in/pull/533))

## 2026-12-17

### PDF do caderninho

- Nos caderninhos de trompete, bombardino, tuba e tuba E♭, o rodapé mostra a
  tradução das posições para pistos, como `1(0) 2(2) 3(1) 4(12)`. A legenda
  aparece só nas páginas com digitação por posição.
  ([#519](https://github.com/soprodecarnaval/cadern.in/pull/519))
- O rodapé mostra o instrumento e o título à esquerda. Títulos longos ficam
  menores ou são cortados com "…".
  ([#519](https://github.com/soprodecarnaval/cadern.in/pull/519))
- A tuba E♭ não usa mais a parte do trombone quando falta a parte dela, porque
  as posições do trombone não correspondem à digitação da tuba E♭.
  ([#519](https://github.com/soprodecarnaval/cadern.in/pull/519))

### Plugin do MuseScore

- Nova versão 3.4.0 do plugin, para baixar em [cadern.in/plugin](https://cadern.in/plugin).
- Os piratas dos metais passam a ser gerados por posição (1 a 7). Para manter
  a digitação antiga nos instrumentos de pisto, marque "Usar digitação de
  pistos". ([#522](https://github.com/soprodecarnaval/cadern.in/pull/522))
- A tuba usa a mesma correspondência entre pistos e posições do formatador do
  site. ([#522](https://github.com/soprodecarnaval/cadern.in/pull/522))
- Nova opção "Trombone com pirata dinâmico", que escolhe a posição mais
  próxima da nota anterior e evita a 7ª posição quando possível.
- A janela do plugin mostra os botões dos campos numéricos em telas com escala
  de 125%. ([#427](https://github.com/soprodecarnaval/cadern.in/pull/427))

### Áudio

- No iPhone, o MIDI das partituras toca mesmo com o modo silencioso ativado,
  nos navegadores que permitem isso.
  ([#521](https://github.com/soprodecarnaval/cadern.in/pull/521))

### Administração

- Novo painel `/admin`, só para a conta do cadern.in, para consultar
  partituras, projetos, caderninhos e perfis. O painel é somente leitura e não
  mostra e-mails. ([#523](https://github.com/soprodecarnaval/cadern.in/pull/523))

## 2026-12-14

### Leitor de caderninhos

- A lista de músicas rola junto com a página. No computador, o título e a busca
  ficam fixos no topo. ([#506](https://github.com/soprodecarnaval/cadern.in/pull/506))
- No celular e no tablet, a barra do topo não cobre mais a primeira linha da
  partitura, e deslizar a partitura não troca mais de música. As setas, o
  teclado e o zoom com pinça continuam funcionando. ([#506](https://github.com/soprodecarnaval/cadern.in/pull/506))
- Novo botão de tela cheia, que ajusta a página para aparecer inteira. No
  iPhone, onde os navegadores não permitem tela cheia, o botão explica como
  adicionar o cadern.in à tela de início. ([#506](https://github.com/soprodecarnaval/cadern.in/pull/506))

### Partituras

- O dono do projeto pode publicar uma versão da partitura direto na página
  dela, sem precisar colocá-la num caderninho publicado ("Publicar esta
  versão" / "Despublicar versão"). ([#509](https://github.com/soprodecarnaval/cadern.in/pull/509))
- A página do projeto marca as partituras que ainda não foram publicadas.
  ([#509](https://github.com/soprodecarnaval/cadern.in/pull/509))
- Novo campo opcional "Arranjador", no envio, na edição de metadados, nos
  detalhes da partitura e no exportador. Ele é lido do arquivo do MuseScore.
  ([#510](https://github.com/soprodecarnaval/cadern.in/pull/510))
- O campo de letra se chama "Letra" em todas as telas e só aparece nos
  detalhes quando a partitura tem letra. ([#510](https://github.com/soprodecarnaval/cadern.in/pull/510))
- A formatação automática deixa as pautas maiores, com espaçamento justo e
  uniforme entre as partes. ([#513](https://github.com/soprodecarnaval/cadern.in/pull/513))

### Musicoteca e editor de caderninhos

- As listas de partituras abrem em ordem alfabética (Título, A-Z).
  ([#511](https://github.com/soprodecarnaval/cadern.in/pull/511))
- Novas ordenações: "Mais recentes" e "Mais antigas".
  ([#511](https://github.com/soprodecarnaval/cadern.in/pull/511))

### Capas

- Caderninhos sem capa mostram o próprio título em letras grandes na
  Biblioteca e no carrossel da página inicial. ([#508](https://github.com/soprodecarnaval/cadern.in/pull/508))
- O carrossel mostra a capa de um instrumento escolhido ao acaso a cada visita.
  ([#508](https://github.com/soprodecarnaval/cadern.in/pull/508))
- No PDF, capas com proporção diferente da página passam a preenchê-la inteira.
  ([#508](https://github.com/soprodecarnaval/cadern.in/pull/508))

### PDF do caderninho

- Com "Página de número no verso" e mais de 80 músicas, o índice ocupa 2
  páginas, com letra maior, em vez de ficar espremido numa só.
  ([#515](https://github.com/soprodecarnaval/cadern.in/pull/515))
- O verso ganhou o rodapé "A MÚSICA É SAGRADA" e foi realinhado com o painel
  de patrocínio. Agora cabem números de 3 dígitos. ([#514](https://github.com/soprodecarnaval/cadern.in/pull/514))

### Artigos

- Novo artigo: "Vem aí um novo pirata para o trompete!".
  ([#505](https://github.com/soprodecarnaval/cadern.in/pull/505))
- Os artigos de exemplo saíram da página inicial e de Artigos.
  ([#505](https://github.com/soprodecarnaval/cadern.in/pull/505))

### E-mails

- Os apps de e-mail não transformam mais "cadern.in" e endereços de e-mail em
  links azuis, e o botão do convite para projeto voltou a ter a cor certa.
  ([#507](https://github.com/soprodecarnaval/cadern.in/pull/507))

### Em teste (desligado em produção)

- Adaptar do arranjo de tuba: cria as partes de bombardino e tuba E♭ a partir
  da tuba, no envio e na reformatação. Depende da flag
  `FEATURE_FLAG_LOW_BRASS_ADAPTATION`. ([#513](https://github.com/soprodecarnaval/cadern.in/pull/513))
