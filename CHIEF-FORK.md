# chief.sc Ghost fork

This branch is based exactly on upstream Ghost `v6.54.0` at
`be75e34541cc1ce7b476cec8c513b53519a886aa`.

It carries one production behavior change: post and page slugs receive a
short-lived Curtail reservation before Ghost writes them. A successful Ghost
transaction finalizes the reservation; a rollback cancels it, and a slug move
keeps its old route active until finalization. Deletion tombstones only after
Ghost succeeds. The
adapter is disabled when all three variables are absent and fails closed when
configuration is partial or Curtail cannot authorize a mutation:

```text
CURTAIL_ROUTE_API_URL                    `/api/v1/route-claims`
CURTAIL_ROUTE_TOKEN                      domain/owner/scoped route client
CURTAIL_ROUTE_HOSTNAME
CURTAIL_ROUTE_TIMEOUT_MS                 optional, default 3000
```

The token is a secret and must never be committed or logged. Curtail restricts
it to `chief.sc` and route-claim operations only.

## Rebase procedure

1. Fetch and verify the desired signed upstream Ghost release tag.
2. Create a fresh branch at that exact tag.
3. Replay only the route-claim adapter, its tests, and the small `post.js`
   integration hunk.
4. Confirm Ghost still finalizes slugs through the ordered `sequence(ops)` in
   `Post.onSaving`; the claim must remain after slug generation and before the
   model write. Confirm `onSaved` still observes the transaction's `committed`
   event so finalization occurs on commit and cancellation occurs on rollback.
5. Run the adapter unit tests, Ghost post/page model tests, lint, and the
   production image build.
6. Test create, collision, rename, delete, Curtail timeout, and compensation on
   a disposable deployment before replacing the pinned image digest.

Ghost's explicit `migrating` and `importing` model options bypass per-row remote
reservations because fixtures and bulk imports run before the complete route
set can be reconciled. The deployment must stay off public traffic until the
post-migration/import reconciler succeeds. Ordinary Admin/API writes never set
this bypass.

Do not merge broad theme, Admin, routing, or database changes into this fork.
If the single pre-save seam disappears upstream, redesign the adapter rather
than spreading coordination logic through Ghost.
