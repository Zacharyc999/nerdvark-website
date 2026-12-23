# Nerdvark Hub Desktop for Windows

This is the owner-only Windows tray app for running Nerdvark Hub on one PC. It bundles the
existing Hub (`hub/server/src`, unchanged) with its own Node 24 runtime and `cloudflared`, binds the Hub
only to `127.0.0.1:8787`, and connects it to the internet through a named Cloudflare Tunnel.

- **No Docker, no separate Node install, no router port forward.** The app starts the Hub and
  `cloudflared` as child processes.
- **Hub address is a setting.** The documented example is `https://hub.nerdvark.com`; the app never
  hardcodes a domain. Passkeys and cookies are tied to the address, so set the final address first.
- **Secrets are encrypted.** The Cloudflare Tunnel token, the GitHub token for Site Updates and the
  one-time owner setup code are stored in `secrets.json` with Electron `safeStorage` (Windows DPAPI,
  tied to the Windows user). `settings.json` holds only the Hub address and the Start with Windows flag.
- **Owner setup is one-time.** While no owner exists, the app shows a 48-character hex setup code,
  passes it to the Hub only while pending, and clears it and restarts the Hub after the Hub SQLite
  database shows an owner or a consumed setup code.
- **The installer is an owner-only download.** The public repository does not publish the installer
  as an artifact. The workflow publishes it to the private GitHub release repository
  `Zacharyc999/nerdvark-hub-desktop-releases`.
- **Updates replace the old version cleanly.** Run a newer `Nerdvark-Hub-Setup-<version>.exe` over
  the installed copy. Setup stops the running app (a clean quit, then a forced stop if it does not
  exit), uninstalls the old version, removes the old files, installs the new version in the same
  folder and keeps `%APPDATA%\Nerdvark Hub`. The status window and the tray tooltip show the
  installed version (for example `Version 0.1.3` and `Nerdvark Hub 0.1.3: Online`).

## Data and install locations

| Item | Location |
| --- | --- |
| App install (per-user, no admin) | `%LOCALAPPDATA%\Programs\Nerdvark Hub\` |
| Settings | `%APPDATA%\Nerdvark Hub\settings.json` |
| Encrypted tokens (tunnel, GitHub) and pending owner setup code | `%APPDATA%\Nerdvark Hub\secrets.json` |
| Hub SQLite database | `%APPDATA%\Nerdvark Hub\data\hub.sqlite` |
| Backups (newest 7 kept) | `%APPDATA%\Nerdvark Hub\backups\hub-*.sqlite` |
| Logs (rotated at 1 MB to `.old`) | `%APPDATA%\Nerdvark Hub\logs\hub.log`, `tunnel.log` |
| Local Hub listener | `http://127.0.0.1:8787` only (never `0.0.0.0`, never LAN) |

Uninstalling removes the app, shortcuts, and bundled runtime. It keeps `%APPDATA%\Nerdvark Hub`
(database, settings, secrets, backups, logs) so a reinstall keeps the owner account. Installing a
newer version over an older one does the same: setup stops the running app, uninstalls the old
version, removes the old files and installs the new version in the same folder. Delete the
`%APPDATA%\Nerdvark Hub` folder manually only if you want a clean start.

## What Zach does once (in order)

Do the parts below in this order. Parts A and B can be done in parallel; Part C needs the domain
active in Cloudflare; Part D needs the installer and the tunnel token; Part E needs Part D online;
Parts G and H need the owner account and the Cloudflare zone active. **Until Part G's custom-domain
cutover, `https://nerdvark.com` keeps running on Freebuff.**

### Part A — Private release download

The private release repository and the `HUB_DESKTOP_RELEASE_TOKEN` secret do not exist yet. Until
they do, the Windows workflow still builds and tests the installer, then stops with a clear error
that names the missing secret. Nothing is uploaded to the public repository.

1. On GitHub, create a **private** repository named `nerdvark-hub-desktop-releases` under
   `Zacharyc999`. An empty repository is fine: the workflow adds an initial `README.md` commit
   automatically before it creates the release.
2. Create a **fine-grained personal access token**:
   - GitHub → your avatar → **Settings** → **Developer settings** → **Personal access tokens** →
     **Fine-grained tokens** → **Generate new token**.
   - Resource owner: `Zacharyc999`.
   - Repository access: **Only select repositories** → `Zacharyc999/nerdvark-hub-desktop-releases`.
   - Repository permissions: **Contents: Read and write**. (`Metadata: Read-only` is added
     automatically.)
   - Pick an expiration you are comfortable renewing.
3. In the public repository `Zacharyc999/nerdvark-website`, go to **Settings** → **Secrets and
   variables** → **Actions** → **New repository secret**. Name it `HUB_DESKTOP_RELEASE_TOKEN` and
   paste the fine-grained token. Do not use an environment secret and do not put the token in a file.
4. Run the **Hub Desktop (Windows)** workflow (push a change under `hub/desktop/`, or use **Actions**
   → **Hub Desktop (Windows)** → **Run workflow**). After all Windows checks pass, the last step
   publishes `Nerdvark-Hub-Setup-0.1.3.exe` to a release tagged `hub-desktop-v0.1.3` in
   `Zacharyc999/nerdvark-hub-desktop-releases`. If the private repository is empty, this step first
   adds an initial `README.md` commit so GitHub can create the release.
5. Download the installer from that private repository's **Releases** page while signed in as Zach.
   To give someone else access, add them as a collaborator on the private release repository, or
   send the file directly. Never attach the installer to the public repository, a public issue, or a
   public chat.

If the secret is missing, the publish step fails with
`Missing HUB_DESKTOP_RELEASE_TOKEN secret` and leaves the tested installer unpublished. If the
private repository is missing or the token lacks access, it fails with
`Private release repository not reachable` naming the repository. If the repository is empty, the
step adds an initial `README.md` commit automatically; if that commit fails, it fails with
`Could not initialize empty release repository` (add a README commit in GitHub and rerun). If
GitHub still cannot create the release or upload the installer, the step fails with
`Could not publish release` or `Could not upload installer`.

### Part B — Move `nerdvark.com` DNS to Cloudflare (Porkbun and Cloudflare)

Moving nameservers moves **all** DNS for `nerdvark.com` (including the website records), not just
`hub`. Keep the domain registered at Porkbun; you are only changing who runs DNS.

1. Check the existing DNS records at Porkbun first: sign in at porkbun.com → **Domain Management** →
   `nerdvark.com` → **DNS Records**. Take note of records for the website (`A`, `AAAA`, `CNAME` for
   `@`/`www`) and any email, verification, or other `TXT`/`MX` records. You will confirm these exist
   in Cloudflare before switching nameservers.
2. In Cloudflare (dash.cloudflare.com), choose **Add a domain** (or **Add a site**), enter
   `nerdvark.com`, and select the **Free** plan. Let Cloudflare scan the existing records. Compare
   the scanned list with the Porkbun list and add anything important that is missing (website
   `A`/`AAAA`/`CNAME`, email `MX`/`TXT`, verification records). Do not add a `hub` record yet.
