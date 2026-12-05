# BikeTraker

Dashboard personal de bici: salidas (Apple Watch / Strava / carga manual), planes, mapa, bici y componentes, estado físico semanal y gym.

**Online:** https://lucavcolazo.github.io/BikeTraker/

## Datos
Todo se guarda en el navegador (IndexedDB), atado a la dirección donde lo abrís: lo de `localhost` y lo de GitHub Pages son bases separadas.
Para pasar datos de un lado a otro: **Datos → Descargar backup** y **Restaurar** en el otro, o volvé a soltar el ZIP de Strava.

## Sincronización en la nube (Supabase)
Opcional. Usa el proyecto de Supabase de luckdashboard con tablas propias (`biketraker_state`, `biketraker_blobs`) y no toca nada de lo que ya hay ahí.
1. Una sola vez: en Supabase → **SQL Editor**, pegar y correr [`supabase/biketraker.sql`](supabase/biketraker.sql).
2. En la app: **Datos → Sincronización en la nube**, entrar con la cuenta de Supabase.

Local: crear `.env.local` con `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY` (la clave *publishable*). En GitHub Pages salen de las variables del repo `SUPABASE_URL` y `SUPABASE_KEY`.

## Correrlo local
```bash
npm install   # solo la primera vez
npm run dev   # http://localhost:5178
```

## Cargar salidas
- **Strava**: Configuración → Mi cuenta → Descargar o eliminar tu cuenta → pedir el archivo; soltá el ZIP en la app. Sólo se cargan las salidas en bici y volver a subirlo actualiza sin duplicar.
- **Archivos sueltos**: .gpx, .fit, .tcx (también .gz).
- **Manual**: con los datos del resumen del Watch (tiempo, distancia, kcal, desnivel, FC, minutos por zona).

## Deploy
Cada push a `main` publica en GitHub Pages con `.github/workflows/pages.yml`.
