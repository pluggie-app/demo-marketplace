import { loadCatalogue, type Catalogue } from "../../src/catalogue.ts";
import { readPage } from "../../src/data.ts";
import type { Mcp } from "../../src/mcp.ts";
import { listReviews, type Review } from "../../src/reviews.ts";
import { EVERYBODY, ruled, rulingsOf } from "../../src/rulings.ts";
import { isDemo, type Visitor } from "../../src/visitor.ts";

/** What every visitor reads, kept for a short time in this Worker so a page rarely waits for Pluggie. */

export interface PublicData {
  catalogue: Catalogue;
  reviews: Review[];
}
type Page = Awaited<ReturnType<typeof readPage>>;
export type WaitUntil = (work: Promise<unknown>) => void;

const FRESH_MS = 20_000;
const USABLE_MS = 10 * 60_000;

/** Answers from memory; an older value is served once more while a new one loads. */
export class Remembered<T> {
  private held: { value: T; at: number } | undefined;
  private loading: Promise<T> | undefined;

  constructor(private readonly load: (mcp: Mcp) => Promise<T>) {}

  async get(mcp: Mcp, waitUntil: WaitUntil, now = Date.now()): Promise<T> {
    const age = this.held ? now - this.held.at : Infinity;
    if (this.held && age < FRESH_MS) return this.held.value;
    this.loading ??= this.load(mcp)
      .then((value) => {
        this.held = { value, at: Date.now() };
        return value;
      })
      .finally(() => {
        this.loading = undefined;
      });
    if (!this.held || age > USABLE_MS) return this.loading;
    waitUntil(
      this.loading.catch((err: unknown) =>
        console.error(JSON.stringify({ level: "error", step: "refresh", detail: String(err) })),
      ),
    );
    return this.held.value;
  }

  forget(): void {
    this.held = undefined;
    this.loading = undefined;
  }
}

export const publicData = new Remembered<PublicData>(async (mcp) => {
  const [catalogue, reviews, rulings] = await Promise.all([
    loadCatalogue(mcp),
    listReviews(mcp),
    rulingsOf(mcp, EVERYBODY),
  ]);
  return ruled({ catalogue, reviews }, rulings);
});

const pages = new Map<string, Remembered<Page>>();
export function contentPage(mcp: Mcp, slug: string, waitUntil: WaitUntil): Promise<Page> {
  let page = pages.get(slug);
  if (!page) {
    page = new Remembered((m) => readPage(m, slug));
    pages.set(slug, page);
  }
  return page.get(mcp, waitUntil);
}

export function forgetAll(): void {
  publicData.forget();
  pages.clear();
}

/** The public shop; a demo visit also sees what its own sample staff decided. */
export async function shopFor(
  visitor: Pick<Visitor, "id"> | null,
  mcp: Mcp,
  waitUntil: WaitUntil,
): Promise<PublicData> {
  if (!visitor || !isDemo(visitor.id)) return publicData.get(mcp, waitUntil);
  const [shop, rulings] = await Promise.all([
    publicData.get(mcp, waitUntil),
    rulingsOf(mcp, visitor.id),
  ]);
  return ruled(shop, rulings);
}
