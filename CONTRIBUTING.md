# Contribuindo

## Política de Idioma
- **Código**: Variáveis, funções, comentários e estrutura do código devem estar em inglês
- **Documentação**: README, CONTRIBUTING, issues, PRs e discussões técnicas em português brasileiro
- **Solicitações de música**: Podem ser em português ou outros idiomas para facilitar que mais pessoas ajudem com issues relacionadas a músicas

## Código de Conduta
- Seja respeitoso e construtivo em todas as interações
- Foque no que é melhor para a comunidade
- Mantenha discussões técnicas e relevantes ao projeto

## Como contribuir com partituras

### Enviando pelo navegador (em teste)

Com o envio pelo navegador ligado (`VITE_FEATURE_FLAG_BROWSER_UPLOAD`), o
MuseScore serve só para **editar** a música:

1. Edite a partitura no MuseScore 4 e salve o `.mscz`. Não precisa do plugin,
   nem de formatar, nem do programa de exportação.
2. Na página do projeto, clique em **Enviar partitura** (ou em **Enviar nova
   versão** na página da música no caderninho).
3. Envie o arquivo, confira o instrumento de cada parte e ajuste a formatação
   na prévia (tamanho da pauta, piratas em posições ou pistos, limpeza).
4. Clique em **Enviar partitura**. Para mudar só a formatação depois, use
   **Reformatar** na página da partitura.

Veja o texto de ajuda em [docs/help/enviar-partitura.md](docs/help/enviar-partitura.md).
Enquanto o envio pelo navegador não for o padrão, o fluxo com o plugin abaixo
continua valendo.

### 1. Formatando a partitura
- Baixe a última versão do plugin [aqui](cadern.in/plugin).
- Habilite o plugin e abra a partitura.
- Se a partitura não tiver partes criadas (aparecem abas com o nome dos instrumentos), clique em `Arquivos -> Partes -> Todas as Partes -> Ok`
- Com o plugin aberto, habilite `Apply to all parts`
- Pressione os botões de 1 a 3 do plugin (`Clean fingering`, `Clean text boxes` e `Set style`)
- **Desmarque a opção `Apply to all parts`**, as próximas funções podem travar o computador se forem aplicadas a todas as partes de uma vez.
- Abra as partes (abas) uma a uma e execute as funções 4 e 5 (`Adjust scale` e `Leading space`)

### 2. Ajustando o dedilhado
- Nas partes de trompete e trombone, execute a função 6 `Add fingering`, muito provavelmente aparecerá uma segunda página.
- Clique em `Leading space` para tentar voltar a uma página apenas (necessário para o caderninho).
- Esse ponto necessita de cuidado individual, alterne entre os botões `Leading space`, `Adust scale` e mude o valor de `Fingering size` para ajustar a partitura. A partitura deve ficar em apenas 1 página, com o dedilhado disposto de forma coerente acima das claves (caso os números estejam encavalando diminua o valor em `Fingering size`, 11 ou 12 costumam ser valores adequados).
- Se necessário faça ajustes manual na parte para caber todos os elementos e facilitar a leitura.

### 3. Adicionando os metadados
- Clique na primeira aba (com a partitura completa)
- Vá em `Arquivo -> Propriedades da Partitura`
- Preencha os seguintes campos (extraímos apenas esses da partitura para usar no caderninho):
  - Composer: compositor ou banda da música
  - Lyricist: estilo da música (ex. pagode, samba, axé, ...)
  - Source: trecho da letra (Deve ser curto e todo em maiúscula)
  - workTitle: título da música todo em maiúsculas
 
### 4. Conferindo a partitura
- Após finalizada a formatação salve o arquivo, feche-o e abra novamente
  - Confira se todas as partes continuam com apenas 1 página
  - Confira se os dedilhados estão aparecendo da forma esperada
  - Confira se todas as partes estão sem títulos e textos

### 5. Enviando a partitura
- Nomeie o arquivo em letras maiúsculas sem espaços (substitua os espaços por `_`) e coloque em uma pasta de mesmo nome, dentro de umas das coleções no caminho `public/collection`
- Suba em um branch a modificação e faça um PR para o branch main
- Uma action será executada automaticamente com a criação do PR
- Aguarde a action rodar pois ela adicionará diversos arquivos ao seu PR (com as partituras e metadados)
- Faça o merge e execute a action de deploy para publicar a partitura.

### 6. Corrigindo possíveis problemas
- **A partitura em MusicXML abriu sem as partes**
  - Cria as partes clicando em `Arquivos -> Partes -> Todas as Partes -> Ok`
- **Após formatar, salvar, fechar e abrir o arquivo alguma parte apareceu com 2 páginas**
  - Use os botões `Adjust scale` e `Leading spaces` para fazer a partitura voltar a 1 página.
  - Salve, feche e reabra o arquivo até ter certeza que todas as partes estão em apenas 1 página.
- **Algum instrumento não está pegando dedilhado**
  - Adicione o instrumento correto com sua respectiva parte.
  - Copie a partitura da parte com problema e cole no novo intrumento.
  - Tente adicionar o dedilhado novamente nessa nova parte.

## Como Contribuir com código

