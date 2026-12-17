# Lista de la compra

App web simple para gestionar la compra de la semana que viene, compartida entre dos móviles. Sin servicios externos: el servidor guarda los datos en su propio disco (SQLite).

## Qué hace

- Lista de la semana siguiente (lunes a domingo), agrupada por producto con cantidad y botones −/+.
- Productos habituales: toca para añadir, mantén pulsado para borrar, «➕ Nuevo» para crear favoritos.
- Botón «Compra realizada» que vacía la lista de la semana.
- Se actualiza al entrar en la app y al volver a ella.

## Cómo funciona

- `server.js`: servidor Node sin dependencias (solo módulos estándar, incluido `node:sqlite`). Sirve la web y una API JSON (`/api/items`, `/api/quick-picks`).
- Los datos se guardan en `lista.db` dentro del directorio `DATA_DIR` (por defecto `./data`).
- Si se define `APP_KEY`, la API pide esa clave una vez por dispositivo y deja una cookie. Recomendado: la dirección es pública.

## Despliegue en Railway

1. Sube estos archivos al repo (rama + Pull Request contra `main`). El `icon.png` que ya está en el repo se queda como está; `supabase-setup.sql` ya no hace falta y se puede borrar.
2. En el proyecto de Railway, añade un **volumen** al servicio montado en `/data` (Settings → Volumes). Sin volumen, la lista se pierde en cada redespliegue.
3. Variables del servicio:
   - `DATA_DIR=/data`
   - `APP_KEY=` una clave compartida que solo sepáis vosotros.
4. Railway detecta Node por `package.json` y arranca con `npm start`. Requiere Node 24 o superior (declarado en `engines`).

## Desarrollo local

```bash
npm start          # http://localhost:8080
npm test           # pruebas de la API con datos temporales
```

## Datos anteriores

Los datos que hubiera en Supabase no se migran automáticamente: la lista y los favoritos empiezan vacíos. Si se quieren conservar, hay que exportarlos de Supabase e importarlos a mano antes de apagarlo.
