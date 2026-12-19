import crypto from 'crypto';
import type {
  BusState,
  BusStop,
  CrowdLevel,
  EtaConfidence,
  GpsStatus,
  JourneyLeg,
  JourneyPlan,
  OccupancyState,
  StopArrivalEstimate,
  TicketRecord,
  TransitOperator,
  TransitRoute,
} from './types.ts';

const TICKET_SECRET = process.env.TICKET_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');
const PAYMENT_WEBHOOK_SECRET =
  process.env.PAYMENT_WEBHOOK_SECRET || crypto.randomBytes(32).toString('hex');

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function computeGpsFreshness(lastGpsUpdateIso: string, tripActive: boolean): GpsStatus {
  if (!tripActive) return 'offline';
  const ageSec = (Date.now() - new Date(lastGpsUpdateIso).getTime()) / 1000;
  if (ageSec > 600) return 'offline';
  if (ageSec > 90) return 'stale';
  if (ageSec > 35) return 'delayed';
  return 'live';
}

export function computeCrowdLevel(onboard: number | null, totalCapacity: number): {
  crowdPercent: number | null;
  crowdLevel: CrowdLevel;
} {
  if (onboard === null || totalCapacity <= 0) {
    return { crowdPercent: null, crowdLevel: 'unknown' };
  }
  const pct = Math.min(130, Math.max(0, Math.round((onboard / totalCapacity) * 100)));
  if (pct < 50) return { crowdPercent: pct, crowdLevel: 'low' };
  if (pct < 70) return { crowdPercent: pct, crowdLevel: 'moderate' };
  if (pct < 90) return { crowdPercent: pct, crowdLevel: 'high' };
  return { crowdPercent: pct, crowdLevel: 'full' };
}

export function recomputeOccupancy(
  occ: OccupancyState,
  deltaBoard: number,
  deltaAlight: number,
  measuredSensorReading?: number | null
): OccupancyState {
  const nextBoard = Math.max(0, occ.validatedBoardings + Math.max(0, deltaBoard));
  const nextAlight = Math.max(0, occ.validatedAlightings + Math.max(0, deltaAlight));
  const nowIso = new Date().toISOString();

  if (typeof measuredSensorReading === 'number') {
    const safeMeasured = Math.max(0, Math.min(occ.totalCapacity + 20, Math.round(measuredSensorReading)));
    const { crowdPercent, crowdLevel } = computeCrowdLevel(safeMeasured, occ.totalCapacity);
    return {
      ...occ,
      dataMode: 'measured',
      measuredOnboard: safeMeasured,
      estimatedOnboard: safeMeasured,
      validatedBoardings: nextBoard,
      validatedAlightings: nextAlight,
      availableSeats: Math.max(0, occ.totalSeats - safeMeasured),
      standingCount: Math.max(0, safeMeasured - occ.totalSeats),
      crowdPercent,
      crowdLevel,
      lastUpdatedIso: nowIso,
      disclaimer: 'Measured onboard count from door sensor; independent of ticket sales.',
    };
  }

  if (occ.dataMode === 'measured' && occ.measuredOnboard !== null) {
    const nextMeasured = Math.max(
      0,
      Math.min(occ.totalCapacity + 20, occ.measuredOnboard + deltaBoard - deltaAlight)
    );
    const { crowdPercent, crowdLevel } = computeCrowdLevel(nextMeasured, occ.totalCapacity);
    return {
      ...occ,
      measuredOnboard: nextMeasured,
      estimatedOnboard: nextMeasured,
      validatedBoardings: nextBoard,
      validatedAlightings: nextAlight,
      availableSeats: Math.max(0, occ.totalSeats - nextMeasured),
      standingCount: Math.max(0, nextMeasured - occ.totalSeats),
      crowdPercent,
      crowdLevel,
      lastUpdatedIso: nowIso,
    };
  }

  if (occ.dataMode === 'estimated' && occ.estimatedOnboard !== null) {
    const nextEstimated = Math.max(
      0,
      Math.min(occ.totalCapacity + 20, occ.estimatedOnboard + deltaBoard - deltaAlight)
    );
    const { crowdPercent, crowdLevel } = computeCrowdLevel(nextEstimated, occ.totalCapacity);
    return {
      ...occ,
      estimatedOnboard: nextEstimated,
      validatedBoardings: nextBoard,
      validatedAlightings: nextAlight,
      availableSeats: Math.max(0, occ.totalSeats - nextEstimated),
      standingCount: Math.max(0, nextEstimated - occ.totalSeats),
      crowdPercent,
      crowdLevel,
      lastUpdatedIso: nowIso,
    };
  }

  // Transparent rule: never fabricate physical occupancy from ticket sales when sensor is unavailable
  return {
    ...occ,
    validatedBoardings: nextBoard,
    validatedAlightings: nextAlight,
  };
}

