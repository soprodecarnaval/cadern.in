---
title: Administração do cadern.in
status: in-progress
type: feature
milestone: collab-flow
---

# 028 — Administração do cadern.in

## Objetivo

Oferecer uma consulta global de partituras, projetos, caderninhos e perfis à
conta cadern.in. A primeira versão é somente leitura.

## Requisitos

- Entrada na página inicial e rota `/admin`, disponíveis à conta
  verificada configurada em `_meta/site.caderninUid`. A função verifica esse
  UID em cada consulta, independentemente da interface e dos papéis em projetos.
- Busca, ordenação, paginação e detalhes nas quatro tabelas. Partituras e
  caderninhos têm filtro de publicação. Partituras mostram o total de versões
  próprias e, quando derivadas, identificam a partitura e versão de origem.
- Não listar registros excluídos nem conteúdo de projetos excluídos. Usuários
  vêm dos perfis `users`, sem e-mails ou dados privados do Firebase Auth.
- Mostrar carregamento, lista vazia, busca sem resultado, erro com nova
  tentativa e página não encontrada para quem não tem acesso.

## Plano

1. Publicar uma função de leitura que retorna apenas os campos da seção
   solicitada. Não ampliar permissões de leitura nas regras do Firestore.
2. Usar os componentes do sistema de design no painel. Buscar uma seção por
   vez e manter o resultado só em memória na seção aberta. Para o catálogo
   interno, a função lê as projeções da seção de uma vez; a busca e a paginação
   são locais. Reavaliar consultas indexadas se o volume justificar.
3. Cobrir autorização e projeções com emuladores, estados e interações com
   Storybook e validar os tipos e lint. Não há migração de dados.

## Implantação

O painel usa o mesmo flag da curadoria (`VITE_FEATURE_FLAG_COLLAB_FLOW`).
Antes de publicar, validar o fluxo no emulador com a conta configurada e com
uma conta que administra apenas um projeto. Verificar se o slug
`admin` já está em uso; publicar a função e as regras atualizadas
junto com o site.

## Validação local

Builds do site, Functions e Storybook, tipos, lint do site e dos novos módulos
da função e os 9 testes de rotas passaram. Com os emuladores em portas
alternativas, passaram 56 testes de Functions (5 do painel) e 129 de regras.
No Chromium, passaram 12 stories do painel e da navegação inicial. O painel
foi conferido em 1200 px e 390 px, com rolagem horizontal da tabela e estados
de foco e seleção em cores forçadas.
