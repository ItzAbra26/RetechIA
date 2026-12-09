# ReTech.IA - plantilla RouterOS 7 para equipo NUEVO / laboratorio.
# Revisar nombres ether1 (WAN), ether2 (core), ether3 (core respaldo). No importar sobre una configuración existente.
# Guardar backup y usar Safe Mode/consola. Cambiar usuario administrador y contraseña manualmente.
# WAN por DHCP: adaptar si el operador requiere PPPoE, VLAN o IP fija. No incluye credenciales.
# Este diseño es IPv4. IPv6 se desactiva para evitar una vía sin la política de firewall equivalente.
# Requiere configuracion de red vacia, incluso en equipos nuevos con valores de fabrica. No restablece ni borra nada.
:if ([:len [/interface ethernet find where name="ether1"]] = 0 || [:len [/interface ethernet find where name="ether2"]] = 0) do={ :error "ReTech: revisar interfaces ether1 y ether2 antes de importar" }
:if ([:len [/interface bridge find]] > 0 || [:len [/interface vlan find]] > 0 || [:len [/ip address find]] > 0 || [:len [/ip dhcp-client find]] > 0 || [:len [/ip dhcp-server find]] > 0 || [:len [/ip pool find]] > 0 || [:len [/ip firewall filter find]] > 0 || [:len [/ip firewall nat find]] > 0) do={ :error "ReTech: se requiere configuracion de red vacia; preparar el equipo fuera de produccion con backup y consola" }
/ipv6 settings set disable-ipv6=yes
/interface bridge
add name=br-lan protocol-mode=rstp vlan-filtering=no
/interface bridge port
add bridge=br-lan interface=ether2 ingress-filtering=yes frame-types=admit-only-vlan-tagged
/interface bridge vlan
add bridge=br-lan tagged=br-lan,ether2 vlan-ids=10,20,100,101,102
/interface vlan
add name=vlan100 interface=br-lan vlan-id=100
add name=vlan101 interface=br-lan vlan-id=101
add name=vlan102 interface=br-lan vlan-id=102
add name=vlan10 interface=br-lan vlan-id=10
add name=vlan20 interface=br-lan vlan-id=20
/ip address
add address=192.168.10.1/26 interface=vlan100
add address=192.168.10.65/27 interface=vlan101
add address=192.168.10.97/27 interface=vlan102
add address=192.168.10.129/28 interface=vlan10
add address=192.168.10.145/29 interface=vlan20
/ip dhcp-client
add interface=ether1 add-default-route=yes use-peer-dns=no disabled=no
/ip dns
set allow-remote-requests=yes servers=1.1.1.1,9.9.9.9
/ip pool
add name=pool100 ranges=192.168.10.2-192.168.10.62
add name=pool101 ranges=192.168.10.66-192.168.10.94
add name=pool102 ranges=192.168.10.98-192.168.10.126
/ip dhcp-server
add name=dhcp100 interface=vlan100 address-pool=pool100 lease-time=8h disabled=no
add name=dhcp101 interface=vlan101 address-pool=pool101 lease-time=8h disabled=no
add name=dhcp102 interface=vlan102 address-pool=pool102 lease-time=8h disabled=no
/ip dhcp-server network
add address=192.168.10.0/26 gateway=192.168.10.1 dns-server=192.168.10.1
add address=192.168.10.64/27 gateway=192.168.10.65 dns-server=192.168.10.65
add address=192.168.10.96/27 gateway=192.168.10.97 dns-server=192.168.10.97
# Reservas: mantener las IP de los PC del inventario al configurar sus MAC reales.
# Los nombres MAC no se inventan: consultar inventario-interfaces.csv y añadir leases estáticos.
/ip firewall nat
add chain=srcnat out-interface=ether1 action=masquerade
/ip firewall filter
add chain=input action=accept connection-state=established,related
add chain=input action=drop connection-state=invalid
add chain=input action=accept protocol=icmp
add chain=input action=accept in-interface=ether1 protocol=udp src-port=67 dst-port=68 comment="WAN DHCP"
add chain=input action=accept in-interface=vlan10 src-address=192.168.10.128/28 comment="Administracion de gateway desde gestion"
add chain=input action=accept in-interface=vlan100 protocol=udp dst-port=67,53 comment="DHCP y DNS"
add chain=input action=accept in-interface=vlan100 protocol=tcp dst-port=53 comment="DNS TCP"
add chain=input action=accept in-interface=vlan101 protocol=udp dst-port=67,53 comment="DHCP y DNS"
add chain=input action=accept in-interface=vlan101 protocol=tcp dst-port=53 comment="DNS TCP"
add chain=input action=accept in-interface=vlan102 protocol=udp dst-port=67,53 comment="DHCP y DNS"
add chain=input action=accept in-interface=vlan102 protocol=tcp dst-port=53 comment="DNS TCP"
add chain=input action=drop comment="Denegar resto hacia gateway"
add chain=forward action=accept connection-state=established,related
add chain=forward action=drop connection-state=invalid
add chain=forward action=accept in-interface=vlan10 src-address=192.168.10.128/28 comment="Gestion tecnica"
add chain=forward action=accept in-interface=vlan100 dst-address=192.168.10.146 protocol=tcp dst-port=445 comment="Archivos SMB3"
add chain=forward action=accept in-interface=vlan100 out-interface=ether1 comment="Salida Internet"
add chain=forward action=accept in-interface=vlan101 dst-address=192.168.10.146 protocol=tcp dst-port=445 comment="Archivos SMB3"
add chain=forward action=accept in-interface=vlan101 out-interface=ether1 comment="Salida Internet"
add chain=forward action=accept in-interface=vlan102 dst-address=192.168.10.146 protocol=tcp dst-port=445 comment="Archivos SMB3"
add chain=forward action=accept in-interface=vlan102 out-interface=ether1 comment="Salida Internet"
add chain=forward action=drop comment="Aislamiento entre departamentos y gestion"
/ip service
set telnet disabled=yes
set ftp disabled=yes
set www disabled=yes
set www-ssl disabled=yes
set api disabled=yes
set api-ssl disabled=yes
set ssh address=192.168.10.128/28
set winbox address=192.168.10.128/28
/interface bridge set br-lan vlan-filtering=yes
# Confirmar acceso desde un puerto temporal de gestion antes de retirar la consola.
