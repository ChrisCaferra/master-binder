# Brand art generators

Source for the app icon (option F, ball card) and the share image `og-share.jpg`.
Rendered with Playwright/Chromium. Fonts are read from /tmp/fonts (Bricolage Grotesque, Instrument Sans, Spline Sans Mono from google/fonts).

- `SET=balls node render-icons.js /tmp/out` renders the ball icon options, full bleed and maskable
- `MARK=F node share.js` renders the share images (`share-ball.png` is the live one)
- `icons/icon.svg` is a hand-drawn vector version of F for the favicon and desktop sidebar
