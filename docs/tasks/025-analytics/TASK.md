---
title: Medir o uso do site com Firebase Analytics
status: in-progress
type: feature
priority: P2
---

# 025 — Analytics

## Objetivo

Saber quais páginas e botões do cadern.in são usados em produção, para
priorizar melhorias. Medir só com o consentimento de quem visita (LGPD).

## Decisões

- **Firebase Analytics (GA4) e Cloudflare Web Analytics** ficam ligados por
  padrão. Só a produção liga: o workflow `deploy-production.yaml` define
  `VITE_ANALYTICS` como `firebase,cloudflare`, a menos que a variável
  `ANALYTICS` do GitHub diga outra coisa (`firebase` ou `cloudflare` liga só
  um). Local, emuladores e staging não medem nada.
- **Cloudflare Web Analytics** saiu do `index.html` e passou a ser carregado
  pelo app, com a mesma configuração e o mesmo consentimento.
- **Sem mapa de calor visual.** O GA4 não desenha mapas de calor; cada clique
  em botão ou link vira um evento `click_element`, que pode ser explorado por
  rótulo e página nos relatórios do GA4. Ferramentas como Microsoft Clarity
  ficaram fora por decisão.
- **Consentimento antes de medir.** Um aviso pede “Aceitar” ou “Recusar”; nada
  é carregado antes de “Aceitar”. A escolha fica no navegador
  (`localStorage`, `cadernin.analyticsConsent`) e pode ser mudada pelo link
  “Privacidade” do rodapé. Recusar depois de aceitar recarrega a página sem
  analytics. Os dados não são usados para publicidade (Consent Mode com
  `ad_*` negados).

## O que é medido

- `page_view` a cada mudança de rota: `page_path`, `page_title` e
  `page_route` (o padrão da rota, como `/:slug/:songbookSlug`, para agrupar
  páginas de projetos e caderninhos).
- `click_element` a cada clique em botão, link, aba, item de menu, checkbox
  ou radio: `element_type`, `element_label` (texto visível ou `aria-label`),
  `link_url` (links, sem query string nem hash), `page_path` e `page_route`.
- Nunca o que foi digitado em campos. Áreas marcadas com
  `data-analytics-ignore` não são medidas; `data-analytics-label` substitui um
  rótulo com dado pessoal (o menu da conta mostra o nome, mas é medido como
  “Conta”).

## Configuração pendente (fora do código)

1. Confirmar que a variável `FIREBASE_MEASUREMENT_ID` do ambiente `production`
   no GitHub tem o ID do fluxo web do GA4 (`G-…`) do projeto de produção.
2. No GA4, registrar como dimensões personalizadas de evento:
   `page_route`, `element_type`, `element_label` e `link_url`. Sem isso os
   parâmetros não aparecem nos relatórios.
3. Opcional: definir `ANALYTICS` no ambiente `production` para ligar só um
   dos dois.
4. Revisar a política de privacidade do site para mencionar o Google
   Analytics.

## Validação

- `npx vitest --run src/lib/analytics`: provedores, consentimento e rotas.
- Storybook: `Components/ConsentBanner` (aceitar e recusar) e
  `Components/ClickTracking` (o que um clique reporta, em elementos reais).
- Build com `VITE_ANALYTICS=firebase`: o SDK do Analytics fica em um chunk
  separado, carregado só depois de “Aceitar”; o `index.html` não traz mais o
  script do Cloudflare.
- Navegador (build de produção com configuração fictícia, 375 px e 1280 px):
  o aviso aparece, “Aceitar” o esconde e grava a escolha, “Privacidade” o
  reabre com foco nele.
- Pendente: conferir no DebugView do GA4 os eventos chegando da produção.
