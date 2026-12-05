# Concert Program: setup

The app lives at **https://oboeman123.github.io/concert/**.

- Teachers open that link and land on **My programs**, a welcome screen listing their programs. **New program** starts one; **Open** continues one; **Duplicate** reuses last year's as a starting point.
- **Publish** on the Publish tab puts it online. Publishing again **replaces** the program at the same link; it never makes a second copy.
- Teachers can **create an account** (user name + password). Their programs are then saved online and open on any device. Without an account, programs stay in that browser.
- Each program gets its own link, for example `https://oboeman123.github.io/concert/?p=lincoln-winter-band-2026`, plus a QR code.
- Programs are saved in this repository in `concert/programs/` and stay there until a teacher takes theirs offline.
- A sample program is at `?p=demo`.

GitHub Pages can show the programs, but it can't save new ones. A small free **Cloudflare Worker** does the saving: it receives the program from the Publish button and commits it to this repository. It also stores teacher accounts and their unpublished programs privately in Cloudflare KV, which is not public like the repository. You set it up once.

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
| Secret | `ACCESS_CODE`     | a code you choose and give to teachers, for example `bands-2026`. Needed to create an account. |
| Secret | `SESSION_SECRET`  | any long random text, for example 40 random letters and numbers. Keeps sign-ins secure. |
| Text   | `REPO`            | `oboeman123/oboeman123.github.io` |
| Text   | `BRANCH`          | `master` |
| Text   | `PROGRAMS_DIR`    | `concert/programs` |
| Text   | `SITE_URL`        | `https://oboeman123.github.io/concert/` |
| Text   | `ALLOWED_ORIGINS` | `https://oboeman123.github.io` |

5. **For accounts:** in the Cloudflare dashboard go to **Storage & Databases → KV → Create**, and name it `concert-program`. Then open your Worker's **Settings → Bindings → Add → KV namespace**. Set **Variable name** to `DB` and pick `concert-program`. Deploy.
6. Copy the Worker's address, for example `https://concert-program.your-name.workers.dev`. To check it, open that address plus `/status` in a browser. It should show `"accounts":true`.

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

Teachers should press **Create account** on the welcome screen and enter the access code, a user name and a password. The app then shows a **recovery code**, which they need if they forget their password. You can't reset passwords for them, so remind them to save it.

When a teacher publishes, the app shows the following:

- **The link and QR code** to share with families. Use **Download QR code** for printed signs.
- **An edit code** such as `K7QM-3XPR-9WTD`, for teachers without an account. The same browser remembers it automatically. To edit from another computer, the teacher enters the link name and edit code under **Have an edit code?** on the welcome screen. Teachers with an account don't need it.
- **Update published program:** pushes changes. They show within a minute or two.
- **Take program offline:** deletes the program from the website.

## Good to know

- **Programs are public.** Anyone with a link can see a program, and anyone can browse the files in this public repository. New class lists default to first name + last initial, and teachers must confirm they understand before they publish.
- **Link names are unique.** If a name is taken, the teacher is asked to choose another one, for example by adding the school name.
- **Wrong or leaked access code:** change `ACCESS_CODE` in Cloudflare. Existing accounts and edit codes keep working.
- **Sign everyone out:** change `SESSION_SECRET`. Sign-ins otherwise last 60 days.
- **Shared computers:** teachers should use **Sign out and clear this device** on the welcome screen.
- **Free plan limits:** Cloudflare KV's free plan allows 1,000 saves a day across all teachers. Each save is one write. Programs save to the account about once a minute while someone edits, and when they leave the editor. That is plenty for a department. If the limit is ever reached, saves still work in the browser and catch up the next day.
- **Free limits:** Cloudflare's free plan allows 100,000 requests a day, far more than needed. GitHub Pages rebuilds after each publish, usually in under a minute.
- **Removing a program yourself:** delete its two files (`name.json` and `name.key`) in `concert/programs/`.
