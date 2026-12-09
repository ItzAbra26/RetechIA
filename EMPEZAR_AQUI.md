# Empezar con ReTech.IA

La aplicación está en [desktop](desktop/README.md). La guía de la versión 1.0 es [MANUAL-1.0.md](desktop/MANUAL-1.0.md).

1. Descarga el [portable Windows 1.0.0](https://github.com/ItzAbra26/RetechIA/releases/download/v1.0.0/ReTech.IA-1.0.0-portable.exe) y abre el archivo `.exe`. Si compilas desde el código, se genera en `desktop/release/`.
2. En **Conectar mi IA**, elige API, un servidor compatible/local, Codex CLI o Claude CLI. Las CLI requieren instalación y sesión propias y consumen su cuota.
3. Crea un diseño con requisitos o con PDF/PNG/JPEG. Ajusta geometría, escala, alturas, muros y aberturas en **Editor 2D**. También hay importación local DXF/IFC.
4. Asigna modelos en **Equipamiento**, revisa puertos/PoE/materiales y completa precios en **Presupuesto**.
5. En **Cobertura Wi-Fi**, configura radios, consulta señal/capacidad y prepara una propuesta de AP o importa mediciones.
6. **Red existente**, dentro de Equipamiento, explora únicamente el rango que selecciones y permite consultar SNMP y asociar observaciones al edificio.
7. **Mantenimiento** reúne SSH, SFTP, RDP externo/integrado, diagnóstico, servicios, registros, monitorización y copias. Se necesitan acceso y credenciales del destino.
8. **Asistente** conversa con el contexto del proyecto y propone acciones revisables. **Guardar** crea un `.retech` con los planos incluidos; **Exportar proyecto** añade documentación y plantillas.

Puedes cerrar la configuración de IA y explorar el ejemplo local. No se conecta a ordenadores de la red al arrancar.

[Alcance](desktop/ALCANCE-1.0.md) · [Comprobaciones de esta entrega](desktop/VERIFICACION-1.0.0.md) · [Planos](desktop/PLANOS.md) · [Modelo RF](desktop/RF_MODEL.md) · [CLI y mantenimiento](desktop/CLI_Y_MANTENIMIENTO.md).

El backend Java original se conserva y no es necesario para el escritorio. Las evidencias de la entrega local 0.4.0 se conservan como histórico; la descarga publicada corresponde a la 1.0.0.
