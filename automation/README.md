# Automatización de CaptionFlow

El runner opera la interfaz visible de CaptionFlow mediante Playwright conectado
por CDP a una instancia de Edge/Chromium ya iniciada. No llama directamente a
los proveedores de IA ni cierra el navegador remoto.

## Requisitos

- CaptionFlow ejecutándose en `http://127.0.0.1:5174/`.
- Edge/Chromium iniciado con `--remote-debugging-port=9222`.
- La pestaña local de CaptionFlow abierta en esa instancia.
- Los cinco modelos favoritos configurados y disponibles.

## Ejecución mínima controlada

Desde la raíz del proyecto:

```powershell
$env:PW_CDP_URL = "http://127.0.0.1:9222"
npm run automation:smoke -- --direct-videos "https://youtu.be/VIDEO" --yes
```

La prueba procesa el vídeo indicado con el primer favorito visible,
selecciona el prompt exacto `Resumen ejecutivo brutal: extrae lo esencial,
elimina ruido y detecta implicaciones reales`, deja abierto el último modal para
revisión manual y guarda un manifiesto JSON, el Markdown visible y una captura
en `outputs/automation/`. El argumento `--yes` es obligatorio porque la orden
ejecuta modelos reales y puede consumir cuota; no es una prueba unitaria.

## Ejecución completa

La ejecución completa requiere una orden explícita:

```powershell
npm run automation:full -- --direct-videos "https://youtu.be/uno,https://youtu.be/dos" --yes
```

Procesa los vídeos indicados con los cinco favoritos en orden vídeo → modelo. No
usa una espera ciega de dos minutos cuando el modal se puede detectar. Espera
el modal real, deja que el contenido se estabilice, lo captura, lo cierra y
espera dos segundos antes de continuar. El punto de control de dos minutos se
registra como fallback si la interfaz no muestra todavía el resultado.

## Entrada de lotes personalizados

Para abrir el campo de entrada se puede ejecutar:

    npm run dev:automation

Se abre una pantalla local donde se pueden pegar hasta 20 enlaces de YouTube
separados por comas o saltos de línea. El proceso solo comienza después de
marcar una confirmación explícita y usa los cinco favoritos y el prompt configurado.
El panel también muestra comprobaciones de frontend, backend, navegador CDP,
yt-dlp, prompts, favoritos y almacenamiento, e incluye acciones para comprobar
y reiniciar únicamente los servicios que él mismo haya iniciado. El panel escucha
solo en `127.0.0.1`, rechaza orígenes externos y limita el tamaño de las peticiones.

También se puede abrir la pantalla pre-rellenada para un lote concreto:

    node automation/captionflow-runner.mjs --videos "https://youtu.be/uno,https://youtu.be/dos" --yes

## Pruebas de la capa de control

Las validaciones que no ejecutan proveedores se comprueban con:

    npm run test:automation

Estas pruebas cubren el límite de 20 enlaces, la validación HTTPS de YouTube,
la eliminación de duplicados y la restricción del origen del panel local.

## Separación del desarrollo normal

`npm run dev` inicia únicamente CaptionFlow. El panel de automatización no se
arranca de forma implícita; debe iniciarse deliberadamente con
`npm run dev:automation`.
