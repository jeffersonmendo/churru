# Churru — Descripción funcional del sistema

> Documento de producto y operación. Define qué hace Churru, cómo lo utiliza el cliente y qué puede administrar el propietario. No es una especificación técnica.

## 1. Visión del negocio

Churru es una marca de churros rellenos recién preparados, orientada a ofrecer una experiencia de compra rápida, sencilla y premium. Su modelo inicial consiste en producir una cantidad limitada cada mañana, vender hasta agotar las existencias y entregar los pedidos directamente al vehículo del cliente, sin consumo en el establecimiento ni reparto a domicilio.

El sistema integra la página web, el chatbot de WhatsApp, el seguimiento de pedidos y un panel administrativo. Todos comparten el mismo catálogo, precios, disponibilidad y estado del negocio. El propietario puede gestionar la operación sin modificar el código para cada cambio comercial.

Los objetivos son reducir el tiempo dedicado a responder mensajes, evitar sobreventas, mantener informado al cliente, organizar la cocina, minimizar desperdicios, conocer la rentabilidad real y favorecer la recompra. La meta comercial es alcanzar $2.000 netos semanales; no constituye una garantía de resultados.

## 2. Oferta inicial

El Combo Churru cuesta $15 e incluye dos churros seleccionables de forma independiente (se pueden repetir), dos salsas y una bebida regular.

| Categoría | Opciones iniciales |
|---|---|
| Churros | Queso, jamón con queso, bocadillo con queso |
| Bebidas regulares | Coca-Cola, Sprite, Fanta naranja |
| Bebida especial | Maltín Polar, suplemento de $3 (combo de $18) |
| Salsas | Dos por combo; guasacaca, salsa rosada y salsa de maíz |
| Pagos | Zelle y efectivo |
| Entrega | Recogida en vehículo |

La oferta es administrable: los productos, precios, suplementos y composición de los combos pueden cambiar. El propietario indicó precios finales de $15 por combo y $18 con Maltín Polar, sin recargos de impuesto al finalizar. La configuración solicitada es un impuesto del 20% incluido en esos precios; es un valor proporcionado por el propietario, pendiente de validación fiscal antes del lanzamiento, no una tasa legal verificada.

La recogida indicada es en 836 King Dr, Daly City, CA 94015. Se aceptan Zelle y efectivo; los datos de cobro proporcionados están en la migración inicial de configuración, no son credenciales de acceso.

Los empaques identificados son servilletas de papel marrón, bolsas kraft con asas, recipientes de salsa de 2 oz con tapa y fundas aislantes de aluminio. Los precios de los paquetes compartidos sirven como referencia de costo, no como confirmación de compra ni de existencias. Por combo se usa una funda térmica, una bolsa kraft y dos recipientes con salsa, además de servilletas cuya cantidad falta confirmar. Quedan por confirmar existencias iniciales, costos de alimentos e ingredientes/alérgenos. Los días de operación son lunes, miércoles, jueves, viernes, sábado y domingo, con horarios publicados de 7:00 a 10:00 y de 15:00 a 18:00 en la zona horaria de California (America/Los_Angeles); el martes no tiene horario. La mañana puede extenderse manualmente hasta las 12:00; la apertura y el cierre los decide el propietario, no el reloj.

## 3. Página web pública

### 3.1 Inicio

Presenta la identidad de Churru, fotografías del producto, propuesta de valor, precios desde, horarios, estado del negocio, modalidad de recogida y acceso al menú y WhatsApp. Su diseño será minimalista, cálido y centrado en la comida.

El cliente puede saber inmediatamente si Churru está abierto, cerrado, pausado, temporalmente sin disponibilidad o si agotó su producción. Cuando no se aceptan pedidos, puede consultar el menú y los próximos horarios.

### 3.2 Menú y constructor de combos

El menú está diseñado para construir el combo directamente, no como una segunda página promocional. El cliente selecciona dos churros, una bebida y las opciones de salsa que correspondan a la configuración vigente. Puede repetir sabores, ver suplementos y consultar el total antes de añadir el combo.

