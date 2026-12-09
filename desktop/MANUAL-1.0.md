# Manual de ReTech.IA 1.0

## Qué hace la aplicación

ReTech.IA organiza un proyecto de edificio y red. Distingue la distribución prevista, los equipos realmente observados y las conexiones que configura el usuario. Una dirección calculada no demuestra que exista un ordenador en esa dirección. Las estimaciones de cobertura, cableado, coste y capacidad son revisables y conservan sus hipótesis.

## IA: elegir API o CLI

En **Conectar mi IA** hay seis opciones: OpenAI, Anthropic, Gemini, API compatible/local, Codex CLI y Claude CLI. API utiliza la URL, modelo y clave introducidos. Una clave puede conservarse solo durante la sesión o cifrada con la protección de Windows.

Las CLI se ejecutan localmente con su propia sesión oficial. No se extrae su token para llamar a una API privada. La aplicación detecta instalación, versión y autenticación, y permite elegir un ejecutable si no lo encuentra. Inicia sesión fuera de ReTech con `codex login` o `claude auth login`. El modelo `default` usa el predeterminado del proveedor. El modo CLI consume los límites de esa cuenta o suscripción; no significa consultas ilimitadas o sin tokens. **Probar conexión** realiza una petición pequeña que también consume uso. El diseño y la conversación admiten cancelación.

En este ordenador se comprobó una consulta mínima con Codex. Claude está instalado pero no tiene sesión iniciada: su integración queda disponible para cuando el usuario inicie sesión. No se ha iniciado sesión en su nombre.

## Crear el edificio a partir de requisitos o planos

**Nuevo diseño** pide plantas, ancho/fondo, departamentos, puestos y requisitos de red. Puede generar una distribución local paramétrica o solicitar una propuesta a IA. Con PDF/PNG/JPEG puedes elegir páginas, asignarlas a plantas e indicar medidas conocidas. Un modelo con visión interpreta la imagen y propone salas y arquitectura; las zonas ilegibles o incompatibles deben aparecer como supuestos.

El resultado se valida antes de crear inventario y direccionamiento. La aplicación puede pedir al modelo una corrección geométrica. No convierte una imagen ambigua en un levantamiento exacto. Los cambios se pueden deshacer y rehacer.

## Editor 2D y arquitectura

Selecciona la planta en **Editor 2D**. Puedes mover equipos/salas, editar coordenadas, dibujar salas rectangulares, medir y fijar rutas de cable. Los equipos permanecen dentro de salas compatibles y las salas no se solapan.

**Contorno poligonal y huecos**, en una sala seleccionada, acepta una pareja X,Z por línea y patios interiores en JSON. Las coordenadas son absolutas y están en metros. Se rechazan cruces, huecos exteriores y cambios que dejen fuera equipos. El límite mínimo de la caja de una sala es 2,5 × 2,5 m; los tramos de muro y dibujos pueden representar elementos más pequeños.

**Arquitectura · planta** guarda altura entre plantas, contorno y patios de la planta, y permite seleccionar muros derivados de salas/fachada. Cada muro tiene material, espesor, altura y aberturas con posición, ancho, cota inferior, altura y estado abierto/cerrado. Los extremos de una pared ligada al contorno se editan mediante los vértices de ese contorno. Un muro independiente se crea entre dos puntos de **Medir** y admite coordenadas propias.

Los cambios afectan al 2D, al 3D y al modelo RF. Las alturas afectan también a rutas y longitudes de cable. El 3D permite alternar **Muros en corte** para ver el interior o la altura completa. El mobiliario y los equipos usan representaciones genéricas; no son modelos industriales de cada fabricante.

## Escala y archivos CAD/BIM

En **Plano de referencia** puedes ajustar X/Z, tamaño físico y giro, o marcar dos puntos con **Medir** e introducir la distancia real. Se conservan transformación y puntos de calibración. El ajuste inicial respeta la proporción de la imagen.

**Importar CAD / BIM** abre DXF ASCII o IFC STEP de hasta 30 MB. La lectura se hace en un trabajador local y puede cancelarse. Selecciona unidades, capa/clase, elevación y alineación antes de guardar. La aplicación muestra los elementos omitidos. Se pueden usar contornos cerrados como planta o sala y convertir una huella/tramo en muro editable. El dibujo de origen se conserva; la conversión de una huella de muro a eje/espesor se identifica como aproximación.

DXF admite LINE, POLYLINE/LWPOLYLINE, ARC, CIRCLE e INSERT 2D. Los arcos se discretizan. IFC extrae huellas de IfcSpace, IfcWall/WallStandardCase, IfcSlab, IfcDoor e IfcWindow, con identificador, nombre, clase, elevación y altura. Se proyecta geometría de malla; no se reimporta un BIM completo con todas sus relaciones paramétricas. DWG, RVT e IFCZIP requieren exportación previa. Consulta [PLANOS.md](PLANOS.md).

