# Web app flows

Each box pairs a screen with its canonical URL. Arrows show selected user journeys, not React Router nesting or every available link. The sources of truth are [the screen bindings](../src/tsx/App.tsx) and [the route patterns](../src/lib/routes.ts).

## Discover, read, and build

```mermaid
flowchart TD
    Home["Landing · /"]
    Home --> Library["Biblioteca · /biblioteca"]
    Home -->|"Editar destaques, cadern.in only"| Curation["Homepage curation · /curadoria"]
    Home -->|"Administração, cadern.in only"| Admin["Administração · /admin"]
    Curation -->|"Save the public carousel selection"| Home
    Home --> Builder["Caderninho builder · /montar"]
    Home --> Articles["Articles · /artigos"]
    Home -->|"Novidades no rodapé"| Changelog["Novidades · /novidades"]
    Articles --> Article["Article · /artigos/:slug"]
    Home --> Info["Help / About / Contribute · /ajuda · /sobre · /apoie"]
    Home --> Reader["Public songbook reader · /:slug/:songbookSlug"]
    Library --> Reader
    Builder -->|"Save to a project"| Manage["Manage songbook · /:slug/:songbookSlug/gerenciar"]
```

O rodapé compartilhado aponta para `/novidades`, uma página HTML pública
gerada de [`CHANGELOG.md`](../CHANGELOG.md) no build. O Hosting serve a página
fora do roteador do app; a leitura não exige JavaScript nem login.

`/curadoria` requires the collaborative flow flag and the verified cadern.in
account configured in `_meta/site.caderninUid`. The save function checks the
current UID independently of the route. Visitors see the saved order of
still-public songbooks; `/biblioteca` is not filtered by the carousel selection.

`/admin` segue o mesmo flag e a mesma conta verificada. A função de
consulta confere o UID a cada chamada; papéis em projetos não dão acesso.
As abas listam partituras, projetos com o nome do dono, caderninhos e contas
do Firebase Authentication (sem e-mails). Na aba **Caderninhos**, a conta
do site pode confirmar a despublicação de um caderninho sem excluir o
conteúdo. O servidor confere novamente o UID antes de gravar.
As outras contas não veem o link e recebem a página não encontrada ao
abrir a rota diretamente.

## Projects, scores, and review

```mermaid
flowchart TD
    Projects["My projects · /projetos"]
    Projects --> New["Create project · /projetos/novo"]
    New -->|"After creation"| Settings["Project settings · /:slug/config"]
    Projects --> Project["Project overview · /:slug"]
    Projects --> Settings
    Project -->|"Songbook name, visitors"| Reader["Public songbook reader · /:slug/:songbookSlug"]
    Project -->|"Songbook name or Gerenciar, members"| Manage["Manage songbook · /:slug/:songbookSlug/gerenciar"]
    Project -->|"Editar or create a songbook"| Edit["Edit songbook · /:slug/:songbookSlug/editar"]
    Manage -->|"Versão publicada"| Reader
    Manage -->|"Prévia da versão · membros"| Preview["Leitor · /:slug/:songbookSlug?versao=:revisionId"]
    Manage -->|"Publicar · admins"| Publish["Confirmar, gerar e enviar PDFs"]
    Publish -->|"Após concluir todos os envios"| Reader
    Publish --> PDFs["PDFs por instrumento"]
    Reader -->|"PDF da versão publicada"| PDFs
    Manage <-->|"Editar / Salvar ou Cancelar"| Edit
    Manage -->|"Pirata banner: convert to the new pirata · admin and browser upload only"| Manage
    Manage -->|"Review a pinned score"| Review["Songbook score review · /:slug/:songbookSlug/gerenciar/partituras/:scoreId"]
    Review -->|"Abrir página da partitura, at the pinned version"| Revision
    Project --> Score["Score detail · /partituras/:scoreId"]
    Score -->|"Publicar esta versão, admins only"| Score
    Upload["Browser upload · /:slug/enviar"] -->|"View uploaded score"| Revision["Score detail, specific revision · /partituras/:scoreId/versoes/:revisionId"]
    Upload -->|"Back to project"| Project
    Upload -->|"Send with the desktop Exportador"| Exporter["Exportador download and link · /:slug/exportador"]
    Exporter -->|"Back to browser upload"| Upload
    Manage -->|"Editar: send a score to add it"| Upload
    Upload -->|"Back to the songbook (Editar)"| Manage
```

