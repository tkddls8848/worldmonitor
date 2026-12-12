export interface VariantMeta {
  title: string;
  siteName: string;
}

export const VARIANT_META: { full: VariantMeta; [k: string]: VariantMeta } = {
  full: {
    title: 'World Monitor - Real-Time Global Intelligence Dashboard',
    siteName: 'World Monitor',
  },
  finance: {
    title: 'Finance Monitor - Real-Time Markets & Trading Dashboard',
    siteName: 'Finance Monitor',
  },
  commodity: {
    title: 'Commodity Monitor: Live Commodity Markets & Supply Chains',
    siteName: 'Commodity Monitor',
  },
  energy: {
    title: 'Energy Atlas - Live Global Energy Intelligence Dashboard',
    siteName: 'Energy Atlas',
  },
};