export function calculateFare(route: TransitRoute, fromStopId: string, toStopId: string): number {
  const from = route.stops.find((s) => s.stopId === fromStopId);
  const to = route.stops.find((s) => s.stopId === toStopId);
  if (!from || !to || from.stopId === to.stopId) return route.baseFareInr;
  const km = Math.abs(to.kmFromStart - from.kmFromStart);
  const raw = route.baseFareInr + Math.max(0, km - 2) * route.perKmFareInr;
  return Math.max(route.baseFareInr, Math.round(raw / 1) * 1);
}

export function estimateBusArrival(
  bus: BusState,
  route: TransitRoute,
  stop: BusStop,
  operator: TransitOperator
): StopArrivalEstimate {
  const distKm = haversineKm(bus.lat, bus.lng, stop.lat, stop.lng);
  const freshStatus = computeGpsFreshness(bus.lastGpsUpdateIso, bus.tripActive);

  let etaMinutes: number | null = null;
  let etaConfidence: EtaConfidence = 'unavailable';
  let etaLabel = 'Unavailable';

  if (freshStatus === 'offline') {
    etaMinutes = null;
    etaConfidence = 'unavailable';
    etaLabel = 'Offline — ETA unavailable';
  } else {
    const defaultSpeed = distKm > 25 ? 52 : 21;
    const avgSpeed = bus.speedKmh && bus.speedKmh > 6 ? bus.speedKmh : defaultSpeed;
    const roadFactor = distKm > 25 ? 1.18 : 1.28;
    const est = Math.max(1, Math.round(((distKm * roadFactor) / avgSpeed) * 60));
    etaMinutes = est;
    if (freshStatus === 'live') {
      etaConfidence = bus.dataSource === 'DRIVER_DEVICE_GPS' ? 'high' : 'medium';
      etaLabel = `~${est} min (${bus.dataSource === 'DRIVER_DEVICE_GPS' ? 'Driver GPS' : 'Demo feed'})`;
    } else if (freshStatus === 'delayed') {
      etaConfidence = 'medium';
      etaLabel = `~${est} min (approx, delayed ping)`;
    } else {
      etaConfidence = 'low';
      etaLabel = `~${est} min (stale signal)`;
    }
  }

  return {
    busId: bus.id,
    busLabel: bus.label,
    registrationNumber: bus.registrationNumber,
    routeId: route.id,
    routeCode: route.code,
    routeName: route.name,
    operatorName: operator.shortName,
    destinationName: bus.destinationName,
    etaMinutes,
    etaConfidence,
    etaLabel,
    distanceKm: Number(distKm.toFixed(2)),
    gpsStatus: freshStatus,
    dataSource: bus.dataSource,
    crowdLevel: bus.occupancy.crowdLevel,
    occupancyMode: bus.occupancy.dataMode,
    availableSeats: bus.occupancy.availableSeats,
    fareFromStopInr: route.baseFareInr,
  };
}

