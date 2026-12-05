# Concert Program: setup

The app lives at **https://oboeman123.github.io/concert/**.

- Teachers open that link, press **Customize**, build their program, and press **Publish** on the Publish tab.
- Each program gets its own link, for example `https://oboeman123.github.io/concert/?p=lincoln-winter-band-2026`, plus a QR code.
- Programs are saved in this repository in `concert/programs/` and stay there until a teacher takes theirs offline.
- A sample program is at `?p=demo`.

GitHub Pages can show the programs, but it can't save new ones. A small free **Cloudflare Worker** does the saving: it receives the program from the Publish button and commits it to this repository. You set it up once.

## 1. Make sure GitHub Pages is on

Repository **Settings → Pages**: Source **Deploy from a branch**, branch **master**, folder **/ (root)**.

## 2. Create a GitHub token for the Worker

1. Go to **github.com → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Fill in these fields:
   - **Name:** concert-program publisher.
   - **Expiration:** up to 1 year. Put a reminder on your calendar to make a new token.
   - **Repository access:** Only select repositories → **oboeman123.github.io**.
   - **Permissions → Repository permissions → Contents:** **Read and write**.
3. Generate the token and copy it. GitHub only shows it once.

## 3. Create the Cloudflare Worker (free)

1. Sign up at **dash.cloudflare.com**.
2. **Workers & Pages → Create → Create Worker** (Start with Hello World). Name it `concert-program` and press **Deploy**.
3. Press **Edit code**, delete everything, paste in all of `concert/worker/worker.js`, and press **Deploy**.
4. Open the Worker's **Settings → Variables and Secrets** and add these:

| Type   | Name              | Value |
|--------|-------------------|-------|
| Secret | `GITHUB_TOKEN`    | the token from step 2 |
| Secret | `ACCESS_CODE`     | a code you choose and give to teachers, for example `bands-2026` |
| Text   | `REPO`            | `oboeman123/oboeman123.github.io` |
| Text   | `BRANCH`          | `master` |
| Text   | `PROGRAMS_DIR`    | `concert/programs` |
| Text   | `SITE_URL`        | `https://oboeman123.github.io/concert/` |
| Text   | `ALLOWED_ORIGINS` | `https://oboeman123.github.io` |

5. Copy the Worker's address, for example `https://concert-program.your-name.workers.dev`.

## 4. Connect the app to the Worker

Edit `concert/config.js` on GitHub (pencil icon) and paste the address:

```js
publishEndpoint: 'https://concert-program.your-name.workers.dev',
```

Commit. After a minute, the Publish tab shows the **Publish online** form.

## 5. Share with teachers

Send them:

- the link: https://oboeman123.github.io/concert/
- the access code

When a teacher publishes, the app shows the following:

- **The link and QR code** to share with families. Use **Download QR code** for printed signs.
- **An edit code** such as `K7QM-3XPR-9WTD`. The same browser remembers it automatically. To edit from another computer, the teacher opens the app, goes to **Publish → Edit a program you published**, and enters the link name and the edit code.
- **Update published program:** pushes changes. They show within a minute or two.
- **Take program offline:** deletes the program from the website.

## Good to know

- **Programs are public.** Anyone with a link can see a program, and anyone can browse the files in this public repository. New class lists default to first name + last initial, and teachers must confirm they understand before they publish.
- **Link names are unique.** If a name is taken, the teacher is asked to choose another one, for example by adding the school name.
- **Wrong or leaked access code:** change `ACCESS_CODE` in Cloudflare. Teachers who already published keep editing their own programs with their edit codes.
- **Free limits:** Cloudflare's free plan allows 100,000 requests a day, far more than needed. GitHub Pages rebuilds after each publish, usually in under a minute.
- **Removing a program yourself:** delete its two files (`name.json` and `name.key`) in `concert/programs/`.