## Catálogo, revisión y presupuesto

En **Equipamiento**, selecciona un equipo y asigna un modelo en **Catálogo físico**. Las fichas incluyen fabricante, dimensiones, interfaces, velocidades, consumos, PoE y fuente/fecha. El catálogo inicial incluye MikroTik RB5009UG+S+IN, CRS328-24P-4S+RM y Ubiquiti U6+; hay selección de transceptores S+85DLC03D y edición de fichas propias en JSON.

El modelo sustituye la partida genérica de ese equipo en materiales. El precio es una cotización del usuario, compartida por las unidades de ese modelo y expresada en la moneda del proyecto. No se introducen precios de mercado como si fueran ofertas actuales. Las partidas sin cotizar permanecen visibles.

**Revisión técnica** combina fichas asignadas y perfil genérico de los equipos sin modelo: puertos, potencia PoE, rack, distancias, banda y óptica. La compatibilidad comprobada es de formato, velocidad y alcance; hay que contrastar firmware y matrices del fabricante. No se presupone que cualquier transceptor funcione en cualquier chasis.

Las plantillas exportadas distinguen RouterOS y Cisco IOS. Para switches MikroTik asignados se genera RouterOS; un fabricante propio sin adaptador recibe una indicación explícita de que no hay plantilla específica. No se aplican configuraciones automáticamente.

## Wi-Fi y propuesta de AP

**Cobertura Wi-Fi** mantiene parámetros globales y perfiles por AP/banda: canal, ancho, potencia conducida, ganancia, altura, azimut/apertura, clientes simultáneos, demanda y ruido. Las fichas de AP limitan bandas, potencia y ancho admitidos. Los materiales y aberturas cambian la atenuación; los AP de otras plantas también intervienen.

Se muestra RSSI y una estimación de SINR/capacidad frente a la demanda. La interferencia procede de las radios del proyecto; las redes ajenas no se miden automáticamente. El ruido puede introducirse como hipótesis. Los canales permitidos deben seleccionarse según región, entorno y equipo.

**Proponer ubicación y canales de AP** busca de forma acotada hasta 64 posiciones y 100 muestras, con hasta 12 AP activos en la planta. Enseña posiciones, canales y porcentaje antes/después; **Aplicar propuesta al diseño** actualiza posiciones y rutas, con deshacer disponible. No cambia la configuración de los AP reales. CSV permite importar mediciones y ajustar el desfase del modelo. [RF_MODEL.md](RF_MODEL.md) describe fórmulas y límites.

## Descubrir una red existente

En **Equipamiento → Red existente**, indica una red IPv4 /24 a /32 y de uno a doce puertos TCP. **Explorar este rango** inicia únicamente esa exploración, con progreso y cancelación. Una respuesta de rechazo TCP se distingue de un puerto abierto. DNS y la caché local de vecinos pueden aportar nombre/MAC; una MAC no suele estar disponible a través de un router.

También puedes añadir una IP conocida, identificada como introducida y sin comprobar. SNMPv2c o SNMPv3 authPriv permiten consultar IF-MIB, Q-BRIDGE-MIB, LLDP y CDP si el equipo los expone. Las credenciales se usan solo en esa consulta. Hay límites de filas y tiempo y se indican tablas no disponibles o recortadas. El inventario observado conserva fuente y fecha.

Asocia una observación al equipo del edificio para relacionar ubicación e infraestructura real. Esto no sustituye silenciosamente la IP prevista. **Crear conexión y abrir mantenimiento** prepara un perfil; no conecta ni ejecuta comandos por sí mismo.

## Mantenimiento y operaciones

Configura host, puertos, usuario, sistema y autenticación por contraseña, clave o agente. Las contraseñas y frases de clave no se guardan en el proyecto. Puedes recordarlas con cifrado de Windows. Al conectar SSH se presenta la huella de un equipo nuevo o una clave cambiada; la aceptación es una acción explícita.

