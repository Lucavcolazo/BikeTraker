# BikeTraker

Dashboard personal de bici: salidas (Apple Watch / Strava / carga manual), planes, mapa, bici y componentes, estado físico semanal y gym.

**Online:** https://lucavcolazo.github.io/BikeTraker/

## Datos
Todo se guarda en el navegador (IndexedDB), atado a la dirección donde lo abrís: lo de `localhost` y lo de GitHub Pages son bases separadas.
Para pasar datos de un lado a otro: **Datos → Descargar backup** y **Restaurar** en el otro, o volvé a soltar el ZIP de Strava.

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