Solo se ofrecen opciones activas y disponibles. Los cambios administrativos se reflejan en el catálogo. Si una opción deja de estar disponible durante la compra, se informa al cliente y se le permite sustituirla.

### 3.3 Bolsa

La bolsa aparece únicamente al pulsar su icono: panel lateral en escritorio y panel inferior en móvil. No permanece visible durante la selección. El icono muestra la cantidad de combos añadidos.

Permite revisar, editar, eliminar y agregar combos, consultar cantidades y total, y continuar mediante el botón «Ordenar por WhatsApp». Añadir productos a la bolsa no reserva inventario.

### 3.4 Continuación por WhatsApp

La web prepara una referencia temporal del carrito y abre WhatsApp con un mensaje listo para enviar. El cliente debe enviarlo para continuar. El bot recupera la selección, comprueba precios y existencias actuales y muestra el resumen definitivo. Si algo cambió, solicita aprobación de la nueva selección antes de proceder.

La web no cobra directamente, no utiliza Stripe y no exige una cuenta de cliente. WhatsApp es el canal principal de formalización de pedidos.

## 4. Chatbot de WhatsApp

### 4.1 Atención automática

El bot atiende las 24 horas, aunque la cocina tenga un horario limitado. Responde sobre precios, menú, disponibilidad, horarios, recogida, pagos y estado de pedidos. Utiliza mensajes de texto, botones de respuesta, listas y enlaces nativos de WhatsApp. Cuando necesita un dato escrito, el cliente lo introduce en el chat normal.

La bienvenida muestra el estado del negocio y, cuando está abierto, una estimación de espera. Las opciones principales son hacer un pedido, ver el menú y consultar información. Si está cerrado o agotado, informa de ello y del próximo horario conocido sin aceptar nuevas compras.

### 4.2 Compra directa desde el chat

1. El cliente inicia un pedido.
2. Selecciona el primer churro y luego el segundo entre las opciones disponibles.
3. Selecciona la bebida y las opciones de salsa que correspondan.
4. Revisa el combo y su precio.
5. Puede agregar otro combo, editar la selección o finalizar.
6. El bot muestra el total, disponibilidad y tiempo estimado.
7. El cliente confirma que desea proceder al pago.
8. Se reserva el inventario y se continúa con el método de pago habilitado.

Si el pedido proviene de la web, el bot recupera la bolsa y evita repetir las selecciones. Las opciones se consultan nuevamente antes de confirmar; los botones de mensajes antiguos no garantizan disponibilidad.

### 4.3 Clientes recurrentes

El bot reconoce al cliente por su número de WhatsApp. Puede ofrecer repetir su último pedido, realizar uno nuevo, consultar pedidos activos o retomar una compra incompleta. Repetir una compra exige verificar los precios y productos vigentes. Si hay cambios, el cliente debe aceptarlos.

Un cliente puede tener varios pedidos independientes el mismo día. No se mezclan sus pagos ni estados. Si hay varias órdenes activas, se permite seleccionar cuál consultar.

### 4.4 Pago por Zelle

Zelle se presenta como opción recomendada cuando está habilitada. El bot muestra el total, destinatario, correo o identificador comercial configurado y referencia del pedido cuando sea útil.

Mensaje obligatorio: «Pulsa “Ya realicé el pago” únicamente después de completar la transferencia desde tu aplicación bancaria».

El cliente declara el pago mediante el botón correspondiente. Si no existe un titular previamente confirmado, escribe el nombre completo de la persona que realizó la transferencia. No se exige una captura de pantalla como prueba habitual. El propietario verifica el dinero recibido en su cuenta bancaria antes de confirmar el pedido.

Si el último pago fue por Zelle, el bot ofrece pagar nuevamente con la misma cuenta, utilizar otra cuenta o pagar en efectivo si está habilitado. Si el último pago fue en efectivo, vuelve a recomendar Zelle. El nombre del titular se guarda como referencia para futuras compras solo después de verificarlo; cada pedido conserva su propio titular histórico.

