# Steady: "Liquid Glass" design system (iOS 26 look)

This document specifies the visual redesign of Steady so that it looks and feels like a native iOS 26 app built with Apple's Liquid Glass design language. It is written to be implemented directly: tokens are real CSS, components map to the class names that already exist in `css/app.css` and `js/**`, and the last section is a file-by-file plan.

**Non-negotiables (carried over from SPEC.md):**
- Every existing feature, route, keyboard shortcut, ARIA pattern, focus rule and `data-fk` hook keeps working. This is a restyle, plus one small new chrome module.
- Strict CSP stays as it is. No inline `<script>`. No new `style=""` attributes in `index.html`. (`style-src` already allows `'unsafe-inline'`, which is what lets `dom.js` set custom properties through the CSSOM. CSSOM writes such as `el.style.setProperty()` are not blocked by `style-src` anyway.)
- No external fonts, CDNs, images or SVG filters that are fetched from elsewhere. Use the system font stack only.
- Supported floor: iOS/iPadOS 16.4+ Safari (the Home Screen PWA target in SPEC §reminders), plus current Chrome, Firefox and Edge. Anything newer than 16.4 is progressive and has a fallback.
- WCAG 2.2 AA contrast for text (4.5:1, or 3:1 for large text) and 3:1 for UI component boundaries and state glyphs, in light, dark and Increase Contrast.

---

## 1. What Liquid Glass is (research summary)

Sources: Apple HIG *Materials*, *Color*, *Tab bars* and *Typography* (2025–2026 revisions); WWDC25 session 219 "Meet Liquid Glass"; WWDC25 sessions 284 and 323 (building with the new design); Apple Newsroom, June 2025. Links are in section 13.

1. **A functional layer, not a content layer.** Liquid Glass is reserved for controls and navigation (tab bars, toolbars, nav buttons, sheets, menus, alerts) that float above content. The HIG says: "Don't use Liquid Glass in the content layer." Content (lists, cards, tables) uses *standard materials*, meaning plain translucent fills. The one exception is transient controls such as toggles and sliders, which "lift into" glass while being touched.
2. **Optics.** The material *lenses* (bends and concentrates light) instead of only scattering it. **Specular highlights** run along the edges and move with interaction and device motion. **Adaptive shadows** get darker over text and lighter over plain light backgrounds. Larger pieces read as thicker glass: deeper shadow, more refraction, softer scatter.
3. **Two variants, never mixed.** *Regular* blurs and adjusts luminosity for legibility and is the default for everything with text. *Clear* is highly transparent and is only for use over media, with a 35% dark dimming layer when the content behind is bright. Steady uses **Regular only**.
4. **Colour.** Glass has no colour of its own and picks it up from what is behind it. Tint sparingly: put the accent on the *background* of the single primary action (the "Done" / prominent button pattern), not on every control. Small glass elements (tab bar, toolbar) keep monochrome glyphs that flip light or dark for legibility. The selected tab may use the accent.
5. **Shape and concentricity.** Controls are capsules. Containers have corners that are concentric with the device's display corners: inner radius = outer radius − inset. Sheets float, inset from the screen edges, with large concentric corners.
6. **Navigation behaviour.** The tab bar is a floating glass capsule above the content. It can minimize on scroll down and comes back on scroll up, at the top, or on a tab tap. Large titles scroll away with the content and an inline title appears in the bar area. A **scroll edge effect** (a soft blur and fade where content passes under the bars) keeps floating controls legible. No hard divider lines.
7. **Interaction.** Glass reacts to touch: it flexes and lights from inside, with a glow under the fingertip. Morphing transitions are springs. Elements "materialize" by bringing up lensing and opacity rather than by a plain fade.
8. **Accessibility settings.** *Reduce Transparency* makes glass frostier or opaque. *Increase Contrast* makes elements mostly black or white with a contrasting border. *Reduce Motion* tones effects down and turns off elastic behaviour.
9. **Type.** SF Pro with Dynamic Type. iOS 26 leans on bolder, left-aligned headings. Default body is 17 pt and the minimum is 11 pt.

### What the web can and cannot do

| Effect | Web technique | Status |
|---|---|---|
| Frosted blur and vibrancy | `backdrop-filter: blur() saturate() brightness()` with the **`-webkit-` prefix as well** (unprefixed only from Safari 18) | Use. This is the core of the look. |
| Specular rim | A gradient "border" on `::before` using `mask-composite: exclude` (`-webkit-mask-composite: xor`), plus `inset` box-shadows for top highlight and bottom reflection | Use. Cheap, because it is painted once. |
| Lensing and refraction | SVG `feDisplacementMap` through `backdrop-filter: url(#f)` | **Do not use.** It only works in Chromium. Safari parses `backdrop-filter: url()`, so `@supports` reports true, but then renders nothing, and Firefox lacks it too. Since iPhone is the main target, it would be invisible there or would need user-agent sniffing. We fake "lensing" with saturation, a brightness lift, a top sheen gradient and the specular rim. |
| Adaptive light or dark glass | Not possible: CSS cannot sample the backdrop's luminance | Approximate it with a fixed tint per theme, plus a stronger tint at rest and over content (the scroll edge). |
| Motion highlights | CSS `:active` glow, with an optional pointer position written to `--px/--py` | Use, and turn off under Reduced Motion. |
| Springs | CSS `linear()` easing (Safari 17.2+) with a `cubic-bezier()` fallback | Use. |
| Reduce Transparency | `prefers-reduced-transparency` works in Chromium only. **iOS Safari does not expose it** (WebKit bug 175497, still unsupported in Safari 26.x) | Use the media query **and** an in-app "Reduce transparency" switch (section 8). |
| Increase Contrast | `prefers-contrast: more` (Safari 14.1+) | Use. |
| Reduce Motion | `prefers-reduced-motion: reduce` | Use (the rule already exists). |

### iPhone performance rules (hard requirements)

1. **At most 4 live `backdrop-filter` layers on screen**: tab bar, top scroll-edge, one floating button (FAB or nav back button), and one toast *or* sheet. Never put blur on list rows, cards, chips, day chips, calendar cells or anything that repeats or scrolls.
2. Never animate `backdrop-filter`, `filter`, `box-shadow` or `width/height` per frame. Animate only `transform` and `opacity`. The tab bar's shrink changes size once per direction change, not per frame.
3. Keep blur radii at 24px or less for bars and 32px or less for sheets. On iOS the cost grows with blurred area × radius.
4. The ambient background (section 3) is static: no animation, one fixed composited layer.
5. Scroll handling is passive and throttled with `requestAnimationFrame`. The large-title state uses `IntersectionObserver`, not scroll math.
6. Content cards get their "glass" look from a translucent fill over the already-blurry ambient gradient. Blurring a background that is already smooth changes almost nothing, so cards need **no** `backdrop-filter`.

---

## 2. Design tokens

These replace the `:root` / `html[data-theme]` / `@media (prefers-color-scheme: dark)` token blocks at the top of `css/app.css`. **Keep the existing three-block theme pattern** (light defaults on `:root`, explicit `html[data-theme="dark"]`, and `@media (prefers-color-scheme: dark) { html:not([data-theme="light"]) {…} }`) with identical dark values in both dark blocks. Do not switch to `light-dark()`: it needs Safari 17.5, and our floor is 16.4.

**Legacy aliases.** Existing selectors use `--bg --surface --surface-2 --text --text-muted --border --accent --accent-text --accent-soft --danger --ok --warn --warn-soft --focus --shadow --radius --radius-sm`. They stay defined as aliases of the new tokens, so the rest of the stylesheet can be migrated rule by rule without breakage, and so `main.js` can keep reading `--bg` for `theme-color`.

### 2.1 Theme-independent tokens (`:root`)

