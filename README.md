# Krikbuzz

A mobile-first cricket match centre. Day 1 includes account creation, login, role checks, an API connection indicator and an empty match view. No simulated scores are displayed yet.

## Run locally for ₹0

Tested on Windows with Node 26.15.0, npm 11.21.3 and Chrome. In PowerShell from the repository root, run `npm.cmd ci` on a fresh checkout, then `npm.cmd run local`. Open http://localhost:5173 and stop with Ctrl+C. The API uses port 4000. Restart the command after editing backend code.

The local launcher uses a single-node MongoDB replica set on loopback port 27171. It uses the cached Windows MongoDB 8.3.16 binary when available. Otherwise the library may download it. Set MONGOMS_SYSTEM_BINARY to use an installed compatible binary. Use one local instance and allow shutdown to finish before restarting. Data lives in ignored .cache/local-db. Keep this folder out of file sync where possible. Use disposable accounts only. Local signing keys rotate on restart and the UI keeps sessions in memory until refresh or sign-out.

## Configured development

Copy .env.example to .env in the root for `npm.cmd run dev`. Set MONGODB_URI to a dedicated database and JWT_SECRET to a random private value of at least 32 characters. WEB_ORIGIN is the exact browser origin. Keep PORT at 4000 for the default Vite proxy. Rebuild shared types after edits with `npm.cmd run build -w @krikbuzz/shared`. Never put secrets in VITE_ variables.

For a new admin on a configured database, supply ADMIN_EMAIL and ADMIN_PASSWORD privately and run `npm.cmd run admin -w api` after building. Clear these values afterward. Existing accounts cannot be promoted through this command. No public test credentials or deployment exist yet. Provision isolated evaluation accounts before submission.

## HTTP API

Send JSON. Errors include an error string.

| Method and path | Input | Success |
|---|---|---|
| GET /api/health | None | 200 `{"status":"ok"}` |
| POST /api/auth/signup | email, password, name | 201 token and user |
| POST /api/auth/login | email, password | 200 token and user |
| GET /api/auth/me | Authorization header with Bearer token | 200 user |

Users expose id, name, email and role. Passwords require at least eight characters and at most 72 UTF-8 bytes. Invalid fields return 400, invalid credentials 401, duplicate email 409 and throttled attempts 429.

## Verification

Run these separately with the local servers stopped.

- `npm.cmd run lint` checks the applications and shared package.
- `npm.cmd run build` compiles shared definitions, API and frontend in dependency order.
- `npm.cmd test` runs Vitest and Supertest with isolated MongoDB.
- `npm.cmd run smoke` after building launches local servers and Playwright with installed Chrome. It checks keyboard submission, signup, sign-out, login and signed-in page width at 360 and 1280 pixels.
- `npm.cmd run format` formats source files.

## Deployment plan

Install with npm ci including development dependencies and build from the root. Publish apps/web/dist as static files with VITE_API_URL set to the public HTTPS API origin during build. Run `npm start -w api` on a persistent Node service with private database and signing configuration. Verify health, CORS, authentication and proxy IP handling. Never deploy the local launcher.

Hosting, AI quota and continuous operation through 31 January 2027 remain unverified under the ₹0 constraint. The simulator, replay, predictions, leaderboard, chat, AI, scaling, PWA, voice, notifications and deployed load tests are pending.

## AI usage log

21 December 2026 — The user approved Day 1 and set a ₹0 budget. Codex designed the workspace and wrote the application, local launcher, tests and documentation to exercise authentication without cloud credentials. Verification included TypeScript and Vite builds, ESLint, four API tests, a local health request, a separate-process database restart and two Chrome widths. Browser testing exposed a signup-mode reset bug, fixed and retested. Rapid same-process database recreation with a changed port failed. Separate launches on the configured port retained a record. Production verification and a full accessibility audit remain pending.
