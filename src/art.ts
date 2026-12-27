/** Where a piece's own picture lives: one for each value of its first option. */

const slug = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, "-");

export function artOf(handle: string, options: Readonly<Record<string, string>>): string {
  const first = Object.values(options)[0];
  if (first === undefined) throw new Error(`${handle} has no option to picture`);
  return `/art/${handle}/${slug(first)}.webp`;
}
export const detailOf = (handle: string): string => `/art/${handle}/detail.webp`;
export const makerArt = (vendor: string): string => `/art/makers/${vendor}.webp`;
/** Seeded pieces keep their pictures in the app; a maker's own photo is an address at Pluggie. */
export const isOwnArt = (image: string): boolean => image.startsWith("/art/");
/** The picture of the chosen variant. */
export const pictureOf = (
  piece: { handle: string; image: string },
  options: Readonly<Record<string, string>>,
): string => (isOwnArt(piece.image) ? artOf(piece.handle, options) : piece.image);
