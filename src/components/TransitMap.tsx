import { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  Map as GoogleMap,
  useMap,
} from '@vis.gl/react-google-maps';
import { LocateFixed, Navigation } from 'lucide-react';
import type { BusState, BusStop, LatLng, TransitRoute } from '../../server/types.ts';

export const REGION_PRESETS: Record<string, { label: string; lat: number; lng: number; zoom: number }> = {
  'All Karnataka': { label: 'All KA', lat: 14.95, lng: 75.85, zoom: 7 },
  Mysuru: { label: 'Mysuru', lat: 12.3051, lng: 76.6551, zoom: 12.5 },
  Bengaluru: { label: 'Bengaluru', lat: 12.9776, lng: 77.5946, zoom: 10 },
  Coastal: { label: 'Coastal', lat: 13.55, lng: 74.65, zoom: 7.5 },
  'North Karnataka': { label: 'North KA', lat: 15.65, lng: 75.25, zoom: 7.5 },
  'Kalyana Karnataka': { label: 'Kalyana KA', lat: 16.35, lng: 76.85, zoom: 7.5 },
  Malnad: { label: 'Malnad', lat: 13.25, lng: 75.78, zoom: 8.2 },
  Central: { label: 'Central', lat: 13.98, lng: 76.42, zoom: 8 },
};

