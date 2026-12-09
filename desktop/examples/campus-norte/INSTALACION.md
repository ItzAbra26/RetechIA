# Campus Norte — Proyecto de instalación de red

Generado por ReTech.IA el 2026-12-09T12:24:56.210Z. Proyecto 133316a2-3eee-4e23-a6f2-53266cf3abf3. Origen de distribución: diseño local paramétrico.

## 1. Requisitos y alcance

Oficinas de dos plantas con una recepción luminosa, zona de trabajo abierta y una sala de reuniones por planta. Sala de servidores en la planta baja y armario técnico en la planta superior. Separar Administración, Desarrollo y Dirección con VLAN. Conectar todas las mesas por cable y disponer de Wi-Fi en ambas plantas.

2 plantas de 32 × 22 m; 58 ordenadores; 2 servidores; 25% de crecimiento; conexión WAN solicitada 1000 Mbps. Wi-Fi: 1 AP por planta (2 en total). PoE: sí. Doble core: no.

Notas del cliente: Servidores locales para archivos y monitorización. Acceso de gestión restringido al equipo técnico.

Distribución paramétrica de Campus Norte: 2 plantas, 32 × 22 m.



### Supuestos y comprobaciones previas

- Diseño local paramétrico: no interpreta el texto libre ni sustituye la generación mediante IA.
- Las dimensiones se interpretan como superficie útil rectangular; estructura, escaleras y accesibilidad se deben resolver en el proyecto arquitectónico.
- Las rutas de cableado son estimaciones Manhattan con un 15 % de margen; medir in situ y certificar cada enlace.
- Distribución conceptual: verificar estructura, pasos de instalaciones, distancias, cobertura Wi-Fi, accesibilidad y normativa local.
- La documentación contiene plantillas para RouterOS 7 y switches Cisco IOS; adaptar modelo, interfaces y credenciales antes de aplicarlas.
- Modo local: el texto libre no se ha interpretado mediante IA.

La IA propone espacios, no comandos de sistema. El direccionamiento, los dispositivos, los enlaces y las plantillas se calculan de forma determinista. El plano es conceptual, sin reconocimiento de muros reales ni certificación arquitectónica.

## 2. Inventario y montaje físico

- router: 1
- switch: 5
- server: 2
- computer: 58
- ap: 2
- rack: 2

- 62 enlaces de acceso actuales; switches de 24 puertos cobre más módulos SFP+ para los uplinks. La capacidad adicional queda reservada para crecimiento.
- Uplinks entre plantas/core: fibra, transceptores compatibles en ambos extremos, latiguillos y paneles ópticos. La clase de fibra, ópticas y velocidad se eligen tras medir distancias.
- Acceso a ordenadores y servidores: Cat6. AP: Cat6 y switch PoE con presupuesto eléctrico suficiente.
- Un rack por planta; añadir patch panels, organizadores, puesta a tierra y SAI dimensionado para el consumo real. Las U, potencia, ventilación y redundancia eléctrica requieren dimensionamiento posterior.
- Etiquetar ambos extremos según cableado.csv. Longitudes = recorrido ortogonal mostrado en el visor, subida/bajada a bandeja a 1,65 m y, entre plantas, paso por montante x=0,6/z=0,6, más 3 m de reserva y 15% adicional; no equivalen a una medición de obra. Altura física entre plantas: 3,6 m. La vista separada de plantas es una herramienta visual y no altera la longitud física calculada.
- Comprobar enlace permanente de cobre ≤90 m y canal ≤100 m. Si se supera, mover distribución o utilizar fibra.

## 3. Segmentación e IP

| Segmento | VLAN | Red | Gateway | Hosts de diseño |
| --- | --- | --- | --- | --- |
| Administración | 100 | 192.168.10.0/26 | 192.168.10.1 | 35 |
| Desarrollo | 101 | 192.168.10.64/27 | 192.168.10.65 | 23 |
| Dirección | 102 | 192.168.10.96/27 | 192.168.10.97 | 15 |
| Gestión | 10 | 192.168.10.128/28 | 192.168.10.129 | 13 |
| Servidores | 20 | 192.168.10.144/29 | 192.168.10.145 | 2 |

La primera IP utilizable es el gateway. Las IP posteriores se asignan al inventario. Gestión usa VLAN10 y servidores VLAN20, con IP estática. Las VLAN de departamentos comienzan en 100 e incluyen crecimiento y capacidad para gateway. Los hosts de diseño no equivalen a equipos ya instalados.


