# Deploying RoadLink ZW

RoadLink's training server runs on **Railway**, in its Amsterdam region (`europe-west4-drams3a`), the closest Railway
region to Zimbabwe. An equivalent Render setup is described further down and in `render.yaml`.

It starts as a **training server**: practice accounts, a training banner on every screen, and no push alerts or SMS
sent. An administrator can switch it to live, and back, from the dispatch console (see *Live or training* below).

## Live or training

Sign in to the dispatch console as an administrator and open **Admin > Server mode**.

- **Go live…** makes every new report real: police units and crews are alerted, and push alerts and SMS are sent
  where Firebase and Africa's Talking are set up. The confirmation offers to delete the practice incidents first
  (ticked by default), which frees the crews, units and trauma bays they were holding.
- **Switch to training…** makes new reports practice incidents. They carry a *practice* tag on every screen, never
  alert anyone, never merge with a real report, and are left out of the live figures (and real ones out of the
  practice figures).
- In training, **Load practice incidents** adds 3, 5 or 8 sample crashes around Harare; **Delete practice incidents**
  removes them all.

The switch takes effect at once: the dispatch consoles and hospital portals that are open drop or show the banner
without a reload, and the choice is saved in the database, so it survives restarts and redeploys. `TRAINING_MODE`
only decides the mode of a new server, before an administrator has ever used the switch. The mobile apps read the
mode when they start, so reopen them after a switch.

When the server is live, `npm run start:training` still migrates but no longer loads the practice accounts and
incidents, so the start command can stay as it is.

## Railway (current)

Project `roadlink-zw`, environment `production`:

| Service | What it is | Address |
|---|---|---|
| `PostGIS` | PostgreSQL 16 with PostGIS 3.4 (Railway's PostGIS template), data on a volume | private network only |
| `roadlink-core` | The API, live updates and USSD/SMS gateways, built from `roadlink-core/Dockerfile` | https://roadlink-core-production.up.railway.app |
| `roadlink-dispatch` | Dispatch console, a Vite build served by Railpack | https://roadlink-dispatch-production.up.railway.app |
| `roadlink-hospital` | Hospital portal, a Vite build served by Railpack | https://roadlink-hospital-production.up.railway.app |

How each service is set up (Railway keeps this in the service's settings, not in the repository):

- Every service deploys from `moyotinashe00-ops/roadlink`, branch `main`, with its **root directory** set to its own
  folder and **watch paths** set to that folder, so a push redeploys only the services whose folder changed.
- `roadlink-core`: start command `npm run start:training` (migrate, seed, start), health check `/health`, restart on
  failure. Variables: `DATABASE_URL=${{PostGIS.DATABASE_PRIVATE_URL}}` (the private network, no TLS needed),
  `NODE_ENV=production`, `TRAINING_MODE=true`, `TRUST_PROXY=1`, `CORS_ORIGINS` (the two web apps' addresses,
  comma-separated), and random `JWT_SECRET`, `USSD_SECRET` and `SEED_PASSWORD`.
- `roadlink-dispatch` and `roadlink-hospital`: `VITE_API_URL` (the API's address, read at build time) and
  `NODE_VERSION=22`. Railpack detects Vite, builds `dist` and serves it with Caddy, sending unknown paths to
  `index.html` so the apps' own pages work on reload.

### Signing in (Railway)

The practice accounts are listed in the README. Their shared password is **roadlink-core > Variables >
SEED_PASSWORD** in the Railway dashboard. It is not the Render one: each server has its own.

### Railway's plans

Railway's trial gives a one-time credit for 30 days, then a free plan of $1 a month whose services sleep when idle,
which is too little for four services. The Hobby plan ($5 a month, including $5 of usage) keeps them always on;
check railway.com/pricing for the current terms. Unlike Render's free plan, the database does not expire, and photos
can be kept by adding a volume at `/app/uploads` on `roadlink-core`.

# Render (alternative)

`render.yaml` at the root of the repository is a Render Blueprint. It creates four things in Render's Frankfurt
region, the closest Render region to Zimbabwe:

| Service | What it is | Address |
|---|---|---|
| `roadlink-zw-db` | PostgreSQL 16 with PostGIS | private to Render |
| `roadlink-zw-core` | The API, live updates and USSD/SMS gateways (Docker) | https://roadlink-zw-core.onrender.com |
| `roadlink-zw-dispatch` | Dispatch console (static site) | https://roadlink-zw-dispatch.onrender.com |
| `roadlink-zw-hospital` | Hospital board (static site) | https://roadlink-zw-hospital.onrender.com |

It starts on the free plan as a **training server**: practice accounts, a training banner on every screen, and no
push alerts or SMS sent.

### First deploy

1. Sign in at render.com with your GitHub account and allow Render to read the `roadlink` repository.
2. In the Render Dashboard choose **New > Blueprint** and pick the repository. Render reads `render.yaml` and lists
   the four services.
3. It asks for the values marked `sync: false` (Firebase, Africa's Talking, routing). Leave them all empty for now.
4. Choose **Apply**. The database starts first, then the API, then the two web apps. The first build takes a few
   minutes.
5. Check the addresses. If Render had to change a name because it was taken, the service shows a different
   `onrender.com` address. In that case:
   - in each web app, set `VITE_API_URL` to the API's real address, then choose **Manual Deploy**;
   - in the API, set `CORS_ORIGINS` to the two web apps' real addresses, separated by a comma.
6. Open https://roadlink-zw-core.onrender.com/health. It should show `{"status":"ok","training":true}`.

### Signing in

The practice accounts are the demo accounts from the README (`admin@roadlink.zw`, `dispatcher@roadlink.zw`,
`hospital1@roadlink.zw`, `police1@roadlink.zw`, `ambulance1@roadlink.zw` and the rest). Their password is not the
public demo password: Render generated a random one. Find it under **roadlink-zw-core > Environment >
SEED_PASSWORD**. Changing that value later does not change accounts that already exist; change their passwords from
the admin screens instead.

To fill the board with practice incidents, use **Admin > Server mode > Load practice incidents** in the dispatch
console, or open **roadlink-zw-core > Shell** and run `npm run training:seed`.

### Phone apps

GitHub builds Android APKs that talk to the hosted API: **Actions > Android APKs > Run workflow**. The address it
suggests is the Railway API; enter the Render one instead to build apps for Render. When the run finishes, download the three APKs from its
**Artifacts** and install them on the test phones (allow installing from this source when Android asks). They are
signed with a test key: fine for your own phones, not for the Play Store.

### What the free plan means

- The API **sleeps after 15 minutes without traffic** and takes about a minute to wake on the next request. Open the
  dispatch console a minute before a demonstration. While it sleeps the police-acceptance timer does not run.
- **Photos are lost** when the API restarts, redeploys or sleeps: the free plan has no lasting disk.
- **The free database is deleted 30 days after it is created** (Render gives 14 days' grace to upgrade). Upgrade it
  before then if you want to keep the data.
- The two web apps are static sites: free, and they never sleep.

### Going live (after paying)

Do these in order, each in the Render Dashboard or in `render.yaml`:

1. **Database:** change `roadlink-zw-db` to a paid plan, so it no longer expires and gets daily backups.
2. **API:** change `roadlink-zw-core` to a paid instance (Starter or above) so it never sleeps, and add a disk mounted
   at `/app/uploads` so photos are kept.
3. **First administrator:** set `ADMIN_EMAIL` and a long `ADMIN_PASSWORD` (12 characters or more) on the API. On the
   next start it creates that administrator if no active one exists. Remove both afterwards.
4. **Leave training:** use **Admin > Server mode > Go live…** in the dispatch console (or, for a fresh server, set
   `TRAINING_MODE` to `false`). The API refuses to
   create practice accounts on a live server. Deactivate the practice accounts from the admin screens, then add the
   real hospitals, units, ambulances and staff there.
5. **Alerts and SMS:** paste the Firebase service-account JSON into `FIREBASE_SERVICE_ACCOUNT_JSON`, and the Africa's
   Talking username and key into `AT_USERNAME` and `AT_API_KEY`. Paste them only into the Dashboard: never into
   chat, a commit or a file in the repository.
6. **Your own address (optional):** add a custom domain to each service, then update `VITE_API_URL`, `CORS_ORIGINS`
   and rebuild the APKs with the new API address.
7. Rebuild the APKs if the API address changed, and reinstall them.

### Updating

Every push to `main` redeploys the services whose folder changed (`roadlink-core`, `roadlink-dispatch` or
`roadlink-hospital`). The schema is applied on every start and is safe to re-run.

This needs Render's GitHub app to have access to the repository (**Account Settings > Git Deployment > Configure**).
Without it Render can still read a public repository, but never hears about new commits, so nothing redeploys until
you choose **Manual Deploy**. Pushes that touch only `docs/`, the phone apps or the workflows deploy nothing, which
is expected.

### Troubleshooting

- **API exits with status 127 at start:** `dockerCommand` contains `&&` or quotes. Render runs it without a shell;
  put the chain in an npm script.
- **No training banner, everything else works:** a browser blocker is refusing `/health`. Current builds use
  `/api/v1/status`; redeploy the web apps if they are older.
- **The map is grey for a minute after opening:** the free API was asleep. Open `/health` first and wait for it to
  answer.