Antes de declarar la transferencia, el cliente puede cambiar de método. Después de declararla, cualquier cambio requiere revisión para evitar cobros duplicados.

### 4.5 Pago en efectivo

El bot indica el importe exacto que debe entregar el cliente y solicita confirmar el pedido. Una vez aceptado, se compromete el inventario y el pedido entra en producción sin esperar un pago bancario. El cobro se registra durante la entrega. Los pedidos no recogidos se registran para evaluar pérdidas y decidir si mantener este método.

Si solo hay un método habilitado, el bot omite la selección innecesaria. Si no hay ninguno, no acepta nuevas compras. Desactivar un método no altera los pedidos previamente confirmados.

### 4.6 Incidencias de pago

El bot informa si el pago no aparece, el titular no coincide, el importe es insuficiente o superior, o existe una posible duplicidad. El cliente puede corregir el titular o aportar información adicional. Si falta dinero, se muestra el saldo pendiente; si sobra, se deriva a revisión. No se solicita pagar nuevamente sin comprobar la transferencia anterior.

La detección de posibles duplicados compara pagos ya verificados de todos los clientes únicamente por la misma fecha bancaria (hora local de California), nombre normalizado del titular e importe. No exige la hora de transferencia porque el banco utilizado no la muestra. Una coincidencia es una advertencia, no un rechazo automático: pueden existir varias transferencias legítimas iguales. El administrador revisa las coincidencias y, si está disponible, la referencia bancaria.

### 4.7 Actualizaciones y atención excepcional

El bot comunica recepción, verificación, confirmación, preparación, empaque, pedido listo, retrasos relevantes, incidencias, cancelación y entrega. Cada actualización importante incluye el mismo enlace privado de seguimiento. Al finalizar agradece la compra.

Cuando el pedido está listo, ofrece «Ya llegué» y solicita color y modelo del vehículo. El propietario recibe el aviso para entregar el pedido sin que el cliente tenga que bajarse.

El cliente puede solicitar ayuda humana cuando el flujo automático no resuelve su problema. No se enviarán promociones ni avisos de reposición o apertura. Las respuestas y actualizaciones se limitan a la ventana de atención gratuita aplicable de WhatsApp, normalmente 24 horas desde el último mensaje del cliente; fuera de ella, el seguimiento web sigue disponible mientras su enlace sea válido. No se usarán plantillas de pago para reabrir conversaciones. Los costos y condiciones del proveedor deben verificarse antes del lanzamiento.

## 5. Inventario y reservas

El inventario es compartido por la web, WhatsApp y el panel. Cada combo afecta las existencias de sus componentes reales: churros por sabor, bebida, salsas y, cuando se controlen como consumibles limitantes, empaques.

| Situación | Efecto |
|---|---|
| Navegar, consultar o construir un combo | No reserva unidades |
| Confirmar que se procederá al pago | Congela todos los componentes del pedido |
| Declarar transferencia Zelle | Mantiene la reserva durante la revisión |
| Verificar Zelle o aceptar pedido en efectivo | Convierte la reserva en inventario comprometido |
| Preparar y entregar | Registra consumo y venta sin descontar dos veces |
| Cancelar antes de preparar | Libera las unidades recuperables |
| Cancelar después de preparar | Registra pérdida si no pueden recuperarse |
| Expirar sin pago declarado | Libera la reserva |

La reserva se realiza completa o no se realiza: si falta un componente, se solicita modificar el pedido. Dos clientes no pueden reservar simultáneamente la misma última unidad. Las reservas no se crean por añadir a la bolsa.

El plazo de pago será configurable; 10 minutos es la propuesta más reciente, no una decisión definitiva. Una transferencia declarada a tiempo permanece reservada durante la revisión. Las incidencias requieren resolución administrativa y no deben bloquear inventario indefinidamente. Un pago declarado después de expirar pasa a revisión manual para comprobar disponibilidad o gestionar devolución.

