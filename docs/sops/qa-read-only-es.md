# SPC-Star SOP de QA - Read Only

Actualizado el 4 de diciembre de 2026. Referencia: SPC-Star 1.4.10.

## 1. Entrar y confirmar el acceso

1. Abra la dirección del entorno correcto. No confunda piloto/pruebas con producción.
2. Introduzca su propio User y Password, seleccione su Shift real y pulse Sign in.
3. Confirme su nombre y QA - Read only en la parte superior. Data ofrece Ledger, Part Quality, Charts, Top Issues y Cert.

Este nivel permite consultar/exportar informes y crear certificados. No permite introducir inspecciones, corregir lecturas o lotes, mantener piezas/usuarios/máquinas/reglas, importar configuración, responder mediante Admin > Notes, consultar Change History ni usar mantenimiento de base de datos. Solicite a QA o a un System Manager que investigue registros incorrectos. No use otra cuenta.

Change password está en la pantalla inicial. Introduzca usuario, contraseña actual, nueva contraseña y confirmación; pulse Save password. Solicite un restablecimiento a QA si no puede entrar. La advertencia pequeña de Caps Lock indica que esa tecla está activada. Los nombres de controles se conservan como aparecen en el programa.

## 2. Seleccionar el alcance del informe

1. Abra Data y seleccione la pestaña necesaria.
2. Introduzca Part y, para un trabajo concreto, Job. Compruebe la sugerencia y los números seleccionados.
3. Configure Operation, Phase, Machine, Shift, Variable, From y To. Campos opcionales vacíos y opciones All incluyen todos los registros coincidentes.
4. Ejecute Review Job, Load Summary, Run Report o Run Top Issues, según la pestaña.
5. Compruebe el alcance y los resultados cargados. Tras cambiar filtros, vuelva a ejecutar la acción; el cambio de selección no prueba que el informe se actualizó.

Las selecciones comunes se conservan entre Ledger, Part Quality, Charts y Top Issues. Revise los filtros al cambiar de pestaña. Una consulta solo por pieza puede incluir varios trabajos, máquinas y fases. Antes de informar que faltan datos, descarte un filtro demasiado restrictivo.

## 3. Revisar un trabajo en Ledger

1. Seleccione Ledger, configure el alcance y pulse Review Job.
2. Para un trabajo seleccionado, revise Job Capability e Inspection / Job History. Confirme Operation y la Phase que aparece inmediatamente después.
3. Localice la inspección completada o fallida y pulse Details. Revise muestras/posiciones, contador, usuario, fecha y motivo de falla.
4. Distinga Front de Back, Upper de Lower y cada Sample/Place. No trate posiciones diferentes como una sola lectura.
5. Si el operador terminó la inspección, lea el motivo y la acción indicados. El final manual no significa que todas las lecturas estuvieran fuera de especificación; las lecturas parciales no son la causa de falla.
6. Para una corrección, entregue a QA trabajo, pieza, operación, fase, número de inspección, variable/muestra, valor guardado y corrección/motivo. Este nivel no tiene un control Save para editar esos registros.
7. Pulse Export XLSX para el alcance seleccionado. Abra y compruebe el archivo antes de compartirlo. Incluye las notas del alcance seleccionado.

Job Capability usa lecturas guardadas, incluidas fallas reales; no es autorización de liberación. Count cuenta lecturas, no piezas producidas. Límites ausentes/incompatibles, pocos datos o variación cero pueden dejar Cp/Cpk/Pp/Ppk vacíos. No cambie filtros para ocultar una falla.

## 4. Revisar Part Quality

1. Abra Part Quality, revise filtros y pulse Load Summary.
2. Lea Finalized Inspections, Passed, Failed y Pass Rate. Se refieren a inspecciones finalizadas, no a toda la producción ni a la cantidad de desperdicio.
3. Use Find variable y seleccione una fila, o el selector Variable de Variable Failures.
4. Revise trabajo, operación, fase, máquina, contador, usuario, lecturas, causa, acción y notas. Previous/Next muestra más fallas de esa variable.
5. Informe a QA avisos de lecturas/enlaces ausentes. Una variable no medida no equivale a aprobada; un final manual no identifica por sí solo una variable fallida.

