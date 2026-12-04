# Quickstart: Deploy OpsPilot to GitHub Pages

## Prerequisites

- GitHub Actions enabled for the repository.
- GitHub Pages configured with **GitHub Actions** as the publishing source.
- A maintainer able to run workflows on `main`.
- Node.js 24 and npm for local validation.
- The OpsPilot API deployed separately; its CORS allow-list must allow the exact Pages origin.

## Validate locally

From the repository root:

```sh
cd 04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot
npm ci
npm run typecheck
npm test
GITHUB_REPOSITORY=DhBarboza/AI_Practice npm run web:build
```

Expected output includes the Vite production bundle under `web/dist/`, with asset URLs based at `/AI_Practice/opspilot/`.

To stage a local artifact for inspection:

```sh
mkdir -p /tmp/opspilot-pages/opspilot
cp web/pages-root.html /tmp/opspilot-pages/index.html
cp -R web/dist/. /tmp/opspilot-pages/opspilot/
```

Verify that `/tmp/opspilot-pages/index.html` exists and links to `./opspilot/`, and that `/tmp/opspilot-pages/opspilot/index.html` and its `assets/` files exist.

## Deploy

The repository-root workflow runs automatically for relevant changes on `main`. A maintainer can also start it through **Actions → Deploy OpsPilot to GitHub Pages → Run workflow**, selecting `main`. A manual run selected on another branch fails before build or deployment.

The build job must pass typecheck, tests, and the production build before uploading the Pages artifact. The deploy job runs only after the build job succeeds and publishes through the `github-pages` environment.

## Verify publication

1. Confirm the Actions run shows successful build, artifact upload, and deploy jobs for the expected source revision.
2. Open `https://dhbarboza.github.io/AI_Practice/opspilot/` and refresh the page.
3. Confirm the JavaScript and CSS assets load without 404 responses. The project-site root should link to the app.
4. Configure the API's exact CORS origin as `https://dhbarboza.github.io`; do not include the repository path in the origin.
5. Confirm no API credentials or environment files are present in the static artifact.

See [the workflow contract](./contracts/github-pages-workflow.md), [published-site contract](./contracts/published-site.md), and [data model](./data-model.md) for the artifact layout, permissions, and URL rules.
