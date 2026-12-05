# SPC-Star SOP de System Manager

Actualizado el 4 de diciembre de 2026. Referencia: SPC-Star 1.4.10.

## 1. Confirmar entorno y acceso

1. Abra el entorno previsto y confirme si es local, piloto/pruebas o producción antes de cambiar datos.
2. Entre con su propia cuenta y Shift real. Confirme System Manager junto a su usuario.
3. Compruebe la versión. Si entorno o versión no corresponden, deténgase antes de importar o mantener la base de datos.

System Manager incluye funciones de QA y además importaciones de configuración, administración de acceso System Manager, respaldo, borrado, restauración y archivo. Los permisos corresponden al nivel de acceso, no a un nombre de usuario concreto. Use el SOP de Operator para inspeccionar y el de QA para configuración de piezas/variables, usuarios, máquinas, reglas, informes, notas, correcciones y certificados. Este SOP cubre las responsabilidades adicionales.

No use cuentas ajenas ni conceda System Manager para evitar un error. Los ejemplos TRAIN de las imágenes son ficticios y no establecen requisitos de producción.

## 2. Preparar un cambio

1. Identifique el cambio solicitado, fuente aprobada y entorno afectado. No combine cambios sin relación.
2. Para mantenimiento o importaciones que afecten el trabajo, programe una pausa sin entradas/cambios simultáneos.
3. Cree y verifique un respaldo de base de datos antes de importar, archivar, actualizar, borrar o probar restauraciones.
4. Conserve aparte el libro aprobado de piezas/inspecciones y exportaciones necesarias de usuarios/máquinas. Una exportación Excel de configuración no es un respaldo completo.
5. Después del cambio compruebe pantallas y registros afectados. Un mensaje de éxito no demuestra que el libro fuente contenía requisitos correctos.

No invente límites, objetivos, muestras, frecuencias o plazos de conservación. Use documentación controlada vigente y requisitos operativos acordados.

## 3. Crear y conservar un respaldo

1. Abra Admin > Archive. En Database Backup introduzca su System Manager user y password.
2. Pulse Create Backup una vez y espere Backup created.
3. Lea nombre y ruta del servidor bajo Backup File.
4. Use Download backup file si necesita otra copia. Confirme que existe y no está vacía.
5. Conserve la copia en el lugar aprobado e identifique entorno/fecha. Confirme con IT el programa de respaldos y conservación fuera del servidor; este botón no programa respaldos automáticos.

El respaldo es un punto de restauración de datos, no sustituye archivos de aplicación, instrucciones de despliegue ni respaldo del almacén de sesiones del servidor. La existencia del archivo no prueba que pueda restaurarse; compruébelo mediante una prueba en el entorno de pruebas.

## 4. Importar piezas e inspecciones

1. Confirme el libro aprobado para el entorno/cambio. Conserve el libro anterior y respaldo de datos.
2. Abra Setup > Parts & Inspections.
3. Seleccione el .xlsx en Import parts and inspections workbook y pulse Import Parts & Inspections.
4. Lea confirmación o errores. Si se rechaza, corrija la fuente; no suponga que una importación parcial sea aceptable ni pulse repetidamente.
5. Cargue cada pieza/operación afectada. Compare límites exactos/ceros finales, objetivos vacíos, límites unilaterales, orden, Layout, Measurements / sample, Samples / section, fases, Frequency type, Frequency, First due y Unit con la fuente aprobada.
6. Verifique datos persistentes, materiales requeridos y Box/Tote/Serial en todas las fases necesarias. Confirme identidades de materiales.
7. Cargue un trabajo de prueba apropiado y compruebe presentación y un envío completo antes del uso operativo.
8. Mantenga el libro aprobado alineado con cambios autorizados en la aplicación. Export Parts & Inspections es referencia de configuración, no sustituye revisión documental ni respaldo completo.

Esta importación actualiza configuración; no carga una base de datos ni transfiere historia de pruebas locales a piloto. Si la actualización de IT ya importa el libro incluido, no lo importe otra vez manualmente.

## 5. Importar usuarios o máquinas solo cuando corresponda

1. Respalde los datos y use el libro aprobado para los registros previstos.
2. Usuarios: Setup > Users, Import user permissions workbook, Import Users. Se utiliza la hoja SPC-Star User Import.
3. Máquinas: Setup > Machines, seleccione el libro y pulse Import Machines. Se utiliza SPC-Star Machine Import.
4. Lea errores/cantidad importada y verifique registros en el editor normal.
5. En usuarios compruebe nombre, nivel, turno y grupos aprobados. Nombres coincidentes se actualizan y nombres nuevos se añaden. Una contraseña no vacía suministrada para una cuenta existente puede cambiarla; no incluya cambios de contraseña involuntarios.
6. En máquinas compruebe Machine ID, descripción, grupos, dispositivo y velocidad serial. Confirme que aparece en la inspección correspondiente.

No suponga que cualquier importación de usuarios conserva contraseñas como una combinación específicamente aprobada para piloto. Preserve contraseñas y cuentas exclusivas de piloto cuando ese sea el alcance acordado. No importe usuarios/máquinas solo porque se instala una nueva versión.

## 6. Mantener acceso System Manager

1. Abra Setup > Users y expanda el grupo de acceso correspondiente.
2. Seleccione la cuenta correcta o New User para una cuenta nueva autorizada. Verifique el nombre.
3. Seleccione Access level aprobado. System Manager se ofrece a System Manager, no a QA ordinario.
4. Configure Shift y grupos autorizados. Para una cuenta nueva establezca contraseña temporal mediante los campos normales; no comparta cuentas.
5. Pulse Save User, compruebe confirmación y recargue la cuenta para verificar su acceso.
6. Comunique acceso/contraseñas en privado. Reset Password actúa sobre la cuenta seleccionada; úselo solo cuando corresponda. No incluya contraseñas en notas, capturas, informes ni SOP.

