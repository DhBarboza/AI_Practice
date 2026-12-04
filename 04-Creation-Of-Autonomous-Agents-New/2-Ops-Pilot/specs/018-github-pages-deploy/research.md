# Research: GitHub Pages Deployment for OpsPilot

## Repository layout

**Decision**: Put the workflow in the repository-root `.github/workflows/` directory and run commands from `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/`.

**Rationale**: The repository root is `AI_Practice`; GitHub Actions discovers repository workflows only under that root. The Node package manifest and lockfile are in the nested OpsPilot project.

**Alternatives considered**:
- A workflow under the OpsPilot project's `.github/`: GitHub would not discover it because that directory is not at repository root.
- Moving the npm project or workflow: unrelated to this deployment and unnecessary.

## Pages workflow and actions

**Decision**: Use a build job followed by a deploy job. The build job runs the existing Node 24 quality commands and uploads the generated artifact with `actions/upload-pages-artifact`. The deploy job waits for the build and uses `actions/deploy-pages` in the `github-pages` environment.

**Rationale**: GitHub's custom workflow guidance uses a Pages artifact and a dependent deployment job. It requires `pages: write` and `id-token: write` for deployment, and establishes the `github-pages` environment. The build job needs repository contents read access for checkout.

Official references:
- [Using custom workflows with GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
- [actions/upload-pages-artifact](https://github.com/actions/upload-pages-artifact)
- [actions/deploy-pages](https://github.com/actions/deploy-pages)

**Action versions**: Official release pages showed `actions/checkout` v7.0.1, `actions/setup-node` v7.2.0, `actions/upload-pages-artifact` v5.0.0, and `actions/deploy-pages` v5.0.1 as the latest releases when researched. Use their major tags in the workflow and review upstream releases during maintenance. GitHub's workflow guide examples may lag the action repositories' latest major releases.

**Alternatives considered**:
- Grant all permissions to the whole workflow: rejected in favor of build/deploy job-level permissions.
- Publish from a branch or use a third-party Pages action: rejected because the requested flow is the official artifact/deploy Actions workflow.
- Add `actions/configure-pages`: not needed for this Vite application; the project URL prefix can be derived from `GITHUB_REPOSITORY`, and no generator-specific configuration is required.

## Project-site prefix and artifact entry point

**Decision**: Build the Vite app with a base path derived from the repository name, `/<repository>/opspilot/`, while preserving `/opspilot/` as the local default. Stage the app under `opspilot/` in the Pages artifact and include a top-level `index.html` linking to `./opspilot/`.

**Rationale**: GitHub Pages project sites are hosted at `https://<owner>.github.io/<repository>`. The existing OpsPilot web app has a `/opspilot/` base path, so the public app path includes both the repository prefix and that suffix. GitHub's site creation guidance requires an entry file at the top level of a workflow artifact; the root link satisfies that requirement while keeping the app at its documented subpath.

Official references:
- [What is GitHub Pages?](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) — project-site URL format.
- [Creating a GitHub Pages site](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site) — a workflow artifact must include its entry file at the top level.
- [Vite public base path](https://vite.dev/guide/build#public-base-path) — build-time base path behavior.

**Alternatives considered**:
- Publish the app at the project-site root: conflicts with the existing `/opspilot/` deployment path.
- Upload `web/dist/` directly as the entire artifact: places the app entry at the site root and leaves the existing `/opspilot/` URL without its files.
- Hardcode `/AI_Practice/`: rejected because the path should follow the repository name if it changes.
- Add a custom domain or deploy the API: out of scope.

## Permissions and triggers

**Decision**: Push deployments run on `main` only when OpsPilot or the workflow changes; also support manual `workflow_dispatch`. A manual run selected on a non-`main` ref fails an explicit early validation step before build or deployment. Give the build job `contents: read`; give the deploy job only `pages: write` and `id-token: write`.

**Rationale**: The repository default branch is `main`. Rejecting manual runs from another ref prevents a selected development branch from overwriting the public site, while the explicit manual trigger remains available for `main`. These permissions cover checkout and the official Pages deployment without granting `contents: write`. The deploy job targets the `github-pages` environment; maintainers must enable Pages with Actions as the publishing source.

Official references:
- [Using custom workflows with GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) — permissions, dependent deployment job, and environment.
- [Configuring a publishing source for GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) — Actions publishing source.

**Alternatives considered**:
- Deploy on every branch push: rejected to avoid publishing unreviewed changes.
- Give the deploy job `contents: write`: unnecessary for Pages deployment.

## README and API boundary

**Decision**: Create a project-level OpsPilot `README.md` documenting the Pages URL, enabling Actions-based Pages, deployment triggers and verification, and API/CORS responsibilities.

**Rationale**: No README exists at the OpsPilot or repository root. A project-level README is the focused home for this subproject's deployment instructions. GitHub Pages hosts only static files; the API remains separately hosted and must allow the exact Pages origin.

**Alternatives considered**:
- Add deployment instructions only to the repository-root README: none exists, and a monorepo-wide README is outside this feature's scope.
- Put API credentials in the workflow or static bundle: rejected; the browser uses the existing API URL setting and no API secret is published.
