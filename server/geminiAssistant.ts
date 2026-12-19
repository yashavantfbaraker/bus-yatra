import { GoogleGenAI } from '@google/genai';
import { calculateFare, estimateBusArrival, planJourneys } from './engines.ts';
import type {
  BusState,
  BusStop,
  ServiceDisruptionRecord,
  SupportedLanguage,
  TransitOperator,
  TransitRoute,
} from './types.ts';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

export interface TransitContextProvider {
  getOperators: () => TransitOperator[];
  getStops: () => BusStop[];
  getRoutes: () => TransitRoute[];
  getBuses: () => BusState[];
  getDisruptions: () => ServiceDisruptionRecord[];
}

const TRANSIT_TOOLS = [
  {
    type: 'function' as const,
    name: 'searchBusesAndRoutes',
    description:
      'Search buses, routes, operators (KSRTC, BMTC, NWKRTC, KKRTC, VRL, SRS, Civic EV), fares, timings, GPS status, and occupancy across Karnataka and Mysuru.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Route number (e.g. AIR-MYS, KIA-9, VRL-NH48, 201), city/district (e.g. Hubballi, Mangaluru, Belagavi, Kalaburagi, Udupi, Ballari), bus registration, or operator.',
        },
      },
      required: ['query'],
    },
  },
  {
    type: 'function' as const,
    name: 'getStopDepartures',
    description: 'Get upcoming buses, scheduled timings, ETA estimates, confidence levels, and occupancy for any Karnataka district bus stand or Mysuru stop.',
    parameters: {
      type: 'object',
      properties: {
        stopQuery: {
          type: 'string',
          description: 'Bus stand or city name such as Bengaluru Majestic, Kempegowda Airport, Mysuru, Mangaluru, Udupi, Hubballi, Dharwad, Belagavi, Kalaburagi, Bidar, Ballari, Hosapete, Shivamogga, Hassan, Madikeri, Vijayapura.',
        },
      },
      required: ['stopQuery'],
    },
  },
  {
    type: 'function' as const,
    name: 'planJourney',
    description: 'Plan direct and connecting bus journeys with fares and transfer details between any two stops or cities in Karnataka.',
    parameters: {
      type: 'object',
      properties: {
        origin: { type: 'string', description: 'Starting bus stop, city, or district.' },
        destination: { type: 'string', description: 'Destination bus stop, city, or district.' },
      },
      required: ['origin', 'destination'],
    },
  },
  {
    type: 'function' as const,
    name: 'getServiceDisruptions',
    description: 'Fetch active service disruptions, delays, detours, and route advisories.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
];

function matchStop(stops: BusStop[], text: string): BusStop | null {
  const q = text.trim().toLowerCase();
  if (!q) return null;
  return (
    stops.find(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.nameKn.toLowerCase().includes(q) ||
        s.nameHi.toLowerCase().includes(q) ||
        s.landmark.toLowerCase().includes(q) ||
        (s.district?.toLowerCase().includes(q) ?? false) ||
        (s.region?.toLowerCase().includes(q) ?? false) ||
        s.id.toLowerCase() === q
    ) ||
    stops.find((s) =>
      q
        .split(/\s+/)
        .filter((w) => w.length >= 3)
        .some(
          (w) =>
            s.name.toLowerCase().includes(w) ||
            s.landmark.toLowerCase().includes(w) ||
            (s.district?.toLowerCase().includes(w) ?? false)
        )
    ) ||
    null
  );
}