**Publicação:** salvar v2 mantém v1 no link público, na biblioteca e na
impressão. Membros podem abrir a prévia da v2 em **Gerenciar**. Só depois
que um admin confirma **Publicar v2** e todos os PDFs estão prontos é que o
link passa a mostrar v2. **Despublicar** restringe a leitura aos membros.
Os links diretos dos PDFs já distribuídos continuam funcionando nos dois
casos. Prévias e publicações antigas sem PDFs salvos usam a geração local.

**Administração:** em `/:slug/config`, o dono pode promover membros a admin
ou transferir o projeto a outro membro. Ao confirmar a transferência, o
antigo dono permanece no projeto como admin.

**Convites:** admins e donos convidam por e-mail; só o dono pode convidar
como admin. O aviso leva à página inicial (`/`). Quem ainda não tem conta
recebe instruções de cadastro e confirmação para o endereço convidado.
Ao entrar com esse endereço verificado, a pessoa aceita ou recusa o
convite na **Caixa de entrada** do menu da conta. O convite pode aparecer
nessa aba mesmo se o e-mail não for entregue.

## Password recovery

```mermaid
flowchart TD
    Login["Sign-in modal (Esqueci a senha)"] --> Recover["Recover password · /recuperar-senha"]
    Recover -->|"Email with link"| NewPassword["New password · /nova-senha#mode=resetPassword&oobCode=…"]
    Register["Sign-up modal (Criar conta)"] -->|"Email with link"| ConfirmEmail["Email confirmed · /nova-senha#mode=verifyEmail&oobCode=…"]
    NewPassword -->|"Saved"| Login
    NewPassword -->|"Expired or used link"| Recover
```

- **Confirmação e recuperação:** com o envio personalizado ativo, os e-mails da Brevo levam a `/nova-senha`. A página trata `mode=resetPassword` e `mode=verifyEmail`; o Firebase valida o código. Sem o envio personalizado, o site pede os e-mails padrão ao Firebase, com a URL de ação configurada nele. Outros tipos de link continuam no Firebase.
- [Como configurar a URL de ação e os modelos de e-mail no Firebase](email-templates/README.md).

- **Flags and access:** Project and songbook routes are registered only with `FEATURE_FLAG_COLLAB_FLOW`; browser upload additionally requires `FEATURE_FLAG_BROWSER_UPLOAD`. The Exportador page is registered with the project routes; it downloads the desktop app (latest GitHub release) and opens or copies the `cadernin-export://` link for the same upload context. `/exportador` (the footer's "Exportador desktop") is the same page without a project: the downloads only, always registered. Route registration is not permission to view or edit a resource. The two score detail URLs render the same `ScorePage`; the explicit revision URL selects a specific revision. Songbook review is separate and shows the pinned version in the context of that songbook, with the same header, downloads, comments and history. There, editing metadata and handling review requests depend on the role in the score's own project; publishing and deleting stay on `ScorePage`. `/gerenciar` and `/editar` render the same member workspace. The public reader also shows members unpublished songbooks and earlier versions (`?versao=`); visitors see only the published version.
- **Same URL, different state:** Sign-in and profile/inbox open as app-level modals, not routes. File, parts, metadata, formatting, and submission are steps within the upload route. A reformat (`modo=reformatar`) keeps the stored revision's metadata. When the revision's MusicXML maps its parts, it starts from that file, keeps the stored parts and opens on formatting; otherwise it starts from the `.mscz` and opens on the parts step, so they can be remapped.
- **Fallback:** Unmatched URLs show Not Found. Legacy year-only links redirect to `/` when handled by the SPA and no static page takes precedence; reserved names cannot resolve as project slugs.
