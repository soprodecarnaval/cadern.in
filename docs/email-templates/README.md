# Modelos de email do Firebase

Os emails de conta são enviados pelo Firebase Authentication. O HTML daqui é colado no console; o repositório guarda a versão de referência.

## Redefinição de senha

Arquivo: [`redefinir-senha.html`](redefinir-senha.html). Logo: `public/email/logo.png`, publicado em `https://cadern.in/email/logo.png` (só aparece depois do deploy).

No console do Firebase, em **Authentication › Templates › Redefinição de senha**:

1. **Nome do remetente:** `cadern.in`
2. **Assunto:** `Crie uma nova senha no cadern.in`
3. **Mensagem:** cole o conteúdo de `redefinir-senha.html`.
4. **URL de ação** (Personalizar URL de ação): `https://cadern.in/nova-senha`. Essa URL vale para todos os modelos; a página repassa ao Firebase os links que não são de redefinição de senha (veja [APP_FLOWS.md](../APP_FLOWS.md)).

O Firebase troca `%LINK%` pelo link de redefinição e `%EMAIL%` pelo email da conta. A saudação é genérica porque contas antigas podem não ter nome.

Para conferir antes de colar, abra o arquivo no navegador (os marcadores aparecem como texto) e envie um teste pedindo a recuperação de senha com uma conta sua.

## Confirmação de email

Arquivo: [`confirmar-email.html`](confirmar-email.html). Enviado ao criar conta com email e senha (`register` em `src/auth.tsx`).

No console do Firebase, em **Authentication › Templates › Verificação de endereço de email**:

1. **Nome do remetente:** `cadern.in`
2. **Assunto:** `Confirme seu email no cadern.in`
3. **Mensagem:** cole o conteúdo de `confirmar-email.html`.

O Firebase troca `%DISPLAY_NAME%` pelo nome da conta, `%EMAIL%` pelo email e `%LINK%` pelo link de confirmação. O cadastro sempre pede o nome antes de mandar este email, então a saudação usa o nome. Com a URL de ação em `/nova-senha`, o link de confirmação abre a página do cadern.in que confirma o email (link usado ou expirado tem uma tela própria).

## Convite para projeto

Arquivo: [`convite-projeto.html`](convite-projeto.html). **Ainda não é enviado:** hoje os convites aparecem só em **Convites**, dentro do site. Para mandar este email é preciso uma função que envie quando um convite é criado em `projects/{projectId}/invitations/{toUserId}`, com um serviço de envio de email.

Convites para emails ainda sem conta ficam em `projects/{projectId}/emailInvitations/{email}` até a pessoa criar a conta e confirmar o email (veja a tarefa [007](../tasks/007-email-project-invitations/TASK.md)). Quando o envio existir, esses convites também devem mandar o email, com `{{toEmail}}` vindo do próprio documento e uma saudação sem nome, já que a conta ainda não existe.

Assunto: `{{fromDisplayName}} convidou você para o projeto {{projectTitle}}`.

Marcadores (vêm do documento do convite, exceto o email, que só o servidor pode ler):

| Marcador | Valor |
|---|---|
| `{{toDisplayName}}` | `toDisplayName` do convite |
| `{{fromDisplayName}}` | `fromDisplayName` do convite |
| `{{projectTitle}}` | `projectTitle` do convite |
| `{{toEmail}}` | email da conta convidada (Firebase Auth, no servidor) |
| `{{roleLabel}}` | `Editor` ou `Revisor` |
| `{{roleDescription}}` | veja abaixo |
| `{{inviteUrl}}` | `https://cadern.in` por enquanto: ainda não há endereço que abra os convites direto |
| `{{signupUrl}}` | `https://cadern.in` por enquanto: ainda não há endereço que abra a aba **Criar conta** direto |

Descrições das funções (conforme `src/lib/roles.ts`):

- **Editor:** "Pode enviar partituras e atualizar os cadernos do projeto para as versões novas."
- **Revisor:** "Pode ver o que o projeto ainda não publicou e comentar nas partituras."

Nomes e títulos são escritos pelas pessoas: escape o HTML (`&`, `<`, `>`, `"`) de todos os valores antes de colocar no modelo.
