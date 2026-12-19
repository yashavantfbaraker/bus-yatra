import assert from 'node:assert/strict';
import {
  calculateFare,
  computeCrowdLevel,
  issueTicket,
  parseAndVerifyQrToken,
  planJourneys,
  recomputeOccupancy,
} from '../server/engines.ts';
import {
  buildInitialBuses,
  initialOperators,
  initialRoutes,
  initialStops,
} from '../server/mysuruData.ts';

// 1. Fare calculation increases with distance and respects base fare
const route201 = initialRoutes.find((r) => r.id === 'rt-201')!;
const shortFare = calculateFare(route201, 'stop-suburban', 'stop-cbs');
const longFare = calculateFare(route201, 'stop-suburban', 'stop-chamundi-top');
assert.ok(shortFare >= route201.baseFareInr, 'Short fare must be >= base fare');
assert.ok(longFare > shortFare, 'Longer trip must cost more than short trip');

// 2. Occupancy engine keeps unavailable mode honest (does NOT fabricate occupancy from ticket sales)
const buses = buildInitialBuses();
const offlineBus = buses.find((b) => b.occupancy.dataMode === 'unavailable')!;
const afterTickets = recomputeOccupancy(offlineBus.occupancy, 5, 0);
assert.equal(afterTickets.dataMode, 'unavailable');
assert.equal(afterTickets.crowdPercent, null);
assert.equal(afterTickets.validatedBoardings, offlineBus.occupancy.validatedBoardings + 5);

// 3. Sensor reading switches occupancy to measured mode accurately
const afterSensor = recomputeOccupancy(offlineBus.occupancy, 0, 0, 30);
assert.equal(afterSensor.dataMode, 'measured');
assert.equal(afterSensor.measuredOnboard, 30);
assert.equal(afterSensor.crowdLevel, computeCrowdLevel(30, offlineBus.occupancy.totalCapacity).crowdLevel);

// 4. Journey planner finds direct and connecting journeys
const directPlans = planJourneys('stop-cbs', 'stop-chamundi-top', initialStops, initialRoutes, buses, initialOperators);
assert.ok(directPlans.some((p) => p.type === 'direct'), 'Should find direct route 201 to Chamundi Hill');

const connectingPlans = planJourneys('stop-kuvempunagar', 'stop-krs', initialStops, initialRoutes, buses, initialOperators);
assert.ok(connectingPlans.some((p) => p.type === 'connecting'), 'Should find 1-transfer route from Kuvempunagar to KRS');

// 5. HMAC QR ticket signing and tamper detection
const ticket = issueTicket({
  userId: 'u-test',
  passengerName: 'Test Commuter',
  route: route201,
  bus: buses.find((b) => b.routeId === 'rt-201')!,
  operator: initialOperators[0],
  fromStop: initialStops.find((s) => s.id === 'stop-cbs')!,
  toStop: initialStops.find((s) => s.id === 'stop-chamundi-top')!,
  passengers: 2,
});
const okVerify = parseAndVerifyQrToken(ticket.qrPayload);
assert.equal(okVerify.valid, true);
assert.equal(okVerify.ticketId, ticket.ticketId);

const tampered = ticket.qrPayload.slice(0, -4) + 'ABCD';
const badVerify = parseAndVerifyQrToken(tampered);
assert.equal(badVerify.valid, false);

console.log('ALL_TRANSIT_ENGINE_TESTS_PASSED');