```css
:root {
  /* safe areas (unchanged) */
  --sat: env(safe-area-inset-top, 0px);
  --sab: env(safe-area-inset-bottom, 0px);
  --sal: env(safe-area-inset-left, 0px);
  --sar: env(safe-area-inset-right, 0px);

  /* typography: system stack only (SF Pro on Apple platforms, no downloads) */
  --font: -apple-system, BlinkMacSystemFont, system-ui, "Helvetica Neue", "Segoe UI", Roboto, Arial, sans-serif;
  --font-rounded: ui-rounded, -apple-system, BlinkMacSystemFont, system-ui, sans-serif; /* SF Pro Rounded in Safari */
  --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;

  /* Dynamic Type scale: iOS "Large" (default) sizes; 1rem = 17px (see §2.4) */
  --t-large-title: 2rem;      /* 34/41 bold   */  --lh-large-title: 1.206;
  --t-title1: 1.647rem;       /* 28/34 bold   */  --lh-title1: 1.214;
  --t-title2: 1.294rem;       /* 22/28 bold   */  --lh-title2: 1.273;
  --t-title3: 1.176rem;       /* 20/25 semibold */ --lh-title3: 1.25;
  --t-headline: 1rem;         /* 17/22 semibold */ --lh-headline: 1.294;
  --t-body: 1rem;             /* 17/22 regular */ --lh-body: 1.294;
  --t-callout: .941rem;       /* 16/21 */         --lh-callout: 1.3125;
  --t-subhead: .882rem;       /* 15/20 */         --lh-subhead: 1.333;
  --t-footnote: .765rem;      /* 13/18 */         --lh-footnote: 1.385;
  --t-caption1: .706rem;      /* 12/16 */         --lh-caption1: 1.333;
  --t-caption2: .647rem;      /* 11/13: absolute minimum, used for tab labels */ --lh-caption2: 1.182;

  /* spacing: 4-pt grid; iPhone content margin 16, 20 on wide phones */
  --s-1: 4px; --s-2: 8px; --s-3: 12px; --s-4: 16px; --s-5: 20px; --s-6: 24px; --s-8: 32px; --s-10: 40px;
  --margin: clamp(16px, 4.2vw, 20px);

  /* radii: concentric system */
  --r-device: 55px;                 /* approx. display corner of Face ID iPhones */
  --sheet-inset: 8px;
  --r-sheet: calc(var(--r-device) - var(--sheet-inset));   /* 47px floating sheet */
  --r-alert: 34px;
  --r-group: 26px;                  /* inset-grouped list / card (iOS 26 list sections) */
  --pad-group: 16px;
  --r-inner: calc(var(--r-group) - var(--pad-group));      /* 10px: things inside a card */
  --r-field: 12px;                  /* text fields, selects */
  --r-capsule: 999px;               /* buttons, chips, tab bar, toasts, switches, segmented */

  /* glass blur levels */
  --blur-edge: 6px;     /* scroll-edge effect */
  --blur-glass: 20px;   /* bars, floating buttons, toasts */
  --blur-thick: 32px;   /* sheets, alerts */
  --glass-sat: 180%;

  /* chrome geometry */
  --tabbar-h: 62px;            /* expanded capsule */
  --tabbar-h-min: 50px;        /* shrunk on scroll */
  --tabbar-inset-x: 20px;
  --tabbar-bottom: max(12px, calc(var(--sab) - 10px));   /* sits down into the home-indicator zone like native */
  --tab-pill-inset: 4px;       /* active pill radius = (h/2) - inset → concentric */
  --navbar-h: 44px;
  --rail-w: 88px;
  --maxw: 720px;

  /* motion: springs (SwiftUI spring(duration:bounce:) sampled to linear()) */
  --ease-snappy: cubic-bezier(.2, .9, .25, 1.04);    /* fallback, ≈ spring(.35, .15) */
  --ease-bouncy: cubic-bezier(.3, 1.35, .5, 1);      /* fallback, ≈ spring(.45, .30) */
  --ease-smooth: cubic-bezier(.32, .72, 0, 1);       /* iOS sheet/push curve */
  --dur-snappy: 450ms; --dur-bouncy: 700ms; --dur-smooth: 440ms; --dur-fast: 160ms;
}
@supports (transition-timing-function: linear(0, 1)) {
  :root {
    --ease-snappy: linear(0, 0.022, 0.079, 0.156, 0.244, 0.336, 0.427, 0.513, 0.592, 0.663, 0.726, 0.78, 0.826, 0.865, 0.897, 0.923, 0.944, 0.961, 0.974, 0.984, 0.992, 0.997, 1.001, 1.003, 1.005, 1.006, 1.006, 1.006, 1.006, 1.006, 1.005, 1.004, 1.004, 1.003, 1.003, 1.002, 1);
    --ease-bouncy: linear(0, 0.033, 0.115, 0.226, 0.35, 0.475, 0.592, 0.697, 0.788, 0.863, 0.922, 0.967, 1, 1.023, 1.037, 1.044, 1.046, 1.045, 1.041, 1.036, 1.03, 1.024, 1.019, 1.014, 1.01, 1.006, 1.004, 1.002, 1, 0.999, 0.998, 0.998, 0.998, 0.998, 0.998, 0.998, 1);
  }
}
```

`--ease-snappy` (450 ms, about 0.6% overshoot) is for state changes such as tab pill, segmented thumb, switch knob and nav title. `--ease-bouncy` (700 ms, about 4.6% overshoot) is for the check-in "pop" and toasts arriving. `--ease-smooth` is for sheets and other large surfaces. These are the curves of SwiftUI `spring(duration:bounce:)` with damping ratio = 1 − bounce, sampled to the settle threshold.

### 2.2 Light theme (`:root` defaults)

Values come from the HIG system palette (June 2025 revision). For colours used as text or state glyphs, the **Increased-contrast** variant is used whenever the default fails 4.5:1 on white. Contrast ratios were measured against `#ffffff` and `#f2f2f7`.

```css
:root {
  color-scheme: light;
  /* backgrounds */
  --bg: #f2f2f7;                 /* systemGroupedBackground */
  --bg-elevated: #ffffff;        /* secondarySystemGroupedBackground (opaque fallback) */
  --material: rgba(255, 255, 255, .72);      /* content-layer "regular material" fill for cards/groups */
  --material-thin: rgba(255, 255, 255, .5);
  /* labels (vibrant-equivalent, solid for guaranteed contrast) */
  --label: #000000;
  --label-2: #6c6c70;            /* secondaryLabel. Accessible gray: 5.2:1 on white, 4.7:1 on #f2f2f7 */
  --label-3: rgba(60, 60, 67, .3);   /* placeholders / decorative only, never informational text */
  --separator: rgba(60, 60, 67, .29);
  --separator-opaque: #c6c6c8;
  /* fills (systemFill family) */
  --fill: rgba(120, 120, 128, .2);
  --fill-2: rgba(120, 120, 128, .16);
  --fill-3: rgba(118, 118, 128, .12);
  --fill-4: rgba(116, 116, 128, .08);
  /* brand accent: Steady keeps indigo (system indigo, light) */
  --accent: #6155f5;             /* text/links/rings: 5.1:1 on white */
  --accent-fill: #6155f5;        /* prominent button bg; white label 5.1:1 */
  --on-accent: #ffffff;
  --accent-soft: color-mix(in srgb, var(--accent) 14%, transparent);
  /* status */
  --danger: #e9152d;      --danger-fill: #e9152d;   /* IC red; white 4.56:1 */
  --ok: #008932;          /* IC green */
  --warn: #a16a00;        --warn-soft: color-mix(in srgb, #ffcc00 22%, transparent);
  --switch-on: #34c759;   /* system green (switch track only; state also shown by knob position) */
  --focus: #0066cc;
  /* glass (Regular variant) */
  --glass-tint: rgba(255, 255, 255, .58);
  --glass-tint-thick: rgba(255, 255, 255, .80);      /* sheets/alerts: text-heavy */
  --glass-sheen: linear-gradient(180deg, rgba(255,255,255,.55) 0%, rgba(255,255,255,0) 42%);
  --glass-rim-hi: rgba(255, 255, 255, .95);           /* specular, top-left */
  --glass-rim-lo: rgba(255, 255, 255, .35);           /* faint reflection, bottom-right */
  --glass-hairline: rgba(0, 0, 0, .08);               /* outer definition on light backdrops */
  --glass-brightness: 1.06;
  --glass-shadow: 0 10px 30px rgba(0, 0, 0, .10), 0 2px 8px rgba(0, 0, 0, .06);
  --glass-shadow-lg: 0 24px 60px rgba(0, 0, 0, .18), 0 4px 14px rgba(0, 0, 0, .08);
  --glass-press-glow: rgba(255, 255, 255, .55);
  --edge-fade: rgba(242, 242, 247, .82);              /* scroll-edge gradient start (= --bg) */
  --dim: rgba(0, 0, 0, .22);                          /* sheet/alert backdrop */
  /* card (content layer) */
  --card-shadow: 0 1px 2px rgba(0, 0, 0, .04), 0 6px 20px rgba(60, 60, 90, .06);
  --thumb-shadow: 0 3px 8px rgba(0, 0, 0, .15), 0 3px 1px rgba(0, 0, 0, .06);
  /* ambient background blobs (§3) */
  --amb-1: rgba(97, 85, 245, .30);   /* indigo */
  --amb-2: rgba(0, 192, 232, .24);   /* cyan */
  --amb-3: rgba(255, 45, 85, .14);   /* pink */
  --amb-4: rgba(52, 199, 89, .12);   /* green */

  /* habit colours: name kept (COLORS in logic/habits.js), values iOS-aligned & AA-safe.
     --c-x: ring/fill/text (≥4.5:1 on white, white glyph on fill ≥4.5:1). --c-x-soft: tinted background. */
  --c-indigo: #6155f5; --c-blue: #1e6ef4; --c-teal: #008198; --c-green: #008932; --c-lime: #5f7f0b;
  --c-amber: #a16a00;  --c-orange: #c55300; --c-red: #e9152d; --c-pink: #e7124d; --c-purple: #b02fc2;
  /* -soft = color-mix(in srgb, var(--c-x) 14%, #fff) written out as static hex for perf */
  --c-indigo-soft: #e9e7fe; --c-blue-soft: #e1ebfd; --c-teal-soft: #dbeef1; --c-green-soft: #dbefe2; --c-lime-soft: #e9efdc;
  --c-amber-soft: #f1e9db; --c-orange-soft: #f8e6db; --c-red-soft: #fcdde0; --c-pink-soft: #fcdde4; --c-purple-soft: #f5e1f7;
  --glyph-on-fill: #ffffff;

  /* legacy aliases (keep until every rule is migrated) */
  --surface: var(--bg-elevated); --surface-2: var(--fill-3); --text: var(--label); --text-muted: var(--label-2);
  --border: var(--separator); --accent-text: var(--on-accent); --shadow: var(--card-shadow);
  --radius: var(--r-group); --radius-sm: var(--r-field);
}
```

