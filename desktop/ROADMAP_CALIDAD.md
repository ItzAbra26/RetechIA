> Estado actualizado: la ampliación funcional 1.0 y sus límites se describen en [MANUAL-1.0.md](MANUAL-1.0.md) y [ALCANCE-1.0.md](ALCANCE-1.0.md). Este documento conserva criterios de calidad y comparaciones anteriores; las evidencias de la entrega actual están en [VERIFICACION-1.0.0.md](VERIFICACION-1.0.0.md).

# ReTech.IA — objetivo de calidad y evidencia

Objetivo del usuario: «que sea la mejor app en este campo del mundo», conservando la interfaz blanca, gris y azul. Este documento guía el trabajo; una entrega parcial o una suite verde no demuestra superioridad mundial.

## Comparación inicial, 26 de noviembre de 2026

- [iBwave Enterprise](https://www.ibwave.com/solutions-enterprise/) anuncia modelado 3D, simulación, rutas y costes de cableado, catálogo de componentes y reportes de materiales.
- [NetSpot Planning](https://www.netspotapp.com/help/how-to-perform-predictive-survey-with-netspot/) permite calibrar planos, situar AP y examinar predicciones y reportes.
- [Ekahau](https://www.ekahau.com/) combina planificación con mediciones de campo y herramientas de optimización Wi-Fi.
- [UniFi](https://help.ui.com/hc/en-us/articles/23954985107351-UniFi-Zero-Touch-Provisioning-ZTP-and-Device-Replacement) vincula proyectos de Design Center con despliegue.

La comparación recoge capacidades declaradas por los fabricantes; todavía no es una evaluación práctica independiente.

## Capas y criterios

| Capa | Pregunta que debe resolver | Evidencia requerida |
| --- | --- | --- |
| Plano 2D / modelo 3D | Dónde colocar salas, equipos y rutas | Mismas coordenadas/datos, medidas visibles, edición precisa, deshacer y persistencia comprobados |
| Topología e ingeniería | Qué conecta con qué y qué límites incumple | Identificadores trazables, inventario textual, puertos/PoE/racks/distancias/capacidad comprobables |
| Presupuesto y materiales | Qué comprar y cuánto costaría | Cantidades derivadas del proyecto, precios editables y procedencia explícita; datos desconocidos visibles |
| Informes | Qué recibe el instalador y el cliente | Planos, inventario, configuraciones, presupuesto, hallazgos y supuestos coherentes en PDF y archivos |
| Biblioteca e historial | Cómo recuperar y comparar decisiones | Autosalvado, revisiones restaurables, importación compatible y activos originales accesibles localmente |
| Radiofrecuencia | Qué cobertura y capacidad cabe esperar | Modelo documentado, unidades/hipótesis explícitas, calibración y contraste con mediciones antes de afirmar exactitud |

La entrega principal sigue siendo una aplicación de escritorio. SVG sirve al plano preciso; Three.js al espacio 3D; tablas sirven como alternativa textual y para consulta. Las selecciones deben corresponder al mismo dispositivo en todas las vistas. Colores: blanco/gris como contexto, azul para foco, avisos con texto y símbolos además de color. El tráfico animado continúa identificado como simulación.

## Trabajo en curso

- [x] Editor 2D de salas y posiciones de equipos, medidas, ajuste a cuadrícula y rutas de cableado. Modo ampliado comprobado a 1080 × 720.
- [x] Historial de edición con deshacer/rehacer y conservación al guardar/importar. El historial de pasos es de sesión; las revisiones de biblioteca persisten.
- [x] Comprobación de conectividad, puertos, longitudes, PoE y espacio en racks sobre un perfil editable.
- [x] Lista de materiales y presupuesto editable con impuestos, mano de obra y partidas sin cotizar.
- [x] Informes PDF de cliente/instalación verificados visualmente: ejemplo de 14 páginas con mapas Wi-Fi, etiquetas, marcadores y numeración.
- [x] Biblioteca local, revisiones recuperables y conservación local de planos de referencia. Recuperación nativa cuando el proyecto supera la caché del navegador.
- [ ] Comparación entre plano de referencia y modelo generado, calibración de escala y orientación.
- [x] Modelo RF preliminar documentado, CSV de observaciones, comparación y calibración con partición reservada; validación con casos controlados.
- [ ] Contraste RF con mediciones de campo verificadas y evaluación espacial independiente de precisión.
- [ ] Geometría no rectangular y flujos CAD/BIM con pruebas de formatos reales.
- [ ] Selección de equipos de fabricantes y validación de configuraciones mediante emuladores o hardware.
- [ ] Escalabilidad, accesibilidad y rendimiento medidos con edificios grandes y equipos modestos.
- [ ] Casos de campo con planos reales, modelos de IA reales y revisión de instaladores.
- [ ] Comparativa reproducible de precisión, tiempo, coste y usabilidad frente a herramientas profesionales.

La 0.4.0 cuenta además con importaciones reales de las plantillas RouterOS, con y sin core de respaldo, en CHR 7.25.2. [LAB_ROUTEROS.md](LAB_ROUTEROS.md) conserva evidencia y precondiciones. Quedan pendientes modelos comerciales concretos, Cisco y tráfico de clientes, por lo que la capa completa de validación de hardware continúa abierta. El ensayo de 6 plantas y 10.000 observaciones valida límites de archivos y persistencia; no es una comparación de rendimiento en ordenadores modestos.

La ausencia de claves, planos reales o hardware no impide desarrollar y probar los motores con casos controlados, pero esos casos no sustituyen la validación de campo. No se marca este objetivo como conseguido basándose solo en el número de funciones.