function executeTool(name: string, args: Record<string, unknown>, ctx: TransitContextProvider) {
  const operators = ctx.getOperators();
  const stops = ctx.getStops();
  const routes = ctx.getRoutes();
  const buses = ctx.getBuses();
  const disruptions = ctx.getDisruptions();
  const opMap: Record<string, TransitOperator> = {};
  for (const o of operators) opMap[o.id] = o;
  const rtMap: Record<string, TransitRoute> = {};
  for (const r of routes) rtMap[r.id] = r;

  if (name === 'searchBusesAndRoutes') {
    const q = String(args.query || '').trim().toLowerCase();
    const matchedRoutes = routes
      .filter(
        (r) =>
          !q ||
          r.code.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          (opMap[r.operatorId]?.name.toLowerCase().includes(q) ?? false)
      )
      .slice(0, 6);
    const matchedBuses = buses
      .filter(
        (b) =>
          !q ||
          b.label.toLowerCase().includes(q) ||
          b.registrationNumber.toLowerCase().includes(q) ||
          b.destinationName.toLowerCase().includes(q) ||
          (rtMap[b.routeId]?.code.toLowerCase().includes(q) ?? false) ||
          (rtMap[b.routeId]?.name.toLowerCase().includes(q) ?? false)
      )
      .slice(0, 8)
      .map((b) => ({
        busLabel: b.label,
        registration: b.registrationNumber,
        routeCode: rtMap[b.routeId]?.code,
        destination: b.destinationName,
        operator: opMap[b.operatorId]?.shortName,
        gpsStatus: b.gpsStatus,
        dataSource: b.dataSource,
        speedKmh: b.speedKmh,
        lastGpsUpdate: b.lastGpsUpdateIso,
        statusNote: b.statusNote,
        occupancyMode: b.occupancy.dataMode,
        crowdLevel: b.occupancy.crowdLevel,
        availableSeats: b.occupancy.availableSeats,
        totalSeats: b.occupancy.totalSeats,
        occupancyDisclaimer: b.occupancy.disclaimer,
      }));
    return {
      dataNotice: 'DEMO_SAMPLE buses and timetables represent sample Karnataka schedules across 31 districts unless marked DRIVER_DEVICE_GPS.',
      routes: matchedRoutes.map((r) => ({
        code: r.code,
        name: r.name,
        region: r.region,
        serviceType: r.serviceType,
        operator: opMap[r.operatorId]?.name,
        baseFareInr: r.baseFareInr,
        firstBus: r.firstBusTime,
        lastBus: r.lastBusTime,
        durationMinutes: r.durationMinutes,
        frequencyMinutes: r.frequencyMinutes,
        departures: r.departures ?? [],
        isElectric: r.isElectric,
      })),
      buses: matchedBuses,
    };
  }

  if (name === 'getStopDepartures') {
    const stop = matchStop(stops, String(args.stopQuery || ''));
    if (!stop) {
      return {
        found: false,
        message: `No Karnataka stop matched "${String(args.stopQuery || '')}". Available hubs include: Bengaluru Majestic, Mysuru, Mangaluru, Udupi, Hubballi, Dharwad, Belagavi, Kalaburagi, Bidar, Ballari, Hosapete, Shivamogga, Hassan, Madikeri, Vijayapura, Karwar.`,
      };
    }
    const arrivals = buses
      .filter((b) => rtMap[b.routeId]?.stops.some((st) => st.stopId === stop.id))
      .map((b) => {
        const rt = rtMap[b.routeId];
        const op = opMap[b.operatorId];
        const est = estimateBusArrival(b, rt, stop, op);
        return {
          ...est,
          fareSampleToTerminalInr: calculateFare(rt, stop.id, rt.toStopId),
        };
      })
      .sort((a, b) => (a.etaMinutes ?? 999) - (b.etaMinutes ?? 999));

    return {
      found: true,
      stopName: stop.name,
      landmark: stop.landmark,
      arrivals,
    };
  }

  if (name === 'planJourney') {
    const origin = matchStop(stops, String(args.origin || ''));
    const dest = matchStop(stops, String(args.destination || ''));
    if (!origin || !dest) {
      return {
        found: false,
        message: 'Could not resolve one or both stops in our Mysuru sample dataset.',
        resolvedOrigin: origin?.name ?? null,
        resolvedDestination: dest?.name ?? null,
      };
    }
    const plans = planJourneys(origin.id, dest.id, stops, routes, buses, operators);
    return {
      found: true,
      origin: origin.name,
      destination: dest.name,
      plans,
    };
  }

  if (name === 'getServiceDisruptions') {
    return {
      activeDisruptions: disruptions.filter((d) => d.active),
    };
  }

  return { error: `Unknown tool: ${name}` };
}

export async function runTransitAssistant(params: {
  message: string;
  language: SupportedLanguage;
  ctx: TransitContextProvider;
}): Promise<{ reply: string; toolsUsed: string[] }> {
  const languageName =
    params.language === 'kn' ? 'Kannada (ಕನ್ನಡ)' : params.language === 'hi' ? 'Hindi (हिन्दी)' : 'English';

  const systemInstruction = `You are the official transit travel assistant for "WHERE IS MY BUS?" covering all 31 districts of Karnataka, India (KSRTC, BMTC, NWKRTC, KKRTC, Mysuru Civic EV, and private operators like VRL/SRS).
ALWAYS reply clearly in ${languageName}. Keep replies concise, helpful, and structured with clean plain lines or short bullets.
CRITICAL TRUTHFULNESS RULES:
1. Only cite routes, stops, departure timetables, bus positions, ETAs, fares, and occupancy returned by your backend tools.
2. NEVER invent bus locations, live timings, fares, or seat counts. If a tool returns unavailable/offline/no match, explicitly state that data is unavailable.
3. Always clearly note when schedules/buses are from representative demo/sample timetables (DEMO_SAMPLE) versus a real Driver GPS device, and clearly distinguish "measured" vs "estimated" vs "unavailable" occupancy. Never infer physical occupancy from ticket sales.
4. For emergencies, remind riders to call 112 (Emergency) or 181 (Women Helpline).`;

  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const toolsUsed: string[] = [];

  const turn1 = await ai.interactions.create({
    model: 'gemini-helium',
    input: params.message,
    system_instruction: systemInstruction,
    tools: TRANSIT_TOOLS,
    store: false,
  });

  const functionCalls = (turn1.steps ?? []).filter(
    (step): step is Extract<typeof step, { type: 'function_call' }> => step.type === 'function_call'
  );

  if (functionCalls.length === 0) {
    return {
      reply:
        turn1.output_text?.trim() ||
        'I could not retrieve an answer right now. Please try asking about a specific Mysuru route or bus stop.',
      toolsUsed,
    };
  }

  const resultSteps = functionCalls.map((call) => {
    toolsUsed.push(call.name);
    const args = (call.arguments ?? {}) as Record<string, unknown>;
    const output = executeTool(call.name, args, params.ctx);
    return {
      type: 'function_result' as const,
      call_id: call.id,
      name: call.name,
      result: JSON.stringify(output),
    };
  });

  const turn2 = await ai.interactions.create({
    model: 'gemini-helium',
    input: [
      { type: 'user_input' as const, content: [{ type: 'text' as const, text: params.message }] },
      ...(turn1.steps ?? []),
      ...resultSteps,
    ],
    system_instruction: systemInstruction,
    tools: TRANSIT_TOOLS,
    store: false,
  });

  return {
    reply:
      turn2.output_text?.trim() ||
      'No further details are available for that query in our current Mysuru transit data.',
    toolsUsed: Array.from(new Set(toolsUsed)),
  };
}
