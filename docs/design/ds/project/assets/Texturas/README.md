# Textures

`grano.svg`: fixed 240×240 px noise tiled as a background. It sits over the flame gradient in a `::after` layer, with `opacity: var(--grain)` and `mix-blend-mode: overlay`. Never on top of panels with text, and never animated. The app serves it as its own file, because the CSP blocks `data:` URIs.
