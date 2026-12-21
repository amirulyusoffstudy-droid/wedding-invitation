# Project workflow

## Changes and releases

For every new implementation task, follow this order:

1. Inspect Git status, the current branch, and the production deployment source. Preserve unrelated user changes. For read-only questions, inspect without creating a branch or releasing anything.
2. Create a dedicated `feat/<task>`, `fix/<task>`, or `chore/<task>` branch from the latest verified `main` before implementation. Continue the existing task branch for revisions to that same task. If approved production changes exist only in a dirty worktree, reconcile that baseline first; do not switch branches, stash, discard, or mix those changes silently.
3. Implement only the requested scope. Preserve the approved wedding design, fonts, spacing, assets, music, navigation, RSVP, and guestbook unless the user explicitly requests changes to them.
4. Run applicable tests, lint, type checks, and the production build using the repository scripts. For visual changes, check the rendered mobile layout, short screens, and desktop against the approved design. Report failed or unavailable checks accurately.
5. Review the exact file list, then commit only task-related files. Include required new assets and modules; exclude secrets, guest data, personal documents, generated build output, and unrelated edits. Push the task branch, open a PR to `main`, and provide a preview of that exact commit when available. Preview deployments must not send synthetic submissions to the production RSVP service.
6. Wait for approval of the reviewed change before merging or deploying production. In this release workflow, a clear approval such as "dah okay, proceed", "merge and deploy", or "deploy" authorizes completing the remaining release steps for that reviewed scope, including push, PR, merge, and production deployment. A new change request, a question, or ambiguous acknowledgement is not release approval. New production-data, Google Sheet schema, Apps Script, external configuration, or paid-service changes require separate explicit approval.
7. After approval, ensure checks pass on the final revision and merge the PR into `main` without force-pushing. Build and deploy from the clean merged `main` revision. Verify Vercel Git integration and the production project/domain instead of assuming a merge automatically deploys. If Git auto-deployment is enabled, use that deployment; otherwise deploy the merged revision through the approved CLI workflow.
8. Verify the production domain, deployment readiness, expected asset versions, and relevant read-only smoke checks. Do not create live RSVP records or run production load tests without separate approval. Report the merged commit, deployment URL, checks performed, and any remaining limitations. If access or a release step fails, stop that step and report the blocker; never claim the release completed.

## GitHub deployment pipeline

Production releases use `.github/workflows/deploy-vercel.yml` (**Deploy to Vercel**) with a manual trigger, `main` selected, and production confirmation checked. Follow `docs/VERCEL_DEPLOYMENT.md` when releasing, configuring credentials, or troubleshooting a failed run. When the user requests deployment, dispatch and monitor this workflow if access permits; otherwise provide its Actions link and the exact missing setup. A merge alone does not trigger this workflow. Do not enable an additional automatic production deployment path or bypass failed checks without explicit direction.

The former uncommitted production baseline was reconciled into `main` through PR #1. Keep subsequent changes on dedicated task branches and preserve unrelated local files.