3. Cloudflare shows two nameservers for the zone, for example `elsa.ns.cloudflare.com` and
   `rob.ns.cloudflare.com`. Use the exact pair Cloudflare shows for your account.
4. In Porkbun: **Domain Management** → `nerdvark.com` → **Authoritative Nameservers** (the
   nameserver fields). Replace the Porkbun nameservers with the two Cloudflare nameservers and save.
   If Porkbun asks about DNS hosting/nameservers, choose to use custom/authoritative nameservers.
   Do not use URL forwarding.
5. Wait for Cloudflare to show the zone as **Active** (usually minutes, sometimes up to 24 hours).
   Use **Check nameservers now** if it is slow. Check from Windows PowerShell:

   ```powershell
   Resolve-DnsName nerdvark.com -Type NS
   ```

   The answer must list the two Cloudflare nameservers. Once the zone is active, open the site
   (`https://nerdvark.com`) and confirm it still loads. If it does not, compare the Cloudflare DNS
   records against the records you noted in step 1 and fix them.

### Part C — Create the named Cloudflare Tunnel and copy the token

A named tunnel with a stable DNS name is required. Quick `trycloudflare.com` tunnels get random
addresses on every start and break passkeys. The desktop app runs `cloudflared tunnel run` with the
token, so do **not** run the install command from Cloudflare and do **not** install `cloudflared` as
a Windows service.

1. In the Cloudflare dashboard, open **Zero Trust** (some accounts label it **Cloudflare One**) →
   **Networks** → **Tunnels** → **Create a tunnel**. If prompted for a plan, the Free plan is enough.
2. Choose **Cloudflare** (cloudflared connector). Name the tunnel `nerdvark-hub` and save.
3. Cloudflare shows an install command that contains the tunnel token. Choose Windows only to see
   the right command format, then **copy only the token value** — the long base64-like string after
   `cloudflared.exe service install` (or in the token field). Never put the token in a ticket, chat,
   screenshot, or the repository.
4. Continue to **Public Hostnames** → **Add a public hostname**:
   - Subdomain: `hub`
   - Domain: `nerdvark.com`
   - Path: leave empty
   - Service type: `HTTP`
   - URL: `127.0.0.1:8787`
   - Save the tunnel.
5. Cloudflare automatically creates a proxied DNS record `hub.nerdvark.com` pointing at
   `<tunnel-id>.cfargotunnel.com`. In the zone's **DNS** → **Records**, confirm a `CNAME` for `hub`
   with proxy status **Proxied** (orange cloud). If it is not there, add it manually: type `CNAME`,
   name `hub`, target `<tunnel-id>.cfargotunnel.com` (the tunnel ID is on the tunnel overview page,
   not the token), TTL Auto, Proxied. Do not add an `A`/`AAAA` record for `hub`.
6. Leave **Cloudflare Access**, **Under Attack Mode**, and bot/WAF challenges off for
   `hub.nerdvark.com`. The Hub already has passkey login and its own rate limits; an Access login or
   challenge page in front of it would block passkey/Connector requests. No router port forward is
   needed.

You can create the tunnel before the app is installed. The tunnel shows **no connectors** until the
app runs on the PC; that is expected.

### Part D — Install and connect the app

1. Run `Nerdvark-Hub-Setup-0.1.3.exe` from the private release. The installer is unsigned, so
   Windows SmartScreen may say **Windows protected your PC**: choose **More info** → **Run anyway**,
   but only for the file from the private release repository.
2. The installer is per-user and needs no administrator password. It installs under
   `%LOCALAPPDATA%\Programs\Nerdvark Hub\` and creates desktop and Start Menu shortcuts. Launch
   **Nerdvark Hub** from the Start Menu or desktop.
3. The status window opens. If no owner exists yet, an **Owner setup code** panel shows a
   48-character hex code. Keep this window open until owner setup is finished.
4. In **Cloudflare Tunnel and address**:
   - **Hub address:** enter `hub.nerdvark.com` or `https://hub.nerdvark.com` (the final address).
     The app normalizes it to `https://hub.nerdvark.com`.
   - **Cloudflare Tunnel token:** paste the token from Part C.
   - Click **Save settings**. Saving restarts the Hub and tunnel.
5. Wait up to about 20 seconds. The badges should change to **Healthy** (Hub) and **Online**
   (Tunnel). The tray tooltip and first menu line show `Nerdvark Hub 0.1.3: Online` (the
   installed version then the status). The status window top bar shows `Version 0.1.3`. **Tunnel** shows
   **Checking** while it verifies `https://hub.nerdvark.com/healthz`; **Not set** means no token is
   saved yet.
6. Close the window with the X if you like: the app keeps running in the notification area (tray).
   Right-click the tray icon for **Open Nerdvark Hub**, **Open Hub**, **Site Updates**,
   **Open Site Updates in browser**, **Copy address**, **Backup now**, **Start with Windows**, and
   **Quit**. **Quit** stops the Hub and tunnel; closing the window does not.

Leaving the token box blank when saving keeps the saved encrypted token; paste a new token only to
replace it. To change the Hub address later, see **Changing the Hub address later** below.

### Changing the Hub address later

The Hub address field is always editable in the status window. A wrong Hub address shows up as
**Cross-origin requests are not allowed.** when you sign in, create an account or change settings.
For example, if the app saved `https://www.nerdvark.com` (the website) but you open the Hub at
`https://hub.nerdvark.com`, the Hub rejects every form because the page address does not match the
saved address. The public health check also fails, because `<wrong address>/healthz` is not a Hub,
so Tunnel shows **Offline** with a message to check the Hub address. Owner-only access is not the
cause: the signup page is public, and the Hub accepts the owner setup code only while no owner
exists. Change a wrong Hub address like this:

1. Open **Nerdvark Hub** from the tray or Start Menu. The saved address is in **Cloudflare Tunnel and
   address**.
2. Edit **Hub address**, for example to `https://hub.nerdvark.com`. When the typed address differs
   from the saved one, a warning line appears under the field.
3. Leave **Cloudflare Tunnel token** blank to keep the saved token. Paste a token only to replace it.
4. Click **Save settings**. A confirmation box appears in the window. It shows the saved address and
   the new address and says that old passkeys and cookies stop working at the new address.
5. Click **Change address and restart** to continue, or **Cancel** to keep the old address. Cancel
   changes nothing and does not restart the Hub.
6. Wait for the Hub badge to show **Healthy** and the Tunnel badge to show **Online** (up to about
   20 seconds). The app stops the old Hub process and waits for it to exit before it starts the new
   one, so port 8787 is free. The new Hub runs with the new address and the new passkey domain.
7. Open the new address. Old passkeys and cookies stop working, so sign in again there. If no owner
   exists yet, the **Owner setup code** panel is still shown; copy the code and use it when you
   create the owner account at the new address. If the owner account already exists and its passkey
   is tied to the old address, use one of the 10 recovery codes on the Hub sign-in page, then add a
   new passkey at the new address. The Hub database, users, devices and history stay in the same
   files.