El sistema distingue entre producto desactivado, disponible, temporalmente reservado, comprometido, vendido y perdido. Si todas las unidades están reservadas, no debe declarar agotamiento definitivo: pueden liberarse. Cuando ya no es posible construir ningún combo válido, se suspende la venta y, si corresponde, se marca agotamiento definitivo. La reposición puede restablecer disponibilidad según el estado y horario del negocio.

## 6. Producción y cola de cocina

Los pedidos aceptados se organizan por orden de llegada a la cola. La propuesta es que los pedidos Zelle entren tras verificar el pago y los de efectivo tras su aceptación, evitando que un pago pendiente bloquee la cocina. Esta regla de prioridad queda pendiente de confirmación definitiva.

La estimación considera cantidad de churros por pedido, capacidad de cada cesta, tandas en curso, tiempo restante, cocción, recuperación de temperatura y empaque. No se calcula únicamente por número de clientes. Un pedido de tres combos requiere más capacidad que uno de un combo.

La capacidad inicial considerada es de dos cestas con cuatro churros cada una (ocho churros, cuatro combos simultáneos), pendiente de pruebas reales de calidad y seguridad. Los tiempos son configurables. El cliente recibe una estimación antes de pagar y una actualización al confirmar; el seguimiento muestra los cambios relevantes sin enviar mensajes por cada variación menor.

El propietario puede pausar nuevas compras si la espera supera su capacidad, ajustar estimaciones y comunicar retrasos. Los pedidos existentes continúan aunque cierre la recepción de nuevos pedidos.

## 7. Ciclo de vida del pedido

| Etapa | Experiencia del cliente |
|---|---|
| Recibido | Pedido registrado y enlace de seguimiento |
| Pendiente de pago | Instrucciones de pago y reserva |
| Verificando pago | Espera de revisión bancaria |
| Confirmado | Pedido aceptado y estimación de preparación |
| Preparando | Churros en preparación |
| Empacando | Combo en empaque |
| Listo | Aviso para recoger |
| Cliente llegó | Aviso de vehículo recibido |
| Entregado | Confirmación y agradecimiento |

Cancelaciones, incidencias y devoluciones se registran como situaciones excepcionales. El estado de pago es independiente del estado de cocina: un pedido en efectivo puede estar listo y todavía no estar cobrado. La llegada del cliente también puede registrarse independientemente de la preparación si llega antes de tiempo.

## 8. Order Status — Seguimiento web

Cada pedido tiene un enlace privado, temporal y único, tanto si comenzó en la web como directamente en WhatsApp. No requiere iniciar sesión.

La página muestra número de pedido, estado actual, línea de progreso, tiempo estimado, productos y cantidades, total, método y estado de pago, saldo pendiente, incidencias, instrucciones de recogida y confirmación de entrega. Se actualiza en tiempo real sin que el cliente tenga que preguntar al propietario.

El enlace se incluye en las actualizaciones de WhatsApp. Su vigencia será de 24 horas; queda por decidir si se cuentan desde la creación o desde la finalización del pedido. Al expirar, deja de mostrar datos privados, pero el historial interno permanece disponible para el propietario. El enlace no debe permitir consultar otros pedidos ni exponer información bancaria o datos personales innecesarios.

## 9. Panel administrativo — Churru Admin

El propietario tiene un acceso privado desde el que controla la operación completa. No existe registro público de administradores. Los siguientes módulos constituyen el alcance funcional; no todos necesitan una pantalla independiente desde el primer lanzamiento.

### 9.1 Dashboard

Resumen de ventas, cobros, ganancia estimada, pedidos activos, pagos por verificar, cola de cocina, pedidos listos, clientes esperando, existencias y alertas. Incluye accesos rápidos para abrir, pausar o cerrar el negocio y atender las tareas prioritarias.

### 9.2 Productos y categorías

Permite crear, editar, desactivar, reactivar y archivar churros, bebidas, salsas y otros productos. Se administran nombre, descripción, fotografía, categoría, costo, suplemento, orden de aparición, ingredientes y alérgenos.

Ejemplo: si hoy no se venderá queso, el propietario lo desactiva y desaparece de las nuevas selecciones de web y WhatsApp, aunque todavía tenga existencias. Los pedidos aceptados y su historial no cambian. Archivar un producto no elimina sus ventas históricas.

