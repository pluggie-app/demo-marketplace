# What Pluggie does not offer yet

Found while building Loomhaven. Each line says what the shop does instead.

## Accounts

- **No change of password.** Auth has no operation for a signed-in person to change it. The settings page says so.
- **A forgotten password needs e-mail,** which is off in this environment. The sign-in page says so.
- **No roles for a project's own people.** A maker is whoever owns a record in the `vendors` collection, and the Worker checks that on every request.
- **No way to create a person from the server.** The demo therefore signs its own short visits instead of using a real account.
- **Sign-in is limited to about 60 a minute for each address,** and a Worker's visitors share addresses.
- **An account with two-step sign-in cannot sign in here,** because the shop has no screen for the second step.
- **Leaving Google half-way ends on a Pluggie page.** Auth shows an error there and does not send the person back to the shop.

## Shop data

- **No order service in this environment.** Orders, parcels and carts are Content collections, priced from Catalog.
- **No search service in this environment.** Filters and search run in the browser over the product list.
- **Content changes do not reach Webhooks.** The shop publishes its order events itself.
- **Media uploads are not idempotent.** A repeated upload stores the photo twice, so the setup looks first.
- **A free project holds 20 collections and 1,000 records.** Staff rulings therefore share the notes collection, and the shop keeps only the newest demo visits and erases older ones.
- **Catalog allows 300 calls a minute for each token.** The Worker remembers the public catalogue for 20 seconds.

## Setup

- **`pluggie.yaml` covers content only.** Services, products, templates, events and jobs are created by `npm run up`.
- **A job's webhook has no secret header of its own type.** The shop's jobs send their key as a plain header value.
- **An older server wants to drop its own form collections** (`pluggie_form_versions`, `pluggie_form_submissions`), which `pluggie.yaml` leaves out. It refuses the file with `E_CONFIRM_REQUIRED`. Never confirm it there: that deletes the stored messages.
- **Payments offers only the test processor here,** which is what a demo should use.

## Panels

The staff panel in `panel.yaml` is prepared, not applied. `/staff` stays the working staff area until it is.

- **Buttons, reports, chosen columns and forms are not in the live version.** They wait on lines marked `#+`; `npm run panel:actions` opens them.
- **Read-only and hidden fields are not enforced yet.** Every role may only look, and no role will edit a record by hand.
- **No page for Catalog.** Products and stock are not Content, so the panel has no products page, only a link to the shop, and no report of low stock. The "Change stock" button on a seller asks for the stock code.
- **A page cannot be limited to some records.** Pages and reports also show the sample orders of demo visits.
- **A page shows stored values only.** The shop works out that an order is cancelled or on its way from its parcels, so in the panel a cancelled order keeps its earlier status with a cancelled time beside it.
- **Reports show money in cents.** There is no money format.
- **A button's event does not say the person's role.** Each button therefore stands for one role: `refund` holds support's limit and `refundAny` is the manager's.
- **A project's own token cannot apply a panel.** It needs a person's or an agent's token with `services.manage`.
- **No tool sends money to a seller.** "Record a payout" writes down what was paid; the transfer is made at the bank.
- **A Function made again under a name deleted a moment ago runs with a dead token.** The live test uses a new name each time.
