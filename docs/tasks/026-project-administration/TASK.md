---
title: Administração de projetos
status: in-progress
type: feature
milestone: collab-flow
---

# 026 — Administração de projetos

## Objetivo

Em Configurações, o dono pode transferir o projeto a outro membro e convidar
pessoas como administradoras. Estende o [convite por e-mail](../007-email-project-invitations/TASK.md)
para quem ainda não tem uma conta verificada.

## Ordem das PRs

1. Transferência de propriedade (`feat/project-ownership-transfer` → `main`).
2. Convites e promoção para admin (`feat/project-admin-invitations` →
   `feat/project-ownership-transfer`).
3. Convites antes do cadastro (`feat/project-signup-invitations` →
   `feat/project-admin-invitations`).

## Requisitos e plano

- Confirmar a transferência antes de trocar os dois papéis em uma transação.
  O antigo dono continua como admin. Não muda o URL nem a lista de membros.
- Donos podem promover membros ou convidar como admin; admins continuam
  limitados a editor e revisor. O servidor valida o papel e o projeto ativo.
- Guardar o endereço convidado em um registro acessível só à administração
  do projeto. Enviar instruções de cadastro por e-mail e transformar o registro
  no convite normal quando a pessoa acessar o site com esse e-mail verificado.
  Não criar contas nem adicionar membros automaticamente.
- Listar convites aguardando cadastro junto com os demais e permitir cancelá-los.
  Se o SMTP falhar, avisar que o convite foi salvo mas o envio não foi confirmado.

## Validação

- Emuladores: transferência autorizada e atômica; permissões de convite e
  aceite, privacidade, duplicatas, cancelamento e cadastro com o endereço certo.
- Storybook: confirmação de transferência, ações de dono versus admin e
  feedback de convite para quem ainda não tem conta.
- Antes de disponibilizar a nova versão do site: publicar as regras e as
  Functions, aguardar o índice de `signupInvitations.email`, configurar o
  [SMTP](../../email-templates/README.md) e testar em uma caixa real de staging.
  Clientes com a tela antiga de convites aberta precisam recarregá-la, pois a
  criação de convites agora passa pela função `inviteProjectMember`.

### Resultado local

- 777 testes unitários, 44 testes de Functions e 125 testes de regras passaram.
- Nos emuladores, um convite enviado antes do cadastro apareceu após a
  verificação do endereço. A pessoa aceitou como admin, recebeu o projeto
  do dono e passou a ter as permissões exclusivas de dono.
- As histórias de Configurações e Caixa de entrada passaram em Chromium.
  A suíte completa passou 319 de 320 histórias; a história de impressão da
  página pública falhou na verificação de visibilidade de uma caixa de seleção.
- Envio SMTP para caixa real e deploy ainda não foram validados.
