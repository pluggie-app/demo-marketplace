import { FEE_PERCENT, formatMoney, SHIPPING_CENTS } from "./model.ts";

/** Loomhaven's text pages as first written; Pluggie's content holds the copy the site shows. */
export interface PageSeed {
  slug: string;
  title: string;
  description: string;
  /** Blank lines split blocks. `## ` starts a heading, `- ` a list, `? ` a question with its answer below. */
  body: string;
}

const ship = formatMoney(SHIPPING_CENTS);

export const PAGES: readonly PageSeed[] = [
  {
    slug: "/about",
    title: "A market hall without the drive",
    description: "What Loomhaven is, who it is for, and what is real in this demonstration.",
    body: `Loomhaven sells handmade goods straight from the workshop. One cart, one payment, and every maker packs what they made.

## What we believe

A thing made by one pair of hands should carry that maker's name all the way to your door. So every piece names its workshop, and every parcel comes from the bench it was made on.

## What the makers keep

Makers set their own prices and count their own stock. Loomhaven keeps ${FEE_PERCENT}% of each sale. There is no listing fee and no monthly charge.

## What is real here

Loomhaven is a working demonstration. The five sample workshops and their pieces were made up for it, and payments run in test mode. The accounts, carts, orders, stock and maker workspaces are real software doing real work.`,
  },
  {
    slug: "/how-it-works",
    title: "How Loomhaven works",
    description: "From choosing a piece to opening the parcel, for shoppers and for makers.",
    body: `## For shoppers

- Find a piece by craft, maker, material or price.
- Choose the glaze, size or colour. You see the price and the stock of that exact one.
- Pay once, even when your cart holds work from several makers.
- Each maker packs their own parcel, and you follow each one from your account.
- When it arrives, review the piece. Only people who bought it can.

## For makers

- Open a shop with your name, your town and what you make.
- Add pieces with a photo, a price and how many you have.
- Orders land in your workspace with the address to send them to.
- Mark a parcel as sent, and the shopper sees it at once.
- See what you sold, what Loomhaven kept and what you earned.`,
  },
  {
    slug: "/shipping",
    title: "Shipping and returns",
    description: "What delivery costs, how long it takes, and how to send something back.",
    body: `## Shipping

Shipping is a flat ${ship} for each order, however many makers are in it. Makers aim to send a parcel within three working days. An order from two makers comes as two parcels, each with its own tracking.

## Returns

You have 30 days from delivery to change your mind. Send us a message with your order number and we will tell you where to send the piece. If something arrives broken, include a photo and you will not have to send it back.

## In this demonstration

No money is taken and nothing is posted. Orders, parcels and tracking work as they would, so you can see the whole journey.`,
  },
  {
    slug: "/help",
    title: "Help",
    description: "Answers about orders, payment, accounts and selling.",
    body: `## Orders

? Where is my order?
Open Orders in your account. Each parcel shows whether the maker is packing it, has sent it, or it has arrived.

? Why did my order come in two parcels?
Each maker packs their own work. You paid for shipping once.

? Can I change an order?
Write to us before the maker sends it, with your order number.

## Payment

? Is my card charged?
No. Loomhaven runs in test mode, so you choose a test card and no real card is ever asked for.

? What happens when a test card is declined?
The order is cancelled, the stock goes back on sale and your cart stays as it was.

## Your account

? I forgot my password.
We cannot reset passwords yet, because Loomhaven does not send e-mail. Create a new account with another address, or write to us.

? Can I look around without an account?
Yes. Browse and fill a cart freely. To check out, sign up or try the demo.

? How do I delete my account?
Open Settings in your account and choose Delete account. Your addresses, cart and wishlist go with it.

## Selling

? What does it cost?
Loomhaven keeps ${FEE_PERCENT}% of each sale. Opening a shop is free.

? When does my shop go live?
A new shop starts in review: you can fill it, and shoppers see it once Loomhaven has opened it.`,
  },
  {
    slug: "/sell",
    title: "Sell what your hands make",
    description: "Open a workshop on Loomhaven: your prices, your stock, your name on the parcel.",
    body: `You make the work. Loomhaven brings the shop, the checkout and the order book.

- **Your prices.** You set them, and you change them whenever you like.
- **Your stock.** Count it once. Every sale takes one off, so you never sell a piece twice.
- **Your name.** On the piece, on your own page, on the parcel.

We keep ${FEE_PERCENT}% of each sale. No listing fee, no monthly charge.`,
  },
  {
    slug: "/contact",
    title: "Write to us",
    description: "Ask about an order, a shop or anything else.",
    body: `Tell us what you need. If it is about an order, include its number, which starts with LH.

Loomhaven is a demonstration, so messages are stored but nobody is on duty to answer them.`,
  },
  {
    slug: "/privacy",
    title: "Privacy",
    description: "What Loomhaven stores about you, why, and how to remove it.",
    body: `This page covers the Loomhaven demonstration. Please do not enter details you would not want to test with.

## What we store

- Your name, e-mail address and a protected form of your password, to let you in.
- Your cart, wishlist, addresses and orders, to run the shop.
- Reviews and messages you write.

## What we do not do

- No advertising, no analytics and no tracking by others.
- No real payment details: only test cards work here.
- We do not sell or share your details. A maker sees the name and address on a parcel they have to send, and nothing else.

## Cookies

We set one cookie that remembers who you are for seven days, and a second that ends your session properly when you sign out. Both are needed for the shop to work.

## How long, and how to remove it

Demo visits are erased within about a day, and a cart filled without an account after about eight. An account stays until you delete it under Settings, which removes your addresses, cart and wishlist. Order records stay with the maker, as a shop would have to keep them.

## Where it is kept

Data is stored with Pluggie, the platform Loomhaven is built on. The site is delivered by Cloudflare.`,
  },
  {
    slug: "/terms",
    title: "Terms",
    description: "The rules of using the Loomhaven demonstration.",
    body: `## A demonstration

Loomhaven shows what a marketplace can do. Nothing here is a real sale: no money is taken, no goods are sent, and the sample workshops do not exist.

## Your account

Use an address you own and a password you use nowhere else. You are responsible for what happens under your account. You may delete it at any time.

## Shops

Only list work you made and photos you may use. We may hide a shop or a piece that breaks the law, hurts somebody or misleads shoppers. New shops stay hidden until they have been looked at.

## Reviews

Write about the piece, honestly. We remove abuse.

## No promises

The demonstration is offered as it is. It may change, and its data may be reset.`,
  },
];
