# Implementation Plan: GitHub Pages Deployment for OpsPilot

**Branch**: `main` | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)

**Input**: Feature description from `specs/018-github-pages-deploy/spec.md`

## Summary

Publish the existing Vite application from the nested OpsPilot project through a repository-root GitHub Actions workflow. Build with the repository project prefix plus `/opspilot/`, stage the application beneath that path, and include a root `index.html` that links to the app so the Pages artifact has its required entry point. Use the official Pages artifact and deploy actions with job-scoped minimum permissions. Create the missing OpsPilot README with the deployment URL, setup, verification, and API-origin guidance.

## Technical Context

**Language/Version**: Node.js 24 LTS; TypeScript ESM with `strict: true`; GitHub Actions YAML.

**Primary Dependencies**: Existing Vite 8 and React 19 workspace; `actions/checkout@v7`, `actions/setup-node@v7`, `actions/upload-pages-artifact@v5`, and `actions/deploy-pages@v5`.

**Storage**: N/A. The generated static site is a temporary Pages artifact; the API and SQLite database remain separate.

**Testing**: `npm run typecheck`, `npm test`, and `npm run web:build`; focused `node:test` coverage for resolving the local and repository Pages base paths; workflow-run validation of the artifact layout and published URL.

**Target Platform**: GitHub Pages project site for `DhBarboza/AI_Practice`; War Room URL suffix `/opspilot/`.

**Project Type**: Static web application deployed from a Node.js monorepo subproject.

**Performance Goals**: No new runtime performance target. A successful deployment must publish the same revision that passed the build and quality checks.

**Constraints**:
- The Git repository root is `AI_Practice`; GitHub only discovers workflows under its root `.github/workflows/`, while the OpsPilot npm project is nested at `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/`.
- The existing `web/` app uses `/opspilot/` locally. Its production Vite base must include the project Pages prefix, e.g. `/AI_Practice/opspilot/`, without hardcoding the repository name.
- The uploaded Pages artifact must have a top-level entry file and contain the built app under `opspilot/`.
- Push deployment is limited to `main` and relevant OpsPilot paths. Manual dispatches from a ref other than `main` fail an explicit early guard and cannot upload or deploy an artifact.
- The build job receives `contents: read`; the deploy job receives only `pages: write` and `id-token: write`. Do not grant `contents: write` or put API credentials in the artifact.
- The workflow uses the existing lockfile and Node 24. Pages must be enabled with the Actions publishing source by a repository maintainer.
- The static application calls the separately hosted API. Its CORS configuration must allow the exact `https://dhbarboza.github.io` origin; CORS is not authorization.
- The project README is absent and will be created at the OpsPilot project root.

**Scale/Scope**: One repository-root Pages workflow, one static artifact, a small build-base resolver and test, one root entry/redirect file, and project-level deployment documentation. No API deployment, authentication, custom domain, or backend changes.

## Constitution Check

**Pre-design gate: PASS**

- **Boundary Security**: Publish only static web output; do not copy `.env` files, API credentials, or provider secrets. Limit `GITHUB_TOKEN` permissions by job.
- **Predictable Domain**: No application-domain changes. Keep base-path resolution pure and validate the repository slug at the build boundary.
- **Layered Architecture**: No Model/Service/Controller changes; deployment configuration stays at the repository boundary and web workspace.
- **Verifiable Quality**: Run the required typecheck and full test suite before upload; test base-path resolution and verify the artifact structure.
- **Versioned Specifications**: Keep design artifacts under `specs/018-github-pages-deploy/`.

No constitutional exception is required.

## Phase 0: Research

Decisions and official references are recorded in [research.md](./research.md). The key decisions are:

- Use the official `upload-pages-artifact` and `deploy-pages` actions, with a separate build and deploy job.
- Keep the workflow at repository root while running npm commands from the nested OpsPilot project.
- Derive the project-site prefix from `GITHUB_REPOSITORY`; preserve `/opspilot/` and stage the built application beneath that path.
- Include a root entry file because GitHub Pages requires the deployed artifact's site entry file at its top level.
- Grant build and deployment permissions separately and publish through the `github-pages` environment.

## Phase 1: Design & Contracts

### Data and deployment design

- Resolve a Vite base path from the `GITHUB_REPOSITORY` owner/repository value. Local development defaults to `/opspilot/`; a GitHub build uses `/<repository>/opspilot/`.
- Build the existing web workspace after `npm ci`, typecheck, and tests pass.
- Stage `web/dist/` under the artifact's `opspilot/` directory. Add a top-level static `index.html` that links to `./opspilot/`; this satisfies Pages' artifact entry-point requirement and keeps the existing War Room path.
- Upload the staged directory with `actions/upload-pages-artifact`; deploy only after the build job succeeds using `actions/deploy-pages`.
- Keep the published app static. Do not copy environment files, server code, or database files into the artifact.
- Create `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/README.md` with the project Pages URL pattern, required repository setting, triggers, verification steps, and the separate API/CORS boundary.

### Workflow and permission design

- Store the workflow at repository-root `.github/workflows/deploy-opspilot-pages.yml`.
- Trigger on pushes to `main` that affect the OpsPilot project or the workflow, and support `workflow_dispatch`. For a manual run, validate the selected ref before building; fail clearly unless it is `main`.
- The build job checks out source with `contents: read`, rejects a manual run whose selected ref is not `main`, uses Node 24 and the existing lockfile, runs `npm run typecheck`, `npm test`, and `npm run web:build`, then stages and uploads the Pages artifact.
- The deploy job depends on the build job, targets the `github-pages` environment, and receives only `pages: write` and `id-token: write`.
- Expose the Pages deployment URL as the environment URL. A missing Pages setup or failed workflow step must fail the run rather than produce a successful-looking deployment.
- Avoid `actions/configure-pages`: the project-site path is deterministically derived from the repository slug, and the selected Vite configuration does not require generator-specific configuration.

### Constitution Check

**Post-design gate: PASS**

- No secrets or API data are introduced into static assets or workflow output.
- Deployment permissions are scoped to the job that needs them, with no repository-content write permission.
- The base-path resolver is pure and covered by `node:test`.
- Existing API, SQLite, and authorization boundaries remain unchanged; the README explicitly warns that Pages and CORS do not provide API authorization.

## Project Structure

### Documentation (this feature)

```text
specs/018-github-pages-deploy/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    ├── github-pages-workflow.md
    └── published-site.md
```

### Source Code (repository root and OpsPilot project)

```text
AI_Practice/
├── .github/
│   └── workflows/
│       └── deploy-opspilot-pages.yml
└── 04-Creation-Of-Autonomous-Agents-New/
    └── 2-Ops-Pilot/
        ├── README.md
        ├── web/
        │   ├── pages-root.html
        │   ├── vite.config.ts
        │   └── src/
        │       ├── deployment-base.ts
        │       └── deployment-base.test.ts
        └── specs/018-github-pages-deploy/
            ├── plan.md
            ├── research.md
            ├── data-model.md
            ├── quickstart.md
            └── contracts/
```

**Structure Decision**: Keep the deployment workflow in the actual Git repository root so GitHub Actions discovers it. Keep build configuration, root-page redirect content, tests, and operator documentation inside the OpsPilot subproject. Stage the artifact in the runner workspace, not in the repository.

## Complexity Tracking

No constitution violations or additional application layers are planned.
