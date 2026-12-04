# Published Site Contract

## Public paths

- Repository project site: `https://<owner>.github.io/<repository>/`.
- War Room application: `https://<owner>.github.io/<repository>/opspilot/`.
- The repository project-site root includes a simple entry that links to the War Room application.
- The app's HTML, JavaScript, and CSS assets resolve beneath the repository prefix and `/opspilot/`.
- Directly opening and refreshing the application URL loads the app without a server-side rewrite.

For the current `DhBarboza/AI_Practice` repository, the expected app path is `https://dhbarboza.github.io/AI_Practice/opspilot/`.

## API boundary

- GitHub Pages publishes static frontend files only; it does not host the OpsPilot API.
- The API base URL remains configured through the existing War Room settings.
- The API must allow the exact browser origin `https://dhbarboza.github.io` in its CORS allow-list.
- CORS does not authenticate or authorize API requests.
- No API credentials or secrets are placed in the repository workflow output or static artifact.
