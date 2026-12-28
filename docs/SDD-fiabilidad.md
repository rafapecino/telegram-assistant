# SDD · Fiabilidad del asistente personal

28 de diciembre de 2026 · Base de partida `d004982` · Implementación incremental

## Objetivo y alcance

El asistente debe poder explicar qué dinero queda, qué avisos llegaron y qué datos faltan cuando falla un proveedor. Seguimos con un único propietario, Telegram, el panel React, las funciones de Supabase y PostgreSQL. Quedan fuera los pagos reales, el cambio de plataforma, la apertura del panel a terceros y la contratación de servicios.

La versión de producción y la de cada rama se comprueban por separado. Una entrega se considera publicada cuando las pruebas pasan, el código está integrado, se verifica el commit de las funciones afectadas y se comprueba su respuesta. Cada entrega puede dividirse en cambios revisables de forma independiente.

| Entrega | Estado al abrir este documento | Condición de cierre |
|---|---|---|
| 1. Disponible y conciliación | 1A integrada. 1B: persistencia/API implementadas; revisión pendiente | Los cargos dudosos no liberan dinero y ningún vencimiento sin resolver caduca en silencio. |
| 2. Importación y saldo | Pendiente | Una caída de la IA no pierde apuntes y una conexión cerrada deja de alimentar el simulador. |
| 3. Recordatorios y entregas | Pendiente | Cada aviso tiene resultado propio y un fallo no bloquea el siguiente. |
| 4. Pruebas y publicación | Pendiente | GitHub prueba las migraciones y detecta divergencias entre la versión publicada y la prevista. |
| 5. Datos personales y rendimiento | Pendiente | Exportación verificable, errores sin datos bancarios y panel utilizable con un proveedor lento. |
| 6. Salud del asistente | Pendiente | Ajustes muestra incidencias reales y cómo resolverlas, sin exponer datos personales. |

## 1A. Conciliación del disponible

**Decisión.** Un apunte solo confirma un previsto si coinciden el sentido, el importe en céntimos, el concepto normalizado con contenido significativo y la fecha con un margen de tres días. La relación debe ser única en ambos sentidos. No usar fechas futuras, otras divisas ni entradas manuales como prueba bancaria. Conservar los números que distinguen dos contratos. Los traspasos requieren dos cuentas distintas, dos conceptos indicativos, la misma moneda e importe, un margen de dos días y correspondencia única.

**Resultado para el usuario.** Si hay indicios insuficientes, mantener el pago, omitir el cobro dudoso y mostrar una nota de revisión en el chat y en el panel. Esta cautela puede infravalorar temporalmente el disponible. Una coincidencia débil nunca prueba que el banco haya liquidado un pago. La simulación es de lectura y conserva los movimientos originales.

| Prueba con datos ficticios | Resultado esperado |
|---|---|
| Saldo de 1.000 €, alquiler de 300 € pendiente y taller de 300 € ya incluido en el saldo | Disponible de 700 €. Simular una compra de 800 € deja −100 €. |
| El recibo de alquiler encaja con una única previsión | No volver a restarlo. |
| Dos pagos iguales y un cargo o dos cargos iguales y un pago | No elegir según el orden de las filas. Mantener el pago dudoso y avisar. |
| Ingreso previsto y nómina posiblemente adelantada | No sumar el cobro por segunda vez ni afirmarlo como confirmado. |
| Un ingreso independiente y dos gastos en otra cuenta por el mismo importe | Mantener los tres movimientos en el análisis. |

Código y pruebas en [money-plan.ts](../supabase/functions/_shared/money-plan.ts) y [money-plan_test.ts](../supabase/functions/_shared/money-plan_test.ts). Este paso no cambia las tablas ni la interfaz de la API. Se revierte recuperando la versión anterior del módulo.

## 1B. Vencimientos y decisiones manuales

**Fase actual: persistencia y API.** La migración crea decisiones por propietario, previsión y fecha. Sin decisión, el pago permanece pendiente; `paid` y `dismissed` excluyen solo esa ocurrencia. El servidor valida que la fecha la genere la previsión. Las previsiones mensuales se reconstruyen dentro de los 84 días de historial disponible; las previsiones de un solo vencimiento se conservan aunque sean antiguas. La API lee las decisiones por páginas para no perder registros al superar el límite de PostgREST.

La interfaz para revisar, confirmar, descartar y deshacer queda como fase siguiente. No se aplica la migración ni se despliega hasta revisar esta entrega y sus comprobaciones.

La consulta actual mira siete días hacia atrás. Ampliar el plazo solo aplazaría el problema. Registrar el estado de cada vencimiento por propietario, previsión y fecha, con una restricción de unicidad. Distinguir pendiente, confirmado y descartado. Resolver una mensualidad no afecta a las siguientes. El botón de confirmación debe indicar la fecha, el concepto y el importe. Permitir deshacer la decisión y evitar que el mismo cargo liquide dos pagos.

