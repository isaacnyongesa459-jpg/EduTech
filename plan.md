# EduTech implementation plan

## Product and architecture

EduTech is a WhatsApp-first educational resource service with a responsive, authenticated administrative dashboard. The existing GitHub repository was empty, so this project establishes its initial application structure here. The implementation uses JavaScript, React/Vite for the admin UI, Node.js/Express for the API and WhatsApp webhook, and PostgreSQL for durable application state and catalog data. The WhatsApp Cloud API is isolated behind webhook and messaging services; credentials are only read from environment variables.

The backend uses a persisted per-phone conversation state machine. Input normalization accepts menu numbers and common natural-language labels; database-backed catalog queries—not model-generated answers—determine available classes, subjects, units, courses, and resources. Resource matching is constrained to the user-selected learning context. External collection is opt-in and limited to administrator-approved sources; no paywall, login, copyright, or technical restriction is bypassed. Resource uploads are stored in an ignored local storage directory for development, with an interface boundary for production object storage.

## Main project structure

- `client/`: responsive React administration dashboard and reusable UI/API helpers.
- `server/index.js`, `server/app.js`: HTTP startup, Express middleware, routing, static production serving, and health endpoint.
- `server/db/`: PostgreSQL connection, ordered SQL migrations, and bootstrap administrator/catalog seed.
- `server/whatsapp/`: signature verification, inbound webhook parsing, conversation workflow, and Cloud API message/document delivery.
- `server/services/`: resource search, upload safety, audit logging, and domain services.
- `server/routes/`, `server/middleware/`: API endpoints, validation, administrator authentication, and access controls.
- `tests/`: isolated automated tests for conversational parsing and workflow behavior.
- `docker-compose.yml`, `Dockerfile`, `.env.example`: reproducible local services and deployment configuration examples. Secrets are never committed.

## Delivery stages

1. Establish secure project configuration, PostgreSQL schema, migration/seed commands, and health reporting.
2. Implement WhatsApp webhook verification, deduplicated message intake, persisted conversation state, navigation, input validation, and level-specific menus.
3. Implement authorized internal resource search, exact context matching, learner resource requests, protected document uploads, and WhatsApp delivery/retries.
4. Implement role-protected administrative APIs and a responsive dashboard for requests, catalog records, conversations, deliveries, and audit activity.
5. Add automated tests, operational documentation, and deployment-ready container configuration; verify checks, commit, and push to the existing `main` branch.

## Material constraints

A WhatsApp Business account, Cloud API access token, phone-number ID, webhook configuration, public HTTPS endpoint, and production PostgreSQL/object-storage credentials are external prerequisites. This code provides safe configuration placeholders, but cannot activate or verify those external services without their authorized values. The platform starts with a catalog and manually uploaded resources; external repositories must be explicitly approved and legally usable before retrieval is enabled.