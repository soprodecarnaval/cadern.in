---
title: Partir dos dados salvos ao enviar uma nova versão
status: in-progress
type: feature
---

# 042 — Partir dos dados salvos ao enviar uma nova versão

## Objetivo e escopo

No envio pelo site, uma nova versão preenchia **Dados** com o que vem no .mscz,
sem mostrar o que já está salvo. Agora os campos partem dos dados da partitura no
cadern.in, com os do arquivo ao lado para comparar e copiar. Segue o
[protótipo aprovado](artifact://mockup-dados-da-nova-vers-o-c381c0f7).

```
ANTES   arquivo ─────────────► campos            (dados salvos não aparecem)
DEPOIS  partitura salva ─────► campos
        arquivo ─────────────► texto ao lado     (só o que não estiver vazio)
```

Fora do escopo: reformatação, Exportador, rotas, regras e esquema do Firestore.

## Critérios de aceite

- Nova versão: campos com os dados atuais, correções de admin incluídas. Cada
  dado não vazio do arquivo aparece ao lado (abaixo, em telas estreitas), como
  texto selecionável, sem botões nem indicação de igualdade.
- Campo corrigido por um admin: somente leitura, com “Corrigido por um admin.”,
  porque a correção prevalece sobre os dados da versão.
- Vale também para o “Enviar partitura” geral, quando o arquivo é de uma
  partitura existente; o texto diz de qual.
- Arquivo de partitura de outro projeto: parte dos dados da original, todos
  editáveis. Se o projeto já tem uma cópia, parte dos dados da cópia.
- Partitura nova: continua preenchida pelo arquivo.
- Falha na consulta: mostra erro e não segue com os dados do arquivo.

## Implementação

```
abrir arquivo ─► identidade do .mscz ─┐
                 ou partitura do link ─┼─► destino ─► dados salvos ─► Partes, Dados…
                 ou título do arquivo ─┘      └──── fixo até o envio ────► Enviar
```

- O destino é consultado ao abrir o arquivo (`src/lib/savedScore.ts`) e fica
  fixo: mudar o título em **Dados** não muda a partitura que recebe a versão.
  **Enviar** e a gravação continuam revalidando permissões e revisões.
- Um arquivo sem identidade, enviado a partir de “nova versão” de uma partitura,
  passa a ser versão dela. Antes o título decidia, e um título diferente criava
  uma partitura nova. Um arquivo identificado como outra partitura continua indo
  para ela, com aviso.

## Validação

- `VITE_USE_EMULATORS=true npm test -- --run`: 1.049 testes passaram, incluindo
  `src/lib/savedScore.test.ts` (destino, correções, cópias, partitura removida).
- `npm run test:storybook`: 403 histórias passaram no Chromium.
- Passaram `npx tsc --noEmit`, `npm run typecheck:storybook`, `npm run lint` e
  `git diff --check`.
- **Dados** conferido no Chromium a 390, 769 e 1.200 px, sem rolagem horizontal.
- `npm run test:e2e`: 5 casos passaram nos emuladores. O caso novo envia um
  arquivo sem identidade, com outro título e um campo corrigido por um admin, e
  confirma que a mesma partitura recebe a versão, mesmo com o título alterado.

Pendente: aceite e merge em `main`.
