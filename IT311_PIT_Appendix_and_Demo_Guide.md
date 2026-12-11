# Noffy — Security evidence appendix and live demo guide

This is the separate appendix/demo companion for the draft Security Pack. The attached PIT brief asks for one screenshot per Feature 1–8 and a 10-minute live demo plus Q&A. Use fake app data only. Capture evidence from local/staging where possible, mask account identifiers, and never show secrets or real Messenger recipients.

## Appendix A — Proof of security features

| # | Feature / current status | What to capture | One-line caption |
|---:|---|---|---|
| 1 | **Secure login (salted hash) — implemented** | Create two fake accounts using the same fake password; show only the `password_hash` column in a DB view, with names/emails hidden. The hashes should be different bcrypt values; never show either plaintext password. | “Noffy stores bcrypt cost-12 salted password hashes, not plaintext passwords.” |
| 2 | **Password rules and lockout — implemented** | Show sign-up rejecting a weak fake password, then show a fake test account locked after five failed sign-ins (or an audit row for `auth.login_locked`). Do this locally/staging so you do not block your real account/IP. | “The server enforces the password rules and applies a 15-minute lockout at the configured threshold.” |
| 3 | **Roles (Admin and Staff) — implemented** | Show the Admin Users page with fake accounts and roles, plus a Staff attempt to open `/admin.html` receiving access denied/redirect. Mask emails and names. | “Admin can manage roles and view audit events; Staff is restricted to their own records.” |
| 4 | **Audit log — implemented, best-effort storage** | As a fake Staff user, create/update/delete a task and produce a failed sign-in; show the resulting Admin audit rows and timestamps. Avoid real IPs or identities. | “The Admin-only audit view records authentication, role, subject, and task events for accountability.” |
| 5 | **Intrusion alert — partial / provider-side control** | On staging, capture an Arcjet LIVE Shield, bot, or rate-limit decision and the corresponding Noffy 403/429 or Railway log. Noffy has no separate in-app Admin alert; do not label an HTTP block as an in-app alert. If no Arcjet event is available, mark this item pending rather than fabricate a screenshot. | “Arcjet blocks configured suspicious/high-rate requests; Noffy currently has no dedicated in-app alert.” |
| 6 | **Encryption (AES) — implemented for Messenger secrets** | Show a fake `messenger_user_configs` row with ciphertext fields and no plaintext; pair it with the code showing `aes-256-gcm`. Keep `ENCRYPTION_KEY`, `JWT_SECRET`, App Secret, verify token, and Page token off-screen. Confirm the deployed key setting without revealing its value. | “Messenger credentials are stored as AES-256-GCM ciphertext, with the key supplied through server configuration.” |
| 7 | **Backup and restore — not verified in the repository** | After enabling a Railway schedule, capture the Backups tab with date/schedule, then restore into an isolated test environment and show a fake task present afterward. If you have not completed the restore, write “Not verified” and do not claim Feature 7 is complete. | “A dated backup was restored to an isolated environment and the fake Noffy records were checked.” |
| 8 | **Input validation / SQL injection blocked — code controls present; staging proof required** | Show server validation rejecting an invalid fake title/date/ID and a source snippet using parameterized `pool.execute` placeholders. If showing an Arcjet block, use staging only. Do not send test payloads to the live service. | “Noffy validates task inputs and binds database values; the staging check was rejected without changing records.” |

### Evidence capture rules

- Keep the evidence folder private until the group reviews it. Blur real account names, email addresses, IP addresses, tokens, Page IDs, and unrelated records.
- Never screenshot `.env`, Railway secret values, plaintext passwords, active Page tokens, or live Messenger recipient IDs.
- Feature 5 is only partial until there is an Admin notification or the rubric accepts provider-side Arcjet evidence. Feature 7 is incomplete until a restore succeeds.
- A single demonstration does not prove a control blocks every attack. Describe exactly what was tested and where.

## 10-minute live demo run-of-show

