import http from 'http';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import {
  calculateFare,
  computeGpsFreshness,
  estimateBusArrival,
  issueTicket,
  parseAndVerifyQrToken,
  planJourneys,
  recomputeOccupancy,
  signDemoWebhookBody,
  verifyWebhookSignature,
} from './server/engines.ts';
import { runTransitAssistant } from './server/geminiAssistant.ts';
import {
  buildInitialBuses,
  DEMO_NOTICE,
  initialAuditLogs,
  initialComplaints,
  initialDisruptions,
  initialNotifications,
  initialOperators,
  initialReviews,
  initialRoutes,
  initialStops,
} from './server/mysuruData.ts';
import type {
  AuditLogRecord,
  BusState,
  ComplaintRecord,
  NotificationItem,
  PublicSnapshot,
  ReviewRecord,
  ServiceDisruptionRecord,
  SupportedLanguage,
  TicketRecord,
  UserRole,
  WalletTransactionRecord,
} from './server/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;

// In-memory authoritative real-time state (paired with Firestore for signed-in user persistence)
const operators = [...initialOperators];
const stops = [...initialStops];
const routes = [...initialRoutes];
const buses: BusState[] = buildInitialBuses();
const disruptions: ServiceDisruptionRecord[] = [...initialDisruptions];
const reviews: ReviewRecord[] = [...initialReviews];
const complaints: ComplaintRecord[] = [...initialComplaints];
const notifications: NotificationItem[] = [...initialNotifications];
const auditLogs: AuditLogRecord[] = [...initialAuditLogs];

const ticketsById = new Map<string, TicketRecord>();
const usedNonces = new Set<string>();
const walletsByUser = new Map<string, number>();
const walletTxByUser = new Map<string, WalletTransactionRecord[]>();
const processedIdempotencyKeys = new Set<string>();
const driverGpsHistory = new Map<string, Array<{ lat: number; lng: number; ts: string; speedKmh: number | null }>>();

