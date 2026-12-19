# WHERE IS MY BUS? — Architecture, API Specification & Android Companion Guide

## 1. System Architecture
- **Web & Android-ready PWA**: React 19 + TypeScript + Tailwind CSS v4 + `@vis.gl/react-google-maps` + `vite-plugin-pwa` (offline shell + offline QR ticket vault in `localStorage`).
- **Real-Time API & WebSocket Engine (`server.ts`)**: Express + `ws` on the same HTTP server (port `3000`). Broadcasts live GPS position deltas, disruptions, notifications, and audit logs.
- **Database & Auth**: Firebase Firestore (rules enforced in `/firestore.rules`, schema IR in `/firebase-blueprint.json`) + Google Sign-In.
- **AI Assistant**: Server-side `@google/genai` (`ai.interactions.create`, `gemini-helium`) with tool calling grounded in authorized Mysuru transit data (English, Kannada, Hindi).
- **Truthfulness Principle**: Demo sample vehicles are always tagged `DEMO_SAMPLE`. Real driver-phone GPS updates ingested via `POST /api/driver/gps` are tagged `DRIVER_DEVICE_GPS` and are never overwritten by demo movement ticks.

## 2. REST API Endpoints
- `GET /api/snapshot` — Full public transit snapshot (operators, stops, routes, buses, disruptions, reviews, complaints, notifications, audit logs).
- `GET /api/stops/:stopId/arrivals` — Live ETA estimates with confidence (`high` / `medium` / `low` / `unavailable`).
- `GET /api/buses/:busId` — Detailed bus telemetry, occupancy breakdown (`measured` / `estimated` / `unavailable`), and upcoming stop timeline.
- `GET /api/journeys/plan?from=&to=` — Direct and 1-transfer connecting journeys with walking links and fares.
- `POST /api/fare/calculate` — Operator-approved distance-based fare estimate.
- `GET /api/wallet?userId=` — Balance and transaction ledger.
- `POST /api/wallet/topup` — Idempotent demo top-up verified with HMAC webhook signature.
- `POST /api/payments/webhook` — Server-side HMAC-verified payment webhook endpoint.
- `GET /api/tickets?userId=` — Booking history (`scope=conductor` lists active tickets for validation desk).
- `POST /api/tickets/book` — Idempotent wallet debit and HMAC-signed QR ticket issuance.
- `POST /api/tickets/:ticketId/cancel` — Pre-validation cancellation and 90% refund.
- `POST /api/conductor/validate` — Anti-replay QR validation checking HMAC signature, expiry, and nonce uniqueness.
- `POST /api/conductor/occupancy` — Boarding/alighting counters and optional APC sensor readings.
- `POST /api/driver/trip` — Start/end trip, status changes, and emergency SOS alerts.
- `POST /api/driver/gps` — Consent-gated driver device GPS ingestion.
- `POST /api/operator/disruptions` / `PATCH /api/operator/disruptions/:id` — Real-time disruption advisories.
- `PATCH /api/admin/operators/:id` / `PATCH /api/admin/routes/:id` / `PATCH /api/admin/complaints/:id` — Admin governance actions.
- `POST /api/community/complaints` / `POST /api/community/reviews` — Passenger issue reporting and reviews.
- `POST /api/assistant` — Server-side trilingual Gemini assistant grounded in backend tools.

## 3. WebSocket Events (`/ws`)
- Server -> Client: `snapshot`, `buses:update`, `disruption:created`, `disruption:updated`, `notification:created`, `ticket:issued`, `ticket:validated`, `complaint:created`, `review:created`, `audit:created`, `pong`.
- Client -> Server: `ping`, `sync`.

## 4. GTFS / GTFS-RT & Flutter Android Expansion
- Stops (`gtfsStopId`), routes (`id`/`code`), and trips map directly to GTFS Static `stops.txt`, `routes.txt`, and `trips.txt`, ready to ingest operator feeds (e.g., KSRTC/BMTC/NWKRTC).
- For native Android packaging via Flutter, connect `google_maps_flutter` (with `MapsApiSettings.addInternalUsageAttributionId`), `web_socket_channel` to `/ws`, `geolocator` (with foreground-service consent) to `POST /api/driver/gps`, and `mobile_scanner` to `POST /api/conductor/validate`.
