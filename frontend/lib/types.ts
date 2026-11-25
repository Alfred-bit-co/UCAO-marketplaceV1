// ============================================
// RÔLE (statut) — séparé du palier d'abonnement
// ============================================
export type UserRole = "ACHETEUR" | "VENDEUR" | "ADMIN";

export type VerificationStatus = "pending" | "approved" | "rejected";

// ============================================
// PALIER D'ABONNEMENT — uniquement pertinent pour un VENDEUR
// ============================================
export type SubscriptionTier = "STANDARD" | "PREMIUM" | "VIP";

export type Seller = {
  id?: string;
  name: string;
  email?: string;
  role: UserRole;
  phone?: string;
  subscription_tier?: SubscriptionTier | null;
};

export type Product = {
  id: string | number;
  name: string;
  description?: string;
  price: number;
  category: ProductCategory;
  images?: ProductImage[];
  image_url?: string | null;
  user_id?: string;
  stand_id?: string | null;
  seller?: Seller | null;
  seller_tier?: SubscriptionTier | null;
  created_at?: string;
};

export type ProductImage = {
  url: string;
  position: number;
};

export type StandCategory =
  | "alimentation"
  | "mode-accessoires"
  | "informatique"
  | "services"
  | "education"
  | "sante-bien-etre"
  | "autres";

export type StandContactMode =
  | "sur_place"
  | "reservation"
  | "livraison"
  | "sur_commande"
  | "en_ligne"
  | "rendez_vous";

export type Stand = {
  id: string | number;
  name: string;
  description: string;
  banner_url?: string | null;
  logo_url?: string | null;
  category?: StandCategory;
  // Numéro WhatsApp du stand (format +22890123456), saisi volontairement par le vendeur : il est PUBLIC.
  whatsapp_phone?: string | null;
  contact_modes?: StandContactMode[];
  user_id?: string;
  seller?: Seller | null;
  seller_tier?: SubscriptionTier | null;
  // Conservé uniquement pour les données de démonstration : un stand n'affiche plus de produits.
  products?: Product[];
  status?: "pending" | "approved" | "rejected";
  created_at?: string;
};

// ============================================
// CLUBS DU CAMPUS (tables clubs, club_sessions, club_announcements)
// ============================================
export type Club = {
  id: string;
  name: string;
  short_description: string | null;
  // Chemin local (/images/clubs/xxx.jpg) ou URL publique du stockage.
  banner_url: string | null;
  external_url: string | null;
  // Couleur du club dans le calendrier (#RRGGBB, unique parmi les clubs non supprimés).
  color: string;
  // Numéro WhatsApp du responsable (+22890123456), null = « Contact bientôt disponible ».
  whatsapp: string | null;
  sort_order: number;
  // false = club caché du public (visible seulement par les gestionnaires).
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
  deleted_at?: string | null;
};

/** Séance hebdomadaire d'un club (se répète chaque semaine). */
export type ClubSession = {
  id: string;
  club_id: string;
  // 1 = lundi … 7 = dimanche
  day_of_week: number;
  // Format HH:MM:SS (heure locale du campus).
  start_time: string;
  end_time: string;
  // Précision du lieu (le lieu général est toujours l'université).
  location_detail: string | null;
  activity: string | null;
};

export type ClubAnnouncement = {
  id: string;
  // null = annonce générale pour tous les clubs.
  club_id: string | null;
  title: string;
  body: string;
  event_at: string | null;
  is_pinned: boolean;
  created_at: string;
};

/** Club supprimé (réversible), vu par l'administrateur. */
export type DeletedClub = {
  id: string;
  name: string;
  color: string;
  deleted_at: string;
  deleted_by_name: string | null;
  sessions_count: number;
};

export type ClubManager = {
  user_id: string;
  full_name: string | null;
  email: string | null;
  added_at: string;
};

/** Ligne de l'onglet « Équipe » de l'espace clubs (fonction club_list_team). */
export type ClubTeamMember = {
  user_id: string;
  full_name: string | null;
  email: string | null;
  profession: string | null;
  signed_up_at: string;
  is_manager: boolean;
  added_at: string | null;
  /** Vrai si la personne connectée peut lui retirer l'accès (elle l'a ajoutée, ou c'est l'admin). */
  can_remove: boolean;
  is_me: boolean;
};

export type ProductCategory =
  | "nourriture"
  | "vetements"
  | "numerique"
  | "livres"
  | "services";

export type PaginatedResult<T> = {
  items: T[];
  page: number;
  pages: number;
  total: number;
  // true : la source de données est injoignable (l'affichage doit le dire, sans montrer de données de démonstration).
  unavailable?: boolean;
};

