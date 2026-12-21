# Krikbuzz architecture

## Day 1

```mermaid
flowchart LR
  Browser[React and Tailwind] -->|HTTP via Vite in development| API[Express]
  API --> Auth[Zod, bcrypt and JWT]
  Auth --> DB[(MongoDB via Mongoose)]
  Shared[Shared TypeScript contracts] --> Browser
  Shared --> API
```

npm workspaces share validation definitions and session types. apps/api/src/app.ts builds an Express app without binding a port. server.ts validates configuration and waits for database indexes before listening. local.mjs supplies a development database and random signing key. Tests use temporary replica sets.

Users have a unique normalized email, display name, hidden bcrypt hash, role and timestamps. The unique index handles simultaneous signups. The Match model uses a string primary key with cycle, innings, lastSeq, totalRuns, legalBalls, wickets and status. It is an initial schema without a running simulator.

Public signup rejects unexpected properties and always assigns fan. Password hashing uses cost 12. Authenticated requests verify issuer, HS256 signature, expiry and subject, then load the current role from MongoDB. The admin guard is tested on a test-only route. The simulation endpoint is pending. Signing out clears browser memory. Issued tokens remain valid for up to 12 hours unless the signing key changes or the account is removed.

Helmet, configured CORS, bounded JSON bodies and shared per-IP throttling protect the initial API. The limiter is process-local. Configure proxy trust for the chosen host and a shared counter before scaling. Logs exclude bodies and credentials.

## Planned match design

- Persist each demo delivery and the score update in one transaction. Use a unique index on matchId and seq, a conditional version update and a single producer. Never reset seq. Count legal balls separately from delivery events.
- Serve GET /api/matches and GET /api/matches/:id/balls?since=seq. Register /ws?matchId=id&since=seq clients before reading the high-water mark. Replay strictly newer persisted rows in ascending pages, then drain buffered events with deduplication. Recover gaps from storage. Bound queues and use heartbeats and reconnect jitter.
- Serialize prediction writes against an over guard. Lock on the first event including extras. Uniquely index match, cycle, innings, over and fan. Settle once with 10, 3 or 0 points and scope leaderboard totals by cycle.
- Persist accepted chat with a match and time index. Apply a rolling five per ten seconds limit. Reject AI-blocked abuse with 422 and moderation outages with 503.
- Queue commentary after committing each ball. Label fallback text. Compute statistics in code and constrain generated answers to verified facts. Refuse unsupported questions. No AI provider is connected.
- Later use Redis pub/sub for fan-out and a fenced producer lease across instances. Replay from MongoDB after Redis loss. At 100,000 fans socket memory, outbound bandwidth and reconnect reads are likely early bottlenecks. A 500-byte event every 2.5 seconds would average 20 MB/s before overhead. This is an estimate, not a measured capacity.
