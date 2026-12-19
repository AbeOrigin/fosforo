# Fósforo

Fósforo es una bóveda de secretos efímeros: el texto se cifra en el navegador, el link se abre una cantidad fija de veces y después el secreto desaparece. Un fósforo hace lo mismo: se enciende una vez y se consume. Todo el sistema sale de esa imagen, dibujada con los colores planos y las letras geométricas de un afiche art déco rioplatense de 1930, con el grano de una impresión litográfica.

**La idea en una frase:** un fósforo encendido en la noche.

- La noche es el fondo (`bg`).
- El degradé con grano es la luz de la llama (`llama-centro` → `llama-medio` → `llama-borde` → `bg`).
- La Ó del logotipo es la cabeza del fósforo (`cabeza`), y su tilde es el palo (`fosforo`).

Este sistema es la primera versión, armada con el dueño en dos rondas de ideas. Todavía no tiene componentes: llegan con la Fase 4 (cliente web).

## Temas

Hay dos temas, **Noche** y **Día**. La app arranca de noche y la persona puede pasar a día.

- Noche es el primer tema: cualquier token sin valor de día usa el de noche.
- El servidor (Astro SSR) lee una cookie `tema` y escribe `data-theme="noche"` o `data-theme="dia"` en `<html>` antes de mandar la página. No hay parpadeo y la primera carga no necesita JavaScript.
- El botón que cambia de tema es un formulario que hace POST y guarda la cookie. Con JS activo, un script propio (archivo servido por la app, nunca inline) cambia el atributo sin recargar.
- Sin cookie, el tema es Noche. No se sigue a `prefers-color-scheme`: la noche es la identidad.

## Color

| Token | Noche | Día | Para qué |
|---|---|---|---|
| `bg` | #0B1A28 | #FDFDFD | Fondo; el degradé se apaga en él |
| `panel` | #13283B | #EEF1F2 | Paneles opacos con texto y formularios |
| `field` | #06111C | #FDFDFD | Campos de texto |
| `ink` | #E6EAEC | #010103 | Texto y logotipo |
| `ink-muted` | #AEB9BF | #3E4A50 | Texto secundario |
| `line` | #8FA3B2 | #5E6B71 | Bordes de campos y botones secundarios |
| `action` / `on-action` | #FAAF51 / #010103 | #0263A2 / #FDFDFD | Botón principal |
| `link` | #7DB8F0 | #0263A2 | Links subrayados |
| `focus` | #ED913D | #B35A12 | Anillo de foco |
| `fosforo` | #ED913D | igual | El palo: solo forma |
| `cabeza` | #A36E40 | igual | Botón Revelar |
| `exito` | #47A55E | igual | Relleno de avisos de éxito |

Reglas:

- **Texto chico solo sobre colores lisos** (`bg` lejos del resplandor, `panel`, `field`). Sobre el degradé va únicamente el logotipo o un título grande.
- **De noche, el cobalto no se usa como texto**: sobre `bg` no se lee. Los links pasan a `link` (cielo) y el botón principal a ámbar con texto `on-action`.
- **Naranja, cobre y verde son formas, no texto.** Sobre papel o noche no alcanzan 4,5:1 como letra chica.
- **El botón Revelar lleva texto grande**: blanco sobre `cabeza` da 4,25:1, que pasa solo desde 18,7px en negrita. Se usa el estilo `heading` (22px, 700).
- Todo par de texto de esta tabla pasa 4,5:1 en los dos temas (calculado con la fórmula de WCAG; los valores están en la nota de cada token).

## El degradé llama

Va **en todo el fondo** de la página, detrás de los paneles. Es un `radial-gradient` con los cuatro tokens, en este orden:

```css
body {
  background:
    radial-gradient(75% 85% at 72% 18%,
      var(--llama-centro) 0%, var(--llama-medio) 22%,
      var(--llama-borde) 55%, var(--bg) 85%);
}
```

