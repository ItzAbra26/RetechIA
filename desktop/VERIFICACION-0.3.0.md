# Verificación 0.3.0 — planos del edificio

Fecha: 26 de noviembre de 2026.

## Entrega

- Ejecutable: `release/ReTech.IA-0.3.0-portable.exe`.
- Tamaño: 113.560.200 bytes.
- SHA-256: `EDE92ACBFE0FCC2269EE8C58805EEBEB53E87D583B4D60464F9C405865B6BCC1`.
- Guía: [PLANOS.md](PLANOS.md).

## Comprobaciones

- **46 pruebas pasan:** 22 de dominio/metadatos y 24 de proveedores/archivos/visión.
- **Build correcto:** TypeScript y Vite, con worker y recursos PDF locales incluidos.
- **Smoke Electron correcto:** claves cifradas, reinicio, puente, HTTP y archivos.
- **5 recorridos E2E de producción pasan:** los tres flujos anteriores y dos nuevos de planos.
- **Portable real correcto:** el `.exe` abre, carga WebGL y renderiza un PDF de dos páginas desde los recursos dentro de ASAR; la selección de la página 2 produce una imagen distinta, sin errores del renderer. Salida 0.

Los nuevos E2E comprueban rasterización PDF, selección de página y planta, imágenes completas enviadas por IPC/HTTP, referencias de escala, guardado/apertura/exportación sin base64, vista previa/retirada de PNG y recuperación ante un PDF dañado. Los tests de proveedores comprueban los cuatro formatos multimodales y el reenvío de imágenes al corregir una distribución inválida.

Capturas:

- `artifacts/floor-plan-wizard.png`.
- `artifacts/floor-plan-pdf-page2.png`.
- `release/portable-floor-plan-smoke.png`.

## Límite de la verificación

Se han usado planos sintéticos y respuestas HTTP controladas. Esto verifica lectura de archivos, rasterización, transporte multimodal, validación, persistencia y exportación; no demuestra la precisión visual de un modelo real. Esa precisión debe evaluarse con el plano y la cuenta del cliente. El modelo geométrico actual utiliza habitaciones rectangulares y necesita revisión de escala y distribución; no es un importador CAD/BIM exacto.
