# CaptionFlow

Aplicación local para convertir vídeos de YouTube en documentos Markdown con IA. CaptionFlow descarga o reutiliza subtítulos, conserva los resultados en disco y permite consultarlos, exportarlos, analizarlos y convertirlos en diagramas Mermaid.

No necesita una base de datos ni un servicio remoto propio: el historial, las transcripciones, los documentos y los dashboards se almacenan localmente. Las llamadas a OpenAI, Google Gemini o Nano-GPT salen siempre desde el backend local.

![Pantalla principal de CaptionFlow](docs/screenshots/main-screen.png)

## Qué ofrece

- Procesa enlaces de YouTube, `youtu.be` y Shorts.
- Obtiene metadatos y subtítulos oficiales o automáticos mediante `yt-dlp`.
- Genera documentos Markdown con prompts editables y un prompt puntual opcional.
- Permite escoger proveedor y modelo, filtrar por contexto mínimo y guardar hasta diez modelos favoritos para alternar rápidamente.
- Mantiene un historial agrupado por vídeo, con búsqueda, filtros, ordenación, exportación y eliminación en cascada de vídeo, ejecuciones y diagramas.
- Incluye procesamiento por lotes con NanoGPT Subscription para combinar hasta 20 vídeos, 10 modelos y varios prompts con cola persistente.
- Muestra el resultado, el prompt, la transcripción, los metadatos, los tokens y los tiempos de cada ejecución.
- Exporta Markdown y PDF, con preajustes de PDF Compacto y Moderno.
- Genera y visualiza diagramas Mermaid a partir de documentos existentes.
- Incluye un dashboard local de analítica con KPIs, filtros y gráficos configurables.
- Ofrece modo claro/oscuro, navegación por teclado y modales accesibles.

## Vista de resultado

Las capturas usan datos de demostración incluidos en las pruebas; no contienen datos de tu historial local.

![Resultado Markdown abierto](docs/screenshots/result-preview.png)

## Requisitos

- Node.js 20 o superior.
- npm.
- Una API key de al menos uno de los proveedores compatibles.
- `yt-dlp` en el `PATH` o como binario local en `bin/yt-dlp.exe`.

Instalación de `yt-dlp`:

```bash
# Python
pip install -U yt-dlp

# Windows
winget install yt-dlp.yt-dlp
```

Comprueba que está disponible:

```bash
yt-dlp --version
```

## Inicio rápido

```bash
git clone https://github.com/BernatDuran/CaptionFlow.git
cd CaptionFlow
npm ci
```

Copia `.env.example` como `.env` y configura al menos una clave:

```env
ACTIVE_PROVIDER=openai
OPENAI_API_KEY=
GOOGLE_API_KEY=
NANOGPT_API_KEY=
```

Inicia la aplicación:

```bash
npm run dev
```

