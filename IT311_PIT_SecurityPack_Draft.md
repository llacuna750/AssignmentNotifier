# IT311 Information Assurance and Security
## Security Pack draft — Noffy

**Study draft, not a verified compliance certificate.** The attached PIT brief says groups must write in their own words, use fake data only, and ensure every member can explain their own work. Review this draft together, replace bracketed fields, correct the role assignments and dates to match what actually happened, and rewrite any sentence your group cannot explain. The provided template found in Downloads is named `IT311_PIT_Security_Pack_Template.pdf` (and `.docx`); no `_2` copy was present. The template requires 5–8 pages for the main pack; the evidence appendix is excluded.

**Before exporting:** Keep this main body to pages 1–7, then add the separate Appendix/Demo Guide after it. Use only fictional app accounts, tasks, events, Page IDs, and credentials in all screenshots. The member names below are the group roster you supplied, not app test data. Do not include `.env` values, access tokens, real emails, or real Messenger identifiers.

---

## Group information

| Item | Details |
|---|---|
| System name | Noffy |
| Client / target users | Students managing coursework, activities, and personal plans or events |
| Programming language and database | JavaScript (Node.js / Express.js); MySQL |
| Group number and section | [Group #] / [Section] |
| Date submitted | [Actual submission date] |

### 5-member role breakdown

*Suggested ownership for the draft and demo. Confirm it matches each member’s actual contribution before submitting.*

| # | Member | Role in the project |
|---|---|---|
| 1 (Leader) | Rhean Balabat | Coordinate requirements, WBS, integration, Railway release/change plan, and incident lead; open the demo and explain the highest risk. |
| 2 | Jave Sumatra | Explain and maintain sign-up/sign-in, password policy and lockout, authentication, and Admin/Staff access controls. |
| 3 | Gabriel D. Llacuna | Explain per-user Messenger configuration, AES-GCM credential storage, webhook checks, and the 24-hour messaging-window behavior. |
| 4 | Joed Binson Rauto | Explain task types, schedules, timers, reminder validation, user-owned task access, and parameterized database operations. |
| 5 | Johnlie Tubio | Explain audit records, Arcjet protections, evidence collection, and the backup/restore plan and its current verification status. |

---

## 1. System and assets (Module 1)

Noffy is for students who need one place to manage school deliverables and general plans such as errands, activities, adventures, and events. Before Noffy, a user might split due dates and reminders across paper notes, calendar entries, spreadsheets, and chat messages. Noffy combines task types (Assignment, Activity, PIT, or a custom type), due dates, progress, activity timers, scheduled reminders, and optional Messenger reminders in an authenticated web app. The key information assets are account data, task and schedule records, subject details, Messenger linkage and credentials, security logs, and recoverable database copies.

| Information asset | Why it matters | Most important C.I.A. |
|---|---|---|
| Account profile, role, password hash, and login-lockout records | Identifies users and controls access. A stolen account could expose all data owned by that user. | **Confidentiality** |
| Task/event titles, types, due dates, status, timers, and reminder times | Users rely on accurate, available schedules to complete work and attend events. | **Integrity** |
| Subjects, instructor names, and subject-logo references | These records organize a user’s work and may reveal education-related information. | **Confidentiality** |
| Messenger Page/recipient identifiers, link state, and last inbound-message time | Needed to direct reminders to the correct linked test account and enforce the messaging window. | **Confidentiality** |
| Meta App Secret, verify token, and Page access token | Anyone who obtains usable credentials may impersonate or misuse the connected integration. | **Confidentiality** |
| Audit events, request logs, database backups, and deployment keys | Logs support accountability and investigations; backups support recovery; keys protect the service and encrypted Messenger data. | **Integrity** (logs) / **Availability** (backups) |

---

## 2. Threats and vulnerabilities (Module 2)

| Threat | Vulnerability it could use | Concrete example |
|---|---|---|
| Password guessing or credential stuffing | Reused or weak passwords; stolen credentials; an attacker repeatedly tries sign-in details. | Someone tries a leaked password against a fictional Noffy test account. |
| Unauthorized access to another user’s tasks | A missing authorization check or a database query that does not scope records to the signed-in user. | A Staff user changes a task ID in a request to try to view another account’s task. |
| SQL injection or malformed input | Unvalidated input or SQL assembled from user text instead of bound parameters. | A tester enters SQL-looking text in a title or ID field and attempts to change the query’s meaning. |
| Messenger credential theft | Plaintext secrets in a database, logs, screenshots, source control, or an exposed encryption key. | A copied Page access token is used outside Noffy to send unauthorized messages. |
| Forged Messenger webhook or incorrect recipient link | Missing signature verification, an exposed verify token, or an incorrectly linked Page/recipient. | A forged webhook event attempts to make Noffy accept a fake inbound message. |
| Database loss, outage, or destructive change | No verified backup schedule or restore exercise; a database service or deployment failure. | A schema change or accidental deletion removes task records and scheduled reminders. |
| Automated abuse or denial of service | Public endpoints without effective request filtering or rate controls. | A bot sends repeated requests, slowing sign-in and task access for real users. |

---

## 3. Security policy and Data Privacy Act (Module 3)

These are Noffy’s **proposed system-specific rules (SysSP)** for the class project. They fit beneath a broader organization-wide policy (EISP) and issue-specific policies (ISSP); they are not a claim that USTP/CITC has approved a formal Noffy policy. The group will provide a short SETA (Security Education, Training, and Awareness) briefing before the demo: use fictional data, protect credentials, recognize suspicious sign-in/webhook activity, and report incidents to the leader. Noffy uses defense in depth: HTTPS, password hashing and lockout, authenticated role/owner checks, input validation and parameterized SQL, Arcjet request protection, encrypted Messenger credentials, audit events, and a separately verified backup plan.

### Password policy

- Use at least 12 characters with uppercase, lowercase, numeric, and special characters; do not reuse or share passwords.
- Noffy stores password hashes with bcrypt cost 12; it does not need to decrypt a password to verify a sign-in.
- Five failed attempts for one account or 20 from one source IP within 15 minutes trigger a 15-minute lockout. Use fake accounts for demonstrations.

### Acceptable use

- Use Noffy only for tasks and reminders belonging to your own account; do not probe, access, or alter another user’s records.
- Use only fake names, email addresses, task details, Page IDs, and credentials in development, screenshots, and the live demo.
- Do not share passwords, Messenger tokens, encryption keys, or screenshots that reveal them; report suspected compromise to the group leader.

### Roles and responsibilities

- **Admin:** approve and change Admin/Staff roles, review the recent audit events at `/admin.html`, protect deployment secrets, and coordinate incident recovery. Admin access is limited to named maintainers.
- **Staff:** sign in with an individual account and manage only that account’s subjects, tasks, and Messenger settings. New accounts default to Staff.
- **All members:** identification uses the registered account; authentication checks the password and signed token; authorization checks role and record ownership; accountability is supported by audit events. The group leader coordinates response, while each feature owner preserves evidence and explains their work.

### RA 10173 — Data Privacy Act of 2012

Noffy processes names and email addresses; task titles, due dates, subject/instructor details, timers, and reminder schedules associated with an account; Messenger Page/recipient identifiers; and IP/time/action details in security records. These may be personal information when they identify or can be linked to a user. Task data that reveals an identifiable person’s education may be sensitive personal information under RA 10173; Messenger credentials and encryption keys are security secrets even when they are not personal information. The Act requires transparency, legitimate purpose, proportionality, and appropriate organizational, physical, and technical safeguards; it specifically includes education information in the sensitive-personal-information definition and requires risk-appropriate security measures. [RA 10173, §§ 3, 11, 16, and 20](https://lawphil.net/statutes/repacts/ra2012/ra_10173_2012.html).

**Controls present in the code:** HTTPS is the reported deployment; passwords are bcrypt-hashed; authenticated requests are role- and owner-scoped; Messenger credentials use AES-256-GCM when saved; and recent security events are Admin-only. **Items to complete or verify before real users:** publish a privacy notice and retention/contact process, verify Railway secrets and backup configuration, test restoration, and document who assesses and reports a qualifying breach. The repository does not establish that Noffy is legally compliant by itself; use fictional records for the course demo.

---

## 4. Risk assessment (Module 4)

Use the template scale: Likelihood (L) and Impact (I) are 1 = low, 2 = medium, 3 = high; **Risk = L × I**. Scores below are the group’s draft estimates, not measured probabilities. Residual risk is what remains after the stated control.

| Asset | Threat | L | I | Risk | Control in Noffy and residual risk |
|---|---|---:|---:|---:|---|
| Account credentials | Password guessing / account takeover | 2 | 3 | **6** | **Control:** 12-character complexity policy, bcrypt cost 12, hashed account/IP lockout records, and lockout at 5 account or 20 IP failures in 15 minutes for 15 minutes. **Residual:** a phished password or active token can still be misused. |
| Task and subject records | Cross-account access (IDOR) | 2 | 3 | **6** | **Control:** signed-in identity, Admin/Staff middleware, and task queries scoped through the owning subject. **Residual:** future routes could omit an ownership check; review each new route. |
| Task inputs / database | SQL injection or invalid data | 2 | 3 | **6** | **Control:** server-side title/date/type/reminder validation, bound MySQL parameters, and Arcjet Shield in LIVE mode. **Residual:** a screenshot or single test cannot prove every input/path is safe. |
| Messenger credentials and recipient data | Token or key disclosure / forged callback | 2 | 3 | **6** | **Control:** per-user AES-256-GCM ciphertext, authenticated webhook signature checks, and reminder-window checks. **Residual:** key management and Railway environment configuration must be verified; code can derive the encryption key from `JWT_SECRET` if `ENCRYPTION_KEY` is absent. |
| Task database and reminder schedule | Database loss or destructive change | 3 | 3 | **9** | **Control:** none in the application repository; Railway backups are an external setting and are **not verified here**. **Residual:** high until a schedule is enabled and a restore is demonstrated. |
| Audit records | Audit write failure or missed alert | 2 | 2 | **4** | **Control:** MySQL `audit_logs`, Admin-only recent-events page/API, plus request/Arcjet logs. **Residual:** audit storage errors are logged but do not stop the original action; Noffy has no dedicated in-app intrusion notification. |

**Highest risk — data loss (L3 × I3 = 9).** The repository has no backup/restore implementation, so recovery is not proven. Before the demo, Johnlie should verify the Railway MySQL Backups tab, enable a daily schedule where available, take a pre-demo snapshot, and restore it to an isolated test environment using fake records; Rhean reviews the result. Keep a separate encrypted off-site export as the third 3-2-1 copy. If the team cannot complete and capture the restore, report Feature 7 as “not verified” and retain the risk as high rather than claiming it is implemented.

---

## 5. Incident response and contingency (Module 5)

| Step | What we do for Noffy |
|---|---|
| **Detect** | Check Railway service logs, Arcjet’s dashboard/decisions, and Admin → Recent audit events (`/admin.html`, or Admin-only `GET /api/v1/admin/audit?limit=100`). Look for repeated `auth.login_failed` / `auth.login_locked`, unexpected role/task changes, HTTP 403/429/500 responses, or webhook signature failures. The application records events; it does not send a separate intrusion alert to the Admin. |
| **Contain** | For Messenger misuse, turn reminders off in the Messenger reminders settings, unlink the affected test account, revoke/rotate the Meta credential at Meta, then save the replacement in Noffy. For account/session compromise, use Profile → Change password and coordinate an Admin-led service response. The current code has no per-account session-revoke or account-suspend control; rotating `JWT_SECRET` invalidates all sessions, but first confirm Messenger credentials use a separate stable `ENCRYPTION_KEY` or plan a controlled re-encryption because the code can fall back to `JWT_SECRET`. |
| **Investigate** | Preserve timestamps, affected test account, request path/status, Railway logs, Arcjet decision, and the Admin audit rows. Review only what is needed; do not copy passwords, message contents, access tokens, or unrelated user data into the incident report. Audit events include action/target/IP/time, but audit storage is best-effort if the database is unavailable. |
| **Recover** | Restore a known-good Railway MySQL backup into an isolated environment first; verify sign-in, role/owner scoping, tasks, reminders, and Messenger window state. After approval, stage/complete the provider restore or redeploy the verified service, rotate exposed credentials, and check logs. Railway’s backup restore process is a provider operation; it is not an in-app Noffy feature. |
| **Report and improve** | Rhean records timeline, affected assets, cause, containment, recovery, and follow-up actions; feature owners update the WBS and evidence. If real personal data is involved, escalate promptly to the responsible organization/privacy officer to assess applicable notice duties. NPC breach rules require notification within 72 hours for a qualifying breach; not every security event automatically qualifies. [NPC Circular 16-03, §§ 15–18](https://privacy.gov.ph/wp-content/uploads/2022/01/sgd-npc-circular-16-03-personal-data-breach-management.pdf). |

### Business impact and contingency backup

**BIA priority:** retrieving task schedules and sending eligible reminders are the critical Noffy processes. **Draft targets to approve and test:** RPO = 24 hours of data (daily backup); RTO = 8 hours to restore service and data; WRT = 2 hours to verify records, access controls, and reminder behavior; MTD = 24 hours, which is greater than RTO + WRT (10 hours). These are targets only; actual recovery times are unknown until a restore exercise passes.

**3-2-1 plan:** keep 3 copies (production MySQL, a scheduled Railway backup, and a separate encrypted off-site export), on 2 storage types, with 1 copy outside the Railway project. Schedule daily backups and take a manual copy before deployments/schema changes; verify the actual service plan and schedule in Railway. Railway documents daily/weekly/monthly schedules with respective 6/27/89-day retention, but existing databases and plans may have no schedule enabled by default; confirm the live Backups tab. Restores are limited to the same Railway project/environment, and wiping a volume removes its backups, so the separate off-site copy matters. [Railway Backups documentation](https://docs.railway.com/volumes/backups).

**Frequency:** daily and before each release or migration. **Storage:** Railway MySQL → Backups, plus a restricted encrypted storage account outside Railway; store encryption keys separately. **Owner:** Johnlie operates and records backups; Rhean approves restore tests and access. Keep only fake records for the course demonstration.

---

## 6. Implementation plan (Module 9)

*Draft WBS/milestones based on the template dates. The sequence follows the SDLC: investigation and analysis, design, implementation, test/training, deployment, and maintenance/change control. Mark each task complete/in progress only after the group checks its commits, screenshots, and actual work.*

| Week | Tasks / deliverables | Person in charge |
|---|---|---|
| **Week 1 — Nov 20–27, 2026** | Investigation and analysis: agree client/problem, assets, scope, and acceptance criteria; make a WBS; design account/role and task data; prototype core screens. | Rhean (scope/WBS); Joed (task workflow); Jave (auth design); Gabriel (Messenger design); Johnlie (asset/threat list). |
| **Week 2 — Nov 28–Dec 4, 2026** | Build and integrate task CRUD/types/timers, authentication/password lockout, Admin/Staff access, audit events, validation, and Messenger credential/webhook flow; review peer code and record gaps. | Joed (tasks/input); Jave (auth/RBAC); Johnlie (audit/Arcjet); Gabriel (Messenger); Rhean (integration/review). |
| **Week 3 — Dec 5–12, 2026** | Test with fake data, capture only verified security evidence, configure/restore-test backups, prepare incident runbook and README, train/rehearse, deploy or release changes with rollback plan, demo Dec 11–12. | Johnlie (backup/evidence); all feature owners test their code; Rhean coordinates release, change log, and demo. |

### Deployment details

The group reports Noffy is deployed as a Node.js/Express web app with MySQL on Railway over HTTPS. Users create accounts at `/signup.html`; new accounts receive Staff. The first Admin is bootstrapped by an authorized maintainer using `BOOTSTRAP_ADMIN_EMAIL` for one startup, then that variable is removed. Keep all Railway variables in the provider’s secret settings; never put them in Git or screenshots. Use a **pilot conversion** with two fake accounts first, then a phased rollout; keep the previous paper/calendar workflow as a short parallel fallback until reminders and restore procedures are verified. For change management, record each release, reviewer, backup timestamp, smoke-check result, and rollback owner. Train users with a short SETA walkthrough covering login, task types, due times, Messenger opt-in/window behavior, fake-data rules, and how to report suspicious activity.

---

### Team sign-off before PDF export

- [ ] Group number, section, client description, and submission date are accurate.
- [ ] Each role reflects actual work; every member can explain their code and one security control.
- [ ] “Implemented,” “partial,” and “planned” claims match screenshots and the deployed service.
- [ ] No real test data, passwords, tokens, encryption keys, or personal email addresses appear.
- [ ] Export as `Section_Group#_SecurityPack.pdf`; keep the main body between 5 and 8 pages and place evidence after it.