### Updating to a newer version

The release repository `Zacharyc999/nerdvark-hub-desktop-releases` is private, so the app cannot
check it for updates without a token. The app stores no GitHub token for updates and there is no
in-app update check. To update, download the new installer from the private repository's
**Releases** page while signed in as Zach.

The current release is tag `hub-desktop-v0.1.3` with file `Nerdvark-Hub-Setup-0.1.3.exe`. Do these
steps for every update:

1. Run the new `Nerdvark-Hub-Setup-<version>.exe` (for example `Nerdvark-Hub-Setup-0.1.3.exe`). It
   does not matter whether Nerdvark Hub is open, hidden in the tray, or closed. The installer is
   unsigned, so SmartScreen may say **Windows protected your PC**: choose **More info** → **Run
   anyway**, only for the file from the private release repository.
2. Setup stops any running Nerdvark Hub before it changes files:
   - Versions 0.1.2 and newer close cleanly. Setup starts `Nerdvark Hub.exe --quit-existing`, which
     asks the running copy to stop the Hub, stop the tunnel and quit. Setup waits up to 8 seconds
     for it.
   - If the app is still running after that (for example the old version, or a leftover bundled
     `node.exe` or `cloudflared.exe` holding files open), setup force-stops every process whose
     program file is inside the install folder.
   - If a process still cannot be stopped, setup shows a message and stops before changing any
     file. Click **Quit** in the tray menu, then run setup again.
3. Setup runs the old version's uninstaller silently. The old version's files, shortcuts and
   Add/Remove Programs entry are removed, and the old install folder is cleared so no old files
   stay behind.
4. Setup installs the new version in the same folder (`%LOCALAPPDATA%\Programs\Nerdvark Hub\`).
   It does not ask for an administrator password.
5. On the last page, leave **Run Nerdvark Hub** checked and click **Finish** to start the new
   version, or start it from the Start Menu.
6. Check the version: the top bar of the status window shows **Version 0.1.3** (or the new
   version), and the tray tooltip and first tray menu line show `Nerdvark Hub 0.1.3: ...`.
7. Check that Hub shows **Healthy**, Tunnel shows **Online**, and the Hub address, tunnel token,
   GitHub token, owner account, database and backups are still there. They live in
   `%APPDATA%\Nerdvark Hub`, which setup keeps untouched.

Updating from 0.1.0 or 0.1.1: those versions cannot be asked to quit, so setup force-stops them
right away. The Hub SQLite database and `%APPDATA%\Nerdvark Hub` are not changed by the stop. The
first version that closes cleanly when setup asks is 0.1.2, so every later update closes the app
from the tray first and only force-stops leftovers.

If a previous update left old files behind (for example a half-replaced 0.1.1 install), installing
0.1.2 or newer over it cleans the whole install folder first, so the stale files are removed.

### Part E — Create the owner account

1. Open `https://hub.nerdvark.com` and choose **Create account**.
2. Enter a username. Paste the code from the app's **Owner setup code** panel (use **Copy setup
   code**). Put it in the **Owner setup code** field on the signup page.
3. Press **Create account with a passkey** and complete the Windows passkey prompt. Save the 10
   recovery codes the Hub shows once, in a safe place.
4. Within about 5 seconds the app detects the owner in the Hub SQLite database. The Owner setup
   code panel disappears, the code is removed from memory and from `secrets.json`, and the app
   restarts the Hub without the setup-code environment variable. The Hub badge briefly shows
   Checking/Restarting, then Healthy again. No further setup code is generated while an owner exists.
5. Open the account page: the owner sees the **Owner admin** button. Open
   `https://hub.nerdvark.com/admin` and confirm users, devices, settings, sign-ins, the admin action
   log, and the owner-only **Site updates** section load.
6. In a private window, create a second normal account with a passkey and **without** an owner
   setup code. Confirm there is no **Owner admin** button, and opening `/admin` returns HTTP 403
   with **Owner access only** and no admin data. Existing Hub `/admin`, rate-limit, and admin
   passkey-recheck behavior is unchanged.

### Part F — Confirm everything works

1. **Public health:** open `https://hub.nerdvark.com/healthz`. Expect JSON containing
   `"ok":true`; `serverKeys` lists key names only. The app uses the same check for its Tunnel badge.
2. **Local health:** on the PC, open `http://127.0.0.1:8787/healthz`. Expect `"ok":true`.
3. **LAN unreachable:** find the PC's LAN IPv4 address (`ipconfig`, for example `192.168.1.50`) and
   from another device on the same network open `http://192.168.1.50:8787/healthz`. It must fail
   (connection refused or timeout). If it answers, the Hub is exposed on the LAN and you should stop
   and check the app version and logs.
4. **Backup now:** click **Backup now** in the app (or tray). Expect
   `Backup saved: hub-....sqlite (<bytes> bytes)`. Check that `%APPDATA%\Nerdvark Hub\backups`
   contains the new file and that older files beyond the newest 7 are removed. Backups are manual;
   there is no scheduled backup.
5. **Tray and sleep behavior:** close the status window and confirm the tray icon stays and the
   public URL still works. Choose **Quit** and confirm the public URL stops working. Start the app
   again and confirm it comes back Online. Sleep or shut down the PC and the public Hub is offline
   until it wakes.
6. **Start with Windows:** the checkbox is on by default. When enabled, the next sign-in starts the
   app hidden in the tray (`--hidden`). Untick it to stop that.
7. **Logs:** `%APPDATA%\Nerdvark Hub\logs\hub.log` and `tunnel.log` show process output. The app
   redacts the tunnel token, GitHub token and owner setup code, but review logs before sharing them anywhere.
8. **Connector:** in the Connector's status window, enter `https://hub.nerdvark.com` as the Hub
   address. No Connector code changed for the desktop app.

### Part G — Cloudflare Pages project, secrets and first deploy (the cutover)

The site build is now `npm run build` (`site/scripts/build-site.mjs`). It copies only the allowlisted
site files and `assets/` into `site/dist/`, copies `site/worker.js` unchanged to `site/dist/_worker.js`,
and leaves `site/dist/` untracked (it is gitignored). `freebuff-site.json` and `.assetsignore` stay in place
during the cutover, and the live Freebuff site is not changed. **Until the custom-domain step below,
`https://nerdvark.com` keeps running on Freebuff.**

1. In the Cloudflare dashboard open **Workers & Pages** → **Create** → **Pages** → **Upload assets**
   (Direct Upload). Name the project `nerdvark-site`, set the production branch to `main`, and create
   it. If Cloudflare asks for a first file upload, upload any small placeholder `index.html`; the
   first workflow run replaces it. (Alternative on the PC from the repository folder:
   `npx wrangler pages project create nerdvark-site --production-branch=main`.)
2. Create a Cloudflare API token: avatar → **My Profile** → **API Tokens** → **Create Token** →
   **Create Custom Token**. Name it `nerdvark-site-pages`. Permissions: **Account** →
   **Cloudflare Pages** → **Edit**. Account Resources: include your account. Create it and copy the
   token.