### 2.3 Dark theme (both dark blocks, identical)

```css
  color-scheme: dark;
  --bg: #000000;                  /* systemGroupedBackground dark */
  --bg-elevated: #1c1c1e;
  --material: rgba(28, 28, 30, .74);
  --material-thin: rgba(28, 28, 30, .5);
  --label: #ffffff;
  --label-2: #98989f;             /* 5.9:1 on #1c1c1e, 7.3:1 on black */
  --label-3: rgba(235, 235, 245, .3);
  --separator: rgba(84, 84, 88, .6);
  --separator-opaque: #38383a;
  --fill: rgba(120, 120, 128, .36);
  --fill-2: rgba(120, 120, 128, .32);
  --fill-3: rgba(118, 118, 128, .24);
  --fill-4: rgba(118, 118, 128, .18);
  --accent: #7d8aff;              /* indigo dark, nudged lighter for text: ≥5:1 on #1c1c1e */
  --accent-fill: #5e5ce6;         /* prominent button bg; white label 5.1:1 */
  --on-accent: #ffffff;
  --accent-soft: color-mix(in srgb, var(--accent) 22%, transparent);
  --danger: #ff6165;  --danger-fill: #d70015;   /* text = IC red dark; fill keeps white label ≥4.5 */
  --ok: #4ad968;
  --warn: #ffd60a;    --warn-soft: color-mix(in srgb, #ffd60a 16%, transparent);
  --switch-on: #30d158;
  --focus: #5cb8ff;
  --glass-tint: rgba(40, 40, 44, .55);
  --glass-tint-thick: rgba(30, 30, 32, .82);
  --glass-sheen: linear-gradient(180deg, rgba(255,255,255,.10) 0%, rgba(255,255,255,0) 40%);
  --glass-rim-hi: rgba(255, 255, 255, .34);
  --glass-rim-lo: rgba(255, 255, 255, .10);
  --glass-hairline: rgba(0, 0, 0, .5);
  --glass-brightness: .92;
  --glass-shadow: 0 10px 30px rgba(0, 0, 0, .45), 0 2px 8px rgba(0, 0, 0, .3);
  --glass-shadow-lg: 0 24px 60px rgba(0, 0, 0, .6), 0 4px 14px rgba(0, 0, 0, .4);
  --glass-press-glow: rgba(255, 255, 255, .18);
  --edge-fade: rgba(0, 0, 0, .78);
  --dim: rgba(0, 0, 0, .48);
  --card-shadow: none;
  --thumb-shadow: 0 3px 8px rgba(0, 0, 0, .4);
  --amb-1: rgba(109, 124, 255, .30);
  --amb-2: rgba(60, 211, 254, .16);
  --amb-3: rgba(255, 55, 95, .14);
  --amb-4: rgba(48, 209, 88, .10);
  /* habit colours: iOS dark system values (all ≥4.5:1 on #1c1c1e); glyph on fill is black */
  --c-indigo: #6d7cff; --c-blue: #0091ff; --c-teal: #00d2e0; --c-green: #30d158; --c-lime: #b6dc5a;
  --c-amber: #ffd600;  --c-orange: #ff9230; --c-red: #ff4245; --c-pink: #ff375f; --c-purple: #db34f2;
  --c-indigo-soft: #1e2140; --c-blue-soft: #0b2540; --c-teal-soft: #073538; --c-green-soft: #0f3318; --c-lime-soft: #2c3519;
  --c-amber-soft: #3a3208; --c-orange-soft: #3d2610; --c-red-soft: #3d1414; --c-pink-soft: #3d1119; --c-purple-soft: #36123c;
  --glyph-on-fill: #000000;
```

Then replace the three per-theme overrides that exist today (`.btn-danger`, `.check.st-done`, `.cal-cell.st-done` dark text `#0f1115`) with `color: var(--glyph-on-fill)` or `color: var(--on-accent)`. Those duplicated dark media blocks can then be deleted.

### 2.4 Base type and Dynamic Type

```css
html { font-size: 106.25%; /* 17px default everywhere */ background: var(--bg); }
@supports (font: -apple-system-body) {
  html { font: -apple-system-body; }  /* iOS: follows the user's Dynamic Type setting; 1rem tracks it */
}
body { font-family: var(--font); font-size: var(--t-body); line-height: var(--lh-body); background: transparent; }
```

Move `-apple-system-body` from `body` to **`html`**, so that `rem`-based tokens scale with Dynamic Type. At the default size it resolves to 17px. Inputs then stay at 1rem (17px or more), which is above Safari's 16px auto-zoom threshold. `body` must have a **transparent** background so the ambient layer (§3), painted at `z-index:-1`, shows through. `--bg` lives on `html`.

| Role (existing selector) | Token | Weight |
|---|---|---|
| Large title: `.view-head h1`, `.today-head h1` | `--t-large-title` | 700 |
| Inline nav title (`.nav-title`), `.edit-head h1` | `--t-headline` | 600 |
| Card title: `.card > h2:first-child`, `.sheet-head h2`, `.confirm-inner h2` | `--t-title3` | 600 (alert title 700) |
| Section header: `.section-title` | `--t-footnote`, **sentence case, no uppercase**, `--label-2` | 600 |
| Row title: `.row-name` | `--t-body` | 600 |
| Row subtitle: `.row-sub`, `.field-hint`, `.stat-label` | `--t-subhead` / `--t-footnote` | 400 |
| Stats numbers: `.stat-value`, `.perfect-line`, ring labels | `--t-title2` in `--font-rounded`, `tabular-nums` | 700 |
| Buttons | `--t-headline` (`.btn-small`: `--t-subhead`) | 600 |
| Tab labels | `--t-caption2` | 600 |

Let SF handle tracking (`letter-spacing: normal`). Safari applies SF's optical sizes and tracking automatically. Remove the existing `letter-spacing: -.01em` on `h1`.

---

## 3. Ambient background ("something to refract")

Glass over a flat grey looks like grey plastic. A soft, static, accent-tinted field gives the blur and saturation something to work with. It is drawn **once** as a fixed layer.

```css
body::before {
  content: ""; position: fixed; inset: -10vmax; z-index: -1; pointer-events: none;
  background:
    radial-gradient(42vmax 36vmax at 12% 4%,  var(--amb-1), transparent 70%),
    radial-gradient(38vmax 34vmax at 92% 14%, var(--amb-2), transparent 70%),
    radial-gradient(46vmax 40vmax at 78% 78%, var(--amb-3), transparent 70%),
    radial-gradient(40vmax 36vmax at 6% 92%,  var(--amb-4), transparent 70%),
    var(--bg);
  transform: translateZ(0);   /* own compositor layer, never repainted on scroll */
}
```

- No animation. Requirement: "animation-free".
- The blobs are large and low-alpha so that `--label-2` on `--material` cards stays at 4.5:1 or better at every point. Verify this in both themes with a screenshot colour-picker test at the blob centres.
- On the habit detail view, re-tint the field with the habit colour. `.view-habit-detail` already gets `--hc`, but the ambient sits on `body`, so `chrome.js` sets `--amb-1: color-mix(in srgb, var(--c-<color>) 30%, transparent)` on `<html>` while that route is shown and clears it on leave (optional polish).
- Reduce Transparency, Increase Contrast and no-backdrop-filter browsers all fall back to plain `var(--bg)` (section 8).

---

## 4. Glass primitives (shared CSS)

Do **not** add a `.glass` class to JS-rendered markup. Instead, apply the recipe through one selector list in CSS, so no view code changes. These are the elements that get glass:

`.tabbar`, `.navbar .nav-back`, `.fab`, `.toast`, `dialog.sheet`, `dialog.confirm`, `.view-head .back-link`, `.view-head .btn` (header actions such as Reorder), and `input[role="switch"]:active::after` (the knob, transiently).

