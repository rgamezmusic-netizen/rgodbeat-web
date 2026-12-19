"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { getSupabasePublicConfig } from "@/lib/supabase/config";
import { hasAuthLinkParameters, hasPendingAuthRecovery, RECOVERY_SESSION_MARKER, resolveAuthRecovery } from "@/lib/auth/recovery";
import { safeAuthRedirect } from "@/lib/auth/redirect";

/** Handles links that land on the Site URL when Supabase rejects a redirect URL. */
export function RecoveryLinkRedirect() {
  useEffect(() => {
    if (window.location.pathname === "/reset-password") return;
    if (!getSupabasePublicConfig()) return;
    let active = true;
    const url = new URL(window.location.href);
    const processing = hasAuthLinkParameters(url) || hasPendingAuthRecovery();
    if (processing) {
      void resolveAuthRecovery().then(result => {
        if (!active) return;
        if (result.recovery || result.error) {
          const target = new URL("/reset-password", window.location.origin);
          if (url.searchParams.get("next")) target.searchParams.set("next", url.searchParams.get("next")!);
          if (result.error) {
            try { window.sessionStorage.removeItem(RECOVERY_SESSION_MARKER); } catch { /* ignore */ }
            target.searchParams.set("error", "invalid_link");
          } else if (result.user) {
            // Preserve recovery proof across the redirect after resolveAuthRecovery stripped URL tokens.
            try { window.sessionStorage.setItem(RECOVERY_SESSION_MARKER, "1"); } catch { /* ignore */ }
          }
          window.location.replace(`${target.pathname}${target.search}`);
        } else if (result.user && url.pathname === "/login") {
          const destination = safeAuthRedirect(url.searchParams.get("redirect"), "/account");
          window.location.replace(destination);
        }
      });
    }
    const { data } = createClient().auth.onAuthStateChange(event => {
      if (event === "PASSWORD_RECOVERY" && active && !processing) {
        try { window.sessionStorage.setItem(RECOVERY_SESSION_MARKER, "1"); } catch { /* Keep URL-token recovery available without storage. */ }
        window.location.replace("/reset-password");
      }
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, []);
  return null;
}
