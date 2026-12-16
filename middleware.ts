import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { safeAuthRedirect } from "@/lib/auth/redirect";
import { isSiteAdmin } from "@/lib/auth/admin";
import { Database } from "@/types/database";
import type { User } from "@supabase/supabase-js";
import { fetchSupabaseAuth } from "@/lib/auth/request";

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const pathname = request.nextUrl.pathname;

  const isProtectedPath =
    pathname === "/admin" || pathname.startsWith("/admin/") ||
    pathname === "/account" || pathname.startsWith("/account/") ||
    pathname === "/park" || pathname.startsWith("/park/");

  // Fast path: skip the ~250ms Supabase Auth round-trip on public pages when the visitor has no auth cookie.
  const hasAuthCookie = request.cookies
    .getAll()
    .some((c) => c.name.startsWith("sb-") && c.name.includes("auth-token"));

  if (!isProtectedPath && !hasAuthCookie) {
    return supabaseResponse;
  }

  if (!supabaseUrl || !supabaseKey) {
    if (isProtectedPath) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      loginUrl.searchParams.set("redirect", pathname);
      loginUrl.searchParams.set("error", "services_unavailable");
      return NextResponse.redirect(loginUrl);
    }
    return supabaseResponse;
  }

  const supabase = createServerClient<Database>(supabaseUrl, supabaseKey, {
    global: { fetch: fetchSupabaseAuth },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  // Refresh auth tokens if needed
  let user: User | null = null;
  try {
    const result = await supabase.auth.getUser();
    user = result.data.user;
  } catch {
    // Keep public pages available during Auth outages; protected routes and
    // their server/API guards still require a verified user.
  }

  // Protect every route in The Park with the same artist login as /account.
  // (/rooms — La Plaza — allows frictionless guest entry with a name; uploads still require an account.)
  if (pathname === "/park" || pathname.startsWith("/park/")) {
    if (!user) {
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = "/login";
      redirectUrl.searchParams.set("redirect", pathname);
      const response = NextResponse.redirect(redirectUrl);
      supabaseResponse.cookies.getAll().forEach(cookie => response.cookies.set(cookie));
      return response;
    }
  }

  // Protect /admin routes
  if (pathname.startsWith("/admin")) {
    if (!user) {
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = "/login";
      redirectUrl.searchParams.set("redirect", pathname);
      const response = NextResponse.redirect(redirectUrl);
      supabaseResponse.cookies.getAll().forEach(cookie => response.cookies.set(cookie));
      return response;
    }
  }

  // Protect /account routes
  if (pathname.startsWith("/account")) {
    if (!user) {
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = "/login";
      redirectUrl.searchParams.set("redirect", pathname);
      const response = NextResponse.redirect(redirectUrl);
      supabaseResponse.cookies.getAll().forEach(cookie => response.cookies.set(cookie));
      return response;
    }
  }

  // Redirect away from /login if already authenticated
  if (pathname === "/login" && user && !request.nextUrl.searchParams.has("code") && !request.nextUrl.searchParams.has("token_hash")) {
    const isAdmin = isSiteAdmin(user);
    const redirectParam = request.nextUrl.searchParams.get("redirect");
    const target = safeAuthRedirect(redirectParam, isAdmin ? "/admin" : "/account");
    const redirectUrl = new URL(target, request.url);
    const response = NextResponse.redirect(redirectUrl);
    supabaseResponse.cookies.getAll().forEach(cookie => response.cookies.set(cookie));
    return response;
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - manifest.json (public Studio installation metadata, no auth refresh)
     * - sw.js (public worker code, no auth refresh or session cookies)
     * - static assets (.svg, .png, .jpg, .jpeg, .gif, .webp, .mp3, .wav)
     */
    "/((?!_next/static|_next/image|favicon.ico|manifest\\.json$|sw\\.js$|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mp3|wav)$).*)",
  ],
};