| Time | Speaker | Show / say |
|---|---|---|
| **0:00–0:45** | Rhean (Leader) | Introduce Noffy, target users, one-minute problem statement, key assets, and C.I.A. priorities. State that all demo accounts and task records are fake. |
| **0:45–2:30** | Jave | Sign in as a fake user; show password rule/lockout evidence and the Staff/Admin boundary. Explain identification, authentication, authorization, accountability in one sentence each. |
| **2:30–4:15** | Joed | Create a fake `Other` task such as “Adventure planning” or “Errand”; show due date, reminder, timer, validation, and the signed-in user’s task list. Mention the DB query is parameterized and owner-scoped. |
| **4:15–6:15** | Gabriel | Show Messenger settings with secrets hidden, AES ciphertext evidence, webhook status, and the 24-hour status. Explain reminders are sent only while the last inbound message is within the allowed 24-hour window; do not message a real person. |
| **6:15–8:15** | Johnlie | Show Admin audit events and the Arcjet decision/log from staging. State clearly that Arcjet blocks requests but Noffy has no dedicated in-app intrusion notification. Show backup/restore evidence only if the isolated restore passed. |
| **8:15–9:15** | Rhean | Summarize the highest risk (unverified restore), the approved backup owner/frequency, and the five incident-response steps. State any remaining gap honestly. |
| **9:15–10:00** | All / Rhean hands off | Stop the demo, leave the remaining time for the first question, and pass to the member who owns that feature. |

### Rehearsal and fallback

- Rehearse once with the same laptop, network, demo account, and order. Pre-open pages and screenshots; keep a sanitized local screenshot set in case Railway or the network is unavailable.
- Use one fake Staff account and one fake Admin account. Never use a classmate’s personal account or live Meta credentials on the projector.
- Keep the database backup, source code, `.env`, and secrets off-screen. If a live step fails, say what failed, show the pre-captured evidence, and identify whether it is a code control or an external configuration.
- Keep one minute of buffer for slow sign-in or navigation; do not spend demo time typing long credentials.

## Q&A coaching — one owner per area

### Rhean Balabat — scope, CIA, risk, and recovery

**Likely question: What is Noffy’s highest risk?**

“The highest draft score is database loss: likelihood 3 × impact 3 = 9, because the repository has no backup/restore workflow and our Railway schedule must be verified. We only call it controlled after we show an isolated restore. Our target is RPO 24 hours, RTO 8 hours, WRT 2 hours, and MTD 24 hours; those are targets, not measured results.”

**Likely question: What is your incident plan?**

“Detect from the Admin audit view, Railway logs, and Arcjet decisions; contain the affected account or Messenger integration; preserve logs; restore a verified copy; then document impact and improvements. A qualifying personal-data breach is escalated to the responsible privacy officer for notification assessment.”

### Jave Sumatra — authentication and access control

**Likely question: Why hash passwords but encrypt Messenger tokens?**

“A password only needs to be checked, so we store a salted bcrypt hash. Messenger credentials must be used again by the service, so we encrypt them with AES-256-GCM. Hashing is one-way; encryption is reversible with the key.”

**Likely question: How does RBAC work?**

“New users are Staff. The server verifies the signed-in user and role on protected routes, scopes their tasks through their own subject records, and reserves user-role changes and audit viewing for Admin.”

### Gabriel D. Llacuna — Messenger security

**Likely question: How do you protect Messenger credentials and callbacks?**

“Each user’s credentials are encrypted before storage; the signing key comes from server configuration and must be stable. Webhook signatures are checked against the raw request body. The reminder worker checks the last inbound-message time and sends only inside the 24-hour window.”

**Likely question: What if the JWT key is rotated?**

“It invalidates signed login tokens. We must first confirm Messenger encryption has a separate stable `ENCRYPTION_KEY`; if the app used its JWT fallback, the stored ciphertext needs a controlled re-encryption plan.”

### Joed Binson Rauto — tasks, validation, and database access

**Likely question: How do you prevent one Staff user seeing another’s tasks?**

“Protected routes use the signed-in user ID, and task queries join through that user’s owned subject. We also validate IDs, titles, task type, dates, and reminders on the server.”

**Likely question: How do you reduce SQL injection risk?**

“Database values are passed through MySQL placeholders instead of being concatenated into SQL. Input validation rejects malformed values. We still test only in staging and do not claim one screenshot proves every path is safe.”

### Johnlie Tubio — logging, Arcjet, and backup evidence

**Likely question: Does Noffy alert an Admin about an intrusion?**

“Arcjet is configured to block Shield, bot, and rate-limit decisions and the server returns a status/logs. The current app does not send a separate in-app notification to Admin, so we mark that part partial.”

**Likely question: Are backups automatic?**

“The Noffy repository has no backup job. Railway can schedule backups, but we have to verify the live MySQL service’s Backups tab and perform a restore. Until the screenshot and restore check exist, we report Feature 7 as unverified.”

## Questions every member should be able to answer

1. Name one Noffy information asset and which C.I.A. property matters most for it.
2. Name one threat, the vulnerability it exploits, and one control; state the residual risk.
3. Explain why education-related task data may be sensitive personal information and why the demo uses fake records.
4. Explain one control that is implemented in code and one that still needs external setup/evidence.
5. What would your role do first during an incident, and which page/log would you check?

