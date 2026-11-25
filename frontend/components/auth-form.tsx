"use client";

import Link from "next/link";
import { ArrowLeft, Eye, EyeOff, GraduationCap, LogIn, UserPlus, Users } from "@/lib/icons";
import { useEffect, useState } from "react";
import { Brand } from "./navbar";
import { GoogleSignInButton } from "./google-signin-button";
import { TurnstileWidget } from "./turnstile-widget";
import { ThemeProvider } from "./theme-provider";
import { amIAdmin } from "@/lib/admin-team";
import { createClient } from "@/lib/supabase";
import { STAFF_ACCOUNT_TYPE, getGoogleLoginRedirect, getPostLoginRedirect, safeNextPath, type AccountType } from "@/lib/utils";
import type { Profile } from "@/lib/types";
import { validateImageFile } from "@/lib/storage";
import { isStudentCardRequired, submitStudentVerification } from "@/lib/verification";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_PATTERN = /^\+\d{8,15}$/;
const CAPTCHA_ENABLED = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
const PASSWORD_PATTERN = /^(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

type AuthErrorLike = { message?: string | null; status?: number | null; code?: string | null };

// Traduit les erreurs d'authentification (en anglais, techniques) en messages que
// chaque étudiant comprend tout de suite. Aucun message brut n'est jamais affiché.
function friendlyAuthError(error: AuthErrorLike, context: "login" | "signup" | "resend" | "oauth"): string {
  const raw = (error.message ?? "").trim();
  const text = raw.toLowerCase();
  const code = (error.code ?? "").toLowerCase();
  const status = error.status ?? 0;

  if (code === "captcha_failed" || text.includes("captcha")) {
    return "La vérification anti-robot a échoué. Attendez qu'elle affiche « Succès ! », puis réessayez (rechargez la page si besoin).";
  }
  if (code.includes("rate_limit") || status === 429 || text.includes("rate limit") || text.includes("too many")) {
    return "Trop de tentatives. Patientez quelques minutes avant de réessayer.";
  }
  if (text.includes("failed to fetch") || text.includes("network") || text.includes("fetch failed")) {
    return "Connexion internet instable : impossible de joindre le serveur. Vérifiez votre connexion et réessayez.";
  }

  if (context === "login") {
    if (code === "invalid_credentials" || text.includes("invalid login credentials")) {
      return "E-mail ou mot de passe incorrect.";
    }
    if (code === "email_not_confirmed" || text.includes("email not confirmed")) {
      return "Votre adresse e-mail n'est pas encore confirmée. Ouvrez le lien reçu par e-mail (pensez à vérifier vos spams).";
    }
    if (code === "user_banned" || text.includes("banned")) {
      return "Ce compte est suspendu. Contactez l'administration.";
    }
    if (status >= 500) return "Le service est momentanément indisponible. Réessayez dans quelques minutes.";
    return "Connexion impossible pour le moment. Réessayez dans quelques minutes.";
  }

  if (context === "signup") {
    if (code === "user_already_exists" || code === "email_exists" || text.includes("already registered") || text.includes("already been registered")) {
      return "Un compte existe déjà avec cette adresse e-mail. Connectez-vous, ou utilisez « Mot de passe oublié ».";
    }
    if (code === "weak_password" || text.includes("password should") || text.includes("password is too")) {
      return "Mot de passe trop faible : 8 caractères minimum, avec au moins un chiffre et un caractère spécial.";
    }
    if (code === "email_address_invalid" || text.includes("unable to validate email") || (text.includes("email address") && text.includes("invalid"))) {
      return "Adresse e-mail invalide. Vérifiez qu'elle est bien écrite (ex : nom@domaine.com).";
    }
    if (code === "signup_disabled" || text.includes("signups not allowed")) {
      return "Les inscriptions sont momentanément fermées. Réessayez plus tard.";
    }
    if (text.includes("error sending")) {
      return "L'e-mail de confirmation n'a pas pu être envoyé. Réessayez dans quelques minutes.";
    }
    if (raw === "" || raw === "{}" || text.includes("database error") || code === "unexpected_failure" || status >= 500) {
      return "Impossible de créer le compte. Le plus souvent, ce numéro de téléphone est déjà utilisé par un autre compte : utilisez un autre numéro, ou connectez-vous si c'est votre compte. Si le problème continue, contactez l'administration.";
    }
    return "Impossible de créer le compte pour le moment. Réessayez dans quelques minutes.";
  }

  if (context === "resend") {
    return "L'e-mail de confirmation n'a pas pu être renvoyé. Réessayez dans quelques minutes.";
  }

  return "La connexion avec Google a échoué. Réessayez.";
}

async function checkAuthRateLimit(action: "login" | "register"): Promise<{ allowed: boolean; message?: string }> {
  try {
    const response = await fetch("/api/security/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      return { allowed: false, message: data?.error || "Trop de tentatives. Réessayez dans quelques minutes." };
    }
    return { allowed: true };
  } catch {
    return { allowed: true };
  }
}

async function fetchProfileAfterLogin(supabase: NonNullable<ReturnType<typeof createClient>>): Promise<Profile | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase.from("profiles").select("*").eq("id", user.id).single();
  if (!data) return null;

  return {
    id: data.id,
    full_name: data.full_name,
    email: user.email ?? data.email ?? "",
    role: data.role,
    phone: data.phone,
    field_of_study: data.field_of_study,
    study_level: data.study_level,
    subscription_tier: data.subscription_tier,
    subscription_expires_at: data.subscription_expires_at,
    verification_status: data.verification_status,
    student_id_url: data.student_id_url,
    verification_note: data.verification_note,
    cgu_accepted_at: data.cgu_accepted_at,
    account_type: data.account_type === "personnel" ? "personnel" : "etudiant",
    profession: data.profession,
  };
}