### Estación técnica de puesta en marcha

El core reserva GigabitEthernet1/0/2 como acceso sin etiquetas a VLAN10. Conectar el portátil del instalador a ese puerto con IP estática 192.168.10.142/28, máscara 255.255.255.240 y gateway 192.168.10.129. Esa dirección queda fuera de los dispositivos inventariados y no hay DHCP en Gestión. No asignarla a otro equipo. La estación es una herramienta del instalador y no se cuenta como puesto solicitado. Si hay core secundario, usar el mismo portátil en uno solo de los puertos reservados cada vez.

## 4. Orden de configuración

1. Revisar planos reales, departamentos, salas, alcance y política de acceso con el cliente. Confirmar que las cotas corresponden a metros útiles.
2. Inventariar modelo, firmware, MAC, serie, potencia y puertos físicos de cada equipo. No se conocen estas MAC ni credenciales; completarlas antes de instalar.
3. Preparar gateway en laboratorio por consola. Revisar plantilla config/router-routeros7.rsc. WAN se supone DHCP en ether1 y LAN troncal etiquetada en ether2; adaptar según ISP.
4. Crear VLAN, direccionamiento, DHCP por departamento, resolución DNS y firewall. La VLAN10 se administra desde una estación técnica con IP estática de esa red; no usar las IP ya asignadas en inventario.
5. Configurar cada switch con su archivo config/switch-*.cfg. Verificar los puertos de puertos.csv: los nombres GigabitEthernet/TenGigabitEthernet son una convención que requiere adaptarse al modelo comprado.
6. Conectar troncales 802.1Q, después servidores, AP y puestos. Mantener puertos sin uso deshabilitados manualmente. Revisar port-security/802.1X según política.
7. Configurar los 2 servidores con las IP del inventario, su máscara, gateway VLAN20 y DNS externo/aprobado. El primero propone archivos SMB3 y el segundo, si existe, monitorización. Los servidores adicionales quedan disponibles para los roles que defina el cliente. Revisar permisos, copias y exposición de cada servicio. Los servicios/aplicaciones concretos no se instalan automáticamente.
8. Para cada PC: activar DHCP y añadir reserva por MAC con la IP propuesta en inventario-interfaces.csv. Sin reserva, DHCP puede ofrecer otra IP del mismo segmento; el plano muestra la dirección prevista, no una lectura en vivo.
9. Aplicar la política Wi-Fi descrita abajo, probar cobertura y completar checklist de aceptación.

## 5. Protocolos y servicios

| Servicio | Protocolo / puerto | Política propuesta |
| --- | --- | --- |
| VLAN | IEEE 802.1Q | Troncales etiquetadas; acceso sin etiquetas por VLAN |
| Prevención de bucles | MSTP/RSTP IEEE 802.1s/802.1w | Instancia MST1 en switches, región RETECH; interoperabilidad con RSTP del gateway |
| DHCP | UDP67/68 | Un ámbito por departamento; gateway y DNS del segmento |
| DNS | UDP53 y TCP53 | Resolver del gateway para departamentos; upstream 1.1.1.1/9.9.9.9, sustituibles por DNS corporativo |
| Archivos | SMB3 / TCP445 | Departamentos → servidor de archivos; sin apertura general entre VLAN |
| Gestión | SSH / TCP22; Winbox / TCP8291 | Solo desde red 192.168.10.128/28; sin publicación WAN |
| Monitorización futura | SNMPv3 UDP161/162; syslog TCP6514; NTP UDP123 | Configurar usuarios/certificados y reglas específicas tras elegir herramientas; no habilitados por estas plantillas |
| Wi-Fi | WPA3/WPA2 Enterprise y 802.1X si existe RADIUS | Ver sección Wi-Fi; no se genera una contraseña común |

El firewall del gateway acepta respuestas establecidas, bloquea tráfico inválido, permite Internet a departamentos y SMB al primer servidor, y deniega el resto entre VLAN. La estación de gestión sí puede administrar las VLAN. El ICMP al gateway está permitido para diagnóstico. No hay reglas de publicación de servicios hacia Internet. La red de servidores necesita reglas de actualización saliente si el cliente las autoriza; no se habilitan implícitamente.

## 6. Wi-Fi

