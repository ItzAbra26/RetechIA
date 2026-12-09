<p align="center"><img src="docs/images/cover.svg" alt="ReTech.IA Network Studio — Diseña. Conecta. Mantén." width="100%" /></p>

<p align="center">
  <a href="https://github.com/ItzAbra26/RetechIA/releases/latest"><img src="https://img.shields.io/github/v/release/ItzAbra26/RetechIA?style=flat-square&amp;label=versi%C3%B3n&amp;color=4263eb" alt="Última versión" /></a>
  <a href="https://github.com/ItzAbra26/RetechIA/actions/workflows/desktop-build.yml"><img src="https://github.com/ItzAbra26/RetechIA/actions/workflows/desktop-build.yml/badge.svg" alt="Compilación Windows" /></a>
  <img src="https://img.shields.io/badge/Windows-x64-4263eb?style=flat-square" alt="Windows x64" />
  <img src="https://img.shields.io/badge/Electron-React%20%2B%20TypeScript-607b9f?style=flat-square" alt="Electron, React y TypeScript" />
  <img src="https://img.shields.io/badge/interfaz-espa%C3%B1ol-607b9f?style=flat-square" alt="Interfaz en español" />
</p>

<p align="center"><strong>Planificación de edificios y redes, IA propia y mantenimiento desde una aplicación de escritorio.</strong></p>
<p align="center"><a href="https://github.com/ItzAbra26/RetechIA/releases/download/v1.0.0/ReTech.IA-1.0.0-portable.exe"><strong>Descargar para Windows</strong></a> · <a href="EMPEZAR_AQUI.md">Empezar</a> · <a href="desktop/MANUAL-1.0.md">Manual completo</a> · <a href="docs/README.md">Documentación</a> · <a href="CHANGELOG.md">Novedades</a></p>

## Un espacio para diseñar y trabajar con tu red

ReTech.IA transforma requisitos o planos en una propuesta de edificio y red que puedes editar, revisar y documentar. Añade inventario observado, conexiones autenticadas y un asistente contextual para pasar de la planificación al mantenimiento.

La aplicación distingue **lo previsto**, **lo introducido por el usuario** y **lo observado en equipos reales**, conservando su procedencia y fecha.

<a href="docs/images/studio-3d.png"><img src="docs/images/studio-3d.png" width="100%" alt="ReTech.IA 1.0: edificio 3D del ejemplo Campus Norte, capas y conexiones de red" /></a>

## Qué puedes hacer

| Área | Herramientas |
| --- | --- |
| **Planos y arquitectura** | PDF, PNG/JPEG con visión; DXF ASCII e IFC STEP con lectura local; editor 2D/3D, polígonos, patios, muros, puertas, ventanas, alturas y calibración de escala. |
| **Diseño de red** | IPv4/VLSM, VLAN, topología, equipos, rutas de cable, revisión de puertos, PoE y rack. |
| **Catálogo y costes** | Modelos con fuentes, fichas propias, ópticas, materiales y precios introducidos por el usuario. |
| **Wi-Fi** | Perfiles por AP, banda/canal/potencia/antena, RSSI, interferencia y capacidad estimadas, mediciones CSV y propuesta de ubicación/canales. |
| **Red existente** | Exploración de un rango elegido, TCP, DNS, caché de vecinos, SNMPv2c/v3, interfaces, VLAN, LLDP/CDP y asociación al edificio. |
| **Mantenimiento** | SSH con terminal, SFTP, RDP externo e integrado, diagnóstico, servicios, registros, métricas/alertas y copias cifradas con recuperación revisada. |
| **Asistente y entregables** | Conversación contextual, acciones revisables, proyecto `.retech` con planos incluidos, biblioteca, revisiones, informe PDF y plantillas de instalación. |

<details>
<summary><strong>Ver el editor, el catálogo y el mantenimiento</strong></summary>

### Editor 2D

<img src="docs/images/editor-2d.png" alt="Editor 2D de salas, equipos y rutas de cableado" width="100%" />

### Catálogo físico

<img src="docs/images/catalogue.png" alt="Asignación de modelos y presupuesto en el catálogo físico" width="100%" />

### Mantenimiento

<img src="docs/images/maintenance.png" alt="Perfiles de conexión, terminal, diagnóstico, archivos y servicios" width="100%" />

### Escritorio integrado

<img src="docs/images/remote-desktop.png" alt="Acceso de sesión al control RDP integrado, sin credenciales guardadas en el proyecto" width="100%" />

Las capturas utilizan el proyecto de ejemplo y datos de demostración. La pantalla de acceso RDP no representa una sesión conectada.

</details>

## Descargar y empezar

