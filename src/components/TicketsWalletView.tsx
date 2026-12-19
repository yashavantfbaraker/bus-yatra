import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode, Receipt, RotateCcw, ShieldCheck, Wallet } from 'lucide-react';
import type {
  BusStop,
  TicketRecord,
  TransitRoute,
  WalletTransactionRecord,
} from '../../server/types.ts';

interface TicketsWalletViewProps {
  userId: string;
  passengerName: string;
  routes: TransitRoute[];
  stops: BusStop[];
  initialBooking?: { routeId: string; busId?: string; fromStopId?: string; toStopId?: string } | null;
  onClearInitialBooking: () => void;
  onTicketUpdated: () => void;
}

const OFFLINE_VAULT_KEY = 'wimb_offline_tickets_v1';

export function TicketsWalletView({
  userId,
  passengerName,
  routes,
  stops,
  initialBooking,
  onClearInitialBooking,
  onTicketUpdated,
}: TicketsWalletViewProps) {
  const [subTab, setSubTab] = useState<'book' | 'tickets' | 'wallet'>('book');
  const [routeId, setRouteId] = useState(initialBooking?.routeId || routes[0]?.id || '');
  const [fromStopId, setFromStopId] = useState(initialBooking?.fromStopId || '');
  const [toStopId, setToStopId] = useState(initialBooking?.toStopId || '');
  const [passengers, setPassengers] = useState(1);
  const [fareEstimate, setFareEstimate] = useState<{
    farePerPassengerInr: number;
    totalFareInr: number;
  } | null>(null);

  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [balanceInr, setBalanceInr] = useState<number>(0);
  const [transactions, setTransactions] = useState<WalletTransactionRecord[]>([]);
  const [topupAmount, setTopupAmount] = useState(200);
  const [topupMethod, setTopupMethod] = useState<'UPI Demo' | 'Card Demo' | 'NetBanking Demo'>(
    'UPI Demo'
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [isOfflineCache, setIsOfflineCache] = useState(false);

  const selectedRoute = routes.find((r) => r.id === routeId) || routes[0];
  const routeStops = selectedRoute
    ? selectedRoute.stops
        .map((rs) => stops.find((st) => st.id === rs.stopId))
        .filter((s): s is BusStop => Boolean(s))
    : [];

  useEffect(() => {
    if (initialBooking?.routeId) {
      setRouteId(initialBooking.routeId);
      if (initialBooking.fromStopId) setFromStopId(initialBooking.fromStopId);
      if (initialBooking.toStopId) setToStopId(initialBooking.toStopId);
      setSubTab('book');
      onClearInitialBooking();
    }
  }, [initialBooking, onClearInitialBooking]);

  useEffect(() => {
    if (routeStops.length >= 2) {
      if (!routeStops.some((s) => s.id === fromStopId)) setFromStopId(routeStops[0].id);
      if (!routeStops.some((s) => s.id === toStopId) || toStopId === fromStopId) {
        setToStopId(routeStops[routeStops.length - 1].id);
      }
    }
  }, [routeId]);

  const loadData = async () => {
    try {
      const [tRes, wRes] = await Promise.all([
        fetch(`/api/tickets?userId=${encodeURIComponent(userId)}`),
        fetch(`/api/wallet?userId=${encodeURIComponent(userId)}`),
      ]);
      const tData = await tRes.json();
      const wData = await wRes.json();
      const fetchedTickets: TicketRecord[] = Array.isArray(tData.tickets) ? tData.tickets : [];
      setTickets(fetchedTickets);
      setBalanceInr(Number(wData.balanceInr || 0));
      setTransactions(Array.isArray(wData.transactions) ? wData.transactions : []);
      setIsOfflineCache(false);
      localStorage.setItem(OFFLINE_VAULT_KEY, JSON.stringify(fetchedTickets));
    } catch {
      // Offline vault fallback for previously issued tickets
      const cached = localStorage.getItem(OFFLINE_VAULT_KEY);
      if (cached) {
        setTickets(JSON.parse(cached) as TicketRecord[]);
        setIsOfflineCache(true);
      }
    }
  };

  useEffect(() => {
    loadData();
  }, [userId]);

  useEffect(() => {
    if (!routeId || !fromStopId || !toStopId || fromStopId === toStopId) {
      setFareEstimate(null);
      return;
    }
    fetch('/api/fare/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ routeId, fromStopId, toStopId, passengers }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (typeof d.totalFareInr === 'number') setFareEstimate(d);
      })
      .catch(() => setFareEstimate(null));
  }, [routeId, fromStopId, toStopId, passengers]);

  // Generate real QR code data URLs locally (works offline too!)
  useEffect(() => {
    tickets.forEach((t) => {
      if (qrMap[t.ticketId]) return;
      QRCode.toDataURL(t.qrPayload, { width: 168, margin: 1 })
        .then((url) => {
          setQrMap((prev) => ({ ...prev, [t.ticketId]: url }));
        })
        .catch(() => {});
    });
  }, [tickets]);

  const handleBookTicket = async () => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const idempotencyKey = `book-${userId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await fetch('/api/tickets/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          passengerName,
          routeId,
          busId: initialBooking?.busId,
          fromStopId,
          toStopId,
          passengers,
          idempotencyKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Booking failed');
      setNotice(`Ticket ${data.ticket.ticketId} issued and cached offline.`);
      await loadData();
      onTicketUpdated();
      setSubTab('tickets');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to book ticket');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelTicket = async (ticketId: string) => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await fetch(`/api/tickets/${encodeURIComponent(ticketId)}/cancel`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Cancellation failed');
      setNotice(`Refunded ₹${data.ticket.refundAmountInr} to your wallet.`);
      await loadData();
      onTicketUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel ticket');
    } finally {
      setBusy(false);
    }
  };

  const handleTopup = async () => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const idempotencyKey = `topup-${userId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await fetch('/api/wallet/topup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          amountInr: Number(topupAmount),
          methodLabel: topupMethod,
          idempotencyKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Top-up failed');
      setBalanceInr(data.balanceInr);
      setTransactions(data.transactions || []);
      setNotice(`Demo gateway webhook verified · Added ₹${topupAmount}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add money');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 lg:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A] dark:text-[#E8EFF5] font-display">
            Ticketing & Wallet
          </h1>
          <p className="text-sm text-[#526171] dark:text-[#93A6B8]">
            HMAC-signed QR tickets stored offline, plus an idempotent demo wallet ledger with no stored card or UPI credentials.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right font-mono tabular-nums">
            <div className="text-[11px] text-[#526171] dark:text-[#93A6B8]">Wallet Balance</div>
            <div className="text-lg font-bold text-[#0F3D5E] dark:text-[#59A9E6]">
              ₹{balanceInr}
            </div>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EFF2F5] dark:bg-[#111B24] border border-[#DCE3EA] dark:border-[#233342]">
            {(
              [
                ['book', 'Book'],
                ['tickets', `My Tickets (${tickets.length})`],
                ['wallet', 'Wallet'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setSubTab(k)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  subTab === k
                    ? 'bg-white dark:bg-[#172430] text-[#0F172A] dark:text-[#E8EFF5] shadow-sm'
                    : 'text-[#526171] dark:text-[#93A6B8]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-2.5 text-sm text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-4 py-2.5 text-sm text-red-900 dark:text-red-200"
        >
          {error}
        </div>
      )}

      {subTab === 'book' && (
        <div className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="space-y-1">
              <span className="text-xs font-medium text-[#526171] dark:text-[#93A6B8]">Route</span>
              <select
                value={routeId}
                onChange={(e) => setRouteId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm text-[#0F172A] dark:text-[#E8EFF5]"
              >
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.code} — {r.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-[#526171] dark:text-[#93A6B8]">
                Passengers (1–10)
              </span>
              <input
                type="number"
                min={1}
                max={10}
                value={passengers}
                onChange={(e) => setPassengers(Math.max(1, Math.min(10, Number(e.target.value))))}
                className="w-full px-3 py-2.5 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm font-mono text-[#0F172A] dark:text-[#E8EFF5]"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-[#526171] dark:text-[#93A6B8]">
                Boarding Stop
              </span>
              <select
                value={fromStopId}
                onChange={(e) => setFromStopId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm text-[#0F172A] dark:text-[#E8EFF5]"
              >
                {routeStops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-[#526171] dark:text-[#93A6B8]">
                Destination Stop
              </span>
              <select
                value={toStopId}
                onChange={(e) => setToStopId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm text-[#0F172A] dark:text-[#E8EFF5]"
              >
                {routeStops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-[#DCE3EA] dark:border-[#233342]">
            <div className="space-y-0.5">
              <div className="text-xs text-[#526171] dark:text-[#93A6B8]">
                Operator-approved fare · 90% refundable before conductor validation
              </div>
              <div className="font-mono text-2xl font-bold text-[#0F172A] dark:text-[#E8EFF5] tabular-nums">
                {fareEstimate ? `₹${fareEstimate.totalFareInr}` : '—'}
                {fareEstimate && passengers > 1 && (
                  <span className="text-xs font-normal text-[#526171] dark:text-[#93A6B8] ml-2">
                    (₹{fareEstimate.farePerPassengerInr} × {passengers})
                  </span>
                )}
              </div>
            </div>
            <button
              onClick={handleBookTicket}
              disabled={busy || !fareEstimate}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-[#0F3D5E] hover:bg-[#0A2D47] dark:bg-[#59A9E6] dark:hover:bg-[#7BC0F2] text-white dark:text-[#0B1218] text-sm font-semibold transition-colors disabled:opacity-60"
            >
              <QrCode className="w-4 h-4" />
              {busy ? 'Issuing Ticket…' : 'Pay from Wallet & Issue QR'}
            </button>
          </div>
        </div>
      )}

      {subTab === 'tickets' && (
        <div className="space-y-4">
          {isOfflineCache && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              Displaying offline cached tickets from your device vault.
            </p>
          )}
          {tickets.length === 0 ? (
            <div className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-8 text-center text-sm text-[#526171] dark:text-[#93A6B8]">
              No tickets booked yet. Select a Mysuru route under Book to issue your first signed QR ticket.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {tickets.map((t) => (
                <div
                  key={t.ticketId}
                  className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-5 flex gap-4"
                >
                  <div className="shrink-0 flex flex-col items-center gap-2">
                    {qrMap[t.ticketId] ? (
                      <img
                        src={qrMap[t.ticketId]}
                        alt={`QR code for ticket ${t.ticketId}`}
                        className="w-32 h-32 rounded-lg border border-[#DCE3EA] bg-white p-1"
                      />
                    ) : (
                      <div className="w-32 h-32 rounded-lg bg-[#EFF2F5] dark:bg-[#172430] animate-pulse" />
                    )}
                    <span className="font-mono text-[11px] font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
                      {t.ticketId}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
                    <div className="space-y-1">
                      <div className="text-xs text-[#526171] dark:text-[#93A6B8] capitalize">
                        Status: <strong className="text-[#0F172A] dark:text-[#E8EFF5]">{t.status}</strong>{' '}
                        · {t.routeCode}
                      </div>
                      <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#E8EFF5]">
                        {t.fromStopName} → {t.toStopName}
                      </h3>
                      <p className="text-xs text-[#526171] dark:text-[#93A6B8] tabular-nums">
                        {t.operatorName} · {t.passengers} pax · ₹{t.totalFare}
                      </p>
                      <p className="text-[11px] text-[#526171] dark:text-[#93A6B8]">
                        Valid until {new Date(t.validUntilIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </p>
                      {t.validatedAtIso && (
                        <p className="text-[11px] text-[#0D7A5F] dark:text-emerald-400">
                          Validated by {t.validatedBy}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {t.status === 'active' && (
                        <button
                          onClick={() => handleCancelTicket(t.ticketId)}
                          disabled={busy}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#DCE3EA] dark:border-[#233342] text-xs font-medium text-[#B91C1C] dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <RotateCcw className="w-3 h-3" /> Cancel (₹{t.refundAmountInr} refund)
                        </button>
                      )}
                      <button
                        onClick={() => {
                          navigator.clipboard?.writeText(t.qrPayload).catch(() => {});
                          setNotice(`Copied signed token for ${t.ticketId} (paste into Conductor Console to test).`);
                        }}
                        className="px-2.5 py-1.5 rounded-md bg-[#EFF2F5] dark:bg-[#172430] text-xs font-medium text-[#0F172A] dark:text-[#E8EFF5]"
                      >
                        Copy Token
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'wallet' && (
        <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-6">
          <div className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-5 space-y-4 h-fit">
            <div className="flex items-center gap-2 text-[#0F3D5E] dark:text-[#59A9E6]">
              <Wallet className="w-5 h-5" />
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
                Add Money (Demo Gateway)
              </h2>
            </div>
            <p className="text-xs text-[#526171] dark:text-[#93A6B8]">
              Simulated gateway with HMAC webhook verification. Never enter real card numbers, CVVs, or UPI PINs.
            </p>
            <div className="flex gap-2">
              {[100, 200, 500].map((amt) => (
                <button
                  key={amt}
                  onClick={() => setTopupAmount(amt)}
                  className={`flex-1 py-2 rounded-lg font-mono text-xs font-semibold border transition-colors ${
                    topupAmount === amt
                      ? 'bg-[#0F3D5E] text-white border-[#0F3D5E] dark:bg-[#59A9E6] dark:text-[#0B1218]'
                      : 'border-[#DCE3EA] dark:border-[#233342] text-[#0F172A] dark:text-[#E8EFF5]'
                  }`}
                >
                  +₹{amt}
                </button>
              ))}
            </div>
            <select
              value={topupMethod}
              onChange={(e) =>
                setTopupMethod(e.target.value as 'UPI Demo' | 'Card Demo' | 'NetBanking Demo')
              }
              className="w-full px-3 py-2 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm text-[#0F172A] dark:text-[#E8EFF5]"
            >
              <option value="UPI Demo">UPI (Demo Verified Webhook)</option>
              <option value="Card Demo">Card (Demo Verified Webhook)</option>
              <option value="NetBanking Demo">NetBanking (Demo Verified Webhook)</option>
            </select>
            <button
              onClick={handleTopup}
              disabled={busy}
              className="w-full py-2.5 rounded-lg bg-[#0F3D5E] hover:bg-[#0A2D47] dark:bg-[#59A9E6] dark:text-[#0B1218] text-white text-sm font-semibold transition-colors disabled:opacity-60"
            >
              {busy ? 'Processing…' : `Add ₹${topupAmount} to Demo Wallet`}
            </button>
          </div>

          <div className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#DCE3EA] dark:border-[#233342] flex items-center gap-2">
              <Receipt className="w-4 h-4 text-[#526171] dark:text-[#93A6B8]" />
              <h2 className="text-sm font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
                Transaction Ledger & Receipts
              </h2>
            </div>
            <div className="divide-y divide-[#DCE3EA] dark:divide-[#233342]">
              {transactions.map((tx) => (
                <div key={tx.txId} className="px-5 py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#0F172A] dark:text-[#E8EFF5] truncate">
                      {tx.reference}
                    </div>
                    <div className="text-xs text-[#526171] dark:text-[#93A6B8]">
                      {tx.receiptId} · {tx.gatewayLabel} ·{' '}
                      {new Date(tx.createdAtIso).toLocaleString()}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div
                      className={`text-sm font-semibold ${
                        tx.txType === 'ticket_debit'
                          ? 'text-[#B91C1C] dark:text-red-400'
                          : 'text-[#0D7A5F] dark:text-emerald-400'
                      }`}
                    >
                      {tx.txType === 'ticket_debit' ? '-' : '+'}₹{tx.amountInr}
                    </div>
                    <div className="text-[11px] text-[#526171] dark:text-[#93A6B8]">
                      Bal ₹{tx.balanceAfterInr}
                    </div>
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
