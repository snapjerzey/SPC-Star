# SPC-Star SOP de QA

Actualizado el 4 de diciembre de 2026.

## 1. Entrar y navegar

Entre con su usuario/contraseña y turno real. Compruebe el usuario mostrado. Change password está en la pantalla inicial; complete contraseñas actual/nueva y confirmación, luego Save password.

Inspect es la pantalla de producción. Setup ofrece Parts & Inspections, Users, Machines y Rules según permisos. Data ofrece Ledger, Part Quality, Charts y Top Issues. Use el SOP del operador para inspeccionar y el del técnico para resolver problemas. No tome credenciales prestadas. Los nombres de controles se conservan como aparecen en el programa.

QA puede exportar información. La importación de datos y configuración no está disponible para QA.

Admin ofrece Notes y Change History para QA.

QA - Read only: Puede consultar y exportar Data y crear certificados en Data > Cert. No puede introducir inspecciones, cambiar registros guardados, mantener configuración, importar datos o configuración ni responder en Admin > Notes. Los pasos de configuración, corrección y aprobación siguientes requieren acceso QA regular.

## 2. Revisar con el operador

Confirme Job Number, Machine, Part Number, Operation e Inspection Phase; pulse Load Inspection. Un trabajo existente conserva su pieza asignada. Cambiar Operation borra la fase; seleccione una fase aplicable. Complete la inspección inicial antes de avanzar. No use otra operación/fase para evitar un bloqueo.

Compruebe confirmaciones de Save Job Data y Save Material Lot. Registre lotes iniciales con Material issue at job start y reemplazos con Material change. Datos y lotes permanecen entre fases/sesiones hasta cambiarlos y guardarlos. Distinga filas por nombre además del número, especialmente lotes internos/de proveedor. Revise Current lot después.

Machine Counter controla los mensajes por cantidad. Introduzca Box # o Tote # completo como número entero en cada inspección aplicable; no se conserva de la anterior. Siga orden y posiciones de muestra. La precisión de LSL/USL determina decimales esperados; el avance espera un segundo para más dígitos. Tab/Enter termina la entrada. Los indicadores deben transmitir el valor completo sin prefijo añadido.

En agujas perforadas, Serial Number / Box Number es el primer elemento de registro después de Machine Counter y se introduce en cada inspección. NM Job # para Taperpoint y Polisher Job # para Cutting Edge se guardan una vez en Job Data y permanecen hasta cambiarlos. No hay una entrada Driller Job separada. Hole Dia. comienza vacío para recibir la lectura del dispositivo.

El operador puede corregir Machine Counter en avisos de sus propias inspecciones completadas/fallidas en Inspect Job History mediante Edit Machine Count, conteo correcto, motivo y Save Count. Se registra la corrección y se actualiza el vencimiento; no cambian mediciones ni resultado. QA conserva su acceso autorizado para editar historial.

Use el contador real de la máquina; puede comenzar en cualquier número y no debe retroceder. Setup y Startup requeridos establecen la corrida actual después de cambiar herramental. Los controles se acumulan desde ese inicio: con inicio en 100, los de 2,000 vencen en 2,100; en 4,100 se incluyen los de 2,000 y 4,000; en 8,100 los de 2,000, 4,000 y 8,000. Use las frecuencias configuradas para la pieza. El intervalo siguiente de cada elemento medido usa el conteo real guardado; los no medidos mantienen su vencimiento. Setup, Startup y Coil Change pueden realizarse sin esperar a que venza In Process.

Los atributos usan Accept/Reject en cada campo Result, por separado para cada sección configurada, sin reducir la muestra física. Removal calculado usa Raw menos Polished correspondientes. Hole Diameter por pasador guarda su diámetro según bloque asignado. Nunca cambie un requisito para aceptar una lectura incorrecta.

Al inspeccionar, complete los campos, pulse Submit Inspection y compruebe confirmación y Job History. La numeración continúa por trabajo, operación y fase entre sesiones. Lecturas en pantalla o solicitudes pendientes no prueban envío.

## 3. Corregir User Error o terminar una falla

