export type UserRole = 'passenger' | 'driver' | 'conductor' | 'operator' | 'admin';
export type SupportedLanguage = 'en' | 'kn' | 'hi';

export type GpsStatus = 'live' | 'delayed' | 'stale' | 'offline';
export type DataSourceType = 'DEMO_SAMPLE' | 'DRIVER_DEVICE_GPS' | 'OPERATOR_FEED';

export type OccupancyDataMode = 'measured' | 'estimated' | 'unavailable';
export type CrowdLevel = 'low' | 'moderate' | 'high' | 'full' | 'unknown';
export type EtaConfidence = 'high' | 'medium' | 'low' | 'unavailable';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface TransitOperator {
  id: string;
  name: string;
  shortName: string;
  type: 'government' | 'private';
  city: string;
  state: string;
  approved: boolean;
  contactPhone: string;
  gtfsFeedLabel: string;
  dataSource: DataSourceType;
}

export interface BusStop {
  id: string;
  gtfsStopId: string;
  name: string;
  nameKn: string;
  nameHi: string;
  landmark: string;
  isTerminal: boolean;
  lat: number;
  lng: number;
  amenities: string[];
  routeIds: string[];
  district?: string;
  region?: string;
}

export interface RouteStop {
  stopId: string;
  sequence: number;
  kmFromStart: number;
  scheduledMinutesFromStart: number;
}

export interface TransitRoute {
  id: string;
  code: string;
  name: string;
  operatorId: string;
  color: string;
  fromStopId: string;
  toStopId: string;
  frequencyMinutes: number;
  firstBusTime: string;
  lastBusTime: string;
  baseFareInr: number;
  perKmFareInr: number;
  active: boolean;
  approved: boolean;
  isElectric: boolean;
  polyline: LatLng[];
  stops: RouteStop[];
  region?: string;
  serviceType?: string;
  durationMinutes?: number;
  departures?: string[];
}

export interface OccupancyState {
  totalSeats: number;
  standingCapacity: number;
  totalCapacity: number;
  dataMode: OccupancyDataMode;
  measuredOnboard: number | null;
  estimatedOnboard: number | null;
  validatedBoardings: number;
  validatedAlightings: number;
  availableSeats: number | null;
  standingCount: number | null;
  crowdPercent: number | null;
  crowdLevel: CrowdLevel;
  sensorLabel: string;
  lastUpdatedIso: string | null;
  disclaimer: string;
}

export interface BusState {
  id: string;
  registrationNumber: string;
  label: string;
  operatorId: string;
  routeId: string;
  tripId: string;
  direction: 'outbound' | 'inbound';
  destinationName: string;
  isElectric: boolean;
  isAccessible: boolean;
  driverId: string;
  conductorId: string;
  gpsDeviceId: string;
  tripActive: boolean;
  dataSource: DataSourceType;
  gpsStatus: GpsStatus;
  lat: number;
  lng: number;
  heading: number;
  speedKmh: number | null;
  lastGpsUpdateIso: string;
  nextStopId: string;
  progressIndex: number;
  routeProgressRatio: number;
  statusNote: string;
  occupancy: OccupancyState;
}

export interface StopArrivalEstimate {
  busId: string;
  busLabel: string;
  registrationNumber: string;
  routeId: string;
  routeCode: string;
  routeName: string;
  operatorName: string;
  destinationName: string;
  etaMinutes: number | null;
  etaConfidence: EtaConfidence;
  etaLabel: string;
  distanceKm: number;
  gpsStatus: GpsStatus;
  dataSource: DataSourceType;
  crowdLevel: CrowdLevel;
  occupancyMode: OccupancyDataMode;
  availableSeats: number | null;
  fareFromStopInr: number | null;
}

export interface JourneyLeg {
  mode: 'walk' | 'bus';
  fromStopId: string;
  fromStopName: string;
  toStopId: string;
  toStopName: string;
  routeId?: string;
  routeCode?: string;
  routeName?: string;
  operatorName?: string;
  distanceKm: number;
  durationMinutes: number;
  fareInr: number;
  stopsCount: number;
  crowdLevel?: CrowdLevel;
  occupancyMode?: OccupancyDataMode;
  nextBusEtaMin?: number | null;
}

export interface JourneyPlan {
  id: string;
  type: 'direct' | 'connecting';
  totalDurationMinutes: number;
  totalDistanceKm: number;
  totalFareInr: number;
  transfers: number;
  tags: string[];
  legs: JourneyLeg[];
}

export interface TicketRecord {
  ticketId: string;
  userId: string;
  passengerName: string;
  routeId: string;
  routeCode: string;
  busId: string;
  busLabel: string;
  operatorName: string;
  fromStopId: string;
  fromStopName: string;
  toStopId: string;
  toStopName: string;
  passengers: number;
  farePerPassenger: number;
  totalFare: number;
  issuedAtIso: string;
  validUntilIso: string;
  status: 'active' | 'validated' | 'cancelled' | 'refunded';
  nonce: string;
  qrPayload: string;
  qrSignature: string;
  validatedAtIso: string | null;
  validatedBy: string | null;
  refundEligible: boolean;
  refundAmountInr: number;
}

export interface WalletTransactionRecord {
  txId: string;
  userId: string;
  txType: 'topup' | 'ticket_debit' | 'refund';
  amountInr: number;
  balanceAfterInr: number;
  status: 'completed' | 'pending' | 'failed';
  reference: string;
  receiptId: string;
  idempotencyKey: string;
  gatewayLabel: string;
  createdAtIso: string;
}

export interface ServiceDisruptionRecord {
  id: string;
  routeId: string;
  routeCode: string;
  severity: 'info' | 'delay' | 'detour' | 'cancelled';
  message: string;
  active: boolean;
  createdAtIso: string;
  createdBy: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  category: 'arrival' | 'delay' | 'ticket' | 'payment' | 'crowd' | 'route';
  createdAtIso: string;
  read: boolean;
}

export interface ComplaintRecord {
  id: string;
  userId: string;
  category: 'delay' | 'overcrowding' | 'lost_property' | 'safety' | 'cleanliness' | 'other';
  busNumber: string;
  description: string;
  status: 'open' | 'reviewing' | 'resolved';
  createdAtIso: string;
}

export interface ReviewRecord {
  id: string;
  userId: string;
  authorLabel: string;
  routeId: string;
  routeCode: string;
  rating: number;
  comment: string;
  createdAtIso: string;
}

export interface AuditLogRecord {
  id: string;
  actor: string;
  role: UserRole;
  action: string;
  target: string;
  createdAtIso: string;
}

export interface PublicSnapshot {
  city: string;
  state: string;
  country: string;
  demoNotice: string;
  serverTimeIso: string;
  operators: TransitOperator[];
  stops: BusStop[];
  routes: TransitRoute[];
  buses: BusState[];
  disruptions: ServiceDisruptionRecord[];
  reviews: ReviewRecord[];
  complaints: ComplaintRecord[];
  notifications: NotificationItem[];
  auditLogs: AuditLogRecord[];
}
