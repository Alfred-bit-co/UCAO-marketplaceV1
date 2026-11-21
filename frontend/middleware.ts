import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// /espace-clubs demande seulement d'être connecté : le représentant des clubs est un ACHETEUR sans palier,
// et aucune des redirections ci-dessous (carte d'étudiant, devenir vendeur…) ne s'applique à cette page.
const PROTECTED_PREFIXES = ["/admin", "/dashboard", "/devenir-vendeur", "/espace-clubs", "/profil", "/verification", "/verification-carte"];
const AUTH_PAGES = ["/login", "/register", "/devenir-vendeur"];

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) return response;

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  const isAuthPage = AUTH_PAGES.some((page) => pathname === page || pathname.startsWith(`${page}/`));

  if (!user && isProtected) {
    const loginUrl = request.nextUrl.clone();
    // Un visiteur qui veut devenir vendeur n'a en général pas encore de compte :
    // on l'envoie sur l'inscription (qui propose « J'ai déjà un compte »).
    const wantsToSell = pathname === "/devenir-vendeur" || pathname.startsWith("/devenir-vendeur/");
    loginUrl.pathname = wantsToSell ? "/register" : "/login";
    loginUrl.search = "";
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      // « * » : les colonnes account_type et verification_status peuvent ne pas encore exister.
      .select("*")
      .eq("id", user.id)
      .single();

    const role = profile?.role ?? "ACHETEUR";
    const isAdmin = role === "ADMIN";

    if (isAuthPage && pathname !== "/devenir-vendeur") {
      const destination = request.nextUrl.clone();
      destination.pathname = isAdmin ? "/admin" : role === "VENDEUR" ? "/dashboard" : "/products";
      destination.search = "";
      return NextResponse.redirect(destination);
    }

    if (pathname.startsWith("/admin") && role !== "ADMIN") {
      // Un admin nommé garde son rôle (acheteur ou vendeur) : c'est la base qui décide.
      const { data: allowed } = await supabase.rpc("am_i_admin");
      if (allowed !== true) {
        const destination = request.nextUrl.clone();
        destination.pathname = "/";
        return NextResponse.redirect(destination);
      }
    }

    // Un administrateur n'a pas d'espace vendeur : on l'envoie directement au centre de pilotage.
    if (pathname.startsWith("/dashboard") && isAdmin) {
      const destination = request.nextUrl.clone();
      destination.pathname = "/admin";
      destination.search = "";
      return NextResponse.redirect(destination);
    }

    if (pathname.startsWith("/dashboard") && role !== "VENDEUR" && !isAdmin) {
      const destination = request.nextUrl.clone();
      destination.pathname = role === "ACHETEUR" ? "/devenir-vendeur" : "/profil";
      return NextResponse.redirect(destination);
    }

    // Garde-fou : un futur vendeur (ACHETEUR) doit avoir SOUMIS sa carte d'étudiant
    // avant de choisir un palier. On vérifie la soumission, jamais l'approbation :
    // aucune vérification ne bloque l'accès. Les vendeurs existants (renouvellement)
    // et les admins ne sont pas concernés.
    const isBecomingVendor = pathname === "/devenir-vendeur" || pathname.startsWith("/devenir-vendeur/");
    // Personnel de l'UCAO : sa profession doit avoir été VALIDÉE par un administrateur.
    const staffApproved = profile?.account_type === "personnel" && profile?.verification_status === "approved";
    if (isBecomingVendor && role === "ACHETEUR" && !profile?.student_id_url && !staffApproved) {
      // Carte facultative (cartes 2026-2027 pas encore distribuées) : décidé UNIQUEMENT par la RPC
      // student_card_required(), lue ici côté serveur. FAIL-CLOSED : erreur ou valeur non booléenne
      // => carte obligatoire. Le personnel garde sa règle (profession validée), carte ou pas.
      let cardRequired = true;
      if (profile?.account_type !== "personnel") {
        try {
          const { data: required, error: requiredError } = await supabase.rpc("student_card_required");
          cardRequired = requiredError || typeof required !== "boolean" ? true : required;
        } catch {
          cardRequired = true;
        }
      }
      if (cardRequired) {
        // Un administrateur nommé (un enseignant par exemple) n'a pas de carte d'étudiant à fournir.
        const { data: namedAdmin } = await supabase.rpc("am_i_admin");
        if (namedAdmin !== true) {
          const destination = request.nextUrl.clone();
          destination.pathname = "/verification-carte";
          destination.search = "";
          return NextResponse.redirect(destination);
        }
      }
    }
  }

  return response;
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/dashboard/:path*",
    "/devenir-vendeur/:path*",
    "/espace-clubs/:path*",
    "/profil/:path*",
    "/verification/:path*",
    "/verification-carte/:path*",
    "/login",
    "/register",
  ],
};