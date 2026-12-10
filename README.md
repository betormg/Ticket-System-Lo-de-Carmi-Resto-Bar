# Caja Lo de Carmi

Sistema de pedidos para **Lo de Carmi Resto Bar** (comida casera, Asunción, Paraguay).
Se usa desde una computadora o un celular para tomar pedidos por mesa, pasarlos a cocina,
cobrar (pagos divididos, vuelto, POS) y ver las ventas. El comprobante que se imprime es
interno y **no es una factura**: la factura legal sigue siendo el talonario.

La web pública del local, que lee el menú del día desde la misma base, está en otro
repositorio: [lo-de-carmi-landing](https://github.com/betormg/lo-de-carmi-landing).

## Qué hace

| Pantalla | Para qué sirve |
|---|---|
| **Login** | Solo entra el personal. No hay registro desde la web. |
| **Panel** | Resumen del turno: ventas, cocina, cobros y meta editable. Abajo, fijo, el bloque **Nuevo pedido**: En mesa, Delivery o Para llevar. |
| **Pedidos** | Contadores del día arriba y tres pestañas: **Mesas** (estado de cada mesa), **Delivery** (cliente, teléfono, dirección que abre el mapa, aviso por WhatsApp) y **Para llevar** (pedidos sueltos del mostrador o de la web; nombre y teléfono opcionales). Suena una alerta cuando entra un pedido web. |
| **Cocina** | Tablero de pedidos: pendiente, en cocina, listo y entregado (o "salió" para delivery). Muestra la guarnición de cada plato. |
| **Caja** | Cobro por cuenta: pagos parciales o divididos (efectivo, transferencia, tarjeta), vuelto, envío al POS para tarjeta y comprobante interno con número de factura/RUC del talonario. |
| **Menú del día** | En una sola pantalla: porciones de hoy de cada plato, bebida y postre, guarniciones tildadas, "cargar el menú de ayer", agregar al catálogo y editar (precio, descripción, foto, si sale en la web). Se guarda solo. |
| **Historial** | Pedidos de cualquier día, para consultar. |
| **Reportes** | Ventas por forma de pago y ranking de platos por fecha. |

Hay modo claro y oscuro (botón en la barra lateral).

## Tecnologías

- HTML, CSS y JavaScript sin framework
- [Vite](https://vite.dev/) como servidor de desarrollo y build
- [Supabase](https://supabase.com/) (PostgreSQL y autenticación) con `@supabase/supabase-js`
- Vercel para publicar

## La base de datos

El esquema completo está en [`supabase/schema.sql`](supabase/schema.sql).

```
menu_items ──< daily_stock          porciones de cada ítem por día
    │
    └──────< order_items >── orders
combos                              viandas prepagas (precio por cantidad)
```

Decisiones principales:

- **La lógica sensible vive en la base.** `create_order` numera el ticket, toma el precio
  de la tabla (no del navegador) y descuenta stock en una sola transacción.
- **No se puede sobrevender.** Una restricción impide que lo vendido supere lo cargado.
- **Row Level Security en todas las tablas.** Un visitante sin sesión no puede leer
  pedidos, stock ni ventas. Para el menú público existe una única función,
  `web_menu_hoy()`, que devuelve solo lo que muestra la web.
- **Las vistas de reportes usan `security_invoker`**, así respetan los mismos permisos.

## Cómo correrlo

1. Crear un proyecto en Supabase y ejecutar `supabase/schema.sql` en el SQL Editor.
   Si la base ya existía, ejecutar además las migraciones de `supabase/migrations/`
   en orden. **`20261210_mesas_cocina_pagos.sql` es obligatoria para las pantallas
   Salón, Cocina y Caja**: agrega mesa, pagos y las funciones `create_order_mesa` y
   `pay_orders`. Es aditiva y se puede correr más de una vez; los pedidos viejos con
   pago registrado quedan como cobrados. Sin ella la app avisa que falta actualizar la base.
   **`20261210b_delivery_web.sql`** agrega delivery y pedidos web: `crear_pedido_cliente`
   (pública, con validaciones y límites anti abuso; el precio lo pone la base) y
   `web_estado_pedido` (el cliente sigue su pedido con número + teléfono).
   **`20261210c_para_llevar.sql`**: el personal puede cargar pedidos para llevar sin
   nombre ni teléfono.
2. En Authentication, **desactivar el registro de usuarios nuevos** y crear el usuario
   del local. Es obligatorio: cualquier usuario autenticado tiene acceso completo.
3. Copiar `.env.example` a `.env` y completar la URL y la clave **publishable**.
   Nunca usar la `service_role` o secret key en el frontend.
4. Instalar y levantar:

```bash
npm install
```

```bash
npm run dev
```

Para publicar en Vercel, importar el repositorio y cargar las dos variables
`VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` antes del primer despliegue.

## Limitaciones conocidas

- La Caja no registra qué guarnición eligió el cliente ni cobra su recargo.
- Los combos prepagos todavía no se venden desde la Caja.
- No emite facturas legales.
- No tiene tests automáticos.

## Autor

Roberto Mendoza · [github.com/betormg](https://github.com/betormg)