export function planJourneys(
  fromStopId: string,
  toStopId: string,
  stops: BusStop[],
  routes: TransitRoute[],
  buses: BusState[],
  operators: TransitOperator[]
): JourneyPlan[] {
  if (fromStopId === toStopId) return [];
  const stopMap: Record<string, BusStop> = {};
  for (const s of stops) stopMap[s.id] = s;
  const opMap: Record<string, TransitOperator> = {};
  for (const o of operators) opMap[o.id] = o;

  const fromStop = stopMap[fromStopId];
  const toStop = stopMap[toStopId];
  if (!fromStop || !toStop) return [];

  const plans: JourneyPlan[] = [];

  const bestBusOnRoute = (routeId: string) => {
    const active = buses.filter((b) => b.routeId === routeId && b.tripActive);
    return active[0] || buses.find((b) => b.routeId === routeId) || null;
  };

  // Direct routes
  for (const rt of routes) {
    if (!rt.active) continue;
    const fIdx = rt.stops.findIndex((s) => s.stopId === fromStopId);
    const tIdx = rt.stops.findIndex((s) => s.stopId === toStopId);
    if (fIdx === -1 || tIdx === -1) continue;

    const a = rt.stops[Math.min(fIdx, tIdx)];
    const b = rt.stops[Math.max(fIdx, tIdx)];
    const dist = Math.max(0.5, Number((b.kmFromStart - a.kmFromStart).toFixed(1)));
    const duration = Math.max(4, b.scheduledMinutesFromStart - a.scheduledMinutesFromStart);
    const fare = calculateFare(rt, fromStopId, toStopId);
    const bus = bestBusOnRoute(rt.id);
    const est = bus && opMap[rt.operatorId] ? estimateBusArrival(bus, rt, fromStop, opMap[rt.operatorId]) : null;

    plans.push({
      id: `plan-direct-${rt.id}`,
      type: 'direct',
      totalDurationMinutes: duration + (est?.etaMinutes ? Math.min(18, est.etaMinutes) : 6),
      totalDistanceKm: dist,
      totalFareInr: fare,
      transfers: 0,
      tags: ['Direct'],
      legs: [
        {
          mode: 'bus',
          fromStopId,
          fromStopName: fromStop.name,
          toStopId,
          toStopName: toStop.name,
          routeId: rt.id,
          routeCode: rt.code,
          routeName: rt.name,
          operatorName: opMap[rt.operatorId]?.shortName || 'Operator',
          distanceKm: dist,
          durationMinutes: duration,
          fareInr: fare,
          stopsCount: Math.abs(tIdx - fIdx),
          crowdLevel: bus?.occupancy.crowdLevel ?? 'unknown',
          occupancyMode: bus?.occupancy.dataMode ?? 'unavailable',
          nextBusEtaMin: est?.etaMinutes ?? null,
        },
      ],
    });
  }

  // 1-transfer connecting journeys (including short walking links <= 0.8 km)
  for (const r1 of routes) {
    if (!r1.active) continue;
    const f1 = r1.stops.find((s) => s.stopId === fromStopId);
    if (!f1) continue;

    for (const r2 of routes) {
      if (!r2.active || r2.id === r1.id) continue;
      const t2 = r2.stops.find((s) => s.stopId === toStopId);
      if (!t2) continue;

      let chosen: { x1: string; x2: string; walkKm: number } | null = null;
      for (const s1 of r1.stops) {
        if (s1.stopId === fromStopId) continue;
        for (const s2 of r2.stops) {
          if (s2.stopId === toStopId) continue;
          if (s1.stopId === s2.stopId) {
            chosen = { x1: s1.stopId, x2: s2.stopId, walkKm: 0 };
            break;
          }
          const st1 = stopMap[s1.stopId];
          const st2 = stopMap[s2.stopId];
          const wk = haversineKm(st1.lat, st1.lng, st2.lat, st2.lng);
          if (wk <= 0.75 && (!chosen || wk < chosen.walkKm)) {
            chosen = { x1: s1.stopId, x2: s2.stopId, walkKm: Number(wk.toFixed(2)) };
          }
        }
        if (chosen && chosen.walkKm === 0) break;
      }

      if (!chosen) continue;
      const xStop1 = stopMap[chosen.x1];
      const xStop2 = stopMap[chosen.x2];
      const r1x = r1.stops.find((s) => s.stopId === chosen!.x1)!;
      const r2x = r2.stops.find((s) => s.stopId === chosen!.x2)!;

      const d1 = Math.max(0.5, Number(Math.abs(r1x.kmFromStart - f1.kmFromStart).toFixed(1)));
      const d2 = Math.max(0.5, Number(Math.abs(t2.kmFromStart - r2x.kmFromStart).toFixed(1)));
      const tLeg1 = Math.max(4, Math.abs(r1x.scheduledMinutesFromStart - f1.scheduledMinutesFromStart));
      const tLeg2 = Math.max(4, Math.abs(t2.scheduledMinutesFromStart - r2x.scheduledMinutesFromStart));
      const walkMin = chosen.walkKm > 0 ? Math.max(2, Math.round(chosen.walkKm * 12)) : 0;
      const transferWait = 6;
      const fare1 = calculateFare(r1, fromStopId, chosen.x1);
      const fare2 = calculateFare(r2, chosen.x2, toStopId);
      const b1 = bestBusOnRoute(r1.id);
      const b2 = bestBusOnRoute(r2.id);

      const legs: JourneyLeg[] = [
        {
          mode: 'bus',
          fromStopId,
          fromStopName: fromStop.name,
          toStopId: chosen.x1,
          toStopName: xStop1.name,
          routeId: r1.id,
          routeCode: r1.code,
          routeName: r1.name,
          operatorName: opMap[r1.operatorId]?.shortName || 'Operator',
          distanceKm: d1,
          durationMinutes: tLeg1,
          fareInr: fare1,
          stopsCount: Math.abs(r1x.sequence - f1.sequence),
          crowdLevel: b1?.occupancy.crowdLevel ?? 'unknown',
          occupancyMode: b1?.occupancy.dataMode ?? 'unavailable',
          nextBusEtaMin: null,
        },
      ];
      if (chosen.walkKm > 0) {
        legs.push({
          mode: 'walk',
          fromStopId: chosen.x1,
          fromStopName: xStop1.name,
          toStopId: chosen.x2,
          toStopName: xStop2.name,
          distanceKm: chosen.walkKm,
          durationMinutes: walkMin,
          fareInr: 0,
          stopsCount: 0,
        });
      }
      legs.push({
        mode: 'bus',
        fromStopId: chosen.x2,
        fromStopName: xStop2.name,
        toStopId,
        toStopName: toStop.name,
        routeId: r2.id,
        routeCode: r2.code,
        routeName: r2.name,
        operatorName: opMap[r2.operatorId]?.shortName || 'Operator',
        distanceKm: d2,
        durationMinutes: tLeg2,
        fareInr: fare2,
        stopsCount: Math.abs(t2.sequence - r2x.sequence),
        crowdLevel: b2?.occupancy.crowdLevel ?? 'unknown',
        occupancyMode: b2?.occupancy.dataMode ?? 'unavailable',
        nextBusEtaMin: null,
      });

      const id = `plan-conn-${r1.id}-${r2.id}-${chosen.x1}`;
      if (!plans.some((p) => p.id === id)) {
        plans.push({
          id,
          type: 'connecting',
          totalDurationMinutes: tLeg1 + walkMin + transferWait + tLeg2,
          totalDistanceKm: Number((d1 + chosen.walkKm + d2).toFixed(1)),
          totalFareInr: fare1 + fare2,
          transfers: 1,
          tags: ['1 Transfer'],
          legs,
        });
      }
      if (plans.length >= 8) break;
    }
    if (plans.length >= 8) break;
  }

  if (plans.length > 0) {
    const fastest = [...plans].sort((a, b) => a.totalDurationMinutes - b.totalDurationMinutes)[0];
    const cheapest = [...plans].sort((a, b) => a.totalFareInr - b.totalFareInr)[0];
    const shortest = [...plans].sort((a, b) => a.totalDistanceKm - b.totalDistanceKm)[0];
    if (!fastest.tags.includes('Fastest')) fastest.tags.push('Fastest');
    if (!cheapest.tags.includes('Lowest Fare')) cheapest.tags.push('Lowest Fare');
    if (!shortest.tags.includes('Shortest')) shortest.tags.push('Shortest');
  }

  return plans.sort((a, b) => a.totalDurationMinutes - b.totalDurationMinutes).slice(0, 6);
}

