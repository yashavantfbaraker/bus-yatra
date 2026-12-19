import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  Bot,
  Compass,
  MapPin,
  Moon,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
  Ticket,
} from 'lucide-react';
import type {
  AuditLogRecord,
  BusState,
  BusStop,
  ComplaintRecord,
  LatLng,
  NotificationItem,
  PublicSnapshot,
  ReviewRecord,
  ServiceDisruptionRecord,
  SupportedLanguage,
  TransitOperator,
  TransitRoute,
} from '../server/types.ts';
import { AssistantView } from './components/AssistantView.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { JourneyPlannerView } from './components/JourneyPlannerView.tsx';
import { PassengerMapView } from './components/PassengerMapView.tsx';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallButton.tsx';
import { RoleConsolesView } from './components/RoleConsolesView.tsx';
import { SafetyCommunityView } from './components/SafetyCommunityView.tsx';
import { TicketsWalletView } from './components/TicketsWalletView.tsx';
import { type AppTab, TopBar } from './components/TopBar.tsx';
import {
  auth,
  db,
  ensureUserProfile,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from './lib/firebase.ts';
import { UI_STRINGS } from './lib/i18n.ts';

interface SavedFav {
  id: string;
  type: 'stop' | 'route' | 'bus';
  label: string;
}

interface SavedJourneyItem {
  id: string;
  fromStopId: string;
  toStopId: string;
  label: string;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('map');
  const [language, setLanguage] = useState<SupportedLanguage>('en');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('wimb_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [largeText, setLargeText] = useState(false);
  const [highContrast, setHighContrast] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authError, setAuthError] = useState('');

  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [consentPromptOpen, setConsentPromptOpen] = useState(false);
  const [locationConsent, setLocationConsent] = useState(false);
  const [userLocation, setUserLocation] = useState<LatLng | null>(null);

  // Transit Snapshot State
  const [operators, setOperators] = useState<TransitOperator[]>([]);
  const [stops, setStops] = useState<BusStop[]>([]);
  const [routes, setRoutes] = useState<TransitRoute[]>([]);
  const [buses, setBuses] = useState<BusState[]>([]);
  const [disruptions, setDisruptions] = useState<ServiceDisruptionRecord[]>([]);
  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [selectedBusId, setSelectedBusId] = useState<string | null>(null);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [pendingBooking, setPendingBooking] = useState<{
    routeId: string;
    busId?: string;
    fromStopId?: string;
    toStopId?: string;
  } | null>(null);

  const [favorites, setFavorites] = useState<SavedFav[]>(() => {
    try {
      const raw = localStorage.getItem('wimb_favorites');
      return raw ? (JSON.parse(raw) as SavedFav[]) : [];
    } catch {
      return [];
    }
  });
  const [savedJourneys, setSavedJourneys] = useState<SavedJourneyItem[]>(() => {
    try {
      const raw = localStorage.getItem('wimb_saved_journeys');
      return raw ? (JSON.parse(raw) as SavedJourneyItem[]) : [];
    } catch {
      return [];
    }
  });

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  // Theme & accessibility class sync
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', darkMode);
    root.classList.toggle('large-text', largeText);
    root.classList.toggle('high-contrast', highContrast);
    try {
      localStorage.setItem('wimb_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage quota errors
    }
  }, [darkMode, largeText, highContrast]);

  // Google Maps quota event listener
  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Firebase initialization & connection check
  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Load signed-in user's Firestore favourites & saved journeys
  useEffect(() => {
    if (!authReady || !user) return;
    const uid = user.uid;
    Promise.all([
      getDocs(query(collection(db, 'users', uid, 'favorites'), limit(40))),
      getDocs(query(collection(db, 'users', uid, 'savedJourneys'), limit(25))),
    ])
      .then(([favSnap, jrSnap]) => {
        const loadedFavs: SavedFav[] = [];
        favSnap.forEach((d) => {
          const data = d.data();
          loadedFavs.push({
            id: String(data.itemId || d.id),
            type: (data.itemType as SavedFav['type']) || 'stop',
            label: String(data.label || d.id),
          });
        });
        if (loadedFavs.length > 0) setFavorites(loadedFavs);

        const loadedJ: SavedJourneyItem[] = [];
        jrSnap.forEach((d) => {
          const data = d.data();
          loadedJ.push({
            id: d.id,
            fromStopId: String(data.fromStopId || ''),
            toStopId: String(data.toStopId || ''),
            label: String(data.label || ''),
          });
        });
        if (loadedJ.length > 0) setSavedJourneys(loadedJ);
      })
      .catch((err) => {
        console.warn('Could not sync cloud favourites:', err);
      });
  }, [authReady, user]);

  const applySnapshot = useCallback((snap: PublicSnapshot) => {
    setOperators(snap.operators || []);
    setStops(snap.stops || []);
    setRoutes(snap.routes || []);
    setBuses(snap.buses || []);
    setDisruptions(snap.disruptions || []);
    setReviews(snap.reviews || []);
    setComplaints(snap.complaints || []);
    setNotifications(snap.notifications || []);
    setAuditLogs(snap.auditLogs || []);
    setLoading(false);
    setLoadError('');
  }, []);

  const fetchSnapshot = useCallback(async () => {
    try {
      const res = await fetch('/api/snapshot');
      if (!res.ok) throw new Error('Unable to load transit data');
      const snap = (await res.json()) as PublicSnapshot;
      applySnapshot(snap);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach transit server');
      setLoading(false);
    }
  }, [applySnapshot]);

  // Initial REST snapshot + resilient WebSocket live updates
  useEffect(() => {
    fetchSnapshot();

    let closedByUnmount = false;
    let attempt = 0;

    const connectWs = () => {
      if (closedByUnmount) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as { type: string; payload: unknown };
          if (msg.type === 'snapshot') {
            applySnapshot(msg.payload as PublicSnapshot);
          } else if (msg.type === 'buses:update') {
            const updates = msg.payload as BusState[];
            setBuses((prev) => {
              const map: Record<string, BusState> = {};
              for (const b of prev) map[b.id] = b;
              for (const u of updates) map[u.id] = u;
              return Object.values(map);
            });
          } else if (msg.type === 'disruption:created') {
            const d = msg.payload as ServiceDisruptionRecord;
            setDisruptions((prev) => (prev.some((x) => x.id === d.id) ? prev : [d, ...prev]));
          } else if (msg.type === 'disruption:updated') {
            const d = msg.payload as ServiceDisruptionRecord;
            setDisruptions((prev) => prev.map((x) => (x.id === d.id ? d : x)));
          } else if (msg.type === 'notification:created') {
            const n = msg.payload as NotificationItem;
            setNotifications((prev) => (prev.some((x) => x.id === n.id) ? prev : [n, ...prev]));
          } else if (msg.type === 'audit:created') {
            const a = msg.payload as AuditLogRecord;
            setAuditLogs((prev) => (prev.some((x) => x.id === a.id) ? prev : [a, ...prev]));
          } else if (msg.type === 'complaint:created') {
            const c = msg.payload as ComplaintRecord;
            setComplaints((prev) => (prev.some((x) => x.id === c.id) ? prev : [c, ...prev]));
          } else if (msg.type === 'review:created') {
            const r = msg.payload as ReviewRecord;
            setReviews((prev) => (prev.some((x) => x.id === r.id) ? prev : [r, ...prev]));
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (closedByUnmount) return;
        attempt += 1;
        const waitMs = Math.min(10000, 1000 * Math.pow(1.6, attempt));
        reconnectTimerRef.current = window.setTimeout(connectWs, waitMs);
      };
    };

    connectWs();
    return () => {
      closedByUnmount = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [applySnapshot, fetchSnapshot]);

  const handleToggleFavorite = async (
    itemId: string,
    itemType: 'stop' | 'route' | 'bus',
    label: string
  ) => {
    const exists = favorites.some((f) => f.id === itemId);
    const next = exists
      ? favorites.filter((f) => f.id !== itemId)
      : [{ id: itemId, type: itemType, label }, ...favorites];
    setFavorites(next);
    try {
      localStorage.setItem('wimb_favorites', JSON.stringify(next));
    } catch {
      // ignore
    }

    if (user) {
      const favRef = doc(db, 'users', user.uid, 'favorites', itemId);
      try {
        await ensureUserProfile(user);
        if (exists) {
          await deleteDoc(favRef);
        } else {
          await setDoc(favRef, {
            userId: user.uid,
            itemType,
            itemId,
            label: label.slice(0, 120),
            createdAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(
          err,
          exists ? OperationType.DELETE : OperationType.CREATE,
          `users/${user.uid}/favorites/${itemId}`
        );
      }
    }
  };

  const handleSaveJourney = async (fromStopId: string, toStopId: string, label: string) => {
    const jId = `${fromStopId}-${toStopId}`;
    if (savedJourneys.some((j) => j.id === jId)) return;
    const next = [{ id: jId, fromStopId, toStopId, label }, ...savedJourneys];
    setSavedJourneys(next);
    try {
      localStorage.setItem('wimb_saved_journeys', JSON.stringify(next));
    } catch {
      // ignore
    }
    if (user) {
      try {
        await ensureUserProfile(user);
        await setDoc(doc(db, 'users', user.uid, 'savedJourneys', jId), {
          userId: user.uid,
          fromStopId,
          toStopId,
          label: label.slice(0, 140),
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/savedJourneys/${jId}`);
      }
    }
  };

  const handleRequestLocation = () => {
    if (locationConsent) {
      captureBrowserLocation();
    } else {
      setConsentPromptOpen(true);
    }
  };

  const captureBrowserLocation = () => {
    if (!navigator.geolocation) {
      setLoadError('Geolocation is not supported in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocationConsent(true);
        setConsentPromptOpen(false);
      },
      () => {
        setConsentPromptOpen(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithGoogle();
      setAuthModalOpen(false);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in was cancelled or failed.');
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    setAuthModalOpen(false);
  };

  const handleMarkNotificationsRead = async () => {
    await fetch('/api/notifications/read-all', { method: 'POST' });
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const s = UI_STRINGS[language];
  const unreadCount = notifications.filter((n) => !n.read).length;
  const userId = user?.uid || 'guest-demo';
  const passengerName = user?.displayName || 'Commuter';

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8FA] dark:bg-[#0B1218] text-[#0F172A] dark:text-[#E8EFF5] pb-16 md:pb-0">
      {/* Demo Key Quota Banner */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        language={language}
        user={user}
        onOpenAuth={() => setAuthModalOpen(true)}
        unreadNotifications={unreadCount}
      />

      {/* Compact Workspace Toolbar: Transparent Demo Notice + Quick Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 lg:px-6 py-2 bg-[#EFF2F5] dark:bg-[#0E1821] border-b border-[#DCE3EA] dark:border-[#233342] text-xs">
        <div className="text-[#526171] dark:text-[#93A6B8] truncate">
          {s.demoBanner}
          {disruptions.filter((d) => d.active).length > 0 && (
            <button
              onClick={() => setActiveTab('safety')}
              className="ml-2 text-[#B45309] dark:text-amber-400 font-medium hover:underline"
            >
              · {disruptions.filter((d) => d.active).length} active advisory
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />
          <button
            onClick={() => setActiveTab('safety')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] text-[#0F172A] dark:text-[#E8EFF5] whitespace-nowrap"
          >
            <ShieldAlert className="w-3.5 h-3.5 text-[#B91C1C]" /> Safety{unreadCount > 0 ? ` (${unreadCount})` : ''}
          </button>
          <button
            onClick={() => setDarkMode((d) => !d)}
            aria-label="Toggle dark or light theme"
            className="p-1.5 rounded-md border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] text-[#0F172A] dark:text-[#E8EFF5]"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Main Content */}
      {loading ? (
        <div className="flex-1 flex items-center justify-center p-12 text-sm text-[#526171] dark:text-[#93A6B8]">
          Loading Mysuru transit network…
        </div>
      ) : loadError ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-12 text-center">
          <p className="text-sm text-[#B91C1C] dark:text-red-400">{loadError}</p>
          <button
            onClick={fetchSnapshot}
            className="px-4 py-2 rounded-lg bg-[#0F3D5E] text-white text-xs font-semibold"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className="flex-1">
          {activeTab === 'map' && (
            <PassengerMapView
              operators={operators}
              stops={stops}
              routes={routes}
              buses={buses}
              language={language}
              darkMode={darkMode}
              userLocation={userLocation}
              favorites={favorites.map((f) => f.id)}
              onToggleFavorite={handleToggleFavorite}
              onRequestLocation={handleRequestLocation}
              selectedBusId={selectedBusId}
              selectedStopId={selectedStopId}
              onSelectBus={setSelectedBusId}
              onSelectStop={setSelectedStopId}
              onBookForRoute={(routeId, busId, fromStopId) => {
                setPendingBooking({ routeId, busId, fromStopId });
                setActiveTab('tickets');
              }}
            />
          )}

          {activeTab === 'plan' && (
            <JourneyPlannerView
              stops={stops}
              onSaveJourney={handleSaveJourney}
              onBookLeg={(routeId, fromStopId, toStopId) => {
                setPendingBooking({ routeId, fromStopId, toStopId });
                setActiveTab('tickets');
              }}
              onInspectRouteOnMap={(routeId) => {
                const match = buses.find((b) => b.routeId === routeId);
                if (match) setSelectedBusId(match.id);
                setActiveTab('map');
              }}
            />
          )}

          {activeTab === 'tickets' && (
            <TicketsWalletView
              userId={userId}
              passengerName={passengerName}
              routes={routes}
              stops={stops}
              initialBooking={pendingBooking}
              onClearInitialBooking={() => setPendingBooking(null)}
              onTicketUpdated={fetchSnapshot}
            />
          )}

          {activeTab === 'assistant' && (
            <AssistantView language={language} onChangeLanguage={setLanguage} />
          )}

          {activeTab === 'safety' && (
            <SafetyCommunityView
              userId={userId}
              authorLabel={passengerName}
              routes={routes}
              reviews={reviews}
              complaints={complaints}
              notifications={notifications}
              favorites={favorites}
              savedJourneys={savedJourneys}
              onRefresh={fetchSnapshot}
              onMarkNotificationsRead={handleMarkNotificationsRead}
              onSelectSavedFavorite={(id, type) => {
                if (type === 'stop') {
                  setSelectedBusId(null);
                  setSelectedStopId(id);
                } else {
                  setSelectedStopId(null);
                  setSelectedBusId(id);
                }
                setActiveTab('map');
              }}
            />
          )}

          {activeTab === 'consoles' && (
            <RoleConsolesView
              operators={operators}
              routes={routes}
              buses={buses}
              disruptions={disruptions}
              complaints={complaints}
              auditLogs={auditLogs}
              actorName={passengerName}
              onRefresh={fetchSnapshot}
            />
          )}
        </div>
      )}

      {/* Mobile Thumb-Zone Bottom Tab Navigation (<= 56px tall) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 grid grid-cols-5 bg-white/95 dark:bg-[#111B24]/95 backdrop-blur border-t border-[#DCE3EA] dark:border-[#233342]"
      >
        {(
          [
            ['map', MapPin, 'Map'],
            ['plan', Compass, 'Plan'],
            ['tickets', Ticket, 'Tickets'],
            ['assistant', Bot, 'AI'],
            ['consoles', SlidersHorizontal, 'Staff'],
          ] as const
        ).map(([id, Icon, label]) => (
          <button
            key={id}
            onClick={() => setActiveTab(id)}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              activeTab === id
                ? 'text-[#0F3D5E] dark:text-[#59A9E6]'
                : 'text-[#526171] dark:text-[#93A6B8]'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {/* Explicit Location Consent Dialog */}
      {consentPromptOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="max-w-sm w-full rounded-2xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-6 space-y-4 shadow-xl">
            <h2 className="text-base font-bold text-[#0F172A] dark:text-[#E8EFF5]">
              Location Permission
            </h2>
            <p className="text-sm text-[#526171] dark:text-[#93A6B8]">
              Share your current location only on this device to highlight nearby Mysuru bus stops and distances. You can revoke this anytime from Account settings.
            </p>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setConsentPromptOpen(false)}
                className="px-4 py-2 rounded-lg border border-[#DCE3EA] dark:border-[#233342] text-xs font-medium"
              >
                Not Now
              </button>
              <button
                onClick={captureBrowserLocation}
                className="px-4 py-2 rounded-lg bg-[#0F3D5E] text-white text-xs font-semibold"
              >
                Allow Location
              </button>
            </div>
          </div>
        </div>
      )}

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        user={user}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
        largeText={largeText}
        onToggleLargeText={() => setLargeText((v) => !v)}
        highContrast={highContrast}
        onToggleHighContrast={() => setHighContrast((v) => !v)}
        language={language}
        onChangeLanguage={setLanguage}
        locationConsent={locationConsent}
        onRevokeLocation={() => {
          setLocationConsent(false);
          setUserLocation(null);
        }}
        authError={authError}
      />

      <OfflineBanner />
    </div>
  );
}
