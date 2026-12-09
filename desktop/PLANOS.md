# Planos y arquitectura · versión 1.0

La guía vigente es [MANUAL-1.0.md](MANUAL-1.0.md).

## Imágenes y PDF

**Nuevo diseño** admite PDF, PNG y JPEG. El PDF se procesa localmente con PDF.js: se selecciona una página y se rasteriza. Se conserva localmente el raster elegido, no el PDF original completo. Máximo seis planos, uno por planta; 2400 píxeles por lado, cuatro megapíxeles y 2 MB por raster, hasta 8 MB en conjunto. El archivo de origen se limita a 20 MB.

Se puede proporcionar escala y orientación y reutilizar los planos guardados con un modelo que acepte imágenes, por API o CLI. Se envían las imágenes seleccionadas, su referencia y los requisitos al proveedor. El modo local paramétrico no interpreta el dibujo. La IA devuelve geometría validada y supuestos; no hay garantía de reconocimiento exacto ni de lectura de cotas ilegibles.

## Edición y calibración

El editor soporta salas poligonales, patios, contornos de planta, alturas y muros con materiales/puertas/ventanas. Los contornos deben ser simples, sin cruces; hasta 256 vértices por anillo y ocho huecos. Se conservan los equipos y se rechazan cambios que los dejen fuera de sus salas. Se admiten hasta 4096 tramos derivados y 1024 definiciones de muro editadas.

La referencia se ajusta inicialmente conservando su proporción. Se puede guardar desplazamiento X/Z, ancho/fondo y giro alrededor de su esquina superior izquierda. Con **Medir**, dos puntos y una distancia real calibran la escala alrededor del primero; los puntos se conservan en píxeles de la imagen. Se comprueban límites y medidas antes de guardar.

## DXF e IFC

El lector local admite DXF ASCII e IFC STEP (IFC2x3/IFC4) hasta 30 MB; se ejecuta en un trabajador cancelable con límite de 90 segundos. Hasta 5000 entidades y 60000 vértices CAD/BIM en el proyecto.

DXF: LINE, POLYLINE/LWPOLYLINE, ARC, CIRCLE e INSERT 2D; conserva capas, unidades declaradas y elevación. Los arcos se aproximan mediante segmentos de hasta 5 grados. Planos OCS no horizontales, matrices de inserciones, texto/cotas, splines y sólidos no se convierten; se enumeran como omisiones; las clases que descarta el parser se cuentan también desde los registros de origen. Si no hay unidades declaradas, el usuario debe elegir metros por unidad antes de guardar. No se interpreta DWG.

IFC: web-ifc calcula la malla y aplica sus unidades. Se proyectan huellas de espacios, paredes, losas, puertas y ventanas, con nombre/clase/identificador, altura y elevación. Se limita la complejidad por elemento y el total a 250000 triángulos; los elementos no convertidos se indican. Las clases no importadas se cuentan. La huella no conserva todo el modelo paramétrico ni la totalidad de relaciones BIM.

Antes de guardar se filtran capa y elevación, se comprueban unidades y alineación y se valida que el dibujo quede dentro del edificio. Los contornos se pueden convertir en planta o sala; una huella de muro se aproxima por su eje y espesor conservando el dibujo original. Las puertas/ventanas IFC aparecen como huellas; se ajustan como aberturas del muro en el editor. No se atribuye una asociación automática que no se haya reconstruido.

## Conservación

El almacén local usa el SHA-256 de los bytes del raster. El archivo `.retech` incluye los rasters y sus referencias; al abrirlo se verifican y se incorporan a la biblioteca del destino. JSON sin imágenes conserva solo referencias. Los dibujos vectoriales, polígonos, muros y calibración forman parte del proyecto.