3. Copy the **Account ID** from the Cloudflare dashboard (Workers & Pages or the account home; it is
   also in the dashboard URL).
4. In GitHub `Zacharyc999/nerdvark-website` → **Settings** → **Secrets and variables** → **Actions**
   → **New repository secret**, add:
   - `CLOUDFLARE_API_TOKEN` = the token from step 2.
   - `CLOUDFLARE_ACCOUNT_ID` = the account ID from step 3.
   Do not put either value in a file or chat.
5. Do not add AI keys to the Pages project. The Worker ignores server keys and uses only the key
   each visitor saves in the site's **Settings / Keys** panel. Leave `nerdvark-site` → **Settings**
   → **Variables and Secrets** empty for AI providers. Never put keys in the repository.
6. In GitHub open **Actions** → **Site (Cloudflare Pages)** → **Run workflow** → branch `main` →
   **Run workflow**. It runs `npm run test:worker`, `npm run test:site`, `npm run build`, checks both
   Cloudflare secrets, then runs `wrangler pages deploy site/dist --project-name=nerdvark-site
   --branch=main`. A missing secret stops it with a plain error naming that secret.
7. Wait for the run to finish green. Open `https://nerdvark-site.pages.dev/` and
   `https://nerdvark-site.pages.dev/api/health` (expect `{"ok":true,"chat":true}`). Check the home
   page and live chat with your own browser key.
8. In Cloudflare **Workers & Pages** → `nerdvark-site` → **Custom domains** → **Set up a custom
   domain**, enter `nerdvark.com` (and `www.nerdvark.com` if you use it). Cloudflare shows the DNS
   records to create. In the `nerdvark.com` zone, replace the old website `A`/`AAAA`/`CNAME` records
   for `@`/`www` with the Pages records Cloudflare shows. Keep email and verification records, and
   do not touch the `hub` tunnel record. **This DNS change is the cutover:** before it,
   `nerdvark.com` is still the Freebuff site.
9. Wait for the custom domain to show **Active**, then open `https://nerdvark.com/` and
   `https://nerdvark.com/api/health`. Leave `freebuff-site.json` and `.assetsignore` in place for now;
   Pages does not use them and the old Freebuff site stays untouched until you decide to remove them.

### Part H — GitHub token in the desktop app and first Site Update

1. In GitHub avatar → **Settings** → **Developer settings** → **Personal access tokens** →
   **Fine-grained tokens** → **Generate new token**. Resource owner: `Zacharyc999`. Repository
   access: **Only select repositories** → `Zacharyc999/nerdvark-website`. Repository permissions:
   **Contents: Read and write**, **Actions: Read-only**, **Metadata: Read-only** (automatic). Leave
   Workflows, Pages and Administration at no access. Pick an expiration and generate the token. Copy
   it once. Never put it in a file, repository, issue, chat or screenshot.
2. Open the Nerdvark Hub desktop status window (or tray → **Open Nerdvark Hub**). In **GitHub token
   for site updates**, paste the token and click **Save token**. It is stored encrypted in
   `%APPDATA%\Nerdvark Hub\secrets.json` with Windows DPAPI and passed only to the local Hub child
   process as `SITE_GITHUB_TOKEN`; the Hub restarts and the window shows only the saved placeholder
   (never the token). **Remove token** clears it and restarts the Hub without it.
3. Click **Site Updates** in the status window or tray (or **Open in browser** as the fallback). It
   opens `https://hub.nerdvark.com/admin#site-updates`; sign in as the owner and click **Confirm with
   passkey** if the passkey bar is locked.
4. Choose one allowed site file (for example `robots.txt` or `styles.css`), or a plain unencrypted
   zip with allowed site files and files under `assets/` (one wrapping top-level folder is stripped).
   Limits: 25 MB upload, 25 MB unpacked total, 200 files, 10 MB per file. The preview uses site-relative
   paths such as `index.html` and `assets/logo.png`; changed files are committed under `site/` in
   GitHub. Repo paths such as `.github/`, `hub/`, `connector/` and repo root files such as
   `package*.json`, `wrangler*` and `freebuff-site.json`, plus hidden files, symlinks, `..`, absolute
   paths, backslashes and drive letters, are blocked.
5. Check the preview table (path, New/Changed/Unchanged, size), edit the commit message if wanted,
   then click **Update site** and confirm. The Hub commits to `main` without force, starts the Pages
   workflow, and shows the commit SHA and build badge (**Queued** → **Deploying** → **Deployed**).
   Click **Open workflow run in GitHub** for the workflow log. The update log at the bottom shows
   updates and rollbacks with time, actor, files and commit links.
6. Open `https://nerdvark.com/` and confirm your change is live. If GitHub is unreachable or the
   token is missing or refused, the page shows a plain message and nothing on the site changes. If the
   Pages workflow fails, the badge shows **Failed** with a link to the workflow run; the commit is on
   `main` and can be fixed or rolled back.

### Part I — Roll back last update (test once)

1. In **Site updates**, while the last update is still the latest commit on `main`, click **Roll back
   last update** and confirm. The Hub creates a new commit that restores the files from before that
   update (it never force-pushes) and starts the Pages workflow again.
2. Wait for **Deployed**, refresh `https://nerdvark.com/`, and confirm the previous files are back.
   The log shows the rollback commit and marks the old update **Rolled back**.
3. If `main` has moved on since the update, rollback refuses with a plain message and changes
   nothing. Make a new update instead.

## Using the app day to day

- **Status window:** the installed version badge in the top bar (**Version 0.1.3**), badges for Hub
  and Tunnel, public address with **Open Hub** / **Copy address**,
  **Site Updates** and **Open in browser** buttons, current activity line, owner setup panel only
  while pending, Cloudflare address/tunnel form, **GitHub token for site updates** panel with
  **Save token** / **Remove token**, **Backup now** with backup and data folder paths, and the Start
  with Windows checkbox with limits.
- **Tray menu:** disabled status line with the version (`Nerdvark Hub 0.1.3: Online`, `Nerdvark Hub 0.1.3: Tunnel offline`, `Nerdvark Hub 0.1.3: Setup needed`), **Open Nerdvark Hub**, **Open Hub**, **Site Updates**, **Open Site Updates in
  browser**, **Copy address**, **Backup now**, **Start with Windows** checkbox, and **Quit**. Clicking
  the tray icon opens the window. **Site Updates** opens the Hub admin page in a locked app window;
  links to other sites open in the default browser, and **Open in browser** is always available.
- **GitHub token safety:** the token is encrypted with DPAPI in `secrets.json`, never included in
  the status snapshot or window text, never passed to cloudflared or renderer windows, and passed
  only to the Hub child process as `SITE_GITHUB_TOKEN`. Saving or removing it restarts only the Hub.
  Logs redact it along with the tunnel token and owner setup code.
