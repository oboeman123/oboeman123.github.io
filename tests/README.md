# Automatic checks and the test copy

- **concert-test/** is the test copy of the app: https://oboeman123.github.io/concert-test/ (it shows a red "Test copy" badge).
  Changes go here first. It uses the same accounts and publishing service as the live site, so it shows your real programs.
- **concert/** is the live site that teachers and families use. Don't edit it directly.
- **Make it live:** GitHub → Actions → **Make test copy live** → Run workflow. It runs the checks on the test copy,
  copies it to concert/ (keeping concert/config.js and SETUP.md), checks again and publishes. If a check fails, nothing changes.
- **Checks** (`tests/smoke.mjs`) run on every push, against a local copy of the site and of the publishing worker,
  in a real browser. They never touch the real service. To run them on a computer: `cd tests && npm install && node smoke.mjs concert-test`.
- After changing `studio.js` or `studio.css`, run `node concert-test/tools/stamp.mjs`.