export type Order = {
  id: string;
  user_id: string;
  amount: number;
  status: "pending" | "paid" | "failed" | "cancelled";
  fedapay_transaction_id?: string;
  items: OrderItem[];
  created_at?: string;
};

export type OrderItem = {
  id: string;
  product_id: string;
  quantity: number;
  unit_price: number;
  product?: {
    name: string;
    category: ProductCategory;
  } | null;
};

export type Profile = {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  phone?: string | null;
  field_of_study?: string | null;
  study_level?: string | null;
  subscription_tier?: SubscriptionTier | null;
  subscription_activated_at?: string | null;
  subscription_expires_at?: string | null;
  // Date de fin de l'essai gratuit (null = pas d'essai). Écrite uniquement par la fonction SQL start_trial.
  trial_ends_at?: string | null;
  verification_status?: VerificationStatus;
  student_id_url?: string | null;
  verification_note?: string | null;
  cgu_accepted_at?: string | null;
  // Choisi à l'inscription. « personnel » : profession vérifiée par un admin à la place de la carte.
  account_type?: "etudiant" | "personnel";
  profession?: string | null;
  // false = compte suspendu par un administrateur (ne bloque ni connexion ni navigation,
  // seulement les nouvelles publications). Absent/true = compte normal.
  is_active?: boolean;
  stands_count?: number;
  products_count?: number;
  created_at?: string;
};

// ============================================
// HISTORIQUE DES PAIEMENTS D'ABONNEMENT
// ============================================
export type SubscriptionPayment = {
  id: string;
  user_id: string;
  tier: SubscriptionTier;
  amount: number;
  fedapay_transaction_id?: string | null;
  status: "pending" | "paid" | "failed" | "cancelled";
  created_at: string;
};

/** Longueur maximale de la description d'un produit (la carte n'en montre que 2 lignes, la fiche la montre en entier). */
export const PRODUCT_DESCRIPTION_MAX = 350;

/** Message d'erreur si la description est vide ou trop longue, sinon null. */
export function productDescriptionError(description: string): string | null {
  const length = description.trim().length;
  if (length === 0) return "Ajoutez une description à votre produit.";
  if (length > PRODUCT_DESCRIPTION_MAX) {
    return `La description ne doit pas dépasser ${PRODUCT_DESCRIPTION_MAX} caractères (actuellement ${length}). Raccourcissez-la.`;
  }
  return null;
}

export const PRODUCT_CATEGORIES: { value: ProductCategory | "tous"; label: string }[] = [
  { value: "tous", label: "Tous" },
  { value: "nourriture", label: "Nourriture" },
  { value: "vetements", label: "Vêtements" },
  { value: "numerique", label: "Numérique" },
  { value: "livres", label: "Livres" },
  { value: "services", label: "Services" },
];

// Priorité d'affichage dans le catalogue : VIP en premier, puis PREMIUM, puis STANDARD.
// Un profil sans palier (ex: pas encore vendeur) tombe en dernier.
export const TIER_PRIORITY: Record<SubscriptionTier, number> = {
  VIP: 1,
  PREMIUM: 2,
  STANDARD: 3,
};

// Grille tarifaire (doit rester synchronisée avec les fonctions SQL tier_price / tier_product_limit /
// tier_stand_limit / tier_image_limit). STANDARD est gratuit (price 0) : il s'active par la RPC
// claim_free_standard, jamais par le paiement.
export const SUBSCRIPTION_PLANS: {
  tier: SubscriptionTier;
  price: number;
  productLimit: number;
  standLimit: number;
  /** Photos visibles par produit. */
  imageLimit: number;
  recommended?: boolean;
}[] = [
  { tier: "STANDARD", price: 0, productLimit: 5, standLimit: 0, imageLimit: 1 },
  { tier: "PREMIUM", price: 1500, productLimit: 10, standLimit: 1, imageLimit: 5, recommended: true },
  { tier: "VIP", price: 5000, productLimit: 30, standLimit: 5, imageLimit: 5 },
];

/** Photos par produit selon le palier (1 en STANDARD ou sans palier, 5 en PREMIUM/VIP). */
export function getImageLimit(tier: SubscriptionTier | null | undefined): number {
  return SUBSCRIPTION_PLANS.find((plan) => plan.tier === tier)?.imageLimit ?? 1;
}

/** Prix affiché : « Gratuit » pour 0, sinon « 1 500 FCFA ». */
export function formatPlanPrice(price: number): string {
  return price > 0 ? `${price.toLocaleString("fr-FR")} FCFA` : "Gratuit";
}

/** Produits au-delà de la limite du palier : la base ne montre au public que les plus récents. */
export function hiddenProductCount(productCount: number, productLimit: number): number {
  return Math.max(0, productCount - Math.max(0, productLimit));
}