function getWalletBalance(userId: string): number {
  if (!walletsByUser.has(userId)) {
    walletsByUser.set(userId, 250); // Demo starter balance clearly labeled in Wallet UI
    walletTxByUser.set(userId, [
      {
        txId: `TX-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        userId,
        txType: 'topup',
        amountInr: 250,
        balanceAfterInr: 250,
        status: 'completed',
        reference: 'Demo starter credit',
        receiptId: 'RCPT-DEMO-001',
        idempotencyKey: `starter-${userId}`,
        gatewayLabel: 'Demo Wallet Credit',
        createdAtIso: new Date().toISOString(),
      },
    ]);
  }
  return walletsByUser.get(userId) ?? 0;
}

function recordAudit(actor: string, role: UserRole, action: string, target: string) {
  const entry: AuditLogRecord = {
    id: `aud-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    actor,
    role,
    action,
    target,
    createdAtIso: new Date().toISOString(),
  };
  auditLogs.unshift(entry);
  if (auditLogs.length > 200) auditLogs.pop();
  broadcast({ type: 'audit:created', payload: entry });
}

function pushNotification(
  title: string,
  body: string,
  category: NotificationItem['category']
) {
  const n: NotificationItem = {
    id: `ntf-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    title,
    body,
    category,
    createdAtIso: new Date().toISOString(),
    read: false,
  };
  notifications.unshift(n);
  if (notifications.length > 60) notifications.pop();
  broadcast({ type: 'notification:created', payload: n });
  return n;
}

function buildSnapshot(): PublicSnapshot {
  for (const bus of buses) {
    bus.gpsStatus = computeGpsFreshness(bus.lastGpsUpdateIso, bus.tripActive);
  }
  return {
    city: 'Karnataka (31 Districts)',
    state: 'Karnataka',
    country: 'India',
    demoNotice: DEMO_NOTICE,
    serverTimeIso: new Date().toISOString(),
    operators,
    stops,
    routes,
    buses,
    disruptions,
    reviews,
    complaints,
    notifications,
    auditLogs: auditLogs.slice(0, 60),
  };
}

// Rate limiter middleware
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxPerMin: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'local'}:${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }
    if (bucket.count >= maxPerMin) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const pathname = new URL(req.url || '/', 'http://localhost').pathname;
  if (pathname === '/ws') {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  }
});

function broadcast(event: { type: string; payload: unknown }) {
  const msg = JSON.stringify(event);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}

wss.on('connection', (socket) => {
  socket.send(JSON.stringify({ type: 'snapshot', payload: buildSnapshot() }));
  socket.on('message', (raw) => {
    try {
      const parsed = JSON.parse(String(raw)) as { type?: string };
      if (parsed.type === 'ping') {
        socket.send(JSON.stringify({ type: 'pong', payload: { ts: new Date().toISOString() } }));
      } else if (parsed.type === 'sync') {
        socket.send(JSON.stringify({ type: 'snapshot', payload: buildSnapshot() }));
      }
    } catch {
      // Ignore malformed client frames
    }
  });
});

// Advance only DEMO_SAMPLE active buses (never overwrite real DRIVER_DEVICE_GPS positions)
setInterval(() => {
  const changed: BusState[] = [];
  for (const bus of buses) {
    if (bus.dataSource !== 'DEMO_SAMPLE' || !bus.tripActive) continue;
    if (bus.gpsStatus === 'offline' || bus.gpsStatus === 'stale') continue;
    const rt = routes.find((r) => r.id === bus.routeId);
    if (!rt || rt.polyline.length < 2) continue;

    const delta = bus.direction === 'outbound' ? 1 : -1;
    let nextIdx = bus.progressIndex + delta;
    if (nextIdx >= rt.polyline.length - 1) {
      nextIdx = rt.polyline.length - 1;
      bus.direction = 'inbound';
      bus.destinationName = stops.find((s) => s.id === rt.fromStopId)?.name || bus.destinationName;
    } else if (nextIdx <= 0) {
      nextIdx = 0;
      bus.direction = 'outbound';
      bus.destinationName = stops.find((s) => s.id === rt.toStopId)?.name || bus.destinationName;
    }

    const prevPt = rt.polyline[bus.progressIndex] || rt.polyline[0];
    const nextPt = rt.polyline[nextIdx] || rt.polyline[0];
    const dy = nextPt.lat - prevPt.lat;
    const dx = nextPt.lng - prevPt.lng;
    const heading = (Math.atan2(dx, dy) * 180) / Math.PI;
    bus.heading = (heading + 360) % 360;
    bus.lat = nextPt.lat;
    bus.lng = nextPt.lng;
    bus.progressIndex = nextIdx;
    bus.routeProgressRatio = Number((nextIdx / (rt.polyline.length - 1)).toFixed(2));
    bus.lastGpsUpdateIso = new Date().toISOString();
    bus.gpsStatus = bus.gpsStatus === 'delayed' ? 'delayed' : 'live';
    changed.push(bus);
  }
  if (changed.length > 0 && wss.clients.size > 0) {
    broadcast({ type: 'buses:update', payload: changed });
  }
}, 4000);

// === REST API ===

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', city: 'Mysuru', serverTimeIso: new Date().toISOString() });
});

app.get('/api/snapshot', (_req, res) => {
  res.json(buildSnapshot());
});

app.get('/api/stops/:stopId/arrivals', (req, res) => {
  const stop = stops.find((s) => s.id === req.params.stopId);
  if (!stop) {
    res.status(404).json({ error: 'Stop not found' });
    return;
  }
  const arrivals = buses
    .filter((b) => routes.find((r) => r.id === b.routeId)?.stops.some((st) => st.stopId === stop.id))
    .map((b) => {
      const rt = routes.find((r) => r.id === b.routeId)!;
      const op = operators.find((o) => o.id === b.operatorId)!;
      return estimateBusArrival(b, rt, stop, op);
    })
    .sort((a, b) => (a.etaMinutes ?? 999) - (b.etaMinutes ?? 999));

  res.json({ stop, arrivals, generatedAtIso: new Date().toISOString() });
});

app.get('/api/buses/:busId', (req, res) => {
  const bus = buses.find((b) => b.id === req.params.busId);
  if (!bus) {
    res.status(404).json({ error: 'Bus not found' });
    return;
  }
  const route = routes.find((r) => r.id === bus.routeId)!;
  const operator = operators.find((o) => o.id === bus.operatorId)!;
  const upcomingStops = route.stops.map((rs) => {
    const st = stops.find((s) => s.id === rs.stopId)!;
    const est = estimateBusArrival(bus, route, st, operator);
    return {
      stopId: st.id,
      stopName: st.name,
      landmark: st.landmark,
      sequence: rs.sequence,
      kmFromStart: rs.kmFromStart,
      etaMinutes: est.etaMinutes,
      etaConfidence: est.etaConfidence,
      etaLabel: est.etaLabel,
      distanceKm: est.distanceKm,
    };
  });
  res.json({
    bus,
    route,
    operator,
    upcomingStops,
    gpsHistoryCount: driverGpsHistory.get(bus.id)?.length || 0,
  });
});

app.get('/api/journeys/plan', (req, res) => {
  const from = String(req.query.from || '');
  const to = String(req.query.to || '');
  if (!from || !to) {
    res.status(400).json({ error: 'Both from and to stop IDs are required.' });
    return;
  }
  const plans = planJourneys(from, to, stops, routes, buses, operators);
  res.json({ from, to, plans, dataNotice: DEMO_NOTICE });
});

app.post('/api/fare/calculate', (req, res) => {
  const parsed = z
    .object({
      routeId: z.string().min(1).max(64),
      fromStopId: z.string().min(1).max(64),
      toStopId: z.string().min(1).max(64),
      passengers: z.number().int().min(1).max(10).default(1),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid fare calculation input.' });
    return;
  }
  const route = routes.find((r) => r.id === parsed.data.routeId);
  if (!route) {
    res.status(404).json({ error: 'Route not found' });
    return;
  }
  const perPassenger = calculateFare(route, parsed.data.fromStopId, parsed.data.toStopId);
  res.json({
    farePerPassengerInr: perPassenger,
    passengers: parsed.data.passengers,
    totalFareInr: perPassenger * parsed.data.passengers,
    operatorApproved: true,
  });
});

// === Wallet & Payments (Idempotent, zero card/UPI storage) ===

app.get('/api/wallet', (req, res) => {
  const userId = String(req.query.userId || 'guest-demo').slice(0, 128);
  const balanceInr = getWalletBalance(userId);
  const transactions = walletTxByUser.get(userId) || [];
  res.json({
    userId,
    balanceInr,
    transactions,
    gatewayNotice: 'Demo payment gateway only. No real money, cards, or UPI credentials are processed or stored.',
  });
});

app.post('/api/wallet/topup', rateLimit(20), (req, res) => {
  const parsed = z
    .object({
      userId: z.string().min(1).max(128).default('guest-demo'),
      amountInr: z.number().min(10).max(10000),
      methodLabel: z.enum(['UPI Demo', 'Card Demo', 'NetBanking Demo']).default('UPI Demo'),
      idempotencyKey: z.string().min(6).max(128),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid top-up request. Amount must be between ₹10 and ₹10,000.' });
    return;
  }

  const { userId, amountInr, methodLabel, idempotencyKey } = parsed.data;
  if (processedIdempotencyKeys.has(idempotencyKey)) {
    res.json({
      duplicateIgnored: true,
      balanceInr: getWalletBalance(userId),
      transactions: walletTxByUser.get(userId) || [],
    });
    return;
  }

  // Simulate server-verified signed webhook verification loop
  const webhookPayload = JSON.stringify({
    event: 'payment.captured',
    userId,
    amountInr,
    idempotencyKey,
    ts: new Date().toISOString(),
  });
  const sig = signDemoWebhookBody(webhookPayload);
  if (!verifyWebhookSignature(webhookPayload, sig)) {
    res.status(401).json({ error: 'Payment webhook signature verification failed.' });
    return;
  }

  processedIdempotencyKeys.add(idempotencyKey);
  const nextBal = getWalletBalance(userId) + Math.round(amountInr);
  walletsByUser.set(userId, nextBal);
  const tx: WalletTransactionRecord = {
    txId: `TX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    userId,
    txType: 'topup',
    amountInr: Math.round(amountInr),
    balanceAfterInr: nextBal,
    status: 'completed',
    reference: `Wallet top-up (${methodLabel})`,
    receiptId: `RCPT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    idempotencyKey,
    gatewayLabel: `${methodLabel} · Webhook Verified`,
    createdAtIso: new Date().toISOString(),
  };
  const list = walletTxByUser.get(userId) || [];
  list.unshift(tx);
  walletTxByUser.set(userId, list);

  pushNotification(
    'Wallet credited',
    `₹${tx.amountInr} added via ${methodLabel}. New balance: ₹${nextBal}.`,
    'payment'
  );
  recordAudit(userId, 'passenger', 'WALLET_TOPUP', `${tx.txId} (₹${tx.amountInr})`);

  res.status(201).json({ balanceInr: nextBal, transaction: tx, transactions: list });
});

app.post('/api/payments/webhook', (req, res) => {
  const sig = String(req.headers['x-webhook-signature'] || '');
  const rawBody = JSON.stringify(req.body || {});
  if (!sig || !verifyWebhookSignature(rawBody, sig)) {
    res.status(401).json({ error: 'Invalid webhook signature' });
    return;
  }
  res.json({ received: true, verified: true });
});

// === Ticketing & Anti-Replay QR Validation ===

app.get('/api/tickets', (req, res) => {
  const userId = String(req.query.userId || 'guest-demo').slice(0, 128);
  const list = Array.from(ticketsById.values())
    .filter((t) => t.userId === userId || req.query.scope === 'conductor')
    .sort((a, b) => b.issuedAtIso.localeCompare(a.issuedAtIso));
  res.json({ tickets: list });
});

app.post('/api/tickets/book', rateLimit(20), (req, res) => {
  const parsed = z
    .object({
      userId: z.string().min(1).max(128).default('guest-demo'),
      passengerName: z.string().min(1).max(80).default('Commuter'),
      routeId: z.string().min(1).max(64),
      busId: z.string().min(1).max(64).optional(),
      fromStopId: z.string().min(1).max(64),
      toStopId: z.string().min(1).max(64),
      passengers: z.number().int().min(1).max(10).default(1),
      idempotencyKey: z.string().min(6).max(128),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid ticket booking payload.' });
    return;
  }

  const { userId, passengerName, routeId, busId, fromStopId, toStopId, passengers, idempotencyKey } =
    parsed.data;

  if (processedIdempotencyKeys.has(idempotencyKey)) {
    res.status(409).json({ error: 'Duplicate booking request ignored safely.' });
    return;
  }

  const route = routes.find((r) => r.id === routeId);
  const fromStop = stops.find((s) => s.id === fromStopId);
  const toStop = stops.find((s) => s.id === toStopId);
  if (!route || !fromStop || !toStop || fromStop.id === toStop.id) {
    res.status(400).json({ error: 'Select valid, distinct boarding and destination stops on this route.' });
    return;
  }
  const bus =
    buses.find((b) => b.id === busId && b.routeId === route.id) ||
    buses.find((b) => b.routeId === route.id && b.tripActive) ||
    buses.find((b) => b.routeId === route.id);
  const operator = bus ? operators.find((o) => o.id === bus.operatorId) : operators[0];
  if (!bus || !operator) {
    res.status(404).json({ error: 'No bus assigned to this route currently.' });
    return;
  }

  const totalFare = calculateFare(route, fromStop.id, toStop.id) * passengers;
  const bal = getWalletBalance(userId);
  if (bal < totalFare) {
    res.status(402).json({
      error: `Insufficient wallet balance (₹${bal} available, ₹${totalFare} required). Please add money first.`,
    });
    return;
  }

  processedIdempotencyKeys.add(idempotencyKey);
  const nextBal = bal - totalFare;
  walletsByUser.set(userId, nextBal);

  const ticket = issueTicket({
    userId,
    passengerName,
    route,
    bus,
    operator,
    fromStop,
    toStop,
    passengers,
  });
  ticketsById.set(ticket.ticketId, ticket);

  const tx: WalletTransactionRecord = {
    txId: `TX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    userId,
    txType: 'ticket_debit',
    amountInr: totalFare,
    balanceAfterInr: nextBal,
    status: 'completed',
    reference: `Ticket ${ticket.ticketId} (${route.code}: ${fromStop.name} → ${toStop.name})`,
    receiptId: `RCPT-${ticket.ticketId}`,
    idempotencyKey,
    gatewayLabel: 'Transit Wallet Debit',
    createdAtIso: new Date().toISOString(),
  };
  const list = walletTxByUser.get(userId) || [];
  list.unshift(tx);
  walletTxByUser.set(userId, list);

  pushNotification(
    `Ticket issued · ${route.code}`,
    `${fromStop.name} to ${toStop.name} (${passengers} pax) · ₹${totalFare}. Saved for offline viewing.`,
    'ticket'
  );
  recordAudit(passengerName, 'passenger', 'TICKET_BOOKED', `${ticket.ticketId} ₹${totalFare}`);
  broadcast({ type: 'ticket:issued', payload: { ticketId: ticket.ticketId, routeCode: route.code } });

  res.status(201).json({ ticket, balanceInr: nextBal, transaction: tx });
});

app.post('/api/tickets/:ticketId/cancel', (req, res) => {
  const ticket = ticketsById.get(req.params.ticketId);
  if (!ticket) {
    res.status(404).json({ error: 'Ticket not found.' });
    return;
  }
  if (ticket.status !== 'active') {
    res.status(409).json({ error: `Cannot cancel ticket in status "${ticket.status}".` });
    return;
  }
  ticket.status = 'refunded';
  ticket.refundEligible = false;
  const refundAmt = ticket.refundAmountInr;
  const nextBal = getWalletBalance(ticket.userId) + refundAmt;
  walletsByUser.set(ticket.userId, nextBal);

  const tx: WalletTransactionRecord = {
    txId: `TX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    userId: ticket.userId,
    txType: 'refund',
    amountInr: refundAmt,
    balanceAfterInr: nextBal,
    status: 'completed',
    reference: `Refund for ${ticket.ticketId} (90% policy)`,
    receiptId: `RFND-${ticket.ticketId}`,
    idempotencyKey: `refund-${ticket.ticketId}`,
    gatewayLabel: 'Transit Wallet Refund',
    createdAtIso: new Date().toISOString(),
  };
  const list = walletTxByUser.get(ticket.userId) || [];
  list.unshift(tx);
  walletTxByUser.set(ticket.userId, list);

  pushNotification('Ticket cancelled & refunded', `₹${refundAmt} refunded to wallet for ${ticket.ticketId}.`, 'payment');
  recordAudit(ticket.passengerName, 'passenger', 'TICKET_REFUNDED', `${ticket.ticketId} ₹${refundAmt}`);
  res.json({ ticket, balanceInr: nextBal, transaction: tx });
});

app.post('/api/conductor/validate', (req, res) => {
  const parsed = z
    .object({
      qrToken: z.string().min(4).max(1024),
      conductorLabel: z.string().min(1).max(80).default('Conductor Desk'),
      busId: z.string().max(64).optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ valid: false, status: 'invalid', message: 'Invalid scan payload.' });
    return;
  }

  const check = parseAndVerifyQrToken(parsed.data.qrToken);
  if (!check.valid || !check.ticketId) {
    recordAudit(parsed.data.conductorLabel, 'conductor', 'QR_REJECTED', check.reason || 'Malformed token');
    res.status(400).json({ valid: false, status: 'invalid', message: check.reason || 'Invalid QR ticket.' });
    return;
  }

  const ticket = ticketsById.get(check.ticketId);
  if (!ticket) {
    res.status(404).json({ valid: false, status: 'not_found', message: `Ticket ${check.ticketId} not found.` });
    return;
  }
  if (ticket.status === 'validated' || usedNonces.has(ticket.nonce)) {
    recordAudit(parsed.data.conductorLabel, 'conductor', 'QR_REPLAY_BLOCKED', ticket.ticketId);
    res.status(409).json({
      valid: false,
      status: 'duplicate',
      message: `Duplicate scan blocked. Already validated at ${ticket.validatedAtIso}.`,
      ticket,
    });
    return;
  }
  if (ticket.status !== 'active') {
    res.status(409).json({
      valid: false,
      status: ticket.status,
      message: `Ticket is ${ticket.status} and cannot be used for boarding.`,
      ticket,
    });
    return;
  }

  ticket.status = 'validated';
  ticket.validatedAtIso = new Date().toISOString();
  ticket.validatedBy = parsed.data.conductorLabel;
  ticket.refundEligible = false;
  usedNonces.add(ticket.nonce);

  const bus = buses.find((b) => b.id === (parsed.data.busId || ticket.busId));
  if (bus) {
    bus.occupancy = recomputeOccupancy(bus.occupancy, ticket.passengers, 0);
    broadcast({ type: 'buses:update', payload: [bus] });
  }

  recordAudit(parsed.data.conductorLabel, 'conductor', 'QR_VALIDATED', `${ticket.ticketId} (${ticket.passengers} pax)`);
  broadcast({ type: 'ticket:validated', payload: { ticketId: ticket.ticketId, busId: ticket.busId } });

  res.json({
    valid: true,
    status: 'validated',
    message: `Valid ticket for ${ticket.passengers} passenger(s) · ${ticket.fromStopName} → ${ticket.toStopName}.`,
    ticket,
  });
});

// === Driver GPS & Trip Controls ===

app.post('/api/driver/trip', (req, res) => {
  const parsed = z
    .object({
      busId: z.string().min(1).max(64),
      action: z.enum(['start', 'end', 'on_time', 'delayed', 'breakdown', 'emergency']),
      driverLabel: z.string().min(1).max(80).default('Driver Console'),
      note: z.string().max(240).optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid driver trip update.' });
    return;
  }
  const bus = buses.find((b) => b.id === parsed.data.busId);
  if (!bus) {
    res.status(404).json({ error: 'Bus not found.' });
    return;
  }

  const { action, driverLabel, note } = parsed.data;
  if (action === 'start') {
    bus.tripActive = true;
    bus.gpsStatus = 'live';
    bus.lastGpsUpdateIso = new Date().toISOString();
    bus.statusNote = note || 'Trip active · Driver started service';
  } else if (action === 'end') {
    bus.tripActive = false;
    bus.gpsStatus = 'offline';
    bus.speedKmh = null;
    bus.statusNote = note || 'Trip ended at terminal';
  } else if (action === 'on_time') {
    bus.gpsStatus = 'live';
    bus.statusNote = note || 'On schedule';
  } else if (action === 'delayed') {
    bus.gpsStatus = 'delayed';
    bus.statusNote = note || 'Delayed in traffic';
    pushNotification(`Delay · ${bus.label}`, `${bus.registrationNumber}: ${bus.statusNote}`, 'delay');
  } else if (action === 'breakdown') {
    bus.gpsStatus = 'delayed';
    bus.speedKmh = 0;
    bus.statusNote = note || 'Mechanical issue reported — dispatch notified';
    pushNotification(`Service alert · ${bus.label}`, bus.statusNote, 'delay');
  } else if (action === 'emergency') {
    bus.statusNote = `EMERGENCY REPORTED: ${note || 'Driver requested immediate assistance'}`;
    pushNotification(`Emergency alert · ${bus.label}`, bus.statusNote, 'delay');
  }

  recordAudit(driverLabel, 'driver', `TRIP_${action.toUpperCase()}`, `${bus.registrationNumber}`);
  broadcast({ type: 'buses:update', payload: [bus] });
  res.json({ bus });
});

app.post('/api/driver/gps', rateLimit(60), (req, res) => {
  const parsed = z
    .object({
      busId: z.string().min(1).max(64),
      lat: z.number().min(8).max(38),
      lng: z.number().min(68).max(98),
      heading: z.number().min(0).max(360).optional(),
      speedKmh: z.number().min(0).max(140).nullable().optional(),
      consentConfirmed: z.boolean(),
      driverLabel: z.string().min(1).max(80).default('Driver Device'),
    })
    .safeParse(req.body);

  if (!parsed.success || !parsed.data.consentConfirmed) {
    res.status(400).json({ error: 'Valid Indian coordinates and explicit GPS consent are required.' });
    return;
  }

  const bus = buses.find((b) => b.id === parsed.data.busId);
  if (!bus) {
    res.status(404).json({ error: 'Bus not found.' });
    return;
  }

  bus.lat = parsed.data.lat;
  bus.lng = parsed.data.lng;
  if (typeof parsed.data.heading === 'number') bus.heading = parsed.data.heading;
  bus.speedKmh = parsed.data.speedKmh ?? null;
  bus.lastGpsUpdateIso = new Date().toISOString();
  bus.tripActive = true;
  bus.dataSource = 'DRIVER_DEVICE_GPS';
  bus.gpsStatus = 'live';
  bus.statusNote = 'Live Driver Device GPS (consent verified)';

  const hist = driverGpsHistory.get(bus.id) || [];
  hist.push({ lat: bus.lat, lng: bus.lng, ts: bus.lastGpsUpdateIso, speedKmh: bus.speedKmh });
  if (hist.length > 200) hist.shift();
  driverGpsHistory.set(bus.id, hist);

  recordAudit(parsed.data.driverLabel, 'driver', 'GPS_INGESTED', `${bus.registrationNumber} @ ${bus.lat.toFixed(4)},${bus.lng.toFixed(4)}`);
  broadcast({ type: 'buses:update', payload: [bus] });
  res.json({ ok: true, bus });
});

app.post('/api/conductor/occupancy', (req, res) => {
  const parsed = z
    .object({
      busId: z.string().min(1).max(64),
      boardDelta: z.number().int().min(0).max(50).default(0),
      alightDelta: z.number().int().min(0).max(50).default(0),
      measuredSensorReading: z.number().int().min(0).max(120).nullable().optional(),
      conductorLabel: z.string().min(1).max(80).default('Conductor'),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid occupancy update.' });
    return;
  }
  const bus = buses.find((b) => b.id === parsed.data.busId);
  if (!bus) {
    res.status(404).json({ error: 'Bus not found.' });
    return;
  }

  bus.occupancy = recomputeOccupancy(
    bus.occupancy,
    parsed.data.boardDelta,
    parsed.data.alightDelta,
    parsed.data.measuredSensorReading
  );
  recordAudit(
    parsed.data.conductorLabel,
    'conductor',
    'OCCUPANCY_UPDATED',
    `${bus.registrationNumber} (+${parsed.data.boardDelta}/-${parsed.data.alightDelta})`
  );
  broadcast({ type: 'buses:update', payload: [bus] });
  res.json({ bus });
});

// === Operator & Admin Endpoints ===

app.post('/api/operator/disruptions', (req, res) => {
  const parsed = z
    .object({
      routeId: z.string().min(1).max(64),
      severity: z.enum(['info', 'delay', 'detour', 'cancelled']),
      message: z.string().min(5).max(400),
      createdBy: z.string().min(1).max(80).default('Operator Desk'),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid disruption payload.' });
    return;
  }
  const rt = routes.find((r) => r.id === parsed.data.routeId);
  if (!rt) {
    res.status(404).json({ error: 'Route not found.' });
    return;
  }

  const record: ServiceDisruptionRecord = {
    id: `dis-${Date.now()}`,
    routeId: rt.id,
    routeCode: rt.code,
    severity: parsed.data.severity,
    message: parsed.data.message,
    active: true,
    createdAtIso: new Date().toISOString(),
    createdBy: parsed.data.createdBy,
  };
  disruptions.unshift(record);
  pushNotification(`${rt.code} ${record.severity.toUpperCase()}`, record.message, 'route');
  recordAudit(parsed.data.createdBy, 'operator', 'DISRUPTION_PUBLISHED', `${rt.code} (${record.severity})`);
  broadcast({ type: 'disruption:created', payload: record });
  res.status(201).json({ disruption: record });
});

app.patch('/api/operator/disruptions/:id', (req, res) => {
  const d = disruptions.find((item) => item.id === req.params.id);
  if (!d) {
    res.status(404).json({ error: 'Disruption not found.' });
    return;
  }
  d.active = Boolean(req.body?.active);
  recordAudit('Operator Desk', 'operator', d.active ? 'DISRUPTION_REOPENED' : 'DISRUPTION_CLEARED', d.id);
  broadcast({ type: 'disruption:updated', payload: d });
  res.json({ disruption: d });
});

app.patch('/api/admin/operators/:id', (req, res) => {
  const op = operators.find((o) => o.id === req.params.id);
  if (!op) {
    res.status(404).json({ error: 'Operator not found.' });
    return;
  }
  if (typeof req.body?.approved === 'boolean') op.approved = req.body.approved;
  recordAudit('Platform Admin', 'admin', op.approved ? 'OPERATOR_APPROVED' : 'OPERATOR_SUSPENDED', op.name);
  res.json({ operator: op });
});

app.patch('/api/admin/routes/:id', (req, res) => {
  const rt = routes.find((r) => r.id === req.params.id);
  if (!rt) {
    res.status(404).json({ error: 'Route not found.' });
    return;
  }
  if (typeof req.body?.approved === 'boolean') rt.approved = req.body.approved;
  if (typeof req.body?.active === 'boolean') rt.active = req.body.active;
  recordAudit('Platform Admin', 'admin', 'ROUTE_STATUS_UPDATED', `${rt.code} approved=${rt.approved} active=${rt.active}`);
  res.json({ route: rt });
});

app.patch('/api/admin/complaints/:id', (req, res) => {
  const c = complaints.find((item) => item.id === req.params.id);
  if (!c) {
    res.status(404).json({ error: 'Complaint not found.' });
    return;
  }
  const status = req.body?.status;
  if (status === 'open' || status === 'reviewing' || status === 'resolved') {
    c.status = status;
    recordAudit('Platform Admin', 'admin', 'COMPLAINT_STATUS_CHANGED', `${c.id} -> ${status}`);
  }
  res.json({ complaint: c });
});

// === Community: Complaints, Reviews & Notifications ===

app.post('/api/community/complaints', rateLimit(15), (req, res) => {
  const parsed = z
    .object({
      userId: z.string().min(1).max(128).default('guest-demo'),
      category: z.enum(['delay', 'overcrowding', 'lost_property', 'safety', 'cleanliness', 'other']),
      busNumber: z.string().min(1).max(40),
      description: z.string().min(6).max(800),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please fill in bus number and description (min 6 characters).' });
    return;
  }
  const record: ComplaintRecord = {
    id: `cmp-${Date.now()}`,
    ...parsed.data,
    status: 'open',
    createdAtIso: new Date().toISOString(),
  };
  complaints.unshift(record);
  recordAudit(parsed.data.userId, 'passenger', 'COMPLAINT_FILED', `${record.category} (${record.busNumber})`);
  broadcast({ type: 'complaint:created', payload: record });
  res.status(201).json({ complaint: record });
});

app.post('/api/community/reviews', rateLimit(15), (req, res) => {
  const parsed = z
    .object({
      userId: z.string().min(1).max(128).default('guest-demo'),
      authorLabel: z.string().min(1).max(60).default('Commuter'),
      routeId: z.string().min(1).max(64),
      rating: z.number().int().min(1).max(5),
      comment: z.string().min(4).max(500),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a rating (1–5) and a brief comment.' });
    return;
  }
  const rt = routes.find((r) => r.id === parsed.data.routeId);
  if (!rt) {
    res.status(404).json({ error: 'Route not found.' });
    return;
  }
  const record: ReviewRecord = {
    id: `rev-${Date.now()}`,
    userId: parsed.data.userId,
    authorLabel: parsed.data.authorLabel,
    routeId: rt.id,
    routeCode: rt.code,
    rating: parsed.data.rating,
    comment: parsed.data.comment,
    createdAtIso: new Date().toISOString(),
  };
  reviews.unshift(record);
  broadcast({ type: 'review:created', payload: record });
  res.status(201).json({ review: record });
});

app.post('/api/notifications/read-all', (_req, res) => {
  for (const n of notifications) n.read = true;
  res.json({ ok: true, notifications });
});

// === Gemini AI Travel Assistant (Server-Side Tools) ===

app.post('/api/assistant', rateLimit(15), async (req, res) => {
  const parsed = z
    .object({
      message: z.string().min(2).max(800),
      language: z.enum(['en', 'kn', 'hi']).default('en'),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid transit question.' });
    return;
  }

  try {
    const result = await runTransitAssistant({
      message: parsed.data.message,
      language: parsed.data.language as SupportedLanguage,
      ctx: {
        getOperators: () => operators,
        getStops: () => stops,
        getRoutes: () => routes,
        getBuses: () => buses,
        getDisruptions: () => disruptions,
      },
    });
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Assistant request failed';
    console.error('Gemini assistant error:', msg);
    res.status(502).json({
      error: msg.includes('GEMINI_API_KEY')
        ? 'AI assistant service key is not configured yet. Please check Settings > Secrets.'
        : 'Unable to reach the AI travel assistant right now. Please try again shortly.',
    });
  }
});

// Mount Vite in dev or serve static dist in production
async function start() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server, path: '/__vite_hmr' },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server, path: '/__vite_hmr' },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`WHERE IS MY BUS? server running on http://0.0.0.0:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
