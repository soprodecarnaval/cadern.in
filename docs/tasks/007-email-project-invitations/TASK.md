---
title: Invite project members by email
status: in-progress
type: feature
milestone: collab-flow
---

# 007 — Invite project members by email

**On `main`:** [PR #435](https://github.com/soprodecarnaval/cadern.in/pull/435)
merged as `a8107ea6`. Live UI invitation validation is still unrecorded.

## Objective

Project invitations use email instead of Firebase displayName.

## Placement and dependencies

Milestone: [collab-flow](../../milestones/collab-flow/PLAN.md).
Difficulty: medium. Dependencies: None. Execution order: [workstreams](../WORKSTREAMS.md).

## Requirements

- Replace username field, callable lookup payload and ambiguous-displayName handling with trimmed email lookup on the trusted backend.
- Retain ADMIN+ authorization, role limits, deterministic per-user invitation paths and existing accept/decline behavior.
- Do not expose email addresses in publicly readable member documents or permit arbitrary client Auth-user enumeration.
- ~~Plan baseline: invite existing accounts only; show a humanized message for unknown email.~~ Expanded 2026-12-02: unregistered recipients are supported (see below).
- Update historical username design references with links to this superseding task.

## Implementation plan

1. Iterate on wireframes with the user and obtain approval before implementation. Cover normal, loading, empty, failure, and permission states where applicable; record approved wireframes in this task directory.
2. Inspect ProjectSettingsPageView, findUserForInvite, invitation rules and function tests; agree wireframes.
3. Use server-side Auth email lookup; update caller contract, validation and error handling without broad user queries.

## Validation

Check valid/unknown/invalid email, whitespace, duplicate invite, existing member, unauthorized caller, allowed roles and accept/decline; verify public records contain no email.

Run focused tests and relevant type/build checks after implementation. This task authorizes planning only; implementation requires plan approval.

## Unresolved questions

Resolved (2026-11-14): existing accounts only. Reopened and expanded on 2026-12-02: also invite emails that have no account yet.

## Invitations to emails without an account (2026-12-02)

Requested by the project owner: an admin invites an email that has no account; when an account confirms that email, the invitation is already pending in **Convites**. No invitation email is sent yet (see [modelos de email](../../email-templates/README.md)); sending is a separate change.

- **Model:** `projects/{projectId}/emailInvitations/{email}`, keyed by the trimmed, lowercased email (`zEmailInvitationDoc` in `types/docs.ts`). Rules: only admins of a live project create, re-invite, cancel or read; the id must equal the email field; `claimedBy` and `deletedAt` start null; no deletes. Emails stay out of public docs and out of the invitee-readable `invitations`.
- **Settings UI:** when `findUserForInvite` returns `not-found`, the screen creates an email invitation and confirms inline; pending email invitations are listed as "(aguardando cadastro)" with Cancelar. Deleting the project also cancels them.
- **Claim:** callable `claimEmailInvitations` (functions) requires a token with `email_verified`; for each pending email invitation it creates the regular `invitations/{uid}` (keeping the original `createdAt`) and closes the email one with `claimedBy`. It skips deleted projects, existing members and existing pending invitations, and does nothing when run again. The app calls it when a verified user is signed in (`App.tsx`), before counting the inbox, refreshing the ID token if it predates the confirmation. Google sign-ins are verified, so they claim too.
- **Deploy:** functions (`claimEmailInvitations`), Firestore rules and the new `emailInvitations` collection-group index (`email`, `deletedAt`).
- **Validation:** Functions emulator suite (32 tests, 9 new), Firestore and Storage rules suite (127 tests, 8 new), `normalizeInviteEmail` unit test, app and Storybook typecheck, targeted lint. Stories `InviteWithoutAccount` and `InviteError` checked in the browser. Not yet exercised: the live sign-up → confirm → Convites flow on emulators or staging.

## Approved wireframe

Keep the existing invite form and pending list. Replace username with email; show sending, invalid, unknown-account, existing-member and success states inline. Invitation controls remain restricted to admins and owners. Approved 2026-11-14.

## Validation progress

Functions emulator suite (20 tests), Firestore and Storage rules suite (103 tests), TypeScript and targeted lint passed. Live UI invitation flow has not been exercised.
