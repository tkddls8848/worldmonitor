import { SITE_VARIANT } from '@/config/variant';
import { VARIANT_META } from '@/config/variant-meta';

/** The tab title: the variant's name, or the country a `?c=` story link opens. */
export function initPageTitle(): void {
  const variantMeta = VARIANT_META[SITE_VARIANT] ?? VARIANT_META.full;
  const code = new URL(window.location.href).searchParams.get('c')?.toUpperCase();
  if (!code || !/^[A-Z]{2,3}$/.test(code)) {
    document.title = variantMeta.title;
    return;
  }
  const name = new Intl.DisplayNames(['en'], { type: 'region' }).of(code.slice(0, 2)) ?? code;
  document.title = `${name} Intelligence Brief | ${variantMeta.siteName}`;
}
