> Revisión histórica del backend del 25 de noviembre de 2026. Para el escritorio actual consulta [el manual 1.0](desktop/MANUAL-1.0.md).

# ReTech.IA — Contexto y documentación del proyecto

Documento de referencia para comprender el propósito, el funcionamiento y el estado actual de ReTech.IA antes de continuar su desarrollo.

- **Repositorio:** [ItzAbra26/RetechIA](https://github.com/ItzAbra26/RetechIA)
- **Fecha de revisión:** 25 de noviembre de 2026.
- **Rama revisada:** `main`.
- **Commit de referencia:** `339f2f98c669ca52bc6967301291ff7940013c4f`.
- **Alcance:** lectura del README, estructura del repositorio, configuración Maven, controladores, servicios, modelos de petición y respuesta, manejo de errores, pruebas unitarias y workflow de pruebas. No se ha ejecutado la aplicación ni sus pruebas durante esta revisión.

## 1. Qué es ReTech.IA

ReTech.IA es un MVP backend para planificar redes IPv4 y estimar la infraestructura de red de un edificio. Está inspirado en un proyecto ganador de hackathon y combina desarrollo de aplicaciones con conocimientos de sistemas y redes.

Su pregunta central es: **¿qué infraestructura necesita un edificio y cómo se puede distribuir su red entre los departamentos?**

El usuario proporciona una red base, departamentos y cantidades de equipos. Para la propuesta de edificio también indica el nombre del edificio y su número de plantas. La API devuelve subredes y una estimación inicial de puntos de red, switches y racks.

El resultado es una propuesta orientativa. El dimensionamiento actual utiliza pocas variables y no representa todavía un proyecto de ingeniería completo.

## 2. Qué existe hoy y qué forma parte de la visión futura

### Implementado

- API REST con entrada y salida JSON.
- Cálculo de subredes IPv4 de distinto tamaño según la necesidad de hosts de cada departamento.
- Asignación de bloques empezando por los departamentos con más hosts.
- Comprobación de que las subredes caben en la red base.
- Consulta de dirección de red, prefijo CIDR, capacidad de hosts, primer host, último host y broadcast.
- Estimación global de puntos de red y switches, y cálculo de racks a partir del número de plantas.
- Recomendaciones textuales predefinidas.
- Validación de campos de entrada y manejo centralizado de determinados errores.
- Pruebas unitarias del planificador de subredes y automatización de pruebas en GitHub Actions.

### Pendiente o previsto

El README plantea ampliar las validaciones, añadir pruebas de integración y documentar la API con OpenAPI. Como evolución posterior menciona importación de planos, visualización de topología, presupuestos e integración de IA.

**La versión revisada utiliza cálculos y reglas deterministas.** El nombre del proyecto expresa su dirección futura; el código actual no integra modelos de inteligencia artificial ni analiza planos.

En la estructura revisada tampoco hay frontend, base de datos, autenticación ni límites de uso. Las peticiones se procesan sin una capa de persistencia que guarde los proyectos generados.

## 3. Tecnologías

| Elemento | Uso en el proyecto |
| --- | --- |
| Java 21 | Lenguaje y versión objetivo de compilación |
| Spring Boot 3.3.5 | Configuración y ejecución del backend |
| Spring Web | Controladores REST y conversión JSON |
| Jakarta Bean Validation | Restricciones de los datos recibidos |
| Maven | Dependencias, compilación y ejecución de pruebas |
| Java records | Modelos de petición, respuesta y datos |
| JUnit 5 y AssertJ | Pruebas y aserciones |
| GitHub Actions | Ejecución automatizada de `mvn verify` |

El artefacto Maven es `com.retechia:retechia-api:0.1.0`. Estas versiones describen el commit revisado; no implican una comprobación de actualización o soporte de las dependencias.

## 4. Organización del código

```text
RetechIA/
├── pom.xml
├── README.md
├── assets/
│   └── banner.svg
├── .github/
│   ├── dependabot.yml
│   └── workflows/tests.yml
└── src/
    ├── main/java/com/retechia/api/
    │   ├── RetechIaApplication.java
    │   ├── network/
    │   │   ├── DepartmentRequirement.java
    │   │   ├── NetworkController.java
    │   │   ├── NetworkMath.java
    │   │   ├── SubnetAllocation.java
    │   │   ├── SubnetPlanRequest.java
    │   │   ├── SubnetPlanResponse.java
    │   │   └── SubnetPlannerService.java
    │   ├── planning/
    │   │   ├── BuildingPlanningService.java
    │   │   ├── BuildingProposalRequest.java
    │   │   ├── BuildingProposalResponse.java
    │   │   └── PlanningController.java
    │   └── common/
    │       ├── ApiError.java
    │       └── GlobalExceptionHandler.java
    └── test/java/com/retechia/api/network/
        └── SubnetPlannerServiceTest.java
```

### Responsabilidades

- **`network`:** cálculos IPv4 y planificación de subredes por departamento.
- **`planning`:** propuesta de infraestructura del edificio; reutiliza el planificador de subredes.
- **`common`:** formato de error y tratamiento centralizado de excepciones.
- **Controladores:** reciben las peticiones HTTP y activan la validación mediante `@Valid`.
- **Servicios:** ejecutan las reglas de negocio.
- **Records:** describen los datos que entran y salen de la API.

El flujo habitual es:

```text
Cliente HTTP → Controlador → Validación → Servicio → Respuesta JSON
                                              ↓
                              Manejo de los errores contemplados
```

## 5. Endpoint de planificación de subredes

```http
POST /api/network/subnets
Content-Type: application/json
```

### Entrada

```json
{
  "baseNetwork": "192.168.10.0/24",
  "departments": [
    { "name": "Administración", "hosts": 28 },
    { "name": "Urgencias", "hosts": 52 },
    { "name": "Servidores", "hosts": 12 }
  ]
}
```

| Campo | Significado | Restricción declarada |
| --- | --- | --- |
| `baseNetwork` | IPv4 y prefijo CIDR de partida | Texto no vacío; el servicio analiza su formato y rango |
| `departments` | Departamentos que necesitan una subred | Lista no nula y no vacía, con validación de sus objetos |
| `departments[].name` | Nombre del departamento | Texto no vacío |
| `departments[].hosts` | Número de hosts necesarios | Entero mayor o igual que 1 |

### Funcionamiento

1. Se interpreta la red base y se obtiene su dirección de red mediante la máscara CIDR.
2. Los departamentos se ordenan de mayor a menor número de hosts.
3. Para cada departamento se busca el menor bloque de potencia de dos que pueda contener sus hosts más las direcciones de red y broadcast.
4. Se asigna el siguiente bloque disponible.
5. Si su broadcast supera el final de la red base, se rechaza la petición.
6. Se devuelve el conjunto de asignaciones.

Este mecanismo corresponde a una asignación VLSM: las subredes pueden tener máscaras diferentes según su tamaño. La red base se normaliza internamente mediante la máscara; la respuesta conserva el texto original de `baseNetwork`.

### Resultado del ejemplo

| Departamento | Subred | Primer host | Último host | Broadcast | Hosts utilizables |
| --- | --- | --- | --- | --- | --- |
| Urgencias | `192.168.10.0/26` | `192.168.10.1` | `192.168.10.62` | `192.168.10.63` | 62 |
| Administración | `192.168.10.64/27` | `192.168.10.65` | `192.168.10.94` | `192.168.10.95` | 30 |
| Servidores | `192.168.10.96/28` | `192.168.10.97` | `192.168.10.110` | `192.168.10.111` | 14 |

La respuesta contiene `baseNetwork` y una lista `subnets`. Cada elemento tiene estos campos:

```json
{
  "department": "Urgencias",
  "networkAddress": "192.168.10.0",
  "cidr": 26,
  "usableHosts": 62,
  "firstUsableIp": "192.168.10.1",
  "lastUsableIp": "192.168.10.62",
  "broadcastAddress": "192.168.10.63"
}
```

Los resultados mostrados se derivan del código y del ejemplo del README; no son una captura de una petición ejecutada durante esta revisión.

## 6. Endpoint de propuesta de edificio

```http
POST /api/planning/building-proposal
Content-Type: application/json
```

### Entrada

```json
{
  "buildingName": "Centro de demostración",
  "floors": 2,
  "baseNetwork": "192.168.10.0/24",
  "departments": [
    { "name": "Administración", "hosts": 28 },
    { "name": "Urgencias", "hosts": 52 },
    { "name": "Servidores", "hosts": 12 }
  ]
}
```

Además de los datos del endpoint anterior, exige un `buildingName` no vacío y un número de plantas `floors` mayor o igual que 1.

### Reglas actuales

```text
totalHosts = suma de los hosts de todos los departamentos
estimatedNetworkPoints = redondeo hacia arriba de totalHosts × 1,25
recommendedSwitches = máximo entre 1 y el redondeo hacia arriba de estimatedNetworkPoints ÷ 24
recommendedRacks = máximo entre 1 y floors
```

Para el ejemplo:

- Hosts solicitados: `28 + 52 + 12 = 92`.
- Puntos de red: `92 × 1,25 = 115`.
- Switches: redondeo hacia arriba de `115 / 24`, es decir, **5**.
- Racks: **2**, uno por planta.

El servicio llama a `SubnetPlannerService` para incluir las mismas subredes calculadas por el primer endpoint.

**El margen del 25 % solo se aplica a los puntos de red.** Las subredes se dimensionan con los hosts originales; su capacidad adicional depende del tamaño del bloque asignado.

Los switches se calculan sobre el total del edificio. Aunque los racks dependen del número de plantas, no existe todavía una distribución detallada de departamentos, tomas o switches por planta.

### Salida

| Campo | Contenido |
| --- | --- |
| `buildingName` | Nombre del edificio |
| `floors` | Número de plantas |
| `recommendedRacks` | Racks recomendados |
| `recommendedSwitches` | Switches recomendados |
| `estimatedNetworkPoints` | Puntos de red estimados |
| `recommendations` | Lista de recomendaciones textuales fijas |
| `subnetPlan` | Subredes asignadas a los departamentos |

Las recomendaciones actuales tratan sobre segmentación por departamentos, VLAN para servidores, racks por planta, documentación del cableado y una futura versión de mantenimiento. Son textos predefinidos y no proceden de una evaluación mediante IA. Recomendar una VLAN no implica que el sistema ya genere su configuración.

## 7. Cálculos IPv4

`NetworkMath` concentra las operaciones de bajo nivel:

- `ipToLong`: convierte una dirección IPv4 en un valor numérico y comprueba sus cuatro octetos y sus rangos.
- `longToIp`: convierte el valor numérico a notación IPv4.
- `maskFromCidr`: genera la máscara y admite prefijos entre 0 y 32.
- `blockSizeFromCidr`: obtiene el número de direcciones del bloque mediante `2^(32 − CIDR)`.
- `cidrForHosts`: determina el prefijo necesario para los hosts solicitados, reservando dos direcciones.

El cálculo de capacidad usa `long` para evitar el desbordamiento que podría provocar sumar dos a un número de hosts cercano al máximo de un `int`. El planificador aplica el modelo convencional con dirección de red y broadcast; no incluye un tratamiento específico de enlaces punto a punto con `/31`.

## 8. Validación y errores

`GlobalExceptionHandler` contempla dos familias de errores:

| Error | Respuesta |
| --- | --- |
| `IllegalArgumentException` | HTTP 400 con el mensaje de la excepción |
| `MethodArgumentNotValidException` | HTTP 400 con el primer error de campo encontrado |

El modelo `ApiError` contiene `timestamp`, `status`, `error` y `message`.

Por ejemplo, si una red no tiene espacio suficiente, el servicio produce un mensaje con el departamento que no cabe. La validación declarativa también exige nombres no vacíos, hosts positivos, una lista de departamentos no vacía y, en las propuestas de edificio, al menos una planta.

Esto describe los casos tratados explícitamente. No se ha comprobado de extremo a extremo el comportamiento de todos los tipos de JSON incorrecto o de todas las combinaciones de entradas.

## 9. Pruebas y automatización

El archivo `SubnetPlannerServiceTest` contiene cuatro pruebas:

1. Los números de hosts muy grandes no desbordan el cálculo ni provocan bucles indefinidos; una petición demasiado grande para la red se rechaza.
2. Los números de hosts cero o negativos se rechazan en el cálculo de dominio.
3. Las subredes se ordenan empezando por el departamento mayor y se comprueba parte de la primera asignación.
4. Se rechaza una planificación cuyas subredes no caben en la red base.

La primera prueba tiene un límite de ejecución de dos segundos.

El workflow `.github/workflows/tests.yml` se activa con pushes y pull requests a `main`, y también manualmente. Prepara Java 21 con Temurin en Ubuntu y ejecuta:

```bash
mvn --batch-mode --no-transfer-progress verify
```

En el árbol revisado no aparecen pruebas específicas de `BuildingPlanningService` ni pruebas de integración HTTP. La existencia del workflow no confirma por sí sola que su última ejecución haya pasado; no se ha consultado ese resultado en esta revisión.

## 10. Cómo ponerlo en marcha

El README indica JDK 21 o superior y Maven 3.9 como requisitos.

Desde una carpeta en la que se quiera descargar el repositorio:

```bash
git clone https://github.com/ItzAbra26/RetechIA.git
cd RetechIA
mvn test
mvn spring-boot:run
```

La dirección local indicada es `http://localhost:8080`. Los endpoints se pueden probar con Postman, Insomnia u otro cliente HTTP, enviando las peticiones JSON de este documento.

**Situación local al crear este documento:** la carpeta `<carpeta-del-proyecto>` estaba vacía y no contenía un clon Git. La revisión se realizó leyendo el repositorio mediante la conexión de GitHub. Este documento no descarga el código ni deja la aplicación instalada. Los comandos Maven deben ejecutarse dentro del repositorio descargado, donde está `pom.xml`.

## 11. Límites actuales del modelo

- La estimación de infraestructura depende de hosts y plantas; no incorpora distancias de cableado, superficies, ubicación de salas, uplinks, redundancia, PoE o capacidad de tráfico.
- Los switches se suponen de 24 puertos, sin selección de modelos o precios.
- Los racks se proponen por planta, sin dimensionamiento de unidades de rack ni equipamiento detallado.
- No se guardan proyectos ni propuestas entre peticiones.
- No existe todavía una interfaz visual para introducir datos o representar la red.
- No hay autenticación ni límites de uso implementados en el MVP revisado.
- No se ha realizado una auditoría completa de seguridad, rendimiento o corrección con esta lectura.

Estas limitaciones ayudan a interpretar el alcance de los resultados y a decidir qué información adicional necesitarán las siguientes versiones.

## 12. Próximos pasos

### Declarados en el README

1. Ampliar validaciones.
2. Añadir pruebas de integración.
3. Documentar la API con OpenAPI.
4. Evolucionar hacia importación de planos, visualización de topología, presupuestos e integración de IA.

### Propuesta para organizar el trabajo futuro

Esta secuencia es una sugerencia derivada de la revisión, no un compromiso ya definido en el repositorio:

1. **Consolidar el backend:** completar la validación de entradas y probar también la propuesta de edificios y los errores HTTP. Revisar límites numéricos en la suma de hosts y la estimación de puntos.
2. **Precisar el modelo de edificio:** asociar departamentos a plantas y definir cómo se reparten tomas, switches y racks.
3. **Facilitar el uso:** documentar ejemplos completos de la API y desarrollar una interfaz para introducir requisitos y consultar propuestas.
4. **Añadir persistencia si el producto la necesita:** guardar proyectos, edificios y versiones de las propuestas.
5. **Ampliar la planificación:** definir presupuestos, topología y requisitos de importación de planos.
6. **Concretar la función de la IA:** decidir qué tareas realizará y cómo se comprobarán sus resultados frente a las reglas de red.

## 13. Archivos de referencia

- [README y visión del producto](https://github.com/ItzAbra26/RetechIA/blob/339f2f98c669ca52bc6967301291ff7940013c4f/README.md)
- [Configuración Maven](https://github.com/ItzAbra26/RetechIA/blob/339f2f98c669ca52bc6967301291ff7940013c4f/pom.xml)
- [Planificador de subredes](https://github.com/ItzAbra26/RetechIA/blob/339f2f98c669ca52bc6967301291ff7940013c4f/src/main/java/com/retechia/api/network/SubnetPlannerService.java)
- [Operaciones IPv4](https://github.com/ItzAbra26/RetechIA/blob/339f2f98c669ca52bc6967301291ff7940013c4f/src/main/java/com/retechia/api/network/NetworkMath.java)
- [Propuesta de infraestructura](https://github.com/ItzAbra26/RetechIA/blob/339f2f98c669ca52bc6967301291ff7940013c4f/src/main/java/com/retechia/api/planning/BuildingPlanningService.java)
- [Pruebas unitarias](https://github.com/ItzAbra26/RetechIA/blob/339f2f98c669ca52bc6967301291ff7940013c4f/src/test/java/com/retechia/api/network/SubnetPlannerServiceTest.java)
- [Workflow de pruebas](https://github.com/ItzAbra26/RetechIA/blob/339f2f98c669ca52bc6967301291ff7940013c4f/.github/workflows/tests.yml)

Los enlaces de esta sección apuntan al commit revisado para que la documentación se pueda contrastar aunque la rama `main` cambie. Conviene actualizar este documento cuando cambien las reglas, los endpoints o el alcance del proyecto.

## 14. Evolución posterior: aplicación de escritorio

Después de esta revisión se descargó el repositorio original a esta carpeta y se inició la aplicación de escritorio en `desktop/`. La descripción anterior documenta el backend Java en el commit de referencia, no todo el alcance de esta nueva versión.

El nuevo escritorio utiliza Electron, React, TypeScript y Three.js/React Three Fiber. Añade conexión de IA propia por usuario, un asistente de requisitos, distribución de espacios, un visor 3D por capas, inventario, VLAN, guardado de proyectos y exportación de la documentación de instalación. El backend Java se conserva y no es necesario ejecutarlo para usar el escritorio.

La documentación de uso, arquitectura y pruebas de esta evolución se encuentra en [desktop/README.md](desktop/README.md). El proveedor y la clave de IA se configuran en la aplicación; no deben escribirse en este documento ni en archivos del repositorio.

## 15. Importación de planos en el escritorio 0.3.0

La versión 0.3.0 añade planos PDF, PNG y JPG como referencia visual para un modelo de IA con visión. Permite previsualizar, elegir páginas y plantas y añadir referencias de escala. Los PDF se rasterizan localmente; se envían únicamente las imágenes seleccionadas cuando el usuario genera el diseño. Los proyectos conservan el modelo 3D y los metadatos de los planos, sin incluir los originales.

Consulta [la guía de planos](desktop/PLANOS.md) y [la verificación 0.3.0](desktop/VERIFICACION-0.3.0.md). La interpretación es conceptual y usa habitaciones rectangulares: requiere comprobar cotas y distribución con el plano real.

## 16. Estudio de planificación 0.4.0

El escritorio incorpora un editor 2D vinculado al modelo 3D, con edición de salas y posiciones, cuadrícula, medidas, rutas manuales y deshacer/rehacer. La biblioteca conserva proyectos, revisiones y los rasters seleccionados de los planos dentro del perfil local. Los JSON portables incluyen referencias a esos activos, no sus bytes; conserva los originales al mover el proyecto a otro equipo.

La revisión técnica comprueba conectividad, IP, puertos, PoE, racks y longitudes sobre un perfil editable. Materiales y presupuesto se derivan del diseño, con precios manuales y partidas pendientes visibles. El informe PDF contiene planos vectoriales, requisitos, hallazgos, red, materiales e inventario.

El nuevo módulo Wi-Fi ofrece una predicción preliminar por planta, importación de mediciones CSV y calibración con una partición reservada para contraste. [RF_MODEL.md](desktop/RF_MODEL.md) documenta la fórmula, unidades, procedencia y límites: no modela interferencias, capacidad ni rendimiento, y los casos controlados no sustituyen mediciones de campo.

El objetivo de excelencia solicitado por el usuario sigue recogido en [ROADMAP_CALIDAD.md](desktop/ROADMAP_CALIDAD.md). Estas funciones y sus pruebas no demuestran que sea la mejor herramienta mundial; faltan validación de campo, flujos CAD/BIM y una comparación reproducible con aplicaciones profesionales.