Abre [http://127.0.0.1:5174](http://127.0.0.1:5174). El cliente Vite escucha en `5174` y la API Express en `8787`.

## Configuración

CaptionFlow reconoce estos proveedores:

| Proveedor | Valor de `ACTIVE_PROVIDER` | Variable principal | Alias admitido |
| --- | --- | --- | --- |
| OpenAI | `openai` | `OPENAI_API_KEY` | - |
| Google Gemini | `google` | `GOOGLE_API_KEY` | `GEMINI_API_KEY` |
| Nano-GPT | `nanogpt` | `NANOGPT_API_KEY` | `NANO_GPT_API_KEY` |

Variables opcionales:

```env
# Mantén 8787 durante el desarrollo con Vite.
PORT=8787

AI_REQUEST_TIMEOUT_MS=180000
AI_MAX_RETRIES=2
MAX_CONCURRENT_JOBS=2
MAX_QUEUED_JOBS=20
TRANSCRIPT_CACHE_TTL_MS=2592000000
YTDLP_TIMEOUT_MS=120000
CAPTIONFLOW_LOG_MAX_BYTES=5242880

# Ruta opcional para persistir trabajos en curso.
# CAPTIONFLOW_PROCESS_JOBS_PATH=C:\ruta\process-jobs.json

# Ruta opcional para persistir lotes y recuperarlos tras un reinicio.
# CAPTIONFLOW_BATCH_JOBS_PATH=C:\ruta\batch-jobs.json
```

Desde **Configuración** puedes cambiar proveedor, modelo, contexto mínimo, modelos favoritos, prompts, ruta de almacenamiento y la activación de analítica. El backend consulta los catálogos remotos de modelos; si un proveedor no está disponible, muestra un catálogo local de respaldo.

## Uso

1. Pega la URL de un vídeo de YouTube.
2. Selecciona el prompt de procesamiento y, si lo necesitas, personalízalo para esa ejecución.
3. Pulsa **Procesar**. La aplicación valida la URL, la clave, el modelo y el límite de contexto antes de llamar al proveedor.
4. Abre el resultado para leerlo, copiarlo, descargarlo o consultar el prompt y la transcripción.
5. Usa **Historial** para recuperar ejecuciones, reutilizar una URL, filtrar resultados, generar diagramas o eliminar datos locales.
6. Activa **Analítica de datos** desde Configuración para explorar los agregados locales.

### Procesamiento por lotes con NanoGPT

Cuando NanoGPT es el proveedor activo, la pestaña **Configuración → Procesamiento por lotes** permite pegar hasta 20 URL y seleccionar modelos de la suscripción y prompts. CaptionFlow obtiene cada transcripción completa una sola vez mediante `yt-dlp`, la reutiliza en todas las combinaciones y bloquea las tareas que no caben en el contexto del modelo; no utiliza una API externa de transcripción ni recorta el texto.

La cola admite pausa, reanudación, cancelación y reintento de errores, limita la concurrencia por modelo y se recupera como interrumpida después de reiniciar el servidor. El procesamiento manual y el procesamiento por lotes se excluyen mutuamente para evitar ejecuciones incompatibles.

## Almacenamiento local

Por defecto, la aplicación escribe en `output/`. Puedes cambiar la ruta raíz desde Configuración.

```text
output/
  results/          # Markdown y metadatos de cada ejecución
  transcripts/
    by-video/       # Transcripciones canónicas por vídeo
    cache/          # Metadatos y subtítulos cacheados de yt-dlp
  diagrams/         # Archivos Mermaid .mmd
  analysis/         # Datos derivados de ejemplo o análisis local
```

Las preferencias de la aplicación se guardan en `config/local.settings.json` y los dashboards en `config/analytics.dashboards.json`. Los errores inesperados se registran en `logs/captionflow.log`.

El repositorio incluye datos de ejemplo en `output/` para facilitar la exploración inicial. Las nuevas salidas locales se ignoran por defecto; revisa cualquier contenido privado antes de forzar su inclusión en Git.

## Prompts y diagramas

Los prompts de documentos viven en `prompts/` y usan Markdown con frontmatter:

```md
---
name: "Resumen ejecutivo"
description: "Genera un resumen claro y estructurado"
output_filename_prefix: "resumen"
temperature: 0.3
---

Contenido del prompt...
```

Los prompts de diagramas viven en `prompts/diagrams/`. CaptionFlow incluye plantillas para flowcharts, mindmaps, timelines y diagramas de secuencia.

## Analítica

La analítica trabaja sobre el historial local y no envía su dataset a un servicio externo. Incluye:

- KPIs de tokens, tiempo, duración, palabras, documentos y diagramas.
- Filtros por tipo de artefacto, canal, proveedor, modelo, prompt, vídeo y mes.
- Gráficos de barras, dispersión, heatmap y distribución.
- Dashboards editables que se conservan en la configuración local.

### Ejemplos de análisis incluidos

#### Palabras de transcripción frente a tokens totales

![Palabras de transcripción frente a tokens totales, agrupado por modelo](output/analysis/relaciones-duracion-palabras-tokens/03-palabras-vs-total-tokens-modelo.svg)

El gráfico relaciona el volumen de la transcripción con la suma de tokens de entrada y salida para cada ejecución. La correlación observada ayuda a estimar el coste base, mientras que la dispersión revela cuánto influye el contenido generado por cada modelo.

#### Media de tokens por palabra y modelo

![Media de tokens por palabra de transcripción, por modelo](output/analysis/relaciones-duracion-palabras-tokens/04-media-tokens-palabra-por-modelo.svg)

Esta comparación separa los tokens de entrada, salida y total por cada palabra de transcripción. Permite detectar qué modelos mantienen un consumo más estable y cuáles aumentan el coste principalmente por la longitud de sus respuestas.

#### Heatmap de tokens de entrada por palabra

![Heatmap de tokens de entrada por palabra, modelo y vídeo](output/analysis/relaciones-duracion-palabras-tokens/05-heatmap-input-token-palabra-modelo-video.svg)

El mapa de calor muestra el promedio de tokens de entrada por palabra para cada combinación de modelo y vídeo. Las celdas vacías indican que no hubo una ejecución elegible, mientras que los contrastes de color facilitan localizar variaciones relevantes entre contenidos.

## Arquitectura

```text
React + Vite (5174)
        |
        | /api
        v
Express + TypeScript (8787)
  |        |          |
  |        |          +-- filesystem local: output/, config/, logs/
  |        +-- yt-dlp: metadatos y subtítulos
  +-- OpenAI / Google Gemini / Nano-GPT
```

Directorios principales:

```text
src/
  api/          # Cliente HTTP y contratos del frontend
  analytics/    # Agregaciones de analítica
  components/   # Interfaz React y modales
  hooks/        # Estado de proceso, historial, diagramas y configuración
  server/       # API Express, proveedores y servicios de almacenamiento
  shared/       # Tipos compartidos
  utils/        # Formateadores y utilidades puras
prompts/        # Prompts editables
output/         # Ejemplos versionados y salidas locales
docs/           # Capturas y documentación del repositorio
```

## API local

La interfaz usa una API local bajo `/api`. Los grupos principales son:

- Configuración y modelos: `/providers`, `/models`, `/settings`, `/favorite-models`.
- Prompts: `/prompts` y `/diagram-prompts`.
- Procesamiento: `/process`, `/process/:jobId`, `/processing-mode` y `/batches`.
- Historial y resultados: `/history`, `/results/:filename`, `/download/:filename`, `/pdf/:filename`.
- Diagramas: `/diagram`, `/diagram-jobs/:jobId`, `/diagram/:filename`.
- Analítica: `/analytics/settings`, `/analytics/dataset`, `/analytics/dashboards`.

La API no está diseñada como servicio público: se limita a orígenes locales y no incorpora autenticación de usuarios.

## Scripts

| Comando | Descripción |
| --- | --- |
| `npm run dev` | Inicia frontend y backend con recarga durante el desarrollo. |
| `npm run dev:client` | Inicia sólo Vite. |
| `npm run dev:server` | Inicia sólo la API Express. |
| `npm run typecheck` | Comprueba TypeScript sin emitir archivos. |
| `npm test` | Ejecuta pruebas unitarias. |
| `npm run test:dom` | Ejecuta pruebas de DOM y accesibilidad. |
| `npm run test:e2e` | Instala Chromium si falta y ejecuta los flujos E2E con Playwright. |
| `npm run build` | Genera el cliente y el servidor en `dist/`. |
| `npm start` | Sirve el build de producción desde `dist/`. |

Validación recomendada antes de publicar:

```bash
npm run typecheck
npm test
npm run test:dom
npm run test:e2e
npm run build
```

## Privacidad y seguridad

- No subas `.env`, configuraciones locales ni registros de ejecución.
- Las claves sólo se leen en el backend; el frontend recibe únicamente el estado de configuración.
- El contenido de la transcripción se envía al proveedor de IA que selecciones para generar el documento.
- Revisa `output/` antes de compartirlo: puede contener transcripciones, títulos de vídeos, resultados y metadatos.
- `yt-dlp` local y los archivos generados se mantienen fuera de Git salvo los ejemplos ya versionados.

## Resolución de problemas

| Síntoma | Revisión recomendada |
| --- | --- |
| No se cargan modelos | Comprueba la API key, la conectividad del backend y reinicia la configuración desde la UI. |
| No se obtienen subtítulos | Ejecuta `yt-dlp --version`, actualízalo y confirma que el vídeo ofrece subtítulos accesibles. |
| El proceso se detiene por contexto | Cambia a un modelo con más contexto o ajusta el filtro de contexto mínimo en Configuración. |
| El puerto ya está ocupado | Cierra la instancia previa de CaptionFlow o libera `5174` y `8787` antes de ejecutar `npm run dev`. |
| No se abre la analítica | Activa **Analítica de datos** desde Configuración. |

## Contribución

Mantén los cambios acotados, añade pruebas proporcionales al riesgo y ejecuta la validación recomendada antes de abrir una propuesta. Para nuevas funciones de interfaz, actualiza las pruebas E2E y sus referencias visuales cuando el cambio sea deliberado.
