import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildDependencyGraph,
  calculateCascade,
  calculateChokepointCableCut,
  calculateMultiCascade,
  CABLE_ESTIMATE_NOTE,
  getCablesThroughChokepoint,
} from '../shared/analysis-infrastructure-cascade.ts';
import { MCP_CASCADE_WATERWAYS } from '../shared/analysis-mcp-adapters.ts';

// Synthetic Gulf cables (not real systems): the cascade logic is what is under test,
// independent of whatever cables OpenStreetMap currently maps.
const lp = (country, lat, lon) => ({ country, countryName: country, lat, lon });
const served = (country, capacityShare) => ({ country, capacityShare, isRedundant: true });
const UNDERSEA_CABLES = [
  { id: 'gulf_a', name: 'Gulf A', points: [[56.4, 25.1], [56.6, 26.4], [51.5, 27.0], [50.6, 26.2]],
    landingPoints: [lp('AE', 25.1, 56.4), lp('BH', 26.2, 50.6), lp('QA', 25.3, 51.5), lp('KW', 29.4, 48.0), lp('SA', 26.4, 50.1), lp('IR', 27.2, 56.3)],
    countriesServed: ['AE', 'BH', 'QA', 'KW', 'SA', 'IR'].map((c) => served(c, 0.17)) },
  { id: 'gulf_b', name: 'Gulf B', points: [[58.4, 23.6], [56.6, 26.4], [51.3, 25.3]],
    landingPoints: [lp('OM', 23.6, 58.4), lp('QA', 25.3, 51.3), lp('AE', 24.5, 54.4)],
    countriesServed: ['OM', 'QA', 'AE'].map((c) => served(c, 0.1)) },
  { id: 'gulf_c', name: 'Gulf C', points: [[56.4, 25.1], [56.8, 26.5], [51.4, 25.2]],
    landingPoints: [lp('AE', 25.1, 56.4), lp('QA', 25.2, 51.4)],
    countriesServed: ['AE', 'QA'].map((c) => served(c, 0.03)) },
  { id: 'gulf_d', name: 'Gulf D', points: [[56.4, 25.1], [56.8, 26.5], [51.4, 25.2]],
    landingPoints: [lp('AE', 25.1, 56.4), lp('QA', 25.2, 51.4)],
    countriesServed: ['AE', 'QA'].map((c) => served(c, 0.03)) },
  { id: 'oman_sea', name: 'Oman Sea', points: [[56.3, 25.1], [58.4, 23.6]],
    landingPoints: [lp('AE', 25.1, 56.3), lp('OM', 23.6, 58.4)],
    countriesServed: ['AE', 'OM'].map((c) => served(c, 0.3)) },
  { id: 'inner_gulf', name: 'Inner Gulf', points: [[48.0, 29.4], [50.6, 26.2]],
    landingPoints: [lp('KW', 29.4, 48.0), lp('BH', 26.2, 50.6)],
    countriesServed: ['KW', 'BH'].map((c) => served(c, 0.3)) },
];

const graph = buildDependencyGraph({ cables: UNDERSEA_CABLES, waterways: MCP_CASCADE_WATERWAYS });
const HORMUZ = 'chokepoint:hormuz_strait';

describe('cable cascade — small serves edge no longer blocks the lands_at edge', () => {
  // Regression: the BFS marked a country visited before the 0.05 cutoff, so a
  // weak `serves` edge (share <= 0.09 x 0.5) hid the same cable's `lands_at`
  // edge and these cuts reported zero affected countries.
  const cases = [
    ['gulf_a', ['AE', 'BH', 'IR', 'KW', 'QA', 'SA']],
    ['gulf_b', ['AE', 'QA']],
  ];
  for (const [id, mustInclude] of cases) {
    it(`${id} affects its landing countries`, () => {
      const result = calculateCascade(graph, `cable:${id}`, 1);
      assert.ok(result, `${id} exists in the dataset`);
      const codes = new Set(result.countriesAffected.map(c => c.country));
      assert.ok(codes.size > 0, `${id} must affect at least one country`);
      for (const code of mustInclude) assert.ok(codes.has(code), `${id} should affect ${code}, got ${[...codes].join(',')}`);
    });
  }
});

describe('cable cascade — estimates are labelled', () => {
  it('cable results carry the estimate note', () => {
    const result = calculateCascade(graph, 'cable:gulf_a', 1);
    assert.deepEqual(result.dataQuality, { estimated: true, note: CABLE_ESTIMATE_NOTE });
  });

  it('non-cable results do not', () => {
    const result = calculateCascade(graph, HORMUZ, 1);
    assert.equal(result?.dataQuality, undefined);
  });
});

