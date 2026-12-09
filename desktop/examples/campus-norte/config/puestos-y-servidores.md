# Configuración de puestos, servidores y AP

La dirección MAC y el nombre de interfaz dependen del hardware real. Sustituir los marcadores antes de ejecutar comandos. No copiar comandos de este documento sin revisar la interfaz; pueden interrumpir la conexión de administración. No se incluyen contraseñas ni se inventan claves de red.

## Puestos Windows

Cada PC se conecta al puerto de acceso indicado en puertos.csv. La VLAN la impone el switch: el adaptador del PC no etiqueta tramas. Activar IPv4 y DNS automáticos en Configuración → Red → Adaptador → IPv4. También se puede usar PowerShell como administrador, sustituyendo INTERFAZ_REAL por el nombre obtenido con Get-NetAdapter:

```powershell
Get-NetAdapter
Set-NetIPInterface -InterfaceAlias "INTERFAZ_REAL" -AddressFamily IPv4 -Dhcp Enabled
Set-DnsClientServerAddress -InterfaceAlias "INTERFAZ_REAL" -ResetServerAddresses
```

La reserva DHCP vincula cada equipo a la IP prevista. Desde la consola del router, reemplazar MAC_REAL por su dirección MAC. Estas son las reservas que hay que completar:

| Equipo | IP | VLAN | Servidor DHCP | Comando RouterOS con MAC pendiente |
| --- | --- | --- | --- | --- |
| Administración · PC 01 | 192.168.10.2 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.2 mac-address=MAC_REAL comment=pc-0-1 |
| Administración · PC 02 | 192.168.10.3 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.3 mac-address=MAC_REAL comment=pc-0-2 |
| Administración · PC 03 | 192.168.10.4 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.4 mac-address=MAC_REAL comment=pc-0-3 |
| Administración · PC 04 | 192.168.10.5 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.5 mac-address=MAC_REAL comment=pc-0-4 |
| Administración · PC 05 | 192.168.10.6 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.6 mac-address=MAC_REAL comment=pc-0-5 |
| Administración · PC 06 | 192.168.10.7 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.7 mac-address=MAC_REAL comment=pc-0-6 |
| Administración · PC 07 | 192.168.10.8 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.8 mac-address=MAC_REAL comment=pc-0-7 |
| Administración · PC 08 | 192.168.10.9 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.9 mac-address=MAC_REAL comment=pc-0-8 |
| Administración · PC 09 | 192.168.10.10 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.10 mac-address=MAC_REAL comment=pc-0-9 |
| Administración · PC 10 | 192.168.10.11 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.11 mac-address=MAC_REAL comment=pc-0-10 |
| Administración · PC 11 | 192.168.10.12 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.12 mac-address=MAC_REAL comment=pc-0-11 |
| Administración · PC 12 | 192.168.10.13 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.13 mac-address=MAC_REAL comment=pc-0-12 |
| Administración · PC 13 | 192.168.10.14 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.14 mac-address=MAC_REAL comment=pc-0-13 |
| Administración · PC 14 | 192.168.10.15 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.15 mac-address=MAC_REAL comment=pc-0-14 |
| Administración · PC 15 | 192.168.10.16 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.16 mac-address=MAC_REAL comment=pc-0-15 |
| Administración · PC 16 | 192.168.10.17 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.17 mac-address=MAC_REAL comment=pc-0-16 |
| Administración · PC 17 | 192.168.10.18 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.18 mac-address=MAC_REAL comment=pc-0-17 |
| Administración · PC 18 | 192.168.10.19 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.19 mac-address=MAC_REAL comment=pc-0-18 |
| Administración · PC 19 | 192.168.10.20 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.20 mac-address=MAC_REAL comment=pc-0-19 |
| Administración · PC 20 | 192.168.10.21 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.21 mac-address=MAC_REAL comment=pc-0-20 |
| Administración · PC 21 | 192.168.10.22 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.22 mac-address=MAC_REAL comment=pc-0-21 |
| Administración · PC 22 | 192.168.10.23 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.23 mac-address=MAC_REAL comment=pc-0-22 |
| Administración · PC 23 | 192.168.10.24 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.24 mac-address=MAC_REAL comment=pc-0-23 |
| Administración · PC 24 | 192.168.10.25 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.25 mac-address=MAC_REAL comment=pc-0-24 |
| Administración · PC 25 | 192.168.10.26 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.26 mac-address=MAC_REAL comment=pc-0-25 |
| Administración · PC 26 | 192.168.10.27 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.27 mac-address=MAC_REAL comment=pc-0-26 |
| Administración · PC 27 | 192.168.10.28 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.28 mac-address=MAC_REAL comment=pc-0-27 |
| Administración · PC 28 | 192.168.10.29 | 100 | dhcp100 | /ip dhcp-server lease add server=dhcp100 address=192.168.10.29 mac-address=MAC_REAL comment=pc-0-28 |
| Desarrollo · PC 01 | 192.168.10.66 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.66 mac-address=MAC_REAL comment=pc-1-1 |
| Desarrollo · PC 02 | 192.168.10.67 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.67 mac-address=MAC_REAL comment=pc-1-2 |
| Desarrollo · PC 03 | 192.168.10.68 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.68 mac-address=MAC_REAL comment=pc-1-3 |
| Desarrollo · PC 04 | 192.168.10.69 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.69 mac-address=MAC_REAL comment=pc-1-4 |
| Desarrollo · PC 05 | 192.168.10.70 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.70 mac-address=MAC_REAL comment=pc-1-5 |
| Desarrollo · PC 06 | 192.168.10.71 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.71 mac-address=MAC_REAL comment=pc-1-6 |
| Desarrollo · PC 07 | 192.168.10.72 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.72 mac-address=MAC_REAL comment=pc-1-7 |
| Desarrollo · PC 08 | 192.168.10.73 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.73 mac-address=MAC_REAL comment=pc-1-8 |
| Desarrollo · PC 09 | 192.168.10.74 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.74 mac-address=MAC_REAL comment=pc-1-9 |
| Desarrollo · PC 10 | 192.168.10.75 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.75 mac-address=MAC_REAL comment=pc-1-10 |
| Desarrollo · PC 11 | 192.168.10.76 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.76 mac-address=MAC_REAL comment=pc-1-11 |
| Desarrollo · PC 12 | 192.168.10.77 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.77 mac-address=MAC_REAL comment=pc-1-12 |
| Desarrollo · PC 13 | 192.168.10.78 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.78 mac-address=MAC_REAL comment=pc-1-13 |
| Desarrollo · PC 14 | 192.168.10.79 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.79 mac-address=MAC_REAL comment=pc-1-14 |
| Desarrollo · PC 15 | 192.168.10.80 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.80 mac-address=MAC_REAL comment=pc-1-15 |
| Desarrollo · PC 16 | 192.168.10.81 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.81 mac-address=MAC_REAL comment=pc-1-16 |
| Desarrollo · PC 17 | 192.168.10.82 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.82 mac-address=MAC_REAL comment=pc-1-17 |
| Desarrollo · PC 18 | 192.168.10.83 | 101 | dhcp101 | /ip dhcp-server lease add server=dhcp101 address=192.168.10.83 mac-address=MAC_REAL comment=pc-1-18 |
| Dirección · PC 01 | 192.168.10.98 | 102 | dhcp102 | /ip dhcp-server lease add server=dhcp102 address=192.168.10.98 mac-address=MAC_REAL comment=pc-2-1 |
| Dirección · PC 02 | 192.168.10.99 | 102 | dhcp102 | /ip dhcp-server lease add server=dhcp102 address=192.168.10.99 mac-address=MAC_REAL comment=pc-2-2 |
| Dirección · PC 03 | 192.168.10.100 | 102 | dhcp102 | /ip dhcp-server lease add server=dhcp102 address=192.168.10.100 mac-address=MAC_REAL comment=pc-2-3 |
| Dirección · PC 04 | 192.168.10.101 | 102 | dhcp102 | /ip dhcp-server lease add server=dhcp102 address=192.168.10.101 mac-address=MAC_REAL comment=pc-2-4 |
| Dirección · PC 05 | 192.168.10.102 | 102 | dhcp102 | /ip dhcp-server lease add server=dhcp102 address=192.168.10.102 mac-address=MAC_REAL comment=pc-2-5 |
| Dirección · PC 06 | 192.168.10.103 | 102 | dhcp102 | /ip dhcp-server lease add server=dhcp102 address=192.168.10.103 mac-address=MAC_REAL comment=pc-2-6 |
| Dirección · PC 07 | 192.168.10.104 | 102 | dhcp102 | /ip dhcp-server lease add server=dhcp102 address=192.168.10.104 mac-address=MAC_REAL comment=pc-2-7 |
| Dirección · PC 08 | 192.168.10.105 | 102 | dhcp102 | /ip dhcp-server lease add server=dhcp102 address=192.168.10.105 mac-address=MAC_REAL comment=pc-2-8 |
| Dirección · PC 09 | 192.168.10.106 | 102 | dhcp102 | /ip dhcp-server lease add server=dhcp102 address=192.168.10.106 mac-address=MAC_REAL comment=pc-2-9 |
| Dirección · PC 10 | 192.168.10.107 | 102 | dhcp102 | /ip dhcp-server lease add server=dhcp102 address=192.168.10.107 mac-address=MAC_REAL comment=pc-2-10 |
| Dirección · PC 11 | 192.168.10.108 | 102 | dhcp102 | /ip dhcp-server lease add server=dhcp102 address=192.168.10.108 mac-address=MAC_REAL comment=pc-2-11 |
| Dirección · PC 12 | 192.168.10.109 | 102 | dhcp102 | /ip dhcp-server lease add server=dhcp102 address=192.168.10.109 mac-address=MAC_REAL comment=pc-2-12 |

