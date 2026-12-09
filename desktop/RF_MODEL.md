# Modelo Wi-Fi · versión 1.0

Modelo de planificación, no medición ni certificación. La interfaz mantiene separados los puntos CSV observados y las celdas calculadas.

## Señal

Se utiliza una pérdida log-distance: `RSSI = potencia conducida + ganancia − pérdida direccional − pérdida de referencia − 10*n*log10(distancia) − pérdidas de muros − pérdidas de forjados + desfase de calibración`. La distancia 3D usa las alturas guardadas de las plantas y la altura del AP/receptor; se limita a un mínimo de un metro.

La frecuencia procede de banda/canal. Cada radio puede fijar potencia, ganancia, altura, canal, ancho, orientación y apertura. Los perfiles físicos limitan bandas, potencia y ancho. La antena direccional usa una aproximación cuadrática horizontal con atenuación máxima de 30 dB; no importa un diagrama medido del fabricante.

Los rayos se cruzan con muros reales, incluidos diagonales y huecos. La pérdida de referencia del material a 5 GHz y 12 cm es: yeso 3 dB, ladrillo 8, hormigón 15, vidrio 3, madera 4 y metal 25. Son hipótesis editables de planificación, no valores universales. Se escala por espesor, banda (0,7 en 2,4 GHz y 1,15 en 6 GHz) y el ajuste global relativo a 6 dB. Puertas cerradas usan 4 dB y ventanas 3 dB; abiertas, cero. Se usa la altura del cruce para decidir si el rayo atraviesa una abertura. Superficies coincidentes se cobran una vez mediante la mayor pérdida.

La malla tiene un máximo de 50 × 50 celdas por planta. Se omiten centros fuera del contorno o dentro de patios; el porcentaje se calcula sobre la malla útil, con precisión limitada por el paso. La señal se limita al intervalo −140 a −10 dBm.

## Interferencia y capacidad

Cada AP tiene un perfil por banda, con clientes simultáneos, demanda por cliente y ruido de referencia a 20 MHz. Las radios inactivas o bandas incompatibles se excluyen. Se aproxima el solapamiento mediante intervalos espectrales alrededor de la frecuencia primaria y se suman potencias interferentes en escala lineal. El ruido se ajusta por ancho.

Se calcula `SINR = señal − 10*log10(ruido + interferencias)` y una capacidad aproximada `0,45 * anchoMHz * streams * min(10, log2(1 + SINRlineal))`, limitada a 1000 Mb/s. El factor 0,45 representa eficiencia agregada simplificada; no modela completamente CSMA/CA, retransmisiones, clientes, enlaces multi-radio ni el controlador. Se compara con `clientes * demandaPorCliente` y el objetivo RSSI.

Intervienen AP previstos del proyecto, incluso de otras plantas. No se descubre el espectro ni se miden redes externas. La selección de canal debe revisarse por región, DFS y equipo. La tabla muestra SINR, capacidad y demanda de las primeras cien celdas; el JSON exportado incluye todas.

## Optimización acotada

Hasta 12 AP activos por planta, 64 posiciones candidatas dentro de salas y 100 puntos de evaluación. Busca una mejora local de cobertura y reparte canales de la lista elegida según solapamiento e intensidad. Se ejecuta en un trabajador con límite de 45 segundos, presenta la propuesta y actualiza posiciones/rutas al aplicarla. No garantiza un óptimo global ni configura hardware real.

## Mediciones y calibración

CSV de observaciones: `id,x,z,floor,rssi,apId,band,apX,apZ,apFloor,source,measuredAt`. El exportador usa plantas desde 1; la aplicación convierte al índice interno desde 0. Los datos se validan, se separan por banda y se comprueba la posición registrada del AP. Los puntos incompatibles quedan visibles como desactualizados y no se usan para calibrar.

La calibración ajusta un desfase del modelo con medidas comparables y presenta error antes/después. No identifica automáticamente todos los materiales ni corrige una escala errónea. Recalibrar después de cambiar arquitectura, antenas o condiciones de la instalación. El informe y el JSON conservan parámetros y resultados.