```css
/* 4.1 Regular glass */
:is(.tabbar, .nav-back, .fab, .toast, dialog.sheet, dialog.confirm, .view-head .back-link, .view-head .btn) {
  position: relative; isolation: isolate;
  background: var(--glass-sheen), var(--glass-tint);
  -webkit-backdrop-filter: blur(var(--blur-glass)) saturate(var(--glass-sat)) brightness(var(--glass-brightness));
  backdrop-filter: blur(var(--blur-glass)) saturate(var(--glass-sat)) brightness(var(--glass-brightness));
  border: 0;
  box-shadow:
    inset 0 1px 0 0 var(--glass-rim-hi),        /* top specular edge */
    inset 0 -1px 0 0 var(--glass-rim-lo),       /* bottom reflection */
    0 0 0 .5px var(--glass-hairline),           /* outer definition */
    var(--glass-shadow);                        /* adaptive-ish float shadow */
}
/* 4.2 Specular rim: angled gradient ring, brighter top-left & bottom-right like a light source */
:is(.tabbar, .nav-back, .fab, .toast, dialog.sheet, dialog.confirm, .view-head .back-link, .view-head .btn)::before {
  content: ""; position: absolute; inset: 0; border-radius: inherit; padding: 1px; pointer-events: none; z-index: 1;
  background: linear-gradient(135deg, var(--glass-rim-hi) 0%, transparent 28%, transparent 62%, var(--glass-rim-lo) 100%);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor; mask-composite: exclude;
}
/* 4.3 Thick glass for text-heavy surfaces */
:is(dialog.sheet, dialog.confirm) {
  background: var(--glass-sheen), var(--glass-tint-thick);
  -webkit-backdrop-filter: blur(var(--blur-thick)) saturate(var(--glass-sat));
  backdrop-filter: blur(var(--blur-thick)) saturate(var(--glass-sat));
  box-shadow: inset 0 1px 0 0 var(--glass-rim-hi), 0 0 0 .5px var(--glass-hairline), var(--glass-shadow-lg);
}
/* 4.4 Tinted glass: the ONE prominent action per screen (FAB, primary btn in sheets/alerts) */
.fab, :is(.sheet-actions, .confirm-actions) .btn-primary {
  background: var(--glass-sheen), color-mix(in srgb, var(--accent-fill) 88%, transparent);
  color: var(--on-accent);
}
/* 4.5 Interactive response: lift + inner glow under the finger */
:is(.tabbar .tab, .nav-back, .fab, .view-head .back-link, .view-head .btn, .btn, .chip, .check)::after {
  content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; opacity: 0;
  background: radial-gradient(circle at var(--px, 50%) var(--py, 50%), var(--glass-press-glow), transparent 65%);
  transition: opacity var(--dur-fast) ease-out;
}
:is(.nav-back, .fab, .view-head .back-link, .view-head .btn):active { transform: scale(1.06); }
:is(.tabbar .tab, .nav-back, .fab, .view-head .back-link, .view-head .btn, .btn, .chip, .check):active::after { opacity: 1; }
:is(.nav-back, .fab, .view-head .back-link, .view-head .btn) { transition: transform var(--dur-snappy) var(--ease-snappy); }
```

Notes:
- Every element in the 4.5 list needs `position: relative` (or fixed) so its `::after` is contained. Add `position: relative` to `.btn` and `.chip`; `.tab` and `.check` already have it or get it in §5. `::after` is only used today by `.cal-cell.has-note`, `.swatch` and the switch, none of which are in the list. Keep it that way.
- `.check` uses `::before` for the progress arc (§5.5) and `::after` for the glow, so there is no conflict.
- `.habit-row` has `overflow:hidden` and `.check` sits inside it, so the glow is clipped correctly.
- `--px/--py` are optional. `chrome.js` sets them on `pointerdown` (section 10). Without JS the glow is centred.

---

## 5. Components

### 5.1 Floating capsule tab bar (`nav.tabbar` in index.html)

**Phone (< 900px).**
- `position: fixed; left: calc(var(--tabbar-inset-x) + var(--sal)); right: calc(var(--tabbar-inset-x) + var(--sar)); bottom: var(--tabbar-bottom); height: var(--tabbar-h); max-width: 420px; margin-inline: auto; border-radius: var(--r-capsule); padding: var(--tab-pill-inset); display: flex; z-index: 20;`
- Remove `border-top`, full-width layout and the safe-area padding. The capsule floats.
- `.tab`: `flex: 1; flex-direction: column; gap: 1px; border-radius: var(--r-capsule); color: var(--label); font-size: var(--t-caption2); font-weight: 600; position: relative; z-index: 2;`. Icons are 24px with `stroke-width: 2`. Tabs are monochrome per the HIG.
- **Active state.** `.tab[aria-current="page"]` gets `color: var(--accent)` and an icon `stroke-width: 2.4`.
- **Active pill**, a new `<span class="tab-indicator" aria-hidden="true">` as the first child of `.tabbar`. It is `position:absolute; top/left: 0; width: var(--ind-w); height: calc(100% - 2 * var(--tab-pill-inset)); transform: translate(var(--ind-x), var(--tab-pill-inset)); border-radius: var(--r-capsule); background: var(--fill-3);` with a subtle `inset 0 1px 0 var(--glass-rim-lo)`. It has `transition: transform var(--dur-snappy) var(--ease-snappy), width var(--dur-snappy) var(--ease-snappy)`. During the move, also add a 1.08 `scaleY` "liquid" squish through a keyframe (`@keyframes tab-squish { 50% { scale: 1.06 .92 } }`). Use the individual `scale` property so it composes with `transform`.
  - Fallback (no JS yet, or `.tabbar:not(.has-indicator)`): `.tab[aria-current="page"] { background: var(--fill-3); }`.
- **Shrink on scroll.** `html.tabbar-min .tabbar` sets `height: var(--tabbar-h-min)`. The labels get `opacity: 0; transform: translateY(4px); height: 0`, so the label text stays in the accessibility tree because it is not `display:none`, and icons stay. Transition `height` and `opacity` with `--ease-snappy`. HIG note: native iOS can collapse to a single "current tab" button, but that pattern is meant for bars with an accessory (MiniPlayer). With four tabs and no accessory we keep all tabs reachable and only shrink. This is better for discoverability and for VoiceOver and keyboard users.
  - Expands when scrolling up by more than 8px, when within 24px of the top, on any route change, and on `focusin` inside the tab bar.
  - Under `prefers-reduced-motion` it still shrinks, but instantly, because the global reduced-motion rule removes the transition.
- `main#view` bottom padding becomes `calc(var(--tabbar-h) + var(--tabbar-bottom) + 24px)`.

**Wide (≥ 900px): floating glass rail.**
- `.tabbar { top: calc(16px + var(--sat)); left: calc(16px + var(--sal)); bottom: auto; right: auto; width: var(--rail-w); height: auto; flex-direction: column; border-radius: 44px; padding: var(--tab-pill-inset); }`
- `.tab { min-height: 64px; }`. The indicator moves along y through `--ind-y` and `--ind-h`. `chrome.js` writes both axes, and the CSS picks the right ones under each media query.
- Shrink is disabled: `html.tabbar-min .tabbar` has no effect inside this media query.
- `main#view { padding-left: calc(var(--rail-w) + 40px + var(--sal)); }`

### 5.2 Large title → inline glass nav bar

New markup in `index.html`, placed before `<main>` and kept static so CSP stays clean:

```html
<div class="navbar" id="navbar">
  <a class="nav-back" href="#/habits" hidden><svg class="icon" …chevron-left…/></a>
  <span class="nav-title" aria-hidden="true"></span>
</div>
```

- `.navbar`: `position: fixed; top: 0; left: 0; right: 0; height: calc(var(--sat) + var(--navbar-h)); padding-top: var(--sat); display: grid; grid-template-columns: 56px 1fr 56px; align-items: center; z-index: 19; pointer-events: none;`. Children get `pointer-events: auto`.
- **Scroll edge effect** (`.navbar::before`): `position:absolute; inset: 0 0 -24px 0; background: linear-gradient(180deg, var(--edge-fade) 0%, transparent 100%); -webkit-backdrop-filter: blur(var(--blur-edge)); backdrop-filter: blur(var(--blur-edge)); -webkit-mask-image: linear-gradient(180deg, #000 55%, transparent); mask-image: …same…; opacity: 0; transition: opacity var(--dur-fast);`. When `html.is-scrolled` is set, `opacity: 1`. If the masked backdrop blur misbehaves on a device, drop the blur and keep the gradient; it still reads correctly.
- `.nav-title`: `grid-column: 2; text-align: center; font: 600 var(--t-headline)/1.2 var(--font); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: 0; transform: translateY(6px); transition: opacity .2s, transform var(--dur-snappy) var(--ease-snappy);`. When `html.title-inline` is set: `opacity: 1; transform: none`. It is `aria-hidden` because the real `<h1>` is still in the DOM.
- `.nav-back`: a 44px **glass circle** in column 1 with the back chevron. It is shown only when the current view has a `.view-head .back-link` and `html.title-inline` is set (`opacity`/`scale(.8)` → `1`, using `--ease-snappy`). Its `href` and `aria-label` are copied from the in-content back link by `chrome.js`. While invisible it carries `hidden` / `tabindex=-1`, so it is never a hidden focus stop.
- **Large title**: `.view-head h1` uses `--t-large-title` 700, left-aligned, and scrolls away with the content. Root tabs (Today, Habits, Stats, Settings) get `main#view` padding-top `calc(var(--sat) + 12px)`. Detail and edit views get a 44px back-link row first.
- **Today subtitle** (the iOS 26 navigation subtitle): `.today-head p` uses `--t-subhead`, `--label-2`, `margin-top: 2px`.
- `.edit-head` is a modal-style form, so its title stays inline (`--t-headline`, centred). "Cancel" (`.back-link`) is a glass capsule on the left. The primary Save stays at the bottom of the form as it is today.

### 5.3 Header glass buttons

- `.view-head .back-link` becomes a glass capsule: `min-height: 44px; padding: 0 14px 0 8px; width: auto; border-radius: var(--r-capsule); color: var(--label); font-weight: 600;` with the chevron at 20px. This is a change from today, where it is `width: 100%`: the width becomes `fit-content`, and `.detail-head` keeps `align-items: stretch` but adds `justify-self: start` for the link.
- `.view-head .btn` (Reorder / Done on Habits) becomes a glass capsule with `--label` text. When it is `aria-pressed="true"` (edit mode), use tinted glass, as with `.btn-primary`.

