# Manual de uso — The Palace Agenda

App de pedidos de tortas de **El Palacio de la Hojuela**. Funciona sin internet.

## 1. Pantalla de inicio

- **Abrir agenda**: entra a los pedidos.
- **?** (arriba a la izquierda): ayuda rápida.
- **⚙** (arriba a la derecha): ajustes.
- **Instalar app**: aparece si la app todavía no está instalada en el equipo.

## 2. Ajustes

- **Idioma**: español o inglés.
- **Tema oscuro**: encendido o apagado.
- **Ajustes de administrador**: piden la contraseña `mirllery`.

### Ajustes de administrador

| Opción | Qué hace |
|---|---|
| Equipo: Tablet / Computador | Ajusta el diseño. Tablet: botones grandes, uso con el dedo. Computador: más pedidos por pantalla y atajos de teclado |
| Forma de uso: Táctil / Mouse y teclado | Se pone sola al elegir el equipo, pero se puede cambiar |
| Nombre de este equipo | Así lo ve el otro equipo al sincronizar (por ejemplo *Tablet mostrador*) |
| Pedidos antes del + | En la agenda, cuántos pedidos se cuentan antes de mostrar "+" (con 3, un día con 5 pedidos muestra **3+**) |
| Moneda COP / USD y tasa | Los precios se guardan en pesos. En USD se muestran divididos por la tasa |
| Sabores | Agregar, cambiar nombre, subir/bajar o eliminar sabores de la lista |
| Fondo de inicio | Liso, cálido o una imagen propia |
| Tamaño de íconos y de letra | Cuatro tamaños |
| Narrador | Lee en voz alta los botones y mensajes |
| Vibración y sonido | Respuesta al tocar |
| Colores de las señales | Color de cada estado, del contador del calendario y de los botones; tres paletas listas y *Paleta por defecto* |
| Recordatorio de pedidos | Encendido o apagado |
| Intervalo del recordatorio (minutos) | Cada cuánto aparece el recordatorio (1 a 720). *Probar recordatorio* lo muestra de una vez |
| Avisos del sistema | *Permitir* para que el recordatorio también avise con la app en segundo plano |
| Mostrar botón Imprimir | Muestra u oculta la impresión |
| Tipo de impresora | *Hoja normal*, *POS 58 mm* o *POS 80 mm* (impresora térmica de rollo) |
| Fotos en el tiquete / Mensaje al pie | Solo para POS: imprimir las fotos del pedido y el mensaje final (vacío = sin mensaje) |

## 3. Anotar un pedido

1. En la agenda toca **Nuevo**.
2. Llena cliente, teléfono, tipo de torta, tamaño, sabor (o *Otro sabor…*), decoración, fecha, hora, lugar, precio y abono. **Nombre, fecha y tipo de torta** son obligatorios.
3. **Adjuntar foto**: hasta 6 fotos (el diseño que pidió el cliente, una referencia…).
4. **Guardar pedido**.

Al guardar, el pedido queda en la base de datos y además en **su propio archivo** (copia 1). La tarjeta lo muestra con ✓ *Copia en este equipo*.

Toca cualquier pedido para editarlo, cambiar el estado (Pendiente, Terminada, Entregada), **enviarlo al cliente por WhatsApp**, imprimirlo o eliminarlo.

## 4. Lista y Agenda

Arriba eliges **Lista** o **Agenda**.

**Lista**
- Barra de búsqueda: nombre, teléfono, sabor, tamaño, decoración, dirección o notas.
- Botones de estado y **Desde hoy / Todas las fechas**.
- Filtros por hora (mañana, tarde, noche), sabor y tamaño.
- Orden por fecha y hora, hora del día, precio mayor o precio menor.

**Agenda**
- Calendario del mes con el número de pedidos de cada día.
- Flechas ‹ › para cambiar de mes; **Ir a hoy** vuelve al día actual.
- Toca un día para ver sus pedidos al lado o debajo.

## 5. Pasar pedidos al otro equipo (copia 2)

Todo se hace dentro de la app, sin internet y sin buscar archivos. El número rojo sobre **Enviar / recibir** dice cuántos pedidos todavía no tienen copia en el otro equipo.

**Antes**: los dos equipos deben estar en la **misma red Wi‑Fi** (la del local, aunque no tenga internet), o uno comparte su **zona Wi‑Fi** (o el **anclaje por Bluetooth**) y el otro se conecta a ella.

