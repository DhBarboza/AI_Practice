# Feature Specification: GitHub Pages Deployment for OpsPilot

**Feature Branch**: `018-github-pages-deploy`

**Created**: 2026-12-03

**Status**: Draft

**Input**: User description: "Deploy do web/ no Github Pages via Actions: upload-pages-artifact + deploy-pages, permissions, README (atualizar)"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Publish the OpsPilot web app (Priority: P1)

As an OpsPilot maintainer, I want the web application published automatically from the repository so that users can access the War Room without running a local development server.

**Why this priority**: Publishing the application is the primary purpose of this feature.

**Independent Test**: Trigger a deployment from the repository's default branch and verify that the workflow builds and publishes the web application to its configured GitHub Pages URL.

**Acceptance Scenarios**:

1. **Given** a change to the OpsPilot web application is merged into the repository's default branch, **When** the deployment workflow runs, **Then** it builds the production web application, uploads a Pages artifact, and deploys it.
2. **Given** a maintainer starts a deployment manually, **When** the workflow succeeds, **Then** the deployed application contains the build corresponding to that workflow run.
3. **Given** the web build or deployment fails, **When** the workflow completes, **Then** the run is visibly unsuccessful and does not report a successful deployment.

### User Story 2 - Open the published War Room (Priority: P1)

As an operator, I want to open the published War Room at its GitHub Pages URL so that I can use the existing web application from a browser.

**Why this priority**: A successful workflow is useful only if the deployed site is reachable and its assets resolve correctly.

**Independent Test**: Open the published application URL directly, refresh it, and verify that the application shell and its static assets load without a not-found or asset-loading error.

**Acceptance Scenarios**:

1. **Given** a successful Pages deployment, **When** an operator opens the published War Room URL, **Then** the existing OpsPilot web application loads.
2. **Given** the application is open at its published URL, **When** the operator refreshes the page, **Then** the application continues to load at the same path.
3. **Given** the application is hosted under the repository's project Pages URL, **When** the browser loads its scripts and styles, **Then** all required assets resolve beneath the configured project and `/opspilot/` path.

### User Story 3 - Understand and verify deployment (Priority: P2)

As an OpsPilot maintainer, I want the project README to explain the Pages deployment and its prerequisites so that I can enable, verify, and troubleshoot publication.

**Why this priority**: Clear instructions make the deployment reproducible and reduce confusion about repository settings and the public URL.

**Independent Test**: Follow the project README from a clean checkout and verify that it identifies the Pages URL pattern, required repository configuration, deployment trigger, and checks for a successful release.

**Acceptance Scenarios**:

1. **Given** a maintainer reads the project README, **When** they follow its deployment instructions, **Then** they can identify how to enable Pages and where the War Room will be published.
2. **Given** a deployment run has completed, **When** the maintainer follows the README verification steps, **Then** they can distinguish a successful publish from a failed build or deployment.
3. **Given** the web application calls the separately hosted OpsPilot API, **When** the maintainer configures the API for the Pages origin, **Then** the README explains that the API must independently allow that exact origin and that GitHub Pages does not host the API.

### Edge Cases

- The repository has not enabled GitHub Pages or the Actions deployment environment.
- A deployment run lacks a required Pages or OIDC permission.
- A build succeeds but the published artifact is missing or has an incorrect application base path.
- The project repository name changes, changing the project Pages URL prefix.
- A deployment is interrupted or fails after the artifact is uploaded.
- The API origin does not allow browser requests from the deployed Pages origin.
- A deployment is triggered from a branch other than the repository's default branch.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The repository MUST provide a GitHub Actions workflow discoverable from the repository root that builds and publishes the OpsPilot web application.
- **FR-002**: The workflow MUST build the production application from the existing `web/` workspace using the repository's established build command.
- **FR-003**: The workflow MUST upload the generated static site with `actions/upload-pages-artifact` and publish it with `actions/deploy-pages`.
- **FR-004**: A push to the repository's default branch that changes the OpsPilot application or its deployment workflow MUST trigger deployment. A maintainer MUST also be able to start a deployment manually.
- **FR-005**: The workflow MUST use least-privilege permissions: read access to repository contents for checkout, and only the Pages write and OIDC token permissions required for deployment. It MUST NOT grant repository content write permission for publishing.
- **FR-006**: The workflow MUST expose build and deployment failures as failed workflow runs and MUST NOT publish a success-shaped result when a required step fails.
- **FR-007**: The published static application MUST preserve the War Room's `/opspilot/` URL suffix under the repository's GitHub Pages project-site prefix, and its generated asset URLs MUST resolve at that published path.
- **FR-008**: Direct navigation to and refresh of the published War Room URL MUST return the application rather than a not-found response.
- **FR-009**: The OpsPilot project README MUST document the published URL pattern, required Pages setup, automatic and manual deployment triggers, how to verify the deployment, and the fact that the API remains separately hosted.
- **FR-010**: The README MUST explain that the API's CORS allow-list must include the exact deployed web origin and that no API credentials or secrets belong in the static web artifact.
- **FR-011**: The deployment MUST publish only the static web application and MUST NOT expose environment files, API credentials, or other secrets in its artifact.

### Key Entities

- **Deployment workflow run**: A triggered build-and-publish attempt with a source revision, status, and resulting Pages deployment.
- **Pages artifact**: The static files produced for the OpsPilot War Room and uploaded for publication.
- **Published application URL**: The browser address for the War Room, formed from the repository's Pages project-site prefix and the `/opspilot/` suffix.
- **Deployment instructions**: Project documentation describing how to configure, trigger, and verify the Pages deployment.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every successful default-branch deployment produces a Pages deployment from the same source revision as its workflow run.
- **SC-002**: After a successful deployment, direct navigation and refresh at the published War Room URL load the application and all required static assets without not-found or asset-loading errors.
- **SC-003**: A workflow definition review confirms that permissions are limited to contents read, Pages write, and OIDC token write, with no repository contents write permission.
- **SC-004**: A maintainer following the project README can identify the published URL, enable Pages, trigger a deployment, and verify its outcome without relying on undocumented steps.
- **SC-005**: A failed build, artifact upload, or deployment is reported as a failed Actions run and is not presented as a successful release.

## Assumptions

- GitHub Pages uses the repository's project-site URL, and the War Room remains published under the existing `/opspilot/` suffix. For the current `DhBarboza/AI_Practice` repository, the expected path follows `https://<owner>.github.io/<repository>/opspilot/`.
- The repository's default branch is the automatic deployment source; the workflow also supports an explicit manual trigger.
- The API continues to run separately from GitHub Pages. Operators configure its URL through the existing War Room settings, and the API deployment remains responsible for authorization and CORS.
- No README exists at the OpsPilot project root or repository root; the project-level README will be created to provide the requested deployment documentation.
- GitHub Pages is enabled for Actions-based deployment by a repository maintainer before the first publish.
- The workflow uses the repository's existing locked dependencies and does not add API secrets to the frontend build.
