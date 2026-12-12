import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  NATURAL_EVENTS_CONE_MAX_POINTS,
  compactNaturalEventsDashboardPayload,
  simplifyNaturalEventConeRing,
} from '../scripts/_natural-events-dashboard.mjs';

function circleRing(count, lon0, lat0, radiusDeg) {
  const points = [];
  for (let i = 0; i < count; i += 1) {
    const theta = (i / count) * Math.PI * 2;
    points.push({
      lon: lon0 + Math.cos(theta) * radiusDeg + i * 1e-9,
      lat: lat0 + Math.sin(theta) * radiusDeg,
    });
  }
  points.push({ ...points[0] });
  return { points };
}

describe('natural-events dashboard cone compact', () => {

  it('returns the same object when there are no forecast cones to compact', () => {
    const emptyCone = {
      events: [{ id: 'EONET_1', title: 'Iceberg', conePolygon: [] }],
      fetchedAt: 1,
    };
    assert.equal(compactNaturalEventsDashboardPayload(emptyCone), emptyCone);

    const plain = { events: [{ id: 'plain' }] };
    assert.equal(compactNaturalEventsDashboardPayload(plain), plain);
  });

  it('does not mutate the input events or rings', () => {
    const ring = circleRing(400, -40, 20, 2);
    const payload = { events: [{ id: 'nhc-AL04-3', conePolygon: [ring] }] };
    const before = structuredClone(payload);
    compactNaturalEventsDashboardPayload(payload);
    assert.deepEqual(payload, before);
  });

  it('reduces an NHC-scale closed cone below the dashboard vertex cap and keeps it closed', () => {
    const ring = circleRing(1939, -42.5, 13.5, 2.5);
    const simplified = simplifyNaturalEventConeRing(ring);
    assert.notEqual(simplified, ring);
    assert.ok(Array.isArray(simplified.points));
    assert.ok(simplified.points.length <= NATURAL_EVENTS_CONE_MAX_POINTS);
    assert.ok(simplified.points.length >= 4);
    const first = simplified.points[0];
    const last = simplified.points[simplified.points.length - 1];
    assert.deepEqual(first, last);
  });
});
