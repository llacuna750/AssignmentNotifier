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
| `ARCJET_KEY` | Arcjet key used by the request protection middleware |

Let the host supply `PORT`. Do not commit `.env` or enter secrets into source files. `APP_URL` is also used to allow the deployed browser origin through CORS; local ports 3000 and 5500 remain enabled for development.

## Messenger reminders

To enable Messenger linking and reminders, also set `META_APP_SECRET`, `META_MESSENGER_VERIFY_TOKEN`, `META_MESSENGER_PAGE_ID`, and `META_MESSENGER_PAGE_ACCESS_TOKEN`. `META_GRAPH_API_VERSION` and `META_MESSENGER_PAGE_URL` are optional. Configure the Meta webhook callback as `https://your-app.example.com/webhooks/messenger/` and use the same verify token. The reminder worker needs the app to stay running, and Messenger's active messaging window still applies.

## Uploaded subject logos

Subject logos are written under `server/uploads/subjects`. If the host uses an ephemeral filesystem, mount persistent storage at `server/uploads` or move uploads to object storage before relying on uploaded logos; otherwise they can disappear when the app restarts or deploys.

## First deploy check

After deployment, open `https://your-app.example.com/login.html`, create an account, and verify that assignment and subject changes persist after restarting the app. If enabling Messenger, link a test account and check the server logs for reminder-worker startup and due-slot dispatch messages.
