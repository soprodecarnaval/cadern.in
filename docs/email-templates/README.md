# E-mails do cadern.in

O Firebase Auth gera e valida os códigos de confirmação de endereço e
redefinição de senha. As Cloud Functions montam e enviam os e-mails de
autenticação e de convite pelo relay SMTP da [Brevo](https://www.brevo.com/free-smtp-server/).
O plano gratuito oferece 300 envios por dia, sem acumular a cota não usada.
Autenticação, convites e testes compartilham a cota quando usam a mesma conta
Brevo. Comece pelo staging, com contas e caixas de e-mail de teste.

## Preparação na Brevo

1. [Autentique `cadern.in` na Brevo](https://help.brevo.com/hc/en-us/articles/12163873383186)
   com os registros de verificação e DKIM fornecidos no painel. Configure um
   único registro DMARC em `_dmarc.cadern.in`; se já existir, preserve a
   política e ajuste o registro existente em vez de criar outro.
   Mantenha os registros de hospedagem e os registros MX e SPF da MXroute:
   a Brevo só envia os e-mails do app, e as caixas `@cadern.in` continuam
   na MXroute. Não adicione um segundo registro SPF.
2. [Cadastre o remetente](https://help.brevo.com/hc/en-us/articles/208836149)
   `cadern.in <naoresponda@cadern.in>`. Se quiser receber respostas, use
   uma caixa monitorada na MXroute como `Reply-To`, onde houver essa opção.
3. Em **Settings › SMTP & API**, [crie chaves SMTP separadas](https://help.brevo.com/hc/en-us/articles/7959631848850)
   para staging e produção. Dentro de cada ambiente, use a mesma chave para
   autenticação e convites. Use `smtp-relay.brevo.com`,
   porta `587`, **STARTTLS**. O usuário é o **SMTP login** mostrado pela Brevo;
   a senha é a **chave SMTP**, não uma chave de API nem a senha da conta.

## Confirmação de e-mail e redefinição de senha

O Firebase recusou a alteração dos seus modelos em staging
(`EMAIL_TEMPLATE_UPDATE_NOT_ALLOWED`), mesmo com SMTP personalizado ativo.
Em vez de editar os modelos no console, `sendAuthEmail` usa o [Firebase
Admin SDK](https://firebase.google.com/docs/auth/admin/email-action-links)
para gerar o código de uso único. A função preenche e envia
[`confirmar-email.html`](../../functions/templates/confirmar-email.html) e
[`redefinir-senha.html`](../../functions/templates/redefinir-senha.html),
com links para `/nova-senha` e logo do próprio ambiente. O Firebase continua
validando os códigos. Os outros tipos de e-mail do Firebase não mudam.

1. Configure o [segredo de envio](#configuração-do-smtp) com `authEmails`
   igual a `true` e implante as funções. Confirme que o site do ambiente
   serve `/nova-senha` e `/email/logo.png`.
2. No ambiente `staging` do GitHub, defina a variável
   `FEATURE_FLAG_CUSTOM_AUTH_EMAIL` como `true` e publique o site. Sem a
   flag, o site continua pedindo os e-mails padrão ao Firebase. Para voltar
   ao envio padrão, desligue a flag e publique o site novamente.
3. Com uma conta de teste, confirme o cadastro e depois saia e redefina a
   senha. Confira o remetente, o assunto e o logo; teste o reenvio.
   Verifique no e-mail recebido que o link aponta diretamente para
   `/nova-senha` em staging, sem redirecionamento de rastreamento. Se a Brevo
   reescrever o link, resolva isso com o provedor antes de ativar em produção.
   Compare a entrega em mais de um provedor de caixa de entrada.

O backend aceita confirmação apenas para a conta autenticada. A recuperação
não informa se o endereço existe ou se houve envio. Em cada projeto Firebase,
há 90 segundos entre tentativas para a mesma conta e tipo de e-mail, até cinco
por conta e tipo por dia (UTC), e até 75 confirmações e 75 recuperações por dia.
Os limites são separados para que a recuperação não esgote a cota de confirmação.

## Convites para projetos

O [modelo de convite](../../functions/templates/convite-projeto.html) é
compartilhado. `sendProjectInvitationEmail` notifica contas verificadas quando
o convite se torna pendente. Para endereços sem conta verificada,
`inviteProjectMember` salva o convite privado e envia instruções de cadastro.
Há um limite de 20 convites desse tipo por remetente por dia (UTC).

Para validar, convide uma conta de teste que ainda não seja membro e um
endereço novo. Confira as instruções na caixa de e-mail, crie e confirme a
conta nova com o mesmo endereço e aceite pela **Caixa de entrada**. Confira
também o cancelamento antes do cadastro. Falhas de SMTP não cancelam o
convite. Para pedir outro envio, cancele e convide de novo. Os logs de falha
(`Invitation email handoff failed` e `Signup invitation email handoff failed`)
não registram endereços nem a resposta do provedor.

## Configuração do SMTP

Antes de implantar as funções em cada projeto, habilite a API do Secret
Manager, se ainda não estiver ativa, e crie o segredo pelo CLI:

```sh
firebase functions:secrets:set TRANSACTIONAL_SMTP --project ID_DO_PROJETO
```

Para staging, use este objeto JSON como modelo. Substitua os dois valores de
exemplo na entrada do CLI, sem salvar as credenciais no repositório:

```json
{
  "host": "smtp-relay.brevo.com",
  "port": 587,
  "username": "LOGIN_SMTP_DA_BREVO",
  "password": "CHAVE_SMTP_DE_STAGING",
  "from": "naoresponda@cadern.in",
  "site": "https://cadernin-staging.web.app",
  "authEmails": true
}
```

Para produção, use a chave SMTP desse ambiente e `"site": "https://cadern.in"`.
O campo `site` não leva barra final.

| Campo | Valor |
|---|---|
| `host` | `smtp-relay.brevo.com` |
| `port` | `587` (STARTTLS), como número |
| `username`, `password` | Credenciais SMTP do ambiente |
| `from` | `naoresponda@cadern.in`, cadastrado na Brevo |
| `site` | Origem HTTPS do site desse ambiente, sem barra final |
| `authEmails` | `true` habilita a função de autenticação; omita para ativar somente os convites |

Não coloque credenciais no repositório. Se o SMTP ainda não estiver pronto,
use `{}` para manter apenas os convites no site e o envio padrão de auth, sem
bloquear a implantação. Reimplante as funções após mudar o valor do segredo.
Os emuladores não enviam e-mail real.
