# Alcance de ReTech.IA 1.0

Objetivo del usuario: «poner todo lo que falta quitando las pruebas para dejarlo 100% terminado con todo lo que me has dicho». Se conserva el estilo blanco, gris y azul y la aplicación de escritorio Windows. No se añaden suites de pruebas; se comprueban compilación y funcionamiento básico. Esta lista conserva el alcance aunque el trabajo necesite varias continuaciones.

## Requisitos y estado

| Área | Funciones requeridas | Estado |
| --- | --- | --- |
| IA por CLI y API | API existente; Codex CLI y Claude CLI instalados; autenticación oficial propia, detección, modelo, respuesta estructurada, adjuntos, cancelación, errores y cupos visibles | Adaptadores e interfaz implementados; consulta básica Codex realizada. Claude instalado, sin sesión iniciada en este ordenador |
| Planos y geometría | Muros editables, puertas, ventanas, polígonos y plantas irregulares; cotas, alturas, escala/giro/alineación de referencias; importación CAD/BIM con formatos y límites explícitos | Implementado: modelo compartido 2D/3D/RF, alturas y rutas, referencias calibradas, DXF ASCII e IFC STEP con conversiones y omisiones visibles |
| Catálogo físico | Fabricantes y modelos, interfaces, ópticas, consumos, dimensiones, compatibilidad; asignación al equipo y cantidades/precios vinculados | Implementado: catálogo inicial con fuentes, fichas propias, selección de ópticas y revisión/materiales/presupuesto vinculados |
| Wi-Fi avanzado | Materiales por muro, perfil de antena/AP, bandas/canales/anchos/potencias, interferencia y capacidad estimadas, propuesta de ubicación y ajustes de AP | Implementado: perfiles por AP/banda, SINR/capacidad aproximada y propuesta acotada de posiciones/canales aplicable al diseño |
| Red existente | Descubrimiento dentro de un alcance seleccionado, inventario IP/MAC/nombre, consulta de puertos/VLAN/vecinos por protocolos admitidos y asociación al edificio | Implementado: TCP/DNS/caché local, SNMPv2c/v3 de lectura, IF/Q-BRIDGE/LLDP/CDP, asociaciones con fuente/fecha. No se ha explorado la red del usuario |
| Mantenimiento remoto | SSH con terminal y archivos, RDP sencillo desde el dispositivo y escritorio embebido; credenciales protegidas, diagnóstico, servicios y registros | Implementados perfiles, SSH/SFTP, RDP nativo e integrado Windows, diagnóstico, servicios y registros con revisión. Control RDP inicializado localmente sin conexión |
| Operaciones | Monitorización, alertas, historial por equipo, copias de configuración y recuperación | Implementados monitor TCP y métricas SSH, alertas/historial, copias cifradas y recuperación con copia previa, sustitución atómica/verificación SFTP o importación RouterOS documentada |
| Asistente contextual | Conversación sobre plano, inventario, configuraciones y resultados reales; diagnóstico y plan concreto de reparación revisable, aplicación y registro del resultado | Implementados contexto de arquitectura, catálogo, radio e inventario observado, conversación cifrada y propuestas enlazadas a revisión/ejecución y resultado de la intervención |
| Entrega | Documentación de uso y límites, datos/planos conservados al guardar, compilación y ejecutable Windows actualizado | Manual y guías actualizados; paquete .retech con activos comprobado entre bibliotecas nuevas. Compilación y portable 1.0.0 generados; aplicación empaquetada y portable abiertos correctamente; huella registrada en VERIFICACION-1.0.0.md |

## Criterios funcionales

- No se afirma que la CLI sea gratuita: consume el uso de la autenticación elegida por cada usuario. No se extraen credenciales de las CLI para llamar directamente a servicios privados.
- Las consultas de diseño y conversación no reciben ejecución libre del sistema. Las operaciones remotas se realizan mediante herramientas concretas y visibles, sobre equipos seleccionados y autenticados.
- Un equipo dibujado y una dirección propuesta no equivalen a un equipo real detectado. La interfaz distingue diseño, asociación y observación, con fechas y procedencia.
- Las conexiones requieren alcance de red, servicio habilitado y acceso válido. No se activan servicios ni se explora la red de este ordenador durante el desarrollo sin una instrucción específica del usuario.
- Las predicciones de radio e ingeniería deben indicar sus hipótesis y unidades. No se presentan estimaciones como mediciones o certificaciones.
- Los formatos CAD/BIM admitidos deben implementar una importación útil, preservar unidades y geometría y mostrar qué entidades no se pudieron importar. Un selector de archivo o un fondo raster no completa este requisito.
- Un botón que abre el cliente RDP nativo no completa por sí solo el escritorio embebido. Un ping aislado no completa descubrimiento, monitorización o diagnóstico.
- Los bloques solo se marcan terminados después de inspeccionar su implementación y funcionamiento. No se reduce el objetivo a la primera versión que compile.

## Base anterior

La 0.4.0 portable y su documentación se conservan como entrega estable anterior. La ampliación está integrada en `desktop` y dispone de portable 1.0.0, manual y evidencias locales. Los límites de formato y las dependencias del destino se mantienen explícitos; no se atribuyen comprobaciones de infraestructura que no se han realizado.

El código actual se identifica como `1.0.0`. La compilación incluye dependencias del proceso principal, lector IFC/WASM local, auxiliares RDP y avisos de licencias. Terminal, mantenimiento, asistente y lectores pesados se cargan bajo demanda. No se han conectado equipos de la red del usuario durante el desarrollo. Los límites de importación, radio y recuperación se explican en MANUAL-1.0.md.

## Evidencia y límites de la entrega

La implementación no equivale a certificar una instalación. La comprobación de esta ampliación comprende compilación y uso básico local, sin suites nuevas, como pidió el usuario. Las conexiones reales SSH/SNMP/RDP y la recuperación en hardware requieren el destino y credenciales elegidos por el usuario; no se han inventado resultados. VERIFICACION-1.0.0.md registra el alcance observado.
