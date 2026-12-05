# Deployment

This project is a single Node.js/Express app. Express serves the browser app, API, and Messenger webhook, and starts the reminder worker in the same process. The database is MySQL.

## Service settings

- Runtime: Node.js 22 LTS
- Install/build command: `npm ci`
- Start command: `npm start`
- Build step: none
- Keep one app instance running initially; the reminder worker starts with the web server.

Use a managed MySQL database. The app creates and migrates tables during startup, so its database user needs permission to create tables and indexes and alter tables. Configure these environment variables in the hosting service's secret/settings page:

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `APP_URL` | The public app origin, including `https://`, without a path, such as `https://your-app.example.com` |
| `DB_HOST` | MySQL host from the database provider |
| `DB_USER` | MySQL user |
| `DB_PASSWORD` | MySQL password |
| `DB_NAME` | MySQL database name |
| `JWT_SECRET` | A long, randomly generated secret; do not reuse a development value |
| `JWT_EXPIRES_IN` | Optional; defaults to `1d` |
| `BOOTSTRAP_ADMIN_EMAIL` | Optional one-time promotion of an existing account to Admin; remove it after that account has been promoted |
| `TRUST_PROXY` | Set to `1` when the app is behind one trusted reverse proxy so IP-based login throttling sees the visitor address |
| `ENCRYPTION_KEY` | Recommended stable random key used to encrypt each user's Messenger secrets; if omitted, the app derives it from `JWT_SECRET` |
| `ARCJET_KEY` | Arcjet key used by the request protection middleware |

Let the host supply `PORT`. Do not commit `.env` or enter secrets into source files. `APP_URL` is also used to allow the deployed browser origin through CORS; local ports 3000 and 5500 remain enabled for development.

## Admin roles and audit log

New accounts have the Staff role. To bootstrap the first Admin, create the account normally, set `BOOTSTRAP_ADMIN_EMAIL` to that account's email, restart the app once, then remove the variable. Admins can change account roles and review the recent audit log from the Administration page. Staff access stays limited to their own subjects, assignments, and Messenger integration.

Passwords require at least 12 characters with uppercase, lowercase, numeric, and special characters; bcrypt hashes use cost 12. Five failed sign-ins for one account or 20 from one source IP within 15 minutes trigger a 15-minute lockout. Auth, role changes, and subject/assignment create, update, and delete events are retained in `audit_logs` and visible to Admins.

## Messenger reminders

Users enter their own Meta App Secret, webhook verify token, Page ID, Page access token, Page URL, and Graph API version in **Assignment reminders**. The app encrypts each user's secrets in MySQL and does not use global Messenger credentials from `.env`. Set `ENCRYPTION_KEY` before users save credentials and keep it unchanged across restarts and deployments; if it is omitted, the app derives the encryption key from `JWT_SECRET`, which must also remain stable.

Each user's Meta App should use `https://your-app.example.com/webhooks/messenger/` as its callback URL and the verify token saved for that app. Enable the `messages` field for the app and subscribe the Page to `messages`; Meta delivers only fields subscribed at both levels. The in-app test validates the Page token and checks the Page's messages subscription. Meta's dashboard still needs to verify the app callback and token. The reminder worker needs the app to stay running, and Messenger's active messaging window still applies.

## Uploaded subject logos

Subject logos are written under `server/uploads/subjects`. If the host uses an ephemeral filesystem, mount persistent storage at `server/uploads` or move uploads to object storage before relying on uploaded logos; otherwise they can disappear when the app restarts or deploys.

## First deploy check

After deployment, open `https://your-app.example.com/login.html`, create an account, and verify that assignment and subject changes persist after restarting the app. If enabling Messenger, enter per-user credentials in the modal, run **Test connection**, link a test account, and check that due reminders are delivered only to that account.
