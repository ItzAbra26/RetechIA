# Verificación de la entrega 0.2.0

Fecha: 25 de noviembre de 2026.

## Artefacto entregado

- Archivo: `release/ReTech.IA-0.2.0-portable.exe`.
- Tamaño: 111.935.009 bytes (106,75 MiB).
- SHA-256: `D92C4A897895CCF390D44DEA8F5C1AC5621A46E4A8D2BF19E4321A53FC2741AA`.
- Captura del portable probado: `release/portable-smoke.png`.
- Captura del recorrido completo: `artifacts/studio-desktop.png`.

## Comprobaciones completadas

| Comprobación | Resultado |
| --- | --- |
| `npm test` | 27 pruebas pasan: 14 de dominio y 13 de proveedores/archivos |
| `npm run build` | TypeScript y compilación de producción correctos |
| `npm run test:desktop` | Electron real: aislamiento, puente, clave cifrada, reinicio, peticiones HTTP y archivos |
| `npm run test:e2e` contra el código compilado | 3 recorridos completos pasan, sin errores del renderer |
| `npm run package` | Ejecutable portable de Windows generado correctamente |
| `node tests/portable-smoke.mjs` | El `.exe` final abre desde su launcher, muestra la conexión de IA, carga WebGL 2 y permite cambiar entre red y 3D; salida 0 |
| `node scripts/generate-example.mjs` | 15 archivos generados en `examples/campus-norte/` |

Los recorridos E2E comprueban capas, cámara, búsqueda, selección de equipos, guardado, apertura, exportación, tamaño mínimo de ventana, conexión compatible y asistente. La generación de prueba incluye tres plantas, cantidades personalizadas de servidores/AP y una geometría inválida inicial: la aplicación solicita su corrección, valida el resultado y conserva los datos del usuario si ocurre un error.

Las pruebas de dominio incluyen viviendas sin servidores, hasta 200 puestos en una o seis plantas, IP únicas, aforo y mobiliario dentro de las salas, redes insuficientes, importación de proyectos anteriores, CSV y coherencia entre rutas del visor y longitudes/documentación exportadas.

## Alcance de la evidencia

Las pruebas de proveedores utilizan servidores HTTP controlados y verifican contratos de OpenAI, Anthropic, Gemini y compatibles, cabeceras, extracción de respuesta, reparación, cancelación, límites y errores. No se ha utilizado una clave de pago ni se ha realizado inferencia con una cuenta externa real. El usuario configura su propia cuenta y modelo desde la aplicación.

Las configuraciones RouterOS/Cisco y la guía de puestos/servidores son plantillas generadas y documentadas, contrastadas con documentación técnica y comprobadas en consistencia con el inventario. No se han aplicado a hardware real ni validado mediante un emulador de esos equipos. Requieren adaptar firmware, interfaces, MAC, credenciales, servicios y medidas del edificio.

La referencia de logística recordada se investigó y se documentaron candidatos en `README.md`; la identidad exacta de la publicación de X no está confirmada.