- **Restart behavior:** the Hub and tunnel restart with increasing backoff (1 s up to 15 s) if they
  exit unexpectedly. Changing settings stops both children and starts them again. On resume from
  sleep the app checks the Hub and restarts the tunnel if it was running.
- **Single instance:** launching again focuses the existing window.
- **Settings validation:** the Hub address must be HTTPS with no port, path, query, fragment, or
  credentials, using a domain name rather than an IP or `localhost`. The tunnel token must be 20–8192
  characters of token-safe characters. The GitHub token must be a fine-grained `github_pat_...`
  token (or a classic `ghp_...` token). A blank tunnel token box keeps the saved token. Changing the
  Hub address shows an in-window warning and needs an explicit **Change address and restart** click;
  **Cancel** keeps the old address and changes nothing.
- **Encryption unavailable:** if Windows protected storage cannot be used, the app refuses to save
  the tunnel token, GitHub token or owner setup code and shows the error rather than writing plaintext.

### Backups and restore

**Backup now** runs the existing Hub command (`hub/server/src/backup-cli.js --db <db> --out <backups>
--keep 7`) with the bundled Node runtime. It makes a consistent SQLite copy via `VACUUM INTO` and
keeps the newest 7 files named `hub-YYYYMMDDTHHMMSSZ.sqlite` (with a `-N` suffix if two land in the
same second).

To restore a backup:

1. In the tray choose **Quit** so the Hub and tunnel stop.
2. Copy `%APPDATA%\Nerdvark Hub\data\hub.sqlite` somewhere safe first.
3. Copy the chosen backup over `%APPDATA%\Nerdvark Hub\data\hub.sqlite`. If
   `hub.sqlite-wal` or `hub.sqlite-shm` exists next to it, delete those two sidecar files.
4. Start Nerdvark Hub again. Confirm Hub Healthy, Tunnel Online, and sign in.

The database and backups are protected by your Windows user profile, not separately encrypted.
Keep backups private; they contain account and Hub data.

## What to do if the tunnel is offline

Use the status window first: it shows Hub and Tunnel separately. The overall tray line tells you
which side is failing.

| What you see | What it means | What to do |
| --- | --- | --- |
| Hub **Healthy**, Tunnel **Not set** | No tunnel token is saved. | Paste the token from Part C and **Save settings**. |
| Hub **Healthy**, Tunnel **Checking** | The app is waiting for the first public health reply. | Wait 15–20 seconds after saving or waking the PC. |
| Hub **Healthy**, Tunnel **Offline** / **Retrying** | The Hub is fine locally, but the public URL is not answering. | Check the tunnel log and the checks below. |
| Hub **Healthy**, Tunnel **Offline** with a message that the address did not return a Hub health reply | The Hub address is not the Hub's own address (for example it is the main website). | Set **Hub address** in the status window to the address where the Hub page opens (for example `https://hub.nerdvark.com`) and click **Save settings**. |

If a sign-in, signup or settings change says **Cross-origin requests are not allowed.**, the saved Hub
address does not match the address in the browser bar. Open the **Public address** shown in the app,
or change **Hub address** to the address you use, as in **Changing the Hub address later**.
| Hub **Stopped** / **Restarting**, Tunnel not online | The Hub child is not healthy. | Check `logs\hub.log` for `Hub failed to start`, port 8787 in use, or missing files. Close whatever uses 8787, or reinstall/repair the app. |
| **Setup needed** | No Hub address is saved. | Fill in the Hub address and token, then save. |

Troubleshooting, in order:

1. **Is the PC on, awake, and signed in?** Sleep, shutdown, and sign-out stop the Hub and tunnel.
   Open the app and check that it is running in the tray. If the app is not running, start it and
   wait 20 seconds.
2. **Is the Hub itself healthy?** On the PC open `http://127.0.0.1:8787/healthz`. If it fails, open
   `%APPDATA%\Nerdvark Hub\logs\hub.log`. Common causes: another program already uses port 8787
   (`EADDRINUSE`), an antivirus quarantine removed `resources\hub`, or the PC is low on resources.
   Restart the app; if port 8787 is held by another program, stop that program or reboot.
3. **Check the token.** In the app, paste the full tunnel token again and save. A partial copy, a
   token from a deleted tunnel, or spaces/newlines break authentication. In
   `%APPDATA%\Nerdvark Hub\logs\tunnel.log` look for messages such as `Unauthorized`, `Tunnel not
   found`, `invalid token`, or `failed to unmarshal`. Do not share the raw log or token publicly
   without checking them first.
4. **Check the Cloudflare tunnel and public hostname.** In Cloudflare → **Zero Trust/Cloudflare One**
   → **Networks** → **Tunnels** → `nerdvark-hub`: under **Connectors**, the PC should appear as
   connected/healthy when the app is running. Under **Public Hostnames**, confirm `hub.nerdvark.com`
   routes to service type `HTTP`, URL `127.0.0.1:8787`. If you recreated the tunnel, copy the new
   token into the app.
5. **Check Cloudflare DNS.** In the `nerdvark.com` zone → **DNS** → **Records**, confirm `hub` is a
   **Proxied** `CNAME` to `<tunnel-id>.cfargotunnel.com`, and the zone status is **Active** at the
   top of the dashboard. Run `Resolve-DnsName hub.nerdvark.com` in PowerShell; it should return
   Cloudflare addresses. Do not point `hub` at a home IP.
6. **Interpret the public error.** Opening `https://hub.nerdvark.com/healthz`:
   - Cloudflare error **1033** or tunnel "not found": no connector for that tunnel is online, or
     the token/hostname belongs to a different tunnel. Check steps 3–4.
   - **502 Bad Gateway**: the Cloudflare edge reaches `cloudflared`, but the local Hub is not
     answering on `127.0.0.1:8787`. Check step 2.
   - **404 / hostname not configured**: the public hostname is missing or under another hostname.
     Re-add `hub` → `http://127.0.0.1:8787` in the tunnel's Public Hostnames.
   - **Access login page, challenge page, or 1020/403 from Cloudflare**: remove any Access
     application, Under Attack Mode, or WAF/bot challenge that applies to `hub.nerdvark.com`.
7. **Check internet and outbound blocking.** The PC needs ordinary internet access, and
   `cloudflared.exe` must be allowed outbound (it prefers UDP 7844 and can fall back to TCP 7844;
   it also needs HTTPS to Cloudflare). Try another network or disable a VPN/proxy temporarily.
   Check the Cloudflare status page and the PC clock (wrong time causes TLS errors).
8. **Check for a duplicate cloudflared.** The app starts its own `cloudflared.exe`; do not also run
   the Cloudflare Windows service or another old `cloudflared` with the same tunnel. If an old
   service exists, open an elevated PowerShell and run `cloudflared service uninstall`, then reboot
   and let the app start its bundled copy instead.
9. **Restart cleanly.** Tray → **Quit**, then start **Nerdvark Hub** again. Settings and data stay.
   If the issue started after a Windows profile reset, re-enter the tunnel token; `safeStorage`
   secrets are tied to the Windows user profile and cannot be decrypted after that reset. If no
   owner exists, a new owner setup code is generated; if an owner already exists, no code appears.
