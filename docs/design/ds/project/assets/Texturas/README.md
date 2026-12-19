# Texturas

`grano.svg`: ruido fijo de 240×240 px que se repite como fondo. Va sobre el degradé llama en una capa `::after`, con `opacity: var(--grain)` y `mix-blend-mode: overlay`. Nunca encima de paneles con texto, y nunca animado. La app lo sirve como archivo propio, porque la CSP bloquea los `data:`.
