# Comunicar un problema de seguridad

Si encuentras una vulnerabilidad, escribe al mantenedor en **abrahamamar26@gmail.com**. Incluye la versión, el sistema, el componente afectado, el impacto y pasos mínimos para reproducirla con datos ficticios. Evita publicar detalles sensibles o credenciales en un issue abierto.

## Datos y accesos

Las claves API, credenciales SSH/RDP, conversaciones cifradas y copias locales de configuración no forman parte del proyecto exportado. Los registros o documentos que el usuario decida incorporar pueden contener información propia y deben revisarse antes de compartirlos.

SSH verifica la huella del servidor. El escritorio RDP usa el control de Windows y sus avisos de autenticación. Las operaciones remotas necesitan acceso y permisos del destino; no se deben exponer servicios ni desactivar su verificación para reproducir un problema.

El mantenimiento y las plantillas deben revisarse sobre un entorno controlado y con una copia previa. Consulta los límites de [copias y recuperación](desktop/MANUAL-1.0.md) y el [registro de la entrega](desktop/VERIFICACION-1.0.0.md).
