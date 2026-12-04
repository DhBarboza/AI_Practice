# GitHub Pages Workflow Contract

## Location and triggers

- Workflow file: repository-root `.github/workflows/deploy-opspilot-pages.yml`.
- Automatic trigger: push to `main` affecting the OpsPilot project subtree or the workflow file.
- Manual trigger: `workflow_dispatch`. Validate the selected ref before building; if it is not `main`, fail the run clearly before artifact upload or deployment.
- The build must run from `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/`, where the lockfile and npm workspace are located.

## Build job

- Runs on a supported GitHub-hosted Linux runner with Node.js 24.
- Has `contents: read` only.
- Installs the lockfile dependencies and runs `npm run typecheck`, `npm test`, and `npm run web:build`.
- Resolves the build base as `/<repository>/opspilot/`; local builds without a repository slug retain `/opspilot/`.
- Stages the Vite output beneath `opspilot/` and includes a top-level HTML entry linking to `./opspilot/`.
- Uploads the staged directory with `actions/upload-pages-artifact`.
- Never stages `.env` files, API credentials, backend source, or database files.

## Deploy job

- Depends on successful completion of the build job.
- Has only `pages: write` and `id-token: write`.
- Uses the `github-pages` environment and `actions/deploy-pages`.
- Publishes the uploaded artifact and exposes the deployment URL through the environment.
- Any required step failure leaves the workflow run failed.

## Permission matrix

| Job | `contents` | `pages` | `id-token` |
|---|---|---|---|
| Build | `read` | none | none |
| Deploy | none | `write` | `write` |
