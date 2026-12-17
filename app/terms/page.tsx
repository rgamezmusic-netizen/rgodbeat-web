import { Navbar, Footer } from "@/components/layout";

export const metadata = {
  title: "Términos del Servicio | RGODBEAT",
  description: "Términos y condiciones de uso de la plataforma RGODBEAT y RGODBEAT Studio.",
};

export default function TermsPage() {
  return (
    <div className="relative flex min-h-screen flex-col bg-transparent text-white selection:bg-purple-500/30 selection:text-white">
      <Navbar />
      <main className="relative z-10 flex-1 px-4 pt-32 pb-20 sm:px-6 sm:pt-36 lg:px-8">
        <div className="mx-auto max-w-3xl space-y-8 rounded-3xl border border-white/10 bg-black/40 p-6 sm:p-10 backdrop-blur-md">
          <header className="border-b border-white/10 pb-6">
            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl text-white">
              Términos del Servicio
            </h1>
            <p className="mt-2 text-sm text-zinc-400">
              Última actualización: Diciembre 2026 · RGODBEAT
            </p>
          </header>

          <section className="space-y-4 text-sm leading-relaxed text-zinc-300">
            <h2 className="text-xl font-bold text-white">1. Aceptación de los Términos y Edad Mínima</h2>
            <p>
              Al acceder o utilizar los servicios de <strong>RGODBEAT</strong> (https://www.rgodbeat.com), RGODBEAT Studio o las salas en vivo de <strong>La Plaza (RG Rooms)</strong>, declaras que tienes <strong>al menos 13 años de edad</strong> (o la edad mínima legal requerida en tu país) y aceptas cumplir estos Términos del Servicio y todas las leyes aplicables. Queda estrictamente prohibido el uso de la plataforma por menores de 13 años.
            </p>

            <h2 className="text-xl font-bold text-white">2. Uso de la Plataforma y Licencias de Beats</h2>
            <p>
              Los ritmos e instrumentales disponibles en RGODBEAT están sujetos a sus respectivos acuerdos de licencia (Licencia Estándar, Premium o Exclusiva). El usuario debe poseer o contar con los derechos legítimos de las voces y letras que graba o publica a través de la plataforma.
            </p>

            <h2 className="text-xl font-bold text-white">3. La Plaza (RG Rooms) y Normas de Comunidad</h2>
            <p>
              Las salas de chat de RGODBEAT están diseñadas para que artistas y oyentes compartan música y conversen libremente con respeto. Para proteger a la comunidad:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
              <li><strong>Subidas solo para cuentas verificadas:</strong> únicamente cuentas con correo verificado pueden subir stickers, fotos de perfil o fragmentos de audio.</li>
              <li><strong>Tolerancia cero:</strong> queda estrictamente prohibido publicar o compartir contenido ilegal, material de explotación o abuso de menores, desnudos no consentidos o explícitos, amenazas, acoso grave, suplantación de identidad o datos privados de terceros.</li>
              <li><strong>Reportes y moderación:</strong> cualquier participante puede reportar un mensaje o sticker. Al enviar un reporte, RGODBEAT conserva una captura del contenido reportado como evidencia para revisión administrativa y puede eliminar mensajes automáticamente o suspender cuentas infractoras sin previo aviso.</li>
              <li><strong>Contenido efímero:</strong> los mensajes del chat y los tracks compartidos en vivo son temporales y se eliminan automáticamente al cerrarse la sala o cumplirse su tiempo límite (salvo evidencia retenida por un reporte formal).</li>
            </ul>

            <h2 className="text-xl font-bold text-white">4. Publicación en YouTube</h2>
            <p>
              La funcionalidad de exportación a YouTube permite a los artistas participar en el ranking y ecosistema de recompensas de RGODBEAT. Al solicitar la subida de un video, el artista declara y garantiza que el contenido no infringe derechos de autor ni normas comunitarias de YouTube.
            </p>

            <h2 className="text-xl font-bold text-white">5. Limitación de Responsabilidad</h2>
            <p>
              Cada usuario es el único responsable del contenido que escribe, sube o transmite en la plataforma. RGODBEAT no se hace responsable por reclamos de terceros derivados de contenido cargado indebidamente por los usuarios sin las licencias o permisos correspondientes.
            </p>

            <h2 className="text-xl font-bold text-white">6. Contacto y Reportes Legales</h2>
            <p>
              Para reportes de seguridad, solicitudes de retirada de contenido o consultas legales, comunícate con nosotros a través de: <strong>gamezinmusic@gmail.com</strong>.
            </p>
          </section>
        </div>
      </main>
      <Footer />
    </div>
  );
}

