# What Pluggie does not offer yet

Found while building Loomhaven. Each line says what the shop does instead.

## Accounts

- **No change of password.** Auth has no operation for a signed-in person to change it. The settings page says so.
- **A forgotten password needs e-mail,** which is off in this environment. The sign-in page says so.
- **No roles for a project's own people.** A maker is whoever owns a record in the `vendors` collection, and the Worker checks that on every request.
- **No way to create a person from the server.** The demo therefore signs its own short visits instead of using a real account.
- **Sign-in is limited to about 60 a minute for each address,** and a Worker's visitors share addresses.
- **An account with two-step sign-in cannot sign in here,** because the shop has no screen for the second step.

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