**Conectar**
1. En el primer equipo: **Enviar / recibir → Mostrar código**. Aparece un código QR.
2. En el otro equipo: **Enviar / recibir → Escanear código** y apunta la cámara al código del primero. Ahora este muestra su propio código.
3. En el primer equipo toca **Ya lo escaneó: leer su respuesta** y apunta la cámara al código del otro.

Los equipos se conectan y se pasan los pedidos **en los dos sentidos**, con fotos, y confirman la copia 2. Al final los dos muestran **Listo: los dos equipos están al día** con lo que se envió y recibió. Deja la app abierta en los dos hasta que termine.

Si no conecta: revisa que estén en la misma red y vuelve a intentar. Si un equipo no tiene cámara o no hay red Wi‑Fi, usa **Más opciones → Enviar como archivo** (por Bluetooth, Quick Share o USB) y en el otro **Recibir archivo**; en la tablet también puedes abrir el archivo que llegó y **Compartir → The Palace Agenda**.

Si un pedido se cambió en los dos equipos, gana el cambio más reciente. Los pedidos eliminados también se eliminan en el otro equipo.

## 6. Respaldo general

Toca **Respaldo**.

- **Unidad donde se guarda**: *Memoria interna de la app*, *Carpeta Descargas* o una unidad que agregues.
- **Agregar unidad (USB o carpeta)**, solo en computador: conecta la USB, ponle nombre (*USB 1*, *USB 2*…) y elige una carpeta dentro de ella. Si después aparece *Toca para dar permiso*, tócala.
- **Hacer respaldo ahora**: crea `palacio_respaldo_AAAA-MM-DD_HHMM.zip` en la unidad elegida.
- **Respaldo automático cada 2 horas**: se hace solo mientras la app está abierta. Si la USB no está, la copia queda en la memoria interna y la app avisa.
- **Exportar a Excel (CSV)**, **Exportar todo en JSON** y **Compartir respaldo** (WhatsApp, correo…).
- **Restaurar desde un respaldo**: elige un `.zip` de respaldo. **Reemplaza** todos los datos del equipo.

En tablets, el navegador no deja escoger una USB directamente: guarda en Descargas y pasa el archivo a la USB con la app *Archivos*.

Si la base de datos llegara a dañarse, la app se reconstruye sola con las copias de cada pedido y lo avisa al abrir.

## 7. Imprimir

Toca **Imprimir**, elige el día y toca **Imprimir**: se abre la ventana del sistema con las impresoras conectadas (Wi‑Fi, USB o Bluetooth). Dentro de cada pedido también está **Imprimir pedido**.

**Impresora POS (térmica de rollo)**: en los ajustes de administrador elige *POS 58 mm* o *POS 80 mm*.
- *Imprimir pedido* saca un tiquete con número de pedido, entrega, cliente, torta, precio, abono, **saldo** y el mensaje al pie.
- *Pedidos del día* saca la lista del día con el saldo total.
- El tiquete tiene el ancho del rollo y el largo justo del contenido.
- En la ventana de impresión elige la impresora POS y, si aparece la opción, márgenes *Ninguno* y tamaño de papel del rollo.
- **Tablet Android**: instala la app de servicio de impresión de la marca de tu impresora (o una como RawBT) y empareja la impresora por Bluetooth o USB; así aparece en la ventana de impresión. **Computador**: instala el controlador de la impresora.

## 7b. Recordatorio de pedidos

Cada cierto tiempo (lo fija el administrador en *Intervalo del recordatorio*) aparece arriba a la derecha una tarjeta con sonido que muestra los pedidos de **hoy** que faltan por entregar, marcando los **atrasados**, y cuántos hay para mañana. Toca un pedido para abrirlo o **Entendido** para cerrarla. Si no hay pedidos pendientes, no aparece.

Funciona mientras la app está abierta. Si permites los *Avisos del sistema*, también avisa cuando la app está abierta en segundo plano.

## 8. Atajos de teclado (modo Mouse y teclado)

| Tecla | Acción |
|---|---|
| Enter (en inicio) | Abrir agenda |
| N | Nuevo pedido |
| L / A | Lista / Agenda |
| T | Ir a hoy |
| / | Buscar |
| ← → | Mes anterior / siguiente |
| Esc | Cerrar |

## 9. Consejos

- Haz un **respaldo general al final de cada día** y guárdalo en una USB.
- Sincroniza los dos equipos varias veces al día.
- Instala la app (no la uses solo desde el navegador): así el sistema protege los datos.
