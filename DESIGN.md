# Design

The classic luxury hotel site, played straight: large room photography, white space, one booking bar. The owner chose this look and named Taj Hotels as the quality level. Styles live in `public/css/style.css`.

- **Colour:** ink `#1b1b1b` (from the logo), white, stone `#eceeee`, bronze `#86663a` for buttons, small accents and the thin card frames. The home page room chooser sits on ink with white text (the owner chose this "Royal dark" look).
- **Type:** Marcellus for headings and large statements (400 only), Alegreya Sans 400/500/700 for everything else, all upright (the owner chose this pair from the font previews). The text face includes the ₹ sign; Marcellus does not, so keep prices in text roles.
- **Shape:** square corners, no shadows, thin `#d3d7d8` lines for facts and form fields.
- **Photos:** full-bleed or large. A dark overlay sits under white text. Header is white over a dark photo and black on white pages. The home page opens with the owner's building picture under a bright sky, so there the logo, menu and hotel name are black and there is no overlay.
- **Logo:** `logo-ink.png`, turned white with a CSS filter on dark areas. Never redraw or recolour it otherwise.
- **Motion:** the opening photo settles once on load. Hover changes are short. All motion stops for visitors who ask for reduced motion.
- **Main action:** "Check dates", in bronze, always the same words.
- **Missing facts:** shown with a dotted underline by `fill()` until added in `data/hotel.js`.
