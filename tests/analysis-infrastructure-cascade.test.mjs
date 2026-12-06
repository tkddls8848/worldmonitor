import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildDependencyGraph,
  calculateCascade,
  getGraphStats,
  getPipelineById,
  getPortById,
} from '../shared/analysis-infrastructure-cascade.ts';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const PIPELINES = [
  {
    id: 'transnorth',
    name: 'TransNorth',
    type: 'gas',
    status: 'operating',
    points: [
      [5, 55],
      [8, 52],
    ],
    capacity: '40 bcm/year',
    operator: 'Test Operator',
    countries: ['NO', 'DE'],
  },
];

// singapore sits ~295km from the malacca_strait fixture (inside the 500km radius);
// rotterdam is far outside it.
const PORTS = [
  { id: 'singapore', name: 'Port of Singapore', lat: 1.26, lon: 103.84, country: 'Singapore', type: 'mixed', rank: 2, note: '' },
  { id: 'rotterdam', name: 'Port of Rotterdam', lat: 51.9, lon: 4.5, country: 'Netherlands', type: 'container', rank: 10, note: '' },
];

const WATERWAYS = [
  { id: 'malacca_strait', chokepointId: 'malacca_strait', name: 'MALACCA STRAIT', lat: 2.5, lon: 101.5, description: 'Major oil shipping route' },
];

function buildFixtureGraph() {
  return buildDependencyGraph({
    pipelines: PIPELINES,
    ports: PORTS,
    waterways: WATERWAYS,
  });
}

function closeTo(actual, expected, message) {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    `${message}: expected ~${expected}, got ${actual}`,
  );
}

describe('infrastructure cascade core — graph build', () => {
  it('creates one node per asset plus every country reachable from the datasets', () => {
    const stats = getGraphStats(buildFixtureGraph());

    assert.equal(stats.pipelines, 1);
    assert.equal(stats.ports, 2);
    assert.equal(stats.chokepoints, 1);
    // NO/DE from the pipeline, SG/NL from port locations,
    // CN/JP/KR pulled in by the Singapore trade-route + Malacca dependencies.
    assert.equal(stats.countries, 7);
    assert.equal(stats.nodes, 11);
    // 2 pipeline→country, 5 port→country, 4 chokepoint edges.
    assert.equal(stats.edges, 11);
  });

  it('weights port→country edges by port type and rank, and indexes edges both ways', () => {
    const graph = buildFixtureGraph();

    const sgEdge = graph.outgoing.get('port:singapore')?.find(e => e.to === 'country:SG');
    assert.ok(sgEdge, 'singapore should serve country:SG');
    assert.equal(sgEdge.type, 'serves');
    // mixed (0.6) + rank-2 boost ((20-2)/20 * 0.3 = 0.27)
    closeTo(sgEdge.strength, 0.87, 'singapore importance');
    closeTo(sgEdge.redundancy, 0.2, 'top-5 ports are harder to replace');

    assert.ok(
      graph.incoming.get('country:SG')?.some(e => e.from === 'port:singapore'),
      'incoming index must mirror the outgoing edge',
    );
  });

  it('links chokepoints only to ports inside the 500km radius', () => {
    const graph = buildFixtureGraph();
    const access = (graph.outgoing.get('chokepoint:malacca_strait') ?? []).filter(
      e => e.type === 'controls_access',
    );

    assert.deepEqual(access.map(e => e.to), ['port:singapore']);
  });

  it('falls back to the bundled pipeline and port datasets when none are supplied', () => {
    const stats = getGraphStats(buildDependencyGraph({ waterways: [] }));

    assert.ok(stats.pipelines >= 20, `expected the bundled PIPELINES, got ${stats.pipelines}`);
    assert.ok(stats.ports >= 20, `expected the bundled PORTS, got ${stats.ports}`);
  });
});

