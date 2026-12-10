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

## Card scanner
Search > camera button. Point the phone at a card: it finds the card's edges, flattens it and matches the picture
against a fingerprint of every English card (scan/index.bin, about 4 MB, loaded on first scan and then cached).
When reprints share the same picture, it reads the printed number to pick the right one. All on the phone, no server.
- The fingerprints are rebuilt every Tuesday by the "Scanner index" GitHub Action, so new sets become scannable
  (run it by hand from the Actions tab after a set releases).
- scripts/scan/photos.py and e2e.mjs test the scanner on fake phone photos; they run when the scanner code changes.

## Collectr import
Settings > Import from Collectr > choose the CSV export. Matches on Set + Card Number, falls back to card name.
Rows whose set isn't in TCGdex yet are kept and retried automatically once a day.

## Share your collection with someone in your household
Settings > Share this collection > enter their email > Invite. They get a sign-in link, open the app on their own phone,
and it asks them to join. You both then see and edit the same collection from your own logins.
Edits made at the same time are merged card by card; if you both change the very same card, the most recent save wins.
Needs section 7 of supabase/schema.sql (run the whole file again in the Supabase SQL editor, it's safe to re-run).
