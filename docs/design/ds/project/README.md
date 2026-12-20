# Fósforo

Fósforo is a vault for ephemeral secrets: the text is encrypted in the browser, the link opens a fixed number of times, and then the secret disappears. A match does the same: it lights once and is consumed. The whole system comes from that image, drawn with the flat colors and geometric letters of a 1930 Río de la Plata art deco poster, with the grain of a lithographic print.

**The idea in one sentence:** a lit match in the night.

- Night is the background (`bg`).
- The grainy gradient is the light of the flame (`llama-centro` → `llama-medio` → `llama-borde` → `bg`).
- The Ó of the logotype is the match head (`cabeza`), and its accent is the stick (`fosforo`).

This system is the first version, put together with the owner over two rounds of ideas. It has no components yet: they arrive with Phase 4 (web client).

## Themes

There are two themes, **Night** and **Day**. The app starts in night and the person can switch to day.

- Night is the first theme: any token without a day value uses the night one.
- The pages are static, so the theme is chosen client-side by the external script `/tema.js`, loaded synchronously in `<head>`. It reads the `localStorage` key `tema` (`"dia"` → day theme, otherwise night) and sets `data-theme="noche"` or `data-theme="dia"` on `<html>` before the page paints. The toggle button is hidden until that script runs.
- With no stored value, the theme is Night. `prefers-color-scheme` is not followed: the night is the identity.

## Color

| Token | Night | Day | What for |
|---|---|---|---|
| `bg` | #0B1A28 | #FDFDFD | Background; the gradient fades out into it |
| `panel` | #13283B | #EEF1F2 | Opaque panels with text and forms |
| `field` | #06111C | #FDFDFD | Text fields |
| `ink` | #E6EAEC | #010103 | Text and logotype |
| `ink-muted` | #AEB9BF | #3E4A50 | Secondary text |
| `line` | #8FA3B2 | #5E6B71 | Borders of fields and secondary buttons |
| `action` / `on-action` | #FAAF51 / #010103 | #0263A2 / #FDFDFD | Primary button |
| `link` | #7DB8F0 | #0263A2 | Underlined links |
| `focus` | #ED913D | #B35A12 | Focus ring |
| `fosforo` | #ED913D | same | The stick: shape only |
| `cabeza` | #A36E40 | same | Reveal button |
| `exito` | #47A55E | same | Fill of success notices |

Rules:

- **Small text only on flat colors** (`bg` away from the glow, `panel`, `field`). On the gradient, only the logotype or a large title.
- **At night, cobalt is not used as text**: it is unreadable on `bg`. Links switch to `link` (sky) and the primary button to amber with `on-action` text.
- **Orange, copper and green are shapes, not text.** On paper or night they do not reach 4.5:1 as small lettering.
- **The Reveal button carries large text**: white on `cabeza` gives 4.25:1, which passes only from 18.7px in bold. The `heading` style (22px, 700) is used.
- Every text pair in this table passes 4.5:1 in both themes (calculated with the WCAG formula; the values are in each token's note).

## The flame gradient

It goes **over the whole page background**, behind the panels. It is a `radial-gradient` with the four tokens, in this order:

```css
body {
  background:
    radial-gradient(75% 85% at 72% 18%,
      var(--llama-centro) 0%, var(--llama-medio) 22%,
      var(--llama-borde) 55%, var(--bg) 85%);
}
```

- By day the same stops are used, opened up: `radial-gradient(85% 95% at 75% 10%, …)`, ending at `--llama-borde`.
- The hot spot is at the top right, away from the content. Panels sit on the left or center, over the darkest zone.
- On the reveal screen, the glow is centered on the button: the match head is the light source.
- The gradient and the grain are never animated. Animating filtered backgrounds freezes phones.

## Grain

A fixed print noise over the gradient, like the paper of a lithographed poster.

- File: `assets/Texturas/grano.svg`, served by the app. Fósforo's CSP is `default-src 'self'`, so no `data:` and no third-party URLs.
- It goes in an `::after` layer over the background, with `opacity: var(--grain)` (0.25) and `mix-blend-mode: overlay`, and `pointer-events: none`.
- **Never on top of a panel with text**: the grain lowers the contrast of the letters. Panels cover the grain.

## Logotype

The name is a drawn logotype, not a font. Each letter is built with rectangles, arcs and stencil cuts on a grid 100 units high, in the manner of the poster's letters.

- **The Ó is the match head**: a filled circle with the flame gradient (from a pale yellow to `cabeza`).
- **The accent is the stick** (`fosforo`), which leaves the head diagonally.
- Two versions: `assets/Logos/fosforo-noche.svg` (night `ink` strokes, #E6EAEC) and `assets/Logos/fosforo-dia.svg` (#010103 strokes). The stick and the head do not change.
- Minimum size: 120px wide. Below that, the stencil cuts close up.
- Clear space around it: `space-10` (40px) or the height of a letter, whichever is greater.
- It is not recolored, stretched, given shadows or outlines, and "Fósforo" is never typed in a font in its place. In running text, the name goes in the interface font.

## Typography

- **Atkinson Hyperlegible Next** for the whole interface. It was designed by the Braille Institute for people with low vision: every letter is distinguishable from its lookalikes.
- **Atkinson Hyperlegible Mono** for the secret's content. Passwords must be copyable without hesitating between 0 and O, or between 1, l and I.
- Both fonts **are served from the app** (own woff2 files in `fonts/`). No Google Fonts in production: the CSP blocks it and it would be a third-party dependency. In this system they appear as hosted fonts only to display them. Pending: confirm the license (OFL) at the official source when downloading the files.
- Six interface styles and one secret style. The minimum is 14px (`small`). Sentence-case labels, never all caps.

## Space and shape

- Four steps: 8, 16, 24 and 40px. The side margin on phones never goes below 16px.
- Flat shapes, no shadows: square panels and buttons (`radius-none`), fields with 4px (`radius-sm`). The only round thing is the match head (`radius-round`).
- Touch targets of 44px minimum. Fields with 16px text so the phone does not zoom.

## Voice

- The interface is bilingual, Spanish and English, from v1.
- Short sentences that say what is happening: "Create link", "Reveal", "Can be read 1 time. Expires in 23 h."
- One verb throughout the flow: if the button says "Reveal", the state says "Revealed".
- Errors say what happened and what to do, without apologies: "This secret has already been read. Ask whoever sent it to you to create another one."
- Pending: decide whether Spanish uses vos or tú.

## Icons

There are no icons yet. Words are used. When they are needed: geometric strokes of the same weight as the logotype, never emoji.

## What is not done

- Violet-blue gradients, cards with a colored left border, emoji as icons.
- Soft shadows under panels.
- Small text on the gradient or on the grain.
- Any resource loaded from another domain (fonts, images, scripts).
