import type { BriefEnvelope } from '../../shared/brief-envelope.js';

/** Render options. */
export interface RenderBriefMagazineOptions {
  /**
   * ISO-2 country codes the recipient currently follows. Optional;
   * the renderer accepts an empty / missing list as "no follows
   * known" and stamps every story with `data-followed="0"`. Used
   * solely to bake the `followed` flag into the U11 `brief-thread-open`
   * telemetry event emitted from the magazine — never affects layout
   * or visible content.
   */
  followedCountries?: readonly string[];
  /**
   * Which self-hosted font file set to link, from briefFontPlatform(user-agent) in
   * brief-font-platform.js. Unknown or missing values use the 'plain' set.
   */
  fontPlatform?: string;
}

export function renderBriefMagazine(
  envelope: BriefEnvelope,
  options?: RenderBriefMagazineOptions,
): string;

/**
 * Validates the entire envelope (closed-key contract, field shapes,
 * version, and the `surfaced === stories.length` cross-field rule).
 * Shared between the renderer (call site: `renderBriefMagazine`) and
 * preview readers that must honour the same contract so a "ready"
 * preview never points at an envelope the renderer will reject.
 */
export function assertBriefEnvelope(envelope: unknown): asserts envelope is BriefEnvelope;
