# Krikbuzz

**Individual developer** Aarti ([@aarti773](https://github.com/aarti773))

## Overview

Krikbuzz is a mobile-first match centre for a continuous simulated T20 contest between Mumbai Waves and Delhi Kites. Follow the chase ball by ball, predict the next over and ask questions grounded in the scorecard.

## Features

- **Live T20 match** ? The simulator loops through matches, storing each delivery with a sequence number. Track runs, wickets, legal overs, extras, run rate, chase targets and player figures.
- **Ball-by-ball feed** ? WebSockets deliver new balls and replay missed deliveries in order after a disconnect.
- **Fan and admin accounts** ? Sign up, sign in or delete your own account. The server restricts the simulation control to admins.
- **Predictions and leaderboard** ? Pick 0?5, 6?10 or 11+ runs once per over before it starts. Earn 10 points for an exact pick or 3 for an adjacent bucket. Review your results and live rank.
- **Fan chat** ? Follow the match conversation in real time. AI moderation screens messages for abuse. Each fan can send up to five messages per ten seconds.
- **Commentary and innings highlights** ? Each ball gets a line of commentary from a library of AI-generated descriptions without delaying play. At innings end, AI selects three highlights, with a scorecard fallback.
- **Ask the Match** ? Type or dictate a question. Answers use recorded match data and decline unsupported questions.
- **Offline scorecard** ? Install Krikbuzz as a web app and reopen the last saved score and player tables offline. Live updates resume after reconnection.
- **Wicket alerts** ? Opt into 30 minutes of push notifications on supported browsers.
- **Mobile and desktop** ? Switch between dedicated match views, use keyboard navigation and choose a light or dark theme.

## Tech Stack

| Layer | Tools |
| --- | --- |
| Web | React, Vite, Tailwind CSS |
| API | Node.js, Express, ws, Zod, bcrypt, JWT |
| Data | MongoDB, Mongoose, optional Redis pub/sub |
| Shared code | TypeScript, npm workspaces |
| Verification | ESLint, Vitest, Supertest, Playwright |

## Getting Started

### Try the live app

1. [Watch the match](https://krikbuzz-arena.netlify.app/#live) without signing in. Open **Scorecard** for batting and bowling figures.
2. [Create a fan account](https://krikbuzz-arena.netlify.app/#account) or use the shared fan login below. No local installation is required.
3. Open **Predictions**, **Fan chat** or **Ask the Match**. Try asking “Who is the top scorer for this match?”
4. With an admin login, open **Account → Match simulation → Run due delivery**. The action respects the simulator schedule. Public registration always creates a fan.

### Test logins

| Live role | Email | Demo password |
| --- | --- | --- |
| Fan | `fan@example.com` | `Krikbuzz1@2026` |

This account is shared. Use a personal test account for independent predictions or account deletion.

[Register a fan account](https://krikbuzz-arena.netlify.app/#account) to try predictions, chat and wicket alerts on the hosted match. Match simulation runs automatically. Manual simulation is restricted to admins.

For an isolated check of both roles, run `npm run demo` and use the local sign-ins below.

| Role | Local email | Local password |
| --- | --- | --- |
| Fan | `fan@example.test` | `local-demo-fan` |
| Admin | `admin@example.test` | `local-demo-admin` |

### Local setup

From the repository root with Node.js 26.x and npm, run

```powershell
npm.cmd ci
npm.cmd run demo
```

Open [localhost:5173](http://localhost:5173). The demo uses temporary MongoDB storage with external AI and push disabled. In a second terminal, run `node tests/demo-roles.mjs` to verify simulation access for guests (401), fans (403) and admins (200).

Stop with Ctrl+C. Use `npm.cmd run local` for persistent local development. The first run may download MongoDB. See [database setup](ARCHITECTURE.md#database-setup).

## Environment Variables

To use an existing database, copy `.env.example` to `.env` in the repository root, set `MONGODB_URI` and `JWT_SECRET`, then run `npm.cmd run dev`. Keep secrets out of Git and browser builds.

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | Private connection string for a dedicated database on a transaction-capable replica set |
| `JWT_SECRET` | Random signing secret of at least 32 characters |
| `REDIS_URL` | Optional private Redis connection for [cross-instance delivery](ARCHITECTURE.md#scaling-beyond-one-instance). Leave unset on a single instance. |
| `WEB_ORIGIN` | Allowed browser origin, default `http://localhost:5173` |
| `PORT` | API port, default `4000` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Optional, only for [admin provisioning](ARCHITECTURE.md#admin-provisioning) |
| `GROQ_API_KEY` | Server-only key for [chat moderation](ARCHITECTURE.md#fan-chat). Omit for read-only chat. |
| `AI_COMMENTARY` | Set to `true` with a Groq key to enable [cached outcome calls](ARCHITECTURE.md#delivery-commentary). Defaults to automatic wording. |
| `AI_ANSWERS` | Set to `true` with a Groq key to enable [answer selection](ARCHITECTURE.md#ask-the-match). Defaults to scorecard wording. |
| `AI_SUMMARIES` | Set to `true` with a Groq key for [innings highlight selection](ARCHITECTURE.md#innings-highlights). Defaults to scorecard highlights. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Optional server-side Web Push key pair. Only the public key is returned to signed-in browsers. |
| `VITE_API_URL` | Public API origin at web build time. Omit for the local proxy |

## API Reference

### WebSocket

Connect to `ws://localhost:4000/ws?matchId=demo&since=10` to receive deliveries after sequence 10, then live updates. Ball events include `type: "ball"`, an increasing integer `seq` and the delivery details. Omit `since` to start at the live edge. Use `since=0` for full ball replay. Chat events carry `type: "chat"` and `message` independently of the ball sequence.

### HTTP

Send JSON request bodies. Authenticated requests use `Authorization: Bearer <token>`.

| Method | Path | Input | Success |
| --- | --- | --- | --- |
| GET | `/api/health` | None | 200 · `{"status":"ok"}` |
| POST | `/api/auth/signup` | `email`, `password`, `name` | 201 · `{token, user}` |
| POST | `/api/auth/login` | `email`, `password` | 200 · `{token, user}` |
| GET | `/api/auth/me` | Bearer token | 200 · `{user}` |
| GET | `/api/matches` | None | 200 · `{matches}` with scores, player statistics and `lastSeq` |
| GET | `/api/matches/:id/balls` | Optional `?since=seq` | 200 · `{balls}` in ascending sequence order |
| DELETE | `/api/auth/me` | Bearer token and current `password` | 204 · Removes the signed-in account and its predictions, messages and alerts |
| POST | `/api/matches/:id/simulate` | Admin bearer token | 200 · `{matchId, nextAt}` |
| POST | `/api/matches/:id/predictions` | Bearer token, `innings`, `over`, `bucket`, optional `cycle` | 201 · `{prediction}` |
| GET | `/api/matches/:id/predictions` | Bearer token | 200 · `{cycle, predictions}` for the signed-in fan |
| GET | `/api/matches/:id/leaderboard` | None | 200 · `{cycle, leaderboard}` with ranks and points across both innings |
| GET | `/api/matches/:id/summary/:cycle/:innings` | None | 200 · `{seq, source, highlights}` for a completed innings, otherwise 404 |
| GET | `/api/matches/:id/chat` | None | 200 · `{messages, enabled}` with the latest 50 messages |
| GET | `/api/alerts` | Bearer token | 200 · `{publicKey}`, null when disabled |
| POST | `/api/alerts` | Bearer token, browser push subscription | 200 · `{expires}` |
| DELETE | `/api/alerts` | Bearer token, `{endpoint}` | 204 |
| POST | `/api/matches/:id/ask` | Bearer token, `question` (1–180 characters) | 200 · `{answer, source, cycle, innings, seq}`. Limited to 10 questions per fan per minute. |
| POST | `/api/matches/:id/chat` | Bearer token, `text` (1–280 characters) | 201 · `{message}` |

Chat permits five valid submission attempts per fan in ten seconds. Blocked content returns 422, excess requests return 429 and unavailable moderation returns 503.

Prediction overs are numbered 1–20. Choose `0-5`, `6-10` or `11+`. Invalid input returns 400. Duplicate, late and out-of-window picks return 409.

For the demo match, use `/api/matches/demo/balls?since=10` to fetch deliveries after sequence 10. Omitting `since` requests the entire history. Invalid cursors return 400 and unknown matches return 404. The admin endpoint advances the simulator only when a delivery is due. Fans receive 403.

A user contains `id`, `email`, `name` and `role`. Signup assigns the fan role. Passwords require at least eight characters and at most 72 UTF-8 bytes. Common errors include invalid input (400), failed authentication (401), duplicate email (409) and throttling (429).

## Testing

Stop the local servers first. Run the build before the browser checks, which require installed Google Chrome.

| Command | Coverage |
| --- | --- |
| `npm.cmd run lint` | Application and shared code |
| `node tests/live-check.mjs` | Public site, API health, CORS, replay, commentary and feed progression |
| `npm.cmd run build` | TypeScript compilation and production web bundle |
| `npm.cmd test` | Scoring, persistence, authentication, match APIs, replay across storage formats and a local 50-client WebSocket check |
| `npm.cmd run smoke` | Chrome account flows, scorecards and reconnect recovery at 360 px and 1280 px, plus desktop chase and cycle transitions |
| `npm.cmd run load:local` | 60 local WebSocket clients over 25 deliveries, including forced reconnects, replay and heartbeat checks. See [local measurements](ARCHITECTURE.md#local-websocket-load-test). |

Run `node tests/production-load.mjs` only for a planned [50-client production check](ARCHITECTURE.md#production-websocket-load-test). It opens real connections to the hosted match.

## Deployment

Krikbuzz separates static delivery from live match processing. The browser loads the app from Netlify and connects directly to the API over HTTPS and to `/ws` over WSS. Only the API connects to MongoDB Atlas.

| Component | Deployment configuration |
| --- | --- |
| Netlify frontend | Import the repository root. `netlify.toml` selects Node.js 26, builds the shared package and web app, and publishes `apps/web/dist`. Set only `VITE_API_URL` to the HTTPS API origin. Rebuild when it changes. |
| Node.js API | Run the root Dockerfile with one persistent instance. Route HTTPS and WebSocket upgrades to port 4000. Set `WEB_ORIGIN` to the exact production Netlify origin. Use origins without trailing slashes. |
| MongoDB Atlas | Scope the API database user to `readWrite` on `krikbuzz`. Keep `MONGODB_URI`, `JWT_SECRET` and provider keys in the backend environment. |

**Live deployment.** [Open Krikbuzz on Netlify](https://krikbuzz-arena.netlify.app/) or check [Deplexo API health](https://krikbuzz-api.de.deplexo.com/api/health). A signed-out Chrome session loaded the scorecard and received consecutive deliveries over WSS.

## Feature Status

| Availability | Scope |
| --- | --- |
| Live | Continuous demo, scorecard, ordered replay, predictions, leaderboard, moderated chat, match questions and admin simulation |
| Browser-dependent | Offline scorecard, speech recognition and wicket alerts |
| AI coverage | Reviewed, pre-generated Groq commentary covers all 14 outcomes. Runtime calls are cached. Answers and highlights fall back to scorecard data. |
| Live | Password-confirmed self-service deletion under **Account** |
| Integration tested | Two WebSocket hubs with Redis-compatible pub/sub. The hosted API runs one instance. |

See [production measurements](ARCHITECTURE.md#production-delivery-timing) and [runtime limits](ARCHITECTURE.md#production-runtime) for the 50-client and unattended simulator checks.

## AI Usage Log

Krikbuzz is an individual project developed by Aarti using an AI-assisted development workflow. Codex was used to assist with architecture, implementation, debugging, testing and documentation.
