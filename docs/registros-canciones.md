# Registro de canciones (`/admin/registros`)

Panel privado (solo admin) para registrar lanzamientos y llevar el estado de cada canción en cada entidad de regalías.

## Flujo
1. **Personas**: artista, compositores y productores una sola vez (nombre legal, PRO, IPI, editorial, administrador).
2. **Nuevo lanzamiento**: título, tipo (single/EP/álbum), artista, fecha, UPC; canciones una por línea; splits de obra y de máster que se copian a todas las canciones.
3. **Lanzamiento**: tabla canción × entidad (Symphonic, BMI, The MLC, administrador de publishing, SoundExchange, Copyright Office obra/grabación, Content ID). Cada celda dice "Listo para enviar", "Faltan datos" (con qué falta), "Enviado" o "Confirmado". Se puede marcar una entidad para todo el lanzamiento de una vez.
4. **Exportes** (`/api/admin/registros/<id>?formato=`):
   - `hoja`: hoja de registro imprimible con todos los datos por canción.
   - `splits`: split sheets con líneas de firma.
   - `obras`: CSV una fila por compositor (datos para la plantilla oficial de The MLC, BMI o el administrador de publishing; no es la plantilla oficial).
   - `grabaciones`: CSV con ISRC, UPC, fecha y dueños del máster (SoundExchange / Symphonic).

## Límites
- BMI, The MLC, SoundExchange y la Copyright Office no ofrecen API pública de registro: el envío final se hace en su web o lo hace el administrador de publishing.
- Content ID queda en "No aplica" salvo que el lanzamiento use beats exclusivos.

## Base de datos
Migración `supabase/migrations/20261210000000_rights_registry.sql` (solo aditiva, tablas `rights_*`). RLS activado sin políticas y sin permisos para `anon`/`authenticated`; el panel usa la service role desde el servidor. Hay que aplicarla en Supabase antes de usar el panel.
