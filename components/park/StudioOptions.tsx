import Link from "next/link";
import { Compass, Mic2, Sliders } from "lucide-react";
import { ContactButton } from "@/components/contact/ContactProvider";
import { STUDIO_SERVICES, serviceInquiryMessage } from "@/lib/data/services";

export function StudioOptions() {
  return (
    <section aria-label="Opciones de estudio" className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="rounded-2xl border border-cyan-400/20 bg-cyan-400/[0.04] p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-[10px] font-mono tracking-widest text-cyan-300 uppercase">
            <Mic2 className="w-3.5 h-3.5" />
            <span>Austin, TX · Presencial</span>
          </div>
          <h3 className="text-base font-bold text-white">Graba en el estudio</h3>
          <ContactButton
            subject="Grabación en Austin"
            variant="ghost"
            className="min-h-10 px-0! text-left text-xs font-mono font-bold text-cyan-300!"
          >
            Reservar →
          </ContactButton>
        </div>

        <div className="rounded-2xl border border-purple-400/20 bg-purple-400/[0.04] p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-[10px] font-mono tracking-widest text-purple-300 uppercase">
            <Sliders className="w-3.5 h-3.5" />
            <span>Online · Global</span>
          </div>
          <h3 className="text-base font-bold text-white">Mix &amp; Master</h3>
          <ContactButton
            subject="Mix y master a distancia"
            message={serviceInquiryMessage(
              STUDIO_SERVICES.find((service) => service.id === "mixing-mastering")!
            )}
            variant="ghost"
            className="min-h-10 px-0! text-left text-xs font-mono font-bold text-purple-300!"
          >
            Consultar →
          </ContactButton>
        </div>
      </div>

      <Link
        href="/park"
        className="inline-flex items-center gap-2 text-xs font-mono text-cyan-300 hover:text-white transition-colors"
      >
        <Compass className="w-3.5 h-3.5" />
        <span>Guía de Derechos · The Park →</span>
      </Link>
    </section>
  );
}
