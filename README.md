# Little Metal Spaceships — Decal Sheet Builder

A single page for laying out true-scale waterslide decals. Customers check a watermarked preview, save a small watermarked proof, and submit the order. The clean print-ready PDF is emailed to Brent.

## Open it

```
npm start
```

That runs `node server.js`. The process listens on `0.0.0.0` and `process.env.PORT`, or port 8780 when `PORT` is unset. On this computer, open `http://127.0.0.1:8780`.

`RESEND_API_KEY` is required before Submit Order can email anyone. `ORDER_FROM_EMAIL` is optional and must be a sender Resend has verified. When it is unset, the server uses `Little Metal Spaceships <onboarding@resend.dev>`, which Resend delivers only to the address on that Resend account. Every order is addressed to brentdietrich@me.com, with the customer’s address as reply-to.

The preview in the browser is marked `LITTLE METAL SPACESHIPS · PROOF`. Download Watermarked Proof saves a PNG at about 72 DPI, capped at 600 px on the long edge, with the same phrase repeated across it. Submit Order builds the unwatermarked PDF in the browser and posts it to `/api/submit-order`. Customers do not get a PDF or SVG download. Brent prints the attached PDF at **Actual size / 100%**.

## Sheet sizes

| Preset | Printed page |
| --- | --- |
| 4×6 in | 288 × 432 pt |
| A6 | 105 × 148 mm |
| A5 | 148 × 210 mm |
| 5×7 in | 360 × 504 pt |
| 8.5×11 in (Letter) | 612 × 792 pt |
| 8×11 in (Full / Max Sheet) | 576 × 792 pt |
| Custom | inches or millimeters, capped at 8×11 in |

Custom width and height keep their aspect ratio and are reduced until the long side is at most 11 in and the short side is at most 8 in. Typing 8 × 11 in is the full sheet. Letter stays 8.5×11 in.

Landscape swaps the two sides of a named preset. On a custom size it swaps the numbers you typed, then the same 8×11 cap applies.

The Sheet panel shows an estimated price for the size you picked. A quarter sheet (4×6 in or A6) is $10.95, a half sheet (A5 or 5×7 in) is $19.95, and a full sheet (8×11 in, 8.5×11 in, or a larger custom size) is $29.95. Orders placed through the Custom Decal Builder have no file setup fee, so the estimate is the sheet price times the number of sheets.

## Ships

The Ships tab builds saucer names, saucer registries, nacelle registries, secondary-hull registries, and hull pennants.

- TOS Constitution and Saladin/Hermes use a 144.4 m saucer, so a 1/3800 model prints at 38.00 mm across and a 1/4000 model at 36.10 mm. Miranda / Reliant uses 131 m. Custom takes a real saucer diameter in meters or millimeters.
- Scales are 1/3800, 1/4000, 1/2500, 1/1400, 1/1000, or any 1/N.
- Saucer lettering is sized from a painted 1/3800 Constitution whose saucer is 38 mm wide: the straight name is about 1.02 mm tall, and the curved registry is about 2.11 mm tall, with a gap of about 1.6 mm between them. Names and registries print in capitals, as `U.S.S.ATLANTIS` and `NCC - 1701`.
- The saucer name is straight and centered over the registry. The registry bows upward at the ends, like the sample sheet. Flatter and Deeper change that smile. The marking-size slider scales the lettering and keeps the curve in proportion.
- Hull stripes sit to the right of the saucer block with open space between the block and the stripes, and a gap about twice the stripe thickness between the rotated stripe and the upright stripe. Ship rows are separated by about a tenth of the saucer diameter so each decal can be cut free.
- A twin-nacelle ship gets one readable pennant and one rotated 180°, so the opposite side reads left to right after the decal is turned over. The chevron and yellow crescent stay on the left, and the red stripe breaks around the registry. Saladin / Hermes gets one readable pennant. Secondary-hull registries are straight text, one readable and one rotated 180°.
- Ink is black, white, red, gold, or any hex color. The stripe is red, black, or none.
- Original Series (TOS) uses Helvetica for ship names and Amarillo USAF for registries. Next Generation (TNG) uses Federation Starfleet for both the name and the registry. The era control sets both faces; each one can still be picked on its own.
- Movie uses the same Federation Starfleet font, colors, red registry outline, and pennants as TNG. On the top saucer, both the ship name and the registry follow parallel smile curves. Each Movie pennant replaces the gold front arrowhead with a gray arrowhead over a red circle, both outlined in black; the mirrored pennant's emblem points the other way. The emblem keeps its original colors. Other nacelle and secondary-hull markings stay as in TNG. Lock style retains Movie.
- Every Klingon set includes four built-in Klingon logos by default, each 3 mm tall, arranged in a row below the text. The logos are vectors in the supplied image's original colors and proportions. **Klingon logos — 4 × 3 mm tall** turns them off or on for that set. The choice is saved with the set and retained by Lock style. The white underbase follows the complete outline of each logo.
- Original Series (TOS) sets include two copies of **Side hull emblem and stripe** by default: a gray panel, an accent-colored head with a yellow crescent, and a split stripe. The second copy is vertically mirrored as on the reference sheet. Their height matches the TOS pennants and scales with the ship. The checkbox is TOS-only and its setting is saved per ship.
- Helvetica in the menu is Liberation Sans Bold (`fonts/LiberationSans-Bold.ttf`), a Helvetica-metric face under the SIL Open Font License (`fonts/OFL.txt`, notice in `fonts/LiberationSans-Bold.txt`). Amarillo USAF (`fonts/AmarilloUSAF.ttf`) is Tom C. Lai’s 1998 aircraft-marking face (shareware). Federation Starfleet (`fonts/FederationStarfleet.ttf`) is the Next Generation face. Saira Condensed Bold remains available. A .ttf or .otf from this computer can replace either face. The print PDF stores the letter outlines. Glyphs keep each font’s own widths.

