# CLAUDE.md — Fósforo

> Nombre provisorio: **Fósforo** (alternativa: **Ultrahush**). Disponibilidad al 19/12/2026:
> `fosforo.dev` libre, org GitHub `fosforo-app` libre, npm `fosforo` libre.
> `ultrahush.dev` / `.app`, npm y GitHub `ultrahush` libres. Confirmar antes de publicar.

## Qué es

Bóveda de secretos efímeros zero-knowledge, open source, sobre **AWS Amplify Gen 3**.
Cifrado AES-256-GCM 100 % en el navegador; el servidor solo guarda ciphertext + iv.
La clave viaja únicamente en el fragmento de la URL.

## Para qué existe (leer antes de decidir nada)

1. **Banco de pruebas real para Ultraman** (https://ultraman-app.github.io/), la herramienta
   de testing de APIs del equipo (requests, pipelines, load tests, CLI, MCP, GitHub Action).
   El objetivo principal es descubrir dónde Ultraman necesita mejoras (UI, CLI, MCP, pipelines).
   Ultraman NO es parte del código de la app: es la herramienta con la que se la prueba.
2. Aprender Amplify Gen 3 operando una app real en el **plan Basic ($0)**, lista para pasar a
   Pro ($20) sin rediseñar.

Cuando encuentres algo que Ultraman no puede expresar o verificar, anotalo en
`docs/ultraman-findings.md` (qué se quería probar, qué faltó, workaround usado). Ese archivo
es un entregable tan importante como la app.

## Restricciones duras

- Sin dependencias de plataformas que impongan reglas (lección de un proyecto anterior bloqueado
  por Meta). Herramientas de infraestructura (AWS, GitHub) están bien; APIs de terceros que
  puedan cortarnos, no.
- Todo debe entrar en Amplify Basic. No conectar S3, Route 53, EC2 ni otros servicios pagos.
- Sin moderación manual de contenido.
- Nada de secretos estáticos con privilegios globales.

## Amplify Gen 3: hechos verificados (dic. 2026)

- Lanzado en re:Invent el 30/11/2026. CLI: `aws amplifygen3` (dentro de AWS CLI v2).
  **No mezclar con sintaxis de Gen 2 (`ampx`, Cognito, DynamoDB, AppSync) ni de Supabase.**
- Stack: hosting + CDN, PostgreSQL serverless, Better Auth (Cognito opcional), Data API estilo
  PostgREST.
- Todo el código servidor corre en **Node.js 24**, en **una sola función de cómputo**.
  Adaptadores SSR: Next.js, Nuxt, Astro, SvelteKit; adaptador Node genérico para cualquier server HTTP.
- Admite respuestas en streaming. **No** hay WebSockets, cron, funciones sueltas, storage propio,
  SDKs móviles ni salida a CDK.
- Backend local con Docker/Finch y mismas migraciones que la nube. Cada rama de Git tiene su
  backend (base, usuarios y claves propios). Entornos por defecto: `preview` y `production`.
- Regiones: us-east-1, us-east-2, us-west-2, eu-west-1, eu-west-2, eu-north-1, ap-south-1,
  ap-southeast-2, ap-northeast-1. Usar **us-east-1**.
- Deploy por Git solo GitHub/GitLab.

### Plan Basic ($0/mes) — límites que condicionan el diseño

| Recurso | Basic |
|---|---|
| Cómputo (incluye builds) | 5 vCPU-hora, 400 GB-hora de memoria |
| Requests CDN | 1 millón |
| Transferencia | 100 GB |
| Backend | 100 BCU-hora por backend, autoescala hasta 1 BCU |
| Base de datos | 2 GB-mes por cuenta, **1 GiB máximo por rama** |
| Apps / entornos por app / backends | 25 / 2 / 2 |

- Overage no existe en Basic: al pasarse, **se pausa**, no cobra.
- Al pasar 1 M requests o 100 GB, **el sitio deja de servirse** hasta el próximo ciclo.
- Backend inactivo 5 min → duerme (despierta en segundos, BCU no se mide dormido).
- Backend sin uso **7 días → pausado**; un request no lo despierta: `aws amplifygen3 backend resume`.
- Una rama que llega a 1 GiB **pausa el backend** y el reset mensual no lo libera. **No se puede reanudar**:
  solo borrando la rama (se pierden los datos) o pasando a Pro. Sin aviso previo. (Verificado, ver
  `docs/phase0-findings.md` §0.7.)
- Basic no tiene web ACLs ni reglas de firewall propias (rate limiting, geobloqueo): eso es Pro.
- CloudWatch Logs se factura aparte por encima de 5 GB/mes: retención corta, logging mínimo.

## Stack del proyecto

- Astro en modo SSR con el adaptador de Amplify Gen 3. Mínimo JS en el cliente.
- PostgreSQL con migraciones SQL versionadas, RLS y funciones `SECURITY DEFINER`.
- Interfaz bilingüe español / inglés desde la v1.
- Tests de API con Ultraman (`/ultraman`), tests unitarios del módulo de cifrado.

## Cómo trabajar

1. **Empezar por la Fase 0 de `docs/SPEC.md`.** Inspeccionar la salida real de
   `aws amplifygen3 local init --type fullstack` y los tipos en `node_modules/@aws-amplifygen3/*`
   antes de escribir código. Registrar los resultados en `docs/phase0-findings.md`.
2. Toda lógica de datos crítica (crear, estado, consumir, quemar, validar API key, purgar) vive en
   funciones SQL; el SSR solo valida, limita y llama.
3. Cada endpoint nuevo llega con su pipeline de Ultraman en el mismo PR.
4. Cargas y concurrencia: siempre contra el entorno local. En la nube, solo la prueba chica manual.
5. Marcar como "sin verificar" cualquier suposición sobre Amplify Gen 3 que no se haya comprobado.

## Comandos

```bash
aws amplifygen3 local init --type fullstack   # una vez
aws amplifygen3 local run                      # backend + dev server local
aws amplifygen3 deploy -e preview              # deploy a preview
aws amplifygen3 backend resume                 # reactivar backend pausado
```