Sin estas reservas, el ámbito DHCP funcionará, pero las direcciones asignadas pueden diferir de las previstas en el plano. Confirmar que no existen leases previos en conflicto y renovar la concesión tras registrar cada MAC.

## Servidores


### Servidor de archivos (server-1)

- IPv4 estática: 192.168.10.146/29.
- Máscara: 255.255.255.248.
- Gateway: 192.168.10.145.
- Puerto del switch: acceso VLAN20, sin etiquetado en el servidor.
- DNS: resolvedor corporativo autorizado. Los DNS externos necesitan autorización de salida desde VLAN20; la plantilla no abre tráfico saliente general de servidores.
- Desactivar servicios no utilizados, actualizar sistema, crear cuentas separadas y configurar firewall local.
- Instalar servicio SMB3, crear recursos y permisos por grupos; deshabilitar SMB1 y acceso anónimo. Permitir TCP445 únicamente desde las subredes autorizadas. Configurar copias externas y probar restauración.

### Monitorización / servicios (server-2)

- IPv4 estática: 192.168.10.147/29.
- Máscara: 255.255.255.248.
- Gateway: 192.168.10.145.
- Puerto del switch: acceso VLAN20, sin etiquetado en el servidor.
- DNS: resolvedor corporativo autorizado. Los DNS externos necesitan autorización de salida desde VLAN20; la plantilla no abre tráfico saliente general de servidores.
- Desactivar servicios no utilizados, actualizar sistema, crear cuentas separadas y configurar firewall local.
- Elegir plataforma de monitorización, alta de dispositivos por IP, cuentas SNMPv3 y alertas. Añadir reglas específicas de acceso desde VLAN20 antes de activar sondeos; no abrir toda la red por defecto.


## AP

- ap-0: IP estática 192.168.10.135/28, gateway 192.168.10.129, gestión VLAN10 etiquetada. Puerto troncal según puertos.csv. Asociar SSID a VLAN de departamentos autorizados; no usar VLAN10 como red de usuarios. Configurar país, canales, seguridad WPA3 y claves/RADIUS del cliente. Alimentación: PoE; comprobar presupuesto y estándar del equipo.
- ap-1: IP estática 192.168.10.136/28, gateway 192.168.10.129, gestión VLAN10 etiquetada. Puerto troncal según puertos.csv. Asociar SSID a VLAN de departamentos autorizados; no usar VLAN10 como red de usuarios. Configurar país, canales, seguridad WPA3 y claves/RADIUS del cliente. Alimentación: PoE; comprobar presupuesto y estándar del equipo.

Los AP y servidores pueden requerir DNS/NTP/HTTPS hacia servicios del fabricante. Evaluar esas dependencias y autorizar destinos/puertos concretos tras seleccionar el modelo y los servicios. Ningún dispositivo recibe credenciales de IA.
