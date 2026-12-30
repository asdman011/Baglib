import type { SunnahCollectionId } from './types/sunnah';
import type { FeatureId } from './features';

/**
 * KEY-981: what an installed version does not bring yet and says "Coming soon" about. The setup ships it as
 * resources/edition.json (assets/installer/edition.json); a development run has none and keeps everything.
 */
export interface Edition {
  sunnahSoon: SunnahCollectionId[];
  poetryErasSoon: string[];
  featuresSoon: FeatureId[];
  /** Engines that are not offered at all. */
  ocrLeftOut: string[];
  /** The size of a part that is smaller than usual. */
  megabytes: Partial<Record<FeatureId, number>>;
}

export const FULL_EDITION: Edition = { sunnahSoon: [], poetryErasSoon: [], featuresSoon: [], ocrLeftOut: [], megabytes: {} };

const words = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

export function parseEdition(text: string): Edition {
  try {
    const raw = JSON.parse(text) as { sunnah?: { soon?: unknown }; poetry?: { soon?: unknown }; featuresSoon?: unknown; ocrLeftOut?: unknown; megabytes?: Record<string, unknown> };
    return {
      sunnahSoon: words(raw.sunnah?.soon) as SunnahCollectionId[],
      poetryErasSoon: words(raw.poetry?.soon),
      featuresSoon: words(raw.featuresSoon) as FeatureId[],
      ocrLeftOut: words(raw.ocrLeftOut),
      megabytes: Object.fromEntries(Object.entries(raw.megabytes ?? {}).filter(([, value]) => typeof value === 'number')) as Edition['megabytes'],
    };
  } catch { return FULL_EDITION; }
}
