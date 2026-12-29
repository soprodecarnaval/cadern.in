---
title: Publicar o histórico de novidades no site
status: in-progress
type: feature
---

# 040 — Página pública de novidades

## Objetivo

Publicar o conteúdo de [`CHANGELOG.md`](../../../CHANGELOG.md) em `/novidades`,
com um link **Novidades** no rodapé compartilhado. A
[prévia HTML](../../mockups/changelog.html) contém o histórico completo, com
índice de datas e sem subtítulo, ilustração ou divisor abaixo do título.

## Recomendação

Manter `CHANGELOG.md` como a única fonte editável e gerar o HTML estático no
build do site. A página é a apresentação pública, não uma segunda cópia para
editar. O histórico continua legível no GitHub, e cada deploy inclui o HTML
gerado a partir do mesmo commit.

```text
Hoje:    CHANGELOG.md → leitura no GitHub
Depois:  CHANGELOG.md → leitura no GitHub
                      ↳ build do site → /novidades ← rodapé
```

| Alternativa | Vantagem | Desvantagem |
| --- | --- | --- |
| Markdown e HTML editados em paralelo | Lançamento direto, sem gerador | Duas edições a cada release; datas, links e correções podem divergir. |
| Rodapé aponta temporariamente para o Markdown no GitHub | Entrega imediata e sem duplicação | Tira a pessoa do site, não oferece o layout proposto e o arquivo em `main` pode estar à frente da produção. |
| Markdown gera HTML estático no build | Uma edição, histórico no GitHub e leitura no site sem JavaScript | Exige integrar e testar o renderizador e a rota no build. |
| HTML como fonte; Markdown vira somente um link | Uma cópia, sem gerador | Piora a edição de listas e links, mistura conteúdo com layout e tira o histórico legível do GitHub. |

## Plano

1. Gerar a página no build do site, preservando todas as datas, entradas,
   links e formatação do Markdown. Derivar o índice e as âncoras `#AAAA-MM-DD`
   das mesmas datas, da mais recente à mais antiga. Incluir a cópia HTML
   autônoma só para revisão neste PR; ela não é fonte nem parte do deploy.
2. Antes de lançar, verificar se `novidades` já pertence a um projeto em
   produção. Se houver conflito, escolher outra URL. Ligar a página ao rodapé
   compartilhado, reservar o slug na tabela de rotas e atualizar o
   [mapa de fluxos](../../APP_FLOWS.md). A página não depende de login, Firebase
   ou JavaScript.
3. Validar o acesso direto e pelo rodapé no build de staging. Atualizar a
   instrução de novidades na skill de deploy junto com a mudança, sem alterar
   sua autorização ou os passos de publicação.

## Processo de release

A [skill `release`](../../../.agents/skills/release/SKILL.md) mantém
`CHANGELOG.md` como fonte editável e orienta a conferir a página gerada antes
da promoção, além do rodapé e do link da data depois do deploy de produção.

## Validação

- Testar o renderizador com todo o `CHANGELOG.md` e com datas duplicadas ou
  inválidas, sem publicar silenciosamente um histórico incompleto.
- Rodar `npm run build` e verificar a resposta HTML de `/novidades` no Hosting
  de staging: abrir pelo rodapé, recarregar no link de uma data, conferir a
  ordem e o layout no desktop e no celular, e ler a página com JavaScript
  desativado.
- Verificar que um projeto com outro slug continua acessível e que o formulário
  de criação rejeita o slug reservado.
- Verificar produção somente após um deploy autorizado.

## Andamento

- A página e o rodapé foram atualizados para a base `39ffa090`. O build
  gera `dist/novidades/index.html`, sem scripts. O HTML e os estilos do resultado
  foram verificados no emulador de Hosting com Chromium, incluindo navegação
  pelo rodapé, links para datas, recarga e leitura sem JavaScript.
- Passaram os testes do renderizador e das rotas, lint, TypeScript e o build
  do Storybook. A suíte completa encontrou bloqueios do sandbox em dois
  arquivos não relacionados; os testes do Storybook no navegador não foram
  concluídos.
- Uma consulta anônima ao Firestore de produção confirmou que não há
  documento `projects/novidades`. Ainda falta checar a rota no Hosting de
  staging após uma implantação autorizada. Nenhum deploy foi feito.