1. Lea el mensaje y confirme medición o atributo fallido.
2. El operador libera su propio error seleccionando User Error y pulsando Clear Lock. Se usa su sesión; no necesita otra contraseña ni acceso Line Tech. Line Tech o QA puede ayudar con el error de otro usuario usando credenciales autorizadas. Corrija inmediatamente y continúe la misma inspección. No requiere causa/acción ni cuenta como falla o liberación separada.
3. Para falla real, el Line Tech selecciona Machine, Tooling o Material, completa Cause details y Action taken y aprueba con sus credenciales antes de End Failed Inspection. QA también puede aprobar. Un operador solo puede hacerlo con acceso Line Tech aprobado por su supervisor y asignado a su cuenta. No permiten Clear Lock.
4. Compruebe registro rojo, lecturas/motivo conservados e inspección vacía del mismo trabajo/operación/fase.

End Inspection abre el formulario sin bloqueo activo; no cancela borradores. El registro indica que el operador terminó la inspección y el motivo indicado; las lecturas parciales no se presentan como causa de falla. Siga el procedimiento separado de producto no conforme; el programa no autoriza liberar producto. Refresh Lock Status consulta al servidor; Reset Unlock Form borra el formulario, no el bloqueo. Investigue cualquier rechazo.

Una inspección fallida queda pendiente para repetir inmediatamente al resolver el problema. Use el Machine Counter actual aunque no cambió; no espere el próximo conteo. Una repetición aprobada restablece el calendario normal. Los elementos ajenos a la falla mantienen sus propias frecuencias.

En el formulario de final manual el botón se llama End Inspection as Failed; con bloqueo activo se llama End Failed Inspection. Use el botón que aparece en ese formulario.

## 4. Mantener Parts & Inspections

1. Abra Setup > Parts & Inspections. Seleccione la pieza existente en Edit Existing Part y Load Part antes de editar.
2. Revise Part number, Part description, Product group y Operation. Mantenga Blank Code/Hole Size cuando correspondan. Productos terminados, blancos y materiales requieren sus descripciones correctas.
3. Use Job Data Fields para información persistente requerida. Mantenga nombres, requisitos e instrucciones del operador para esa pieza.
4. En Materials, mantenga etiqueta, número, descripción y Required por entrada. Separe materiales e identidades de lote; no combine números distintos en una fila.
5. En Inspection Items mantenga nombre, tipo, Requirement / context, método/herramienta y unidad. En Sampling seleccione Standard, Front / Back o Upper / Lower y Measurements / sample. Configure Samples / section, frecuencia y orden por fase requerida. Compare cantidades físicas y lecturas totales con la fuente.
6. Copie LSL/USL de la hoja aprobada vigente y requisitos confirmados, con ceros finales. Deje vacíos targets o límites ausentes. No calcule puntos medios. La configuración de variables no ofrece LCL/UCL ni selector de regla individual; la regla global se mantiene en Setup > Rules.
7. Pulse Save Part Inspection, lea confirmación, recargue y verifique la pantalla del operador. Confirme identificadores en cada fase que los requiera.

Verifique cambios contra la fuente vigente aprobada, no una exportación o respaldo antiguo. Export Parts & Inspections genera una copia; QA no importa configuración.

Un mínimo pasa a partir de LSL inclusive; un máximo hasta USL inclusive; ambos extremos de un rango pasan. Mantenga precisión en los límites sin trucos adicionales. Clear reinicia el formulario sin guardar.

Siga hojas y decisiones operativas confirmadas para fases. Test Polish es una operación separada. Lados/posiciones requieren lecturas propias. Una selección por lote no reduce la muestra física del atributo.

### 4.1 Configurar muestras y requisitos por fase

1. Seleccione Standard para un elemento sin secciones, Front / Back para esos lados, o Upper / Lower para esas secciones. Mantenga junta una variable de la fuente; no la duplique solo para nombrar secciones.
2. Measurements / sample es la cantidad de lecturas en distintos lugares de cada pieza. Esos lugares no son piezas físicas adicionales. Para atributos permanece en uno y se registra Result por sección aplicable.
3. En cada fase requerida marque Use e introduzca Samples / section. Es la cantidad de cada sección, no un valor que se duplica otra vez. Compare cantidades por sección, piezas totales y lecturas/resultados de Sampling summary con la fuente aprobada. Si hay varios lugares en una pieza, compruebe su agrupación dentro de esa muestra en Inspect.
4. Configure Frequency type, Frequency, First due y Unit según esa fase. Eventos como Tool change o Start of job no son intervalos por cantidad. No copie la frecuencia In Process a todas las fases.
5. Use Order o Move variable up/down para el orden requerido. Verifique Box/Tote/Serial en cada fase aplicable y posición requerida. Son enteros por inspección, no datos persistentes del trabajo previo.
6. Las instrucciones deben describir la comprobación física. No repita cantidades/frecuencias en Requirement / context cuando ya aparecen por fase. Conserve métodos e instrucciones exigidos por la fuente.
7. Pulse Save Part Inspection una vez para la configuración prevista y lea el resultado. El guardado es completo o ninguno; ante error corrija lo indicado y recargue para comprobar lo almacenado. Una pantalla sin guardar no demuestra el plan vigente.