### 5.4 Content cards and inset-grouped lists (content layer: **no blur**)

- `.card`, `.stat-card`, `.why`, `.collapsible[open] > .collapsible-body > .today-list`: `background: var(--material); border: 0; border-radius: var(--r-group); padding: var(--pad-group); box-shadow: var(--card-shadow), inset 0 .5px 0 var(--glass-rim-lo);` The very faint top rim ties them to the glass family without being glass.
- `.card > h2:first-child`: `--t-title3` 600. `.card-head h2` is the same.
- Elements inside cards use `--r-inner` (10px): `.cal-cell` (or circles, see 5.12), `.note-btn`, `.file-btn`, `.copy-val`, `.warn-text`, `kbd`.
- **Today list as an inset-grouped section** (CSS only, using `:has()` from Safari 15.4):
  ```css
  .today-list { gap: 0; }
  .today-list > .habit-row { border-radius: 0; box-shadow: none; background: var(--material); }
  .today-list > .habit-row:first-child,
  .today-list > .section-title + .habit-row { border-top-left-radius: var(--r-group); border-top-right-radius: var(--r-group); }
  .today-list > .habit-row:last-child,
  .today-list > .habit-row:has(+ .section-title) { border-bottom-left-radius: var(--r-group); border-bottom-right-radius: var(--r-group); }
  .today-list > .habit-row + .habit-row::before {   /* inset hairline separator, starts after the disc */
    content: ""; position: absolute; top: 0; left: 72px; right: 0; height: .5px; background: var(--separator);
  }
  .today-list > .section-title { margin: 22px 16px 6px; }
  ```
  The same pattern applies to `.habit-list > .list-row`, `.notes > li > .note-btn`, `.file-list` and `.pause-list`, adjusting the `left` inset to match each row's leading content.
- `.habit-row.not-due`: `opacity: .6` on the row *content* (`.row-main`, the controls), **not** the background. Otherwise the group's material would look patchy.

### 5.5 Habit row and check ring

- `.habit-row`: `min-height: 64px; padding: 10px 8px 10px 16px; gap: 10px;`. Keep the long-press handlers. Pressing scales the row (`.habit-row:active { transform: scale(.985); transition: transform var(--dur-fast) }`) as a visual cue for long-press. Exclude this when the target is a button, by putting `:active` on `.row-main:active` instead.
- `.disc` (habit emoji): 40px circle on `--hcs` with an inset ring of `--hc` at 35% (unchanged), and **no** glass.
- `.check` (boolean) and `.check.plus` (numeric +step):
  - 44×44 hit target and visual ring. `border: 2.5px solid var(--hc)`, `background: transparent`, `color: transparent` (pending glyph hidden).
  - **Progress arc** (replaces the 3px `.row-progress` bar when supported):
    ```css
    @supports (mask: radial-gradient(#000, #0)) or (-webkit-mask: radial-gradient(#000, #0)) {
      .check { border-color: color-mix(in srgb, var(--hc) 28%, transparent); }
      .check::before { content: ""; position: absolute; inset: -2.5px; border-radius: 50%;
        background: conic-gradient(var(--hc) calc(var(--frac, 0) * 1turn), transparent 0);
        -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 2.5px));
                mask: radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 2.5px));
        transition: --frac .35s; }
      .habit-row .row-progress { display: none; }
    }
    ```
    `--frac` is already set on `.habit-row`. Keep the inherited value. The `transition: --frac` only animates if `@property --frac { syntax: '<number>'; inherits: true; initial-value: 0; }` is declared; declare it, as it is progressive and harmless elsewhere.
  - `.st-done`: `background: var(--hc); border-color: var(--hc); color: var(--glyph-on-fill);`. The checkmark is drawn at 26px, `stroke-width: 3`.
  - `.st-pending`: dashed ring (unchanged meaning). `.st-skipped`: `--label-2` ring with a diagonal hatch from `--fill-2`. `.st-failed`: `--danger` ring and ✕. `.st-paused`: `--separator-opaque` ring.
  - **Check-in spring ("haptic-like")**: replace `.pop` keyframes with a two-stage spring:
    ```css
    .pop { animation: check-pop var(--dur-bouncy) var(--ease-bouncy); }
    @keyframes check-pop { 0% { transform: scale(.82); } 100% { transform: scale(1); } }
    .check.st-done .icon { animation: check-draw .32s var(--ease-snappy) both; stroke-dasharray: 24; }
    @keyframes check-draw { from { stroke-dashoffset: 24; } to { stroke-dashoffset: 0; } }
    ```
    The spring's overshoot supplies the "1.04" bounce. On press (`.check:active`), use `transform: scale(.9)` with `--dur-fast`. `vibrate(10)` in `components.js` stays as it is: Android vibrates, and iOS ignores it. Keep the emoji burst (`.burst`).
- `.numeric-ctl` as a **joined stepper capsule**: `background: var(--fill-3); border-radius: var(--r-capsule); padding: 3px; gap: 2px;`. `.value-pill` becomes transparent with no border, `min-height: 44px`, and the value in `--font-rounded` 700. `.check.plus` sits flush inside, at 44px.
- `.row-more`: 44px `icon-btn`, `--label-2`.

### 5.6 Floating action button (`.fab`, Habits view)

- Tinted glass capsule (4.1 + 4.4). `min-height: 52px; padding: 0 20px 0 16px; font-weight: 600;`. Remove the coloured drop shadow and use `--glass-shadow`.
- Position: `right: calc(var(--tabbar-inset-x) + var(--sar)); bottom: calc(var(--tabbar-bottom) + var(--tabbar-h) + 12px)`.
- When `html.tabbar-min` is set: `transform: translateY(calc(var(--tabbar-h) - var(--tabbar-h-min)))` (it follows the shrinking bar down), and `.fab-label` collapses (`max-width: 0; opacity: 0` with `overflow: hidden`, transitioned with `--ease-snappy`). The FAB then becomes a 52px circle. Its `aria-label` already carries the name.
- ≥900px: keep the current right-aligned placement (`bottom: 32px`). No minimize there.
- `.view-habits { padding-bottom: 72px }` stays.

### 5.7 Buttons

| Class | Style |
|---|---|
| `.btn` (default, in content) | Capsule. `background: var(--fill-3); color: var(--accent); border: 0; min-height: 44px; padding: 0 18px; font: 600 var(--t-headline)`. Press: `scale(.97)` with `--ease-snappy`. This is the iOS "gray" button. |
| `.btn-primary` | Capsule, `background: var(--accent-fill); color: var(--on-accent)`. In sheets and alerts it becomes **tinted glass** (4.4). |
| `.btn-danger` | Capsule, `background: var(--danger-fill); color: #fff` in both themes. Remove the dark `#1a0b0b` override. |
| `.btn-ghost` | Transparent, `color: var(--accent)`. |
| `.btn-small` | `min-height: 44px` (unchanged target), `padding: 0 14px`, `--t-subhead`. |
| `.icon-btn` | 44px circle, `color: var(--label-2)`. Hover and press use `background: var(--fill-3)`. |
| `.danger-text` | `color: var(--danger)` |

Disabled: `opacity: .4`. Keep `:focus-visible` as a 3px `--focus` ring with `outline-offset: 2px`, and set `border-radius: inherit` so the ring follows the capsule.

### 5.8 Inputs and form rows

- `.input`: `background: var(--fill-3); border: 0; border-radius: var(--r-field); min-height: 44px; padding: 11px 14px; font-size: 1rem;`. Focus: `box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 35%, transparent)` plus the existing `:focus-visible` outline. Invalid: `box-shadow: inset 0 0 0 1.5px var(--danger)`.
- `select.input`: keep the CSS chevron, coloured `--label-2`.
- `.field-label`: `--t-subhead` 600, `--label-2`. `.field-hint`: `--t-footnote` `--label-2`.
- `.toggle-row` inside a card: `min-height: 52px`, with an inset hairline between consecutive rows (`.toggle-row + .toggle-row { border-top: .5px solid var(--separator) }`).

### 5.9 Switch (`input[type=checkbox][role=switch]`, iOS 26 pill knob)

```css
input[type="checkbox"][role="switch"] {
  appearance: none; -webkit-appearance: none; flex: none; position: relative; cursor: pointer;
  width: 62px; height: 28px; border-radius: var(--r-capsule); border: 0; margin: 8px 0;  /* row label extends hit area to 44+ */
  background: var(--fill); transition: background .25s ease;
}
input[type="checkbox"][role="switch"]::after {
  content: ""; position: absolute; top: 2px; left: 2px; width: 38px; height: 24px; border-radius: var(--r-capsule);
  background: #fff; box-shadow: var(--thumb-shadow);
  transition: transform var(--dur-snappy) var(--ease-snappy), width var(--dur-fast) ease, background var(--dur-fast);
}
input[type="checkbox"][role="switch"]:checked { background: var(--switch-on); }
input[type="checkbox"][role="switch"]:checked::after { transform: translateX(20px); }
/* touch: knob stretches and "lifts into glass" */
input[type="checkbox"][role="switch"]:active::after {
  width: 44px; background: rgba(255,255,255,.55);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.9), 0 0 0 .5px rgba(0,0,0,.08), 0 4px 12px rgba(0,0,0,.18);
}
input[type="checkbox"][role="switch"]:checked:active::after { transform: translateX(14px); }
```

