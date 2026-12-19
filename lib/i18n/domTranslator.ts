"use client";

/**
 * Bidirectional (ES <-> EN), zero-dependency DOM translator for RGodBeat.
 * - Keeps original text nodes & attributes in WeakMaps so switching back & forth is lossless and React 19 safe.
 * - Studio (/studio) uses its own native StudioI18nProvider synced via rg_lang + rg-lang-change.
 */

const EXACT_ES_TO_EN: Record<string, string> = {
  // Navigation & Global
  "Inicio": "Home",
  "INICIO": "HOME",
  "Servicios": "Services",
  "SERVICIOS": "SERVICES",
  "Ranking": "Chart",
  "Temporada": "Season",
  "Sobre Mí": "About",
  "BIOGRAFÍA": "BIO",
  "Biografía": "Bio",
  "Acerca de": "About",
  "Contacto": "Contact",
  "Mi Cuenta": "My Account",
  "MI CUENTA": "MY ACCOUNT",
  "Acceso Artistas": "Artist Login",
  "ACCEDER": "LOGIN",
  "Acceder": "Sign In",
  "ACCEDER A MI CUENTA": "SIGN IN TO MY ACCOUNT",
  "CARRITO": "CART",
  "Carrito": "Cart",
  "TU CARRITO": "YOUR CART",
  "Salir": "Leave",
  "Cerrar sesión": "Sign Out",
  "Cerrar": "Close",
  "Cancelar": "Cancel",
  "Guardar": "Save",
  "Enviar": "Send",
  "Eliminar": "Delete",
  "Editar": "Edit",
  "Volver": "Back",
  "Cargando...": "Loading...",
  "Cargando": "Loading",
  "Reglas de Comunidad": "Community Rules",
  "Términos": "Terms",
  "Privacidad": "Privacy",
  "Solo +13 · Al entrar aceptas las": "13+ Only · By entering you accept the",

  // Home / Beats / Store / Services / Cart / Checkout
  "Explorar Beats": "Explore Beats",
  "EXPLORAR BEATS": "EXPLORE BEATS",
  "Escuchar Beats": "Listen to Beats",
  "Abrir Studio": "Open Studio",
  "ABRIR STUDIO": "OPEN STUDIO",
  "Entrar a Rooms": "Enter Rooms",
  "Catálogo": "Catalog",
  "Catálogo RGodBeat": "RGodBeat Catalog",
  "Todos": "All",
  "Buscar beats...": "Search beats...",
  "Buscar...": "Search...",
  "Licencias": "Licenses",
  "Seleccionar Licencia": "Select License",
  "Elegir Licencia": "Choose License",
  "Agregar al carrito": "Add to Cart",
  "Añadir al carrito": "Add to Cart",
  "En el carrito": "In Cart",
  "Tu carrito está vacío": "Your cart is empty",
  "Tu carrito": "Your Cart",
  "Finalizar compra": "Checkout",
  "FINALIZAR COMPRA": "CHECKOUT",
  "Proceder al pago": "Proceed to Checkout",
  "Pagar con Tarjeta": "Pay with Card",
  "Pagar con RG Wallet": "Pay with RG Wallet",
  "PAGAR CON TU SALDO": "PAY WITH YOUR BALANCE",
  "PAGA CON": "PAY WITH",
  "TARJETA": "CARD",
  "USAR RG": "USE RG",
  "PAGO NORMAL": "CARD PAYMENT",
  "CORREO": "EMAIL",
  "Comprar RG": "Buy RG",
  "TOTAL A PAGAR:": "TOTAL DUE:",
  "SUBTOTAL": "SUBTOTAL",
  "Subtotal": "Subtotal",
  "Total": "Total",
  "Entrega digital": "Digital delivery",
  "Esta compra es para ti.": "This purchase is for you.",
  "⚖️ ACEPTACIÓN DE LICENCIA": "⚖️ LICENSE ACCEPTANCE",
  "CANCELAR PAGO Y LIBERAR TICKET": "CANCEL PAYMENT & RELEASE TICKET",
  "Consultando estado actualizado…": "Checking latest status...",
  "Consultando el precio final…": "Calculating final price...",
  "Recomendado": "Recommended",
  "RECOMENDADO": "RECOMMENDED",
  "Más popular": "Most Popular",
  "OFERTA": "DEAL",
  "CONSULTAR PROGRAMA": "INQUIRE ABOUT PROGRAM",
  "¿Buscas instrumentales listos para grabar?": "Looking for recording-ready instrumentals?",
  "Compra confirmada": "Purchase Confirmed",
  "Descargar": "Download",
  "Descargar MP3": "Download MP3",
  "Descargar WAV": "Download WAV",
  "Contrato PDF": "PDF Contract",
  "Descargar Contrato PDF": "Download PDF Contract",
  "Solicitar Stems": "Request Stems",
  "Mis Compras": "My Purchases",
  "Mis Licencias": "My Licenses",
  "Mis Stems": "My Stems",
  "Mis Grabaciones": "My Recordings",
  "Mis Proyectos": "My Projects",
  "TICKET OFICIAL": "OFFICIAL TICKET",
  "Aún no tienes beats comprados": "No purchased beats yet",
  "App Móvil & Grabación": "Mobile App & Recording",
  "Volver a la tienda": "Back to Store",
  "VOLVER A LA TIENDA": "BACK TO STORE",

  // RG Rooms & Live Chat
  "Canales activos": "Live Channels",
  "Sin salas activas": "No active rooms",
  "Tu nombre o alias...": "Your name or alias...",
  "Mensaje...": "Message...",
  "Voz": "Voice",
  "Subir track": "Upload Track",
  "MP3 / WAV · 10 min": "MP3 / WAV · 10 min",
  "Entrar": "Join",
  "Unirse": "Join",
  "Tu Icono": "Your Icon",
  "Elegir icono o foto": "Choose icon or photo",
  "Escuchar": "Listen",
  "Compartir pantalla": "Share Screen",
  "Detener pantalla": "Stop Sharing",
  "En vivo": "Live",
  "Anfitrión": "Host",
  "Expulsar": "Kick",
  "Pasar anfitrión": "Pass Host",
  "Reportar": "Report",
  "Silenciar": "Mute",
  "Copiar enlace": "Copy Link",
  "Copiado": "Copied",
  "Clave de sala privada": "Private room passcode",
  "Poner clave a la sala": "Lock room with passcode",
  "Quitar clave": "Remove passcode",

  // RG Snake Minigame
  "Sala": "Room",
  "Plaza": "Plaza",
  "Listo": "Ready",
  "Listo ✓": "Ready ✓",
  "Invitar": "Invite",
  "Enviado ✓": "Sent ✓",
  "Revancha": "Rematch",
  "360° · Desliza aquí": "360° · Slide here",
  "Mouse · Flechas · WASD": "Mouse · Arrows · WASD",

  // Auth & Account
  "Iniciar sesión": "Sign In",
  "INICIAR SESIÓN": "SIGN IN",
  "Crear cuenta": "Create Account",
  "CREAR CUENTA": "CREATE ACCOUNT",
  "Correo electrónico": "Email",
  "Contraseña": "Password",
  "¿Olvidaste tu contraseña?": "Forgot your password?",
  "Recuperar contraseña": "Reset Password",
  "Perfil": "Profile",
  "Nombre artístico": "Artist Name",
  "artista@correo.com": "artist@email.com",
  "Billetera RG": "RG Wallet",
  "Saldo disponible": "Available Balance",
  "Recargar RG": "Top Up RG",
  "Historial": "History",
  "Movimientos": "Activity",
  "Trofeos": "Trophies",
  "Puntos": "Points",
  "Estadísticas": "Stats",
};

