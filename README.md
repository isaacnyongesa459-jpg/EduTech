# EduTech

EduTech is a WhatsApp-first learning-resource service with a responsive administrative dashboard. Learners use WhatsApp menus to select their level, curriculum/class or course, subject/unit, and resource type; the platform looks up approved catalog entries and sends matching documents. Catalog records and conversation state are stored in PostgreSQL.

## Stack and source map

- `client/` — React/Vite administration interface.
- `server/app.js` and `server/index.js` — Express middleware, REST APIs, webhook routes, health check, and production static serving.
- `server/db/migrations/` — ordered PostgreSQL schema and education-catalog seeds.
- `server/whatsapp/` — inbound webhook verification, stateful conversation workflow, and outbound Cloud API messages/documents.
- `server/services/` — exact-context resource search, safe uploads, auditing, and catalog utilities.
- `server/routes/` — admin authentication, dashboard data, resource requests, and catalog endpoints.
- `tests/` — Node test-runner coverage for menu parsing and state transitions.
- `plan.md` and `TODO.md` — project architecture and delivery outcomes.

## Local development

Requirements: Node.js 20 or newer and PostgreSQL 14 or newer.

1. Copy `.env.example` to `.env`; set a unique `SESSION_SECRET` and strong `ADMIN_PASSWORD` before starting.
2. Start PostgreSQL. The included `docker-compose.yml` provides a local development database only.
3. Run `npm install`.
4. Run `npm run db:migrate` and `npm run db:seed`.
5. Run `npm run dev`; Vite serves the dashboard at `http://localhost:5173` and proxies `/api` to Express on port 3000.
6. Sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env`.

For a single-process production deployment, run `npm run build`, then `npm start`. Set `NODE_ENV=production`, HTTPS, a persistent PostgreSQL database, a long random session secret, and an appropriate `ALLOWED_ORIGINS`. The health endpoint is `GET /healthz`.

## WhatsApp Cloud API setup

Configure the Meta WhatsApp Cloud API webhook to `https://<your-domain>/api/whatsapp/webhook`, subscribe to `messages`, and set the same verify token as `WHATSAPP_VERIFY_TOKEN`. Set `WHATSAPP_APP_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, and the supported Graph API version as environment variables. The webhook validates the verification challenge and the `X-Hub-Signature-256` HMAC before accepting events; incoming message IDs are deduplicated. Never place these values in frontend code or Git.

The application can run without Meta credentials for local administration and automated tests. WhatsApp delivery requires a configured Business account, approved phone number, public HTTPS endpoint, valid token, and any applicable Meta templates/24-hour messaging-window rules.

## Resource sourcing and uploads

Resources are served from the administrator-curated catalog; matching is exact to the learner's class/subject, unit, or course and requested resource type. The application does not crawl websites or automatically discover/download external material: add permitted sources and resources through the dashboard, and learners can request unavailable items for review. Never bypass authentication, paywalls, or copyright restrictions. Uploaded files are limited by `MAX_UPLOAD_MB`, checked for PDF MIME/extension and a PDF header, and stored under `UPLOAD_DIR` (ignored by Git). New PDF uploads start as **pending** and must be reviewed and explicitly approved in the dashboard before delivery. These checks are not a malware scanner: production deployment must add malware scanning/quarantine and private durable object storage before public use. WhatsApp document delivery uses the Cloud API media endpoint; the file is not made public by this project.

## Security and operations

- Use HTTPS in production; set trusted proxy behavior explicitly when deploying behind a proxy.
- Use a dedicated database user, automated encrypted backups, least-privilege admin accounts, and a strong session secret.
- Configure allowed dashboard origins and protect admin routes with the session cookie.
- Keep logs free of access tokens, passwords, and document contents. Audit events track administrative changes.
- The first administrator is bootstrapped by `npm run db:seed` using environment variables; change its password through environment/configuration procedures before public deployment.

See `.env.example` for configuration names. No production credentials are included in the repository.

## Advanced upgrade (2026)

- **Admin dashboard redesign:** a complete design system in `client/src/styles.css` (deep teal/emerald + amber on warm off-white, Manrope typography) now styles every workspace surface — sidebar navigation, stat cards, tables, status badges, catalog tabs, forms, modals, chat history, toasts, skeleton loading and empty states — with responsive mobile navigation, visible focus states and `prefers-reduced-motion` support. API calls, authentication and data logic are unchanged; no new dependencies.
- **WhatsApp conversation polish:** warmer welcome and menu wording, context-aware prompts (the chosen grade/subject/unit/course is echoed back), friendly "didn't catch that" retries that repeat the menu, and consistent *back* / *menu* / *restart* / *cancel* hints. A bug where the Primary/Junior section and CBC/KCSE pathway menus rendered `1. undefined` was fixed. Matching logic, pathways and exact-match rules are unchanged; unavailable resources still create a review request instead of substituting a different item.
- **Backend hardening:** every response carries an `X-Request-Id` (honoured from the client when well-formed), error JSON includes that `requestId`, `x-powered-by` stays disabled, and `GET /healthz/live` provides a database-independent liveness probe alongside the database-aware `GET /healthz`. Webhook HMAC verification, authentication, rate limiting and pending-until-approved PDF review are unchanged.
- **Tests:** the Node test suite grew from 6 to 11 tests, covering welcome/control wording, numbered-menu rendering, navigation aliases, context-aware resource-type menus and invalid-choice retries. The Vite production build is verified; database-backed flows still require a real PostgreSQL instance to exercise end to end.

Production reminders are unchanged: add malware scanning/quarantine and private durable object storage for uploads, complete the WhatsApp Business/Cloud API setup, and serve over HTTPS with strong secrets before public use.