The page opens with U.S.S.ATLANTIS, U.S.S.CONSTELLATION, U.S.S.ANTARES, and U.S.S.ENDEAVOR at 1/3800. Whatever case is typed, the preview and the print PDF draw the name and registry in capitals.

## Images

**Customer logo uploads are currently disabled.** Logos are built in. The Klingon logo is built into the Klingon decals. The underlying upload code is retained behind LOGO_UPLOAD_ENABLED near the top of server.js, which defaults to false. The server removes the upload tab, panel, and navigation button, and rejects stale orders that report uploaded images. Set LOGO_UPLOAD_ENABLED to true and restart or redeploy to restore customer uploads.

Previous behavior, when uploads are enabled:
Drop PNG, SVG, or WebP files on the Images tab. Set width or height in millimeters (the other side follows the file), a copy count, and optional 90° rotation. Images pack into the space left around the ship blocks, with the cut margin you set. A mark larger than the printable area is placed at the corner and flagged, still at the size you asked for.

## Order

**Download Watermarked Proof (PNG)** saves a low-resolution reference. The long edge is at most 600 px.

**Submit Order** asks for the customer’s name, email, and optional notes, then emails brentdietrich@me.com. The message includes the sheet size, tier, era, scale, ship list, custom-image count, and the price breakdown, and it attaches the unwatermarked PDF. Page 1 is the color artwork. Page 2, when the underbase option is on, is a solid black mask for an opaque white plate. It covers only the non-black markings (white, red, gold, and other colored ink, plus the red outline on TNG saucer registries); anything printed in black ink is left off Page 2, since black needs no white underbase. Crop marks and the calibration bar stay on the color page. The customer’s email is the reply-to address.

The request body is capped at 12 MB. If `RESEND_API_KEY` is missing, the server returns a clear message and does not send mail.

Ship names and registries are vector paths in that PDF. A PNG that is not rotated is embedded as-is. SVG, WebP, and rotated images are rasterized at up to 600 dpi.

## On a store page

Run this server and point the shop at it. The page needs `/api/submit-order` on the same origin.

## Saved on this computer

Sheet choices, the era, the two font choices, and the ship list are stored in this browser under `lms-decal-builder-v1`. A font loaded from this computer is kept for the session. Customer-uploaded images are not saved and are ignored while logo uploads are disabled. Open the page with `?fresh=1` to start from the example fleet in The Original Series.

## PDF download option

**Currently disabled.** Color printing is the only ordering option. The Delivery section, saved download-page links, download pages, and payment webhook are hidden or disabled, and the server rejects PDF download orders. All of the code is kept.

The single switch is PDF_DOWNLOAD_ENABLED near the top of server.js; its default is false. To re-enable the option, change it to `var PDF_DOWNLOAD_ENABLED = true;`, commit, push to main, and deploy Render. This restores the Delivery section, PDF checkout, saved download-page link, and download pages together. Set it back to false and redeploy to disable it again.

The following describes the feature when it is enabled.

The Sheet size tab has a Delivery choice: **Color print** (default) or **PDF download · $10.00**.