const EXACT_EN_TO_ES: Record<string, string> = {
  // License Cards (lib/data/licenses.ts)
  "MP3 (320 kbps) · Instant PDF": "MP3 (320 kbps) · Contrato PDF al instante",
  "MP3 + WAV 24/16-bit · Instant PDF": "MP3 + WAV 24/16-bit · Contrato PDF al instante",
  "MP3 + WAV + Grouped Stems · Instant PDF": "MP3 + WAV + Stems Agrupados · Contrato PDF",
  "Exclusive Rights + Full Stems · Beat Retired": "Derechos Exclusivos + Stems · Beat Retirado",
  "Non-Exclusive commercial release (Spotify, Apple, YouTube)":
    "Lanzamiento comercial No-Exclusivo (Spotify, Apple, YouTube)",
  "Untagged MP3 320 kbps + Official PDF License":
    "MP3 320 kbps sin tags + Licencia PDF Oficial",
  "Untagged MP3 + Master WAV + Official PDF License":
    "MP3 + Master WAV sin tags + Licencia PDF Oficial",
  "Non-Exclusive unlimited commercial release + remix rights":
    "Lanzamiento comercial ilimitado + derechos de remix",
  "Grouped WAV Stems included upon request": "Stems WAV agrupados incluidos bajo solicitud",
  "Exclusive worldwide commercial rights — beat retired from store":
    "Derechos exclusivos mundiales — beat retirado de la tienda",
  "Untagged MP3 + Master WAV + Official Exclusive PDF":
    "MP3 + Master WAV sin tags + Contrato Exclusivo PDF",
  "Includes 30 days RGodBeat Studio access": "Incluye 30 días de acceso a RGodBeat Studio",

  // Collaborator Portal & SignaturePad
  "Draw": "Dibujar",
  "Type": "Escribir",
  "Clear": "Limpiar",
  "Sign here with your finger or mouse": "Firma aquí con tu dedo o mouse",
  "Type your full legal name": "Escribe tu nombre legal completo",
  "Full Legal Name *": "Nombre Legal Completo *",
  "Artist / Stage Name *": "Nombre Artístico *",
  "Email *": "Correo Electrónico *",
  "Phone (Optional)": "Teléfono (Opcional)",
  "PRO Affiliation": "Afiliación PRO",
  "IPI / CAE Number (Optional)": "Número IPI / CAE (Opcional)",
  "Publisher / Editorial (Optional)": "Editorial / Publisher (Opcional)",
  "Proposed Track Title (Title is TBD)": "Título Propuesto (Título Pendiente)",
  "Reference Beat": "Beat de Referencia",
  "Terms & Notes": "Términos y Notas",
  "Download Final PDF": "Descargar PDF Final",
  "Verify": "Verificar",
  "Agreement Signed & Sealed": "Acuerdo Firmado y Sellado",
  "Your Signature Is Recorded": "Tu Firma Fue Registrada",
  "Details Submitted for Review": "Datos Enviados para Revisión",
  "As it appears on legal ID / PRO": "Tal como aparece en tu ID legal / PRO",
  "Your public artist or producer name": "Tu nombre público de artista o productor",
  "Leave blank if self-published": "Déjalo vacío si eres independiente",
};

