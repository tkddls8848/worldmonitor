#!/usr/bin/env node
// Standalone run for supply_chain:portwatch-ports, kept out of
// seed-bundle-portwatch.mjs: ArcGIS Daily_Ports_Data queries scale poorly with
// the number of countries and exceeded that bundle's time budget. Each run caps
// cold refreshes at 30 countries and publishes complete rolling coverage from
// validated country caches below the seven-day hard expiry, without requiring
// every country to match today's upstream date.
import { runBundle, HOUR } from './_bundle-runner.mjs';

await runBundle('portwatch-port-activity', [
  {
    label: 'PW-Port-Activity',
    script: 'seed-portwatch-port-activity.mjs',
    seedMetaKey: 'supply_chain:portwatch-ports',
    canonicalKey: 'supply_chain:portwatch-ports:v1:_countries',
    // 12h interval gate matches the declared Railway cron and prevents
    // rapid-fire manual retriggers.
    intervalMs: 12 * HOUR,
    // 540s section timeout — full budget for the one section. Bundle
    // runner still SIGTERMs if the child hangs, and the seeder's
    // SIGTERM handler releases the lock + extends TTLs.
    timeoutMs: 540_000,
  },
], { maxBundleMs: 570_000 });
