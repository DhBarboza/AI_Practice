# Tasks: GitHub Pages Deployment for OpsPilot

**Input**: Design documents from `/specs/018-github-pages-deploy/`

**Prerequisites**: plan.md (required), spec.md (required), research.md, data-model.md, contracts/

**Organization**: Tasks are grouped by user story so each phase implements and validates an independently testable increment.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the deployment-specific files without changing application behavior.

- [X] T001 Confirm repository-root and OpsPilot project paths in the GitHub Pages workflow contract at `/home/atom/projects/AI_Practice/.github/workflows/deploy-opspilot-pages.yml` and `/home/atom/projects/AI_Practice/04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/web/`
- [X] T002 [P] Confirm Node.js 24, npm lockfile, Vite build command, and existing quality scripts in `/home/atom/projects/AI_Practice/04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/package.json` and `/home/atom/projects/AI_Practice/04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/web/package.json`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Add the shared base-path resolver and artifact entry before any deployment story implementation.

**CRITICAL**: Complete this phase before implementing the workflow or public-site documentation.

- [X] T003 Create `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/web/src/deployment-base.ts` with a pure resolver that defaults to `/opspilot/` locally and returns `/<repository>/opspilot/` for `GITHUB_REPOSITORY=DhBarboza/AI_Practice`
- [X] T004 [P] Create `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/web/src/deployment-base.test.ts` using `node:test` to verify local fallback and repository-prefixed base-path resolution
- [X] T005 Update `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/web/vite.config.ts` to derive the Vite `base` from `web/src/deployment-base.ts`
- [X] T006 [P] Create `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/web/pages-root.html` as a top-level artifact entry that links to `./opspilot/`

**Checkpoint**: The app can resolve either local or project-Pages base paths and has a defined top-level artifact entry.

---

## Phase 3: User Story 1 - Publish the OpsPilot web app (Priority: P1) MVP

**Goal**: Build and deploy the existing War Room automatically from `main` or manually from `main`, with least-privilege permissions and failed-step visibility.

**Independent Test**: Trigger the workflow on `main`, confirm build/typecheck/test success, inspect the artifact layout, and verify the deploy job publishes the same source revision.

### Tests for User Story 1

- [X] T007 [P] [US1] Run `npm run typecheck` and `npm test` after the base-path implementation in `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/`
- [X] T008 [P] [US1] Run `GITHUB_REPOSITORY=DhBarboza/AI_Practice npm run web:build` and verify `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/web/dist/index.html` uses assets beneath `/AI_Practice/opspilot/`

### Implementation for User Story 1

- [X] T009 [US1] Create `.github/workflows/deploy-opspilot-pages.yml` with push triggers for `main` affecting `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/**` or the workflow file and a `workflow_dispatch` manual trigger
- [X] T010 [US1] Configure the build job in `.github/workflows/deploy-opspilot-pages.yml` to run on `ubuntu-latest`, grant `contents: read`, reject a manual selected ref unless it is `main`, use `actions/checkout@v7` and `actions/setup-node@v7`, run `npm ci`, `npm run typecheck`, `npm test`, and `GITHUB_REPOSITORY=${GITHUB_REPOSITORY} npm run web:build` from `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/`
- [X] T011 [US1] Stage only `web/dist/` under `opspilot/` and copy `web/pages-root.html` to the artifact top-level `index.html` in `.github/workflows/deploy-opspilot-pages.yml`
- [X] T012 [US1] Upload the staged artifact with `actions/upload-pages-artifact@v5` and never include `.env`, API credentials, backend source, or database files
- [X] T013 [US1] Add a dependent deploy job in `.github/workflows/deploy-opspilot-pages.yml` that uses only `pages: write` and `id-token: write`, targets the `github-pages` environment, and runs `actions/deploy-pages@v5`
- [X] T014 [US1] Make workflow required steps fail the run normally, expose the deployed environment URL, and verify no `contents: write` or repository-content publishing permission is configured

**Checkpoint**: A relevant push or manual `main` run builds, stages, uploads, and deploys the static app; required failures are failed workflow runs.

---

## Phase 4: User Story 2 - Open the published War Room (Priority: P1)

**Goal**: Ensure the deployed application is reachable at the project-prefix plus `/opspilot/` path and loads all assets on direct navigation and refresh.

**Independent Test**: Open `https://dhbarboza.github.io/AI_Practice/opspilot/`, refresh it, and confirm HTML, JavaScript, and CSS assets resolve under that URL with no 404 responses.

### Implementation for User Story 2