Los grupos permitidos controlan las familias que un usuario puede inspeccionar. Nivel y grupos son ajustes distintos. Asigne solo acceso necesario. Delete User es mantenimiento intencional de cuentas, no herramienta para corregir inspecciones.

## 7. Revisar cambios y problemas operativos

1. En Admin > Change History configure Search, Changed by, Area, Part y fechas; pulse Show Changes.
2. Revise acción guardada, autor, fecha y antes/después disponibles. Las importaciones se resumen como acciones, no páginas de valores.
3. Export CSV genera una copia de los resultados seleccionados. La vista es de solo lectura: no deshace cambios ni registra ediciones sin guardar.
4. En Admin > Notes use Search, Posted by y Replied by. Pulse Reply, escriba y Send Response; verifique autor/fecha.
5. Investigue fallas en Ledger o Part Quality. Una nota/respuesta no sustituye el registro de falla, libera bloqueos ni aprueba producto.

## 8. Archivar historia antigua

Archivar escribe historia coincidente en un archivo y elimina esos registros de la base activa. No es solamente crear un respaldo. Use fecha y conservación aprobadas, no una fecha elegida solo para reducir registros visibles.

1. Detenga entradas simultáneas para el mantenimiento y cree un respaldo verificado.
2. En Admin > Archive introduzca la fecha pasada aprobada en Archive records before y pulse Preview Archive.
3. Revise cantidades y bloqueos activos. Se seleccionan registros anteriores a la fecha; no suponga que el archivo contenga trabajos cerrados completos. Resuelva el problema real mediante el procedimiento autorizado si bloqueos activos impiden archivar; no clasifique falsamente una falla para evitar el aviso.
4. Si fecha/cantidades son inesperadas, deténgase e investigue. Preview no elimina datos.
5. Con autorización, introduzca System Manager user/password, escriba ARCHIVE y pulse Create Archive.
6. Espere Archive created and live records were removed. Registre nombre/ruta y use Download archive file para conservar una copia.
7. Compruebe conservación y eliminación prevista de historia activa; mantenga el respaldo anterior. Esta pantalla no ofrece explorador ni reimportación de archivos históricos; coordine recuperación con IT.

El JSON histórico no es el respaldo .db utilizado por Restore Latest Backup. Ese botón no abre ni combina un archivo histórico.

## 9. Borrar historia solo para una tarea aprobada

Clear History Data elimina trabajos, mediciones, completados/fallas, notas/respuestas, bloqueos/liberaciones, historia de materiales, etiquetas y registros operativos asociados. Conserva usuarios, máquinas, piezas, planes, reglas y límites. No es limpieza rutinaria ni requisito de actualización.

1. Confirme entorno, autorización y datos a eliminar. Detenga entradas y conserve un respaldo verificado.
2. Abra Admin > Archive > Database Test / Restore > Clear History Data.
3. Introduzca System Manager user/password y escriba CLEAR HISTORY DATA.
4. Pulse Clear History Data solo cuando se pretenda la eliminación.
5. Compruebe éxito y nombre/ruta de cuarentena. Verifique eliminación de la historia prevista y conservación de configuración.

La cuarentena automática es precaución de recuperación, no sustituye respaldo. No borre para ocultar una falla, corregir una entrada ni repetir una instalación fallida.

## 10. Restaurar el respaldo más reciente con IT

Restore Latest Backup reemplaza la base actual con el .db más reciente de la carpeta configurada del servidor, según fecha de modificación del archivo. No permite elegir un archivo en el navegador y puede descartar todos los datos guardados después del respaldo.

1. Detenga entradas simultáneas. IT debe confirmar entorno, archivo más reciente y punto de restauración aprobado.
2. Preserve la base actual antes de reemplazarla. No pulse Create Backup inmediatamente antes sin considerar que ese archivo nuevo puede convertirse en el más reciente elegido para restaurar.
3. Abra Admin > Archive > Database Test / Restore > Restore Latest Backup.
4. Introduzca System Manager user/password, escriba RESTORE y pulse Restore Latest Backup solo con autorización.
5. Lea Latest backup restored y los campos Restored backup, Backup path, Quarantine file y Quarantine path. Confirme el archivo restaurado.
6. Recargue y compruebe usuarios/acceso, planes, trabajos conocidos, cantidades, registros recientes y fecha esperada de los datos antes de reanudar el trabajo.
7. Conserve respaldo restaurado y cuarentena de la base anterior. Ante archivo incorrecto o resultado incierto, detenga entradas y coordine recuperación con IT.

No hay combinación ni botón de deshacer. No copie ni sustituya una base activa manualmente mientras haya usuarios trabajando.

## 11. Actualizaciones, incidentes y relevo

Use el paquete y procedimiento establecido UPDATE-SPCSTAR.ps1. IT lo ejecuta como Administrator sobre la instalación existente. La letra del USB no es la unidad de instalación del servidor. No rediseñe el actualizador ni añada autenticación del libro o borrado de datos como sustituto de actualizar.

Después de la instalación compruebe salud/versión, actualización del navegador, trabajo existente, materiales, selección de operación/fase, muestras agrupadas, envío e historia. Verifique configuración acordada y conservación de cuentas/registros. Copiar un paquete al USB no demuestra instalación en piloto.

Informe entorno/versión, error exacto, hora, trabajo/pieza/operación/fase y archivo utilizado. Detenga acciones destructivas ante resultados inciertos y conserve respaldos, cuarentenas, archivos y resultados del instalador. No borre/restaure repetidamente. Pulse Sign Out al terminar; la siguiente persona debe usar su propia cuenta.
