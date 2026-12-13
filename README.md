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

## Strava automático y aviso de clima

1. **Tablas**: correr `supabase/biketraker-2.sql` y `supabase/biketraker-3.sql` en el SQL Editor (tablas aparte, sólo las usa la función).
2. **App de Strava**: <https://www.strava.com/settings/api> → *Authorization Callback Domain* = `lucavcolazo.github.io`.
   El Client ID va como variable `STRAVA_CLIENT_ID` del repo; el Client Secret **sólo** como secret de Supabase.
3. **Función**: Supabase → Edge Functions → *Deploy a new function* → nombre `biketraker`, pegar
   `supabase/functions/biketraker/index.ts`, y desactivar *Verify JWT*.
4. **Secrets** de la función: `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`.
5. **Aviso**: el workflow `morning.yml` llama a la función cada hora; avisa a quien eligió esa hora.
   En iPhone hay que instalar la app (Compartir → Agregar a inicio) para poder activar las notificaciones.
   GitHub pausa los cron tras 60 días sin actividad en el repo: se reactiva desde la pestaña Actions.

## Claude (MCP)

La función también es un servidor MCP de sólo lectura en `/functions/v1/biketraker/mcp/<token>`.
El enlace se crea en **Datos → Claude** y se agrega en Claude como conector personalizado.
Herramientas: `resumen`, `salidas`, `salida`, `pronostico`, `tendencias`, `estimar_salida`.
