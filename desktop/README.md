# ReTech.IA Network Studio 1.0

Aplicación de escritorio para Windows que reúne planificación de edificios y redes, IA por API o CLI, inventario observado y mantenimiento remoto. Mantiene el diseño blanco, gris y azul y funciona sin el servidor Java del repositorio.

La guía de esta entrega es [MANUAL-1.0.md](MANUAL-1.0.md). [ALCANCE-1.0.md](ALCANCE-1.0.md) conserva el alcance solicitado y [VERIFICACION-1.0.0.md](VERIFICACION-1.0.0.md) distingue lo comprobado de las conexiones reales que no se han realizado durante el desarrollo.

## Abrir o compilar

[Descarga el portable Windows 1.0.0](https://github.com/ItzAbra26/RetechIA/releases/download/v1.0.0/ReTech.IA-1.0.0-portable.exe). Si compilas desde el código, se genera en `release/ReTech.IA-1.0.0-portable.exe`. No requiere Node, Java ni Maven para ejecutarse. Codex/Claude CLI deben instalarse e iniciar sesión por separado si se elige ese proveedor. El escritorio integrado requiere el control RDP de Windows y Windows PowerShell; el cliente RDP externo sigue disponible.

Desde esta carpeta:

```powershell
npm ci
npm run desktop
```

Para compilar: `npm run build`. Para ejecutar lo compilado: `npm start`. Para generar el portable: `npm run package`. Node 22.12+ o 24 LTS. No se han añadido ni ejecutado suites de pruebas en esta ampliación, conforme al alcance solicitado.

## Funciones

- API de OpenAI, Anthropic, Gemini y servidores compatibles; Codex CLI y Claude CLI con autenticación oficial propia, detección, adjuntos, cancelación y salida estructurada.
- PDF/PNG/JPEG con visión, referencia persistida, alineación y calibración por dos puntos; DXF ASCII e IFC STEP con geometría local y omisiones visibles.
- Salas y plantas poligonales, patios, alturas, materiales, muros, puertas y ventanas; editor 2D y escena 3D con corte de muros.
- Catálogo de modelos y fichas propias, ópticas, precios, revisión de interfaces/PoE/rack y plantillas por familia admitida.
- Radio por AP: banda, canal, ancho, potencia, antena, clientes y demanda; predicción de señal, interferencia y capacidad; propuesta de ubicación/canales y medidas CSV.
- Red existente: rango elegido, TCP, DNS inverso, caché de vecinos, SNMPv2c/v3, puertos, VLAN, LLDP/CDP y asociación al edificio.
- SSH, terminal, SFTP, RDP externo e integrado; servicios, registros, métricas/alertas, historial y copias cifradas con recuperación revisada.
- Asistente contextual con conversación cifrada y propuestas de comandos que se revisan antes de ejecutarlas.
- Proyecto `.retech` con planos incluidos, biblioteca y revisiones locales, informes y paquete de instalación.

## Documentación

[Manual](MANUAL-1.0.md) · [Planos](PLANOS.md) · [Modelo RF](RF_MODEL.md) · [CLI y mantenimiento](CLI_Y_MANTENIMIENTO.md) · [Alcance](ALCANCE-1.0.md) · [Comprobaciones](VERIFICACION-1.0.0.md) · [Licencias](THIRD_PARTY_NOTICES.md).

La entrega local 0.4.0 conserva su [verificación histórica](VERIFICACION-0.4.0.md). Sus resultados de pruebas no se atribuyen a la 1.0.
