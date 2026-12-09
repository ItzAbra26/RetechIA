# Verificación ReTech.IA 0.4.0

Entrega local de Windows x64, comprobada el **9 de diciembre de 2026**. Interfaz blanca, gris y azul. El backend Java original se conserva y no necesita arrancarse para utilizar el escritorio.

## Funciones incluidas

- Editor 2D con coordenadas, arrastre, cuadrícula de 0,25 m, salas auxiliares, medidas, rutas ortogonales y modo ampliado. Comparte dispositivos, selección y cableado con el 3D.
- Deshacer/rehacer durante la sesión; proyectos y hasta 30 revisiones en biblioteca local; planos raster conservados por hash en el perfil del equipo.
- Revisión de conectividad, direcciones duplicadas, puertos, longitudes, PoE y rack sobre un perfil de hardware editable.
- Materiales derivados del modelo y presupuesto con precios manuales, partidas sin cotizar, mano de obra, contingencia e impuestos.
- Informe PDF A4 con planos vectoriales, requisitos, hallazgos, red, presupuesto, inventario, mapas Wi-Fi, etiquetas, marcadores y numeración.
- Predicción preliminar Wi-Fi, CSV de mediciones, comparación MAE/RMSE y calibración con una partición reservada. Las observaciones conservan banda y posición histórica del AP; se excluyen del contraste cuando ya no coinciden.
- Recuperación desde la biblioteca cuando el proyecto supera la caché del navegador; las escrituras nativas ya iniciadas se finalizan antes de cerrar la app.
- Plantilla RouterOS con comprobaciones previas que rechazan configuraciones de red existentes antes de aplicar cambios.

## Comprobaciones

| Comprobación | Evidencia |
| --- | --- |
| TypeScript y compilación Vite | `npm run build`, sin errores; avisos no bloqueantes de tamaño del módulo 3D y anotaciones de dependencias |
| Lógica, proveedores y archivos | 91 pruebas en 9 archivos mediante `npm test` |
| Electron nativo | `npm run test:desktop`: sandbox, preload, credenciales cifradas tras reinicio, HTTP controlado, archivos y exportación |
| Biblioteca y PDF nativos | `node tests/native-workspace-smoke.mjs`: reinicio, revisiones, restauración, activos y PDF con JavaScript desactivado y cero peticiones de red |
| Exportación grande | 6 plantas y 10.000 observaciones con referencias Unicode de 200 caracteres; dossier dentro de 5 MB y conjunto dentro de 64 MB; CSV reimportable |
| PDF visual | Dossier Campus Norte de 14 páginas renderizado e inspeccionado; `pdfinfo` confirma A4, etiquetas y ausencia de JavaScript; 19 marcadores |
| RouterOS real en emulador | Importación de las dos variantes, con y sin core de respaldo, en CHR 7.25.2 con red vacía. Rechazo esperado del CHR de fábrica antes de crear bridge. Véase [LAB_ROUTEROS.md](LAB_ROUTEROS.md) |
| Interfaz en Electron real | 13 E2E aprobados en 6,5 minutos: cobertura, calibración, AP movido, editor ampliado, rutas, deshacer, guardado, planos PDF/PNG, reinicio, biblioteca, presupuesto, PDF, WebGL, proveedor HTTP controlado y rechazo de geometría inválida |
| Ejecutable empaquetado | `node tests/packaged-smoke.mjs`: apertura real de `win-unpacked/ReTech.IA.exe`, WebGL, puente nativo, editor ampliado y mapa Wi-Fi |
| Portable final | `RETECH_TEST_FLOOR_PLANS=1 node tests/portable-smoke.mjs`: launcher real, WebGL, biblioteca, editor ampliado, cobertura y PDF de dos páginas rasterizado con el worker dentro del ASAR; aprobado |

El caso de 10.000 observaciones fuerza de manera controlada un error de cuota en la caché del navegador; comprueba el guardado real en la biblioteca, cierra Electron y vuelve a abrir el mismo proyecto y sus observaciones. Las capturas de la interfaz están en `artifacts/`, incluidas `editor-expanded-1080.png` y las vistas de cobertura. Los resultados detallados de Playwright se generan en `test-results-final/`.

## Reproducir

Desde `desktop`:

```powershell
npm ci
npm test
npm run build
npm run test:desktop
node tests/native-workspace-smoke.mjs
npm run test:e2e -- --output=test-results-final
npx electron-builder --win portable --config electron-builder.json
node tests/packaged-smoke.mjs
$env:RETECH_TEST_FLOOR_PLANS = '1'
node tests/portable-smoke.mjs
Remove-Item Env:RETECH_TEST_FLOOR_PLANS
```

Los tests utilizan perfiles temporales propios. La comprobación portable abre el ejecutable final, accede al Chromium extraído por el launcher mediante un puerto local temporal y verifica la importación de un PDF de dos páginas con el worker incluido en ASAR.

## Límites de la entrega

No se han utilizado claves reales de clientes ni se ha probado la calidad de reconocimiento de un plano real con una cuenta comercial de IA. Las llamadas de prueba usan HTTP real y respuestas controladas. La geometría continúa siendo rectangular, con un máximo de 6 plantas, 200 puestos y 4 AP por planta; no hay importación CAD/BIM exacta ni calibración geométrica automática del plano.

Los JSON no incluyen los bytes originales de los planos: los rasters quedan en el perfil local, y al mover un proyecto a otro equipo puede ser necesario volver a vincularlos. El mapa Wi-Fi es un modelo preliminar sin interferencias, ruido, capacidad, canales ni antenas individuales. Los casos de RF controlados no acreditan precisión de campo. Las plantillas Cisco y el tráfico real de clientes siguen pendientes de validación en laboratorio o hardware.

El portable no lleva firma digital. El resultado representa una entrega funcional con evidencia concreta; no demuestra superioridad mundial. El alcance pendiente se conserva en [ROADMAP_CALIDAD.md](ROADMAP_CALIDAD.md).

## Archivo de entrega

`release/ReTech.IA-0.4.0-portable.exe`, Windows x64, **113.602.789 bytes**.

SHA-256:

```text
FA9845E4CCCA8B8981BBC42D9BC3EF0D830DD7A9BB252C2D0999F2A358E3626B
```