Under Increase Contrast, the knob gets a `1px` `--label` outline and the "on" track uses `--ok` (accessible green), so the knob-to-track contrast is 3:1 or better.

### 5.10 Segmented control (`.segmented`, `.seg-item`)

- Track: `background: var(--fill-3); border-radius: var(--r-capsule); padding: 3px; gap: 0; flex-wrap: nowrap;`. The entry sheet's 4 options fit at 320px with `--t-subhead`.
- `label`: `min-height: 38px` visual with `border-radius: var(--r-capsule)`. The **44px target** is kept by making the track's `min-height: 44px` and giving each label `align-self: stretch`.
- Selected (`input:checked + label`): `background: var(--bg-elevated)` (light) or `#636366` (dark, i.e. systemGray dark lighter). Add a `color: var(--label)`, `box-shadow: 0 3px 8px rgba(0,0,0,.12), 0 3px 1px rgba(0,0,0,.04)`, and `animation: seg-in var(--dur-snappy) var(--ease-snappy)` from `scale(.94)`. A sliding thumb would need JS measurement, which is not worth it here, and the pop already reads correctly. Add the dark selected colour token `--seg-thumb`: `#ffffff` in light, `#636366` in dark.

### 5.11 Chips, date strip, swatches

- `.chip`: capsule, `background: var(--fill-3); border: 0; color: var(--label); font-weight: 600`. When `[aria-pressed=true]`: `background: var(--label); color: var(--bg)` (an iOS 26 filter pill, which keeps the tint budget for the single primary action). Weekday toggles (`.toggle-chips .chip`) use `--accent-fill` / `--on-accent` when pressed, because they are form values.
- `.day-chip`: `background: var(--material); border: 0; border-radius: 16px; min-height: 60px`. The selected one (`aria-current=date`) gets `background: var(--accent-fill); color: var(--on-accent)` with a `--ease-snappy` scale-in. `.day-pick` shows the calendar icon in `--accent`.
- `.swatch`: unchanged structure. The selected ring becomes `box-shadow: 0 0 0 2px var(--bg-elevated), 0 0 0 4px var(--hc)`, the iOS colour-picker look.

### 5.12 Habit detail, calendar and charts

- `.detail-title .disc`: 64px. `h1` uses `--t-title1` 700 (the title sits next to the disc, so a full large title would wrap).
- `.why`: card material with a `4px` leading accent bar `--hc`, radius `--r-group` (bar inside via `box-shadow: inset 4px 0 0 var(--hc)`), `font-style: normal`, `--label-2`.
- `.stat-grid`: 2 columns on phone. `.stat-card` uses material with `--r-group`, and `.stat-value` uses `--font-rounded` `--t-title2`.
- **Calendar** `.cal-cell`: **circles** (`border-radius: 50%`), which matches the Fitness and Calendar apps. Done is a `--hc` fill with `--glyph-on-fill`. Partial is a conic half-fill instead of the diagonal split: `background: conic-gradient(var(--hc) 0 50%, var(--fill-3) 0)`. Missed is a hairline ring `--separator` with a red dot glyph. Today gets a `2px` `--label` ring. Future and out-of-range are `opacity: .35`.
- **Heatmap**: `.heat-0` uses `--fill-3`. Levels use `color-mix(in srgb, var(--hc) N%, var(--bg-elevated))` with N = 25/50/75/100. In dark, mix toward `--bg-elevated` as well (`#1c1c1e`), which keeps level 1 visible. Cells get `rx: 3` (charts.js already sets `rx` on bars; add `rx="2.5"` on heat rects, a one-line change in `charts.js`). Labels use `--label-2` at 9px. Focus: `stroke: var(--focus)`.
- **Bars and lines**: bars `fill: var(--hc)` with `rx: 4`. Line stroke `--hc` 2.5px with `stroke-linecap: round`. Area fill is a vertical gradient (`--hc` at 22% → 0) through a CSS `fill: color-mix(...)` fallback. Grid lines use `--separator` at 0.5px, no dashes. The axis uses `--separator-opaque`.
- `.wd-track`: `--fill-3`, height 8px capsule. `.wd-fill`: `--hc` capsule.
- `.score-bar`: same capsule treatment.

### 5.13 Bottom sheet (`dialog.sheet`, `openSheet()`)

- **Floating (iOS 26 medium detent)**: `width: calc(100% - 2 * var(--sheet-inset)); max-width: 560px; margin: auto auto calc(var(--sheet-inset) + max(0px, var(--sab) - 20px)); border-radius: var(--r-sheet); max-height: calc(92dvh - var(--sat));` on thick glass (4.3). The sheet hovers inset, with its corners concentric to the screen corners.
- `.sheet-tall` (emoji picker): `margin-bottom: 0; width: 100%; border-radius: var(--r-sheet) var(--r-sheet) 0 0; background` uses opaque `--bg-elevated` with 0.92 alpha. This is the iOS large detent: flush to the edges and more opaque.
- `::backdrop`: `background: var(--dim)`, **no blur** (performance).
- Entrance: `@keyframes sheet-in { from { transform: translateY(100%); } }` with `var(--dur-smooth) var(--ease-smooth)`. Add an opacity "materialize" on the content (`.sheet-inner { animation: fade-in .2s .06s both }`).
- `.sheet-grabber`: `36×5px`, `--r-capsule`, `background: var(--label-3)`, `margin: 6px auto 2px`. It is decorative (`aria-hidden` is already set). Drag-to-dismiss is out of scope: the close button, backdrop tap and Escape already exist.
- `.sheet-head`: the `h2` uses `--t-headline` 600 and is centred. The close `.icon-btn` becomes a **36px glass-ish circle** (`background: var(--fill-3)`, not real glass, which avoids glass on glass) and sits trailing. Add a 44px hit area through padding.
- `.sheet-body`: content sits directly on the glass. Fields use `--fill-3` (fills on glass, not more glass, per the HIG).
- `.sheet-actions`: no top border. Buttons are capsules, `min-height: 50px`. The primary is tinted glass (4.4), and Cancel/ghost uses `--fill-3`. Padding is `12px 0 calc(8px + var(--sab))` for flush (tall) sheets and `12px 0 8px` for floating ones.
- ≥640px: centred, `margin: auto`, `border-radius: var(--r-alert)`.

### 5.14 Alert (`dialog.confirm`, `confirmDialog()`)

- `width: min(340px, calc(100vw - 48px)); border-radius: var(--r-alert);` on thick glass. Entrance: `scale(1.08) → 1` plus opacity, `--ease-snappy`.
- `.confirm-inner`: `padding: 22px 20px 10px`. Text is **left-aligned** (iOS 26). The `h2` is `--t-headline` 700, and the body is `--t-subhead` `--label`.
- `.confirm-actions`: `margin-inline: -10px` so the buttons sit 10px from the alert edge. Buttons are full-width capsules (`flex: 1 1 0; min-height: 48px`). With 3 buttons (the `extra` case) they stack vertically (`flex-direction: column-reverse`, primary on top) whenever `:has(> :nth-child(3))`. Concentric check: the alert radius is 34 = the 10px inset + 24 (the radius of a 48px capsule).

### 5.15 Toast (`.toasts`, `.toast`)

- Glass capsule (4.1). `color: var(--label); border-radius: var(--r-capsule); padding: 4px 4px 4px 18px; min-height: 52px;`. Remove all hard-coded dark and light backgrounds.
- `.toast-action`: `color: var(--accent); font-weight: 700`. `.toast-close`: `--label-2`.
- `.toast-error`: tinted glass, `background: var(--glass-sheen), color-mix(in srgb, var(--danger-fill) 85%, transparent); color: #fff`, with action and close in white. Delete the five per-theme overrides.
- Position: `bottom: calc(var(--tabbar-bottom) + var(--tabbar-h) + 12px)`. When `html.tabbar-min` is set, it follows the bar. Stacking: at most 3 visible, older ones `scale(.94)`/`opacity .6` (`.toast:not(:last-child)`).
- In: `translateY(16px) scale(.96) → none` with `--ease-bouncy`. Out (`.leaving`): `opacity 0, scale(.96)` over 200ms.

### 5.16 Banners (`.banner`, in the content layer)

- Not glass. `background: color-mix(in srgb, var(--accent) 12%, var(--material)); border: 0; border-radius: var(--r-group); padding: 12px 8px 12px 16px;`. The icon is in `--accent`.
- `.banner-warn`: `color-mix(in srgb, var(--warn) 16%, var(--material))`, with the icon in `--warn`. Text stays `--label`, so contrast stays high.
- The action button `.btn-primary.btn-small` is a capsule.

### 5.17 Collapsible, empty state, misc

- `.collapsible > summary`: `--t-footnote` 600 `--label-2`, sentence case. The chevron rotates with `--ease-snappy`.
- `.empty`: `.empty-art` at 3rem. The `h2` uses `--t-title2`. Actions are capsules.
- `.boot-logo`: a 64px squircle (`border-radius: 22.4%`) in `--accent-fill`, with the pulse kept.
- `.stats-table`: inside a card, `th`/`td` get a `.5px --separator` bottom border and no border on the last row. The header uses `--t-caption1` `--label-2`.
- `.skip-link`: glass capsule.
- `.kv`, `.status-*`, `.guide`, `.copy-row`: token swap only.

