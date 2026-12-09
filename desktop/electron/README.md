# Proceso principal y puente del escritorio

La interfaz React accede exclusivamente al puente concreto `window.retech` de `preload.cjs`. Electron mantiene aislamiento de contexto, sandbox y Node.js desactivado en el renderer. Cada IPC comprueba la procedencia de la ventana antes de acceder a disco, proveedores o conexiones.

## Módulos

| Archivo | Responsabilidad |
| --- | --- |
| `main.cjs` | Ventana, protocolo local, permisos, diálogos, registro IPC y cierre ordenado. |
| `preload.cjs` | API explícita del renderer; sin acceso genérico a shell, archivos o IPC. |
| `providers.cjs` | Ajustes, validación de rasters, APIs de IA, esquema de diseño y consultas. |
| `cli.cjs` | Detección y ejecución oficial de Codex/Claude CLI, entrada estructurada, cancelación y temporales. |
| `workspace.cjs` | Biblioteca, escrituras atómicas, activos y revisiones. |
| `project-package.cjs` | Contenedor `.retech` con rasters y comprobación de hashes al importar. |
| `operations.cjs` | Perfiles, SSH, terminal, SFTP, comprobación TCP, monitor e historial. |
| `maintenance.cjs` | Servicios, registros, métricas y copias cifradas con recuperación revisada. |
| `discovery.cjs` | Alcance TCP elegido, DNS/caché local y SNMP de lectura. |
| `embedded-rdp.cjs` / `rdp-host.ps1` | Ciclo de vida y límites del control RDP de Windows incrustado. |
| `assistant.cjs` | Contexto, esquema de respuestas y conversación cifrada. |
| `files.cjs` | Validación de archivos y exportaciones, y preparación del informe. |

## IA y credenciales

OpenAI, Anthropic, Gemini y APIs compatibles se consultan desde el proceso principal. Para servidores remotos se exige HTTPS; no se siguen redirecciones de proveedor. Las claves no vuelven al renderer y se conservan en memoria o con protección del sistema si el usuario lo elige.

Codex/Claude CLI utilizan la instalación y autenticación propias del usuario. No se extrae su token. Se ejecutan sin shell intermediario, con límites de tiempo/salida y herramientas desactivadas para generación y conversación. Las imágenes y el esquema de respuesta forman parte de la consulta. La CLI consume el uso de esa cuenta.

Las credenciales SSH y la contraseña de sesión RDP permanecen fuera del proyecto. SNMP utiliza las credenciales de la consulta, que no se incorporan al inventario observado. El asistente propone acciones concretas y el usuario revisa el destino y el comando antes de aplicarlos.

## Persistencia y exportación

La biblioteca usa `userData/workspace`. Los IDs se convierten en SHA-256 antes de formar rutas. Hay escrituras temporales exclusivas, sincronización, sustitución atómica y revisiones acotadas. El dominio valida de nuevo los proyectos al cargarlos y reconstruye su inventario previsto.

Los rasters se guardan por el SHA-256 de sus bytes. Un JSON sin imágenes conserva referencias; un `.retech` incluye los rasters necesarios y comprueba su integridad al abrirlo. Conversaciones, credenciales y copias cifradas locales no se incluyen en el proyecto.

La exportación PDF emplea una ventana oculta, sesión efímera, JavaScript desactivado, sandbox y restricciones de red/archivos. No proporciona al informe un preload ni Node.js.

## Distribución

`scripts/build-electron.mjs` agrupa SSH/SNMP en `dependencies.cjs` y genera los avisos de terceros. La distribución excluye `node_modules`; SSH utiliza su alternativa JavaScript cuando no existe acelerador opcional. Por eso el empaquetador omite la reconstrucción de módulos nativos.

El auxiliar RDP se copia como recurso externo al ASAR para que Windows PowerShell pueda ejecutarlo. No recibe contraseñas en argumentos de proceso. Los lectores PDF/IFC y la optimización de radio usan recursos locales o trabajadores separados y se cargan cuando se necesitan.

Consulta el [manual](../MANUAL-1.0.md), el [modelo RF](../RF_MODEL.md) y las [comprobaciones 1.0](../VERIFICACION-1.0.0.md). Las evidencias de versiones anteriores se conservan como históricas; no se atribuyen a la 1.0.
