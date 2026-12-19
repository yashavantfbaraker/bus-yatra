import { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  Map as GoogleMap,
  useMap,
} from '@vis.gl/react-google-maps';
import { LocateFixed, Navigation } from 'lucide-react';
import type { BusState, BusStop, LatLng, TransitRoute } from '../../server/types.ts';

const MYSURU_DEFAULT_CENTER = { lat: 12.3051, lng: 76.6551 };

interface TransitMapInnerProps {
  stops: BusStop[];
  routes: TransitRoute[];
  buses: BusState[];
  selectedBusId: string | null;
  selectedStopId: string | null;
  highlightedRouteId: string | null;
  userLocation: LatLng | null;
  darkMode: boolean;
  onSelectBus: (busId: string) => void;
  onSelectStop: (stopId: string) => void;
  onRequestLocation: () => void;
}

function RoutePolylineOverlay({
  route,
  emphasized,
}: {
  route: TransitRoute;
  emphasized: boolean;
}) {
  const map = useMap();
  const polyRef = useRef<google.maps.Polyline | null>(null);

  useEffect(() => {
    if (!map) return;
    if (polyRef.current) {
      polyRef.current.setMap(null);
      polyRef.current = null;
    }
    const line = new google.maps.Polyline({
      path: route.polyline,
      geodesic: true,
      strokeColor: route.color,
      strokeOpacity: emphasized ? 0.95 : 0.3,
      strokeWeight: emphasized ? 5 : 2.5,
      zIndex: emphasized ? 20 : 1,
      map,
    });
    polyRef.current = line;
    return () => {
      line.setMap(null);
      polyRef.current = null;
    };
  }, [map, route.id, route.color, route.polyline, emphasized]);

  return null;
}

function MapCameraController({
  target,
}: {
  target: { lat: number; lng: number; zoom?: number; key: string } | null;
}) {
  const map = useMap();
  const lastKeyRef = useRef<string>('');

  useEffect(() => {
    if (!map || !target || target.key === lastKeyRef.current) return;
    lastKeyRef.current = target.key;
    map.panTo({ lat: target.lat, lng: target.lng });
    if (target.zoom) map.setZoom(target.zoom);
  }, [map, target]);

  return null;
}

function statusColors(bus: BusState): string {
  if (bus.dataSource === 'DRIVER_DEVICE_GPS') {
    return 'bg-[#0D7A5F] text-white border-white';
  }
  if (bus.gpsStatus === 'offline') return 'bg-slate-600 text-white border-slate-200';
  if (bus.gpsStatus === 'stale') return 'bg-amber-700 text-white border-amber-200';
  if (bus.gpsStatus === 'delayed') return 'bg-amber-600 text-white border-white';
  return 'bg-[#0F3D5E] text-white border-white';
}

