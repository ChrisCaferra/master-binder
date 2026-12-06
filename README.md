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