- **Terminal** mantiene una sesión interactiva en la aplicación.
- **Archivos SFTP** permite listar, descargar y subir archivos, hasta 50 MB. Sustituir archivos requiere seleccionar esa opción.
- **Diagnóstico** recoge sistema, red, DNS, almacenamiento y servicios. Los comandos adicionales se muestran antes de ejecutarlos.
- **Servicios y copias** prepara acciones de listado/estado/inicio/parada/reinicio según sistema, consulta registros y muestra métricas. Se necesitan los permisos de la cuenta SSH; no se eleva privilegio automáticamente.
- **Monitorizar cada 30 s** comprueba acceso TCP y, si hay SSH conectado, consulta recursos. CPU, memoria y disco disparan alertas al alcanzar el 90 %. El historial de métricas retiene hasta 2000 muestras globales y el de intervenciones hasta 2000 acciones.
- **Escritorio remoto** abre el cliente Windows. **Escritorio integrado** aloja el control RDP nativo dentro de la aplicación, con credenciales de esa sesión y portapapeles opcional. Se cierra al cerrar el panel; no apaga ni cierra la sesión del usuario remoto.

El destino debe tener el servicio correspondiente habilitado, acceso de red y una cuenta válida. La aplicación no activa SSH/RDP ni modifica equipos de la red al arrancar.

## Copias y recuperación

Las copias de configuración se cifran localmente con la protección de Windows. Se admite un archivo regular SFTP de hasta 10 MB o una exportación de texto de RouterOS. Las copias cifradas están vinculadas a la cuenta/Windows que las creó; **Exportar** permite guardar una copia descifrada elegida por el usuario para trasladarla.

**Ver / recuperar** muestra destino, fecha, huella y contenido previo acotado. Restaurar exige la misma conexión, host, puerto y usuario y crea primero una copia del estado anterior. Un archivo SFTP se sustituye de forma atómica si el servidor admite la extensión OpenSSH y se verifica su SHA-256. Si el servidor no permite esa operación, se conserva el original y se informa del fallo.

La recuperación RouterOS importa texto y puede aplicar cambios parciales. No vacía reglas previas ni restaura secretos omitidos por `/export`; no equivale a imagen completa ni a copia binaria del router. La biblioteca admite hasta 500 copias y no elimina copias antiguas automáticamente.

## Asistente contextual

El asistente recibe requisitos, geometría, inventario previsto/observado, fichas, revisión, costes, radio y extractos de plantillas. El detalle de dibujos y redes grandes se resume y se indica el recorte. Puedes incluir resultados recientes de diagnóstico/registros. No se adjuntan contraseñas ni claves privadas.

Las propuestas de diagnóstico o reparación enlazan a una conexión existente y al flujo de revisión de comandos. El modelo no obtiene una terminal libre ni ejecuta cambios por sí mismo. La acción aplicada deja fecha, título y código de salida en el historial; la salida reciente queda disponible como contexto durante la sesión. La conversación se conserva cifrada y puede exportarse o limpiarse.

## Guardar y entregar

**Guardar** propone `.retech`: un contenedor JSON que incluye el proyecto y sus rasters, con comprobación de hash al abrirlo. Conserva polígonos, altura, muros/aberturas, referencias calibradas, dibujos, modelos, perfiles y observaciones. Puede abrirse en otra biblioteca/equipo sin depender de los rasters del primero. El límite del paquete es 40 MB y el del proyecto, 20 MB.

Se puede elegir explícitamente JSON sin imágenes. **Exportar proyecto** genera documentación, inventario, direccionamiento, rutas, materiales, análisis RF y plantillas, además del `.retech` con planos. Las credenciales, sesiones SSH/RDP, conversaciones y copias cifradas pertenecen a la biblioteca local y no se incluyen en el proyecto.

**Biblioteca** conserva guardado automático y revisiones locales. **Informe PDF** exporta el dossier. La versión anterior 0.4.0 y sus evidencias se mantienen separadas.

## Qué se ha comprobado en esta entrega

Compilación, apertura y navegación en Electron; consulta mínima de Codex; detección de Claude sin autenticación; guardado de geometría, DXF e interpretación local de un IFC de ejemplo; asignación de catálogo y propuesta RF aplicada; conservación de plano/calibración al abrir el paquete en una biblioteca nueva; inicialización del control RDP sin conexión. Las capturas y resultados están en `verification/1.0.0` y `docs/images/`.

Durante el desarrollo no se han explorado rangos de la red del usuario ni se han iniciado sesiones SSH, SNMP o RDP con sus equipos. Las funciones requieren comprobarse con el destino y credenciales elegidos cuando se utilicen. No se han añadido ni ejecutado suites de pruebas para esta ampliación, por petición del usuario.

## Fuentes del catálogo

Consultadas el 9 de diciembre de 2026: [RB5009](https://mikrotik.com/product/rb5009ug_s_in), [CRS328](https://mikrotik.com/product/crs328_24p_4s_rm), [U6+](https://techspecs.ui.com/unifi/wifi/u6-plus) y [S+85DLC03D](https://mikrotik.com/product/Splus85DLC03D). Los valores se muestran con sus notas y no constituyen una cotización ni certificación de la instalación.
