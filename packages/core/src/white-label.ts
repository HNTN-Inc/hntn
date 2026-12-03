/**
 * One white_label config per workspace/app decides product names, logo, colours and tag domain.
 * Built now, used later. Not wired into hinton-ad-app in this build.
 */
export interface WhiteLabel {
  name: string;
  logoUrl: string | null;
  tagDomain: string;
  productNames: { tag: string; ai: string; app: string };
  colors?: { primary?: string };
  poweredBy: boolean;
}

export const SIGMERE_DEFAULT: WhiteLabel = {
  name: "Sigmere",
  logoUrl: null, // use @hntn/sigmere-brand files
  tagDomain: "tag.sigmere.com",
  productNames: { tag: "Sigmere tag", ai: "Sigmere AI", app: "Sigmere" },
  poweredBy: false,
};

export const HNTN_WHITE_LABEL: WhiteLabel = {
  name: "Hinton Ad",
  logoUrl: null,
  tagDomain: "tag.hintonad.com",
  productNames: { tag: "Hinton Tag", ai: "Hinton AI", app: "Hinton Ad" },
  poweredBy: false,
};

export function resolveWhiteLabel(raw: Partial<WhiteLabel> | null | undefined): WhiteLabel {
  if (!raw || !raw.name) return SIGMERE_DEFAULT;
  return {
    ...SIGMERE_DEFAULT,
    ...raw,
    productNames: { ...SIGMERE_DEFAULT.productNames, ...(raw.productNames ?? {}) },
  };
}