### 9.3 Combos y precios

Permite crear y editar combos, definir precio base, cantidades incluidas, productos permitidos, suplementos, posibilidad de repetir sabores, estado y orden de aparición. Se puede incorporar un combo individual o familiar en el futuro sin rediseñar todo el sistema. Los cambios afectan compras nuevas, no alteran importes ya aceptados.

### 9.4 Inventario

Permite registrar existencias iniciales por producto, agregar producción, corregir cantidades, consultar disponible, reservado, comprometido, consumido y perdido, revisar movimientos y registrar daños, desperdicios o consumo interno. Incluye control de bebidas, salsas, bolsas térmicas, bolsas kraft, recipientes, servilletas y etiquetas.

El propietario puede consultar qué pedido mantiene una reserva, su vencimiento, extenderla o liberarla cuando corresponda. No debe liberar una reserva con pago declarado sin resolver primero la situación del cliente. Los ajustes quedan registrados con motivo y fecha.

### 9.5 Planificación de producción

Permite definir cantidades previstas por día y sabor, registrar la producción real y compararla con ventas y sobrantes. Se pueden establecer planes distintos para lunes, viernes, sábado y domingo si los datos confirman mayor demanda. Las recomendaciones de producción no cambian el inventario automáticamente: el propietario registra lo realmente preparado.

### 9.6 Pedidos

Vista de pedidos activos e históricos, búsqueda por número o cliente y filtros por fecha, estado y pago. Cada pedido muestra contenido, importe, cliente, tiempos, historial, incidencias y seguimiento. Permite confirmar, iniciar preparación, empacar, marcar listo, entregar, cancelar y gestionar correcciones o devoluciones. Los cambios importantes se reflejan en el seguimiento y generan los mensajes correspondientes cuando estén permitidos.

Se propone permitir pedidos manuales para excepciones, manteniendo las mismas reglas de inventario, pagos e historial; WhatsApp sigue siendo el canal habitual.

### 9.7 Cocina

Vista simplificada para trabajar desde teléfono, tableta o monitor. Muestra cola ordenada, contenido de cada pedido, cantidades por sabor, tandas en curso, capacidad y tiempos estimados. Permite iniciar preparación, pasar a empaque y marcar listo. El propietario puede ajustar número de cestas, capacidad, tiempos y espera máxima recomendada.

### 9.8 Recogida y entregas

Muestra pedidos listos, clientes que avisaron su llegada, descripción del vehículo, tiempo de espera y saldo pendiente. Permite registrar cobro en efectivo y confirmar entrega. Al completar el pedido se actualiza el historial y se envía el agradecimiento cuando corresponda.

### 9.9 Pagos

Bandeja de transferencias pendientes de verificar, pagos aceptados, incidencias, efectivo pendiente y devoluciones. Muestra titular declarado, importe esperado, importe recibido, fecha bancaria, referencia si existe y posibles coincidencias con pagos anteriores del mismo día. Permite verificar, registrar pagos parciales, solicitar correcciones, resolver incidencias y registrar devoluciones. Nunca confirma Zelle automáticamente por una declaración del cliente.

### 9.10 Clientes

Perfil interno por número de WhatsApp, historial de pedidos, primera y última compra, frecuencia, gasto total, ticket promedio, sabores y bebidas habituales, último método de pago, último titular Zelle verificado, cancelaciones y pedidos no recogidos. Permite buscar y consultar clientes y gestionar incidencias. No exige cuentas públicas ni incluye campañas promocionales.

### 9.11 Analytics

Permite consultar por día, semana, mes y períodos personalizados:

- Ventas, combos, ticket promedio y distribución por canal de inicio (web o WhatsApp).
- Clientes nuevos, recurrentes, frecuencia y tasa de recompra.
- Sabores y bebidas más vendidos, rentabilidad por producto y horas de mayor demanda.
- Compras iniciadas, completadas y abandonadas.
- Intentos de compra sin disponibilidad, hora de agotamiento y demanda no atendida estimada.
- Producción, sobrantes, desperdicios y pedidos no recogidos.
- Tiempos de confirmación, cola, preparación, empaque, recogida y entrega.
- Métodos de pago, incidencias y devoluciones.

