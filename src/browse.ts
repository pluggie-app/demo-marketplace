/** Search, filters and order of the shop. Pure, so the browser uses it too. */

export interface Product {
  handle: string;
  title: string;
  description: string;
  vendor: string;
  kind: string;
  material: string;
  image: string;
  priceFrom: number;
  options: { name: string; values: string[] }[];
  skus: { code: string; options: Record<string, string> }[];
}

export const FACETS = ["vendor", "kind", "material"] as const;
export type FacetKey = (typeof FACETS)[number];

export const SORTS = ["featured", "price-asc", "price-desc", "name"] as const;
export interface BrowseQuery {
  q: string;
  vendor?: string | undefined;
  kind?: string | undefined;
  material?: string | undefined;
  /** Prices in cents. */
  min?: number | undefined;
  max?: number | undefined;
  sort: (typeof SORTS)[number];
}

/** Reads the filters from an address; anything it does not know is left out. */
export function readQuery(params: URLSearchParams): BrowseQuery {
  const dollars = (key: string): number | undefined => {
    const value = Number(params.get(key) || NaN);
    return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : undefined;
  };
  return {
    q: (params.get("q") ?? "").trim().slice(0, 100),
    vendor: params.get("vendor") || undefined,
    kind: params.get("kind") || undefined,
    material: params.get("material") || undefined,
    min: dollars("min"),
    max: dollars("max"),
    sort: SORTS.find((s) => s === params.get("sort")) ?? "featured",
  };
}

/** Facet filters the shopper has chosen, then the text search, the price range and the order. */
export function applyQuery(products: readonly Product[], q: BrowseQuery): Product[] {
  const words = q.q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = products.filter((p) => matches(p, q, words));
  const sorted = [...hits];
  if (q.sort === "price-asc") sorted.sort((a, b) => a.priceFrom - b.priceFrom);
  if (q.sort === "price-desc") sorted.sort((a, b) => b.priceFrom - a.priceFrom);
  if (q.sort === "name") sorted.sort((a, b) => a.title.localeCompare(b.title));
  return sorted;
}

function matches(p: Product, q: BrowseQuery, words: string[]): boolean {
  if (q.vendor && p.vendor !== q.vendor) return false;
  if (q.kind && p.kind !== q.kind) return false;
  if (q.material && p.material !== q.material) return false;
  if (q.min !== undefined && p.priceFrom < q.min) return false;
  if (q.max !== undefined && p.priceFrom > q.max) return false;
  const text = `${p.title} ${p.description} ${p.vendor} ${p.kind} ${p.material}`.toLowerCase();
  return words.every((w) => text.includes(w));
}

export interface FacetValue {
  value: string;
  count: number;
}

/**
 * Counts per facet value. Each facet ignores its own filter, so choosing a maker still shows the others
 * (the usual faceted-search behaviour).
 */
export function facetCounts(
  products: readonly Product[],
  q: BrowseQuery,
): Record<FacetKey, FacetValue[]> {
  const out = {} as Record<FacetKey, FacetValue[]>;
  for (const key of FACETS) {
    const scope = applyQuery(products, { ...q, [key]: undefined });
    const counts = new Map<string, number>();
    for (const p of scope) counts.set(p[key], (counts.get(p[key]) ?? 0) + 1);
    out[key] = [...counts]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  }
  return out;
}