- Color print works as before: the sheet variant for the chosen size, times the number of sheets, and the customer does not get the PDF.
- PDF download charges the hidden Shopify product "Custom Decal PDF Download" (variant 51431194951855, override with SHOPIFY_VARIANT_PDF), quantity 1, $10.00. Before the customer goes to checkout, Brent is emailed the PDF with the subject "PDF DOWNLOAD order <ref> - <customer email> ($10.00)".
- After submitting, the customer lands on a builder download page at /download/<token>. The token is random (32 bytes) and the link expires after 72 hours (PDF_DOWNLOAD_TTL_HOURS). The Pay $10.00 button opens Shopify checkout in a new tab, so the download page stays open and checks for payment. The builder also remembers the page and shows a "Your PDF download page" link. The page URL is saved on the Shopify order as the Decal_Download_Page attribute.

Automatic release needs SHOPIFY_WEBHOOK_SECRET, the signing secret shown under Settings > Notifications > Webhooks in Shopify admin. Create a webhook there for Order payment (orders/paid), format JSON, URL https://lms-decal-builder.onrender.com/api/shopify/orders-paid. The endpoint checks the X-Shopify-Hmac-Sha256 signature and releases the PDF only when the order is paid, not cancelled, contains the PDF variant, and carries the matching Decal_Order_Ref.

If SHOPIFY_WEBHOOK_SECRET is not set, automatic release stays off. The download page tells the customer the PDF will be emailed after payment, and Brent's email says to send it himself.

Pending PDFs are stored on the local filesystem (PDF_STORE_DIR, default the system temp folder). On Render's free plan that storage is ephemeral, so a restart, redeploy, or spin-down after inactivity deletes pending files. Brent's emailed copy is the fallback.

## Custom Decal Sheet Tool (`/custom`)

A separate custom decal sheet builder is served at `/custom` for non-Trek custom requests. The existing Star Trek builder at `/` remains unchanged and continues to respect `PDF_DOWNLOAD_ENABLED=false` and `LOGO_UPLOAD_ENABLED=false`.

### Features
- **Mode toggle:** switch between **Start from a template** (text, outlines, badges, numbers, accent stripes) and **Upload my art** (SVG and PNG uploads), or combine both on one sheet.
- **Upload mode:** SVG and PNG files (up to 5 MB each, up to 20 files), mm sizing with aspect ratio locked, quantity per item (up to 40), auto-packing onto the sheet, low-resolution PNG warnings (< 300 DPI), thin SVG stroke warnings (< 0.15 mm), and SVG sanitization (strips `<script>`, `<foreignObject>`, event handlers, external references, and unsafe URIs).
- **Fonts:** bundled Liberation Sans (built-in sans-serif) plus customer `.ttf` / `.otf` font upload (up to 2 MB).
- **Rights confirmation:** required checkbox confirming ownership/permission to print uploaded artwork and fonts, enforced on both client and server.

### Scale presets
The custom tool has a scale preset picker for infantry, heavy troops, light vehicles or mechs, and small- and larger-scale aircraft. Each preset sets the default width of new template markings and uploaded artwork to the midpoint of its recommended range. Customers can type any size while keeping proportions locked. Changing the preset affects new items; **Apply to all items** also resizes existing items. **Custom size** keeps the previous default sizing. The existing text and marking styles remain available under **Shape**. Edit `SCALE_PRESETS` in `js/custom-utils.js` to change the presets.


Sheet sizes and prices match the Trek builder: Quarter ($10.95), Half ($19.95), Full ($29.95).

Optional environment variables for a separate Shopify product (defaulting to the Trek variant IDs if unset):
- `CUSTOM_VARIANT_QUARTER` (default `51274415145135`)
- `CUSTOM_VARIANT_HALF` (default `51274415177903`)
- `CUSTOM_VARIANT_FULL` (default `51274415210671`)

Checkout permalinks include `attributes[Decal_Order_Ref]` and `attributes[Decal_Tool]=Custom upload`.

### Order Email & Attachment Size Limits
`POST /api/submit-custom-order` emails Brent the print-ready sheet PDF plus original uploaded artwork (re-sanitized for SVGs) and any uploaded font via Resend. To stay safely within Resend's 40 MB total email payload limit (after base64 expansion), attachments are capped at 24 MB decoded bytes. The print-ready sheet PDF is always attached first; if original source files exceed the remaining budget, they are omitted from the email and clearly listed in the email body so Brent can request them by replying to the customer.
