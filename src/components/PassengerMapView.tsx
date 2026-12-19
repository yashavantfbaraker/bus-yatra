import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Compass,
  Gauge,
  Heart,
  List,
  Map as MapIcon,
  Mic,
  Search,
  Ticket,
  Volume2,
  X,
} from 'lucide-react';
import type {
  BusState,
  BusStop,
  LatLng,
  StopArrivalEstimate,
  SupportedLanguage,
  TransitOperator,
  TransitRoute,
} from '../../server/types.ts';
import { formatRelativeAge, haversineDistanceKm, speakText, UI_STRINGS } from '../lib/i18n.ts';
import { TransitMap } from './TransitMap.tsx';

interface PassengerMapViewProps {
  operators: TransitOperator[];
  stops: BusStop[];
  routes: TransitRoute[];
  buses: BusState[];
  language: SupportedLanguage;
  darkMode: boolean;
  userLocation: LatLng | null;
  favorites: string[];
  onToggleFavorite: (id: string, type: 'stop' | 'route' | 'bus', label: string) => void;
  onRequestLocation: () => void;
  onBookForRoute: (routeId: string, busId: string, fromStopId?: string) => void;
  selectedBusId: string | null;
  selectedStopId: string | null;
  onSelectBus: (busId: string | null) => void;
  onSelectStop: (stopId: string | null) => void;
}

interface BusDetailPayload {
  bus: BusState;
  route: TransitRoute;
  operator: TransitOperator;
  upcomingStops: Array<{
    stopId: string;
    stopName: string;
    landmark: string;
    sequence: number;
    kmFromStart: number;
    etaMinutes: number | null;
    etaConfidence: string;
    etaLabel: string;
    distanceKm: number;
  }>;
}

