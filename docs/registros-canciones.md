# Canciones y registros (`/admin/registros`)

Panel privado (solo admin) para llevar cada canción de cada artista desde el beat hasta su lanzamiento y sus registros de regalías.

## Flujo
1. **Personas**: artistas (marca "Es artista"), compositores y productores una sola vez: nombre legal, PRO, IPI, editorial, administrador. Una persona puede ser el **productor por defecto** con su porcentaje (50% por defecto).
2. **Página del artista**: lista de canciones con su estado (En proceso, Lista en espera, Programada, Lanzada).
   - **Nueva canción**: título, beat del catálogo de la web, tipo de beat (propio, exclusiva, lease, permiso), letra. Los splits vienen ya llenos: productor por defecto como compositor (C) con su porcentaje y el artista con el resto; máster 100% del artista.
   - **Planificador**: marca canciones y orden, fecha del proyecto, cuántos singles antes y cada cuántas semanas. Crea el EP/álbum con todas y un lanzamiento single por cada una de las primeras N, con fechas hacia atrás desde el proyecto.
3. **Canción**: datos (ISRC, ISWC, duración, letra), splits y estado en cada entidad. Una canción tiene un solo registro aunque salga como single y luego en el EP (mismo ISRC).
4. **Lanzamiento**: tabla canción × entidad (Symphonic, BMI, The MLC, administrador de publishing, SoundExchange, Copyright Office obra/grabación, Content ID) con "Listo para enviar" o lo que falta; marcar una entidad para todo el lanzamiento; añadir/quitar canciones; calendario de singles del proyecto.
5. **Lanzamiento rápido** (`/admin/registros/nuevo`): EP con canciones nuevas en un paso.
6. **Exportes** (`/api/admin/registros/<id>?formato=`): `hoja` (hoja de registro imprimible), `splits` (split sheets con firmas), `obras` (CSV una fila por compositor, para la plantilla de The MLC/BMI/publishing; no es la plantilla oficial) y `grabaciones` (CSV con ISRC, UPC, fecha y dueños del máster).

## Reglas
- Content ID queda en "No aplica" salvo beat propio o exclusivo. Nunca sobre beats vendidos en lease.
- El primer lanzamiento por fecha es el que cuenta para la fecha de publicación y el UPC de los registros.
- Borrar un lanzamiento no borra sus canciones ni sus registros.

## Límites
BMI, The MLC, SoundExchange y la Copyright Office no ofrecen API pública de registro: el envío final se hace en su web o lo hace el administrador de publishing. La carga masiva de The MLC exige IPI de editorial.

## Base de datos
Migración `supabase/migrations/20261210000000_rights_registry.sql` (solo aditiva, tablas `rights_*`; `rights_songs.beat_id` referencia `beats`). RLS activado sin políticas y sin permisos para `anon`/`authenticated`; el panel usa la service role desde el servidor. Hay que aplicarla en Supabase antes de usar el panel.
