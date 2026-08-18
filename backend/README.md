# Trust Revenue — Backend

Node/Express API for the Revenue Ops dashboard. Same stack and layout as the
Trust-Prism backend: **Express + Mongoose + JWT + bcrypt**.

```
backend/
├── .env.example        ← copy to .env and fill in
├── package.json
└── src/
    ├── server.js       ← connects the DB, then listens
    ├── app.js          ← express app: CORS, JSON, logging, routes
    ├── config/
    │   ├── env.js      ← reads .env
    │   ├── db.js       ← mongoose connection + status
    │   └── constants.js← channels, roles
    ├── middleware/
    │   ├── auth.js     ← JWT guard, role guard, channel guard
    │   └── error.js    ← asyncHandler, 404, error formatter
    ├── models/         ← User, Lead, Account, Influencer, Options, Transaction
    ├── controllers/
    ├── routes/
    └── utils/paginate.js
```

---

## 1. Set up MongoDB Atlas

Do this once. Free tier (M0) is plenty for development.

### a. Create the account and cluster
1. Go to **https://www.mongodb.com/cloud/atlas/register** and sign up.
2. When asked to deploy, pick **M0 / Free**.
3. Provider/region: choose the region closest to you (e.g. **AWS → Mumbai ap-south-1**).
4. Name the cluster (e.g. `trust-revenue`) and click **Create Deployment**.

### b. Create a database user
Atlas usually prompts for this right after cluster creation. Otherwise:
**Security → Database Access → Add New Database User**

- Authentication: **Password**
- Username: e.g. `trustrevenue_app`
- Password: click **Autogenerate** and **copy it somewhere safe** — you cannot see it again
- Role: **Read and write to any database**

> If your password contains `@ : / ? # [ ] %`, it must be URL-encoded in the
> connection string. Easiest to avoid the problem: use a password with only
> letters and numbers.

### c. Allow your network
**Security → Network Access → Add IP Address**

- For development: **Allow Access from Anywhere** (`0.0.0.0/0`)
- For production: add only your server's IP

### d. Get the connection string
**Database → Connect → Drivers → Node.js**

You'll get something like:

```
mongodb+srv://trustrevenue_app:<db_password>@trust-revenue.ab1cd.mongodb.net/?retryWrites=true&w=majority
```

Two edits before using it:
1. Replace `<db_password>` with the real password.
2. Insert the database name after the host, before the `?`:

```
mongodb+srv://trustrevenue_app:REALPASSWORD@trust-revenue.ab1cd.mongodb.net/trust-revenue?retryWrites=true&w=majority
                                                                             ^^^^^^^^^^^^^ database name
```

Atlas creates the database automatically on first write — you don't pre-create it.

---

## 2. Configure this project

```bash
cd backend
cp .env.example .env
```

Open `.env` and set:

| Variable | What to put |
|---|---|
| `MONGO_URI` | the connection string from step 1d |
| `JWT_SECRET` | a long random string — generate one below |
| `CLIENT_ORIGIN` | `http://localhost:3000` (the React app) |
| `PORT` | `5000` unless it clashes |

Generate a secret:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

`.env` is gitignored — never commit it.

---

## 3. Run it

```bash
npm install     # already done
npm run dev     # auto-restarts on change
# or
npm start
```

Check it's alive:

```bash
curl http://localhost:5000/api/health
```

Connected correctly, you'll see:

```json
{ "status": "ok", "db": { "state": "connected", "error": null } }
```

If `MONGO_URI` is wrong or unreachable, the server **still starts** and
`/api/health` tells you why — check the `db.error` field rather than guessing.

---

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `querySrv ECONNREFUSED` | Your DNS won't resolve SRV records. `config/db.js` already forces Google/Cloudflare DNS for `mongodb+srv://` URIs; if it persists, try a different network or a VPN. |
| `bad auth : authentication failed` | Wrong username/password, or a special character in the password that needs URL-encoding. |
| `IP that isn't whitelisted` | Network Access → add your IP (or `0.0.0.0/0` for dev). |
| `MONGO_URI not set` in health | `.env` missing or not in the `backend/` folder. |

---

## Seed data

```bash
npm run seed          # add anything missing, leave existing records alone
npm run seed:fresh    # wipe the editable collections first
npm run load:ledger   # 30 days of transactions, through the import endpoint
npm run load:geo      # Telangana demographics, likewise
```

`seed` writes through the models, so it works before any user exists to sign in with.
The ledger and demographics load separately because they're sourced feeds rather than
seed data — those loaders push through `POST /api/*/import`, the same path a real LIS
extract would take. All three are deterministic: re-running corrects rows rather than
duplicating them.

## Testing

Every batch has a suite that runs against a live server and the real database. They
are self-cleaning — each creates its own tagged fixtures and removes them — so they
pass whether or not the database already holds seeded records.

```bash
npm start            # terminal 1
npm run test:all     # terminal 2 — all nine suites
npm run test:batch03 # or one at a time
npm run test:slab    # pure maths, no server or database needed
```

**Repeated runs and the rate limiter.** The suite deliberately exercises the login
limiter, which burns ~25 failed attempts per full run. Two or three runs inside the
15-minute window will start returning 429 — that's the limiter working, not a bug.
For CI, or to run repeatedly, relax the two ceilings:

```bash
RATE_LIMIT_API_MAX=0 RATE_LIMIT_LOGIN_IP_MAX=100000 npm start
```

Leave `RATE_LIMIT_LOGIN_MAX` (the per-account limit) alone — batch 08 asserts it fires.

## Operations

```bash
npm run audit:indexes    # confirms every filtered/sorted field is indexed
curl localhost:5000/api/health
```

Run the index audit whenever a new query parameter is added: an unindexed filter is
invisible on a demo dataset and crippling on a real one.

## Security posture

| Concern | Where |
|---|---|
| Password hashing | bcrypt, `models/User.js` |
| Session | JWT, `middleware/auth.js` |
| Brute force | two-tier limiter (per account, per IP), failed attempts only |
| Input validation | zod schemas at the route edge, `validation/schemas.js` |
| Headers | helmet, `app.js` |
| Channel isolation | `utils/scope.js` — enforced server-side, never by hiding UI |
| Body size | 1 MB cap |

The rate-limit store is in-process. Behind more than one instance it limits per
instance, which still slows an attacker but needs a shared store (Redis) to be exact.
