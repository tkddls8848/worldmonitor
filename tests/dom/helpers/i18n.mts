/**
 * i18n bootstrap for the DOM-behavioral gate tests (#5634).
 *
 * i18next is a module singleton that the app initialises in `initI18n()`.
 * Nothing initialises it under test, and an uninitialised i18next returns
 * `undefined` from `t()` — so every locked-state assertion comparing one
 * reason's copy to another would trivially hold with both sides `undefined`.
 * That is a whole-suite false pass, so `initTestI18n()` loads the REAL
 * production dictionary and then asserts a probe key actually resolved.
 */

import i18next from 'i18next';

import en from '@/locales/en.json';

/**
 * Initialise the i18next singleton with the real English dictionary.
 *
 * Deliberately NOT `initI18n()` from `@/services/i18n`: that path runs
 * navigator language detection, localStorage migration and an async
 * `import.meta.glob` preload whose timing would make copy assertions racy.
 * The dictionary here is the same file that preload ends up merging, so the
 * strings under test are the ones users see.
 */
export async function initTestI18n(): Promise<void> {
  if (!i18next.isInitialized) {
    await i18next.init({
      lng: 'en',
      fallbackLng: 'en',
      resources: { en: { translation: en as Record<string, unknown> } },
      interpolation: { escapeValue: false },
    });
  }

  // Fail loudly rather than let the suite pass on `undefined` copy.
  const probe = i18next.t('components.exportGate.upgradeCta');
  if (typeof probe !== 'string' || probe.length === 0) {
    throw new Error(`[dom-harness] i18n did not initialise — t() returned ${String(probe)}`);
  }
}

/** Translate through the same singleton the components use. */
export function tt(key: string, options?: Record<string, unknown>): string {
  return i18next.t(key, options);
}

/**
 * Switch the English singleton to another real catalogue, keeping English
 * loaded beside it the way the app does for a non-English user. Call
 * `restoreEnglish()` afterwards: the singleton outlives the test.
 */
export async function useCatalogue(lng: string, dictionary: Record<string, unknown>): Promise<void> {
  await initTestI18n();
  i18next.addResourceBundle(lng, 'translation', dictionary, true, true);
  await i18next.changeLanguage(lng);
  if (i18next.language !== lng) {
    throw new Error(`[dom-harness] asked for ${lng}, i18next reports ${i18next.language}`);
  }
}

export async function restoreEnglish(): Promise<void> {
  await i18next.changeLanguage('en');
}