export function PassengerMapView({
  operators,
  stops,
  routes,
  buses,
  language,
  darkMode,
  userLocation,
  favorites,
  onToggleFavorite,
  onRequestLocation,
  onBookForRoute,
  selectedBusId,
  selectedStopId,
  onSelectBus,
  onSelectStop,
}: PassengerMapViewProps) {
  const s = UI_STRINGS[language];
  const [viewMode, setViewMode] = useState<'map' | 'list'>('map');
  const [query, setQuery] = useState('');
  const [listSection, setListSection] = useState<'buses' | 'stops' | 'routes'>('buses');
  const [operatorFilter, setOperatorFilter] = useState<string>('all');
  const [regionFilter, setRegionFilter] = useState<string>('All Karnataka');
  const [crowdFilter, setCrowdFilter] = useState<string>('all');
  const [maxFareFilter, setMaxFareFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'status' | 'fare' | 'crowd'>('status');
  const [stopArrivals, setStopArrivals] = useState<StopArrivalEstimate[]>([]);
  const [stopLoading, setStopLoading] = useState(false);
  const [busDetail, setBusDetail] = useState<BusDetailPayload | null>(null);
  const [busLoading, setBusLoading] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);

  const opMap = useMemo(() => {
    const m: Record<string, TransitOperator> = {};
    for (const o of operators) m[o.id] = o;
    return m;
  }, [operators]);

  const rtMap = useMemo(() => {
    const m: Record<string, TransitRoute> = {};
    for (const r of routes) m[r.id] = r;
    return m;
  }, [routes]);

  // Fetch stop arrivals when a stop is selected
  useEffect(() => {
    if (!selectedStopId) {
      setStopArrivals([]);
      return;
    }
    let cancelled = false;
    setStopLoading(true);
    fetch(`/api/stops/${encodeURIComponent(selectedStopId)}/arrivals`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setStopArrivals(Array.isArray(data.arrivals) ? data.arrivals : []);
      })
      .catch(() => {
        if (!cancelled) setStopArrivals([]);
      })
      .finally(() => {
        if (!cancelled) setStopLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedStopId]);

  // Fetch bus detail timeline when a bus is selected
  useEffect(() => {
    if (!selectedBusId) {
      setBusDetail(null);
      return;
    }
    let cancelled = false;
    setBusLoading(true);
    fetch(`/api/buses/${encodeURIComponent(selectedBusId)}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.bus) setBusDetail(data);
      })
      .catch(() => {
        if (!cancelled) setBusDetail(null);
      })
      .finally(() => {
        if (!cancelled) setBusLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedBusId]);

  const filteredBuses = useMemo(() => {
    const q = query.trim().toLowerCase();
    return buses
      .filter((b) => {
        const rt = rtMap[b.routeId];
        const op = opMap[b.operatorId];
        if (operatorFilter !== 'all' && b.operatorId !== operatorFilter) return false;
        if (regionFilter !== 'All Karnataka' && rt?.region && rt.region !== regionFilter) return false;
        if (crowdFilter === 'low' && b.occupancy.crowdLevel !== 'low') return false;
        if (crowdFilter === 'seats' && (!b.occupancy.availableSeats || b.occupancy.availableSeats <= 0))
          return false;
        if (maxFareFilter !== 'all' && rt && rt.baseFareInr > Number(maxFareFilter)) return false;
        if (!q) return true;
        return (
          b.label.toLowerCase().includes(q) ||
          b.registrationNumber.toLowerCase().includes(q) ||
          b.destinationName.toLowerCase().includes(q) ||
          (rt?.code.toLowerCase().includes(q) ?? false) ||
          (rt?.name.toLowerCase().includes(q) ?? false) ||
          (rt?.region?.toLowerCase().includes(q) ?? false) ||
          (rt?.serviceType?.toLowerCase().includes(q) ?? false) ||
          (op?.name.toLowerCase().includes(q) ?? false) ||
          (op?.shortName.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'fare') {
          return (rtMap[a.routeId]?.baseFareInr || 0) - (rtMap[b.routeId]?.baseFareInr || 0);
        }
        if (sortBy === 'crowd') {
          return (a.occupancy.crowdPercent ?? 999) - (b.occupancy.crowdPercent ?? 999);
        }
        const rank = (st: string) =>
          st === 'live' ? 0 : st === 'delayed' ? 1 : st === 'stale' ? 2 : 3;
        return rank(a.gpsStatus) - rank(b.gpsStatus);
      });
  }, [buses, query, operatorFilter, regionFilter, crowdFilter, maxFareFilter, sortBy, rtMap, opMap]);

  const filteredStops = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = stops.filter((st) => {
      if (regionFilter !== 'All Karnataka' && st.region && st.region !== regionFilter) return false;
      if (!q) return true;
      return (
        st.name.toLowerCase().includes(q) ||
        st.nameKn.toLowerCase().includes(q) ||
        st.nameHi.toLowerCase().includes(q) ||
        st.landmark.toLowerCase().includes(q) ||
        (st.district?.toLowerCase().includes(q) ?? false) ||
        (st.region?.toLowerCase().includes(q) ?? false) ||
        st.gtfsStopId.toLowerCase().includes(q)
      );
    });
    if (userLocation) {
      return [...list].sort(
        (a, b) =>
          haversineDistanceKm(userLocation.lat, userLocation.lng, a.lat, a.lng) -
          haversineDistanceKm(userLocation.lat, userLocation.lng, b.lat, b.lng)
      );
    }
    return list;
  }, [stops, query, regionFilter, userLocation]);

  const filteredRoutes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return routes.filter((r) => {
      if (operatorFilter !== 'all' && r.operatorId !== operatorFilter) return false;
      if (regionFilter !== 'All Karnataka' && r.region && r.region !== regionFilter) return false;
      if (maxFareFilter !== 'all' && r.baseFareInr > Number(maxFareFilter)) return false;
      if (!q) return true;
      return (
        r.code.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        (r.region?.toLowerCase().includes(q) ?? false) ||
        (r.serviceType?.toLowerCase().includes(q) ?? false) ||
        (opMap[r.operatorId]?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [routes, query, operatorFilter, regionFilter, maxFareFilter, opMap]);

  const selectedStop = selectedStopId ? stops.find((st) => st.id === selectedStopId) : null;
  const selectedBusLive = selectedBusId ? buses.find((b) => b.id === selectedBusId) : null;
  const highlightedRouteId = selectedBusLive?.routeId || (selectedStop ? selectedStop.routeIds[0] : null);

  const handleVoiceSearch = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) return;
    try {
      const rec = new SpeechRec() as {
        lang: string;
        start: () => void;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
      };
      rec.lang = language === 'kn' ? 'kn-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
      setVoiceActive(true);
      rec.onresult = (e) => {
        const text = e.results?.[0]?.[0]?.transcript || '';
        if (text) setQuery(text);
      };
      rec.onend = () => setVoiceActive(false);
      rec.onerror = () => setVoiceActive(false);
      rec.start();
    } catch {
      setVoiceActive(false);
    }
  };

  const renderOccupancyMeter = (bus: BusState) => {
    const occ = bus.occupancy;
    if (occ.dataMode === 'unavailable' || occ.crowdPercent === null) {
      return (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#526171] dark:text-[#93A6B8]">Occupancy unavailable</span>
            <span className="font-mono text-[#526171] dark:text-[#93A6B8]">No sensor</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[#EFF2F5] dark:bg-[#1E2C38]" />
          <p className="text-[11px] text-[#526171] dark:text-[#93A6B8]">{occ.disclaimer}</p>
        </div>
      );
    }
    const barColor =
      occ.crowdLevel === 'low'
        ? 'bg-[#0D7A5F]'
        : occ.crowdLevel === 'moderate'
        ? 'bg-amber-500'
        : occ.crowdLevel === 'high'
        ? 'bg-orange-600'
        : 'bg-[#B91C1C]';

    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-[#0F172A] dark:text-[#E8EFF5] capitalize">
            {occ.crowdLevel} crowd · {occ.dataMode === 'measured' ? 'Measured' : 'Estimated'}
          </span>
          <span className="font-mono tabular-nums text-[#0F172A] dark:text-[#E8EFF5]">
            {occ.crowdPercent}%
          </span>
        </div>
        <div className="h-2 w-full rounded-full bg-[#EFF2F5] dark:bg-[#1E2C38] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${barColor}`}
            style={{ width: `${Math.min(100, occ.crowdPercent)}%` }}
          />
        </div>
        <div className="grid grid-cols-3 gap-2 text-[11px] text-[#526171] dark:text-[#93A6B8] tabular-nums pt-0.5">
          <div>
            Onboard:{' '}
            <strong className="text-[#0F172A] dark:text-[#E8EFF5]">
              {occ.dataMode === 'measured' ? occ.measuredOnboard : occ.estimatedOnboard}/
              {occ.totalCapacity}
            </strong>
          </div>
          <div>
            Seats free:{' '}
            <strong className="text-[#0F172A] dark:text-[#E8EFF5]">
              {occ.availableSeats ?? '—'}
            </strong>
          </div>
          <div>
            Standing:{' '}
            <strong className="text-[#0F172A] dark:text-[#E8EFF5]">
              {occ.standingCount ?? '—'}
            </strong>
          </div>
        </div>
        <p className="text-[11px] text-[#526171] dark:text-[#93A6B8]">{occ.disclaimer}</p>
      </div>
    );
  };

  return (
    <div className="flex flex-col lg:flex-row h-[calc(100vh-100px)] min-h-[600px] border-t border-[#DCE3EA] dark:border-[#233342]">
      {/* Left Discovery / Details Sidebar */}
      <aside className="w-full lg:w-[400px] xl:w-[430px] shrink-0 flex flex-col bg-white dark:bg-[#111B24] border-b lg:border-b-0 lg:border-r border-[#DCE3EA] dark:border-[#233342] overflow-hidden">
        {/* Selected Bus Detail Panel */}
        {selectedBusLive ? (
          <div className="flex flex-col h-full overflow-y-auto scrollbar-thin p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <button
                onClick={() => onSelectBus(null)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#526171] dark:text-[#93A6B8] hover:text-[#0F172A] dark:hover:text-[#E8EFF5]"
              >
                <ArrowLeft className="w-4 h-4" /> Back to results
              </button>
              <div className="flex items-center gap-1">
                <button
                  onClick={() =>
                    speakText(
                      `Bus ${selectedBusLive.label} to ${selectedBusLive.destinationName}. Status is ${selectedBusLive.gpsStatus}. Occupancy is ${selectedBusLive.occupancy.dataMode} at ${selectedBusLive.occupancy.crowdLevel} level.`,
                      language
                    )
                  }
                  aria-label="Announce bus status"
                  className="p-2 rounded-lg hover:bg-[#EFF2F5] dark:hover:bg-[#172430] text-[#526171] dark:text-[#93A6B8]"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
                <button
                  onClick={() =>
                    onToggleFavorite(selectedBusLive.id, 'bus', selectedBusLive.label)
                  }
                  aria-label="Toggle favourite bus"
                  className="p-2 rounded-lg hover:bg-[#EFF2F5] dark:hover:bg-[#172430]"
                >
                  <Heart
                    className={`w-4 h-4 ${
                      favorites.includes(selectedBusLive.id)
                        ? 'fill-rose-600 text-rose-600'
                        : 'text-[#526171] dark:text-[#93A6B8]'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-xl font-bold text-[#0F172A] dark:text-[#E8EFF5] font-display">
                  {selectedBusLive.label}
                </h2>
                <span className="font-mono text-xs text-[#526171] dark:text-[#93A6B8]">
                  {selectedBusLive.registrationNumber}
                </span>
              </div>
              <p className="text-sm text-[#526171] dark:text-[#93A6B8]">
                {opMap[selectedBusLive.operatorId]?.name} · To{' '}
                <strong className="text-[#0F172A] dark:text-[#E8EFF5]">
                  {selectedBusLive.destinationName}
                </strong>
              </p>
              <p className="text-xs text-[#526171] dark:text-[#93A6B8]">
                Source:{' '}
                <span className="font-medium text-[#0F172A] dark:text-[#E8EFF5]">
                  {selectedBusLive.dataSource === 'DRIVER_DEVICE_GPS'
                    ? 'Live Driver Device GPS'
                    : 'Demo Sample Feed'}
                </span>{' '}
                · Signal: <span className="capitalize font-medium">{selectedBusLive.gpsStatus}</span>{' '}
                · Updated {formatRelativeAge(selectedBusLive.lastGpsUpdateIso)}
              </p>
            </div>

            {/* Key Telemetry Strip */}
            <div className="grid grid-cols-3 gap-3 py-3 border-y border-[#DCE3EA] dark:border-[#233342] text-xs">
              <div>
                <div className="text-[#526171] dark:text-[#93A6B8] flex items-center gap-1">
                  <Gauge className="w-3.5 h-3.5" /> Speed
                </div>
                <div className="font-mono font-semibold text-sm text-[#0F172A] dark:text-[#E8EFF5] mt-0.5 tabular-nums">
                  {selectedBusLive.speedKmh !== null ? `${selectedBusLive.speedKmh} km/h` : 'N/A'}
                </div>
              </div>
              <div>
                <div className="text-[#526171] dark:text-[#93A6B8] flex items-center gap-1">
                  <Compass className="w-3.5 h-3.5" /> Heading
                </div>
                <div className="font-mono font-semibold text-sm text-[#0F172A] dark:text-[#E8EFF5] mt-0.5 tabular-nums">
                  {Math.round(selectedBusLive.heading)}°
                </div>
              </div>
              <div>
                <div className="text-[#526171] dark:text-[#93A6B8]">Base Fare</div>
                <div className="font-mono font-semibold text-sm text-[#0F172A] dark:text-[#E8EFF5] mt-0.5 tabular-nums">
                  ₹{rtMap[selectedBusLive.routeId]?.baseFareInr ?? '—'}
                </div>
              </div>
            </div>

            {/* Occupancy Section */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
                Passenger Capacity ({selectedBusLive.occupancy.sensorLabel})
              </h3>
              {renderOccupancyMeter(selectedBusLive)}
            </div>

            {rtMap[selectedBusLive.routeId]?.departures && (
              <div className="space-y-1.5 pt-2 border-t border-[#DCE3EA] dark:border-[#233342]">
                <h3 className="text-xs font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
                  Daily Timetable · {rtMap[selectedBusLive.routeId]?.serviceType || 'Bus Service'}
                </h3>
                <p className="text-[11px] text-[#526171] dark:text-[#93A6B8]">
                  First {rtMap[selectedBusLive.routeId]?.firstBusTime} · Last{' '}
                  {rtMap[selectedBusLive.routeId]?.lastBusTime} · Every{' '}
                  {rtMap[selectedBusLive.routeId]?.frequencyMinutes} min (Sample schedule)
                </p>
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {(rtMap[selectedBusLive.routeId]?.departures || []).slice(0, 14).map((t) => (
                    <span
                      key={t}
                      className="px-1.5 py-0.5 rounded bg-[#EFF2F5] dark:bg-[#172430] font-mono text-[10px] text-[#0F172A] dark:text-[#E8EFF5] tabular-nums"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <button
              onClick={() => onBookForRoute(selectedBusLive.routeId, selectedBusLive.id)}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#0F3D5E] hover:bg-[#0A2D47] dark:bg-[#59A9E6] dark:hover:bg-[#7BC0F2] text-white dark:text-[#0B1218] text-sm font-semibold transition-colors"
            >
              <Ticket className="w-4 h-4" />
              {s.bookTicket} for {rtMap[selectedBusLive.routeId]?.code}
            </button>

            {/* Upcoming Stops Timeline */}
            <div className="space-y-2 pt-2 border-t border-[#DCE3EA] dark:border-[#233342]">
              <h3 className="text-xs font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
                Route Stops & ETA Estimates
              </h3>
              {busLoading ? (
                <div className="space-y-2">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-10 rounded-lg bg-[#EFF2F5] dark:bg-[#172430] animate-pulse"
                    />
                  ))}
                </div>
              ) : (
                <ol className="divide-y divide-[#DCE3EA] dark:divide-[#233342]">
                  {(busDetail?.upcomingStops || []).map((st) => (
                    <li key={st.stopId} className="py-2.5 flex items-center justify-between gap-2">
                      <button
                        onClick={() => {
                          onSelectBus(null);
                          onSelectStop(st.stopId);
                        }}
                        className="text-left min-w-0 hover:underline"
                      >
                        <div className="text-sm font-medium text-[#0F172A] dark:text-[#E8EFF5] truncate">
                          {st.sequence}. {st.stopName}
                        </div>
                        <div className="text-xs text-[#526171] dark:text-[#93A6B8] tabular-nums">
                          {st.kmFromStart} km · {st.distanceKm} km away
                        </div>
                      </button>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-xs font-semibold text-[#0F172A] dark:text-[#E8EFF5] tabular-nums">
                          {st.etaMinutes !== null ? `~${st.etaMinutes} min` : '—'}
                        </div>
                        <div className="text-[11px] text-[#526171] dark:text-[#93A6B8] capitalize">
                          {st.etaConfidence}
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        ) : selectedStop ? (
          /* Selected Stop Details Panel */
          <div className="flex flex-col h-full overflow-y-auto scrollbar-thin p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <button
                onClick={() => onSelectStop(null)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#526171] dark:text-[#93A6B8] hover:text-[#0F172A] dark:hover:text-[#E8EFF5]"
              >
                <ArrowLeft className="w-4 h-4" /> Back to results
              </button>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => {
                    const next = stopArrivals[0];
                    const msg = next
                      ? `${selectedStop.name}. Next bus is ${next.routeCode} to ${next.destinationName}, ${next.etaLabel}.`
                      : `${selectedStop.name}. No active bus predictions available right now.`;
                    speakText(msg, language);
                  }}
                  aria-label="Announce next bus"
                  className="p-2 rounded-lg hover:bg-[#EFF2F5] dark:hover:bg-[#172430] text-[#526171] dark:text-[#93A6B8]"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
                <button
                  onClick={() => onToggleFavorite(selectedStop.id, 'stop', selectedStop.name)}
                  aria-label="Toggle favourite stop"
                  className="p-2 rounded-lg hover:bg-[#EFF2F5] dark:hover:bg-[#172430]"
                >
                  <Heart
                    className={`w-4 h-4 ${
                      favorites.includes(selectedStop.id)
                        ? 'fill-rose-600 text-rose-600'
                        : 'text-[#526171] dark:text-[#93A6B8]'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <h2 className="text-xl font-bold text-[#0F172A] dark:text-[#E8EFF5] font-display">
                {language === 'kn'
                  ? selectedStop.nameKn
                  : language === 'hi'
                  ? selectedStop.nameHi
                  : selectedStop.name}
              </h2>
              <p className="text-xs text-[#526171] dark:text-[#93A6B8]">
                {selectedStop.landmark} · {selectedStop.gtfsStopId}
                {userLocation
                  ? ` · ${haversineDistanceKm(
                      userLocation.lat,
                      userLocation.lng,
                      selectedStop.lat,
                      selectedStop.lng
                    ).toFixed(2)} km away`
                  : ''}
              </p>
              <p className="text-xs text-[#526171] dark:text-[#93A6B8]">
                {selectedStop.district ? `${selectedStop.district} (${selectedStop.region || 'Karnataka'}) · ` : ''}
                {selectedStop.isTerminal ? 'Terminal Hub' : 'Stop'} · Amenities:{' '}
                {selectedStop.amenities.join(', ')}
              </p>
            </div>

            {selectedStop.routeIds.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-[#DCE3EA] dark:border-[#233342]">
                <h3 className="text-xs font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
                  Route Timetables Serving This Hub
                </h3>
                <div className="space-y-2">
                  {selectedStop.routeIds
                    .map((rid) => rtMap[rid])
                    .filter((rt): rt is TransitRoute => Boolean(rt))
                    .slice(0, 6)
                    .map((rt) => (
                      <div
                        key={rt.id}
                        className="p-2 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-[#0F3D5E] dark:text-[#59A9E6]">
                            {rt.code}
                          </span>
                          <span className="font-mono text-[10px] text-[#526171] dark:text-[#93A6B8]">
                            {rt.firstBusTime}–{rt.lastBusTime} · {rt.frequencyMinutes}m
                          </span>
                        </div>
                        <div className="text-[11px] text-[#0F172A] dark:text-[#E8EFF5] truncate">
                          {rt.name}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            <div className="space-y-2 pt-2 border-t border-[#DCE3EA] dark:border-[#233342]">
              <h3 className="text-xs font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
                Upcoming Arrivals
              </h3>
              {stopLoading ? (
                <div className="space-y-2">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-14 rounded-lg bg-[#EFF2F5] dark:bg-[#172430] animate-pulse"
                    />
                  ))}
                </div>
              ) : stopArrivals.length === 0 ? (
                <p className="text-sm text-[#526171] dark:text-[#93A6B8] py-4">
                  No active buses are assigned to this stop right now.
                </p>
              ) : (
                <ul className="divide-y divide-[#DCE3EA] dark:divide-[#233342]">
                  {stopArrivals.map((arr) => (
                    <li key={arr.busId} className="py-3 flex items-center justify-between gap-3">
                      <button
                        onClick={() => {
                          onSelectStop(null);
                          onSelectBus(arr.busId);
                        }}
                        className="text-left min-w-0 flex-1"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#0F3D5E] dark:text-[#59A9E6]">
                            {arr.routeCode}
                          </span>
                          <span className="text-sm font-medium text-[#0F172A] dark:text-[#E8EFF5] truncate">
                            {arr.destinationName}
                          </span>
                        </div>
                        <div className="text-xs text-[#526171] dark:text-[#93A6B8] mt-0.5">
                          {arr.operatorName} · {arr.distanceKm} km · Crowd: {arr.crowdLevel} (
                          {arr.occupancyMode})
                        </div>
                      </button>
                      <div className="text-right shrink-0 space-y-1">
                        <div className="font-mono text-sm font-bold text-[#0F172A] dark:text-[#E8EFF5] tabular-nums">
                          {arr.etaMinutes !== null ? `~${arr.etaMinutes}m` : 'N/A'}
                        </div>
                        <div className="text-[11px] text-[#526171] dark:text-[#93A6B8] capitalize">
                          {arr.gpsStatus} · {arr.etaConfidence}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : (
          /* Default Search & Filter Feed */
          <div className="flex flex-col h-full overflow-hidden">
            <div className="p-4 space-y-3 border-b border-[#DCE3EA] dark:border-[#233342]">
              <div className="relative flex items-center">
                <Search className="w-4 h-4 text-[#526171] dark:text-[#93A6B8] absolute left-3 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={s.searchPlaceholder}
                  aria-label="Search buses, routes, stops, or operators"
                  className="w-full pl-9 pr-16 py-2 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm text-[#0F172A] dark:text-[#E8EFF5] placeholder:text-[#526171] dark:placeholder:text-[#93A6B8]"
                />
                {query && (
                  <button
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                    className="absolute right-9 p-1 text-[#526171] hover:text-[#0F172A] dark:hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  onClick={handleVoiceSearch}
                  aria-label="Voice search"
                  className={`absolute right-2 p-1.5 rounded-md ${
                    voiceActive
                      ? 'bg-[#B91C1C] text-white'
                      : 'text-[#526171] dark:text-[#93A6B8] hover:bg-[#EFF2F5] dark:hover:bg-[#172430]'
                  }`}
                >
                  <Mic className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Segmented Section Tabs */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EFF2F5] dark:bg-[#0B1218]">
                  {(['buses', 'stops', 'routes'] as const).map((sec) => (
                    <button
                      key={sec}
                      onClick={() => setListSection(sec)}
                      className={`px-3 py-1 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                        listSection === sec
                          ? 'bg-white dark:bg-[#172430] text-[#0F172A] dark:text-[#E8EFF5] shadow-sm'
                          : 'text-[#526171] dark:text-[#93A6B8] hover:text-[#0F172A] dark:hover:text-[#E8EFF5]'
                      }`}
                    >
                      {sec === 'routes' ? 'Timetables' : sec}
                    </button>
                  ))}
                </div>

                {/* Mobile/Desktop Map vs List toggle */}
                <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EFF2F5] dark:bg-[#0B1218]">
                  <button
                    onClick={() => setViewMode('map')}
                    aria-label={s.mapView}
                    className={`p-1.5 rounded-md ${
                      viewMode === 'map'
                        ? 'bg-white dark:bg-[#172430] text-[#0F3D5E] dark:text-[#59A9E6] shadow-sm'
                        : 'text-[#526171] dark:text-[#93A6B8]'
                    }`}
                  >
                    <MapIcon className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setViewMode('list')}
                    aria-label={s.listView}
                    className={`p-1.5 rounded-md ${
                      viewMode === 'list'
                        ? 'bg-white dark:bg-[#172430] text-[#0F3D5E] dark:text-[#59A9E6] shadow-sm'
                        : 'text-[#526171] dark:text-[#93A6B8]'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Compact Functional Filters */}
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={regionFilter}
                  onChange={(e) => setRegionFilter(e.target.value)}
                  aria-label="Filter by Karnataka region"
                  className="px-2 py-1.5 rounded-md bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-xs text-[#0F172A] dark:text-[#E8EFF5]"
                >
                  {[
                    'All Karnataka',
                    'Mysuru',
                    'Bengaluru',
                    'Coastal',
                    'North Karnataka',
                    'Kalyana Karnataka',
                    'Malnad',
                    'Central',
                  ].map((reg) => (
                    <option key={reg} value={reg}>
                      {reg === 'All Karnataka' ? 'All Karnataka (31)' : reg}
                    </option>
                  ))}
                </select>
                <select
                  value={operatorFilter}
                  onChange={(e) => setOperatorFilter(e.target.value)}
                  aria-label="Filter by operator"
                  className="px-2 py-1.5 rounded-md bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-xs text-[#0F172A] dark:text-[#E8EFF5]"
                >
                  <option value="all">All Operators</option>
                  {operators.map((op) => (
                    <option key={op.id} value={op.id}>
                      {op.shortName}
                    </option>
                  ))}
                </select>
                <select
                  value={crowdFilter}
                  onChange={(e) => setCrowdFilter(e.target.value)}
                  aria-label="Filter by crowd level"
                  className="px-2 py-1.5 rounded-md bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-xs text-[#0F172A] dark:text-[#E8EFF5]"
                >
                  <option value="all">Any Crowd</option>
                  <option value="low">Low Crowd</option>
                  <option value="seats">Seats Available</option>
                </select>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'status' | 'fare' | 'crowd')}
                  aria-label="Sort buses"
                  className="px-2 py-1.5 rounded-md bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-xs text-[#0F172A] dark:text-[#E8EFF5]"
                >
                  <option value="status">Sort: Freshness</option>
                  <option value="fare">Sort: Fare</option>
                  <option value="crowd">Sort: Crowd</option>
                </select>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[#526171] dark:text-[#93A6B8]">Max fare:</span>
                {(['all', '50', '200', '450'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setMaxFareFilter(f)}
                    className={`px-2 py-0.5 rounded font-mono transition-colors ${
                      maxFareFilter === f
                        ? 'bg-[#0F3D5E] text-white dark:bg-[#59A9E6] dark:text-[#0B1218]'
                        : 'text-[#526171] dark:text-[#93A6B8] hover:bg-[#EFF2F5] dark:hover:bg-[#172430]'
                    }`}
                  >
                    {f === 'all' ? 'Any' : `≤₹${f}`}
                  </button>
                ))}
              </div>
            </div>

            {/* Scrollable Results List */}
            <div className="flex-1 overflow-y-auto scrollbar-thin divide-y divide-[#DCE3EA] dark:divide-[#233342]">
              {listSection === 'buses' &&
                (filteredBuses.length === 0 ? (
                  <p className="p-6 text-sm text-[#526171] dark:text-[#93A6B8]">
                    No buses match your current search and filters.
                  </p>
                ) : (
                  filteredBuses.map((bus) => {
                    const rt = rtMap[bus.routeId];
                    const op = opMap[bus.operatorId];
                    return (
                      <button
                        key={bus.id}
                        onClick={() => {
                          onSelectStop(null);
                          onSelectBus(bus.id);
                        }}
                        className="w-full text-left px-4 py-3.5 hover:bg-[#F7F8FA] dark:hover:bg-[#172430] transition-colors flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span
                              className="font-mono text-xs font-bold text-white px-1.5 py-0.5 rounded"
                              style={{ backgroundColor: rt?.color || '#0F3D5E' }}
                            >
                              {rt?.code || bus.label}
                            </span>
                            <span className="text-sm font-semibold text-[#0F172A] dark:text-[#E8EFF5] truncate">
                              {bus.destinationName}
                            </span>
                          </div>
                          <div className="text-xs text-[#526171] dark:text-[#93A6B8]">
                            {op?.shortName} · {bus.registrationNumber} ·{' '}
                            {bus.dataSource === 'DRIVER_DEVICE_GPS' ? 'Driver GPS' : 'Demo feed'}
                          </div>
                          <div className="text-xs text-[#526171] dark:text-[#93A6B8] capitalize">
                            Signal: {bus.gpsStatus} ({formatRelativeAge(bus.lastGpsUpdateIso)}) ·{' '}
                            Occupancy:{' '}
                            {bus.occupancy.crowdPercent !== null
                              ? `${bus.occupancy.crowdLevel} ${bus.occupancy.crowdPercent}% (${bus.occupancy.dataMode})`
                              : 'unavailable'}
                          </div>
                        </div>
                        <div className="text-right shrink-0 font-mono tabular-nums">
                          <div className="text-sm font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
                            ₹{rt?.baseFareInr ?? '—'}
                          </div>
                          <div className="text-[11px] text-[#526171] dark:text-[#93A6B8]">
                            {bus.speedKmh !== null ? `${bus.speedKmh} km/h` : '—'}
                          </div>
                        </div>
                      </button>
                    );
                  })
                ))}

              {listSection === 'stops' &&
                filteredStops.map((stop) => {
                  const dist = userLocation
                    ? haversineDistanceKm(userLocation.lat, userLocation.lng, stop.lat, stop.lng)
                    : null;
                  return (
                    <button
                      key={stop.id}
                      onClick={() => {
                        onSelectBus(null);
                        onSelectStop(stop.id);
                      }}
                      className="w-full text-left px-4 py-3.5 hover:bg-[#F7F8FA] dark:hover:bg-[#172430] transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#0F172A] dark:text-[#E8EFF5] truncate">
                          {language === 'kn'
                            ? stop.nameKn
                            : language === 'hi'
                            ? stop.nameHi
                            : stop.name}
                        </div>
                        <div className="text-xs text-[#526171] dark:text-[#93A6B8] truncate">
                          {stop.isTerminal ? 'Terminal' : 'Stop'} · {stop.landmark}
                        </div>
                        <div className="text-xs text-[#526171] dark:text-[#93A6B8]">
                          {stop.routeIds.length} routes served
                        </div>
                      </div>
                      <div className="text-right shrink-0 font-mono text-xs text-[#526171] dark:text-[#93A6B8] tabular-nums">
                        {dist !== null ? `${dist.toFixed(1)} km` : stop.gtfsStopId}
                      </div>
                    </button>
                  );
                })}

              {listSection === 'routes' &&
                filteredRoutes.map((rt) => (
                  <button
                    key={rt.id}
                    onClick={() => {
                      const b = buses.find((item) => item.routeId === rt.id);
                      if (b) {
                        onSelectStop(null);
                        onSelectBus(b.id);
                      }
                    }}
                    className="w-full text-left px-4 py-3.5 hover:bg-[#F7F8FA] dark:hover:bg-[#172430] transition-colors space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="font-mono text-xs font-bold text-white px-1.5 py-0.5 rounded shrink-0"
                            style={{ backgroundColor: rt.color }}
                          >
                            {rt.code}
                          </span>
                          <span className="text-sm font-semibold text-[#0F172A] dark:text-[#E8EFF5] truncate">
                            {rt.name}
                          </span>
                        </div>
                        <div className="text-xs text-[#526171] dark:text-[#93A6B8] mt-0.5">
                          {opMap[rt.operatorId]?.shortName} · {rt.serviceType || 'Express'} ·{' '}
                          {rt.region || 'Karnataka'}
                        </div>
                        <div className="text-[11px] text-[#526171] dark:text-[#93A6B8]">
                          First {rt.firstBusTime} – Last {rt.lastBusTime} · Every{' '}
                          {rt.frequencyMinutes} min
                          {rt.durationMinutes
                            ? ` · ~${Math.floor(rt.durationMinutes / 60)}h ${rt.durationMinutes % 60}m`
                            : ''}
                        </div>
                      </div>
                      <div className="font-mono text-sm font-semibold text-[#0F172A] dark:text-[#E8EFF5] shrink-0 tabular-nums">
                        ₹{rt.baseFareInr}+
                      </div>
                    </div>
                    {rt.departures && rt.departures.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {rt.departures.slice(0, 8).map((tm) => (
                          <span
                            key={tm}
                            className="px-1.5 py-0.5 rounded bg-[#EFF2F5] dark:bg-[#172430] font-mono text-[10px] text-[#0F172A] dark:text-[#E8EFF5] tabular-nums"
                          >
                            {tm}
                          </span>
                        ))}
                        {rt.departures.length > 8 && (
                          <span className="px-1.5 py-0.5 font-mono text-[10px] text-[#526171] dark:text-[#93A6B8]">
                            +{rt.departures.length - 8} more
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                ))}
            </div>
          </div>
        )}
      </aside>

      {/* Right Main Map or Expanded List Viewport */}
      <main className="flex-1 min-h-[420px] relative bg-[#EFF2F5] dark:bg-[#0B1218]">
        {viewMode === 'map' ? (
          <TransitMap
            stops={stops}
            routes={routes}
            buses={filteredBuses}
            selectedBusId={selectedBusId}
            selectedStopId={selectedStopId}
            highlightedRouteId={highlightedRouteId}
            userLocation={userLocation}
            darkMode={darkMode}
            activeRegion={regionFilter}
            onRegionChange={setRegionFilter}
            onSelectBus={(id) => {
              onSelectStop(null);
              onSelectBus(id);
            }}
            onSelectStop={(id) => {
              onSelectBus(null);
              onSelectStop(id);
            }}
            onRequestLocation={onRequestLocation}
          />
        ) : (
          <div className="h-full overflow-y-auto p-6 bg-[#F7F8FA] dark:bg-[#0B1218]">
            <div className="max-w-4xl mx-auto space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-[#0F172A] dark:text-[#E8EFF5]">
                  Karnataka Fleet & Timetables ({filteredBuses.length})
                </h2>
                <button
                  onClick={() => setViewMode('map')}
                  className="text-xs font-medium text-[#0F3D5E] dark:text-[#59A9E6] hover:underline"
                >
                  Switch back to Map
                </button>
              </div>
              <div className="overflow-x-auto rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24]">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#DCE3EA] dark:border-[#233342] text-xs text-[#526171] dark:text-[#93A6B8]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Route</th>
                      <th className="px-4 py-3 font-medium">Destination</th>
                      <th className="px-4 py-3 font-medium">Operator</th>
                      <th className="px-4 py-3 font-medium">Signal / Source</th>
                      <th className="px-4 py-3 font-medium">Occupancy</th>
                      <th className="px-4 py-3 font-medium text-right">Fare</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE3EA] dark:divide-[#233342]">
                    {filteredBuses.map((b) => {
                      const rt = rtMap[b.routeId];
                      return (
                        <tr
                          key={b.id}
                          onClick={() => {
                            onSelectBus(b.id);
                            setViewMode('map');
                          }}
                          className="cursor-pointer hover:bg-[#F7F8FA] dark:hover:bg-[#172430]"
                        >
                          <td className="px-4 py-3 font-mono font-semibold text-[#0F3D5E] dark:text-[#59A9E6]">
                            {rt?.code || b.label}
                          </td>
                          <td className="px-4 py-3 text-[#0F172A] dark:text-[#E8EFF5]">
                            {b.destinationName}
                          </td>
                          <td className="px-4 py-3 text-[#526171] dark:text-[#93A6B8]">
                            {opMap[b.operatorId]?.shortName}
                          </td>
                          <td className="px-4 py-3 text-xs capitalize text-[#526171] dark:text-[#93A6B8]">
                            {b.gpsStatus} ·{' '}
                            {b.dataSource === 'DRIVER_DEVICE_GPS' ? 'Driver GPS' : 'Demo'}
                          </td>
                          <td className="px-4 py-3 text-xs tabular-nums text-[#0F172A] dark:text-[#E8EFF5]">
                            {b.occupancy.crowdPercent !== null
                              ? `${b.occupancy.crowdPercent}% ${b.occupancy.crowdLevel} (${b.occupancy.dataMode})`
                              : 'Unavailable'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0F172A] dark:text-[#E8EFF5]">
                            ₹{rt?.baseFareInr ?? '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
