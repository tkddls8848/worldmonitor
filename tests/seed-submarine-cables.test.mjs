import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  OVERPASS_QUERY,
  OVERPASS_URL,
  baseCableName,
  buildCablesFromOverpass,
  cableId,
  createCountryLocator,
  declareRecords,
  assembleCables,
  validate,
} from '../scripts/seed-submarine-cables.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Trimmed live Overpass capture (2026-12-06).
const overpass = JSON.parse(readFileSync(join(root, 'tests/fixtures/overpass-submarine-cables.json'), 'utf8'));
const countries = JSON.parse(readFileSync(join(root, 'public/data/countries.geojson'), 'utf8'));
const locate = createCountryLocator(countries);

describe('OSM submarine cable seeder', () => {
  it('queries underwater communication lines once, through a single bulk Overpass request', () => {
    assert.match(OVERPASS_URL, /overpass/);
    assert.match(OVERPASS_QUERY, /"communication"="line"\]\["location"="underwater"/);
    assert.match(OVERPASS_QUERY, /out tags geom;$/);
  });

  it('folds segment suffixes into one cable', () => {
    assert.equal(baseCableName('DANICE Seg.1'), 'DANICE');
    assert.equal(baseCableName('SHEFA-2 Seg 7-1'), 'SHEFA-2');
    assert.equal(baseCableName('UK-GERMANY 5 - Seg 3'), 'UK-GERMANY 5');
    assert.equal(baseCableName('EllaLink'), 'EllaLink');
    assert.equal(cableId('Saudi Arabia-Sudan-1 (SAS-1)'), 'saudi_arabia_sudan_1_sas_1');
  });

  const cables = buildCablesFromOverpass(overpass, locate);
  const byId = Object.fromEntries(cables.map((c) => [c.id, c]));


  it('maps ways to cables in the shape the readers use and skips unnamed ways', () => {
    assert.ok(cables.length >= 8);
    assert.ok(!byId.tat_8, 'disused ways are skipped');
    assert.ok(!cables.some((c) => !c.name));
    const danice = byId.danice;
    assert.ok(danice, 'DANICE segments merge');
    assert.equal(danice.paths.length, 2);
    assert.deepEqual(danice.points, danice.paths[0]);
    for (const [lon, lat] of danice.points) assert.ok(Math.abs(lon) <= 180 && Math.abs(lat) <= 90);
    assert.deepEqual(danice.owners, ['Iceland Telecoms']);
  });

  it('derives landing countries by reverse geocoding the cable ends', () => {
    const codes = (id) => byId[id].landingPoints.map((l) => l.country).sort();
    assert.deepEqual([...new Set(codes('ellalink'))], ['PT']);
    assert.deepEqual([...new Set(codes('apollo_north'))], ['GB', 'US']);
    assert.ok(codes('saudi_arabia_sudan_1_sas_1').includes('SA'));
    assert.ok(codes('saudi_arabia_sudan_1_sas_1').includes('SD'));
    assert.deepEqual(byId.apollo_north.countriesServed.map((c) => c.country).sort(), ['GB', 'US']);
  });

  it('leaves untagged fields empty instead of inventing them', () => {
    const sjc = byId.southeast_asia_japan_cable;
    assert.deepEqual(sjc.owners, []);
    assert.equal(sjc.rfsYear, undefined);
    assert.equal(sjc.capacityTbps, undefined);
  });

  it('enforces a minimum cable count', () => {
    assert.throws(() => assembleCables(overpass), /below minimum/);
    assert.equal(validate({ cables: new Array(40).fill({}) }), true);
    assert.equal(validate({ cables: [] }), false);
    assert.equal(declareRecords({ cables: [1, 2] }), 2);
  });
});
