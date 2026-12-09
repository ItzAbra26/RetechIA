# Contribuir a ReTech.IA

## Preparar el entorno

El escritorio se desarrolla en `desktop/`, con Node.js 24 LTS y npm. Desde esa carpeta ejecuta `npm ci` y `npm run desktop`. `npm run build` comprueba tipos y genera el renderer y el bundle del proceso principal. `npm run package` crea el portable en Windows.

El backend Java está en `src/` y utiliza JDK 21 y Maven. Su funcionamiento es independiente del escritorio. Consulta [su guía](docs/backend-java.md).

## Preparar un cambio

1. Describe el problema y la conducta esperada, indicando versión y sistema.
2. Trabaja en una rama propia y mantén el cambio centrado en ese problema.
3. Conserva la distinción entre diseño, dato introducido y observación real; documenta supuestos, fuentes y límites.
4. Actualiza el manual o el ejemplo si cambia la experiencia de uso.
5. Comprueba la compilación y las partes afectadas; explica qué has verificado y qué no se ha ejercitado.
6. Abre una pull request con un resumen concreto y capturas si cambia la interfaz.

Las suites existentes siguen disponibles en el repositorio. La ampliación 1.0 se entregó sin añadir ni ejecutar suites nuevas; sus comprobaciones se describen por separado. La compilación Windows de GitHub Actions no ejecuta esas suites.

## Datos que no deben entrar en Git

No subas `.env`, claves API, claves SSH, contraseñas, perfiles de conexión, copias de equipos, datos privados de una red ni documentos reales de clientes. Utiliza el ejemplo y datos ficticios. `node_modules`, compilaciones, capturas de trabajo y ejecutables generados quedan fuera de Git; los binarios de entrega se publican en Releases.

Las capturas públicas están seleccionadas en `docs/images/`. La evidencia publicable está en `desktop/verification/`, sin rutas locales de usuario.

## Estructura y documentación

[Índice de documentación](docs/README.md) · [Manual](desktop/MANUAL-1.0.md) · [Seguridad](SECURITY.md).