## 5. Mantener Users y Machines

En Users, expanda el grupo del nivel de acceso y seleccione una cuenta, o New User. Introduzca usuario, nivel disponible, turno y grupos permitidos. Save User y verifique. Asigne solamente niveles ofrecidos a su cuenta. Reset Password afecta al usuario seleccionado; comuníquelo solo a esa persona. Delete User es mantenimiento intencional, no corrección de historia. No cree cuentas compartidas ni conceda acceso ajeno al trabajo/capacitación. Export Users genera referencia; importar masivamente no es función de QA.

Asigne acceso Line Tech a un operador solamente con aprobación de su supervisor. Use su cuenta personal; no comparta un usuario Line Tech para aprobar fallas.

En Machines, seleccione registro o New Machine. Revise Machine ID, Description y Allowed product groups. Sin restricciones de grupo permite todos. Save Machine y compruebe la lista del operador. Seleccione Keyboard input o Serial text gauge según equipo y la velocidad serial indicada por el dispositivo. Export Machines genera referencia. Delete elimina una máquina, no el historial del trabajo.

## 6. Seleccionar regla de deriva

En Setup > Rules seleccione Global default rule set y Save Global Rule. La configuración actual usa esta regla global en todas las variables. Revise Details antes de elegir. Un cambio global puede afectar muchas piezas; la configuración de variables no ofrece otro selector de regla.

Spec Limit Only evalúa especificaciones sin patrones de deriva. No Automatic Rule desactiva controles automáticos de variables medidas y no debe seleccionarse sin revisión; atributos rechazados todavía bloquean. Otras familias usan sus patrones/requisitos mostrados. No invente límites de control para una regla.

## 7. Configurar Custom Rule

Pulse Configure en Custom Rule. Defina nombre y controles, revise resumen y pulse Save Custom Protocol:

1. Enable custom Watch rules activa avisos. Desactivarlo no elimina la evaluación individual fuera de especificación de un elemento con Custom Rule.
2. Directional Drift usa muestras individuales guardadas. Seleccione cantidad consecutiva y dirección superior, inferior o ambas. Cada lado y lugar de medición tiene su propia secuencia. Elija si muestras iguales o inversión reinician el conteo.
3. Near Specification Limits revisa muestras individuales en zona de aviso. Use porcentaje del rango LSL-USL o distancia exacta dentro del límite. Una especificación unilateral necesita distancia exacta, no porcentaje de un rango inexistente.
4. Repeated Near-Limit Samples define cuántas de las últimas muestras guardadas están en zona. Superior/inferior cuentan por separado.
5. Show Watch when usa Any o All condiciones activas. Con All se evalúa la combinación al guardar cada muestra.
6. Normal samples before OK define recuperación. Las muestras deben acercarse al nominal y todas las condiciones deben despejarse; un nuevo aviso reinicia recuperación.
7. Añada notas y confirme que el elemento usa Custom Rule o hereda una regla global Custom.

Cada lado, husillo y lugar de medición tiene su propia secuencia de muestras guardadas. La recuperación continúa entre inspecciones sin cambiar la cantidad de muestras requerida. WATCH es amarillo y orientativo; valores individuales fuera de límites bloquean con Custom Rule. Recupera OK según configuración. Las mediciones con aviso aparecen amarillas en Ledger/export; no se añade evento WATCH separado a Job History.

## 8. Data > Ledger y correcciones

Ledger, Part Quality, Charts y Top Issues usan los mismos filtros: Part, Job, Operation, Phase, Machine, Shift, Variable, From y To. La selección se conserva entre estas pestañas. Los campos opcionales vacíos y las opciones All incluyen todos los valores coincidentes. Ejecute la vista seleccionada después de cambiar filtros; Export XLSX usa la selección de Ledger.

