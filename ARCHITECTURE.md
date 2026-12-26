# Krikbuzz architecture

## Application structure

```mermaid
flowchart LR
  Netlify -->|Static assets| Browser[React and Tailwind]
  Browser <-->|HTTPS and WSS| API[Express and WebSocket hub on Deplexo]
  Simulator[T20 simulator] -->|Committed deliveries| API
  Simulator --> DB
  API -->|Moderation and match text| Groq
  API -->|Wicket alerts| Push[Browser push services]
  API --> Auth[Zod, bcrypt and JWT]
  Auth --> DB[(MongoDB Atlas)]
  API --> DB
  Shared[Shared TypeScript contracts] --> Browser
  Shared --> API
```

npm workspaces share validation definitions and session types. apps/api/src/app.ts builds an Express app without binding a port. server.ts validates configuration and waits for database indexes before listening. local.mjs supplies a development database and random signing key. Tests use temporary replica sets.

Users have a unique normalized email, display name, hidden bcrypt hash, role and timestamps. The unique index handles simultaneous signups. The Match model uses a string primary key with cycle, innings, lastSeq, totalRuns, legalBalls, wickets and status.

Public signup rejects unexpected properties and always assigns fan. Password hashing uses cost 12. Authenticated requests verify issuer, HS256 signature, expiry and subject, then load the current role from MongoDB. The simulation endpoint requires an admin and uses the same deadline and transaction as the automatic simulator. Signing out clears browser memory. Issued tokens remain valid for up to 12 hours unless the signing key changes or the account is removed.

Helmet, configured CORS, bounded JSON bodies and shared per-IP throttling protect the initial API. The limiter is process-local. Configure proxy trust for the chosen host and a shared counter before scaling. Logs exclude bodies and credentials.

### Account removal

`DELETE /api/auth/me` accepts only the current password. The server takes the account ID from the authenticated session, checks bcrypt and limits requests to five per minute per account. A MongoDB transaction removes the account, predictions, messages and push subscriptions. Concurrent writes to these collections update the same user document inside their transactions, so a deletion cannot leave a pending write attached to a removed user. Authentication reloads the account on each request, invalidating old tokens after deletion. Previously delivered chat messages can remain in open tabs until reload.

## Database setup

The local launcher lets contributors start Krikbuzz without sharing Atlas credentials, changing network access or consuming a shared cluster's storage. A single-node replica set supports the multi-document transactions used for scoring. A local single node cannot demonstrate production failover.

### Local development

Run `npm.cmd run local` from the root. The launcher sets its own database URI and generates a new signing key on each start. Accounts persist in the ignored `.cache/local-db` directory. Refreshing the page clears the browser session. Use disposable accounts and keep database files out of OneDrive sync where possible.

The launcher uses a cached MongoDB 8.3.16 binary on Windows when available. Set `MONGOMS_SYSTEM_BINARY` to a compatible executable in the shell to avoid a download. API and browser tests start separate temporary replica sets and do not use the configured Atlas database.

### Atlas development

The development API connected to Atlas with a database user scoped to `readWrite` on `krikbuzz`. A direct query confirmed that a newly registered fan persisted in Atlas. The fan signed out and back in during the same API session. Login after an API restart remains unverified.

1. Use a dedicated Krikbuzz database on a free Atlas cluster. Restrict the database user to that database and allow only the necessary network addresses.
2. Copy `.env.example` to the root `.env`. Set `MONGODB_URI` with the database name and a private `JWT_SECRET`. Keep the default API port for Vite.
3. Run `npm.cmd run dev`. Verify the health response, register a disposable fan and confirm login after restarting the API.

### Troubleshooting

- Keep ports 5173, 4000 and 27171 available. Run one local launcher and allow shutdown to finish before restarting. Rapidly recreating the replica set in one process changed its port and failed. Separate launches on port 27171 retained a test record.
- If the frontend reports an offline API, check the health endpoint directly. For Atlas startup errors, check the database name, network permissions and user privileges without printing the URI.
- Restart local mode after backend edits. In configured development, rebuild changed shared definitions with `npm.cmd run build -w @krikbuzz/shared`.

