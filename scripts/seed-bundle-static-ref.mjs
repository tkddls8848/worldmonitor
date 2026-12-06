#!/usr/bin/env node
import { runBundle, DAY, WEEK } from './_bundle-runner.mjs';

// The LIGHT half of static-ref. The three expensive members (Arms-Suppliers,
// Military-Bases, Mineral-Production) moved to seed-bundle-static-ref-heavy in
// #6806 because they could not coexist with the remaining members under one 570s tick.
//
// The remaining members fit within the 570-second reservation budget.
await runBundle('static-ref', [
  // Keep the two upstreams as separate processes. A World Bank failure cannot
  // prevent a healthy SIPRI publication, and the daily tick lets the wall-time
  // budget defer lower-priority members without missing their real cadence.
  { label: 'Defense-Industrial', script: 'seed-defense-industrial.mjs', seedMetaKey: 'military:defense-industrial', canonicalKey: 'military:industrial-base:v1', intervalMs: 10 * DAY, timeoutMs: 100_000 },
  // OpenStreetMap cables: one bulk Overpass query (about 50s measured 2026-12-06 for ~900 ways)
  // plus the country reverse-geocode. 150s leaves room for a slow Overpass day.
  { label: 'Submarine-Cables', script: 'seed-submarine-cables.mjs', seedMetaKey: 'infrastructure:submarine-cables', canonicalKey: 'infrastructure:submarine-cables:v1', intervalMs: WEEK, timeoutMs: 150_000 },
  { label: 'Chokepoint-Baselines', script: 'seed-chokepoint-baselines.mjs', seedMetaKey: 'energy:chokepoint-baselines', canonicalKey: 'energy:chokepoint-baselines:v1', intervalMs: 400 * DAY, timeoutMs: 60_000 },
  // The data changes annually, but the 20-day refresh interval keeps the
  // deliberately short 30-day canonical TTL alive. A mixed last-good publish
  // still stamps seed-meta now, so the completion marker is the only signal
  // that all three stages were fresh. Without it the daily tick retries
  // instead of sleeping ~16 days on a partial stack.
  { label: 'Demographics-Capability', script: 'seed-demographics-capability.mjs', seedMetaKey: 'demographics:capability', canonicalKey: 'demographics:capability:v1', freshnessMetaKey: 'seed-meta:demographics:capability', completionMetaKey: 'seed-meta:demographics:capability-complete', requireCanonical: true, intervalMs: 20 * DAY, timeoutMs: 65_000 },
], { maxBundleMs: 570_000, prefetchFreshness: true });
