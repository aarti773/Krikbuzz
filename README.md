# Krikbuzz

**Individual developer:** Aarti ([@aarti773](https://github.com/aarti773))

## Overview

Krikbuzz is a mobile-first cricket match centre for simulated T20 cricket. Follow Mumbai Waves and Delhi Kites from the opening delivery through the chase, with live scores, player statistics and a ball-by-ball timeline.

## Features

Use the match navigation to switch between [Ball by ball](https://krikbuzz-arena.netlify.app/#live), Scorecard, Predictions, Leaderboard, Fan chat and Ask the Match. Each view has a shareable link. Switching views keeps the live feed and your sign-in session active.

- Follow the score, run rate, current over and chase requirements without signing in.
- Switch between light and dark mode from the header. The browser remembers your preference when local storage is available.
- Open Krikbuzz online once, then use the browser’s install option where supported. Offline, the last saved scorecard shows its update time and a warning until the feed reconnects.
- Switch between the latest 30 deliveries of the current innings and batting and bowling figures.
- Open **Scorecard** to review three highlights from a completed innings.
- Sign in to **Ask the Match** about the score, boundaries, extras or chase. **Top scorer** checks the current innings. Ask “Who is the top scorer for this match?” to compare both innings, including ties.
- In supported browsers, select **Voice input** and speak in English. Review or edit the transcript before pressing **Ask**. Typing remains available without microphone access.
- When push is configured, signed-in fans can enable wicket alerts for 30 minutes under **Fan account**. Alerts stay active on that browser after sign-out. Turn them off before leaving a shared device.
- Resume after a disconnect with automatic replay. The last known score stays visible while reconnecting.
- Read recent fan messages in the match centre. Signed-in fans can post when moderation is configured and available.
- Register and sign in with a keyboard-accessible password visibility toggle. Passwords are hidden by default.
- Pick a runs range for the next over. Each fan gets one pick, which closes on the first delivery, including a wide or no-ball.
- Review your picks and actual over totals in **My Predictions**. The live leaderboard awards 10 points for an exact range, 3 for a neighbouring range and 0 otherwise.
- Access protected routes with a 12-hour bearer token. The server checks roles and stores passwords as bcrypt hashes.

## Tech Stack

| Layer | Tools |
| --- | --- |
| Web | React, Vite, Tailwind CSS |
| API | Node.js, Express, ws, Zod, bcrypt, JWT |
| Data | MongoDB, Mongoose |
| Shared code | TypeScript, npm workspaces |
| Verification | ESLint, Vitest, Supertest, Playwright |

## Getting Started

With Node.js 26.x and npm installed, run these commands from the repository root in Windows PowerShell.

```powershell
npm.cmd ci
npm.cmd run local
```

Open [Krikbuzz](http://localhost:5173). The [API health check](http://localhost:4000/api/health) should return `{"status":"ok"}`. Stop both services with Ctrl+C.

Local mode requires no credentials. The first run may download MongoDB. See [Database setup](ARCHITECTURE.md#database-setup) for Atlas, local storage and troubleshooting.

### Test logins

After `npm.cmd ci`, run `npm.cmd run demo` from the repository root and open [localhost:5173](http://localhost:5173). Stop any existing local server first. The demo starts with a fresh temporary database and disables external AI and push services.

| Local role | Email | Demo password |
| --- | --- | --- |
| Fan | `fan@example.test` | `local-demo-fan` |
| Admin | `admin@example.test` | `local-demo-admin` |

Sign in as admin and open **Account → Match simulation → Run due delivery** to check the next scheduled delivery. The server advances play only when a ball is due. Fans cannot see the control or call `POST /api/matches/demo/simulate`. To verify both roles, open a second terminal in the repository root and run

```powershell
node tests/demo-roles.mjs
```

The check expects `401` when signed out, `403` as a fan and `200` as an admin. A successful request returns the next scheduled time and respects the existing delivery interval.

For the [hosted app](https://krikbuzz-arena.netlify.app/#account), create a separate fan account. Production admin access is private.

## Environment Variables

To use an existing database, copy `.env.example` to `.env` in the repository root, set `MONGODB_URI` and `JWT_SECRET`, then run `npm.cmd run dev`. Keep secrets out of Git and browser builds.

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | Private connection string for a dedicated database on a transaction-capable replica set |
| `JWT_SECRET` | Random signing secret of at least 32 characters |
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

| Status | Scope |
| --- | --- |
| Verified in production | Chrome reported no installability errors. The saved score and player tables survived an offline reload, and live updates reconnected. |
| Hosted voice test | Chrome transcribed synthetic speech into the editable question field with a test session. Physical microphone verification remains open. Typed questions reached the live API. |
| Verified in production | A live wicket notification reached Microsoft Edge after opt-in. |
| Verified in production | Dark mode persisted after a Chrome reload and the live feed reconnected. |
| Working locally | Match view, API health and role checks |
| Verified locally with Atlas | Fan registration, account persistence, sign-out and sign-in |
| Unit tested | T20 innings scoring, extras, strike rotation, bowled dismissals, player statistics and chase completion |
| Verified locally | Continuous simulator, persisted deliveries and backend restart recovery |
| Verified locally | Match snapshots, ordered delivery history and admin-only simulation |
| Verified locally | WebSocket delivery, ordered replay, browser reconnection, live scoreboard, player figures and timeline |
| Verified locally | Prediction submission, saved picks and over locking |
| Verified locally | Automatic prediction scoring, personal results and live match rankings |
| Verified locally | Fan chat persistence, broadcasts and rolling rate limits. Live Groq checks accepted a friendly message and blocked a targeted insult. |
| Commentary | Local tests cover all 14 outcomes. A production sample of 120 stored deliveries and four live events used pre-generated Groq commentary. |
| Verified locally | Ask the Match with live Groq answer selection, scorecard fallback and unsupported-question refusals |
| Verified locally | Live Groq selection of three scorecard-backed highlights for a simulated innings, with persistence verified after reconnecting to MongoDB |
| Verified in production | Public match centre, cross-origin API access, live WebSocket updates and ordered replay |
| Manually verified in production | Sign-in, predictions, fan chat and Ask the Match |
| Production load test | 50 clients received 950 expected delivery events with no gaps, duplicates or ordering errors. Five clients reconnected and caught up. |
| Production latency | In the latest [50-client test](ARCHITECTURE.md#production-delivery-timing), all 600 timed receipts arrived within 885 ms of the simulator timestamp and 363 ms of database confirmation. |
| Verified in production | [20-minute idle check](ARCHITECTURE.md#production-runtime) recorded 474 new deliveries, a maximum gap of 2.768 seconds and ordered replay on return. Long-term uptime and memory stability remain unverified. |
| Verified locally | Both demo accounts can sign in. The simulation endpoint returns 403 for the fan and 200 for the admin. |

## AI Usage Log

Krikbuzz is an individual project developed by Aarti using an AI-assisted development workflow. Codex was used to assist with architecture, implementation, debugging, testing and documentation.