10. **Only on the PC?** If `https://hub.nerdvark.com/healthz` works from a phone on cellular data
    but not from another device on the same Wi-Fi, the router or network is blocking or filtering
    the name. Test from cellular first before changing the Hub.

If the tunnel still fails, the fastest reset that keeps data is: tray **Quit**, confirm no
`cloudflared.exe` or bundled `node.exe` child remains, start the app, re-paste the token if needed,
and watch the tunnel log while saving. Never send the token, owner setup code, database, or raw
backups to anyone.

## How it is built

- **Electron app:** `hub/desktop/electron/main.js` (main process, tray, window, services, IPC),
  `preload.cjs` (context-isolated `window.hubBridge`), `status.html`/`status.js`/`ui.css` (sandboxed
  renderer with strict CSP and no Node globals), `smoke.js` (Electron smoke test).
- **Core modules:** `hub/desktop/src/` has constants, settings validation, secure store, owner code
  helpers, environment builders, health checks, process supervisor, backup runner, app version and
  tray title helpers (`app-info.js`), and the `--quit-existing` argument check (`args.js`). The Hub in
  `hub/server/` is reused unchanged except for the owner-only Site Updates feature (Hub API, owner
  admin page and SQLite update log; no site pages or Worker logic changed).
- **Site Updates and site build:** `site/scripts/build-site.mjs` builds `site/dist/` from the
  allowlisted site files in `site/`, `site/assets/` and `site/worker.js` → `site/dist/_worker.js`;
  `site/dist/` is gitignored and no longer tracked. `wrangler.jsonc` targets the `nerdvark-site`
  Pages project with `pages_build_output_dir: "./site/dist"`. `.github/workflows/site-pages.yml` runs
  Worker tests and site build tests, builds the site, and Direct Uploads `site/dist/` to Cloudflare
  Pages on pushes to `main` and manual runs. `freebuff-site.json` and `.assetsignore` stay at the
  repo root during cutover. Hub Site Updates uses the GitHub API with a fine-grained token (Contents
  read/write, Actions read-only, Metadata read-only): previews show site-relative paths while changed
  files commit under `site/` in GitHub, preview compares Git blob hashes, commit uses non-force ref
  updates, branch moves are refused, rollback only works while the update is the latest commit on
  `main`, and every update or rollback is logged in SQLite and the admin action log.
- **Bundled runtime:** `runtime/hub` (copy of `hub/server/src`, `hub/server/public`,
  `hub/server/package.json`, `hub/server/node_modules`), `runtime/bin/node.exe`, and
  `runtime/bin/cloudflared.exe` are copied into the installer's `resources/` folder by
  electron-builder. `hub/desktop/runtime/` is a build artifact and is gitignored; GitHub Actions
  stages it fresh.
- **Pinned runtime downloads** (SHA-256 verified in the workflow before use):

  | Runtime | Version | File | SHA-256 |
  | --- | --- | --- | --- |
  | Node.js | `v24.24.0` | `node-v24.24.0-win-x64.zip` | `97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc` |
  | cloudflared | `2026.12.2` | `cloudflared-windows-amd64.exe` | `6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264` |

- **Hub environment** set by the app for the Hub child process: `NODE_ENV=production`,
  `HOST=127.0.0.1`, `PORT=8787`, `HUB_ORIGIN=https://<configured-domain>`,
  `RP_ID=<configured-domain>`, `RP_NAME=Nerdvark Hub`, `DB_PATH=%APPDATA%\Nerdvark Hub\data\hub.sqlite`,
  `PUBLIC_DIR=<resources>\hub\public`, `BACKUP_DIR=%APPDATA%\Nerdvark Hub\backups`, `BACKUP_KEEP=7`,
  `TRUST_PROXY=1`, `NERDVARK_OWNER_SETUP_CODE=<pending code>` only while no owner exists, and
  `SITE_GITHUB_TOKEN=<saved token>` only when a GitHub token is saved. Inherited `TUNNEL_TOKEN`,
  `SITE_GITHUB_TOKEN`, Hub domain/version variables, and owner variables are removed first.
- **Tunnel environment:** `buildCloudflaredEnv` passes the tunnel token only as `TUNNEL_TOKEN`;
  cloudflared is started with `tunnel run`. Hub owner variables and `SITE_GITHUB_TOKEN` are stripped
  from its environment.
- **Owner detection:** a small helper run by the bundled Node opens the SQLite database read-only
  (WAL-safe, with `busy_timeout`) and checks for a `users` row with `role = 'owner'` or a row in
  `owner_setup_consumed`. It never writes to the database. Detection runs at startup and every 5
  seconds; on first detection the code is cleared, `secrets.json` is rewritten, and the Hub is
  restarted without the code.
- **Health:** Hub `http://127.0.0.1:8787/healthz` is checked every 5 seconds; public
  `<Hub address>/healthz` every 15 seconds (6 second timeout). The public check requires HTTP 200
  JSON with `ok: true` and refuses redirects. When the reply is not Hub JSON (for example an HTML
  404 page from the main website at that address), the error says to check the Hub address.
- **Logs:** child stdout/stderr are copied to size-capped log files with tunnel token, GitHub token
  and owner code redaction. Tokens are never passed on a command line, and the owner code is never
  logged or written to `settings.json`.
- **Installer and updates:** electron-builder builds an assisted NSIS installer (`oneClick: false`,
  per-user, directory can be changed on a fresh install, skipped on an update) with
  `deleteAppDataOnUninstall: false`, `runAfterFinish: true` and `include: build/installer.nsh`.
  `build/installer.nsh` defines `customInit`, `customUnInit` and `customCheckAppRunning`. Each calls
  `nvStopRunningApp`, which writes a PowerShell helper to `$PLUGINSDIR` and runs it. The helper
  finds every process whose program file starts with `$INSTDIR` (the app, its Electron helpers, the
  bundled `node.exe` and `cloudflared.exe`). For version 0.1.2 and newer it first runs
  `Nerdvark Hub.exe --quit-existing` and waits up to 8 seconds; the running app handles that flag in
  its `second-instance` handler by stopping the Hub and tunnel and quitting. If any process is left,
  or the installed version is older than 0.1.2, the helper force-stops the app process first and
  then everything else under `$INSTDIR`, and waits up to 8 seconds. Exit code 1 (a process that
  cannot be stopped) makes setup show a message and abort before touching files. electron-builder
  then runs the old version's uninstaller (`/S /KEEP_APP_DATA --updated --keep-shortcuts`), which
  moves the old files out of `$INSTDIR` and removes the folder, and extracts the new version into
  the same folder. `%APPDATA%\Nerdvark Hub` is never deleted by the hooks or the uninstaller.
- **Version display:** `app.getVersion()` reads the version from `package.json` (the value
  electron-builder bakes into the installer and app). The status snapshot carries `version`; the
  status window shows `Version <version>` in the top bar, and the tray tooltip and first tray menu
  line read `Nerdvark Hub <version>: <status>`.