## Admin provisioning

For a configured database, build the workspace and supply `ADMIN_EMAIL` and `ADMIN_PASSWORD` privately for `npm.cmd run admin -w api`. Remove the credentials from the environment afterward. The command creates a new account and cannot promote an existing fan.

The local evaluation launcher creates two accounts in a temporary replica set, generates a session signing key and binds the API to loopback. Vite routes demo requests through the local proxy. The launcher overrides the configured database URI and disables Groq and Web Push. Never provision the documented demo passwords on Atlas.

## Production WebSocket load test

On 25 December 2026, `node tests/production-load.mjs` connected 50 clients from one machine to the Deplexo demo feed using the Netlify origin. All clients started from cursor 2416. Across sequences 2417–2435, all 950 expected events arrived without gaps, duplicates, ordering errors or socket errors. Five clients disconnected after the first live window. All five replayed through sequence 2429 within 1,053 ms of starting reconnection.

Across 55 WebSocket ping/pong samples, median round-trip time was 202 ms and p95 was 240 ms. Over 12 live deliveries outside the reconnect window, the median difference between first and last receipt was 62 ms and the maximum was 73 ms. Neither measure captures database commit-to-screen latency. This short test did not measure container memory or long-term uptime.

## Wicket notifications

Generate a stable VAPID pair with the web-push library and configure both values on the API host. Keep the private key out of browser builds. The API uses the public frontend origin as the VAPID subject. The browser requests permission after an explicit opt-in and registers a device subscription. MongoDB expires subscriptions after 30 minutes and the sender checks the deadline independently of TTL cleanup.

After a wicket transaction commits, a background task sends the dismissal and score through the browser push service with a 30-second delivery lifetime. Requests run four at a time per wicket. The sender removes expired endpoints on HTTP 404 or 410. Delivery is best effort. The service worker shows the notification and opens or focuses the match when clicked. A simulated push event verifies local display only.

## Offline scorecard

The web build fingerprints the static shell and writes a service worker with an explicit asset list. Navigation requests prefer the network. Static assets are served from the versioned cache. API requests bypass the worker. Each accepted snapshot or delivery replaces one public scorecard in local storage, including up to 30 recent deliveries. Authentication, personal predictions and chat are excluded. After a network outage the app fetches a fresh snapshot and subscribes from its sequence. Browser storage restrictions or eviction can prevent offline access.

## Production runtime

The GitHub Actions live check is configured for minutes 17 and 47 of each hour in December and January. Scheduled probes stop at 00:00 UTC on 1 February 2027. The manual check outside GitHub Actions also fetches the frontend shell and script. Automated checks cover API health, CORS, ordered replay and two more deliveries with commentary. Review failures in Actions. Scheduled checks can be delayed and cannot guarantee uptime. No account credentials are required.

On 25 December 2026, with the developer’s match tabs closed, the probe made no requests for 1,200 seconds. Revision `07eed2e` advanced from sequence 9558 to 10032. All 474 intervals between consecutive stored timestamps were at most 2.768 seconds (median 2.500 seconds). CORS checks passed. On return, the socket replayed two balls in order and received two more. Deplexo reported 64.3 MiB of 128 MiB in use before the test and 62.7 MiB (49.0%) afterward. These readings do not capture peak usage or establish long-term stability. The probe cannot exclude other visitors.

Build the API with `docker build -t krikbuzz-api .` from the repository root. The build context includes only manifests, compiler configuration and backend/shared source. Inject `MONGODB_URI`, a production-only `JWT_SECRET` and `WEB_ORIGIN` at runtime. Expose the HTTP port specified by `PORT` (default 4000) through HTTPS with WebSocket upgrades on /ws. Set the health path to /api/health. Keep server secrets out of the frontend project.