interface TransitMapInnerProps {
  stops: BusStop[];
  routes: TransitRoute[];
  buses: BusState[];
  selectedBusId: string | null;
  selectedStopId: string | null;
  highlightedRouteId: string | null;
  userLocation: LatLng | null;
  darkMode: boolean;
  activeRegion?: string;
  onRegionChange?: (region: string) => void;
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
      strokeOpacity: emphasized ? 0.92 : 0.25,
      strokeWeight: emphasized ? 4.5 : 2,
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
  onZoomChange,
}: {
  target: { lat: number; lng: number; zoom?: number; key: string } | null;
  onZoomChange: (z: number) => void;
}) {
  const map = useMap();
  const lastKeyRef = useRef<string>('');

  useEffect(() => {
    if (!map) return;
    const listener = map.addListener('zoom_changed', () => {
      const z = map.getZoom();
      if (typeof z === 'number') onZoomChange(z);
    });
    return () => listener.remove();
  }, [map, onZoomChange]);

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

function shortHubLabel(stop: BusStop): string {
  if (stop.district && stop.gtfsStopId.startsWith('KA_')) {
    if (stop.id === 'stop-blr-kbs') return 'Bengaluru';
    if (stop.id === 'stop-blr-kia') return 'BLR Airport';
    if (stop.id === 'stop-blr-ecity') return 'E-City';
    if (stop.id === 'stop-hubballi') return 'Hubballi';
    if (stop.id === 'stop-dharwad') return 'Dharwad';
    if (stop.id === 'stop-hosapete') return 'Hosapete';
    return stop.district;
  }
  if (stop.id === 'stop-suburban') return 'Mysuru';
  return stop.name.split(' ')[0];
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
  activeRegion = 'All Karnataka',
  onRegionChange,
  onSelectBus,
  onSelectStop,
  onRequestLocation,
}: TransitMapInnerProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const [mapReadyError, setMapReadyError] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(7);
  const [manualPresetKey, setManualPresetKey] = useState<string>('init-All Karnataka');

  const selectedBus = selectedBusId ? buses.find((b) => b.id === selectedBusId) : null;
  const selectedStop = selectedStopId ? stops.find((s) => s.id === selectedStopId) : null;

  const preset = REGION_PRESETS[activeRegion] || REGION_PRESETS['All Karnataka'];

  const cameraTarget = selectedBus
    ? {
        lat: selectedBus.lat,
        lng: selectedBus.lng,
        zoom: selectedBus.routeId.startsWith('rt-ka-') ? 9.5 : 14,
        key: `bus-${selectedBus.id}`,
      }
    : selectedStop
    ? {
        lat: selectedStop.lat,
        lng: selectedStop.lng,
        zoom: selectedStop.gtfsStopId.startsWith('KA_') ? 10 : 14,
        key: `stop-${selectedStop.id}`,
      }
    : { lat: preset.lat, lng: preset.lng, zoom: preset.zoom, key: `${manualPresetKey}-${activeRegion}` };

  // Keep statewide view crisp: show all 31 district hubs at state zoom, and local Mysuru stops when zoomed in
  const visibleStops = stops.filter((stop) => {
    if (selectedStopId === stop.id) return true;
    if (zoomLevel >= 11) return true;
    if (stop.gtfsStopId.startsWith('KA_')) return true;
    if (stop.id === 'stop-suburban') return true;
    return false;
  });

  if (!apiKey || mapReadyError) {
    return (
      <div className="relative w-full h-full min-h-[420px] flex flex-col items-center justify-center bg-[#EFF2F5] dark:bg-[#111B24] p-6 text-center">
        <Navigation className="w-8 h-8 text-[#0F3D5E] dark:text-[#59A9E6] mb-3" />
        <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
          Interactive Karnataka Map Unavailable
        </h3>
        <p className="text-sm text-[#526171] dark:text-[#93A6B8] max-w-md mt-1">
          {!apiKey
            ? 'Configure the Google Maps API key to render live Karnataka map tiles. You can continue using the searchable List & Timetables view for all 31 districts.'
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
          defaultCenter={{ lat: REGION_PRESETS['All Karnataka'].lat, lng: REGION_PRESETS['All Karnataka'].lng }}
          defaultZoom={REGION_PRESETS['All Karnataka'].zoom}
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          gestureHandling="greedy"
          disableDefaultUI={false}
          streetViewControl={false}
          mapTypeControl={false}
          colorScheme={darkMode ? 'DARK' : 'LIGHT'}
          className="w-full h-full"
        >
          <MapCameraController target={cameraTarget} onZoomChange={setZoomLevel} />

          {routes.map((rt) => (
            <RoutePolylineOverlay
              key={rt.id}
              route={rt}
              emphasized={!highlightedRouteId || highlightedRouteId === rt.id}
            />
          ))}

          {visibleStops.map((stop) => {
            const isSelected = selectedStopId === stop.id;
            const isDistrictHub = stop.gtfsStopId.startsWith('KA_') || stop.id === 'stop-suburban';
            return (
              <AdvancedMarker
                key={stop.id}
                position={{ lat: stop.lat, lng: stop.lng }}
                title={`${stop.name} (${stop.district || 'Mysuru'})`}
                onClick={() => onSelectStop(stop.id)}
                zIndex={isSelected ? 45 : isDistrictHub ? 28 : 15}
              >
                {isDistrictHub && zoomLevel < 11.5 ? (
                  <button
                    type="button"
                    aria-label={`View ${stop.name} bus stand`}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border shadow-sm text-[10px] font-medium whitespace-nowrap transition-transform cursor-pointer ${
                      isSelected
                        ? 'bg-[#0F3D5E] text-white border-white scale-110'
                        : 'bg-white/95 dark:bg-[#0B1218]/95 text-[#0F172A] dark:text-[#E8EFF5] border-[#0F3D5E]/50 dark:border-[#59A9E6]/60'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#0F3D5E] dark:bg-[#59A9E6] inline-block" />
                    <span>{shortHubLabel(stop)}</span>
                  </button>
                ) : (
                  <div
                    className={`flex items-center justify-center rounded-full border-2 shadow-sm transition-transform cursor-pointer ${
                      isSelected
                        ? 'w-5 h-5 bg-[#0F3D5E] border-white scale-125'
                        : stop.isTerminal
                        ? 'w-4 h-4 bg-white border-[#0F3D5E] dark:bg-[#0B1218] dark:border-[#59A9E6]'
                        : 'w-2.5 h-2.5 bg-white border-slate-500'
                    }`}
                  />
                )}
              </AdvancedMarker>
            );
          })}

          {buses.map((bus) => {
            const rt = routes.find((r) => r.id === bus.routeId);
            const isSelected = selectedBusId === bus.id;
            const dimmed = highlightedRouteId && highlightedRouteId !== bus.routeId;
            if (zoomLevel < 9.5 && !bus.routeId.startsWith('rt-ka-') && !isSelected) {
              return null;
            }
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
                  className={`px-2 py-1 rounded-md border text-[10px] font-mono font-semibold shadow-md flex items-center gap-1 whitespace-nowrap transition-transform ${statusColors(
                    bus
                  )} ${isSelected ? 'scale-115 ring-2 ring-[#59A9E6]' : ''} ${
                    dimmed ? 'opacity-35' : 'opacity-100'
                  }`}
                >
                  <span
                    className="inline-block text-[8px] leading-none"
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
            <AdvancedMarker position={userLocation} title="Your shared location" zIndex={90}>
              <div className="w-4 h-4 rounded-full bg-blue-600 border-2 border-white shadow-md ring-4 ring-blue-500/25" />
            </AdvancedMarker>
          )}
        </GoogleMap>
      </APIProvider>

      {/* Top Karnataka Region Switcher */}
      <div className="absolute top-3 left-3 right-3 z-10 flex items-center gap-1.5 overflow-x-auto scrollbar-thin pb-1">
        {Object.entries(REGION_PRESETS).map(([key, info]) => {
          const isActive = activeRegion === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setManualPresetKey(`jump-${Date.now()}`);
                onRegionChange?.(key);
              }}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 shadow-sm backdrop-blur-sm transition-colors ${
                isActive
                  ? 'bg-[#0F3D5E] text-white border-[#0F3D5E] dark:bg-[#59A9E6] dark:text-[#0B1218] dark:border-[#59A9E6]'
                  : 'bg-white/95 dark:bg-[#111B24]/95 text-[#0F172A] dark:text-[#E8EFF5] border-[#DCE3EA] dark:border-[#233342] hover:bg-[#EFF2F5] dark:hover:bg-[#172430]'
              }`}
            >
              {info.label}
            </button>
          );
        })}
      </div>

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
          <span className="w-2.5 h-2.5 rounded-sm bg-[#0F3D5E] inline-block" /> Demo Sample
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
