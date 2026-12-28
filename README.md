# The Palace Agenda

Agenda de pedidos de tortas para **El Palacio de la Hojuela**. App instalable (PWA) que funciona **sin internet** en tablets Android y en computadores con Windows o Mac.

Versión 1.2.0 (envío de pedidos guiado, recepción automática desde Compartir)

## Cómo instalarla

La app es una carpeta de archivos. Hay que publicarla **una sola vez** en una dirección `https://` para que Chrome o Edge permitan instalarla. Después de instalada funciona sin internet, y los pedidos **nunca salen del equipo**: el sitio solo entrega el programa, no guarda datos.

### Opción recomendada: GitHub Pages (gratis)

1. Crea una cuenta en github.com.
2. Crea un repositorio nuevo, por ejemplo `palace-agenda`, público.
3. Toca **Add file → Upload files** y arrastra **todo el contenido** de esta carpeta (no la carpeta, sino lo que tiene dentro: `index.html`, `app.css`, `js/`, `icons/`…). Guarda con **Commit changes**.
4. Ve a **Settings → Pages**, en *Branch* elige `main` y `/ (root)`, y guarda.
5. En un minuto la app queda en `https://TU-USUARIO.github.io/palace-agenda/`.

Cualquier otro hosting de archivos estáticos con https también sirve (Cloudflare Pages, Netlify, un servidor propio).

### Instalar en cada equipo

- **Tablet Android**: abre la dirección en **Chrome** → toca **Instalar app** en la pantalla de inicio (o menú ⋮ → *Instalar aplicación*). Queda el ícono **The Palace Agenda** con el logo.
- **Computador**: abre la dirección en **Chrome** o **Edge** → toca **Instalar app** (o el ícono de instalar en la barra de direcciones). Queda como programa en el menú Inicio / escritorio.

Abre la app instalada una vez con internet; desde ahí funciona sin conexión.

### Actualizar

Sube los archivos nuevos al mismo lugar. La próxima vez que la app se abra con internet aparece el aviso *"Hay una versión nueva"*; al tocarlo se actualiza. Los pedidos no se tocan. (Si cambias el código, sube el número `VERSION` en `sw.js`.)

## Cómo está hecha

| Pieza | Formato | Dónde |
|---|---|---|
| Base de datos principal | **SQLite** (sql.js, WebAssembly) | archivo en el almacenamiento privado del navegador (OPFS); se guarda en dos ranuras alternas (A/B) con verificación `PRAGMA quick_check`, así un corte de luz no daña los datos |
| Respaldo 1 de cada pedido | **JSON**, un archivo por pedido | `orders/<id>.json` en el mismo almacenamiento, separado de la base de datos. Si la base de datos se pierde, la app la reconstruye sola con estos archivos |
| Respaldo 2 de cada pedido | **JSON** | la copia que queda en el otro equipo al sincronizar. Cada tarjeta muestra si ya está confirmada |
| Envío entre equipos | **JSON** (`palace-sync.json`) dentro de un **.zip** con las fotos | `.zip` porque el Bluetooth de Android lo acepta (un `.json` suelto puede rechazarlo) y viaja comprimido. Se comparte por Bluetooth, Quick Share (Wi‑Fi Direct) o USB; no usa internet. Solo viaja lo nuevo o cambiado, más la lista de lo que el equipo tiene para confirmar el respaldo 2. La app instalada aparece en el menú *Compartir* de Android (Web Share Target) y recibe el archivo sola; en el computador se puede arrastrar a la ventana. Sigue aceptando los `.json` de versiones anteriores |
| Respaldo general | **ZIP** con `palace.sqlite` + `orders.json` (volcado completo) + `orders/*.json` + `images/` | en la unidad elegida: memoria interna, Descargas o una carpeta/USB (USB 1, USB 2…) |
| Exportar a Excel | **CSV** (separado por `;`, UTF‑8 con BOM) | Descargas o compartir |
| Íconos | **SVG** | `icons/ui.svg` (cake, delivery, done, pending y los de la interfaz) y `icons/cake.svg`, `delivery.svg`, `done.svg`, `pending.svg` |
| Fotos de pedidos | JPEG reducido a 1280 px | archivos aparte (`images/<id>`), para que la base de datos siga liviana |
| Documentación | **Markdown** | este archivo y `MANUAL_ES.md`, `MANUAL_EN.md` |

### Archivos

```
index.html            pantalla
app.css               estilos (tema claro/oscuro, tablet/computador, impresión)
manifest.webmanifest  nombre "The Palace Agenda" e íconos para instalar
sw.js                 trabajo sin internet (caché)
js/app.js             interfaz
js/db.js              SQLite, guardado A/B, respaldo 1, reconstrucción
js/storage.js         archivos en el equipo (OPFS, con IndexedDB de reserva) y permisos de USB
js/backup.js          respaldo general, unidades, automático, restaurar, CSV
js/sync.js            paquete JSON entre equipos
js/i18n.js            textos en español e inglés
vendor/               sql.js 1.13.0 (MIT), JSZip 3.10.1 (MIT)
fonts/                Baloo 2 y Nunito (SIL Open Font License)
icons/                logo de la app e íconos SVG
```

### Tablas SQLite

- `orders`: id, nombre, teléfono, tipo, tamaño, sabor, decoración, fecha, hora, dirección, precio y abono **en pesos**, estado, notas, fechas de creación/cambio, borrado, `json_ver` (respaldo 1 al día), `peer_ver` (respaldo 2 confirmado).
- `images`: lista de fotos por pedido.
- `flavors`: lista de sabores editable.
- `settings`: ajustes (también copiados en `settings.json`).
- `backup_log`: historial de respaldos.

## Límites honestos del navegador

- **Unidades USB**: en el computador (Chrome/Edge) se elige una carpeta dentro de la USB y la app guarda ahí. En tablets Android el navegador no deja escoger carpetas: el respaldo va a la memoria interna o a Descargas, y desde ahí se pasa a la USB con la app de Archivos, o se comparte.
- **Respaldo automático**: se hace cada 2 horas **mientras la app está abierta**. Si la USB no está conectada o perdió el permiso, la copia se guarda en la memoria interna y la app avisa.
- **Sincronización**: el archivo viaja con Bluetooth / Quick Share del sistema. Se recibe compartiéndolo con la app (Android, app instalada), arrastrándolo (computador) o con *Recibir*. Las apps web no pueden abrir una conexión Bluetooth directa en segundo plano.
- **Impresora**: el navegador no puede detectar si hay impresora. El botón *Imprimir* abre la ventana del sistema, que muestra las impresoras conectadas por Wi‑Fi, USB o Bluetooth. Se puede ocultar en los ajustes de administrador.
- **Impresoras POS (58/80 mm)**: la app arma un tiquete del ancho del rollo y del largo exacto del contenido. La impresora tiene que aparecer en la ventana de impresión: en el computador, con su controlador; en Android, con la app de servicio de impresión de la marca (o una como RawBT).
- **Recordatorio**: aparece cada N minutos (ajuste de administrador) mientras la app está abierta. Con los avisos del sistema permitidos también suena si la app está abierta en segundo plano; con la app cerrada no hay recordatorio.
- **Contraseña de administrador**: está dentro del código; protege los ajustes del uso diario, no es una seguridad fuerte.
- **Moneda**: los precios se guardan en pesos; en dólares se muestran con la tasa que escriba el administrador.
