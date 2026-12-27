# Loomhaven

Loomhaven is a marketplace for handmade goods: independent workshops sell ceramics, textiles, lighting, stationery and jewelry from one shop. It is a complete demo product. The front end is one Cloudflare Worker, and the whole backend is a [Pluggie](https://pluggie.app) project.

**Live:** <https://loomhaven.partners-0a6.workers.dev> (choose "Try the demo" to look around as a shopper or as a maker)

Payments run in test mode. No real card is accepted and no money moves. The sample workshops are made up and labelled as samples.

## What it does

- **Shop:** collections, makers, search with filters, product pages with variants, photos, stock and reviews.
- **Buying:** a cart that survives signing in, a wishlist, saved addresses, checkout with test cards, one parcel for each maker, tracking, and reviews from people who bought the piece.
- **Accounts:** sign up, sign in, orders, messages, and deleting the account.
- **Makers' workspace:** a maker opens a shop, adds pieces with photos and options, changes prices and stock, sends parcels and sees earnings. A maker reaches their own shop and nobody else's.
- **Public pages:** about, how it works, sell, shipping, help, contact, privacy and terms. Their text is edited in Pluggie.
- **Demo visits:** each visitor gets private sample orders. A demo order never uses up a maker's stock, and an hourly job erases old visits and puts sample prices and stock back.

## The services it uses

| Pluggie service | Used for |
| --- | --- |
| Auth | accounts, passwords and sessions |
| Content | makers, orders, parcels, carts, wishlists, addresses, reviews and page text |
| Catalog | products, variants, prices, stock and the hold on stock during checkout |
| Media | photos that makers upload |
| Payments | one test-mode payment for each order |
| Notify | messages about orders, parcels and forgotten carts |
| Jobs | the hourly cart reminder and the hourly tidy |
| Webhooks | `marketplace.order.paid` and `marketplace.order.shipped` events |
| Contact forms | the contact page |

## How it fits together

- The browser talks only to the Worker. The Worker holds the Pluggie token as a secret, and answers with one sentence a person can act on when something fails.
- A person's session is an HttpOnly, signed cookie that lasts seven days. Every write must come from the site's own origin.
- Checkout holds the stock, writes the order, takes the payment, commits the stock, and writes the order and its parcels together. A failure at any step gives the stock and the money back.
- A repeated checkout with the same key returns the first order, so a double press never pays twice.
- A new maker's shop stays out of sight until its `status` is changed from `review` to `open` in Pluggie's content.

## Layout

- `src/` is the shop itself, with no knowledge of HTTP: `orders.ts`, `makers.ts`, `shopper.ts`, `reviews.ts`, `demo.ts`, `catalogue.ts`. `setup.ts` and `data.ts` prepare a project.
- `web/src/` is the Worker, `web/app/` the screens and `web/shared/routes.ts` every address.
- `art/` draws the product pictures. They are made for this project by its own scripts.
- `test/` runs the real Worker against Pluggie in memory (`fake-pluggie.ts`).
- `pluggie.yaml` is the content configuration.

## Work on it

```bash
npm ci
npm run dev      # http://localhost:8788, with Pluggie in memory: no account or token needed
npm run check    # lint, types and tests
```

[QUICKSTART.md](QUICKSTART.md) sets up a project of your own and deploys the shop. [GAPS.md](GAPS.md) lists what Pluggie does not offer yet and what the shop does instead.

## License

MIT. The fonts, Young Serif and Schibsted Grotesk, are under the SIL Open Font License.
