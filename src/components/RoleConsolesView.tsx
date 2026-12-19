import { useEffect, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Bus,
  CheckCircle2,
  QrCode,
  Radio,
  Shield,
  Users,
} from 'lucide-react';
import type {
  AuditLogRecord,
  BusState,
  ComplaintRecord,
  ServiceDisruptionRecord,
  TicketRecord,
  TransitOperator,
  TransitRoute,
} from '../../server/types.ts';
import { formatRelativeAge } from '../lib/i18n.ts';

interface RoleConsolesViewProps {
  operators: TransitOperator[];
  routes: TransitRoute[];
  buses: BusState[];
  disruptions: ServiceDisruptionRecord[];
  complaints: ComplaintRecord[];
  auditLogs: AuditLogRecord[];
  actorName: string;
  onRefresh: () => void;
}

export function RoleConsolesView({
  operators,
  routes,
  buses,
  disruptions,
  complaints,
  auditLogs,
  actorName,
  onRefresh,
}: RoleConsolesViewProps) {
  const [roleTab, setRoleTab] = useState<'driver' | 'conductor' | 'operator' | 'admin'>('driver');
  const [selectedBusId, setSelectedBusId] = useState(buses[0]?.id || '');
  const [gpsSharing, setGpsSharing] = useState(false);
  const [gpsConsent, setGpsConsent] = useState(false);
  const watchRef = useRef<number | null>(null);

  const [scanToken, setScanToken] = useState('');
  const [scanResult, setScanResult] = useState<{
    valid: boolean;
    message: string;
  } | null>(null);
  const [conductorTickets, setConductorTickets] = useState<TicketRecord[]>([]);

  const [disRouteId, setDisRouteId] = useState(routes[0]?.id || '');
  const [disSeverity, setDisSeverity] = useState<ServiceDisruptionRecord['severity']>('delay');
  const [disMessage, setDisMessage] = useState('');
  const [sensorReading, setSensorReading] = useState<string>('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const selectedBus = buses.find((b) => b.id === selectedBusId) || buses[0];

  const loadConductorTickets = () => {
    fetch('/api/tickets?scope=conductor')
      .then((r) => r.json())
      .then((d) => setConductorTickets(Array.isArray(d.tickets) ? d.tickets : []))
      .catch(() => {});
  };

  useEffect(() => {
    if (roleTab === 'conductor') loadConductorTickets();
  }, [roleTab]);

  // Real browser geolocation streaming for Driver Console (requires explicit consent)
  const toggleDriverGps = () => {
    if (gpsSharing) {
      if (watchRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchRef.current);
      }
      watchRef.current = null;
      setGpsSharing(false);
      setFeedback('Driver GPS sharing stopped.');
      return;
    }
    if (!gpsConsent) {
      setError('Confirm driver GPS consent before broadcasting coordinates.');
      return;
    }
    if (!navigator.geolocation) {
      setError('Geolocation API is unavailable in this browser.');
      return;
    }
    setError('');
    setGpsSharing(true);
    setFeedback('Broadcasting authorized device GPS to the live map…');
    watchRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        try {
          await fetch('/api/driver/gps', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              busId: selectedBus.id,
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              heading: pos.coords.heading ?? 0,
              speedKmh:
                typeof pos.coords.speed === 'number' && pos.coords.speed >= 0
                  ? Math.round(pos.coords.speed * 3.6)
                  : null,
              consentConfirmed: true,
              driverLabel: actorName,
            }),
          });
          onRefresh();
        } catch {
          // silently retain watch; offline handling shown
        }
      },
      (err) => {
        setError(`GPS permission/signal error: ${err.message}`);
        setGpsSharing(false);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
  };

  useEffect(() => {
    return () => {
      if (watchRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchRef.current);
      }
    };
  }, []);

  const handleDriverAction = async (
    action: 'start' | 'end' | 'on_time' | 'delayed' | 'breakdown' | 'emergency'
  ) => {
    setError('');
    try {
      const res = await fetch('/api/driver/trip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ busId: selectedBus.id, action, driverLabel: actorName }),
      });
      if (!res.ok) throw new Error('Trip update failed');
      setFeedback(`Updated ${selectedBus.label}: ${action.replace('_', ' ')}`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleValidateQr = async (tokenOverride?: string) => {
    const token = (tokenOverride ?? scanToken).trim();
    if (!token) return;
    setScanResult(null);
    setError('');
    try {
      const res = await fetch('/api/conductor/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          qrToken: token,
          conductorLabel: actorName,
          busId: selectedBus?.id,
        }),
      });
      const data = await res.json();
      setScanResult({ valid: Boolean(data.valid), message: data.message });
      loadConductorTickets();
      onRefresh();
    } catch {
      setError('Validation request failed.');
    }
  };

  const handleOccupancyUpdate = async (boardDelta: number, alightDelta: number, useSensor = false) => {
    setError('');
    try {
      const res = await fetch('/api/conductor/occupancy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          busId: selectedBus.id,
          boardDelta,
          alightDelta,
          measuredSensorReading: useSensor && sensorReading !== '' ? Number(sensorReading) : undefined,
          conductorLabel: actorName,
        }),
      });
      if (!res.ok) throw new Error('Could not update occupancy');
      setFeedback('Passenger occupancy record updated.');
      if (useSensor) setSensorReading('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handlePublishDisruption = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await fetch('/api/operator/disruptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          routeId: disRouteId,
          severity: disSeverity,
          message: disMessage,
          createdBy: actorName,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to publish advisory');
      setDisMessage('');
      setFeedback(`Published live advisory for route ${data.disruption.routeCode}.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Publish failed');
    }
  };

  const handleToggleDisruption = async (id: string, active: boolean) => {
    await fetch(`/api/operator/disruptions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active }),
    });
    onRefresh();
  };

  const handleToggleOperator = async (id: string, approved: boolean) => {
    await fetch(`/api/admin/operators/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approved }),
    });
    onRefresh();
  };

  const handleComplaintStatus = async (id: string, status: ComplaintRecord['status']) => {
    await fetch(`/api/admin/complaints/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    onRefresh();
  };

  const chartData = buses.map((b) => ({
    name: b.label,
    occupancy: b.occupancy.crowdPercent ?? 0,
    boardings: b.occupancy.validatedBoardings,
  }));

  return (
    <div className="max-w-6xl mx-auto px-4 lg:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A] dark:text-[#E8EFF5] font-display">
            Operations & Staff Consoles
          </h1>
          <p className="text-sm text-[#526171] dark:text-[#93A6B8]">
            Role-based interfaces for Driver, Conductor, Operator, and Platform Admin workflows.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#EFF2F5] dark:bg-[#111B24] border border-[#DCE3EA] dark:border-[#233342]">
          {(
            [
              ['driver', 'Driver'],
              ['conductor', 'Conductor'],
              ['operator', 'Operator'],
              ['admin', 'Admin'],
            ] as const
          ).map(([tab, label]) => (
            <button
              key={tab}
              onClick={() => setRoleTab(tab)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                roleTab === tab
                  ? 'bg-white dark:bg-[#172430] text-[#0F3D5E] dark:text-[#59A9E6] shadow-sm'
                  : 'text-[#526171] dark:text-[#93A6B8]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2 text-sm text-emerald-900 dark:text-emerald-200">
          {feedback}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-4 py-2 text-sm text-red-900 dark:text-red-200">
          {error}
        </div>
      )}

      {/* === DRIVER CONSOLE === */}
      {roleTab === 'driver' && selectedBus && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#E8EFF5] flex items-center gap-2">
                <Radio className="w-4 h-4 text-[#0D7A5F]" /> Assigned Bus & Trip
              </h2>
              <span className="font-mono text-xs text-[#526171] dark:text-[#93A6B8] capitalize">
                {selectedBus.gpsStatus} · {selectedBus.dataSource}
              </span>
            </div>

            <select
              value={selectedBusId}
              onChange={(e) => setSelectedBusId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm font-medium"
            >
              {buses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label} — {b.registrationNumber} ({b.destinationName})
                </option>
              ))}
            </select>

            <p className="text-xs text-[#526171] dark:text-[#93A6B8]">
              Park safely before interacting with trip controls. Last ping:{' '}
              {formatRelativeAge(selectedBus.lastGpsUpdateIso)} · {selectedBus.statusNote}
            </p>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                onClick={() => handleDriverAction('start')}
                className="py-3 rounded-lg bg-[#0D7A5F] text-white text-sm font-semibold hover:opacity-90"
              >
                Start Trip
              </button>
              <button
                onClick={() => handleDriverAction('end')}
                className="py-3 rounded-lg border border-[#DCE3EA] dark:border-[#233342] text-sm font-semibold"
              >
                End Trip
              </button>
              <button
                onClick={() => handleDriverAction('on_time')}
                className="py-2.5 rounded-lg bg-[#EFF2F5] dark:bg-[#172430] text-xs font-semibold"
              >
                Mark On Time
              </button>
              <button
                onClick={() => handleDriverAction('delayed')}
                className="py-2.5 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 text-xs font-semibold"
              >
                Report Delay
              </button>
              <button
                onClick={() => handleDriverAction('breakdown')}
                className="py-2.5 rounded-lg bg-orange-100 dark:bg-orange-950/60 text-orange-900 dark:text-orange-200 text-xs font-semibold"
              >
                Mechanical Issue
              </button>
              <button
                onClick={() => handleDriverAction('emergency')}
                className="py-2.5 rounded-lg bg-[#B91C1C] text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
              >
                <AlertTriangle className="w-3.5 h-3.5" /> Emergency SOS
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-6 space-y-4">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
              Live Device GPS Broadcast
            </h2>
            <p className="text-xs text-[#526171] dark:text-[#93A6B8] leading-relaxed">
              Sharing your browser location replaces the demo sample feed for{' '}
              <strong>{selectedBus.label}</strong> with real GPS telemetry marked as{' '}
              <span className="font-mono">DRIVER_DEVICE_GPS</span> on the passenger map.
            </p>
            <label className="flex items-start gap-2 text-xs text-[#526171] dark:text-[#93A6B8]">
              <input
                type="checkbox"
                checked={gpsConsent}
                onChange={(e) => setGpsConsent(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I consent to transmitting this device&apos;s coordinates while assigned to this trip.
              </span>
            </label>
            <button
              onClick={toggleDriverGps}
              className={`w-full py-3 rounded-lg text-sm font-semibold transition-colors ${
                gpsSharing
                  ? 'bg-[#B91C1C] text-white'
                  : 'bg-[#0F3D5E] text-white dark:bg-[#59A9E6] dark:text-[#0B1218]'
              }`}
            >
              {gpsSharing ? 'Stop GPS Sharing' : 'Start Real Device GPS Sharing'}
            </button>
            <div className="text-xs font-mono text-[#526171] dark:text-[#93A6B8] pt-2 border-t border-[#DCE3EA] dark:border-[#233342]">
              Current position: {selectedBus.lat.toFixed(5)}, {selectedBus.lng.toFixed(5)} · Heading{' '}
              {Math.round(selectedBus.heading)}°
            </div>
          </div>
        </div>
      )}

      {/* === CONDUCTOR CONSOLE === */}
      {roleTab === 'conductor' && selectedBus && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-6 space-y-4">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#E8EFF5] flex items-center gap-2">
              <QrCode className="w-4 h-4 text-[#0F3D5E] dark:text-[#59A9E6]" /> QR Ticket Anti-Replay Validation
            </h2>
            <p className="text-xs text-[#526171] dark:text-[#93A6B8]">
              Paste a signed QR token or Ticket ID (e.g. WIMB-XXXXXXXX). Re-scanning an already validated ticket is blocked automatically.
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={scanToken}
                onChange={(e) => setScanToken(e.target.value)}
                placeholder="Paste QR token or WIMB-ID…"
                className="flex-1 px-3 py-2.5 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm font-mono"
              />
              <button
                onClick={() => handleValidateQr()}
                className="px-4 py-2 rounded-lg bg-[#0F3D5E] text-white text-xs font-semibold dark:bg-[#59A9E6] dark:text-[#0B1218]"
              >
                Validate
              </button>
            </div>
            {scanResult && (
              <div
                className={`rounded-lg px-4 py-3 text-sm font-medium border flex items-center gap-2 ${
                  scanResult.valid
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900 dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-200'
                    : 'bg-red-50 border-red-300 text-red-900 dark:bg-red-950/50 dark:border-red-800 dark:text-red-200'
                }`}
              >
                {scanResult.valid ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{scanResult.message}</span>
              </div>
            )}

            <div className="pt-3 border-t border-[#DCE3EA] dark:border-[#233342] space-y-2">
              <h3 className="text-xs font-semibold text-[#526171] dark:text-[#93A6B8]">
                Issued Tickets in Session ({conductorTickets.length})
              </h3>
              {conductorTickets.length === 0 ? (
                <p className="text-xs text-[#526171] dark:text-[#93A6B8]">
                  Book a ticket under Tickets to test live validation and duplicate replay blocking here.
                </p>
              ) : (
                <ul className="divide-y divide-[#DCE3EA] dark:divide-[#233342] max-h-48 overflow-y-auto">
                  {conductorTickets.map((t) => (
                    <li key={t.ticketId} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="font-mono font-semibold">{t.ticketId}</span> · {t.routeCode} ·{' '}
                        <span className="capitalize">{t.status}</span>
                      </div>
                      <button
                        onClick={() => handleValidateQr(t.qrPayload)}
                        className="px-2.5 py-1 rounded bg-[#EFF2F5] dark:bg-[#172430] font-medium hover:underline"
                      >
                        Scan QR
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-6 space-y-4">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#E8EFF5] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#0D7A5F]" /> Boarding / Alighting & Sensor Desk
            </h2>
            <select
              value={selectedBusId}
              onChange={(e) => setSelectedBusId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm"
            >
              {buses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label} · {b.occupancy.dataMode}
                </option>
              ))}
            </select>
            <div className="text-xs text-[#526171] dark:text-[#93A6B8] tabular-nums space-y-1">
              <div>
                Mode: <strong className="capitalize">{selectedBus.occupancy.dataMode}</strong> ·
                Crowd: <strong className="capitalize">{selectedBus.occupancy.crowdLevel}</strong>{' '}
                ({selectedBus.occupancy.crowdPercent ?? '—'}%)
              </div>
              <div>
                Validated boardings: <strong>{selectedBus.occupancy.validatedBoardings}</strong> ·
                Alightings: <strong>{selectedBus.occupancy.validatedAlightings}</strong>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => handleOccupancyUpdate(1, 0)}
                className="py-2.5 rounded-lg bg-[#0D7A5F] text-white text-xs font-semibold"
              >
                +1 Boarding
              </button>
              <button
                onClick={() => handleOccupancyUpdate(0, 1)}
                className="py-2.5 rounded-lg border border-[#DCE3EA] dark:border-[#233342] text-xs font-semibold"
              >
                +1 Alighting
              </button>
            </div>
            <div className="pt-3 border-t border-[#DCE3EA] dark:border-[#233342] flex gap-2">
              <input
                type="number"
                min={0}
                max={120}
                value={sensorReading}
                onChange={(e) => setSensorReading(e.target.value)}
                placeholder="APC sensor headcount"
                className="flex-1 px-3 py-2 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-xs font-mono"
              />
              <button
                onClick={() => handleOccupancyUpdate(0, 0, true)}
                className="px-3 py-2 rounded-lg bg-[#0F3D5E] text-white text-xs font-semibold dark:bg-[#59A9E6] dark:text-[#0B1218]"
              >
                Sync Sensor
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === OPERATOR DASHBOARD === */}
      {roleTab === 'operator' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              ['Total Buses', buses.length],
              ['Live / Delayed', buses.filter((b) => b.gpsStatus === 'live' || b.gpsStatus === 'delayed').length],
              ['Stale / Offline', buses.filter((b) => b.gpsStatus === 'stale' || b.gpsStatus === 'offline').length],
              ['Measured APC Buses', buses.filter((b) => b.occupancy.dataMode === 'measured').length],
            ].map(([label, val]) => (
              <div
                key={String(label)}
                className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-4"
              >
                <div className="text-xs text-[#526171] dark:text-[#93A6B8]">{label}</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-[#E8EFF5] mt-1">
                  {val}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-6">
            <div className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[#0F172A] dark:text-[#E8EFF5] flex items-center gap-2">
                <Bus className="w-4 h-4 text-[#0F3D5E] dark:text-[#59A9E6]" /> Fleet Occupancy % & Validated Boardings
              </h2>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#DCE3EA" opacity={0.4} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="occupancy" name="Crowd %" fill="#0F3D5E" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="boardings" name="Boardings" fill="#0D7A5F" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <form
              onSubmit={handlePublishDisruption}
              className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-5 space-y-3"
            >
              <h2 className="text-sm font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
                Publish Service Disruption
              </h2>
              <select
                value={disRouteId}
                onChange={(e) => setDisRouteId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm"
              >
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.code} — {r.name}
                  </option>
                ))}
              </select>
              <select
                value={disSeverity}
                onChange={(e) =>
                  setDisSeverity(e.target.value as ServiceDisruptionRecord['severity'])
                }
                className="w-full px-3 py-2 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm"
              >
                <option value="info">Info</option>
                <option value="delay">Delay</option>
                <option value="detour">Detour</option>
                <option value="cancelled">Cancelled</option>
              </select>
              <textarea
                rows={2}
                value={disMessage}
                onChange={(e) => setDisMessage(e.target.value)}
                placeholder="Advisory message broadcast via WebSocket…"
                className="w-full px-3 py-2 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#0F3D5E] text-white text-xs font-semibold dark:bg-[#59A9E6] dark:text-[#0B1218]"
              >
                Broadcast Advisory
              </button>

              <div className="pt-2 border-t border-[#DCE3EA] dark:border-[#233342] space-y-2 max-h-36 overflow-y-auto">
                {disruptions.map((d) => (
                  <div key={d.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate">
                      <strong>{d.routeCode}</strong> ({d.severity}): {d.message}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleToggleDisruption(d.id, !d.active)}
                      className="underline shrink-0 text-[#0F3D5E] dark:text-[#59A9E6]"
                    >
                      {d.active ? 'Clear' : 'Reopen'}
                    </button>
                  </div>
                ))}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* === ADMIN CONSOLE === */}
      {roleTab === 'admin' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#E8EFF5] flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#0F3D5E] dark:text-[#59A9E6]" /> Operator Approvals
            </h2>
            <ul className="divide-y divide-[#DCE3EA] dark:divide-[#233342]">
              {operators.map((op) => (
                <li key={op.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <div className="font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
                      {op.name}
                    </div>
                    <div className="text-xs text-[#526171] dark:text-[#93A6B8] capitalize">
                      {op.type} · {op.city}, {op.state} · {op.gtfsFeedLabel}
                    </div>
                  </div>
                  <button
                    onClick={() => handleToggleOperator(op.id, !op.approved)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      op.approved
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800'
                        : 'bg-[#EFF2F5] dark:bg-[#172430]'
                    }`}
                  >
                    {op.approved ? 'Approved' : 'Approve'}
                  </button>
                </li>
              ))}
            </ul>

            <div className="pt-3 border-t border-[#DCE3EA] dark:border-[#233342] space-y-2">
              <h3 className="text-xs font-semibold text-[#526171] dark:text-[#93A6B8]">
                Complaint Moderation ({complaints.length})
              </h3>
              {complaints.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-2 text-xs py-1">
                  <span className="truncate">
                    <strong>{c.busNumber}</strong> · {c.category}: {c.description}
                  </span>
                  <select
                    value={c.status}
                    onChange={(e) =>
                      handleComplaintStatus(c.id, e.target.value as ComplaintRecord['status'])
                    }
                    className="px-2 py-1 rounded border border-[#DCE3EA] dark:border-[#233342] bg-[#F7F8FA] dark:bg-[#0B1218]"
                  >
                    <option value="open">Open</option>
                    <option value="reviewing">Reviewing</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-5 space-y-3">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
              Audit & Security Events ({auditLogs.length})
            </h2>
            <div className="max-h-96 overflow-y-auto scrollbar-thin divide-y divide-[#DCE3EA] dark:divide-[#233342]">
              {auditLogs.map((log) => (
                <div key={log.id} className="py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#0F3D5E] dark:text-[#59A9E6]">
                      {log.action}
                    </span>
                    <span className="text-[#526171] dark:text-[#93A6B8]">
                      {new Date(log.createdAtIso).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="text-[#526171] dark:text-[#93A6B8]">
                    {log.actor} ({log.role}) → {log.target}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
