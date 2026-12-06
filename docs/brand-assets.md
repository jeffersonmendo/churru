# Tracking brand assets

- Churru wordmark: Fredoka SemiBold, loaded and self-hosted through `next/font/google`. Only the tracking wordmark uses this typeface; application text retains Geist.
- Zelle wordmark: `public/zelle-logo.png`, downloaded from [Zelle's official website](https://www.zelle.com/sites/default/files/2026-02/Zelle-logo-no-tagline-RGB-purple.png). Used only to identify an order's recorded payment method, not to imply affiliation or payment verification.

## Personal combo poster

- Asset: `public/poster-personal-combo.png`, edited with the built-in ImageGen tool.
- Inputs: the original personal combo poster and `public/drink-maltin-polar.png` as the optional beverage reference.
- Copy: **$15** standard combo, **Malta +$3** upgrade; one drink is included.
- Used by the bot's combo picker. Catalog RPCs remain the source of actual prices; the image does not apply a second surcharge.
- Final generation prompt: [personal-combo.txt](image-prompts/personal-combo.txt).
