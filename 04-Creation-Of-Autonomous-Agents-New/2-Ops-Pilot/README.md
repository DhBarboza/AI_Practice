# OpsPilot

OpsPilot includes a browser-based War Room in `web/`.

## GitHub Pages deployment

The repository deploys the War Room through GitHub Actions.

- Project Pages URL pattern: `https://<owner>.github.io/<repository>/opspilot/`
- This repository's War Room: `https://dhbarboza.github.io/AI_Practice/opspilot/`
- Automatic trigger: push changes to `main` under `04-Creation-Of-Autonomous-Agents-New/2-Ops-Pilot/` or change `.github/workflows/deploy-opspilot-pages.yml`
- Manual trigger: open **Actions > Deploy OpsPilot to GitHub Pages > Run workflow**, and select `main`

Manual runs selected from another ref are rejected before build or deployment.

## Enable Pages

1. Open the repository's **Settings > Pages**.
2. Set the publishing source to **GitHub Actions**.
3. Merge or push a relevant change to `main`, or run the workflow manually.
4. Approve the `github-pages` environment if repository environment protection rules require it.

GitHub Pages may take a short period to publish after the deploy step completes.

## Verify a deployment

1. Open the workflow run and confirm its build job completed typecheck, tests, the Vite production build, artifact staging, and artifact upload.
2. Confirm the deploy job completed and its environment URL identifies the Pages deployment.
3. Open `https://dhbarboza.github.io/AI_Practice/opspilot/`.
4. Refresh the page and open browser developer tools.
5. Confirm the JavaScript and CSS requests load successfully without 404 responses.
6. Confirm the project Pages root redirects or links to `./opspilot/`.

A failed build, upload, or deployment is reported as a failed Actions run. It must not be treated as a successful publication.

## API boundary and CORS

GitHub Pages hosts only the static War Room application. It does not host the OpsPilot API or database.

The API remains separately deployed and must add the exact browser origin to its CORS allow-list:

```text
https://dhbarboza.github.io
```

Do not include the repository path in the CORS origin. CORS does not authenticate or authorize API requests. Configure API authorization separately.

Do not place API credentials, provider keys, `.env` files, or other secrets in workflow variables or the static web artifact.