Se instalan 1 AP por planta (2 en total), según el requisito del cliente. Su distribución es conceptual, no un estudio RF. Conectar cada AP a un puerto troncal, gestión etiquetada VLAN10 y SSID por segmento autorizado. El AP debe soportar VLAN de gestión etiquetada y múltiples SSID; algunos modelos gestionan el AP en una VLAN nativa sin etiquetas y necesitarán adaptar ambos extremos. Las plantillas actuales mantienen la VLAN10 etiquetada, sin cambiar la VLAN nativa. Desactivar DTP en el switch y no habilitar funciones mesh/bridge que formen un bucle sobre el puerto con PortFast/BPDU Guard. Usar WPA3 Enterprise con RADIUS si está disponible; en instalaciones pequeñas, WPA3 Personal con claves únicas gestionadas por el cliente. Configurar país, canales, potencia, aislamiento y acceso por VLAN tras medir cobertura e interferencias. El presupuesto DHCP contempla solo los hosts y crecimiento declarados: si hay dispositivos Wi-Fi adicionales, añadirlos a los requisitos y regenerar.

## 7. Redundancia y capacidad

Una troncal al core y un uplink por switch de acceso. No hay tolerancia a fallo del core/gateway. Si se necesita continuidad, activar doble core y diseñar también WAN, energía y servicios redundantes.

La velocidad WAN declarada es un requisito, no una garantía. Revisar throughput del gateway con firewall, velocidad de backplane, uplinks y presupuesto PoE contra los modelos seleccionados.

## 8. APIs y métodos

La IA se consume desde el proceso de escritorio, utilizando la API del proveedor elegido y la clave del usuario. El plano exportado no contiene claves. La llamada genera datos estructurados de distribución; las respuestas se validan antes de crear equipos o configuraciones.

### APIs de IA utilizadas por el escritorio

| Proveedor | Método y endpoint | Autenticación | Cuerpo principal |
| --- | --- | --- | --- |
| OpenAI | POST https://api.openai.com/v1/chat/completions | Authorization: Bearer CLAVE_DEL_USUARIO | model, messages; formato de respuesta JSON |
| Anthropic | POST https://api.anthropic.com/v1/messages | x-api-key: CLAVE_DEL_USUARIO; anthropic-version: 2023-06-01 | model, system, messages, max_tokens |
| Gemini | POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent | x-goog-api-key: CLAVE_DEL_USUARIO | systemInstruction, contents, generationConfig |
| Compatible con OpenAI | POST {baseUrl}/chat/completions | Bearer si el servidor exige clave | model, messages; respuesta choices[0].message.content |

Todas las llamadas envían Content-Type: application/json. En Compatible, baseUrl incluye el prefijo del servidor (habitualmente /v1), sin añadir otra vez ese prefijo. El modelo debe admitir texto y seguir el esquema de salas; compatibilidad con Chat Completions no implica compatibilidad con cualquier modelo. El botón Probar conexión realiza una inferencia breve y puede consumir cuota. El endpoint local solo permite HTTP en loopback; los proveedores remotos usan HTTPS.

