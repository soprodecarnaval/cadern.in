---
title: Habilitar login por e-mail em contas criadas com Google
status: open
type: bug
milestone: auth-improvements
priority: P1
---

# 018 — Login por e-mail após Google OAuth

## Objetivo

Permitir que quem criou a conta com Google possa passar a entrar também com
e-mail e senha, mantendo o mesmo UID do Firebase e todo o acesso existente.

Marco: [melhorias de autenticação](../../milestones/auth-improvements/PLAN.md).

## Estado atual

O fluxo [Google depois de e-mail e senha](../../milestones/auth-improvements/002-google-oauth.md)
já existe. `src/auth.tsx` trata a colisão no login com Google e, quando
necessário, pede a senha da conta antes de associar o provedor. No sentido
inverso, `login` só chama `signInWithEmailAndPassword`: uma conta sem senha
configurada não pode entrar desse modo.

## Requisitos

- Permitir que a pessoa que começa pelo fluxo de e-mail chegue a uma forma de
  comprovar controle da conta existente e cadastrar uma senha nela. Depois
  disso, Google e e-mail/senha devem entrar no mesmo UID.
- Não associar contas apenas porque o texto do e-mail coincide, criar um
  segundo UID, mesclar UIDs preexistentes ou alterar uma senha já configurada
  fora do fluxo normal. Não revelar a um visitante qual provedor um endereço
  usa ou se o endereço está cadastrado.
- Preservar perfil, convites, projetos, a exigência de e-mail verificado e o
  fluxo inverso já disponível. O Exportador fica no escopo de login: confirmar
  que aceita a senha criada na web, sem adicionar cadastro ao desktop.

## Plano proposto

1. Reproduzir com uma conta criada só com Google e conferir o comportamento
   de recuperação de senha no Firebase. Registrar um teste de regressão.
2. Propor no site um caminho a partir do login por e-mail: entrar com Google,
   confirmar a identidade na sessão e cadastrar uma senha na própria conta.
   Revisar a alternativa de recuperação por e-mail somente se o Firebase já
   oferecer a mesma garantia, sem revelar o tipo de conta.
3. Implementar com as operações de autenticação do Firebase, sem transferir
   dados entre UIDs. Atualizar o mapa de fluxos e a ajuda sobre login.

## Validação

- Testar Google → e-mail/senha e e-mail/senha → Google, conferindo o mesmo UID
  e as mesmas permissões. Cobrir cancelamento, troca de conta no Google,
  tentativa sem comprovação, senha já existente e e-mail não verificado.
- Conferir mensagens no Storybook e o comportamento com o emulador de Auth.
  Validar o login real com Google em ambiente autorizado; o emulador não
  substitui essa verificação. Conferir o login por senha no Exportador.

## A confirmar

Se o caminho preferido na tela de login é orientar a entrar com Google para
definir a primeira senha ou reaproveitar o fluxo de recuperação, caso o teste
com Firebase confirme que ele cobre a conta criada só com Google.