### 5.18 View transitions

- `.view` entrance: `@keyframes view-in { from { opacity: 0; transform: translateY(8px); } }` over 280ms with `--ease-smooth`. This replaces `fade-in .15s`.
- Optional, progressive: wrap the router's DOM swap in `document.startViewTransition` (Safari 18+) for a cross-fade/push. This is **not required**, and if added it must be skipped under reduced motion. It is listed under the optional work in §11.

---

## 6. Motion spec

| Interaction | Property | Duration / easing |
|---|---|---|
| Tab pill move | `transform`, `width` (+ squish keyframe) | 450ms `--ease-snappy` |
| Tab bar shrink and expand | `height`, label `opacity` | 450ms `--ease-snappy` |
| Inline nav title appear | `opacity`, `translateY(6px→0)` | 200ms opacity, 450ms `--ease-snappy` |
| Scroll edge appear | `opacity` | 160ms ease-out |
| Glass button press | `scale(1.06)` + glow `opacity` | 450ms `--ease-snappy` / 160ms |
| Content button press | `scale(.97)` | 160ms ease-out |
| Check-in | `scale(.82→1)` + check-draw | 700ms `--ease-bouncy` / 320ms |
| Progress arc | `--frac` (@property) | 350ms ease |
| Switch knob | `translateX`, stretch `width` | 450ms `--ease-snappy` / 160ms |
| Segmented select | `scale(.94→1)` | 450ms `--ease-snappy` |
| Sheet present | `translateY(100%→0)` | 440ms `--ease-smooth` |
| Alert present | `scale(1.08→1)`, `opacity` | 450ms `--ease-snappy` |
| Toast in / out | `translateY(16px) scale(.96)` / `opacity` | 700ms `--ease-bouncy` / 200ms |
| View enter | `opacity`, `translateY(8px)` | 280ms `--ease-smooth` |

Under `prefers-reduced-motion: reduce`, keep the existing global kill-switch (all durations become 0.001ms). Also: no `.burst`, no squish keyframe, no press scale (`transform: none` on `:active`), and no pointer-tracking glow. Opacity cross-fades are allowed and are what the global rule leaves in place.

---

## 7. Colour usage rules

1. **One tinted glass element per screen:** the FAB on Habits, and the primary button in a sheet or alert. Everything else in glass stays monochrome (`--label`).
2. Accent on text and glyphs: the active tab, links, `.btn` text, the selected day chip and pressed weekday chips.
3. Habit colours (`--c-*`) only appear in the content layer: discs, rings, calendar, charts and the detail ambient tint. They never appear on glass.
4. Status: `--danger` for fail and destructive actions, `--ok` for "saved", `--warn` for pending or stale backup.

---

## 8. Accessibility and fallbacks

```css
/* A. No backdrop-filter support → solid surfaces */
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  :is(.tabbar, .nav-back, .fab, .toast, dialog.sheet, dialog.confirm, .view-head .back-link, .view-head .btn) {
    background: var(--bg-elevated);
  }
  .navbar::before { background: linear-gradient(180deg, var(--bg) 60%, transparent); }
}

```

**B. Reduce Transparency.** This has two triggers: the OS media query (Chromium only) and the in-app switch (needed on iOS). CSS cannot OR a media query with an attribute selector, so write one rule set and duplicate it under both conditions:

```css
html[data-glass="reduced"] :is(GLASS_LIST),
html[data-glass="reduced"] .navbar::before { -webkit-backdrop-filter: none; backdrop-filter: none; background: var(--bg-elevated); }
html[data-glass="reduced"] body::before { background: var(--bg); }
html[data-glass="reduced"] { --material: var(--bg-elevated); --glass-press-glow: transparent; }
@media (prefers-reduced-transparency: reduce) { /* same four rules without the html[data-glass] prefix */ }
```

(`GLASS_LIST` is the selector list in §4. Write it out literally; there are no preprocessors.)

```css
/* C. Increase Contrast */
@media (prefers-contrast: more) {
  :root {
    --label-2: #3a3a3c; --separator: rgba(60,60,67,.6); --glass-tint: rgba(255,255,255,.92);
    --glass-tint-thick: rgba(255,255,255,.97); --material: #ffffff; --accent: #564ade; --accent-fill: #564ade;
    --switch-on: #008932; --glass-hairline: rgba(0,0,0,.55);
  }
  /* dark equivalents inside the two dark blocks' contrast variants:
     --label-2: #c7c7cc; --glass-tint: rgba(28,28,30,.94); --material: #1c1c1e; --accent: #a7aaff;
     --separator: rgba(235,235,245,.45); --glass-hairline: rgba(255,255,255,.55); */
  :is(GLASS_LIST)::before { display: none; }     /* no specular gradient: crisp border instead */
  :is(GLASS_LIST) { box-shadow: 0 0 0 1px var(--glass-hairline), var(--glass-shadow); }
  .card, .habit-row, .list-row, .stat-card { box-shadow: inset 0 0 0 1px var(--separator); }
  body::before { opacity: .4; }
}
```

The dark Increase Contrast tokens need `@media (prefers-contrast: more)` nested inside the dark conditions: `@media (prefers-contrast: more) { html[data-theme="dark"] {…} }` and `@media (prefers-contrast: more) and (prefers-color-scheme: dark) { html:not([data-theme="light"]) {…} }`.

```css
/* D. Reduce Motion: extend the existing block */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: .001ms !important; animation-iteration-count: 1 !important; transition-duration: .001ms !important; }
  .burst { display: none; }
  :is(.nav-back, .fab, .view-head .back-link, .view-head .btn, .btn, .check, .habit-row, .row-main):active { transform: none; }
}
/* E. Windows forced colours */
@media (forced-colors: active) {
  :is(GLASS_LIST), .card, .habit-row { border: 1px solid CanvasText; background: Canvas; backdrop-filter: none; }
  .tab[aria-current="page"] { outline: 2px solid Highlight; }
}
```

Other rules:
- All touch targets stay at 44×44 or larger. The new 28px switch track sits inside a 52px row whose `<label for>` is clickable. The `.nav-back` circle is 44px.
- Focus rings are always `--focus`, 3px, on top of glass (they are never clipped, because the glass elements do not use `overflow:hidden`; `.habit-row` does, so its controls keep `outline-offset: -3px`).
- The inline nav title is `aria-hidden`, and the real `<h1>` keeps focus management (router focuses the `h1`).
- Text never sits on clear glass. Regular tint values were chosen so `--label` on glass is 7:1 or better over the worst-case ambient blob.
- Test with VoiceOver, keyboard only, 200% Dynamic Type (AX sizes: `.today-progress` wraps below the title; `.chips` scroll horizontally), and in Windows High Contrast.

---

## 9. `theme-color` and status bar

- `index.html`: `<meta name="theme-color" content="#f2f2f7" media="(prefers-color-scheme: light)">` and `#000000` for dark. Keep `black-translucent` so content and the ambient background extend under the status bar. The scroll-edge effect provides legibility there.
- `main.js applyTheme()`: change the hard-coded `'#0f1115' / '#f6f7fb'` to `'#000000' / '#f2f2f7'`. It already reads `--bg` for explicit themes.
- `manifest.webmanifest`: `theme_color` `#6155f5`, `background_color` `#f2f2f7`.

---

## 10. New module: `js/ui/chrome.js`

This is the only new JS. It is about 120 lines, with no dependencies beyond `events.js`, and it is idempotent.

