import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');

const seedSrc = readFileSync(resolve(repoRoot, 'scripts/seed-military-cii.mjs'), 'utf8');
const healthSrc = readFileSync(resolve(repoRoot, 'api/health.js'), 'utf8');

function extractConstNumber(src: string, name: string): number {
  const match = new RegExp(`const\\s+${name}\\s*=\\s*(\\d+)\\s*;`).exec(src);
  assert.ok(match, `could not find numeric const ${name}`);
  return Number(match[1]);
}

function extractConstString(src: string, name: string): string {
  const match = new RegExp(`const\\s+${name}\\s*=\\s*'([^']+)'\\s*;`).exec(src);
  assert.ok(match, `could not find string const ${name}`);
  return match[1]!;
}

function extractHealthMilitaryCiiSeedMeta(): { key: string; maxStaleMin: number } {
  const match = /militaryCii:\s*\{\s*key:\s*'([^']+)'\s*,\s*maxStaleMin:\s*(\d+)\s*\}/.exec(healthSrc);
  assert.ok(match, 'api/health.js must define SEED_META.militaryCii');
  return { key: match[1]!, maxStaleMin: Number(match[2]) };
}

function extractHealthMilitaryCiiDataKey(): string {
  const match = /militaryCii:\s*'([^']+)'/.exec(healthSrc);
  assert.ok(match, 'api/health.js must define STANDALONE_KEYS.militaryCii');
  return match[1]!;
}

describe('seed-military-cii production registration', () => {
  it('keeps the seeder output key and freshness metadata aligned with api/health.js', () => {
    const liveKey = extractConstString(seedSrc, 'LIVE_KEY');
    const liveTtlSec = extractConstNumber(seedSrc, 'LIVE_TTL');
    const seedMeta = extractHealthMilitaryCiiSeedMeta();

    assert.equal(liveKey, 'intelligence:military-cii:v1');
    assert.equal(extractHealthMilitaryCiiDataKey(), liveKey);
    assert.equal(seedMeta.key, 'seed-meta:intelligence:military-cii');
    assert.ok(
      liveTtlSec / 60 >= seedMeta.maxStaleMin,
      `LIVE_TTL (${liveTtlSec}s) must keep ${liveKey} alive until the health alarm budget (${seedMeta.maxStaleMin}min)`,
    );
    assert.match(
      seedSrc,
      /writeFreshnessMetadata\(\s*'intelligence'\s*,\s*'military-cii'[\s\S]*?'seed-military-cii'\s*,\s*LIVE_TTL\s*\)/,
      'seed-military-cii must write seed-meta:intelligence:military-cii with the seed-military-cii source label',
    );
  });
});
