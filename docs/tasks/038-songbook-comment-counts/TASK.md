---
title: Contar comentários nas versões fixadas no caderninho
status: completed
type: feature
---

# 038 — Contar comentários nas versões fixadas no caderninho

## Objetivo e escopo

Mostrar, na tela de gerenciamento, quantos comentários há nas versões que o
caderninho fixa. O [protótipo aprovado](artifact://contagem-de-coment-rios-caderninho-37a2f60b)
substitui a tabela por uma grade compacta de cartões, inspirada no visualizador.
A edição do repertório, o visualizador e as rotas ficam como estão.

## Critérios de aceite

- Seções amarelas abertas por padrão e recolhíveis. Preservar ordem, numeração,
  links, ações existentes e sinalização de partituras removidas.
- Cartões com título, artista em uma linha com reticências, e versão fixada mais
  ícone e número de comentários alinhados à direita. Usar o mesmo rótulo de
  versão já exibido no gerenciamento, inclusive para partituras de outro projeto.
- Total acima da grade e subtotal ao recolher cada seção. Em versões antigas do
  caderninho, consultar os pins daquela versão, não as versões mais recentes.
- Reutilizar a contagem do histórico de partituras: incluir respostas,
  excluir comentários removidos e respeitar as regras de leitura existentes.
  Uma contagem indisponível não é zero; não apresentar total parcial como total
  completo. Não consultar comentários de partituras removidas.

## Implementação e validação

Implementado a partir de `3495122b` e validado novamente sobre `00c26cda`.
A tela carrega o conteúdo como antes e consulta a contagem assíncrona por
partitura e versão fixada, sem bloquear a grade. São até oito
consultas de agregação simultâneas; ao sair da tela ou mudar de versão, o
resultado anterior é descartado e a fila deixa de iniciar consultas. Sem
alterações de esquema, regras ou dados persistidos.

Os links para a revisão da partitura mantêm o comportamento anterior: abrem o
pin atual do caderninho, mesmo quando o usuário parte de uma versão histórica.

### Evidências locais

- `VITE_USE_EMULATORS=true npm test -- --run`: 1.036 testes passaram.
- Passaram `npm run lint`, `npx tsc --noEmit`, `npm run typecheck:storybook`,
  `npm run build-storybook`, `VITE_USE_EMULATORS=true npm run build` e
  `git diff --check`.
- `npm run test:storybook`: 399 histórias passaram no Chromium, incluindo
  recolhimento, troca de versão, zero, carregamento e falhas no gerenciamento.
- No Chromium, a grade ficou com uma coluna a 390 px e quatro a 1.200 px, sem
  rolagem horizontal. Confirmados os nomes truncados, a contagem alinhada à
  direita e o foco visível nas barras de seção em cores forçadas.
