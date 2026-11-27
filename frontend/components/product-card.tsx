import Image from "next/image";
import Link from "next/link";
import { Clock3, MessageCircle, Package } from "@/lib/icons";
import { ContactLink } from "@/components/contact-link";
import { LikeButton } from "@/components/like-button";
import { PRODUCT_CATEGORIES } from "@/lib/types";
import type { Product, SubscriptionTier } from "@/lib/types";

type ProductCardProps = {
  product: Product;
  /** Affiche la description (à partir de la taille tablette). Absent = pas de description. */
  showDescription?: boolean;
  /** Affiche le bouton « Contacter » (WhatsApp). Vrai par défaut. */
  showContact?: boolean;
  /** Vrai pour les premières cartes visibles de la page (chargement prioritaire de l'image). */
  priority?: boolean;
  /**
   * Mosaïque façon Pinterest sur téléphone : l'image garde ses proportions, pas de cadre,
   * titre et prix dessous, bouton WhatsApp rond. Inchangé à partir de la taille tablette.
   */
  masonry?: boolean;
  className?: string;
  style?: React.CSSProperties;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TIER_BADGES: Partial<Record<SubscriptionTier, { label: string; className: string }>> = {
  VIP: { label: "VIP", className: "bg-amber-100 text-amber-900 ring-1 ring-amber-300" },
  PREMIUM: { label: "Premium", className: "bg-ucao-navy text-white" },
};

function formatPrice(value: number) {
  return value.toLocaleString("fr-FR");
}

function initials(name: string) {
  return name.split(" ").filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "V";
}

/** « il y a 8 min », « il y a 3 h », « il y a 2 j »… */
function timeAgo(iso?: string): string | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return null;
  const minutes = Math.max(Math.floor((Date.now() - time) / 60000), 0);
  if (minutes < 1) return "À l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `il y a ${days} j`;
  const months = Math.floor(days / 30);
  if (months < 12) return `il y a ${months} mois`;
  const years = Math.floor(months / 12);
  return `il y a ${years} an${years > 1 ? "s" : ""}`;
}