For an isolated hosting trial, use a separate database with a scoped user and keep AI disabled until connectivity is confirmed. Avoid a local simulator writing to the trial database. With all viewers closed, run `node tests/deployment.mjs https://api.example.org https://web.example.org 1200` using the actual origins. The probe compares sequence progress across a 20-minute quiet interval and checks CORS, ordered replay and subsequent WebSocket traffic. Check delivery timestamps for gaps, review host logs and test 50 concurrent clients separately. The probe alone cannot rule out other viewers or producers.

Reserve the Netlify production hostname before setting the API's `WEB_ORIGIN`. Set the matching HTTPS API origin in Netlify as `VITE_API_URL`. The build checks the origin before Vite embeds it. Netlify preview domains are separate origins and cannot use production credentials through the configured browser policy. CORS is a browser policy. Protected API routes still require authentication.

[Netlify Free](https://www.netlify.com/pricing/) caps monthly usage at 300 credits. Production deploys consume 15 credits each, and requests and bandwidth also count. Monitor team usage because reaching the cap can pause sites. [Deplexo Free](https://deplexo.com/free-hosting) advertises no idle sleep, 128 MB RAM, 250 MB disk and 100 monthly build minutes. Verify Linux image acceptance, bcrypt, Atlas connectivity, ingress headers, WSS upgrades and memory under sustained load before selecting it. Atlas Free limits are shared across the cluster, including 500 connections, 100 operations per second and 10 GB each way per rolling seven days.

### Local production build check

Build from the repository root with `VITE_API_URL=http://127.0.0.1:14001 npm run build` in a POSIX shell, or set `$env:VITE_API_URL='http://127.0.0.1:14001'` for the build in a temporary PowerShell session. Run `node tests/production-local.mjs` with Chrome installed. This test uses a temporary replica set and disables external AI requests.

On Windows with Node.js 26.15.0 the API advanced from sequence 1 to 5 over 12 seconds without viewers. The test checked CORS preflight, rejected an untrusted WebSocket origin, verified replay and opened the static app in Chrome on a separate origin. All 50 sockets received at least six deliveries over 16 seconds. API peak resident memory was 106.3 MiB. This short sample excludes Linux container overhead, external AI calls and sustained authentication traffic. It does not establish capacity on Deplexo.

## T20 scoring

`packages/shared/src/scoring.ts` applies one outcome to a copy of the innings and returns the new state and a delivery record. Player indices refer to positions in each team lineup. Five bowlers rotate by over. The browser maps bowling indices 0–4 to the last five players of the fielding team. Team and player names are fictional.

The browser loads up to 30 recent deliveries through the snapshot sequence and excludes earlier innings. It applies subsequent WebSocket deliveries with the shared scoring engine, checking runs, wickets and legal balls against each persisted result. A mismatch triggers a fresh snapshot. Only the backend writes scores.

Overs and run rate use legal balls. Wides and no-balls add a penalty without advancing the over. Only completed bat runs affect strike within the over. A free hit persists through illegal deliveries. The innings ends at 120 legal balls, ten wickets or the chase target.

The initial model supports ordinary bat runs, single wides, no-balls with bat runs and bowled dismissals. Byes, leg byes, multi-run wides and other dismissals are outside this simulation subset.

## Simulator and persistence

The API starts the demo loop after database initialization. No browser connection is required. Each tick samples a weighted outcome and schedules the next attempt after the transaction settles. The target interval is 2.5 seconds between starts. Failed attempts retry after 500 ms. A standalone MongoDB server cannot run these transactions.

The match document holds the scorecard, lastSeq and nextAt. Writers check the deadline inside a transaction, update the match only at the expected sequence and insert a ball under a unique (matchId, seq) index. A conflict rolls back both writes. Retries check the deadline again using the original attempt time. This protects concurrent writes locally. Distributed leader election and clock coordination remain pending.

An innings-ending ball stores its final scorecard. The next delivery starts the chase with a target of the first total plus one, or starts a new cycle after the chase. Sequence numbers continue across cycles. On restart the process resumes from the last commit without inventing deliveries for downtime. Monitor storage growth before hosting because delivery history has no expiry.

## Match API

GET /api/matches returns a matches array. Each snapshot includes the committed lastSeq, current scorecard and first innings when chasing. GET /api/matches/:id/balls captures lastSeq once and reads the interval (since, lastSeq] in indexed pages of 128. The server streams one JSON response with backpressure. A gap aborts the response to prevent silent data loss. Clients should resume from their last processed sequence because full history grows across cycles.

## Delivery storage

New deliveries keep searchable match, sequence, cycle, innings, over, time and settlement fields in MongoDB. The v1 payload stores the remaining values in a fixed order defined in `deliveryStorage.ts`. Change the version for incompatible layouts. HTTP history and WebSocket delivery share the decoder. Existing records retain their original format and require no migration.

A deterministic 176-delivery sample including final scorecards measured 59,210 bytes in the original BSON format and 30,200 bytes in v1. At 2.5 seconds per delivery, 39 uninterrupted days would produce 1,347,840 records, roughly 231 MB at the sample average. This estimate excludes indexes, commentary, fan data and existing records. Monitor actual usage against [Atlas Free limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/). Never expire history needed for replay.

## WebSocket delivery and recovery

The browser reads the demo snapshot and subscribes with its lastSeq. The server registers each socket before reading the latest committed sequence. The simulator and admin route publish directly to the in-process hub after MongoDB acknowledges the transaction. Direct messages include committedAt for timing. An indexed read every two seconds while fans are connected recovers missed events through the same cursor checks. Replay uses persisted fields and omits committedAt.

Before direct publication, a production run from cursor 9079 through 9098 delivered all 950 expected events to 50 clients. Across two six-ball live windows, 102 of 600 receipts took at least one second from createdAt (median 869 ms, p95 1,387 ms, maximum 1,407 ms). This includes transaction time and possible clock skew. Run `node tests/production-load.mjs` after deploying to compare tick-to-receipt and commit-to-receipt times. Neither includes browser rendering.

Each socket tracks its cursor and highest known sequence. A single replay reader uses the same ordered pages as HTTP. New commits extend its target during replay. A subscriber receives the next live ball directly only when caught up. The browser ignores duplicates and reconnects after a gap using its last processed sequence. Retry delays increase with jitter up to 15 seconds. A page refresh starts from a fresh snapshot.

The hub pings every 15 seconds and terminates sockets that miss a heartbeat or exceed 512 KiB of queued output. Reconnection recovers from persisted deliveries. Invalid subscriptions close with code 1008. The initial feed is read-only and scoped to demo.

The local 50-client test measures one tick from before the database transaction to receipt by each client on the same machine. Use `npm.cmd test -w api -- tests/realtime.test.ts --reporter=verbose --silent=false` after building to inspect latency. Sustained production load, slow links and hosting timeouts require separate verification.

## Production delivery timing

On 26 December the deployed 50-client test received all 850 expected events across sequences 36026–36042 in order. Five clients recovered in 1,035 ms. Of 600 timed live receipts, 599 carried a commit timestamp, with 908 ms maximum raw commit-to-receipt time. Raw tick-to-receipt times ranged from 1,165 to 1,506 ms. The test machine and server clocks were not verified to be synchronized, so this run cannot establish sub-second tick latency.

The load script now samples the API's millisecond clock before and after the run. Each response bounds client clock offset between request start minus server time and response receipt minus server time. The script intersects those intervals and reports bounds alongside raw measurements. Missing or inconsistent samples yield no bounds. The health response body remains unchanged.

After the settlement changes on 25 December 2026, 50 clients received all 900 expected events across sequences 10621–10638 without gaps, duplicates, ordering errors or socket errors. Five clients caught up in 1,077 ms. Across 600 live receipts, simulator-to-client time was 690 ms median, 836 ms p95 and 885 ms maximum. From database confirmation, p95 was 185 ms and the maximum was 363 ms. The test ran from one machine and excludes rendering. These results describe the sampled windows only.

On 25 December 2026, the 50-client test against Deplexo revision `07eed2e` received all 900 expected events from sequences 9356–9373 in order, without duplicates or socket errors. Five returning clients recovered in 1,048 ms. Across 12 live deliveries to 50 clients, all 600 receipts carried a commit timestamp. Time from database confirmation to client receipt was 331 ms at p95 and 838 ms maximum. From the simulator timestamp, the median was 737 ms, p95 was 1,411 ms and the maximum was 1,918 ms. Of 600 receipts, 100 took at least one second by this measure. Both measurements depend on clock alignment and exclude rendering.

## Local WebSocket load test

`npm.cmd run load:local` builds the shared package and API, then runs the simulator and WebSocket hub against an isolated MongoDB replica set. The server and clients share one Node.js process on loopback. Fifty clients stay connected throughout. Ten more disconnect after sequence 6 and rejoin after sequence 10.

On 22 December 2026, the 60.678-second run delivered all 1,500 expected messages in sequence with zero gaps, duplicates or errors. All ten returning clients recovered their four missed deliveries within 62 ms of starting reconnection. Each client received at least two heartbeat pings and the hub released all peers after disconnect.

For 1,460 live messages, latency from the simulator's delivery timestamp through persistence to client receipt was 132 ms median, 199 ms p95, 206 ms p99 and 206 ms maximum. The 40 replayed messages were excluded from live latency. Internet latency, hosting limits and production capacity require a separate deployed test.

## Prediction consistency

The next eligible over is one greater than the last persisted delivery's over, or 1 before play starts. Using the delivery instead of the legal ball count closes the window on a wide or no-ball. No further picks are accepted once an innings ends. The browser includes the optional cycle to reject stale submissions.

The transaction increments predictionRevision on the same match document the simulator updates. If a delivery wins the write race, MongoDB retries the transaction and the API checks eligibility again. A unique index on matchId, cycle, innings, over and userId prevents duplicate picks. This trades contention on the match document for a clear lock boundary. The authenticated read endpoint returns only the caller's current-cycle picks.

## Scoring and live rankings

The closing delivery, match update and prediction results share one MongoDB transaction. The match tracks currentOverRuns including extras and resets it when the over or innings ends. A bulk write settles pending picks across all three buckets. Recovery and older snapshots without a running total use indexed delivery history. An innings ending mid-over settles the partial over and voids picks for unstarted overs. Startup checks pending picks in the current cycle for previously completed overs.

The public leaderboard sums scored picks per user across both innings. It awards 10 points for the correct range, 3 for an adjacent range and 0 otherwise. Equal totals share a rank with stable ordering by user ID. Repeated settlement cannot increment a separate counter. Each new cycle starts with empty standings.

The browser uses over and innings completion events in the existing WebSocket feed to refresh the public leaderboard and authenticated prediction history over HTTP. Reconnection also refreshes results. This avoids broadcasting private picks. At higher traffic, simultaneous reads at over boundaries could require caching the public aggregation per completed over.

## Innings highlights

The closing delivery holds the final scorecard. The recap endpoint uses that snapshot to calculate the result or target, batting leaders and boundary or bowling figures. It works across match resets without scanning the full delivery history.

With `AI_SUMMARIES=true`, the simulator starts one background request after the closing transaction commits. Groq selects one verified line from each of three groups. The API stores the selection on the closing delivery only if all three lines match their groups exactly. The scorecard supplies the fallback during generation, after a timeout or on a shared model cooldown. The browser rechecks a fallback once after eight seconds. Replay excludes the stored highlights.

## Ask the Match

Voice input uses browser speech recognition with the English (India) locale. The browser may process speech using an external service. Krikbuzz receives a transcript and sends text to the API only on submission. Leaving the tab or hiding the page cancels listening. Typed questions follow the same validation path.

Each authenticated question reads a single match snapshot. Supported phrases map to scorecard calculations. For example, required run rate uses six times the remaining runs divided by remaining legal balls. The API declines unsupported questions, including predictions and requests for a target before the chase. Responses identify the snapshot so fans can distinguish a past answer from a moving score.

By default the server returns the first verified answer. With `AI_ANSWERS=true`, Groq receives only candidate answers derived from the simulated match. User text and account data stay on the server. The model selects wording from those candidates. Only an exact match can be labelled `ai-selected`. A busy worker, provider failure, five-second timeout or unexpected wording returns the `scorecard` answer. Unsupported requests return `unavailable` without a provider call. Selection shares the commentary model quota and admits one request at a time with at least seven seconds between starts per process.

If Groq returns HTTP 429, commentary and answer selection pause requests to their shared model for the provider's Retry-After interval, or one minute if unavailable. Both continue serving local results. This cooldown is process-local and resets on restart. Chat moderation uses a separate model.

## Delivery commentary

At 2.5 seconds per ball, a request per delivery would consume 34,560 requests a day. Compare the account's actual allowance with [Groq rate limits](https://console.groq.com/docs/rate-limits) before deployment.

After a commit, an optional worker sends only the outcome label to GPT-OSS 20B. It allows one request at a time, a six-second timeout, one retry after seven seconds and up to 30 attempts per process lifetime. A restart resets both the cache and the counter. This is not an account-wide quota guarantee.

History and live balls expose `commentary.text` and `commentary.source`. With commentary enabled, validated runtime wording is cached by outcome (`ai-cache`). On a cache miss, the sequence selects a reviewed Groq GPT-OSS 120B line generated in advance for the scored outcome (`ai-bundle`). The bundle covers all 14 outcomes, including six no-ball variants. Disabled commentary uses basic labels (`automatic`). The browser adds free hits, no-ball totals and chase context. A cache change can alter wording on replay. The service does not generate a fresh model response for each delivery.

## Fan chat

To enable posting locally, create a free [Groq API key](https://console.groq.com/keys), set GROQ_API_KEY in the ignored root .env file and restart the API. Never use a VITE_ prefix. Local mode supplies its own database and JWT configuration. Without a key, history stays available and posting is disabled.

MongoDB atomically prunes timestamps older than the rolling ten-second window and reserves one of five slots on the authenticated user document. Valid attempts consume a slot before moderation, including blocked messages and outages. The API filters obvious abuse and markup, then sends the message text to Groq's GPT OSS Safeguard 20B with a classification policy. Only a complete ALLOW result can be saved. Timeouts, unexpected output and provider errors fail closed. Automated tests use simulated responses and consume no external quota.

Messages are indexed by matchId, createdAt and _id. After persistence, the process broadcasts the public fields to demo sockets. The browser renders text through React, merges by message ID and reloads the latest 50 on reconnect. History spans cycles. The optional Redis relay forwards accepted messages to other hubs.

## Scaling beyond one instance

The hosted service runs one API process. For two instances, use the same MongoDB replica set, signing key, web origin and private Redis service, with distinct ports on a shared machine. Set `REDIS_URL` on each process. Use TLS for remote Redis. The API imports the Redis client only when configured. The local and demo launchers bypass the relay.

Each hub serves its own clients immediately and publishes committed delivery sequences and public chat messages on `krikbuzz:demo:v1`. A per-process ID suppresses echoes. The receiving hub reads each delivery once from MongoDB and reuses normal cursor and replay checks. The simulator's deadline and conditional match update resolve racing ticks. Both instances can attempt a tick, so a producer lease would reduce contention. If Redis disconnects, polling recovers balls and chat history is available on reload. Authentication and question throttles remain process-local.

Set `TEST_REDIS_URL` to an isolated Redis server and run `npm test` after building. The integration test uses two HTTP servers with separate hubs, event emitters and Redis connections in one process. It checks delivery propagation, reverse-direction chat and echo suppression. The local run used Memurai on Windows. The push workflow provisions a Redis service for this test. We have not benchmarked two production replicas.

At 100,000 fans, a 500-byte event every 2.5 seconds would average 20 MB/s before overhead. Socket memory, outbound bandwidth and reconnect reads are likely early bottlenecks.
