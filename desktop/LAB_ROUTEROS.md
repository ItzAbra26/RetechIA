# Laboratorio RouterOS de ReTech.IA 0.4.0

Verificación realizada con CHR 7.25.2 x86_64, licencia gratuita, en QEMU mediante TCG y un disco copy-on-write desechable. Se usa una consola serie enlazada únicamente a `127.0.0.1:49371`. Las interfaces de laboratorio no se puentean a las interfaces del ordenador y no se cambia su configuración de red ni su firewall. Los binarios de laboratorio no se distribuyen dentro de ReTech.IA.

## Resultado y defecto corregido

El CHR de fábrica ya contiene un cliente DHCP WAN. La plantilla anterior se detenía al intentar añadir otro después de crear bridge, VLAN e IP: dejaba una configuración parcial. La plantilla 0.4.0 comprueba las interfaces y exige configuración de red vacía **antes de su primera modificación**. Si encuentra bridge, VLAN, direcciones, DHCP, pools o reglas de firewall/NAT, termina con un error explícito; no borra, restablece ni adapta automáticamente ese equipo.

Se verificó en el CHR de fábrica que la nueva protección detiene la importación y que no se crea el bridge. En un CHR de laboratorio preparado con la red vacía se importó correctamente la plantilla de Campus Norte. La salida real está en [routeros-single.json](verification/0.4.0/routeros-single.json) y el rechazo esperado de fábrica en [routeros-stock-guard.json](verification/0.4.0/routeros-stock-guard.json). El campo `passed:false` del segundo archivo significa que la importación se rechazó, que es precisamente el resultado esperado para ese caso.

También se importó correctamente la variante con core de respaldo en otro CHR preparado con la red vacía: [routeros-redundant.json](verification/0.4.0/routeros-redundant.json). Ambas verificaciones finales se realizaron el 9 de diciembre de 2026. La importación correcta se verificó mediante las consultas de bridge, VLAN, direcciones, DHCP, reglas de firewall y servicios que conservan los JSON. El hash SHA-256 identifica cada plantilla exacta. La propiedad `address` usada para restringir SSH/Winbox se aceptó en este firmware, que la muestra como `available-from` al consultar el estado.

## Reproducir

Desde la carpeta `desktop`, los scripts de `scripts/dev/retech-emulator/` preparan herramientas portables con versiones y hashes fijados, generan las plantillas desde el código actual y abren el invitado oculto:

```powershell
./scripts/dev/retech-emulator/prepare.ps1
node scripts/dev/retech-emulator/generate-fixtures.mjs
./scripts/dev/retech-emulator/start-vm.ps1 -ResetDisk
node scripts/dev/retech-emulator/check-template.mjs --apply
```

El último comando debe rechazar un CHR de fábrica. Para comprobar la importación completa se necesita **otra instancia de laboratorio preparada con configuración de red vacía**, con las interfaces `ether1`, `ether2` y, para redundancia, `ether3`. La preparación del invitado es una operación separada; la aplicación no la ejecuta. No utilizar esta receta contra un router de producción ni confundir una instalación nueva con una configuración vacía.

`check-template.mjs` solo conecta a la consola serie local. `--redundant` selecciona la plantilla con uplink de respaldo; `--apply` realiza la importación en ese invitado. Sin `--apply`, usa el modo de comprobación sintáctica. Resultados, hashes y transcripciones se generan en `tmp/emulator/`.

## Alcance de la evidencia

Esta prueba valida la aceptación de comandos en un firmware concreto y la inspección de la configuración resultante. No demuestra tráfico real de clientes, aislamiento efectivo entre VLAN, renovación DHCP, rendimiento, reconvergencia, funcionamiento de switches Cisco ni compatibilidad con cualquier dispositivo/firmware. La redundancia de la propuesta no duplica gateway ni operador. Las pruebas de extremo a extremo con clientes y hardware siguen pendientes.