describe('cable cascade — chokepoint cut zone', () => {
  it('identifies the cables crossing Hormuz and excludes Gulf of Oman / intra-Gulf systems', () => {
    const ids = getCablesThroughChokepoint(graph, HORMUZ);
    for (const id of ['gulf_a', 'gulf_b', 'gulf_c', 'gulf_d']) {
      assert.ok(ids.includes(`cable:${id}`), `${id} crosses Hormuz`);
    }
    // Land at Fujairah / Kalba / Oman, or stay entirely inside the Gulf.
    for (const id of ['oman_sea', 'inner_gulf']) {
      assert.ok(!ids.includes(`cable:${id}`), `${id} does not cross Hormuz`);
    }
  });

  it('a Hormuz cable cut adds up per-country impacts across the cut set', () => {
    const result = calculateChokepointCableCut(graph, HORMUZ, 1);
    assert.ok(result);
    assert.equal(result.source.type, 'route');
    assert.equal(result.sources?.length, getCablesThroughChokepoint(graph, HORMUZ).length);
    const qa = result.countriesAffected.find(c => c.country === 'QA');
    const singleQa = calculateCascade(graph, 'cable:gulf_a', 1).countriesAffected.find(c => c.country === 'QA');
    assert.ok(qa && singleQa && qa.affectedCapacity > singleQa.affectedCapacity);
    assert.ok(qa.affectedCapacity <= 1);
    assert.equal(result.dataQuality?.estimated, true);
  });

  it('combines small country hits before applying the impact cutoff', () => {
    const ids = ['cable:gulf_c', 'cable:gulf_d'];
    for (const id of ids) {
      assert.deepEqual(calculateCascade(graph, id, 0.2).countriesAffected, []);
    }

    const result = calculateMultiCascade(graph, ids, 0.2);
    const qa = result.countriesAffected.find(c => c.country === 'QA');
    assert.ok(qa, 'two 0.03 hits must retain Qatar after their combined 0.06 clears the cutoff');
    assert.equal(qa.impactLevel, 'low');
    assert.ok(result.affectedNodes.some(hit => hit.node.id === 'country:QA'));
    assert.deepEqual(calculateMultiCascade(graph, ids, 0.1).countriesAffected, []);
    assert.deepEqual(calculateMultiCascade(graph, [ids[0], ids[0]], 0.2).countriesAffected, []);
  });

  it('rejects the whole cut when any requested node is unknown', () => {
    assert.equal(calculateMultiCascade(graph, ['cable:gulf_a', 'cable:nope']), null);
    assert.equal(calculateMultiCascade(graph, ['cable:nope', 'cable:gulf_a']), null);
  });

  it('alternatives never include a cut cable and rank zone-avoiding cables first', () => {
    const cut = getCablesThroughChokepoint(graph, HORMUZ);
    const result = calculateMultiCascade(graph, cut, 1, 'Hormuz');
    const alts = result.redundancies ?? [];
    assert.ok(alts.length > 0);
    for (const alt of alts) assert.ok(!cut.includes(`cable:${alt.id}`), `${alt.id} is in the cut set`);
    const firstCrossing = alts.findIndex(a => a.avoidsCutZone === false);
    if (firstCrossing !== -1) assert.ok(alts.slice(firstCrossing).every(a => a.avoidsCutZone === false));
  });

  it('single-cable alternatives prefer cables that avoid the same chokepoint', () => {
    const alts = calculateCascade(graph, 'cable:gulf_a', 1).redundancies ?? [];
    assert.ok(alts.length > 0);
    assert.equal(alts[0].avoidsCutZone, true);
  });

  it('multi-cut with unknown ids returns null and a single id behaves like calculateCascade', () => {
    assert.equal(calculateMultiCascade(graph, ['cable:nope'], 1), null);
    assert.deepEqual(
      calculateMultiCascade(graph, ['cable:gulf_a'], 1)?.countriesAffected,
      calculateCascade(graph, 'cable:gulf_a', 1)?.countriesAffected,
    );
    assert.equal(calculateChokepointCableCut(graph, 'chokepoint:nope', 1), null);
  });
});

describe('cable cascade — Red Sea exits (#9722)', () => {
  // Simplified routes keep about six vertices per cable, so a cable can pass
  // Bab el-Mandeb or the Suez crossing with no vertex within the crossing
  // radius. Landing points are reliable: a cable landing inside the Red Sea and
  // also on the Indian Ocean side leaves through Bab el-Mandeb; one that also
  // lands on the Mediterranean side crosses at Suez.
  const BAB = 'chokepoint:bab_el_mandeb';
  const SUEZ = 'chokepoint:suez';

  const redSea = [
    { id: 'rs_india', name: 'RS India', points: [[39.2, 21.5], [43.1, 11.6], [72.9, 19.1]],
      landingPoints: [lp('SA', 21.5, 39.2), lp('DJ', 11.6, 43.1), lp('IN', 19.1, 72.9)],
      countriesServed: ['SA', 'DJ', 'IN'].map((c) => served(c, 0.1)) },
    { id: 'rs_med', name: 'RS Med', points: [[39.2, 21.5], [32.55, 29.97], [5.37, 43.3]],
      landingPoints: [lp('SA', 21.5, 39.2), lp('EG', 29.97, 32.55), lp('FR', 43.3, 5.37)],
      countriesServed: ['SA', 'EG', 'FR'].map((c) => served(c, 0.1)) },
    { id: 'rs_local', name: 'RS Local', points: [[39.2, 21.5], [37.2, 19.6]],
      landingPoints: [lp('SA', 21.5, 39.2), lp('SD', 19.6, 37.2)],
      countriesServed: ['SA', 'SD'].map((c) => served(c, 0.3)) },
  ];
  const rsGraph = buildDependencyGraph({ cables: redSea, waterways: MCP_CASCADE_WATERWAYS });

  it('counts Red Sea cables that exit toward the Indian Ocean as crossing Bab el-Mandeb', () => {
    const ids = getCablesThroughChokepoint(rsGraph, BAB);
    assert.ok(ids.includes('cable:rs_india'), 'rs_india crosses Bab el-Mandeb');
    assert.ok(!ids.includes('cable:rs_local'), 'rs_local does not cross Bab el-Mandeb');
  });

  it('counts Red Sea cables that also land on the Mediterranean side as crossing Suez', () => {
    const ids = getCablesThroughChokepoint(rsGraph, SUEZ);
    assert.ok(ids.includes('cable:rs_med'), 'rs_med crosses Suez');
    assert.ok(!ids.includes('cable:rs_india'), 'rs_india does not cross Suez');
    assert.ok(!ids.includes('cable:rs_local'), 'rs_local does not cross Suez');
  });
});
