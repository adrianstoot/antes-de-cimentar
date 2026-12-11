# ANTES DE CIMENTAR · Peñíscola

Simulador 3D jugable de la fase previa a cimentación de un centro de salud en Peñíscola (Castellón): replanteo, excavación, entibación, casetas de obra, seguridad y coordinación de equipos.

**Demo publicada:** https://adrianstoot.github.io/antes-de-cimentar/

## Cómo jugar

| Acción | Tecla |
| --- | --- |
| Mover | `W A S D` o flechas |
| Correr | `Shift` |
| Interactuar / avanzar diálogo | `E` |
| Radio de obra | `R` |
| Modo cámara / foto | `F` |
| Tableta de obra (planos, catálogo, normativa) | `Tab` |
| Pausa y ajustes | `Esc` |

El ratón controla la cámara (haz clic en el lienzo para capturarlo). En la pantalla de inicio se elige modo **Aprendizaje** o **Coordinación** y el escenario: estándar, lluvia/freático o bloqueo de tráfico en el Ullal.

## Qué contiene

- Mundo 3D de Peñíscola: trama urbana, parcela, marjal, mobiliario, señalización y maquinaria.
- Simulación de fases de obra con maquinaria real (excavadora, retro mixta, camión bañera, grúa torre, grupo electrógeno).
- Avatares con animaciones de captura de movimiento, diálogos y perfiles técnicos.
- HUD, tableta con láminas del proyecto, catálogo de elementos de seguridad y normativa aplicable.
- Modos de iluminación (mañana, hora dorada, atardecer, lluvia) con HDRI.

## Stack

- **Three.js** + **Rapier3D** (física) sobre **TypeScript** y **Vite**.
- Sin backend: es un sitio estático.

## Estado del build

Esta rama publica **el build original sin ninguna modificación**: los recursos de `dist/` se sirven tal cual (mismos modelos GLB, mismas texturas JPG/PNG y mismos HDRI). No se ha recomprimido ni eliminado ningún recurso.

> Nota: hubo una versión intermedia con texturas WebP y GLB recomprimidos que se retiró porque alteraba el aspecto de los avatares y el comportamiento del juego.

## Desarrollo local

```bash
npm install
npm run dev      # http://127.0.0.1:5173
npm run build    # genera dist/
```

El sitio publicado es el contenido de `dist/` en la raíz del repositorio; el código fuente está en `src/`.

## Créditos y licencias

- Código y diseño del juego: © Adrián (adrianstoot). Publicado bajo licencia MIT (ver `LICENSE`).
- Modelos y texturas PBR de entorno: [Poly Haven](https://polyhaven.com) (CC0).
- Tipografías: Google Fonts (Inter, Space Grotesk, Oswald, JetBrains Mono) bajo SIL Open Font License.
- El resto de recursos 3D conservan la licencia de su fuente original.