- **No in-app update check:** the release repository is private, so a check would need a GitHub
  token inside the app. The app does not carry one and does not call GitHub for updates. The
  installer replacement above plus the private Releases page is the update path.
- **Unsigned build:** `CSC_IDENTITY_AUTO_DISCOVERY=false`. There is no code-signing certificate;
  SmartScreen may warn. Windows 10/11 x64 is required. There is no in-app update check; install a
  newer `Nerdvark-Hub-Setup-<version>.exe` over the existing install. Setup stops the running app,
  uninstalls the old version, installs the new one in the same folder and keeps `%APPDATA%` data.

## Build, test and release workflow

The workflow is `.github/workflows/hub-desktop-windows.yml`. It runs on pushes and pull requests
that touch `hub/desktop/**`, `hub/server/**`, or the workflow file, and on manual **Run workflow**.

On `windows-latest` it:

1. Installs Hub and desktop dependencies, then runs the desktop tests plus `node --check` syntax
   checks, then the Site Updates Hub tests (`hub/server/test/site-updates.test.js`) and syntax checks
   for the Site Updates Hub modules. (The full existing Hub suite runs separately in the Linux VM;
   see below.)
2. Copies `hub/server/src`, `hub/server/public`, `hub/server/package.json`, and
   `hub/server/node_modules` into `hub/desktop/runtime/hub`.
3. Downloads the pinned Node 24.24.0 win-x64 zip and cloudflared 2026.12.2 Windows amd64 exe, checks
   their SHA-256 hashes, verifies their versions, and places them in `hub/desktop/runtime/bin/`.
4. Starts the staged Hub with the bundled `node.exe` on `127.0.0.1:8787` and checks
   `/healthz`; then tries to connect to port 8787 on every non-loopback IPv4 address and fails if any
   connection succeeds.
5. Runs the unpackaged Electron smoke test (`npm run test:electron`) with the bundled Node.
6. Builds the NSIS installer (`npm run dist:win`, x64, per-user, unsigned).
7. Silent-installs the installer, checks the installed executable, bundled resources
   (`resources\hub`, `resources\bin\node.exe`, `resources\bin\cloudflared.exe`), desktop/Start
   Menu shortcuts, and the HKCU uninstall entry (`DisplayName` and `DisplayVersion` equal the
   `package.json` version).
8. Runs the real update path while the app is running: starts the installed app hidden in the tray,
   starts a second `resources\bin\node.exe` from the install folder as a locked leftover child,
   and plants a stale file in the install folder. It runs the installer again silently and checks
   that the tray app and the leftover child are stopped, the stale file is gone, the install folder
   is the same, the uninstall entry shows the new version, and `%APPDATA%\Nerdvark Hub` (with a
   marker file) is kept.
9. Runs the updated installed app with `--smoke-test --smoke-report <file>`: real Hub on loopback,
   status window render, the version in the snapshot, status window top bar and tray tooltip, tray
   menu, preload isolation, encrypted secrets, owner setup code display and clearing after a seeded
   owner, GitHub token save/clear through the preload bridge (encrypted, absent from the window and
   snapshot, Hub restart), validation errors, Backup now, the address-change flow, and
   LAN-unreachable checks.
10. Starts the app in the tray again, uninstalls silently, and confirms the running app is stopped,
    the installer folder and shortcuts are gone, the uninstall entry is gone, and
    `%APPDATA%\Nerdvark Hub` data is kept.
11. On non-pull-request runs only, publishes `Nerdvark-Hub-Setup-<version>.exe` with `gh` to the
    private `Zacharyc999/nerdvark-hub-desktop-releases` repository under tag
    `hub-desktop-v<version>`. If the private repository is empty, the step first adds an initial
    `README.md` commit through the GitHub Contents API so GitHub can create the release. If
    `HUB_DESKTOP_RELEASE_TOKEN` is missing, this step fails with a clear `::error` naming the secret.
    The workflow never uses `actions/upload-artifact`, so the public repository has no installer
    artifact.

### Local development in this repository

Requires Node.js 24 or newer. From the repository root:

```sh
cd hub/desktop
npm ci
npm test
for file in src/*.js electron/*.js electron/*.cjs test/*.js; do node --check "$file"; done
```

- `npm test` runs the built-in Node test suites (settings, secure store, owner code, environment,
  health, supervisor, backup via the real Hub backup CLI, and a real Hub child on loopback),
  including GitHub token validation, DPAPI storage and environment isolation tests, plus version
  label/tray title helpers, the `--quit-existing` flag check, and installer config checks (the NSIS
  hooks stop the app cleanly, then force-stop, and never delete `%APPDATA%`).
- `npm run test:electron` (Windows with a desktop session) runs the unpackaged Electron smoke test.
  Without `runtime/bin/cloudflared.exe`, leave the tunnel token blank; the smoke test does not start
  a tunnel. Set `NERDVARK_NODE_EXE` to use a specific Node 24 executable.
- `npm run dist:win` requires `hub/desktop/runtime/` to be staged as described above; the workflow
  does this automatically. `hub/desktop/runtime/` and `hub/desktop/dist/` are gitignored.

### Verified versus not yet verified

Run in this Linux VM on December 22-23, 2026:

- Desktop Node tests pass (49), including the Hub address change flow (in-window confirmation,
  blank token box keeps the saved token, wrong token rejected, cancel changes nothing, the old Hub
  process exits before the new one starts with the new `HUB_ORIGIN` and `RP_ID`), GitHub token
  validation and encrypted storage behavior, environment isolation, the real Hub child on loopback,
  live LAN-address rejection, backup CLI keeping 7 copies, owner detection on a real SQLite database,
  environment checks, the version/tray title helpers, the `--quit-existing` flag check, and the
  installer config checks (NSIS hooks, `deleteAppDataOnUninstall: false`, generated PowerShell
  helper).
- The 0.1.2 NSIS installer compiled on this Linux host with the bundled `makensis` and a local Wine
  install (`Nerdvark-Hub-Setup-0.1.2.exe`, 163.7 MB), which checks that `build/installer.nsh` is
  accepted in both the uninstaller and installer passes. The installer could not be installed or run
  on this Linux host; the Windows job installs it and runs the update-while-running test.
- With a mocked Electron module and the real Hub child, `Nerdvark Hub.exe --quit-existing` exits at
  once when no copy is running; a running copy stops its Hub child, keeps running for a plain
  second-instance launch, and stops its Hub child and quits cleanly on `--quit-existing`. The
  status snapshot, tray tooltip and first tray menu line showed `0.1.2`.
- In Chromium with a fake bridge, the real `status.html`/`status.js` showed `Version 0.1.2` in the
  top bar and kept the address-change flow working (hint, in-window confirm, cancel, wrong token,
  confirm) with no console or page errors.
