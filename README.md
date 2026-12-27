# Master Binder

Personal Pokémon TCG master set tracker. Static web app, no server or build step.

## Put it online (pick one)
- Netlify Drop: open app.netlify.com/drop, drag this folder in, sign in to keep the site.
- Cloudflare Pages: Workers & Pages > Create > Pages > Upload assets > drop this folder.
- GitHub Pages: push the folder to a repo and enable Pages.

It must be served over https for the home screen install and offline mode to work.

## Add to your phone
iPhone: open the site in Safari > Share > Add to Home Screen.
Android: open in Chrome > menu > Install app.

## Data
- Card data, images and prices: TCGdex (api.tcgdex.net), free, no key.
- Exchange rate: Frankfurter (api.frankfurter.dev), free, no key.
- Prices are TCGplayer US market prices (or Cardmarket EU, switchable) converted to AUD. A guide, not Australian sale prices.
- Your collection is stored in the browser on your device. Use Settings > Download backup regularly.

## Collectr import
Settings > Import from Collectr > choose the CSV export. Matches on Set + Card Number, falls back to card name.
Rows whose set isn't in TCGdex yet are kept and retried automatically once a day.

## Share your collection with someone in your household
Settings > Share this collection > enter their email > Invite. They get a sign-in link, open the app on their own phone,
and it asks them to join. You both then see and edit the same collection from your own logins.
Edits made at the same time are merged card by card; if you both change the very same card, the most recent save wins.
Needs section 7 of supabase/schema.sql (run the whole file again in the Supabase SQL editor, it's safe to re-run).

## Custom collections
Sets > Collections > name one (e.g. Pink Pokémon) > Create. Then tap + Add cards, find cards in Search, Sets or a Pokémon page,
and tap Add a copy in the card's sheet. Copies in a custom collection are kept apart from their sets: they don't tick off
the card or count toward a master set, and their value shows separately on the Binder. They sync and are shared with your
household like the rest of your collection, with no database changes needed.

## Check a card's centring
Search > Check a card's centring, or Check centring in a card's sheet. Photograph the card out of its sleeve, front then back.
It measures the borders and gives the highest PSA grade that centring allows, using PSA's published limits. Drag a line if it
isn't sitting where the border stops. It covers centring only, not corners, edges or surface. Photos stay on your device.