Inspections Checked cuenta inspecciones que realmente revisaron la variable. Una inspección parcial fallida no cuenta las variables que no se midieron.

## 5. Revisar Charts y Top Issues

1. En Charts revise filtros, seleccione Chart y pulse Run Report. Limite Variable cuando necesite una sola característica.
2. Individuals y Run Chart muestran mediciones individuales, no el promedio de cada inspección. Moving Range muestra cambios entre lecturas consecutivas; Histogram muestra distribución; Control / Spec Limits muestra límites disponibles.
3. Sitúe el cursor sobre un punto para consultar valor y contexto. Lea la leyenda: normal, Watch y failed measurement. Un punto rojo identifica esa medición, no todas las lecturas de la inspección.
4. Confirme máquina, fase y posición antes de comparar resultados. Un informe combinado no equivale a un proceso de una sola máquina/fase.
5. En Top Issues configure filtros y cantidad de resultados; pulse Run Top Issues. Investigue eventos repetidos fuera de especificación o atributos rechazados mediante Ledger o Part Quality.

Avisos Watch aislados y errores de entrada corregidos mediante User Error no son fallas reales. Un informe no sustituye requisitos de inspección ni autoriza envíos.

## 6. Crear COA de Ethicon

1. Abra Data > Cert y seleccione Ethicon COA en Cert type.
2. Seleccione COA family: CE / QF-E112 o TP / QF-E113, según corresponda.
3. En Ethicon shipment workbook seleccione el archivo aprobado del envío; en Bihler shipment master seleccione el maestro correspondiente. No use un archivo antiguo de nombre parecido.
4. Pulse Preview COAs y revise grupos Ready y Blocked.
5. Compare Part / Wire, Job, cantidad de Shipment, PO / Date, In Process Data y Messages con el envío.
6. Para un grupo Blocked, lea el mensaje y solicite a QA o System Manager que resuelva la información faltante/incompatible. No sustituya trabajo, lote o medición para habilitar Generate.
7. Pulse Generate en el grupo Ready previsto. Espere confirmación y descarga.
8. Abra el libro descargado y compruebe formulario/familia, pieza, trabajo, lote de alambre, cantidad, orden de compra, fecha y resultados. Resuelva diferencias antes de utilizarlo.

Este nivel permite cargar archivos de certificados. Eso no autoriza importar ni cambiar configuración. Generar un archivo no libera producto ni sustituye las aprobaciones de la organización. Producto fallido o desechado no se vuelve aceptable por generar un certificado. No deduzca la selección de datos del certificado a partir de un informe general de Charts o Job Capability.

## 7. Crear certificados Weld Pin

1. En Data > Cert seleccione Weld Pin Cert.
2. Seleccione el Weld Pin request workbook aprobado y el Full-job Keyence CSV correspondiente.
3. Pulse Preview Weld Pin Cert.
4. Compare cada Box / Lot, Tote, Quantity, Keyence Set, Delta E y Message con los archivos de solicitud/medición.
5. Resuelva cajas Blocked con QA. No elimine una caja requerida solo para habilitar la generación.
6. Cuando las cajas seleccionadas estén Ready, pulse Generate Weld Pin Cert. Espere confirmación y descarga.
7. Abra el libro y compruebe solicitud/cliente, cajas, lotes, cantidades y resultados antes de utilizarlo.

Si un archivo se rechaza, lea el error y obtenga el archivo correcto. No modifique datos controlados o mediciones para forzar la aprobación de la vista previa.

## 8. Informar problemas y salir

Informe entorno/versión, trabajo, pieza, operación, fase, máquina, inspección, variable/muestra y mensaje exacto. Para certificados, incluya los nombres de los archivos utilizados. Nunca incluya contraseñas.

Espere que terminen cargas/generaciones. Sin confirmación, compruebe el resultado antes de repetir. Actualizar el navegador no demuestra que una descarga terminó.

Actualizar o reiniciar normalmente conserva una sesión válida. Si aparece Sign In Required, introduzca su propia contraseña y repita la acción interrumpida después de entrar; no se repite automáticamente. Pulse Sign Out al terminar o entregar el puesto.