/** Lien WhatsApp avec un message prérempli, ou null si le vendeur n'a pas de numéro exploitable. */
function whatsappUrl(product: Product): string | null {
  let digits = (product.seller?.phone ?? "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 8) digits = `228${digits}`; // numéro local togolais sans indicatif
  if (digits.length < 10) return null;

  const message = `Bonjour, je suis intéressé(e) par « ${product.name} » (${formatPrice(product.price)} FCFA) vu sur UCAO Marketplace.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

/**
 * Carte de produit, pensée pour une grille de 2 colonnes sur téléphone
 * (image carrée, heure de publication, cœur à cheval sur le bas de l'image,
 * prix, titre, catégorie, vendeur avec son badge de palier).
 */
export function ProductCard({
  product,
  showDescription = false,
  showContact = true,
  priority = false,
  masonry = false,
  className = "",
  style,
}: ProductCardProps) {
  const id = String(product.id);
  const href = `/products/${id}`;
  const tier = product.seller_tier ?? product.seller?.subscription_tier ?? null;
  const badge = tier ? TIER_BADGES[tier] : undefined;
  const categoryLabel = PRODUCT_CATEGORIES.find((category) => category.value === product.category)?.label ?? product.category;
  const contactUrl = showContact ? whatsappUrl(product) : null;
  const published = timeAgo(product.created_at);
  const sellerName = product.seller?.name;
  // Les produits de démonstration n'ont pas d'identifiant UUID : pas de likes pour eux.
  const canLike = UUID_PATTERN.test(id);

  // Les classes ne sont pas fusionnées (pas de tailwind-merge) : une liste complète par mode.
  const articleClasses = masonry
    ? "group relative flex min-w-0 flex-col transition duration-300 sm:h-full sm:rounded-2xl sm:bg-white sm:shadow-[0_6px_20px_-12px_rgba(24,36,95,0.35)] sm:ring-1 sm:ring-black/5 sm:motion-safe:hover:-translate-y-1 sm:hover:shadow-[0_18px_40px_-16px_rgba(24,36,95,0.45)] sm:dark:bg-[#10233b] sm:dark:ring-white/10"
    : "group relative flex h-full min-w-0 flex-col rounded-2xl bg-white shadow-[0_6px_20px_-12px_rgba(24,36,95,0.35)] ring-1 ring-black/5 transition duration-300 motion-safe:hover:-translate-y-1 hover:shadow-[0_18px_40px_-16px_rgba(24,36,95,0.45)] dark:bg-[#10233b] dark:ring-white/10";
  const mediaClasses = masonry
    ? "relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#e6eafa] to-[#c9d1ee] sm:aspect-square sm:rounded-b-none dark:from-[#132238] dark:to-[#1a304b]"
    : "relative aspect-square overflow-hidden rounded-t-2xl bg-gradient-to-br from-[#e6eafa] to-[#c9d1ee] dark:from-[#132238] dark:to-[#1a304b]";

  return (
    <article
      className={`${articleClasses} ${className}`}
      style={style}
    >
      {/* Image : le conteneur n'est pas coupé pour que le cœur puisse dépasser sur le contenu */}
      <div className="relative">
        <div className={mediaClasses}>
          <Link
            href={href}
            className={masonry ? "block sm:absolute sm:inset-0" : "absolute inset-0 block"}
            aria-label={`Voir ${product.name}`}
            tabIndex={-1}
          >
            {product.image_url && masonry ? (
              // Téléphone : hauteur naturelle de la photo (bornée entre 120 et 340 px), carré à partir
              // de la tablette. width/height ne servent qu'à réserver une place carrée avant le chargement.
              <Image
                src={product.image_url}
                alt={product.name}
                width={480}
                height={480}
                priority={priority}
                sizes="(min-width: 1280px) 20vw, (min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
                className="block h-auto max-h-[340px] min-h-[120px] w-full object-cover transition duration-500 motion-safe:group-hover:scale-105 sm:absolute sm:inset-0 sm:h-full sm:max-h-none sm:min-h-0"
              />
            ) : product.image_url ? (
              <Image
                src={product.image_url}
                alt={product.name}
                fill
                priority={priority}
                sizes="(min-width: 1280px) 20vw, (min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
                className="object-cover transition duration-500 motion-safe:group-hover:scale-105"
              />
            ) : (
              <span
                className={
                  masonry
                    ? "grid aspect-[4/5] place-items-center text-ucao-muted sm:absolute sm:inset-0 sm:aspect-auto"
                    : "absolute inset-0 grid place-items-center text-ucao-muted"
                }
              >
                <Package size={36} aria-hidden="true" />
              </span>
            )}
          </Link>

          <span className={`pointer-events-none absolute left-2 top-2 ${masonry ? "hidden sm:block" : ""} max-w-[calc(100%-1rem)] truncate rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-ucao-navy shadow-sm backdrop-blur sm:text-[11px] dark:bg-[#0b1c31]/85 dark:text-white`}>
            {categoryLabel}
          </span>

          {published && (
            // Mosaïque : rien sur la photo côté téléphone, à part le cœur.
            <span className={`pointer-events-none absolute bottom-2 left-2 ${masonry ? "hidden sm:inline-flex" : "hidden sm:inline-flex inline-flex"} items-center gap-1 rounded-full bg-black/55 px-2 py-1 text-[11px] font-medium text-white backdrop-blur`}>
              <Clock3 size={12} aria-hidden="true" />
              <span suppressHydrationWarning>{published}</span>
            </span>
          )}
        </div>

        {canLike && (
          <LikeButton
            productId={id}
            className={
              masonry
                ? "absolute bottom-2 right-2 z-10 sm:bottom-0 sm:right-3 sm:translate-y-1/2"
                : "absolute bottom-0 right-3 z-10 translate-y-1/2"
            }
          />
        )}
      </div>

      {/* Contenu */}
      <div className={masonry ? "flex flex-1 flex-col px-1 pt-2 sm:p-3 sm:pt-5" : "flex flex-1 flex-col px-2.5 pb-2.5 pt-4 sm:p-3 sm:pt-5"}>
        <h3 className={`line-clamp-2 ${masonry ? "sm:min-h-[2.5em]" : "min-h-[2.5em]"} text-[13px] font-semibold leading-tight text-ucao-ink sm:text-sm dark:text-white`}>
          <Link href={href} className="hover:underline focus-visible:underline">
            {product.name}
          </Link>
        </h3>

        <div className="mt-1 flex items-center gap-2">
          <p className="min-w-0 flex-1 text-base font-extrabold leading-tight text-ucao-red dark:text-[#f0b429]">
            {formatPrice(product.price)} <span className="text-[11px] font-semibold">FCFA</span>
          </p>
          {masonry && contactUrl && (
            // Téléphone : petit bouton rond à la place du grand bouton « Contacter ».
            <ContactLink
              productId={id}
              className="grid size-8 shrink-0 place-items-center rounded-full bg-ucao-red text-white sm:hidden"
              href={contactUrl}
              ariaLabel={`Contacter le vendeur de ${product.name} sur WhatsApp`}
            >
              <MessageCircle size={15} aria-hidden="true" />
            </ContactLink>
          )}
        </div>

        {showDescription && product.description && (
          // « hidden sm:block » sur le même élément annulait la coupure (line-clamp a besoin de son propre
          // display) : la description s'affichait en entier. Le conteneur gère l'affichage, le paragraphe la coupure.
          <div className="mt-1.5 hidden sm:block">
            <p className="line-clamp-2 break-words text-[13px] leading-5 text-ucao-muted dark:text-[#a8b8cc]" title={product.description}>{product.description}</p>
          </div>
        )}

        <div className="mt-auto">
          {sellerName && (
            <div className={`mt-2 ${masonry ? "hidden sm:flex" : "flex"} items-center gap-1.5 sm:mt-2.5 sm:gap-2 sm:border-t sm:border-ucao-line sm:pt-2 dark:sm:border-[#263d5c]`}>
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-ucao-navy text-[9px] font-bold text-white sm:size-6 sm:text-[10px]" aria-hidden="true">
                {initials(sellerName)}
              </span>
              <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-ucao-muted sm:text-xs sm:font-semibold dark:text-[#a8b8cc]">{sellerName}</span>
              {badge && (
                <span className={`shrink-0 rounded-md px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide sm:px-1.5 sm:text-[10px] ${badge.className}`}>
                  {badge.label}
                </span>
              )}
            </div>
          )}

          {showContact &&
            (contactUrl ? (
              <ContactLink
                productId={id}
                className={`btn btn-primary ${masonry ? "hidden sm:inline-flex" : ""} mt-2 min-h-9 w-full gap-1.5 rounded-full px-3 text-xs shadow-none sm:mt-2.5 sm:rounded-ucao sm:text-sm sm:shadow-[0_14px_28px_rgba(122,30,45,0.28)]`}
                href={contactUrl}
                ariaLabel={`Contacter le vendeur de ${product.name} sur WhatsApp`}
              >
                <MessageCircle size={14} aria-hidden="true" /> Contacter
              </ContactLink>
            ) : (
              // Vendeur sans numéro : aucun lien WhatsApp (ni vers un autre numéro, ni vers la plateforme).
              <button
                className={`btn btn-ghost ${masonry ? "hidden sm:inline-flex" : ""} mt-2 min-h-9 w-full rounded-full px-3 text-[11px] sm:mt-2.5 sm:rounded-ucao sm:text-sm`}
                type="button"
                disabled
                title="Ce vendeur n'a pas encore ajouté son numéro WhatsApp"
              >
                Contact indisponible
              </button>
            ))}
        </div>
      </div>
    </article>
  );
}