describe('infrastructure cascade core — cascade simulation', () => {
  it('propagates a pipeline failure to the countries it serves', () => {
    const result = calculateCascade(buildFixtureGraph(), 'pipeline:transnorth', 1.0);

    assert.ok(result);
    assert.equal(result.source.name, 'TransNorth');
    assert.equal(result.redundancies, undefined, 'the cable-only alternatives list is gone');
    assert.equal(result.dataQuality, undefined, 'the cable estimate caveat is gone');

    assert.deepEqual(result.countriesAffected.map(c => c.country).sort(), ['DE', 'NO']);
    const no = result.countriesAffected.find(c => c.country === 'NO');
    // 0.2 strength * (1 - 0.3 redundancy) = 0.14 → low
    assert.equal(no.impactLevel, 'low');
    closeTo(no.affectedCapacity, 0.14, 'NO capacity share');

    const node = result.affectedNodes.find(n => n.node.id === 'country:NO');
    assert.equal(node.pathLength, 1);
    assert.deepEqual(node.dependencyChain, ['pipeline:transnorth', 'country:NO']);
  });

  it('scales impact with disruptionLevel and drops sub-threshold effects', () => {
    const graph = buildFixtureGraph();

    const half = calculateCascade(graph, 'chokepoint:malacca_strait', 0.5);
    const halfJp = half.countriesAffected.find(c => c.country === 'JP');
    assert.equal(halfJp.impactLevel, 'medium', '0.6 * 0.5 * 0.7 = 0.21 → medium');

    const faint = calculateCascade(graph, 'pipeline:transnorth', 0.2);
    assert.deepEqual(
      faint.countriesAffected,
      [],
      '0.2 * 0.2 * 0.7 = 0.028 falls under the 0.05 impact floor',
    );
  });

  it('walks multi-hop chokepoint → port → country chains and multiplies path capacity', () => {
    const result = calculateCascade(buildFixtureGraph(), 'chokepoint:malacca_strait', 1.0);

    assert.deepEqual(
      result.countriesAffected.map(c => c.country),
      ['SG', 'CN', 'JP', 'KR'],
      'sorted by impact level, then by affected capacity',
    );

    const sg = result.affectedNodes.find(n => n.node.id === 'country:SG');
    assert.equal(sg.pathLength, 2);
    assert.deepEqual(sg.dependencyChain, [
      'chokepoint:malacca_strait',
      'port:singapore',
      'country:SG',
    ]);

    // (0.7 * 0.8) * (0.87 * 0.8)
    const sgImpact = result.countriesAffected.find(c => c.country === 'SG');
    closeTo(sgImpact.affectedCapacity, 0.56 * 0.696, 'chained path capacity');

    // Direct chokepoint → country edge: 0.7 * (1 - 0.3)
    const cn = result.countriesAffected.find(c => c.country === 'CN');
    closeTo(cn.affectedCapacity, 0.49, 'direct trade-dependency capacity');
    assert.equal(cn.impactLevel, 'medium');
  });

  it('returns null for an unknown source id', () => {
    const graph = buildFixtureGraph();
    assert.equal(calculateCascade(graph, 'pipeline:does-not-exist', 1.0), null);
    assert.equal(calculateCascade(graph, 'country:NO', 1.0)?.affectedNodes.length, 0);
  });
});

describe('infrastructure cascade core — lookups', () => {
  it('finds pipelines and ports in a supplied dataset', () => {
    assert.equal(getPipelineById('transnorth', PIPELINES)?.name, 'TransNorth');
    assert.equal(getPortById('rotterdam', PORTS)?.country, 'Netherlands');
    assert.equal(getPipelineById('nope', PIPELINES), undefined);
    assert.equal(getPortById('nope', PORTS), undefined);
  });

  it('defaults to the bundled datasets', () => {
    assert.equal(getPipelineById('keystone')?.name, 'Keystone Pipeline');
    assert.equal(getPortById('shanghai')?.country, 'China');
  });
});

describe('infrastructure cascade core — server importability', () => {
  const SERVER_IMPORTABLE = [
    'shared/analysis-infrastructure-cascade.ts',
    'shared/pipelines-data.ts',
    'shared/ports-data.ts',
  ];

  for (const relPath of SERVER_IMPORTABLE) {
    it(`${relPath} has no client-only imports`, () => {
      const src = readFileSync(resolve(repoRoot, relPath), 'utf-8');
      assert.ok(
        !/from\s*['"]@\//.test(src),
        `${relPath} must not import through the @/ (src) alias — it has to bundle server-side`,
      );
      assert.ok(
        !/from\s*['"][^'"]*\/src\//.test(src),
        `${relPath} must not reach into src/`,
      );
    });
  }
});
