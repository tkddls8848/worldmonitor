#!/usr/bin/env node
// Writes shared/osm-submarine-cables.json, the OpenStreetMap-derived cable table the
// map layer and cable-health matching read (© OpenStreetMap contributors, ODbL).
// Usage: node scripts/build-cable-baseline.mjs [overpass-response.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { assembleCables, fetchOverpassCables, OSM_ATTRIBUTION } from './seed-submarine-cables.mjs';

const input = process.argv[2];
const overpass = input ? JSON.parse(readFileSync(input, 'utf8')) : await fetchOverpassCables();
const { cables } = assembleCables(overpass);
const out = fileURLToPath(new URL('../shared/osm-submarine-cables.json', import.meta.url));
writeFileSync(out, JSON.stringify({ attribution: OSM_ATTRIBUTION, cables }) + '\n');
console.log(`wrote ${cables.length} cables to ${out}`);
