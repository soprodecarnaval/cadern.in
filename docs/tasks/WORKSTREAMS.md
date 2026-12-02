# Workstreams — integration status and follow-ups

The A/B/C implementations below are on `main` as of `ae09ad97`.
The tables preserve the original order and dependencies; they are not an
execution queue. The linked task files track acceptance and validation
separately from merge status.

## A — Auth and invitations

| Order | Task | Milestone | Difficulty | Dependencies |
|---|---|---|---|---|
| 1 | [003 — Humanize auth errors](003-humanize-auth-errors/TASK.md) | Auth improvements | Small | None |
| 2 | [007 — Email invitations](007-email-project-invitations/TASK.md) | Collaborative Flow | Medium | None |

## B — Songbook UI

| Order | Task | Milestone | Difficulty | Dependencies |
|---|---|---|---|---|
| 1 | [004 — Consolidate project songbooks](004-project-songbook-section/TASK.md) | Collaborative Flow | Small | None |
| 2 | [005 — Project/version labels](005-songbook-score-version-labels/TASK.md) | UX improvements | Small | None |
| 3 | [006 — Cover preview modal](006-songbook-cover-modal/TASK.md) | UX improvements | Medium | None |

004 and 005 are similarly sized; 004 goes first to unblock stream C.

## C — Routes, review and exporter context

| Order | Task | Milestone | Difficulty | Dependencies |
|---|---|---|---|---|
| 1 | [008 — Public/member routes](008-public-member-songbook-routes/TASK.md) | Collaborative Flow | Medium–large | 004 from B |
| 2 | [009 — Songbook-scoped review](009-songbook-scoped-review/TASK.md) | Collaborative Flow | Large | 008 |
| 3 | [010 — Contextual exporter uploads](010-contextual-exporter-uploads/TASK.md) | Collaborative Flow; exporter integration | Large | 008, 009 |
| 4 | [011 — Exporter deep-link fallback](011-export-deep-link-fallback/TASK.md) | Collaborative Flow; exporter integration | Small–medium | 010 |

## Follow-ups

| Task | Status on `main` |
|---|---|
| [011 — Design system](011-design-system-foundations/TASK.md) | Foundations and adoption batches merged; final inventory/sign-off not recorded. |
| [012 — pt-BR routes](012-pt-br-routes/TASK.md) | Merged in #446. See [web app flows](../APP_FLOWS.md). |
| [013 — Exporter Storybook stories](013-exporter-stories/TASK.md) | Open. Keep Electron code out of the website bundle. |
| [014 — Managed article system](014-article-system/TASK.md) | Open. #443 introduced article pages, not managed authoring. |
| [015 — Browser score upload](015-browser-score-upload/TASK.md) | Merged behind a feature flag; rollout sign-off pending. |

## Novas tarefas

| Tarefa | Prioridade |
|---|---|
| [023 — Plano de implantação em produção](023-production-deployment-plan/TASK.md) | P0 |
| [016 — Curadoria do carrossel da página inicial](016-home-songbook-curation/TASK.md) | P1 |
| [017 — Release do Exportador e ícones de sistema](017-exporter-release-page/TASK.md) | P1 |
| [018 — Login por e-mail após Google OAuth](018-email-login-after-oauth/TASK.md) | P1 |
| [022 — Normalização de tags e capitalização](022-score-metadata-normalization/TASK.md) | P1 |
| [019 — Varredura de forks idênticos por MSCZ](019-identical-score-fork-sweep/TASK.md) | P2 |
| [021 — Exportador AppImage no Linux](021-linux-exporter-appimage/TASK.md) | P2 |
| [020 — PDF de uma partitura](020-single-score-pdf/TASK.md) | P3 |

Para a primeira implantação, começar a 023 em paralelo com a 016 e os
inventários da 019 e da 022. Fechar a deduplicação antes de finalizar o
manifesto de metadados. Ensaiar o catálogo e a curadoria juntos antes do
lançamento. A 021 fica para depois e não bloqueia a implantação.

## Consolidated completed work

[002 — Search deduplication](002-search-deduplication/TASK.md) remains the single
canonical task in UX improvements. Removed empty duplicate directory 001; nothing
to reimplement. Preserve its completed status and implementation history.

## Historical planning notes

- 005: “own project” means songbook project? Version label format?
- 007: unregistered-email invitations? Baseline is existing accounts.
- 008: resolved — `/manage` suffix approved; canonical prefix for the whole
  project namespace is singular (`/project/:slug`), no legacy redirects.
  Superseded by task 012 GitHub-style top-level routes (no aliases).
- 009: resolved — no migration needed (collab-flow never deployed); threads
  keyed `songbooks/{id}/scoreThreads/{scoreId}_{revisionId}`.
- 010: resolved — fork-vs-version already automatic (unchanged); re-pin is
  automatic but gated by a hard staleness check on both score and songbook
  expected revisions (abort, no partial upload, on mismatch).