```js
// Liquid Glass chrome: large-title → inline title, scroll-edge, tab bar shrink, tab pill, press glow, glass preference.
const GLASS_KEY = 'steady.glass';

export function readGlassPref() { try { return localStorage.getItem(GLASS_KEY) === 'reduced' ? 'reduced' : 'full'; } catch { return 'full'; } }
export function applyGlassPref(pref) {
  const root = document.documentElement;
  if (pref === 'reduced') root.dataset.glass = 'reduced'; else delete root.dataset.glass;
  try { localStorage.setItem(GLASS_KEY, pref); } catch { /* private mode */ }
}

export function initChrome({ outlet, on }) {
  const root = document.documentElement;
  const navbar = document.getElementById('navbar');
  const navTitle = navbar.querySelector('.nav-title');
  const navBack = navbar.querySelector('.nav-back');
  const tabbar = document.querySelector('.tabbar');
  const indicator = tabbar.querySelector('.tab-indicator');

  // 1. Large title → inline title (IntersectionObserver, rebinds on every view swap)
  let io = null;
  const bind = () => {
    io?.disconnect();
    const view = outlet.querySelector('.view');
    const h1 = view?.querySelector('h1');
    navTitle.textContent = h1?.textContent?.trim() || '';
    const back = view?.querySelector('.view-head .back-link');
    navBack.hidden = !back;
    if (back) { navBack.href = back.getAttribute('href'); navBack.setAttribute('aria-label', back.textContent.trim() || 'Back'); }
    root.classList.remove('title-inline');
    if (!h1) return;
    const top = navbar.offsetHeight;
    io = new IntersectionObserver(([e]) => {
      const inline = !e.isIntersecting && e.boundingClientRect.bottom <= top;
      root.classList.toggle('title-inline', inline);
      navBack.tabIndex = inline ? 0 : -1;
    }, { rootMargin: `-${top}px 0px 0px 0px` });
    io.observe(h1);
  };
  new MutationObserver(bind).observe(outlet, { childList: true });
  bind();

  // 2. Scroll: edge effect + tab bar shrink (passive, rAF-throttled)
  let lastY = window.scrollY, ticking = false;
  const setMin = (v) => root.classList.toggle('tabbar-min', v);
  window.addEventListener('scroll', () => {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const y = Math.max(0, window.scrollY), dy = y - lastY;
      root.classList.toggle('is-scrolled', y > 2);
      if (y < 24) setMin(false);
      else if (dy > 8 && !tabbar.contains(document.activeElement)) setMin(true);
      else if (dy < -8) setMin(false);
      if (Math.abs(dy) > 8 || y < 24) lastY = y;
    });
  }, { passive: true });
  tabbar.addEventListener('focusin', () => setMin(false));

  // 3. Active tab pill
  const place = () => {
    const a = tabbar.querySelector('.tab[aria-current="page"]');
    if (!a || !indicator) { tabbar.classList.remove('has-indicator'); return; }
    tabbar.style.setProperty('--ind-x', `${a.offsetLeft}px`);
    tabbar.style.setProperty('--ind-y', `${a.offsetTop}px`);
    tabbar.style.setProperty('--ind-w', `${a.offsetWidth}px`);
    tabbar.style.setProperty('--ind-h', `${a.offsetHeight}px`);
    tabbar.classList.add('has-indicator');
  };
  on('route', () => { setMin(false); requestAnimationFrame(place); });
  if ('ResizeObserver' in window) new ResizeObserver(place).observe(tabbar);
  place();

  // 4. Press glow origin (optional polish)
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest?.('.tab, .nav-back, .fab, .btn, .chip, .check, .view-head .back-link');
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--px', `${e.clientX - r.left}px`);
    el.style.setProperty('--py', `${e.clientY - r.top}px`);
  }, { passive: true });
}
```

Notes: `router.js` emits `route` after it swaps the view, and `updateTabs()` has set `aria-current` by then. The `MutationObserver` also catches non-navigation re-renders (data changes), which replace the `.view` node. The tab indicator uses `offsetLeft`/`offsetTop` relative to `.tabbar`, which needs `.tabbar { position: fixed }` (an offsetParent; it already is).

---

## 11. Per-file implementation plan

| File | Change |
|---|---|
| `css/app.css` | **Rewrite in place**, keeping every existing selector and section order. 1) Tokens (§2) with legacy aliases. 2) Base and type (§2.4), with `html` taking `--bg` and `-apple-system-body` and `body` transparent. 3) Ambient `body::before` (§3). 4) Glass primitives (§4). 5) Layout: `main#view` paddings for the floating tab bar and `--margin` side gutters. 6) Components §5.1–5.18, migrated rule by rule. 7) `@property --frac`. 8) Fallbacks and a11y (§8), last in the file. Remove the per-theme overrides now covered by `--glyph-on-fill` and `--on-accent` (`.btn-danger`, `.check.st-done`, `.cal-cell.st-done`, all `.toast` theme blocks, `.toast-action` theme blocks). |
| `index.html` | (a) Add `<span class="tab-indicator" aria-hidden="true"></span>` as the first child of `nav.tabbar`. (b) Add the static `.navbar` markup (§5.2) before `<main>`, with the chevron SVG inline (static SVG markup is allowed by the CSP). (c) Change the `theme-color` metas to `#f2f2f7` / `#000000`. No inline styles or scripts. |
| `js/ui/chrome.js` | **New** (§10). |
| `js/main.js` | `import { initChrome, applyGlassPref, readGlassPref } from './ui/chrome.js'`. Call `applyGlassPref(readGlassPref())` right next to the early theme application (before the first paint). Call `initChrome({ outlet: document.getElementById('view'), on: events.on })` after `router.start(...)`. In `applyTheme()`, change the system defaults to `#000000` / `#f2f2f7`. Optionally re-tint the ambient field on `habit-detail` (§3). |
| `js/views/settings.js` | Appearance card: add a `toggle-row` switch "Reduce transparency", with hint "Solid backgrounds instead of glass. This device only." (`id: 's-glass'`, `checked: readGlassPref() === 'reduced'`, `onchange: e => applyGlassPref(e.target.checked ? 'reduced' : 'full')`). This is device-local and deliberately **not** in `settings`/backup, so no `normalizeSettings` or backup-format change and no test churn. Add strings to `STRINGS`. |
| `js/ui/components.js` | No functional change required. Optional: in `openSheet`, add `aria-hidden="true"` to the `.sheet-grabber` (already present). The close button keeps `icon-btn`. `celebrate()` still toggles `.pop` (new keyframes come from CSS). |
| `js/ui/charts.js` | Add `rx: 2.5` to heatmap `rect`s, and `rx: 4` on bars (currently 3). Everything else is CSS. |
| `js/views/today.js`, `habits.js`, `habit-detail.js`, `habit-edit.js`, `stats.js`, `backup.js` | **No changes required.** All styling hooks already exist (`view-head`, `back-link`, `habit-row`, `check`, `value-pill`, `fab`, `fab-label`, `card`, `list-row`, `today-list`, `section-title`, `chips`, `day-chip`, …). |
| `sw.js` + `config.js` | Add `'js/ui/chrome.js'` to `SHELL` (enforced by the packaging test "every js file is in SHELL"). Bump `VERSION` and `APP_VERSION` together to **`1.1.0`**. Bumping is mandatory: the service worker is cache-first, so without a new cache name installed users would keep the old CSS. |
| `manifest.webmanifest` | `theme_color: "#6155f5"`, `background_color: "#f2f2f7"`. |
| `docs/SPEC.md` §12 | Replace the token list with a pointer to this document, and update the motion line (spring check-in, tab pill, nav title) and the font stack. |
| `tests/` | No logic changes. Run `node --test tests/` to confirm the packaging guard passes after the SHELL and version edits. |

**Suggested order:** tokens and base → ambient → glass primitives → tab bar + `chrome.js` + index markup → nav bar → cards and grouped lists → rows and check ring → controls (buttons, inputs, switch, segmented, chips) → sheet, alert, toast → detail and charts → a11y and fallbacks → SW/version bump → manual QA.

**Manual QA matrix:** iPhone Safari and the Home Screen PWA (light and dark; Settings › Accessibility › Increase Contrast; Reduce Motion; Larger Text at AX3; the in-app Reduce transparency switch); Chrome desktop at 375px and 1280px (rail); Firefox; Windows forced colours. On iPhone, scroll Today with 30+ habits while watching for dropped frames: there must be no blur on rows, and the Web Inspector "Layers" view should show at most 4 backdrop layers.

---

## 12. Explicitly out of scope / rejected

- **SVG displacement refraction** (`feDisplacementMap` in `backdrop-filter: url()`). It is Chromium-only, Safari renders nothing while `@supports` passes, and it is expensive. Rejected.
- **Animated ambient blobs.** These are a battery and repaint cost, and they conflict with Reduce Motion. Rejected.
- **Glass on content cards and list rows.** This goes against the HIG ("don't use Liquid Glass in the content layer") and the performance rules. Cards use a translucent material only.
- **Collapsing the tab bar to a single current-tab button.** This is the native pattern for bars with accessories. Rejected for discoverability and accessibility (§5.1).
- **Device-motion-driven specular highlights** (`DeviceOrientationEvent`). This needs a permission prompt on iOS. Rejected.
- **Web fonts / SF Pro files.** These are licensing and CSP issues, and they are not needed: `-apple-system` is SF Pro on Apple devices.

---

## 13. References

- Apple HIG: Materials (Liquid Glass, regular vs clear, dimming, standard materials and vibrancy): https://developer.apple.com/design/human-interface-guidelines/materials
- Apple HIG: Color (system colour values incl. increased contrast; Liquid Glass colour guidance): https://developer.apple.com/design/human-interface-guidelines/color
- Apple HIG: Tab bars (floating on Liquid Glass, minimize behaviour): https://developer.apple.com/design/human-interface-guidelines/tab-bars
- Apple HIG: Typography (Dynamic Type sizes): https://developer.apple.com/design/human-interface-guidelines/typography
- WWDC25 219 "Meet Liquid Glass": https://developer.apple.com/videos/play/wwdc2025/219/
- WWDC25 284 / 323 (adopting the new design, `tabBarMinimizeBehavior`): https://developer.apple.com/videos/play/wwdc2025/284 , https://developer.apple.com/videos/play/wwdc2025/323/
- Apple Newsroom, June 2025, "Apple introduces a delightful and elegant new software design": https://www.apple.com/newsroom/2025/06/apple-introduces-a-delightful-and-elegant-new-software-design/
- Safari and SVG `backdrop-filter` limitations: https://bugs.webkit.org/show_bug.cgi?id=245510 , https://dev.to/devyatov/liquid-glass-on-the-web-6-ways-to-build-it-with-css-and-svg-3m07 , https://aave.com/design/building-glass-for-the-web
- `prefers-reduced-transparency` support (none in Safari): https://caniuse.com/wf-prefers-reduced-transparency , https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-transparency
