# Concert Program: how it's set up

Everything is set up and working.

- **App for teachers:** https://oboeman123.github.io/concert/
- **Sample program:** https://oboeman123.github.io/concert/?p=demo
- **Admin page:** https://oboeman123.github.io/concert/admin.html — needs the admin code, the `ADMIN_CODE` secret in Cloudflare. Don't put it in this repository.
- **Teacher access code:** the `ACCESS_CODE` secret in Cloudflare. It's needed to create an account. Share it with teachers privately, and don't put it in this repository.

## How teachers use it

1. Open https://oboeman123.github.io/concert/.
2. Under **Create account**, enter the access code, a user name and a password. Save the **recovery code** it shows; it's the only way back in after a forgotten password.
3. Press **New program**, then fill in the tabs. Work saves automatically to the account, so it opens on any device.
4. On the **Publish** tab, pick a link name and press **Publish program**. Share the link or download the QR code.
5. To change something later, open the program from **My programs**, edit it, and press **Update published program**. It replaces the program at the same link right away.

## Admin page

Sign in with the admin code to see every teacher and every published program. From there you can:

- **Unlock** an account that is locked after too many wrong passwords.
- **Reset a password.** You choose the new password; the teacher is signed out everywhere and gets a new recovery code, which the page shows once.
- **Delete an account**, with its saved programs and, if you tick the box, its published programs.
- **Take a program offline.** The teacher keeps their copy and can publish it again.

Wrong admin codes lock that computer out for 15 minutes after 10 tries. To change the code, edit `ADMIN_CODE` in Cloudflare.

## Where things live

- **The app** (this folder) is on GitHub Pages in this repository.
- **The publishing service** is a Cloudflare Worker at `https://concert-program.oboeman123.workers.dev`. Its code is `worker/worker.js`. Opening `/status` on that address shows whether it is running.
- **Teacher accounts and published programs** are stored in Cloudflare KV, in a namespace called `concert-program`. They are private there, but a published program can be seen by anyone with its link.

## Changing things

Go to the Cloudflare dashboard → Workers & Pages → concert-program → Settings → Variables and Secrets.

- **New access code:** edit `ACCESS_CODE`. Existing accounts keep working.
- **Sign everyone out:** edit `SESSION_SECRET` to any new long random text.
- **New admin code:** edit `ADMIN_CODE`.

## Limits on the free plan

- **About 1,000 saves a day across all teachers.** Programs save once a minute while someone edits.
- **About 100,000 program views a day.** That's plenty for school concerts.