Referencias: [Chat Completions](https://developers.openai.com/api/reference/resources/chat), [Anthropic Messages](https://platform.claude.com/docs/en/api/overview), [Gemini generateContent](https://ai.google.dev/api/generate-content).

### API REST opcional de RouterOS

Las plantillas deshabilitan www, www-ssl, api y api-ssl. La REST de RouterOS funciona mediante www-ssl, no mediante el servicio binario api. Por tanto, mantener api deshabilitado no sustituye al cierre de www-ssl.

Si el cliente necesita automatización, activar REST solo en HTTPS con certificado de servidor cuyo SAN coincida con 192.168.10.129 (o con el nombre DNS que se utilice), firmado por la CA del cliente. Asignarlo a www-ssl, restringir el servicio y firewall a VLAN10, y crear un usuario por integración. Para lectura, un grupo con políticas read,api,rest-api es suficiente según el manual actual; no conceder write ni sensitive. Registrar vencimiento y renovación del certificado. No activar www en HTTP ni publicar el servicio en WAN. La propiedad de restricción de servicio se denomina available-from en RouterOS 7.26 y address en versiones anteriores: comprobar la sintaxis del firmware instalado.

| Método REST | Endpoint de ejemplo | Operación |
| --- | --- | --- |
| GET | /rest/interface; /rest/ip/address | Consultar interfaces o direcciones |
| PUT | /rest/ip/address | Crear un registro con JSON; requiere permisos de escritura |
| PATCH | /rest/ip/address/{id} | Modificar el registro identificado por .id |
| DELETE | /rest/ip/address/{id} | Eliminar un registro permitido; no elimina interfaces físicas |
| POST | /rest/interface/print | Ejecutar el comando print; otros comandos dependen del menú y permisos |

La API utiliza HTTP Basic sobre TLS. Ejemplo de consulta de solo lectura desde la estación técnica, después de configurar certificado y usuario propios; no omitir la validación de CA:

```powershell
# Variables propias, sin contraseñas incrustadas; curl solicita la contraseña del usuario.
$env:RETECH_CA_PEM = "C:\certificados\ca-cliente.pem"
$env:RETECH_REST_USER = "usuario_solo_lectura"
curl.exe --cacert "$env:RETECH_CA_PEM" --user "$env:RETECH_REST_USER" "https://192.168.10.129/rest/interface"
```

Las operaciones que envían parámetros usan JSON y Content-Type: application/json. El escritorio no ejecuta ninguna de estas acciones sobre el hardware; se documentan para una integración posterior. [Manual oficial de REST RouterOS](https://manual.mikrotik.com/docs/developer-guides/rest-api/), [métodos REST en RouterOS 7](https://help.mikrotik.com/docs/spaces/ROS/pages/47579162/REST%2BAPI).

El backend Java existente expone estas operaciones para integración independiente:

| Método | Ruta | Uso |
| --- | --- | --- |
| POST | /api/network/subnets | Cálculo IPv4 básico con baseNetwork y departments |
| POST | /api/planning/building-proposal | Estimación básica con buildingName, floors, baseNetwork y departments |

El escritorio usa su motor local ampliado: agrega VLAN de gestión/servidores, gateway y crecimiento; sus resultados pueden diferir de los endpoints del MVP Java. No requiere que ese servidor esté encendido. Los endpoints Java no administran equipos reales.

Para automatización de la infraestructura, habilitar REST/NETCONF/SSH únicamente en equipos compatibles, con TLS, cuentas de mínimo privilegio y acceso desde Gestión. Estas plantillas mantienen las APIs del router deshabilitadas. No se inventan URLs, credenciales o métodos de fabricantes no seleccionados; revisar la documentación del modelo antes de activar administración programática.

## 9. Checklist de puesta en servicio

- [ ] Validar alcance, distribución y cableado con planos y visita presencial.
- [ ] Completar MAC, serie, modelo, etiquetas, interfaces y credenciales propias.
- [ ] Guardar backup previo y probar recuperación por consola.
- [ ] Certificar cobre/fibra y registrar resultados por cable.
- [ ] Confirmar VLAN permitidas, gateway y máscara de cada equipo.
- [ ] Probar DHCP, reserva por MAC, DNS UDP/TCP y renovación de concesión.
- [ ] Probar Internet y rendimiento con varios puestos simultáneos.
- [ ] Probar acceso a archivos y denegación entre departamentos/gestión.
- [ ] Probar gestión solo desde estación técnica y bloqueo desde WAN.
- [ ] Verificar PoE, temperatura, SAI y cobertura Wi-Fi.
- [ ] Si hay doble core, retirar uplinks por turno y medir recuperación sin bucles.
- [ ] Actualizar firmware, sustituir claves temporales y guardar configuración final.
- [ ] Documentar copias, restauración, contactos y calendario de mantenimiento.

## 10. Archivos entregados

- proyecto.retech.json: proyecto editable/importable sin secretos.

- inventario.csv e inventario-interfaces.csv: equipos, direcciones y datos que completar.
- subredes.csv: direccionamiento y gateways.
- cableado.csv y puertos.csv: conexiones, medios, longitudes estimadas e interfaces de referencia.
- rutas-cableado.json: puntos de cada recorrido en metros (X,Y,Z), coherentes con el visor en separación física de 3,6 m.
- config/router-routeros7.rsc: plantilla gateway, DHCP, DNS, NAT y firewall.
- config/switch-*.cfg: configuración individual de VLAN, gestión y puertos.
- config/puestos-y-servidores.md: configuración por puesto, reservas DHCP pendientes de MAC, servidores y AP.

Referencias técnicas: [MikroTik Bridge VLAN Table](https://help.mikrotik.com/docs/spaces/ROS/pages/28606465/Bridge%2BVLAN%2BTable), [MikroTik VLAN](https://help.mikrotik.com/docs/spaces/ROS/pages/88014957/VLAN), [Cisco MST/RSTP](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960/software/release/15-0_1_se/command/reference/cr_2960/cli3.pdf).