- [X] T015 [US2] Validate the generated artifact layout as `index.html` plus `opspilot/index.html` and `opspilot/assets/` in `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/specs/018-github-pages-deploy/quickstart.md`
- [X] T016 [US2] Stage `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/web/dist/` beneath the artifact `opspilot/` directory while preserving the Vite base `/<repository>/opspilot/`
- [ ] T017 [US2] Verify the repository project root entry links to `./opspilot/` and the War Room shell loads at `https://dhbarboza.github.io/AI_Practice/opspilot/`
- [ ] T018 [US2] Verify direct navigation and refresh of `https://dhbarboza.github.io/AI_Practice/opspilot/` resolve the application without asset 404s or not-found responses

**Checkpoint**: The published project root links to the War Room and refresh/direct navigation remain on the application path.

---

## Phase 5: User Story 3 - Understand and verify deployment (Priority: P2)

**Goal**: Give maintainers reproducible setup, trigger, verification, and API/CORS instructions.

**Independent Test**: Follow `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/README.md` from a clean checkout and identify the URL, Actions publishing setup, triggers, verification checks, and API boundary.

### Implementation for User Story 3

- [X] T019 [US3] Create `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/README.md` with the project Pages URL pattern `https://<owner>.github.io/<repository>/opspilot/` and the current `https://dhbarboza.github.io/AI_Practice/opspilot/` URL
- [X] T020 [US3] Document enabling GitHub Pages with GitHub Actions as the publishing source and the automatic/manual deployment triggers in `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/README.md`
- [X] T021 [US3] Document workflow verification for successful build, artifact upload, deployment, direct navigation, refresh, asset loading, and failed build/deploy distinction in `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/README.md`
- [X] T022 [US3] Document that GitHub Pages hosts only static files, the API remains separately hosted, its CORS allow-list must include exactly `https://dhbarboza.github.io`, CORS does not authorize requests, and no API credentials or secrets belong in the static artifact

**Checkpoint**: A maintainer can configure, trigger, and verify publication and API CORS without undocumented steps.

---

## Phase N: Polish & Cross-Cutting Concerns

**Purpose**: Final validation and deployment hygiene.

- [X] T023 [P] Run `npm run typecheck` and `npm run test` from `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/` and confirm all checks pass
- [X] T024 [P] Rebuild and stage a clean local artifact matching `index.html` plus `opspilot/index.html` and `opspilot/assets/` from `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/`
- [X] T025 Review `.github/workflows/deploy-opspilot-pages.yml` for least-privilege permissions, failed-step propagation, and absence of `contents: write`
- [X] T026 [P] Review `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/README.md` and `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/specs/018-github-pages-deploy/quickstart.md` for URL, trigger, verification, CORS, and secret-handling consistency

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies - can start immediately
- **Foundational (Phase 2)**: Depends on Setup completion - BLOCKS all user stories
- **User Story 1 (Phase 3)**: Depends on Foundational completion
- **User Story 2 (Phase 4)**: Depends on User Story 1 artifact/workflow implementation
- **User Story 3 (Phase 5)**: Depends on Foundational completion; may proceed independently of US1/US2
- **Polish (Phase N)**: Depends on all desired user stories being complete

### User Story Dependencies

- **User Story 1 (P1)**: Builds and publishes the app; no dependency on the documentation story
- **User Story 2 (P1)**: Depends on the successful US1 artifact layout
- **User Story 3 (P2)**: Independent of the workflow result but must describe the actual artifact and URL contract

### Within Each User Story

- Tests should be written before the corresponding implementation where test tasks are included
- Base-path resolver and tests precede Vite configuration
- Workflow build implementation precedes deploy implementation
- Artifact layout validation follows workflow staging
- Story implementation complete before its checkpoint validation

### Parallel Opportunities

- T002 and T004/T006 can proceed independently after setup
- T007 and T008 can run after T003-T005
- T015-T018 can be validated independently after a successful artifact exists
- US3 documentation tasks can proceed in parallel with US1/US2 implementation after the design is known
- Polish tasks marked [P] can run in parallel after implementation

## Parallel Example: User Story 1

```bash
# Run quality checks after the base-path resolver is complete:
npm run typecheck
npm test

# Build and inspect the project-Pages bundle separately:
GITHUB_REPOSITORY=DhBarboza/AI_Practice npm run web:build
```

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational
3. Complete Phase 3: User Story 1
4. STOP and validate: trigger or locally reproduce the build and artifact layout
5. Deploy/demo the MVP before starting US2/US3 validation

### Incremental Delivery

1. Complete Setup + Foundational
2. Add User Story 1 and publish the MVP
3. Add User Story 2 and verify direct navigation and assets
4. Add User Story 3 and publish operator documentation
5. Finish cross-cutting validation

### Parallel Team Strategy

1. Team completes Setup + Foundational together
2. Developer A implements US1 workflow and artifact staging
3. Developer B prepares US2 URL/artifact validation
4. Developer C creates US3 README documentation
5. Rejoin for Polish and final verification
