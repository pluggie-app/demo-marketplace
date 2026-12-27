/** The parts somebody can play in one demo visit, and where each of them starts. */
export const PARTS = {
  shopper: { name: "Shopper", start: "/account" },
  maker: { name: "Maker", start: "/workspace" },
  support: { name: "Support agent", start: "/staff" },
  manager: { name: "Marketplace manager", start: "/staff" },
  finance: { name: "Finance", start: "/staff" },
} as const;
export type Part = keyof typeof PARTS;
export const DEMO_PARTS = Object.keys(PARTS) as [Part, ...Part[]];
export const isPart = (value: string | undefined): value is Part =>
  value !== undefined && Object.hasOwn(PARTS, value);