const REGEX_ES_TO_EN: Array<[RegExp, string]> = [
  [/^(\d+)\s+en vivo$/i, "$1 live"],
  [/^Ganó\s+(.+)$/i, "$1 Won"],
  [/^Esperando a\s+(.+)\.\.\.$/i, "Waiting for $1..."],
  [/^(.+)\s+entró a la sala$/i, "$1 joined the room"],
  [/^(.+)\s+salió de la sala$/i, "$1 left the room"],
  [/^Solo silenciar a\s+(.+)$/i, "Mute $1 only"],
  [/^Crea cuenta para guardar (\d+) pts 🏆 →$/i, "Sign up to save $1 pts 🏆 →"],
];

const REGEX_EN_TO_ES: Array<[RegExp, string]> = [
  [/^Sign Agreement v(\d+)$/i, "Firmar Acuerdo v$1"],
  [/^Agreement v(\d+) Locked & Ready to Sign$/i, "Acuerdo v$1 Bloqueado y Listo para Firmar"],
];

const originalTextMap = new WeakMap<Text, string>();
const originalAttrMap = new WeakMap<Element, Map<string, string>>();
const ATTRS_TO_TRANSLATE = ["placeholder", "title", "aria-label"] as const;

function translateText(raw: string, targetLang: "es" | "en"): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 180) return null;

  const dict = targetLang === "en" ? EXACT_ES_TO_EN : EXACT_EN_TO_ES;
  const exact = dict[trimmed];
  if (exact) {
    return raw.replace(trimmed, exact);
  }

  const patterns = targetLang === "en" ? REGEX_ES_TO_EN : REGEX_EN_TO_ES;
  for (const [pattern, replacement] of patterns) {
    if (pattern.test(trimmed)) {
      const next = trimmed.replace(pattern, replacement);
      if (next !== trimmed) return raw.replace(trimmed, next);
    }
  }
  return null;
}

function shouldSkipElement(el: Element | null): boolean {
  if (!el) return true;
  const tag = el.tagName;
  if (tag === "SCRIPT" || tag === "STYLE" || tag === "CODE" || tag === "PRE" || tag === "TEXTAREA") {
    return true;
  }
  return Boolean(el.closest("[data-no-translate='true']"));
}

function processTextNode(node: Text, targetLang: "es" | "en") {
  if (shouldSkipElement(node.parentElement)) return;

  // First restore original source text if previously translated, then translate from source to targetLang
  const source = originalTextMap.get(node) ?? (node.nodeValue || "");
  if (!source.trim()) return;

  const translated = translateText(source, targetLang);
  if (translated && translated !== source) {
    if (!originalTextMap.has(node)) {
      originalTextMap.set(node, source);
    }
    if (node.nodeValue !== translated) {
      node.nodeValue = translated;
    }
  } else if (originalTextMap.has(node) && node.nodeValue !== source) {
    node.nodeValue = source;
  }
}

function processElementAttrs(el: Element, targetLang: "es" | "en") {
  if (shouldSkipElement(el)) return;
  const saved = originalAttrMap.get(el);

  for (const attr of ATTRS_TO_TRANSLATE) {
    const currentVal = el.getAttribute(attr);
    if (!currentVal) continue;
    const sourceVal = saved?.get(attr) ?? currentVal;
    const translated = translateText(sourceVal, targetLang);

    if (translated && translated !== sourceVal) {
      let map = saved;
      if (!map) {
        map = new Map<string, string>();
        originalAttrMap.set(el, map);
      }
      if (!map.has(attr)) {
        map.set(attr, sourceVal);
      }
      if (currentVal !== translated) {
        el.setAttribute(attr, translated);
      }
    } else if (saved?.has(attr) && currentVal !== sourceVal) {
      el.setAttribute(attr, sourceVal);
    }
  }
}

export function applyLanguageToSubtree(root: Node, targetLang: "es" | "en") {
  if (root.nodeType === Node.TEXT_NODE) {
    processTextNode(root as Text, targetLang);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) {
    return;
  }

  if (root.nodeType === Node.ELEMENT_NODE) {
    processElementAttrs(root as Element, targetLang);
  }

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let current = walker.nextNode();
  while (current) {
    if (current.nodeType === Node.TEXT_NODE) {
      processTextNode(current as Text, targetLang);
    } else if (current.nodeType === Node.ELEMENT_NODE) {
      processElementAttrs(current as Element, targetLang);
    }
    current = walker.nextNode();
  }
}
