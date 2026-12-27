import { BRAND, COLLECTIONS } from "../../src/model.ts";
import type { Mcp } from "../../src/mcp.ts";
import { PAGES } from "../../src/pages.ts";
import { isOwnArt } from "../../src/art.ts";
import type { Visitor } from "../../src/visitor.ts";
import { matchRoute } from "../shared/routes.ts";
import { shopFor, type WaitUntil } from "./public-data.ts";

/** The page the browser starts from: its own title, description and share picture for every address. */

interface Head {
  status: 200 | 404;
  title: string;
  description: string;
  image: string;
  index: boolean;
}

const TAGLINE = "Handmade goods, straight from the maker.";
const lost: Head = {
  status: 404,
  title: "Page not found",
  description: TAGLINE,
  image: "/share/default.png",
  index: false,
};

export async function headFor(
  path: string,
  visitor: Pick<Visitor, "id"> | null,
  mcp: Mcp,
  waitUntil: WaitUntil,
): Promise<Head> {
  const found = matchRoute(path);
  if (!found) return lost;
  const { route, params } = found;
  const page = PAGES.find((p) => p.slug === path);
  const head: Head = {
    ...lost,
    status: 200,
    title: page?.title ?? route.title,
    description: page?.description ?? route.description ?? TAGLINE,
    index: route.section === "public",
  };
  if (route.name === "collection") {
    const c = COLLECTIONS.find((x) => x.slug === params.slug);
    return c ? { ...head, title: c.title, description: c.blurb } : lost;
  }
  if (route.name !== "product" && route.name !== "maker") return head;
  try {
    const { catalogue } = await shopFor(visitor, mcp, waitUntil);
    if (route.name === "product") {
      const p = catalogue.products.find((x) => x.handle === params.handle);
      if (!p) return lost;
      const image = isOwnArt(p.image) ? `/share/${p.handle}.jpg` : p.image;
      return { ...head, title: `${p.title} by ${p.vendor}`, description: p.description, image };
    }
    const v = catalogue.vendors.find((x) => x.slug === params.slug);
    return v ? { ...head, title: v.name, description: v.tagline } : lost;
  } catch (err) {
    console.error(JSON.stringify({ level: "error", step: "title", detail: String(err) }));
    return { ...head, index: false };
  }
}

const escape = (s: string): string =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export function shell(head: Head, url: URL): Response {
  const title = url.pathname === "/" ? `${BRAND}: ${head.title}` : `${head.title} · ${BRAND}`;
  const image = new URL(head.image, url.origin).href;
  const canonical = url.origin + url.pathname;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escape(title)}</title>
<meta name="description" content="${escape(head.description)}">
${head.index ? `<link rel="canonical" href="${escape(canonical)}">` : `<meta name="robots" content="noindex">`}
<meta property="og:site_name" content="${BRAND}">
<meta property="og:type" content="website">
<meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(head.description)}">
<meta property="og:url" content="${escape(canonical)}">
<meta property="og:image" content="${escape(image)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="color-scheme" content="light dark">
<script src="/theme.js"></script>
<meta name="theme-color" content="#EDEFEA" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#141829" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="preload" href="/fonts/young-serif.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/app.css">
<link rel="preload" href="/api/me" as="fetch" crossorigin>
<link rel="preload" href="/api/catalogue" as="fetch" crossorigin>
<script type="module" src="/app.js"></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<div id="app"><p class="boot" role="status">Opening ${BRAND}…</p></div>
<noscript><p class="boot">${BRAND} needs JavaScript to show the shop.</p></noscript>
</body>
</html>`;
  return new Response(html, {
    status: head.status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" },
  });
}
