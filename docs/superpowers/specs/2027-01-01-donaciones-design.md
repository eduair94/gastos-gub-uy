# Donaciones con Mercado Pago y PayPal

Fecha: 2027-01-01. Pedido del dueño: «Implementar sistema de donaciones en Con la tuya con Mercado Pago / PayPal».

## Qué había

`/apoyar` y la tarjeta del corazón abrían dos enlaces externos. Leído en vivo el 01-01-2027:

- El enlace de Mercado Pago cobra un monto fijo de $ 100 y se titula «Donación Cambio Uruguay». Es otro proyecto.
- El botón de PayPal abre el Ko-fi de Cambio Uruguay.
- El sitio no sabe si alguien aportó.

## Qué hace

1. La persona elige el medio y el monto en `/apoyar`. Mercado Pago cobra en pesos. PayPal cobra en dólares.
2. `POST /api/donations` guarda el aporte en `donations` y le pide al proveedor una página de pago.
3. La persona paga en la página del proveedor. El sitio nunca ve una tarjeta.
4. A la vuelta, `POST /api/donations/<id>/settle` le PREGUNTA al proveedor. La dirección de vuelta no prueba nada.
5. El aviso de Mercado Pago cubre el efectivo, que se acredita días después, y las devoluciones.
6. El job `settle-donations` revisa cada 15 minutos lo que quedó abierto. Cubre a quien aprueba en PayPal y cierra la pestaña.
7. El dueño recibe un correo por cada aporte acreditado.

## Enfoques

| Enfoque | A favor | En contra |
|---|---|---|
| **API propia en este repo (elegido)** | El mismo diseño ya cobra en Cambio Uruguay. Monto libre, estado real. | Pide credenciales. |
| Servicio de pagos `paylix` | PayPal ya configurado. | Mínimo de US$ 5, correo obligatorio, sin Mercado Pago. Suma riesgo a un servicio que vende claves. |
| Cambiar los enlaces | Sin código. | Monto fijo. El sitio no se entera del aporte. |

## Reglas

- El monto sale de la base, nunca del navegador ni del aviso.
- Un pago cuenta si coinciden la referencia, la moneda y el monto.
- El aviso es una pista: el servidor relee el pago con su propia clave.
- Un aviso habla de un intento. El servidor lee todos los pagos del aporte y cuenta el mejor.
- Un rechazo de Mercado Pago no cierra el aporte: la misma página acepta otra tarjeta. Uno de PayPal sí lo cierra.
- El proveedor agrega sus datos a la dirección de vuelta. Un 302 los saca antes de que cargue la página.
- No se guarda ningún dato personal: ni nombre, ni correo, ni IP.
- Sin credenciales de un proveedor, `/apoyar` muestra su enlace de siempre.

## Afuera de esta entrega

- El aporte mensual.
- Una lista pública de aportes.
- La devolución desde el sitio. Se hace en el panel del proveedor. Una devolución de PayPal no actualiza la base.

## Configuración

Secretos del repo, que el deploy escribe en el `.env` del servidor: `MERCADOPAGO_ACCESS_TOKEN`, `PAYPAL_CLIENT_ID` y
`PAYPAL_CLIENT_SECRET`. No hay que configurar avisos en ningún panel: cada pago de Mercado Pago lleva su dirección de aviso.
