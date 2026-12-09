# IA por CLI y mantenimiento · versión 1.0

La guía vigente y completa está en [MANUAL-1.0.md](MANUAL-1.0.md).

## CLI o API

En **Conectar mi IA**, elige API o Codex/Claude CLI. Las CLI se ejecutan con su autenticación oficial local y sin un shell intermediario. Detección, ruta alternativa y estado de autenticación aparecen en la interfaz. Usa `codex login` o `claude auth login` fuera de ReTech para iniciar sesión. No se extraen tokens ni se evita la cuota de la cuenta.

Las consultas de diseño y conversación tienen herramientas desactivadas, salida estructurada, cancelación, límites de tiempo/salida y carpeta temporal aislada. Codex admite imágenes y esquema de salida. Claude utiliza entrada/salida estructurada en modo no interactivo y reduce imágenes de la consulta si es necesario para su límite de entrada; el raster original se conserva en la biblioteca.

**Probar conexión** genera una respuesta mínima y consume uso. La comprobación realizada con Codex fue correcta. Claude está instalado pero sin autenticación en este ordenador; no se ha simulado una respuesta ni iniciado sesión automáticamente.

Referencias: [Codex no interactivo](https://learn.chatgpt.com/docs/non-interactive-mode), [autenticación](https://learn.chatgpt.com/docs/auth), [Claude CLI](https://code.claude.com/docs/en/cli-reference), [Claude no interactivo](https://code.claude.com/docs/en/headless).

## Acceso a equipos

Los perfiles de **Mantenimiento** guardan host, puertos, usuario, sistema y método SSH. Claves/contraseñas permanecen fuera del proyecto; la opción de recordar usa protección de Windows. Hay verificación de huella SSH, terminal interactiva y SFTP.

**Escritorio remoto** abre mstsc. **Escritorio integrado** utiliza el control nativo Microsoft RDP en un auxiliar Windows PowerShell, incrustado como ventana hija de Electron. Las credenciales viajan por la entrada del proceso, no por argumentos de la línea de comandos. Usa CredSSP y autenticación de servidor con aviso de Windows; no acepta automáticamente un certificado. Se pueden habilitar portapapeles y credenciales de sesión; no redirige discos/impresoras.

Se necesitan servicios habilitados, ruta de red y permisos en el destino. ReTech no activa servicios por sí mismo. El control integrado requiere Windows 10 o posterior y los componentes RDP de Windows; las directivas de empresa pueden impedir su ejecución.

## Servicios, registros, métricas y copias

- Linux: systemd, journal/archivo y métricas de `/proc`, memoria y discos.
- Windows: servicios, registros System/Application y métricas mediante PowerShell/CIM por SSH.
- RouterOS: servicios IP, registros y recursos; la exportación de configuración usa `/export terse`.

Las acciones de servicio muestran el comando exacto antes de ejecutarlo. La consulta de diagnóstico es de lectura. El monitor usa TCP y recoge recursos solo cuando ya hay sesión SSH; avisa al alcanzar un 90 % y conserva un historial acotado. Al cerrar la app se detienen los monitores y sesiones.

Copias: archivo SFTP regular de hasta 10 MB o exportación RouterOS. Cifrado local, SHA-256, vista previa, exportación explícita y recuperación con copia previa. Archivo: sustitución atómica OpenSSH y verificación de bytes. RouterOS: importación de texto, que puede ser parcial y no sustituye secretos/configuración completa. Hasta 500 copias, sin borrado automático por antigüedad.

## Asistente

La conversación conserva contexto del diseño y del inventario observado, y puede incluir resultados recientes. Ofrece diagnósticos y comandos revisables enlazados a conexiones reales del proyecto. El modelo no ejecuta una terminal libre. La conversación se guarda cifrada; el proyecto exportado no incluye claves, sesiones ni copias de mantenimiento.

Durante el desarrollo solo se han usado perfiles temporales sin conectar. No se han explorado rangos ni administrado equipos de la red del usuario. La inicialización local del control RDP fue comprobada sin iniciar conexión.