La demanda perdida es una aproximación basada en señales observables, no ventas garantizadas. Los primeros meses permiten identificar patrones; una muestra pequeña no garantiza predicciones precisas.

### 9.12 Finanzas

Registra ingresos, cobros efectivos, saldos pendientes, devoluciones, costos de productos, gastos de ingredientes, bebidas, empaques, aceite, gas, mantenimiento, permisos, seguros e infraestructura. Permite consultar ganancia bruta, gastos operativos, ganancia neta estimada, márgenes y avance hacia la meta semanal de $2.000 netos.

Los costos históricos se conservan para no alterar resultados anteriores al cambiar un precio de compra. Debe distinguirse el costo de inventario consumido de la compra de existencias y evitar contabilizar dos veces desperdicios o gastos. Los impuestos cobrados no son ingresos propios; las reservas tributarias son estimaciones. Se pueden exportar informes CSV para análisis o contabilidad.

### 9.13 Proveedores y compras

Permite registrar proveedores, compras, cantidades, costos y comprobantes. Facilita comparar costos de insumos y conocer cuándo reponerlos. Es una ampliación administrativa propuesta, no un requisito para aceptar el primer pedido.

### 9.14 Configuración del negocio y horarios

Control manual de abierto, pausado, cerrado y agotado. Los horarios publicados por día y las fechas especiales son informativos: no abren ni cierran automáticamente las ventas. El sistema conserva la protección contra ventas sin inventario y las reglas de reapertura. Cerrar la recepción no cancela pedidos existentes. Si no hay métodos de pago o combos válidos, no se aceptan nuevas compras.

### 9.15 Configuración de pagos

Activar o desactivar Zelle y efectivo, configurar destinatario e identificador comercial, instrucciones, duración de reserva y condiciones de cancelación. Los cambios de datos de cobro deben quedar registrados y no modificar instrucciones de pedidos ya iniciados sin revisión.

### 9.16 Configuración de cocina

Número de freidoras o cestas, capacidad por cesta, duración de tandas, recuperación de temperatura, tiempo de empaque, estimación de espera y reglas de pausa. Los valores se ajustan con mediciones reales.

### 9.17 Configuración de web y marca

Editar logotipo, imágenes, textos de inicio, información comercial, contacto, horarios, redes sociales, instrucciones de recogida, políticas y alérgenos. El diseño general se mantiene estable; no se necesita un editor visual completo.

### 9.18 Configuración de WhatsApp

Editar mensajes de bienvenida, cierre, agotamiento, confirmación, preparación, empaque, pedido listo, incidencias y agradecimiento. Los mensajes incorporan automáticamente número de pedido, importe, estimación y enlace cuando corresponde. Las reglas esenciales de compra y pago no se pueden romper mediante una edición de texto. Se puede consultar el historial de notificaciones y detectar fallos de envío.

### 9.19 Seguimiento y seguridad

Consultar el enlace y estado de cada pedido, controlar su vigencia según la política definida y revocar accesos si corresponde. Proteger datos de clientes, limitar el acceso administrativo y conservar un historial de cambios sensibles. Las acciones repetidas no deben duplicar pedidos, cobros, descuentos de inventario ni notificaciones.

### 9.20 Equipo (futuro)

Inicialmente el propietario administra todo. Si incorpora personal, podrá asignar permisos diferenciados para cocina, entregas y administración. Los datos financieros y la configuración de pagos se reservan a personas autorizadas. No es necesario construir una gestión avanzada de empleados para el lanzamiento.

## 10. Sincronización y reglas generales