/**
 * Inscription en deux temps : on choisit d'abord « Étudiant » (carte d'étudiant, filière, niveau)
 * ou « Personnel de l'UCAO » (profession à la place de la carte). Le choix ne donne aucun droit :
 * la carte ou la profession est vérifiée par un administrateur avant de pouvoir vendre.
 */
export function AuthForm({ mode, embedded = false }: { mode: "login" | "register"; embedded?: boolean }) {
  const [accountType, setAccountType] = useState<AccountType | null>(null);
  const staff = mode === "register" && accountType === STAFF_ACCOUNT_TYPE;
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [resending, setResending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  // Page où renvoyer la personne après connexion (ex. « Devenir vendeur »).
  const [nextPath, setNextPath] = useState<string | null>(null);

  // Change après chaque essai Google : nouveau nonce et bouton réinitialisé.
  const [googleAttempt, setGoogleAttempt] = useState(0);
  // Carte d'étudiant obligatoire ? Affichage seulement (le middleware décide côté serveur). true par défaut.
  const [cardRequired, setCardRequired] = useState(true);

  useEffect(() => {
    let active = true;
    void isStudentCardRequired().then((required) => {
      if (active) setCardRequired(required);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setNextPath(safeNextPath(params.get("next")));
    const profil = params.get("profil");
    if (profil === "etudiant" || profil === "personnel") setAccountType(profil);
    // Échec du retour OAuth (auth/callback) : jusqu'ici ce message n'était affiché nulle part.
    if (mode === "login" && params.get("error") === "oauth_callback") {
      setError(true);
      setMessage(friendlyAuthError({}, "oauth"));
    }
  }, [mode]);

  const switchHref = `${mode === "login" ? "/register" : "/login"}${nextPath ? `?next=${encodeURIComponent(nextPath)}` : ""}`;

  function chooseAccountType(type: AccountType | null) {
    setAccountType(type);
    setMessage("");
    setError(false);
  }

  async function signInWithGoogleCredential(credential: string, rawNonce: string) {
    const supabase = createClient();
    if (!supabase) {
      setError(true);
      setMessage("Le service est momentanément indisponible. Réessayez dans quelques minutes.");
      return;
    }
    if (CAPTCHA_ENABLED && !captchaToken) {
      setError(true);
      setMessage("Veuillez valider la vérification anti-robot avant de continuer.");
      return;
    }

    setSubmitting(true);
    setMessage("");
    const { error: idTokenError } = await supabase.auth.signInWithIdToken({
      provider: "google",
      token: credential,
      nonce: rawNonce,
      options: { captchaToken: captchaToken ?? undefined },
    });
    // Un jeton Turnstile ne sert qu'une fois, et un nonce aussi : on renouvelle les deux.
    if (CAPTCHA_ENABLED) {
      setCaptchaToken(null);
      setCaptchaReset((count) => count + 1);
    }
    setGoogleAttempt((count) => count + 1);

    if (idTokenError) {
      setSubmitting(false);
      setError(true);
      setMessage(friendlyAuthError(idTokenError, "oauth"));
      return;
    }

    const profile = await fetchProfileAfterLogin(supabase);
    setError(false);
    setMessage("Connexion réussie. Redirection...");
    // Un administrateur nommé n'a pas forcément de carte d'étudiant : pas d'étape « carte » pour lui.
    const [namedAdmin, googleCardRequired] = await Promise.all([amIAdmin(), isStudentCardRequired()]);
    // submitting reste vrai pendant la redirection pour éviter un second clic.
    // « Personnel de l'UCAO » choisi avant Google : l'étape suivante demande la profession, pas la carte.
    window.location.href = namedAdmin ? "/admin" : getGoogleLoginRedirect(profile, nextPath, googleCardRequired, staff);
  }

  function handleGoogleError() {
    setError(true);
    setMessage(friendlyAuthError({}, "oauth"));
    setGoogleAttempt((count) => count + 1);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") || "").trim();
    const name = String(form.get("name") || "").trim();
    const phone = String(form.get("phone") || "").trim();
    const password = String(form.get("password") || "");
    const fieldOfStudy = String(form.get("field_of_study") || "").trim();
    const studyLevel = String(form.get("study_level") || "").trim();
    const studentCard = form.get("student_card");
    const profession = String(form.get("profession") || "").trim();

    if (!EMAIL_PATTERN.test(email)) {
      setError(true);
      setMessage("Veuillez saisir une adresse email valide (ex : nom@domaine.com).");
      return;
    }

    if (mode === "register") {
      if (name.length < 2) {
        setError(true);
        setMessage("Veuillez saisir votre nom complet.");
        return;
      }
      if (!PASSWORD_PATTERN.test(password)) {
        setError(true);
        setMessage("Le mot de passe doit contenir au moins 8 caractères, un chiffre et un caractère spécial.");
        return;
      }
      if (!PHONE_PATTERN.test(phone)) {
        setError(true);
        setMessage("Le numéro de téléphone doit être au format +xxxxxxxxxxx (uniquement des chiffres après le +, sans espace).");
        return;
      }
      if (staff) {
        if (profession.length < 2 || profession.length > 80) {
          setError(true);
          setMessage("Indiquez votre profession (2 à 80 caractères).");
          return;
        }
      } else {
        if (!fieldOfStudy || !studyLevel) {
          setError(true);
          setMessage("Veuillez renseigner votre filière et votre niveau d'étude.");
          return;
        }
        const cardChosen = studentCard instanceof File && studentCard.size > 0;
        if (!cardChosen && cardRequired) {
          setError(true);
          setMessage("La photo de votre carte d'étudiant est obligatoire.");
          return;
        }
        // Une carte choisie est toujours contrôlée, même quand elle est facultative.
        if (cardChosen) {
          const imageError = validateImageFile(studentCard);
          if (imageError) {
            setError(true);
            setMessage(imageError);
            return;
          }
        }
      }
      if (!accepted) {
        setError(true);
        setMessage("Veuillez accepter les Conditions Générales d'Utilisation pour créer un compte.");
        return;
      }
    }

    const supabase = createClient();
    if (!supabase) {
      setError(true);
      setMessage("Le service est momentanément indisponible. Réessayez dans quelques minutes.");
      return;
    }

    if (CAPTCHA_ENABLED && !captchaToken) {
      setError(true);
      setMessage("Veuillez valider la vérification anti-robot avant de continuer.");
      return;
    }

    const rateCheck = await checkAuthRateLimit(mode);
    if (!rateCheck.allowed) {
      setError(true);
      setMessage(rateCheck.message || "Trop de tentatives.");
      return;
    }

    setSubmitting(true);
    try {
      if (mode === "login") {
        const { error: loginError } = await supabase.auth.signInWithPassword({ email, password, options: { captchaToken: captchaToken ?? undefined } });
        if (loginError) {
          setError(true);
          setMessage(friendlyAuthError(loginError, "login"));
          return;
        }
        const profile = await fetchProfileAfterLogin(supabase);
        const destination = profile ? getPostLoginRedirect(profile, nextPath) : nextPath ?? "/profil";
        setError(false);
        setMessage("Connexion réussie. Redirection...");
        window.setTimeout(() => {
          window.location.href = destination;
        }, 500);
        return;
      }

      const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
          captchaToken: captchaToken ?? undefined,
          data: staff
            ? { full_name: name, phone, account_type: STAFF_ACCOUNT_TYPE, profession }
            : {
                full_name: name,
                phone,
                field_of_study: fieldOfStudy,
                study_level: studyLevel,
              },
        },
      });
      if (!signUpError && signUpData.session && staff) {
        window.location.href = "/compte-personnel";
        return;
      }
      const hasCard = studentCard instanceof File && studentCard.size > 0;
      if (!signUpError && signUpData.session) {
        // Sans carte (facultative) : filière et niveau sont déjà enregistrés à l'inscription
        // (métadonnées recopiées par la base). Le middleware redemandera la carte si l'interrupteur repasse à « obligatoire ».
        if (hasCard) {
          const verification = await submitStudentVerification(studentCard, { phone, fieldOfStudy, studyLevel });
          if (verification.error) {
            setError(true);
            setMessage(verification.error);
            return;
          }
        }
        window.location.href = "/devenir-vendeur";
        return;
      }
      setError(Boolean(signUpError));
      setRegisteredEmail(signUpError ? "" : email);
      setMessage(
        signUpError
          ? friendlyAuthError(signUpError, "signup")
          : staff
            ? "Compte créé. Ouvrez le lien reçu par e-mail pour le confirmer. Votre profession sera ensuite vérifiée par un administrateur."
            : hasCard
              ? "Compte créé. Confirmez votre email, connectez-vous puis envoyez votre carte d'étudiant pour activer votre compte."
              : "Compte créé. Confirmez votre e-mail puis connectez-vous pour choisir votre palier.",
      );
    } catch {
      setError(true);
      setMessage("Une erreur inattendue est survenue. Vérifiez votre connexion puis réessayez.");
    } finally {
      setSubmitting(false);
      if (CAPTCHA_ENABLED) {
        setCaptchaToken(null);
        setCaptchaReset((count) => count + 1);
      }
    }
  }

  async function resendConfirmationEmail() {
    const email = registeredEmail;
    if (!email) return;

    const supabase = createClient();
    if (!supabase) {
      setError(true);
      setMessage("Le service est momentanément indisponible. Réessayez dans quelques minutes.");
      return;
    }

    if (CAPTCHA_ENABLED && !captchaToken) {
      setError(true);
      setMessage("Veuillez valider la vérification anti-robot, puis réessayez.");
      return;
    }

    setResending(true);
    const { error: resendError } = await supabase.auth.resend({ type: "signup", email, options: { captchaToken: captchaToken ?? undefined } });
    setResending(false);
    if (CAPTCHA_ENABLED) {
      setCaptchaToken(null);
      setCaptchaReset((count) => count + 1);
    }
    setError(Boolean(resendError));
    setMessage(resendError ? friendlyAuthError(resendError, "resend") : "L'email de confirmation a été renvoyé. Vérifiez aussi vos spams.");
  }

  // Inscription : on demande d'abord qui est la personne.
  if (mode === "register" && !accountType) {
    const chooser = (
      <main className="grid min-h-screen place-items-center bg-ucao-soft px-4 py-16 dark:bg-[#0a1628]">
        <div className="panel w-[min(520px,100%)] p-8">
          <Brand />
          <h1 className="mt-7 text-3xl font-medium">Créer un compte</h1>
          <p className="mb-6 text-ucao-muted dark:text-[#a8b8cc]">Vous êtes :</p>
          <div className="grid gap-3">
            <button
              type="button"
              onClick={() => chooseAccountType("etudiant")}
              className="flex items-center gap-4 rounded-ucao border border-ucao-line p-4 text-left transition hover:border-ucao-red hover:bg-ucao-red-soft/40 dark:border-[#263d5c] dark:hover:bg-[#1b2d47]"
            >
              <span className="grid size-12 shrink-0 place-items-center rounded-full bg-ucao-red-soft text-ucao-red"><GraduationCap size={24} aria-hidden="true" /></span>
              <span>
                <span className="block font-semibold">Étudiant(e) de l&apos;UCAO-UUT</span>
                <span className="block text-sm text-ucao-muted dark:text-[#a8b8cc]">
                  {cardRequired ? "La photo de votre carte d'étudiant sera demandée." : "La photo de votre carte d'étudiant est facultative pour le moment."}
                </span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => chooseAccountType("personnel")}
              className="flex items-center gap-4 rounded-ucao border border-ucao-line p-4 text-left transition hover:border-ucao-red hover:bg-ucao-red-soft/40 dark:border-[#263d5c] dark:hover:bg-[#1b2d47]"
            >
              <span className="grid size-12 shrink-0 place-items-center rounded-full bg-ucao-navy-soft text-ucao-navy dark:bg-[#142b4a] dark:text-white"><Users size={24} aria-hidden="true" /></span>
              <span>
                <span className="block font-semibold">Personnel de l&apos;UCAO</span>
                <span className="block text-sm text-ucao-muted dark:text-[#a8b8cc]">Enseignant, administration… Votre profession remplace la carte d&apos;étudiant.</span>
              </span>
            </button>
          </div>
          <Link className="mt-6 block text-center font-medium text-ucao-green dark:text-ucao-gold" href={switchHref}>J&apos;ai déjà un compte</Link>
        </div>
      </main>
    );
    return embedded ? chooser : <ThemeProvider>{chooser}</ThemeProvider>;
  }

  const formContent = (
    <main className="grid min-h-screen place-items-center bg-ucao-soft px-4 py-16 dark:bg-[#0a1628]">
      {/* method="post" : si l'on clique avant la fin du chargement de la page (connexion lente), le navigateur
          envoie le formulaire lui-même. En GET (valeur par défaut), l'e-mail et le mot de passe partiraient
          dans l'adresse, donc dans l'historique et les journaux. En POST, ils restent dans le corps chiffré. */}
      <form className="panel w-[min(520px,100%)] p-8" method="post" onSubmit={submit} noValidate>
        <Link
          className="mb-5 inline-flex size-10 items-center justify-center rounded-ucao text-ucao-ink transition-colors hover:bg-ucao-soft dark:text-white dark:hover:bg-white/10"
          href="/"
          aria-label="Retourner à l'accueil"
          title="Retour à l'accueil"
        >
          <ArrowLeft size={20} />
        </Link>
        <Brand />
        <h1 className="mt-7 text-3xl font-medium">{mode === "login" ? "Connexion" : staff ? "Créer un compte personnel UCAO" : "Créer un compte étudiant"}</h1>
        <p className="mb-5 text-ucao-muted dark:text-[#a8b8cc]">
          {staff
            ? "Pas de carte d'étudiant : indiquez votre profession. Un administrateur la vérifie avant que vous puissiez vendre."
            : mode === "login"
            ? "Accédez à votre espace après validation de votre carte d'étudiant."
            : "Réservé aux étudiants UCAO-UUT. La photo de votre carte d'étudiant est obligatoire après la confirmation de l'email pour activer le compte."}
        </p>
        {mode === "register" && (
          <button className="mb-4 text-sm font-medium text-ucao-red underline-offset-4 hover:underline" type="button" onClick={() => chooseAccountType(null)}>
            ← Changer : je suis {staff ? "étudiant(e)" : "membre du personnel"}
          </button>
        )}
        {mode === "register" && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1">
                Nom complet
                <input className="input-field" name="name" required minLength={2} maxLength={100} />
              </label>
              <label className="grid gap-1">
                Email
                <input className="input-field" name="email" type="email" required autoComplete="email" />
              </label>
            </div>
            <label className="mt-4 grid gap-1">
              Téléphone
              <input
                className="input-field"
                name="phone"
                type="tel"
                placeholder="+22892982926"
                pattern="\+\d{8,15}"
                required
              />
              <span className="text-xs text-ucao-muted dark:text-[#a8b8cc]">
                Format obligatoire : +suivi uniquement de chiffres, sans espace (ex : +22892982926).
              </span>
            </label>
            {staff ? (
              <label className="mt-4 grid gap-1">
                Profession
                <input className="input-field" name="profession" required minLength={2} maxLength={80} placeholder="Ex. Enseignant en droit, Secrétaire de la scolarité" />
                <span className="text-xs text-ucao-muted dark:text-[#a8b8cc]">Vérifiée par un administrateur avant que vous puissiez vendre.</span>
              </label>
            ) : (
              <>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <label className="grid gap-1">Filière<input className="input-field" name="field_of_study" required placeholder="Ex. Informatique" /></label>
                  <label className="grid gap-1">Niveau d&apos;étude<input className="input-field" name="study_level" required placeholder="Ex. Licence 2" /></label>
                </div>
                <label className="mt-4 grid gap-1">
                  {cardRequired ? "Photo de la carte d'étudiant" : "Photo de la carte d'étudiant (facultatif pour le moment)"}
                  <input className="input-field py-2" name="student_card" type="file" accept="image/jpeg,image/png,image/webp,image/avif" required={cardRequired} />
                  <span className="text-xs text-ucao-muted dark:text-[#a8b8cc]">Photo nette, recto visible. JPG, PNG, WebP ou AVIF, 5 Mo maximum.</span>
                </label>
              </>
            )}
          </>
        )}
        {mode === "login" && (
          <label className="grid gap-1">
            Email
            <input className="input-field" name="email" type="email" required autoComplete="email" />
          </label>
        )}
        <label className="mt-4 grid gap-1">
          Mot de passe
          <span className="relative">
            <input
              className="input-field pr-12"
              name="password"
              type={showPassword ? "text" : "password"}
              required
              minLength={8}
              pattern={mode === "register" ? "(?=.*\\d)(?=.*[^A-Za-z0-9]).{8,}" : undefined}
              title={mode === "register" ? "8 caractères minimum, avec au moins un chiffre et un caractère spécial." : undefined}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
            />
            <button
              className="absolute right-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-ucao text-ucao-muted hover:bg-ucao-soft dark:hover:bg-white/10"
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
              title={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </span>
          {mode === "register" && (
            <span className="text-xs text-ucao-muted dark:text-[#a8b8cc]">
              8 caractères minimum, avec au moins un chiffre et un caractère spécial.
            </span>
          )}
        </label>
        {mode === "login" && (
          <Link className="mt-2 block text-right text-sm font-medium text-ucao-red hover:underline" href="/mot-de-passe-oublie">
            Mot de passe oublié ?
          </Link>
        )}
        {mode === "register" && (
          <label className="mt-4 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
            <span>
              J&apos;accepte les{" "}
              <a className="font-medium text-ucao-red underline" href="/conditions-generales" target="_blank" rel="noopener noreferrer">
                Conditions Générales d&apos;Utilisation
              </a>{" "}
              et la{" "}
              <a className="font-medium text-ucao-red underline" href="/politique-confidentialite" target="_blank" rel="noopener noreferrer">
                Politique de confidentialité
              </a>
              .
            </span>
          </label>
        )}
        {message && <div className={`notice ${error ? "notice-error" : ""} mt-4`}>{message}</div>}
        {mode === "register" && registeredEmail && !error && (
          <button className="btn btn-ghost mt-3 w-full" type="button" onClick={resendConfirmationEmail} disabled={resending}>
            {resending ? "Renvoi en cours..." : "Renvoyer l'email de confirmation"}
          </button>
        )}
        {CAPTCHA_ENABLED && (
          <TurnstileWidget className="mt-5" action={mode} onToken={setCaptchaToken} resetKey={captchaReset} />
        )}
        <button className="btn btn-primary mt-5 w-full" type="submit" disabled={submitting}>
          {mode === "login" ? <LogIn size={18} /> : <UserPlus size={18} />}
          {submitting ? "Veuillez patienter..." : mode === "login" ? "Se connecter" : "Créer mon compte"}
        </button>
        {/* Première connexion Google : l'étape suivante (/verification-carte) demande la carte d'étudiant,
            ou la profession si « Personnel de l'UCAO » a été choisi. */}
        <div className="my-4 flex items-center gap-3 text-xs text-ucao-muted before:h-px before:flex-1 before:bg-ucao-line after:h-px after:flex-1 after:bg-ucao-line">ou</div>
        <GoogleSignInButton
          mode={mode}
          ready={!submitting && (!CAPTCHA_ENABLED || Boolean(captchaToken))}
          notReadyMessage={submitting ? "Veuillez patienter..." : "Valide d'abord la vérification anti-robot ci-dessus pour continuer avec Google."}
          resetKey={googleAttempt}
          onCredential={signInWithGoogleCredential}
          onError={handleGoogleError}
        />
        <Link className="mt-5 block text-center font-medium text-ucao-green dark:text-ucao-gold" href={switchHref}>
          {mode === "login" ? "Créer un compte" : "J'ai déjà un compte"}
        </Link>
      </form>
    </main>
  );

  if (embedded) return formContent;
  return <ThemeProvider>{formContent}</ThemeProvider>;
}