### 1. Setup Inicial
- Fork o repositório: [musicoteca](https://github.com/SEU-USUARIO/musicoteca)
- Clone seu fork: `git clone https://github.com/SEU-USUARIO/musicoteca.git`
- Instale dependências: `npm install`
- Execute o projeto: `npm run dev`
- Testes das regras de segurança (Firestore/Storage): `npm run test:rules` — sobe os emuladores do Firebase e exige **Java 21+**
- Desenvolvimento local com os emuladores do Firebase (sem tocar em staging/produção, **Java 21+**):
  1. `npm run emulators` — sobe auth, Firestore, Storage e Functions
  2. `npm run emulators:seed` — apaga e popula os emuladores (usuários `owner|admin|editor|reviewer|outsider@dev.cadern.in`, senha `senha123`)
  3. `npm run dev:emulators` — roda o site contra os emuladores, com `FEATURE_FLAG_COLLAB_FLOW` ligada

### 2. Criando Issues
**SEMPRE** crie uma issue antes de codificar. Use os templates apropriados:

- **🐛 Bugs**: [Bug Report](.github/ISSUE_TEMPLATE/bug_report.md)
- **✨ Features**: [Feature Request](.github/ISSUE_TEMPLATE/feature_request.md)
- **📚 Documentação**: [Documentation Request](.github/ISSUE_TEMPLATE/docs_request.md)
- **🎵 Músicas**: [Song Request](.github/ISSUE_TEMPLATE/song_request.md)

### 3. Desenvolvimento
- **Branches**: `feature/<número-da-issue>-título-curto`, `fix/<número-da-issue>-título-curto`, `song/<número-da-issue>-título-curto` ou `docs/<número-da-issue>-título-curto`
- **Commits**: Use mensagens claras e descritivas
- **PRs**: Mantenha pequenos e focados em uma única issue

### 4. Pull Requests
- Vincule a issue: "Fixes #<número-da-issue>"
- Adicione notas de teste e screenshots se necessário
- Uma aprovação é suficiente

**Convenções de título de PR:**
- `feat:` Resumo curto da feature
- `fix:` Resumo curto da correção  
- `song:` {Adicionar/Atualizar/Remover} "TÍTULO" - nota opcional
- `docs:` Resumo curto das mudanças na documentação

## Projeto GitHub
- Quadro único usando Status: `Sem status` (triagem) → `Backlog` → `Em Progresso` → `Concluído`.
- Novas issues são adicionadas automaticamente ao quadro e ficam em `Sem status` (tratamos isso como "Precisa de triagem").
- Durante a triagem, verifique que:
  - A issue está bem explicada e facilmente compreensível
  - Há recursos suficientes para ser executável por outra pessoa sem ajuda externa do autor
  - Se atende aos requisitos para qualquer versão planejada, aplique o rótulo de versão respectivo; se não, apenas mova para Backlog para uma possível versão futura
- Quando começar o trabalho, mova a issue para `Em Progresso` (ou abra um PR vinculado; automação pode movê-la).
- Quando o PR vinculado for mesclado OU a issue for fechada, a automação define o Status como `Concluído`.
- Sempre referencie a issue no PR (use "Fixes #<número-da-issue>") para que ela feche automaticamente na mesclagem.

## Releases e Rótulos de Versão
- As versões principais por enquanto são baseadas no carnaval (ex: `carnaval-2025`, `carnaval-2024`).
- Aplique o rótulo de versão apropriado se a issue se qualificar para essa release.
- Issues sem rótulos de versão permanecem no Backlog para consideração futura.

### Plugin do MuseScore

O ZIP do plugin é publicado como release do GitHub pelo workflow
`release-plugin.yaml`, e a página `/plugin` aponta para ele.

1. Num PR, atualize `version:` em `plugin/caderninhoFormatter.qml` e os dois
   links de download em `public/plugin/index.html`. O teste
   `plugin/tests/release.test.mjs` falha se as versões não baterem.
2. Depois do merge, crie a tag `plugin-v<versão>` (por exemplo,
   `git tag plugin-v3.4.2 && git push origin plugin-v3.4.2`) ou rode o
   workflow manualmente no GitHub Actions, informando a versão. O workflow
   roda os testes do plugin, confere a versão, gera o ZIP e cria a release.
3. Confira que a release existe antes do próximo deploy em produção: até lá,
   o link de `/plugin` aponta para um arquivo que ainda não existe.

Para gerar o ZIP localmente, em `_build/plugin/`, use `npm run plugin:package`.

## Desenvolvimento Local
- Execute o app e faça uma verificação rápida de sanidade.
- Se possível, execute `npm run lint` e `npm run build` antes de abrir o PR.

### Motor de partituras no navegador (browser-score)

O envio pelo navegador usa a biblioteca `src/lib/browserScore` (webmscore e
Verovio num worker). Os arquivos do motor ficam em `public/browser-score/`
(fora do git) e são gerados automaticamente antes de `npm run dev` e
`npm run build`.

- `npm run browser-score:assets`: gera os arquivos do motor e o manifesto.
- `npm run browser-score:example`: página de exemplo para abrir uma partitura,
  ver as partes, exportar MusicXML e MIDI.
- `PART_PAGES_INPUT=a.mscz npm run browser-score:parts`: desenha todas as
  partes em Chrome headless e confere notas, pausas, tamanho da página e
  marcações. Com `PART_PAGES_PROFILE=perfil.json` usa a formatação do
  caderninho; com `PART_PAGES_REFERENCE=pasta` mostra lado a lado as páginas
  formatadas pelo plugin.
- `MIDI_INPUT=a.mscz node scripts/browserScore/midi.mjs`: exporta e compara os MIDI.
- `UPLOAD_INPUT=a.mscz node scripts/browserScore/upload.mjs`: confere o
  `ParsedScore` do envio (válido, igual ao de uma pasta do exportador, determinístico).
- `npx tsx scripts/browserScore/rerender.ts --score <id>`: redesenha versões
  guardadas (teste por padrão; `--write` grava como reformatação).
- `npm run test:e2e`: teste ponta a ponta do envio contra os emuladores.

Decisões e evidências: [docs/tasks/015-browser-score-upload/TASK.md](docs/tasks/015-browser-score-upload/TASK.md).