- De día se usan los mismos tramos más abiertos: `radial-gradient(85% 95% at 75% 10%, …)`, terminando en `--llama-borde`.
- El punto caliente va arriba a la derecha, lejos del contenido. Los paneles quedan a la izquierda o al centro, sobre la zona más oscura.
- En la pantalla de revelar, el resplandor se centra en el botón: la cabeza del fósforo es la fuente de la luz.
- Nunca se anima el degradé ni el grano. Animar fondos con filtro traba los teléfonos.

## Grano

Un ruido fijo de impresión sobre el degradé, como el papel de un afiche litografiado.

- Archivo: `assets/Texturas/grano.svg`, servido por la app. La CSP de Fósforo es `default-src 'self'`, así que nada de `data:` ni de URLs de terceros.
- Va en una capa `::after` sobre el fondo, con `opacity: var(--grain)` (0,25) y `mix-blend-mode: overlay`, y `pointer-events: none`.
- **Nunca encima de un panel con texto**: el grano baja el contraste de las letras. Los paneles tapan el grano.

## Logotipo

El nombre es un logotipo dibujado, no una fuente. Cada letra se arma con rectángulos, arcos y cortes de esténcil sobre una grilla de 100 unidades de alto, al modo de las letras del afiche.

- **La Ó es la cabeza del fósforo**: un círculo lleno con el degradé de la llama (de un amarillo pálido a `cabeza`).
- **La tilde es el palo** (`fosforo`), que sale de la cabeza en diagonal.
- Dos versiones: `assets/Logos/fosforo-noche.svg` (trazos `ink` de noche, #E6EAEC) y `assets/Logos/fosforo-dia.svg` (trazos #010103). El palo y la cabeza no cambian.
- Tamaño mínimo: 120px de ancho. Por debajo, los cortes de esténcil se cierran.
- Espacio libre alrededor: `space-10` (40px) o la altura de una letra, lo que sea mayor.
- No se recolorea, no se estira, no se le agregan sombras ni contornos, y no se escribe "Fósforo" con una fuente en su lugar. En texto corrido, el nombre va en la fuente de la interfaz.

## Tipografía

- **Atkinson Hyperlegible Next** para toda la interfaz. Fue diseñada por el Braille Institute para personas con baja visión: cada letra se distingue de sus parecidas.
- **Atkinson Hyperlegible Mono** para el contenido del secreto. Las contraseñas tienen que copiarse sin dudar entre 0 y O, ni entre 1, l e I.
- Las dos fuentes **se sirven desde la app** (woff2 propios en `fonts/`). Nada de Google Fonts en producción: la CSP lo bloquea y sería una dependencia de terceros. En este sistema figuran como fuentes alojadas solo para mostrarlas. Pendiente: confirmar la licencia (OFL) en la fuente oficial al bajar los archivos.
- Seis estilos de interfaz y uno de secreto. El mínimo es 14px (`small`). Etiquetas en oración, nunca en mayúsculas.

## Espacio y forma

- Cuatro pasos: 8, 16, 24 y 40px. El margen lateral en teléfono nunca baja de 16px.
- Formas planas, sin sombras: paneles y botones rectos (`radius-none`), campos con 4px (`radius-sm`). Lo único redondo es la cabeza del fósforo (`radius-round`).
- Objetivos táctiles de 44px como mínimo. Campos de 16px de letra para que el teléfono no haga zoom.

## Voz

- La interfaz es bilingüe, español e inglés, desde la v1.
- Frases cortas que dicen qué pasa: "Crear link", "Revelar", "Se puede leer 1 vez. Vence en 23 h."
- Un mismo verbo en todo el recorrido: si el botón dice "Revelar", el estado dice "Revelado".
- Los errores dicen qué pasó y qué hacer, sin disculpas: "Este secreto ya se leyó. Pedile a quien te lo mandó que cree otro."
- Pendiente: decidir si el español usa vos o tú.

## Iconos

Todavía no hay iconos. Se usan palabras. Cuando hagan falta: trazos geométricos del mismo grosor que el logotipo, nunca emoji.

## Lo que no se hace

- Degradés violeta-azul, tarjetas con borde de color a la izquierda, emoji como iconos.
- Sombras suaves debajo de los paneles.
- Texto chico sobre el degradé o sobre el grano.
- Cualquier recurso cargado de otro dominio (fuentes, imágenes, scripts).