- Un cambio de producto, precio, horario o disponibilidad se refleja en ambos canales de venta; las compras antiguas se conservan.
- Antes de aceptar una compra se verifica nuevamente el catálogo, precio, horario, método de pago e inventario.
- Una reserva protege todos los componentes del pedido y no permite sobreventa.
- Los cambios de estado actualizan el panel y el seguimiento, aunque falle WhatsApp.
- Un fallo de notificación no cancela un pedido ni altera su pago. Se registra para revisión.
- El cliente puede comprar varias veces y consultar sus pedidos de manera independiente.
- Los enlaces y datos privados no se exponen públicamente.
- Las acciones administrativas importantes conservan fecha, responsable y motivo cuando corresponda.

## 11. Jornada de trabajo del propietario

1. Antes de abrir: preparar masa y rellenos, comprobar insumos, registrar producción y seleccionar sabores activos.
2. Configurar la jornada: horarios, capacidad, existencias y métodos de pago.
3. Abrir: web y bot aceptan pedidos y muestran disponibilidad.
4. Durante la venta: revisar Zelle, aceptar pedidos en efectivo, seguir la cola, preparar y empacar.
5. Recogida: marcar listo, recibir aviso de llegada, entregar al vehículo y registrar cobro si corresponde.
6. Agotamiento: detener nuevas compras cuando no queden combos disponibles; completar pedidos existentes.
7. Cierre: registrar sobrantes, pérdidas, gastos y conciliar cobros.
8. Planificación: revisar estadísticas y decidir producción de la próxima jornada.

## 12. Alcance inicial y ampliaciones

La primera versión debe priorizar catálogo administrable, combos, inventario con reservas, web y bolsa, chatbot, Zelle y efectivo, pedidos, cocina, seguimiento, recogida y registro básico de ventas y costos. Los datos necesarios para estadísticas deben capturarse desde el primer día.

Los informes avanzados, recomendaciones de producción, proveedores, permisos de empleados y personalización ampliada pueden incorporarse progresivamente. No se incluyen inicialmente Stripe, tarjetas, aplicación móvil nativa, reparto a domicilio, cuentas públicas de clientes, recompensas, suscripciones, publicidad automática, inteligencia artificial conversacional ni múltiples sucursales.

## 13. Decisiones pendientes antes del lanzamiento

- Sabores de salsas y si el cliente podrá seleccionarlos o serán fijos.
- Costos reales, precios finales e impuestos aplicables.
- Horarios, ubicación e instrucciones definitivas de recogida.
- Capacidad y tiempos de cocina medidos con el producto real.
- Duración de reserva de pago (propuesta: 10 minutos), plazo de revisión de incidencias y política de pagos tardíos.
- Regla definitiva de prioridad en cocina y límite de espera.
- Inicio exacto de las 24 horas de vigencia del enlace de seguimiento.
- Cuenta comercial Zelle, número de WhatsApp y condiciones de mensajería.
- Políticas de cancelación, devoluciones y pedidos no recogidos.
- Permisos, modalidad de producción autorizada, seguridad alimentaria y condiciones de uso de la freidora en California.

## 14. Resultado esperado

Churru debe permitir que el cliente encuentre información, ordene, pague y siga su comida sin esperar respuestas manuales. El propietario conserva el control de productos, inventario, pagos, cocina, entrega y finanzas desde un único lugar. La automatización apoya la calidad del producto y la atención, no las sustituye.

Este documento describe el comportamiento previsto del producto. No afirma que las funcionalidades estén implementadas ni que las cifras de producción o rentabilidad estén validadas.

## Política de cancelación confirmada por el propietario

Si la cancelación es por solicitud del cliente, corresponde una devolución estándar
del 50% de lo efectivamente pagado antes de iniciar la preparación y del 0% una vez
iniciada. Si el negocio cancela por un problema propio, corresponde la devolución
completa, incluso si la preparación ya empezó. Los pagos recibidos en exceso no se
retienen como penalización. Las excepciones requieren decisión explícita del
propietario y motivo registrado. Los casos de posible abuso se revisan manualmente,
sin aplicar una retención automática ni publicar las notas internas.

Cancelar no transfiere dinero ni equivale a devolverlo: las devoluciones se realizan
fuera de Churru y después se registran. La implementación técnica de esta política
no constituye una validación de su cumplimiento legal.