Añadir la tabla mediante migración aditiva, con RLS, sin acceso directo desde clientes y con validación del propietario en el servidor. Generar vencimientos desde la última fecha procesada. Al migrar, presentar los anteriores sin evidencia como pendientes de revisión para evitar reconstruir años de deudas o darlas por pagadas. Revisar también suscripciones y movimientos introducidos a mano. Probar días 7 y 8, febrero, mensualidades del día 31, dos confirmaciones simultáneas, dos propietarios y una simulación sin escrituras. Mantener la compatibilidad con el panel anterior durante la publicación.

## 2. Importación y saldo

Guardar gastos e ingresos con clave única antes de pedir la categoría a la IA. Separar el estado de clasificación de la categoría «Otros». Anotar por cuenta la última importación completa y recuperar periodos omitidos con solapamiento. El repaso debe indicar si el banco no se ha actualizado. Sustituir saldos dentro de una transacción, asociados a la conexión activa. Un saldo de una conexión cerrada solo se puede mostrar como histórico.

Probar un ingreso de 275 € y un gasto de 50 € con el clasificador caído. Repetir dos veces y comprobar que quedan dos apuntes. Interrumpir la actualización del saldo, desconectar, reconectar otra cuenta y simular una interrupción de más de una semana. La cifra anterior debe sobrevivir a una escritura fallida y quedar excluida al cambiar de conexión.

## 3. Recordatorios y entregas

Separar reserva, envío y reprogramación. Identificar cada ocurrencia por recordatorio, instante y tipo de aviso. Reservar con caducidad y conservar el resultado por elemento. Recuperar las reservas que no iniciaron el envío. Un rechazo temporal admite reintentos limitados. Si Telegram pudo aceptar la petición y no contestó, marcar la entrega como incierta y evitar un segundo envío automático. Reparar la recurrencia sin volver a enviar lo confirmado.

Con dos avisos simultáneos, provocar un fallo tras entregar el primero. El segundo debe salir, la recurrencia se debe reparar y la primera entrega no se debe repetir. Probar también dos ejecutores, un rechazo temporal, una respuesta perdida, el cambio de hora de Madrid, una entrada repetida del webhook y el reintento del repaso sin reimportar el banco.

## 4. Pruebas y publicación

Incorporar a GitHub Actions el entorno desechable de [pruebas de integración](../supabase/tests/local-db.sh), el ensayo de actualización con datos ficticios y la comprobación de los cinco puntos de entrada. Mantener los permisos de lectura y el aislamiento de secretos en las PR. Separar la publicación del trabajo de pruebas. Identificar los módulos compartidos y todos sus consumidores, anotar las revisiones previas y omitir funciones ya actualizadas. Detener la publicación ante un commit más reciente o divergente.

Validar una instalación limpia, otra con datos anteriores y una publicación desfasada de forma simulada. Comprobar la versión tras publicar y el rechazo de solicitudes sin credenciales. Mantener los callbacks fuera de una publicación que no les afecte. Documentar la reversión al commit anterior por función, sin borrar datos.

## 5. Privacidad y rendimiento

Sustituir movimientos completos y respuestas de terceros en errores por códigos seguros. Mantener un inventario explícito de datos exportables y exclusiones justificadas. Paginar por claves estables, comparar recuentos y ensayar el borrado transaccional con datos ficticios. Probar más de 1.000 filas, un fallo intermedio y un movimiento sin fecha. Los errores no deben contener conceptos, importes ni identificadores de cuenta.

Medir el tiempo hasta poder usar chat y tareas con la misma red y dispositivo antes y después. Separar la carga esencial de las consultas externas, limitar esperas y actualizar solo los recursos afectados. Verificar que bloquear la previsión meteorológica no impide usar el chat. Extraer componentes de App.tsx por sección cuando se modifiquen.

## 6. Salud del asistente

Añadir a Ajustes la última importación completa, las clasificaciones pendientes, los avisos fallidos o inciertos, las recurrencias por reparar y el commit servido. Mostrar «sin datos» cuando falte evidencia. Leer estados existentes sin consumir cuota de proveedores. Avisar una vez por incidencia que requiera intervención y mostrar la recuperación. Probar estados normal, degradado, desconocido y recuperado sin incluir mensajes ni saldos en las métricas.

## Verificación y entrega de cada cambio

1. Reproducir el fallo con datos ficticios y conservar la prueba en el repositorio.
2. Ejecutar `deno task test` y comprobar formato y lint de los archivos modificados. Si hay persistencia, levantar la base desechable, ejecutar `deno task test:db`, ensayar la actualización y retirar la base local.
3. En el panel, comprobar compilación, pruebas unitarias, interfaz, vida diaria y pruebas visuales de GitHub Actions. Ninguna prueba escribe en producción.
4. Revisar el alcance de la PR, las migraciones y la reversión. Al publicar, registrar versión previa, revisión nueva y resultado de las comprobaciones. Una PR abierta no cambia producción.
