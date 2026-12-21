# Manual production deployment

After changes are reviewed and merged into `main`:

1. Open the repository's **Actions** tab.
2. Select **Deploy to Vercel** and click **Run workflow**.
3. Select **main**, tick the production confirmation, and run.
4. Wait for both jobs to succeed. The workflow summary links to the deployment and `https://erni-amirul.vercel.app`.

Merging alone does not trigger this workflow. It deploys the exact commit selected when the run starts, not a later commit that arrives during testing. Non-main branches and unconfirmed runs fail before deployment credentials are used. Concurrent releases are serialized; an in-flight production release is not cancelled automatically.

## One-time configuration

Under repository Settings > Secrets and variables > Actions, add the token as a secret and the non-sensitive identifiers as variables:

| Name | Storage | Value |
| --- | --- | --- |
| `DEPLOYVERCEL` (created as `deployvercel`) | Secret | Dedicated deployment token, mapped to the `VERCEL_TOKEN` environment variable. Scope to `erni-amirul` if available, or its owning team. Set an expiry and renew before it expires. |
| `VERCEL_ORG_ID` | Variable | `orgId` from the existing local `.vercel/project.json`. |
| `VERCEL_PROJECT_ID` | Variable | `projectId` from the existing local `.vercel/project.json`; must be the existing `erni-amirul` project. |

Never paste the token into chat, commit it, or place it in a `VITE_` variable. The token is supplied through an environment variable, not a CLI argument. Local `vercel login` authentication does not authenticate a GitHub runner. OAuth login sessions cannot mint new CI tokens; create a token through the Vercel account dashboard if needed.

The deploy job uses GitHub's `production` environment. Configure deployment branch restrictions to `main` in Settings > Environments > production when available. Environment-scoped secrets may be used instead of repository secrets. Keep existing Google Apps Script settings and secrets in the Vercel project; do not copy them into frontend configuration or change the production Sheet.

Avoid enabling a second automatic production deployment path for the same project. The existing GitHub Pages workflow is a different hosting target, not this Vercel pipeline.

## Release checks and promotion

The first job installs the locked dependencies, runs audit/lint/typechecks/application tests and deployment-verification tests, and builds the site. The second job builds with the existing Vercel production settings and uploads a prebuilt deployment without automatically promoting domains. It checks the unique deployment homepage against the built JS/CSS asset versions before assigning the main domain, then checks the public homepage again.

Vercel CLI and GitHub Actions are pinned. Updating these pins should be reviewed on a branch. Token access is limited to the deployment step; dependency installation steps do not receive it. No build outputs or downloaded environment files are uploaded as Actions artifacts.

During setup on 22 December 2026, the existing lockfile audit reported 13 development-dependency findings (2 critical, 1 high, 10 moderate). Compatible development-tool updates reduced the local audit to zero findings. Production dependency versions were checked against the prior lockfile and remained unchanged; no frontend source or design change was included in that dependency update.

These are build and read-only HTTP/content checks, not proof of every browser interaction or RSVP persistence. The workflow does not send RSVP submissions, execute load tests, make bank payments, or modify Google Sheets.

The deployment parser accepts both the CLI's wrapped result and its flat deployment API JSON form, including deployment hostnames without an `https://` prefix. Both forms must explicitly report `READY` and `production` and match the expected project hostname before domain promotion; a missing optional envelope is not treated as a failed deployment.

## If a run fails

- Before domain promotion, the main domain is left on its previous deployment.
- If the public check fails after promotion, inspect the failure and use the previous known-good deployment via Vercel rollback. The workflow does not silently roll back or modify guest data.
- A missing/expired token or incorrect project ID fails the run; renew the GitHub secret without changing application code.
- A dependency audit failure requires review; do not suppress it just to force a release.

Sources: [Vercel external pipelines](https://vercel.com/docs/git/external-pipelines), [Vercel tokens](https://vercel.com/docs/cli/tokens), [manual GitHub workflows](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow).