1. Abra Data > Ledger. Introduzca pieza, trabajo o ambos. Las sugerencias relacionan registros coincidentes.
2. Filtre Operation, Phase, Shift y fechas; pulse Review Job. All shifts incluye todos los turnos. Shift filtra el historial, los resúmenes de capacidad y Export XLSX. Solo pieza incluye sus trabajos; trabajo seleccionado muestra Job Capability e Inspection / Job History.
3. Abra Details para lecturas y contexto, no solo Machine Counter. Revise usuario, hora, operación, fase y muestras.
4. En fallas rojas revise valor/atributo, violación, categoría, Cause details original y Action taken. User Error y WATCH aislado no son fallas reales.
5. Use edición autorizada para lecturas/Machine Counter, o Edit Lot para material. Verifique cambio. No cree otra inspección ni enlaces supuestos para reparar datos viejos.
6. Export XLSX usa la revisión seleccionada. Compruebe filtros; Job Notes incluye notas dentro del trabajo/fechas seleccionados, también de otras fases.

La numeración continúa por trabajo, pieza, operación y fase. Solo cuentan envíos completados y fallas terminadas explícitamente. Lecturas sin envío no generan completados. Una falla parcial contiene solo lecturas tomadas. Escale enlaces ausentes; no reconstruya por hora.

### 8.1 Corregir lectura, contador o lote guardado

1. Cargue el trabajo exacto y abra Details. Confirme usuario/fecha, operación, fase, variable y muestra/posición antes de editar.
2. Cambie solo el valor o campo de fase disponible de la fila prevista y pulse Save en esa fila. Introduzca el motivo real cuando se solicite. Espere Inspection entry updated y compruebe la lectura recargada. No transforme una falla real en supuesto error de entrada.
3. Para Machine Counter de una inspección completada en Ledger Details, corrija el contador, pulse su Save e indique el motivo. Verifique Machine Counter updated. Para avisos fallidos o desde Inspect > Job History, use Edit Machine Count, Correct Machine Count, Reason for correction y Save Count.
4. Para un lote, encuentre su registro de materiales y pulse Edit Lot. Siga los campos de corrección, indique motivo y verifique lote/historia guardados. No cambie la identidad del material ni cree otra entrega para ocultar un registro incorrecto.
5. Si se rechaza o falta un registro/enlace, lea el error y escale. No invente completados ni cambie registros ajenos; no guarde repetidamente sin revisar el estado actual.


## 9. Data > Part Quality

Introduzca Part y opcional Job, Operation, Phase, Machine, Shift y fechas; Load Summary. Revise totales finalizados y variables en orden. Find variable filtra tabla.

Seleccione fila o Variable para sus fallas. Revise fase, lecturas, violación, categoría, detalles, acción, notas, trabajo, máquina, contador y operador. Previous/Next muestra más fallas de esa variable, no todas las del sistema.

El porcentaje de aprobación de pieza usa inspecciones finalizadas aprobadas dividido entre finalizadas, no desperdicio. Las variables cuentan inspecciones que realmente las revisaron, no campos ni toda la producción. Variables no alcanzadas en falla parcial no cuentan inspeccionadas. Avisos de datos faltantes requieren investigar, no inventar lecturas o motivos.

## 10. Charts y Job Capability

En Data > Charts elija pieza/trabajo y filtros disponibles de operación, máquina, variable, fase y fechas. Seleccione gráfico y Run Report. Revise fase específica frente a All phases. Variables siguen orden configurado.

Individuals y Run Chart muestran lecturas ordenadas. Moving Range muestra cambios adyacentes; Histogram distribución; Control / Spec Limits límites. La leyenda indica normal, WATCH amarillo y medición fallida roja. Un punto rojo no significa falla de todas las lecturas.

Job Capability muestra mínimo, máximo, promedio, desviación e índices Cp/Cpk/Pp/Ppk disponibles. Panel de inspección y Ledger incluyen lecturas entre fases/máquinas del mismo trabajo/operación/variable. Fallas reales permanecen; borradores sin envío no son datos completados. Compare filtros y límites iguales.

Cp/Cpk usan variación interna; Pp/Ppk variación global. Límites ausentes, pocos datos, variación cero o límites distintos por fase pueden dejar índices vacíos. Una especificación unilateral permite Cpk/Ppk, no Cp/Pp bilaterales. Índices no son veredicto global ni autorización de liberar producto; revise estabilidad y proceso.

## 11. Top Issues y exportaciones

En Data > Top Issues seleccione filtros disponibles de pieza/trabajo/máquina/turno/variable/fechas y cantidad, luego Run Top Issues. Úselo para eventos fuera de especificación o atributos rechazados repetidos. Excluye Custom WATCH y correcciones User Error. Revise motivos en Ledger o Part Quality.

Ledger > Export XLSX contiene detalles de las inspecciones y Job Notes.

## 12. Leer y responder notas del trabajo