- The Hub's cross-origin 403 message names the configured origin and the page origin, and points to
  the Hub address setting; tests cover a mismatched browser origin and a cross-site request without
  an origin header. The desktop health check adds a hint to check the Hub address when
  `<address>/healthz` returns a non-JSON page (for example the website's 404).
- Hub tests pass (60, including 7 Site Updates tests for owner gate, passkey re-check, allowlist,
  zip handling, size/file limits, GitHub mock commit/build/branch-move, rollback and plain errors).
  Site build tests pass (3), Worker tests pass (5), `npm run build` produces the 15 expected files
  with `worker.js` copied to `_worker.js`, and YAML parsing passes for both workflows.
- Syntax checks pass for all desktop JS/CJS files and the new Hub site files. The pinned Node and
  cloudflared SHA-256 values match the official Node `SHASUMS256.txt` and the GitHub API asset digest
  for the 2026.12.2 release.

Windows GitHub Actions run `51137145063` on commit `3a5ce35` (December 22, 2026) passed every check
step: desktop Node tests and syntax checks; bundled Node and cloudflared download, SHA-256 and
version checks; loopback `/healthz` on `127.0.0.1:8787` and LAN-unreachable on both non-loopback
IPv4 addresses; unpackaged Electron smoke (status window, tray, DPAPI secrets, owner setup code,
Backup now, owner detection and restart, LAN refusal); NSIS installer build (156.1 MB); silent
install with resource and shortcut checks; installed-app `--smoke-test` (all Electron smoke checks);
upgrade over the installed app; and silent uninstall (app files and shortcuts removed,
`%APPDATA%\Nerdvark Hub` kept). The publish step then failed as designed because
`HUB_DESKTOP_RELEASE_TOKEN` is not set yet, with an error naming the secret; no installer artifact
was uploaded to the public repository. The existing Hub tests (53) are not run on Windows because
two pre-existing `admin.test.js` checks fail there; they pass in this Linux VM.

Windows GitHub Actions run `51149775753` (December 22, 2026, branch commit `369a40b`, manual
dispatch) passed the new Site Updates checks: desktop Node tests (33, including GitHub token
validation, DPAPI save/clear and environment isolation), syntax checks, Site Updates Hub tests and
syntax checks (7/7), bundled runtime checks, loopback and LAN checks, unpackaged Electron smoke
(including GitHub token save/clear, snapshot and window isolation, and Hub restart), NSIS installer
build, silent install with resource and shortcut checks, installed-app smoke, upgrade, and silent
uninstall. The publish step then failed as designed because `HUB_DESKTOP_RELEASE_TOKEN` is not set,
naming the missing secret; no installer was published. No Cloudflare Pages deploy ran in this run.

Windows GitHub Actions run `51197783888` (December 22, 2026, branch commit `9b1fa65`) passed every
check step, including the publish step, and published `Nerdvark-Hub-Setup-0.1.0.exe` as release
`hub-desktop-v0.1.0` in the private release repository. The 0.1.1 build adds the address-change
confirmation and the real status-window address change to the installed-app smoke test; it was
published as `hub-desktop-v0.1.1` by run `51209783587` (branch) and run `51210959440` (`main`).
The 0.1.2 build adds the clean-update installer hooks, the in-tray update test, and the version in
the status window and tray tooltip.

Windows GitHub Actions run `51224280425` (December 23, 2026, `main` commit `dae6efa`) passed every
step for 0.1.2: desktop tests (49) and syntax checks, Site Updates Hub tests, bundled Node and
cloudflared checks, loopback and LAN checks, unpackaged Electron smoke, NSIS installer build, and
the new silent-install, update-while-running, installed-app smoke and uninstall step. In that step
the installed 0.1.2 app ran hidden in the tray with a bundled `node.exe` helper and a stale old
file in the install folder; after the installer ran again, the app and helper were stopped, the
stale file was gone, the install folder was unchanged, the uninstall entry showed 0.1.2, and
`%APPDATA%\Nerdvark Hub` was kept. The installed-app `--smoke-test` passed (the step requires the
report line `version 0.1.2 shown in the status window and tray tooltip`), and silent uninstall while
the app was running removed the app files, shortcuts and uninstall entry while keeping the data
folder. The publish step then succeeded and published `Nerdvark-Hub-Setup-0.1.2.exe` as release
`hub-desktop-v0.1.2` (the private release repository is not readable from this Linux VM, so the
asset list was not checked directly here).

Windows GitHub Actions run `51232065877` (December 23, 2026, `main` commit `a4a7143`) passed every
step for 0.1.3: desktop tests (49) and syntax checks, Site Updates Hub tests, bundled Node and
cloudflared checks, loopback and LAN checks, unpackaged Electron smoke, NSIS installer build, the
silent-install, update-while-running, installed-app smoke (including `version 0.1.3 shown in the
status window and tray tooltip`) and uninstall step, and the publish step, which published
`Nerdvark-Hub-Setup-0.1.3.exe` as release `hub-desktop-v0.1.3` (the private release repository is
not readable from this Linux VM, so the asset list was not checked directly here). The 0.1.3 build
adds the clearer cross-origin message, the Hub-address hint in the tunnel health check, and the
version 0.1.3.

Still not verified (needs Zach's PC, real Cloudflare/GitHub accounts and the private release):

- Real `cloudflared.exe` connection with a live tunnel token, Cloudflare DNS/Public Hostname, public
  HTTPS `/healthz`, and a real browser passkey signup.
- Real `/admin` owner view, Site Updates upload/preview/commit/build/rollback against GitHub and
  Cloudflare Pages, and normal-account 403 in a browser after the desktop owner signup.
- Real Cloudflare Pages project creation, API token permissions, GitHub Actions secrets
  (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`), first Direct Upload deploy, custom-domain DNS
  cutover, and live Pages project secrets.
- Real GitHub fine-grained token save/DPAPI decryption on Windows and real commit/rollback in the
  repository. The Windows Electron smoke used a fake GitHub token and mocked GitHub.
- Registry login-item behavior when **Start with Windows** is enabled (the smoke profile keeps it
  off).
- Cloudflare and GitHub dashboard labels can change slightly; use the fields named above even if
  the menu wording differs.

## Limits and notes

- Hub is online only while this PC is on, awake, and the app is running. There is no always-on
  server component in this desktop build.
- Backups are manual via **Backup now** (the app keeps the newest 7). Schedule your own reminder
  before big changes; the app does not create backups automatically.
- One PC/one Hub per app data folder. Moving to a new PC: install the app, set the same Hub address
  and tunnel token, and copy `%APPDATA%\Nerdvark Hub\data\hub.sqlite` while the app is stopped if you
  want the existing accounts and data.
- The tunnel token, GitHub token and pending owner setup code are protected by DPAPI for the
  Windows user on that PC. `settings.json`, the SQLite database, backups, and logs are ordinary
  user-profile files; keep the Windows account and PC secure.
- The app is unsigned and has no in-app update check (the release repository is private and the app
  carries no GitHub token). Only download installers from the private release repository, and
  install a newer `Nerdvark-Hub-Setup-<version>.exe` over the old version.
