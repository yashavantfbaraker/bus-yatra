import { useState } from 'react';
import { ArrowLeftRight, Bookmark, Bus, Footprints, Ticket } from 'lucide-react';
import type { BusStop, JourneyPlan } from '../../server/types.ts';

interface JourneyPlannerViewProps {
  stops: BusStop[];
  onSaveJourney: (fromId: string, toId: string, label: string) => void;
  onBookLeg: (routeId: string, fromStopId: string, toStopId: string) => void;
  onInspectRouteOnMap: (routeId: string) => void;
}

export function JourneyPlannerView({
  stops,
  onSaveJourney,
  onBookLeg,
  onInspectRouteOnMap,
}: JourneyPlannerViewProps) {
  const [fromStopId, setFromStopId] = useState('stop-railway');
  const [toStopId, setToStopId] = useState('stop-infosys');
  const [sortPref, setSortPref] = useState<'fastest' | 'lowest_fare' | 'shortest'>('fastest');
  const [plans, setPlans] = useState<JourneyPlan[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [hasSearched, setHasSearched] = useState(false);

  const handlePlan = async () => {
    setError('');
    if (fromStopId === toStopId) {
      setError('Please choose different origin and destination stops.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(
        `/api/journeys/plan?from=${encodeURIComponent(fromStopId)}&to=${encodeURIComponent(toStopId)}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not compute journeys');
      setPlans(Array.isArray(data.plans) ? data.plans : []);
      setHasSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  };

  const sortedPlans = [...plans].sort((a, b) => {
    if (sortPref === 'lowest_fare') return a.totalFareInr - b.totalFareInr;
    if (sortPref === 'shortest') return a.totalDistanceKm - b.totalDistanceKm;
    return a.totalDurationMinutes - b.totalDurationMinutes;
  });

  const fromName = stops.find((s) => s.id === fromStopId)?.name || 'Origin';
  const toName = stops.find((s) => s.id === toStopId)?.name || 'Destination';

  return (
    <div className="max-w-5xl mx-auto px-4 lg:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A] dark:text-[#E8EFF5] font-display">
            Journey Planner
          </h1>
          <p className="text-sm text-[#526171] dark:text-[#93A6B8]">
            Find direct and connecting Karnataka & Mysuru bus routes with walking links, transfer points, and fare estimates.
          </p>
        </div>
        <button
          onClick={() => onSaveJourney(fromStopId, toStopId, `${fromName} → ${toName}`)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] text-xs font-medium text-[#0F172A] dark:text-[#E8EFF5] hover:bg-[#EFF2F5] dark:hover:bg-[#172430] whitespace-nowrap shrink-0 self-start"
        >
          <Bookmark className="w-3.5 h-3.5" /> Save Journey
        </button>
      </div>

      {/* Form Panel */}
      <div className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_auto] gap-3 items-end">
          <label className="space-y-1">
            <span className="text-xs font-medium text-[#526171] dark:text-[#93A6B8]">From Stop</span>
            <select
              value={fromStopId}
              onChange={(e) => setFromStopId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm text-[#0F172A] dark:text-[#E8EFF5]"
            >
              {stops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() => {
              const tmp = fromStopId;
              setFromStopId(toStopId);
              setToStopId(tmp);
            }}
            aria-label="Swap origin and destination"
            className="h-10 w-10 rounded-lg border border-[#DCE3EA] dark:border-[#233342] flex items-center justify-center text-[#526171] dark:text-[#93A6B8] hover:bg-[#EFF2F5] dark:hover:bg-[#172430] justify-self-center"
          >
            <ArrowLeftRight className="w-4 h-4" />
          </button>

          <label className="space-y-1">
            <span className="text-xs font-medium text-[#526171] dark:text-[#93A6B8]">To Stop</span>
            <select
              value={toStopId}
              onChange={(e) => setToStopId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm text-[#0F172A] dark:text-[#E8EFF5]"
            >
              {stops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>

          <button
            onClick={handlePlan}
            disabled={loading}
            className="h-10 px-6 rounded-lg bg-[#0F3D5E] hover:bg-[#0A2D47] dark:bg-[#59A9E6] dark:hover:bg-[#7BC0F2] text-white dark:text-[#0B1218] text-sm font-semibold transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            {loading ? 'Searching…' : 'Find Routes'}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#DCE3EA] dark:border-[#233342]">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EFF2F5] dark:bg-[#0B1218]">
            {(
              [
                ['fastest', 'Fastest'],
                ['lowest_fare', 'Lowest Fare'],
                ['shortest', 'Shortest'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                onClick={() => setSortPref(val)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  sortPref === val
                    ? 'bg-white dark:bg-[#172430] text-[#0F172A] dark:text-[#E8EFF5] shadow-sm'
                    : 'text-[#526171] dark:text-[#93A6B8]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 text-xs text-[#526171] dark:text-[#93A6B8]">
            <span>Quick try:</span>
            <button
              onClick={() => {
                setFromStopId('stop-cbs');
                setToStopId('stop-chamundi-top');
              }}
              className="underline hover:text-[#0F172A] dark:hover:text-[#E8EFF5]"
            >
              Palace → Chamundi
            </button>
            <button
              onClick={() => {
                setFromStopId('stop-kuvempunagar');
                setToStopId('stop-krs');
              }}
              className="underline hover:text-[#0F172A] dark:hover:text-[#E8EFF5]"
            >
              Kuvempunagar → KRS
            </button>
          </div>
        </div>

        {error && (
          <p className="text-sm text-[#B91C1C] dark:text-red-400 font-medium" role="alert">
            {error}
          </p>
        )}
      </div>

      {/* Results */}
      {hasSearched && sortedPlans.length === 0 ? (
        <div className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-8 text-center text-sm text-[#526171] dark:text-[#93A6B8]">
          No direct or 1-transfer connecting route found between {fromName} and {toName} in the current Karnataka timetable dataset.
        </div>
      ) : (
        <div className="space-y-4">
          {sortedPlans.map((plan) => (
            <div
              key={plan.id}
              className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-5 space-y-4"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-xs text-[#526171] dark:text-[#93A6B8]">
                    {plan.tags.join(' · ')} · {plan.totalDistanceKm} km
                  </div>
                  <h2 className="text-lg font-bold text-[#0F172A] dark:text-[#E8EFF5] tabular-nums">
                    ~{plan.totalDurationMinutes} min · ₹{plan.totalFareInr}
                  </h2>
                </div>
                {plan.legs.find((l) => l.mode === 'bus' && l.routeId) && (
                  <button
                    onClick={() => {
                      const firstBus = plan.legs.find((l) => l.mode === 'bus' && l.routeId);
                      if (firstBus?.routeId) {
                        onBookLeg(firstBus.routeId, firstBus.fromStopId, firstBus.toStopId);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D5E] hover:bg-[#0A2D47] dark:bg-[#59A9E6] dark:text-[#0B1218] text-white text-xs font-semibold transition-colors"
                  >
                    <Ticket className="w-3.5 h-3.5" />
                    {plan.transfers > 0 ? 'Book First Leg' : 'Book Ticket'}
                  </button>
                )}
              </div>

              <ol className="divide-y divide-[#DCE3EA] dark:divide-[#233342]">
                {plan.legs.map((leg, i) => (
                  <li key={i} className="py-3 flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="mt-0.5 text-[#0F3D5E] dark:text-[#59A9E6]">
                        {leg.mode === 'walk' ? (
                          <Footprints className="w-4 h-4" />
                        ) : (
                          <Bus className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        {leg.mode === 'walk' ? (
                          <div className="text-sm text-[#0F172A] dark:text-[#E8EFF5]">
                            Walk from <strong>{leg.fromStopName}</strong> to{' '}
                            <strong>{leg.toStopName}</strong>
                          </div>
                        ) : (
                          <div className="text-sm text-[#0F172A] dark:text-[#E8EFF5]">
                            Take{' '}
                            <button
                              onClick={() => leg.routeId && onInspectRouteOnMap(leg.routeId)}
                              className="font-mono font-bold text-[#0F3D5E] dark:text-[#59A9E6] hover:underline"
                            >
                              {leg.routeCode}
                            </button>{' '}
                            ({leg.operatorName}) from <strong>{leg.fromStopName}</strong> to{' '}
                            <strong>{leg.toStopName}</strong>
                          </div>
                        )}
                        <div className="text-xs text-[#526171] dark:text-[#93A6B8] mt-0.5">
                          {leg.mode === 'walk'
                            ? `Transfer walking link · ${leg.distanceKm} km`
                            : `${leg.stopsCount} stops · ${leg.distanceKm} km · Crowd: ${leg.crowdLevel} (${leg.occupancyMode})${
                                leg.nextBusEtaMin ? ` · Next bus ~${leg.nextBusEtaMin} min` : ''
                              }`}
                        </div>
                      </div>
                    </div>
                    <div className="text-right font-mono text-xs tabular-nums shrink-0 text-[#526171] dark:text-[#93A6B8]">
                      <div>{leg.durationMinutes} min</div>
                      {leg.fareInr > 0 && (
                        <div className="font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
                          ₹{leg.fareInr}
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
