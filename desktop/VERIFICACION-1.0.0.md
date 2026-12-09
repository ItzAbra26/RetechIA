# Comprobación básica de ReTech.IA 1.0.0

Fecha: 9 de diciembre de 2026. Ampliación solicitada sin añadir ni ejecutar suites de pruebas. Los siguientes son controles de compilación y funcionamiento local, no una certificación ni una batería de regresión.

## Compilación y distribución

`npm run build`: TypeScript y compilación Vite correctos. `npm run package`: completado correctamente. Se abrió la aplicación empaquetada y también el portable final con perfil temporal, sin errores de ejecución observados. La reconstrucción de módulos nativos opcionales se omite porque el proceso principal utiliza el bundle JavaScript y la alternativa de SSH sin acelerador nativo. Se conservan el portable 0.4.0 y sus evidencias originales. Se incluyen avisos de terceros y el auxiliar RDP fuera del ASAR para que Windows pueda ejecutarlo.

## Interfaz y datos

- Apertura/navegación de Electron en bibliotecas temporales aisladas, sin errores de ejecución observados en la revisión de capacidades.
- Detección real de Codex y Claude; una consulta estructurada mínima de Codex correcta. Claude instalado, sin autenticar.
- Guardado de altura de planta a 4,2 m y dibujo DXF con geometría/unidades. IFC oficial de ejemplo de web-ifc: 28 huellas convertidas y 89 elementos de otras clases expresamente omitidos.
- Asignación CRS328 al core con precio introducido y persistencia de selección.
- Propuesta RF del ejemplo: 73 % → 96 % de 100 muestras; propuesta aplicada y perfil persistido. Es una mejora del modelo de ese ejemplo, no un resultado de medición ni una garantía general.
- Dirección conocida temporal 127.0.0.1 añadida como dato introducido, sin exploración. Perfil de conexión creado y pantallas de mantenimiento, copias y acceso RDP abiertas sin conectar.
- Inicialización real del control Microsoft RDP: instalado, desconectado, CredSSP habilitado y autenticación de servidor nivel 2. No se inició una sesión con ningún servidor.
- Proyecto `.retech` guardado con un raster de 64 × 64 y transformación/calibración, y abierto en otra biblioteca nueva. Activo y SHA-256 presentes; posición, giro y escala conservados.

Evidencias locales: `verification/1.0.0/capabilities-inspection.json`, `portable-project-inspection.json` y capturas de catálogo, radio, mantenimiento, acceso RDP, DXF e IFC.

## Dependencias

`npm audit --omit=dev`: cero avisos en dependencias de producción en la revisión de esta entrega. La auditoría completa también detecta avisos en herramientas de construcción transitivas, que no se cargan como dependencias de ejecución de la aplicación. La actualización compatible realizada eliminó el aviso crítico de cross-spawn. No se han forzado cambios de versiones mayores del empaquetador para ocultar los avisos restantes.

## Alcance no ejercitado sobre infraestructura del usuario

No se han explorado rangos de su red, iniciado sesiones SSH/SNMP/RDP con sus equipos, cambiado servicios, importado configuraciones en producción ni restaurado archivos reales. La funcionalidad está implementada, pero ese funcionamiento depende de servicios, permisos, versiones y credenciales del destino. No se atribuyen a la 1.0 los resultados de suites o laboratorio de la versión 0.4.0.

## Ejecutable entregado

- Archivo: `release/ReTech.IA-1.0.0-portable.exe`.
- Tamaño: 114578306 bytes.
- Plataforma: Windows x64; sin firma de código.
- SHA-256: `96CB8967BF6E8668601A30C372A12130F391534656CD18AF0167096B376FAEA7`.
- Arranque portable y apertura de Equipamiento/Mantenimiento confirmados en `verification/1.0.0/portable-inspection.json`.
- Exportación desde aplicación empaquetada: modelos y observaciones presentes en CSV/JSON; puerto técnico MikroTik coherente con la plantilla; paquete `.retech` incluido. Evidencia: `verification/1.0.0/export-inspection.json`.
- SHA-256 de la 0.4.0 conservado: `FA9845E4CCCA8B8981BBC42D9BC3EF0D830DD7A9BB252C2D0999F2A358E3626B`.