export function signTicketPayload(payloadString: string): string {
  return crypto.createHmac('sha256', TICKET_SECRET).update(payloadString).digest('hex');
}

export function verifyTicketSignature(payloadString: string, signature: string): boolean {
  const expected = signTicketPayload(payloadString);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function issueTicket(params: {
  userId: string;
  passengerName: string;
  route: TransitRoute;
  bus: BusState;
  operator: TransitOperator;
  fromStop: BusStop;
  toStop: BusStop;
  passengers: number;
}): TicketRecord {
  const ticketId = `WIMB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const nonce = crypto.randomBytes(8).toString('hex');
  const farePerPassenger = calculateFare(params.route, params.fromStop.id, params.toStop.id);
  const totalFare = farePerPassenger * params.passengers;
  const now = new Date();
  const validUntil = new Date(now.getTime() + 4 * 60 * 60 * 1000);
  const corePayload = JSON.stringify({
    v: 1,
    t: ticketId,
    u: params.userId,
    r: params.route.code,
    b: params.bus.registrationNumber,
    f: params.fromStop.gtfsStopId,
    d: params.toStop.gtfsStopId,
    p: params.passengers,
    amt: totalFare,
    n: nonce,
    exp: validUntil.toISOString(),
  });
  const sig = signTicketPayload(corePayload);
  const qrPayload = Buffer.from(`${corePayload}.${sig}`, 'utf8').toString('base64url');

  return {
    ticketId,
    userId: params.userId,
    passengerName: params.passengerName,
    routeId: params.route.id,
    routeCode: params.route.code,
    busId: params.bus.id,
    busLabel: params.bus.label,
    operatorName: params.operator.shortName,
    fromStopId: params.fromStop.id,
    fromStopName: params.fromStop.name,
    toStopId: params.toStop.id,
    toStopName: params.toStop.name,
    passengers: params.passengers,
    farePerPassenger,
    totalFare,
    issuedAtIso: now.toISOString(),
    validUntilIso: validUntil.toISOString(),
    status: 'active',
    nonce,
    qrPayload,
    qrSignature: sig,
    validatedAtIso: null,
    validatedBy: null,
    refundEligible: true,
    refundAmountInr: Math.max(0, Math.round(totalFare * 0.9)),
  };
}

export function parseAndVerifyQrToken(qrToken: string): {
  valid: boolean;
  ticketId?: string;
  nonce?: string;
  reason?: string;
} {
  try {
    const trimmed = qrToken.trim();
    if (!trimmed) return { valid: false, reason: 'Empty ticket token' };

    // Accept either direct ticketId lookup (manual desk entry) or signed base64url QR token
    if (/^WIMB-[A-F0-9]{8}$/i.test(trimmed)) {
      return { valid: true, ticketId: trimmed.toUpperCase() };
    }

    const decoded = Buffer.from(trimmed, 'base64url').toString('utf8');
    const lastDot = decoded.lastIndexOf('.');
    if (lastDot <= 0) return { valid: false, reason: 'Malformed QR payload' };

    const core = decoded.slice(0, lastDot);
    const sig = decoded.slice(lastDot + 1);
    if (!verifyTicketSignature(core, sig)) {
      return { valid: false, reason: 'Invalid HMAC signature — possible tampered ticket' };
    }

    const parsed = JSON.parse(core) as { t?: string; n?: string; exp?: string };
    if (!parsed.t || !parsed.exp) return { valid: false, reason: 'Missing ticket metadata' };
    if (new Date(parsed.exp).getTime() < Date.now()) {
      return { valid: false, reason: 'Ticket has expired' };
    }
    return { valid: true, ticketId: parsed.t, nonce: parsed.n };
  } catch {
    return { valid: false, reason: 'Unable to decode QR token' };
  }
}

export function verifyWebhookSignature(rawBody: string, signatureHex: string): boolean {
  const expected = crypto
    .createHmac('sha256', PAYMENT_WEBHOOK_SECRET)
    .update(rawBody)
    .digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signatureHex, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function signDemoWebhookBody(rawBody: string): string {
  return crypto.createHmac('sha256', PAYMENT_WEBHOOK_SECRET).update(rawBody).digest('hex');
}