1. Abra Admin > Notes. Search busca texto de notas o respuestas. Part, Job, Machine, Posted by y Replied by limitan la lista. Pulse Show Notes después de cambiar filtros; Clear Filters los borra.
2. From y To filtran la fecha de la nota original, no la respuesta. Déjelos vacíos para buscar una respuesta reciente a una nota antigua. Previous/Next muestra más notas.
3. Lea nota y respuestas. Pulse Reply, escriba y pulse Send Response. Compruebe la respuesta guardada con su nombre y fecha. El máximo es 1,000 caracteres.
4. Autor, nota y fecha originales no cambian. Aquí no se editan ni borran respuestas. El operador ve la respuesta bajo la nota en Inspect > Job History al cargar nuevamente el historial, incluso después de enviar una inspección. No aparece automáticamente en una pantalla sin actualizar.

Las notas no reemplazan Cause details ni Action taken de la falla. Responder no libera un bloqueo, corrige una lectura ni completa una inspección.

## 13. Revisar Change History

Abra Admin > Change History. Filtre Search, Changed by, Area, Part, From o To y pulse Show Changes. Revise quién guardó, cuándo, qué cambió y los valores anteriores/nuevos disponibles. Previous/Next muestra más entradas; Export CSV exporta resultados seleccionados. Las importaciones aparecen resumidas. La vista es de solo lectura y no deshace cambios. Ediciones sin guardar no se registran.

## 14. Crear COA de Ethicon

1. Abra Data > Cert y seleccione Ethicon COA en Cert type.
2. Seleccione COA family: CE / QF-E112 o TP / QF-E113, según corresponda.
3. En Ethicon shipment workbook seleccione el archivo aprobado del envío; en Bihler shipment master seleccione el maestro correspondiente. No use un archivo antiguo de nombre parecido.
4. Pulse Preview COAs y revise grupos Ready y Blocked.
5. Compare Part / Wire, Job, cantidad de Shipment, PO / Date, In Process Data y Messages con el envío.
6. Para un grupo Blocked, lea el mensaje y solicite a QA o System Manager que resuelva la información faltante/incompatible. No sustituya trabajo, lote o medición para habilitar Generate.
7. Pulse Generate en el grupo Ready previsto. Espere confirmación y descarga.
8. Abra el libro descargado y compruebe formulario/familia, pieza, trabajo, lote de alambre, cantidad, orden de compra, fecha y resultados. Resuelva diferencias antes de utilizarlo.

Este nivel permite cargar archivos de certificados. Eso no autoriza importar ni cambiar configuración. Generar un archivo no libera producto ni sustituye las aprobaciones de la organización. Producto fallido o desechado no se vuelve aceptable por generar un certificado. No deduzca la selección de datos del certificado a partir de un informe general de Charts o Job Capability.

## 15. Crear certificados Weld Pin

1. En Data > Cert seleccione Weld Pin Cert.
2. Seleccione el Weld Pin request workbook aprobado y el Full-job Keyence CSV correspondiente.
3. Pulse Preview Weld Pin Cert.
4. Compare cada Box / Lot, Tote, Quantity, Keyence Set, Delta E y Message con los archivos de solicitud/medición.
5. Resuelva cajas Blocked con QA. No elimine una caja requerida solo para habilitar la generación.
6. Cuando las cajas seleccionadas estén Ready, pulse Generate Weld Pin Cert. Espere confirmación y descarga.
7. Abra el libro y compruebe solicitud/cliente, cajas, lotes, cantidades y resultados antes de utilizarlo.

Si un archivo se rechaza, lea el error y obtenga el archivo correcto. No modifique datos controlados o mediciones para forzar la aprobación de la vista previa.

## 16. Guardar, escalar y salir

Lea confirmaciones. Informe problemas con trabajo, pieza, operación, fase, inspección, elemento, valor real, hora y mensaje. Lecturas pendientes/sin conexión no son inspecciones enviadas. No borre historia, invente datos ni cambie límites para evitar fallas.

Antes de entregar, guarde notas/correcciones e informe problemas pendientes. Pulse Sign Out al terminar.

Actualizar el navegador o reiniciar normalmente el servidor conserva una sesión válida. Si aparece Sign In Required, introduzca su contraseña en ese cuadro. Las entradas actuales permanecen en pantalla. Repita la acción interrumpida después de entrar; no se repite automáticamente un guardado o envío fallido. No actualice ni cierre sesión para quitar el cuadro y arriesgar trabajo sin guardar.