1. Descarga [ReTech.IA 1.0.0 para Windows x64](https://github.com/ItzAbra26/RetechIA/releases/download/v1.0.0/ReTech.IA-1.0.0-portable.exe). El portable no necesita Node.js, Java ni Maven para ejecutarse.
2. Abre el ejemplo o crea un diseño con requisitos o planos.
3. Conecta tu proveedor de IA si quieres generación o conversación. Puedes explorar el diseño local sin una clave.
4. Revisa geometría, equipos, radio y costes. Guarda el `.retech` para conservar también los planos.
5. Configura tus conexiones en Mantenimiento cuando necesites acceder a equipos reales.

[Todos los archivos de la entrega](https://github.com/ItzAbra26/RetechIA/releases/tag/v1.0.0) · [Checksum SHA-256](https://github.com/ItzAbra26/RetechIA/releases/download/v1.0.0/ReTech.IA-1.0.0-portable.exe.sha256) · [Qué se ha comprobado](desktop/VERIFICACION-1.0.0.md)

## Elige tu IA

| Opción | Conexión |
| --- | --- |
| **API** | OpenAI, Anthropic, Gemini o servidor compatible/local, con tu URL, modelo y credenciales. |
| **Codex CLI** | Instalación y sesión oficiales en tu ordenador; detección, modelo, adjuntos y salida estructurada. |
| **Claude CLI** | Instalación y sesión oficiales en tu ordenador; ejecución no interactiva y respuesta estructurada. |

Las CLI utilizan la cuota o suscripción de tu cuenta. **No son una vía de consultas ilimitadas o sin consumo.** Las claves y credenciales se mantienen fuera del proyecto; las acciones remotas se revisan antes de ejecutarlas. [Configuración de IA y mantenimiento](desktop/CLI_Y_MANTENIMIENTO.md).

## Ejecutar desde el código

Para el escritorio, utiliza **Node.js 24 LTS**:

```powershell
git clone https://github.com/ItzAbra26/RetechIA.git
cd RetechIA/desktop
npm ci
npm run desktop
```

| Comando en `desktop/` | Resultado |
| --- | --- |
| `npm run desktop` | Vite y Electron durante el desarrollo. |
| `npm run build` | Compilación TypeScript, renderer y dependencias del proceso principal. |
| `npm start` | Aplicación con la compilación local. |
| `npm run package` | Portable Windows en `desktop/release/`. |

El [backend Java](docs/backend-java.md) es un módulo independiente y **no es necesario para ejecutar el escritorio**. Sus endpoints originales se conservan en `src/`.

## Documentación útil

| Quiero… | Abrir |
| --- | --- |
| Empezar sin revisar el código | [Guía rápida](EMPEZAR_AQUI.md) |
| Entender todas las pantallas | [Manual 1.0](desktop/MANUAL-1.0.md) |
| Importar o calibrar planos | [Planos y CAD/BIM](desktop/PLANOS.md) |
| Entender la estimación Wi-Fi | [Modelo RF](desktop/RF_MODEL.md) |
| Configurar CLI, SSH, RDP o copias | [IA y mantenimiento](desktop/CLI_Y_MANTENIMIENTO.md) |
| Revisar alcance y evidencia | [Alcance](desktop/ALCANCE-1.0.md) · [Comprobaciones](desktop/VERIFICACION-1.0.0.md) |
| Abrir un proyecto de muestra | [Campus Norte](desktop/examples/campus-norte/proyecto.retech.json) |
| Contribuir o comunicar un problema | [Contribuir](CONTRIBUTING.md) · [Issues](https://github.com/ItzAbra26/RetechIA/issues/new/choose) |

## Alcance de la entrega

Las predicciones de radio, los trazados, los costes y las plantillas son propuestas revisables. La lectura IFC importa huellas y clases admitidas; no reconstruye un BIM paramétrico completo. El mantenimiento necesita servicios habilitados, permisos y credenciales válidas en el destino.

La 1.0 cuenta con comprobaciones de compilación y funcionamiento local, arranque del portable y conservación de planos entre bibliotecas. No se ha explorado la red del usuario ni se han realizado sesiones SSH/SNMP/RDP con sus equipos durante el desarrollo. No se atribuyen a esta versión las suites de pruebas de entregas anteriores. [Detalle y límites](desktop/VERIFICACION-1.0.0.md).

## Organización

```text
RetechIA/
├── desktop/             Aplicación Windows, motor de planificación y manuales
│   ├── src/             Interfaz React y dominio TypeScript
│   ├── electron/        IA, biblioteca, red y mantenimiento
│   ├── examples/        Proyecto y entregables de demostración
│   └── verification/    Evidencia de entregas, separada por versión
├── docs/                Guías del repositorio y capturas
├── src/                 Backend Java original
└── .github/             Compilación y plantillas para colaborar
```

## Autor y licencias

**Abraham Amar Bentolila** · Desarrollo de aplicaciones, sistemas y redes.

[GitHub](https://github.com/ItzAbra26) · [LinkedIn](https://www.linkedin.com/in/abraham-amar-bentolila-61bb75277/)

Las dependencias conservan sus licencias y atribuciones en [THIRD_PARTY_NOTICES.md](desktop/THIRD_PARTY_NOTICES.md). Consulta [SECURITY.md](SECURITY.md) para comunicar un problema de seguridad.
