# Data Model: GitHub Pages Deployment for OpsPilot

This feature introduces no application database records. Its entities describe the deployment artifact and published site.

## Workflow Run

| Field | Type | Validation / meaning |
|---|---|---|
| `runId` | GitHub Actions run identifier | Identifies one automatic or manually triggered build-and-deploy attempt. |
| `sourceRevision` | Git commit SHA | The exact repository revision checked out by the build job. |
| `sourceBranch` | branch name | Must be `main` for automatic deployment; manual runs use the selected ref subject to the workflow guard. |
| `status` | workflow state | `queued`, `building`, `artifact_ready`, `deploying`, `published`, or `failed`. |
| `publishedUrl` | URL or null | Set from the successful Pages deployment output; absent on failure. |

### State transitions

```text
queued -> building
building -> artifact_ready
artifact_ready -> deploying
deploying -> published
building -> failed
artifact_ready -> failed
deploying -> failed
```

A failed required step fails the workflow run. A failed run is never represented as a successful deployment.

## Pages Artifact

| Field | Type | Validation / meaning |
|---|---|---|
| `entryPoint` | static HTML file | Required at the top level of the uploaded artifact; links to the War Room subdirectory. |
| `applicationDirectory` | directory | `opspilot/`, containing the Vite production output. |
| `basePath` | URL path | `/<repository>/opspilot/` for the default project Pages host. |
| `contents` | files and directories | Static web assets only; no symlinks, environment files, API credentials, backend source, or database files. |

The artifact layout is:

```text
site/
├── index.html                 # top-level entry, links to ./opspilot/
└── opspilot/
    ├── index.html
    └── assets/
```

## Published Site

| Field | Type | Validation / meaning |
|---|---|---|
| `origin` | HTTPS origin | GitHub Pages owner origin, e.g. `https://dhbarboza.github.io`. |
| `repositoryPrefix` | URL path | Repository name segment, e.g. `/AI_Practice`. |
| `applicationSuffix` | URL path | Existing War Room path `/opspilot/`. |
| `applicationUrl` | absolute URL | `origin + repositoryPrefix + applicationSuffix`. |
| `apiOrigin` | independently configured URL origin | The separately hosted OpsPilot API; its CORS allow-list must allow the Pages origin exactly. |

The Pages deployment hosts only the static web application. API authorization and CORS remain the API deployment's responsibility.
