import { useState } from 'react';
import { Bell, PhoneCall, Share2, ShieldAlert, Star } from 'lucide-react';
import type {
  ComplaintRecord,
  NotificationItem,
  ReviewRecord,
  TransitRoute,
} from '../../server/types.ts';

interface SafetyCommunityViewProps {
  userId: string;
  authorLabel: string;
  routes: TransitRoute[];
  reviews: ReviewRecord[];
  complaints: ComplaintRecord[];
  notifications: NotificationItem[];
  favorites: Array<{ id: string; type: string; label: string }>;
  savedJourneys: Array<{ id: string; label: string; fromStopId: string; toStopId: string }>;
  onRefresh: () => void;
  onMarkNotificationsRead: () => void;
  onSelectSavedFavorite: (id: string, type: string) => void;
}

export function SafetyCommunityView({
  userId,
  authorLabel,
  routes,
  reviews,
  complaints,
  notifications,
  favorites,
  savedJourneys,
  onRefresh,
  onMarkNotificationsRead,
  onSelectSavedFavorite,
}: SafetyCommunityViewProps) {
  const [shareConsent, setShareConsent] = useState(false);
  const [shareLink, setShareLink] = useState('');
  const [category, setCategory] = useState<ComplaintRecord['category']>('delay');
  const [busNumber, setBusNumber] = useState('KA-09-F-4412');
  const [description, setDescription] = useState('');
  const [reviewRouteId, setReviewRouteId] = useState(routes[0]?.id || '');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const handleGenerateShareLink = () => {
    if (!shareConsent) {
      setError('Please enable location sharing consent first.');
      return;
    }
    setError('');
    const url = `${window.location.origin}/?share=demo-${Date.now().toString(36)}`;
    setShareLink(url);
    navigator.clipboard?.writeText(url).catch(() => {});
    setNotice('Temporary journey share link copied. Revoke consent anytime to disable.');
  };

  const handleSubmitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/community/complaints', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, category, busNumber, description }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not submit report');
      setDescription('');
      setNotice(`Report ${data.complaint.id} filed and queued for review.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/community/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, authorLabel, routeId: reviewRouteId, rating, comment }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not submit review');
      setComment('');
      setNotice('Thank you! Your review is now visible.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 lg:px-6 py-6 space-y-6">
      <div className="relative rounded-2xl overflow-hidden border border-[#DCE3EA] dark:border-[#233342]">
        <img
          src="/src/assets/images/mysuru_electric_bus_1797671002508.jpg"
          alt="Mysuru electric city transit bus on heritage boulevard"
          referrerPolicy="no-referrer"
          className="w-full h-44 object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex flex-col justify-end p-5 text-white">
          <h1 className="text-2xl font-bold font-display">Safety, Alerts & Community</h1>
          <p className="text-sm text-white/85">
            Share your journey with consent, report delays or lost property, and track alerts for Mysuru routes.
          </p>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-sm text-emerald-900 dark:text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-sm text-red-900 dark:text-red-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Emergency & Journey Share */}
        <div className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-5 space-y-4">
          <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#E8EFF5] flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#B91C1C]" /> Emergency Helplines (India / Mysuru)
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            {[
              ['National Emergency', '112'],
              ['Police Control', '100'],
              ['Ambulance', '108'],
              ['Women Helpline', '181'],
              ['Mysuru KSRTC', '0821-2520853'],
              ['Childline', '1098'],
            ].map(([label, num]) => (
              <a
                key={label}
                href={`tel:${num}`}
                className="flex flex-col p-3 rounded-lg border border-[#DCE3EA] dark:border-[#233342] hover:bg-[#EFF2F5] dark:hover:bg-[#172430] transition-colors"
              >
                <span className="text-[#526171] dark:text-[#93A6B8]">{label}</span>
                <span className="font-mono font-bold text-sm text-[#0F172A] dark:text-[#E8EFF5] mt-0.5 inline-flex items-center gap-1">
                  <PhoneCall className="w-3 h-3 text-[#B91C1C]" /> {num}
                </span>
              </a>
            ))}
          </div>

          <div className="pt-4 border-t border-[#DCE3EA] dark:border-[#233342] space-y-3">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#E8EFF5] flex items-center gap-2">
              <Share2 className="w-4 h-4 text-[#0F3D5E] dark:text-[#59A9E6]" /> Share Journey with Trusted Contact
            </h3>
            <label className="flex items-start gap-2 text-xs text-[#526171] dark:text-[#93A6B8]">
              <input
                type="checkbox"
                checked={shareConsent}
                onChange={(e) => {
                  setShareConsent(e.target.checked);
                  if (!e.target.checked) setShareLink('');
                }}
                className="mt-0.5"
              />
              <span>
                I consent to generating a temporary read-only trip link. My location is never shared publicly without consent.
              </span>
            </label>
            <button
              onClick={handleGenerateShareLink}
              className="px-4 py-2 rounded-lg bg-[#0F3D5E] text-white text-xs font-semibold hover:bg-[#0A2D47] dark:bg-[#59A9E6] dark:text-[#0B1218]"
            >
              Generate Share Link
            </button>
            {shareLink && (
              <p className="text-xs font-mono break-all text-[#0D7A5F] dark:text-emerald-400">
                Active: {shareLink}
              </p>
            )}
          </div>
        </div>

        {/* Notifications + Saved */}
        <div className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#E8EFF5] flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#0F3D5E] dark:text-[#59A9E6]" /> Notifications
            </h2>
            <button
              onClick={onMarkNotificationsRead}
              className="text-xs text-[#0F3D5E] dark:text-[#59A9E6] hover:underline"
            >
              Mark all read
            </button>
          </div>
          <ul className="divide-y divide-[#DCE3EA] dark:divide-[#233342] max-h-52 overflow-y-auto scrollbar-thin">
            {notifications.map((n) => (
              <li key={n.id} className={`py-2.5 text-xs ${n.read ? 'opacity-65' : ''}`}>
                <div className="font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
                  {n.title} <span className="font-normal text-[#526171] dark:text-[#93A6B8]">· {n.category}</span>
                </div>
                <p className="text-[#526171] dark:text-[#93A6B8] mt-0.5">{n.body}</p>
              </li>
            ))}
          </ul>

          <div className="pt-3 border-t border-[#DCE3EA] dark:border-[#233342] space-y-2">
            <h3 className="text-xs font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
              Favourites ({favorites.length}) & Saved Journeys ({savedJourneys.length})
            </h3>
            {favorites.length === 0 && savedJourneys.length === 0 ? (
              <p className="text-xs text-[#526171] dark:text-[#93A6B8]">
                Star any stop/bus on the map or save a route in Journey Planner to pin it here.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {favorites.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => onSelectSavedFavorite(f.id, f.type)}
                    className="px-2.5 py-1 rounded-md bg-[#EFF2F5] dark:bg-[#172430] text-xs text-[#0F172A] dark:text-[#E8EFF5]"
                  >
                    {f.label}
                  </button>
                ))}
                {savedJourneys.map((j) => (
                  <span
                    key={j.id}
                    className="px-2.5 py-1 rounded-md border border-[#DCE3EA] dark:border-[#233342] text-xs text-[#526171] dark:text-[#93A6B8]"
                  >
                    {j.label}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Complaints & Reviews */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSubmitComplaint}
          className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-5 space-y-3"
        >
          <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
            Report Delay, Crowd, Safety or Lost Property
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ComplaintRecord['category'])}
              className="px-3 py-2 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm"
            >
              <option value="delay">Delay</option>
              <option value="overcrowding">Overcrowding</option>
              <option value="lost_property">Lost Property</option>
              <option value="safety">Safety Concern</option>
              <option value="cleanliness">Cleanliness</option>
              <option value="other">Other</option>
            </select>
            <input
              type="text"
              value={busNumber}
              onChange={(e) => setBusNumber(e.target.value)}
              placeholder="Bus registration"
              className="px-3 py-2 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm font-mono"
            />
          </div>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe what happened, stop name, and approximate time…"
            className="w-full px-3 py-2 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-[#0F3D5E] text-white text-xs font-semibold hover:bg-[#0A2D47] dark:bg-[#59A9E6] dark:text-[#0B1218]"
          >
            Submit Report
          </button>

          <div className="pt-3 border-t border-[#DCE3EA] dark:border-[#233342] space-y-2">
            <h3 className="text-xs font-semibold text-[#526171] dark:text-[#93A6B8]">
              Recent Reports ({complaints.length})
            </h3>
            {complaints.slice(0, 4).map((c) => (
              <div key={c.id} className="text-xs text-[#526171] dark:text-[#93A6B8]">
                <strong className="text-[#0F172A] dark:text-[#E8EFF5] capitalize">
                  {c.category.replace('_', ' ')}
                </strong>{' '}
                · {c.busNumber} · <span className="capitalize">{c.status}</span> — {c.description}
              </div>
            ))}
          </div>
        </form>

        <form
          onSubmit={handleSubmitReview}
          className="rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-5 space-y-3"
        >
          <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#E8EFF5] flex items-center gap-2">
            <Star className="w-4 h-4 text-amber-500" /> Route Ratings & Reviews
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <select
              value={reviewRouteId}
              onChange={(e) => setReviewRouteId(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm"
            >
              {routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} — {r.name}
                </option>
              ))}
            </select>
            <select
              value={rating}
              onChange={(e) => setRating(Number(e.target.value))}
              className="px-3 py-2 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm"
            >
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} / 5 Stars
                </option>
              ))}
            </select>
          </div>
          <textarea
            rows={3}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Share punctuality, cleanliness, or seating feedback…"
            className="w-full px-3 py-2 rounded-lg bg-[#F7F8FA] dark:bg-[#0B1218] border border-[#DCE3EA] dark:border-[#233342] text-sm"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-[#0F3D5E] text-white text-xs font-semibold hover:bg-[#0A2D47] dark:bg-[#59A9E6] dark:text-[#0B1218]"
          >
            Post Review
          </button>

          <div className="pt-3 border-t border-[#DCE3EA] dark:border-[#233342] space-y-2">
            {reviews.slice(0, 4).map((r) => (
              <div key={r.id} className="text-xs text-[#526171] dark:text-[#93A6B8]">
                <strong className="text-[#0F172A] dark:text-[#E8EFF5]">{r.routeCode}</strong> ·{' '}
                {r.rating}/5 · {r.authorLabel} — {r.comment}
              </div>
            ))}
          </div>
        </form>
      </div>
    </div>
  );
}