export function TransitMap({
  stops,
  routes,
  buses,
  selectedBusId,
  selectedStopId,
  highlightedRouteId,
  userLocation,
  darkMode,
  onSelectBus,
  onSelectStop,
  onRequestLocation,
}: TransitMapInnerProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const [mapReadyError, setMapReadyError] = useState(false);

  const selectedBus = selectedBusId ? buses.find((b) => b.id === selectedBusId) : null;
  const selectedStop = selectedStopId ? stops.find((s) => s.id === selectedStopId) : null;

  const cameraTarget = selectedBus
    ? { lat: selectedBus.lat, lng: selectedBus.lng, zoom: 14, key: `bus-${selectedBus.id}` }
    : selectedStop
    ? { lat: selectedStop.lat, lng: selectedStop.lng, zoom: 14, key: `stop-${selectedStop.id}` }
    : userLocation
    ? { lat: userLocation.lat, lng: userLocation.lng, zoom: 14, key: `user-${userLocation.lat.toFixed(3)}` }
    : null;

  if (!apiKey || mapReadyError) {
    return (
      <div className="relative w-full h-full min-h-[420px] flex flex-col items-center justify-center bg-[#EFF2F5] dark:bg-[#111B24] p-6 text-center">
        <Navigation className="w-8 h-8 text-[#0F3D5E] dark:text-[#59A9E6] mb-3" />
        <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
          Interactive Map Unavailable
        </h3>
        <p className="text-sm text-[#526171] dark:text-[#93A6B8] max-w-md mt-1">
          {!apiKey
            ? 'Configure the Google Maps API key to render live map tiles. You can continue using the searchable List view for all Mysuru stops and buses.'
            : 'Map tiles could not load right now. Switch to List view or try reloading.'}
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full min-h-[420px]">
      <APIProvider
        apiKey={apiKey}
        language="en"
        region="IN"
        onError={() => setMapReadyError(true)}
      >
        <GoogleMap
          defaultCenter={MYSURU_DEFAULT_CENTER}
          defaultZoom={12.5}
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          gestureHandling="greedy"
          disableDefaultUI={false}
          streetViewControl={false}
          mapTypeControl={false}
          colorScheme={darkMode ? 'DARK' : 'LIGHT'}
          className="w-full h-full"
        >
          <MapCameraController target={cameraTarget} />

          {routes.map((rt) => (
            <RoutePolylineOverlay
              key={rt.id}
              route={rt}
              emphasized={!highlightedRouteId || highlightedRouteId === rt.id}
            />
          ))}

          {stops.map((stop) => {
            const isSelected = selectedStopId === stop.id;
            return (
              <AdvancedMarker
                key={stop.id}
                position={{ lat: stop.lat, lng: stop.lng }}
                title={`${stop.name} (${stop.gtfsStopId})`}
                onClick={() => onSelectStop(stop.id)}
                zIndex={isSelected ? 45 : stop.isTerminal ? 25 : 15}
              >
                <div
                  className={`flex items-center justify-center rounded-full border-2 shadow-sm transition-transform cursor-pointer ${
                    isSelected
                      ? 'w-5 h-5 bg-[#0F3D5E] border-white scale-125'
                      : stop.isTerminal
                      ? 'w-4 h-4 bg-white border-[#0F3D5E] dark:bg-[#0B1218] dark:border-[#59A9E6]'
                      : 'w-2.5 h-2.5 bg-white border-slate-500'
                  }`}
                />
              </AdvancedMarker>
            );
          })}

          {buses.map((bus) => {
            const rt = routes.find((r) => r.id === bus.routeId);
            const isSelected = selectedBusId === bus.id;
            const dimmed = highlightedRouteId && highlightedRouteId !== bus.routeId;
            return (
              <AdvancedMarker
                key={bus.id}
                position={{ lat: bus.lat, lng: bus.lng }}
                title={`${bus.label} · ${bus.destinationName}`}
                onClick={() => onSelectBus(bus.id)}
                zIndex={isSelected ? 80 : 40}
              >
                <button
                  type="button"
                  aria-label={`Select bus ${bus.label} to ${bus.destinationName}`}
                  className={`px-2 py-1 rounded-md border text-[11px] font-mono font-semibold shadow-md flex items-center gap-1 whitespace-nowrap transition-transform ${statusColors(
                    bus
                  )} ${isSelected ? 'scale-115 ring-2 ring-[#59A9E6]' : ''} ${
                    dimmed ? 'opacity-40' : 'opacity-100'
                  }`}
                >
                  <span
                    className="inline-block text-[9px] leading-none"
                    style={{ transform: `rotate(${Math.round(bus.heading)}deg)` }}
                  >
                    ▲
                  </span>
                  <span>{rt?.code || bus.label}</span>
                </button>
              </AdvancedMarker>
            );
          })}

          {userLocation && (
            <AdvancedMarker
              position={userLocation}
              title="Your shared location"
              zIndex={90}
            >
              <div className="w-4 h-4 rounded-full bg-blue-600 border-2 border-white shadow-md ring-4 ring-blue-500/25" />
            </AdvancedMarker>
          )}
        </GoogleMap>
      </APIProvider>

      {/* Map Floating Controls */}
      <div className="absolute bottom-4 right-4 z-10 flex flex-col items-end gap-2">
        <button
          onClick={onRequestLocation}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-[#111B24] border border-[#DCE3EA] dark:border-[#233342] text-xs font-medium text-[#0F172A] dark:text-[#E8EFF5] shadow-sm hover:bg-[#EFF2F5] dark:hover:bg-[#172430] transition-colors"
        >
          <LocateFixed className="w-4 h-4 text-[#0F3D5E] dark:text-[#59A9E6]" />
          <span>My Location</span>
        </button>
      </div>

      {/* Compact Legend */}
      <div className="hidden sm:flex absolute bottom-4 left-4 z-10 items-center gap-3 px-3 py-1.5 rounded-lg bg-white/95 dark:bg-[#111B24]/95 border border-[#DCE3EA] dark:border-[#233342] text-[11px] text-[#526171] dark:text-[#93A6B8] backdrop-blur-sm">
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#0F3D5E] inline-block" /> Demo Live
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#0D7A5F] inline-block" /> Driver GPS
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-amber-600 inline-block" /> Delayed/Stale
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-slate-600 inline-block" /> Offline
        </span>
      </div>
    </div>
  );
}
