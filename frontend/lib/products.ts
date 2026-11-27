import { friendlyError } from "./errors";
import { createClient, isSupabaseConfigured } from "./supabase";
import { getPublicProfiles, toSeller, type PublicProfile } from "./public-profiles";
import { PRODUCTS_PER_PAGE, DEMO_PRODUCTS } from "./constants";
import { isTrustedMediaUrl } from "./media";
import { escapeIlike } from "./utils";
import type { PaginatedResult, Product, ProductCategory, ProductImage } from "./types";
import { TIER_PRIORITY, productDescriptionError } from "./types";
import { withPageRefresh } from "./page-refresh";

type ProductImageRow = {
  url: string;
  position: number;
};

type ProductRow = {
  id: string;
  name: string;
  description: string;
  price: number;
  category: ProductCategory;
  product_images?: ProductImageRow[] | null;
  user_id: string;
  stand_id: string | null;
  created_at: string;
};

type SupabaseClient = NonNullable<ReturnType<typeof createClient>>;

type CatalogFilters = {
  search?: string;
  category?: string;
};

function sortImages(images?: ProductImageRow[] | null): ProductImage[] {
  // Seules les images de notre stockage sont affichées (l'adresse est du texte libre en base).
  return [...(images ?? [])].filter((image) => isTrustedMediaUrl(image.url)).sort((a, b) => a.position - b.position);
}

function mapProduct(row: ProductRow, profile?: PublicProfile): Product {
  const images = sortImages(row.product_images);
  const tier = profile?.subscription_tier ?? null;

  return {
    id: row.id,
    name: row.name,
    description: row.description,
    price: row.price,
    category: row.category,
    images,
    image_url: images[0]?.url ?? null,
    user_id: row.user_id,
    stand_id: row.stand_id,
    created_at: row.created_at,
    seller: toSeller(profile),
    seller_tier: tier,
  };
}

async function mapProducts(rows: ProductRow[]): Promise<Product[]> {
  const profiles = await getPublicProfiles(rows.map((row) => row.user_id));
  return rows.map((row) => mapProduct(row, profiles.get(row.user_id)));
}

function filterDemoProducts(
  page: number,
  perPage: number,
  search?: string,
  category?: string,
): PaginatedResult<Product> {
  const query = (search ?? "").trim().toLowerCase();
  const filtered = DEMO_PRODUCTS.filter((product) => {
    const haystack = `${product.name} ${product.seller?.name ?? ""} ${product.category}`.toLowerCase();
    const matchesSearch = !query || haystack.includes(query);
    const matchesCategory = !category || category === "tous" || product.category === category;
    return matchesSearch && matchesCategory;
  }).sort(
    (a, b) =>
      TIER_PRIORITY[a.seller_tier ?? "STANDARD"] - TIER_PRIORITY[b.seller_tier ?? "STANDARD"],
  );

  const start = (page - 1) * perPage;
  const items = filtered.slice(start, start + perPage);

  return {
    items,
    page,
    pages: Math.max(Math.ceil(filtered.length / perPage), 1),
    total: filtered.length,
  };
}

/**
 * Classement GLOBAL du catalogue : la vue catalog_products trie tous les produits visibles
 * par palier du vendeur (VIP, puis Premium, puis Standard) puis par date décroissante,
 * AVANT la pagination. Sans cela, la page 1 ne contenait que les produits les plus récents
 * (souvent ceux d'un seul vendeur) et le tri par palier n'agissait qu'à l'intérieur de la page.
 *
 * Retourne null en cas d'erreur pour permettre un repli (voir getProducts).
 */
async function getRankedProductIds(
  supabase: SupabaseClient,
  filters: CatalogFilters,
  from: number,
  to: number,
): Promise<{ ids: string[]; total: number } | null> {
  let query = supabase.from("catalog_products").select("id", { count: "exact" });

  if (filters.category && filters.category !== "tous") {
    query = query.eq("category", filters.category);
  }
  if (filters.search?.trim()) {
    const term = escapeIlike(filters.search.trim());
    query = query.or(`name.ilike.%${term}%,description.ilike.%${term}%`);
  }

  const { data, error, count } = await query
    .order("tier_rank", { ascending: true })
    .order("created_at", { ascending: false })
    .order("id", { ascending: true })
    .range(from, to);

  if (error || !data) {
    console.error("SUPABASE ERROR (getRankedProductIds):", error);
    return null;
  }

  const ids = (data as { id: string }[]).map((row) => row.id);
  return { ids, total: count ?? ids.length };
}

export async function getProducts(options?: {
  page?: number;
  perPage?: number;
  search?: string;
  category?: string;
}): Promise<PaginatedResult<Product>> {
  const page = options?.page ?? 1;
  const perPage = options?.perPage ?? PRODUCTS_PER_PAGE;

  if (!isSupabaseConfigured()) {
    return filterDemoProducts(page, perPage, options?.search, options?.category);
  }

  const supabase = createClient();
  if (!supabase) {
    return filterDemoProducts(page, perPage, options?.search, options?.category);
  }

  const from = (page - 1) * perPage;
  const to = from + perPage - 1;

  // 1) Voie principale : classement global par palier, puis pagination.
  const ranked = await getRankedProductIds(
    supabase,
    { search: options?.search, category: options?.category },
    from,
    to,
  );

  if (ranked) {
    const pages = Math.max(Math.ceil(ranked.total / perPage), 1);

    if (ranked.ids.length === 0) {
      return { items: [], page, pages, total: ranked.total };
    }

    const { data, error } = await supabase
      .from("products")
      .select("*, product_images(url, position)")
      .in("id", ranked.ids);

    if (!error && data) {
      const position = new Map(ranked.ids.map((id, index) => [id, index]));
      const ordered = [...(data as ProductRow[])].sort(
        (a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0),
      );
      return { items: await mapProducts(ordered), page, pages, total: ranked.total };
    }

    console.error("SUPABASE ERROR (getProducts, détails des produits):", error);
  }

  // 2) Repli : ancienne méthode (par date, tri par palier dans la page seulement).
  let query = supabase
    .from("products")
    .select(
      "*, product_images(url, position)",
      { count: "exact" },
    );

  if (options?.category && options.category !== "tous") {
    query = query.eq("category", options.category);
  }
  if (options?.search?.trim()) {
    const term = escapeIlike(options.search.trim());
    query = query.or(`name.ilike.%${term}%,description.ilike.%${term}%`);
  }

  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .range(from, to);

  if (error || !data) {
    console.error("SUPABASE ERROR (getProducts):", error);
    return filterDemoProducts(page, perPage, options?.search, options?.category);
  }

  const total = count ?? data.length;
  const items = (await mapProducts(data as ProductRow[]))
    .sort((a, b) => TIER_PRIORITY[a.seller_tier ?? "STANDARD"] - TIER_PRIORITY[b.seller_tier ?? "STANDARD"]);

  return {
    items,
    page,
    pages: Math.max(Math.ceil(total / perPage), 1),
    total,
  };
}

export async function getProductById(id: string): Promise<Product | null> {
  if (!isSupabaseConfigured()) {
    return DEMO_PRODUCTS.find((p) => String(p.id) === id) ?? null;
  }

  const supabase = createClient();
  if (!supabase) {
    return DEMO_PRODUCTS.find((p) => String(p.id) === id) ?? null;
  }

  const { data, error } = await supabase
    .from("products")
    .select("*, product_images(url, position)")
    .eq("id", id)
    .single();

  if (error || !data) {
    console.error("SUPABASE ERROR (getProductById):", error);
    return null;
  }

  return (await mapProducts([data as ProductRow]))[0] ?? null;
}

type LikeStatRow = { product_id: string; like_count: number };
type VisibleProductRow = { id: string; created_at: string };

/**
 * Classe les produits visibles par nombre de likes (du plus aimé au moins aimé),
 * à égalité le plus récent d'abord. Les produits sans like ou non visibles sont écartés.
 */
export function rankMostLiked(
  stats: LikeStatRow[],
  visible: VisibleProductRow[],
  limit: number,
): string[] {
  const createdAt = new Map(visible.map((row) => [row.id, row.created_at]));
  return stats
    .filter((row) => row.like_count > 0 && createdAt.has(row.product_id))
    .sort(
      (a, b) =>
        b.like_count - a.like_count ||
        (createdAt.get(b.product_id) ?? "").localeCompare(createdAt.get(a.product_id) ?? ""),
    )
    .slice(0, limit)
    .map((row) => row.product_id);
}

/** Identifiants des produits visibles les plus aimés ; null en cas d'erreur. */
async function getMostLikedProductIds(supabase: SupabaseClient, limit: number): Promise<string[] | null> {
  // Marge : certains produits très aimés peuvent être masqués (vendeur suspendu, produit supprimé…).
  const { data: stats, error } = await supabase
    .from("product_stats")
    .select("product_id, like_count")
    .gt("like_count", 0)
    .order("like_count", { ascending: false })
    .limit(limit * 10);

  if (error || !stats) {
    console.error("SUPABASE ERROR (getMostLikedProductIds, compteurs):", error);
    return null;
  }
  if (stats.length === 0) return [];

  // Seulement les produits visibles dans le catalogue.
  const { data: visible, error: visibleError } = await supabase
    .from("catalog_products")
    .select("id, created_at")
    .in("id", (stats as LikeStatRow[]).map((row) => row.product_id));

  if (visibleError || !visible) {
    console.error("SUPABASE ERROR (getMostLikedProductIds, catalogue):", visibleError);
    return null;
  }

  return rankMostLiked(stats as LikeStatRow[], visible as VisibleProductRow[], limit);
}

/**
 * Produits en vedette de l'accueil : les plus aimés.
 * S'il y a moins de `limit` produits aimés, on complète avec le haut du catalogue.
 */
export async function getFeaturedProducts(limit = 3): Promise<Product[]> {
  const fallback = async (exclude: string[] = []) => {
    const result = await getProducts({ page: 1, perPage: limit + exclude.length });
    return result.items.filter((product) => !exclude.includes(String(product.id)));
  };

  const supabase = isSupabaseConfigured() ? createClient() : null;
  if (!supabase) return (await fallback()).slice(0, limit);

  const ids = await getMostLikedProductIds(supabase, limit);
  if (!ids || ids.length === 0) return (await fallback()).slice(0, limit);

  const { data, error } = await supabase
    .from("products")
    .select("*, product_images(url, position)")
    .in("id", ids);

  if (error || !data) {
    console.error("SUPABASE ERROR (getFeaturedProducts):", error);
    return (await fallback()).slice(0, limit);
  }

  const position = new Map(ids.map((id, index) => [id, index]));
  const ordered = [...(data as ProductRow[])].sort(
    (a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0),
  );
  const mostLiked = await mapProducts(ordered);
  if (mostLiked.length >= limit) return mostLiked.slice(0, limit);

  const extra = await fallback(mostLiked.map((product) => String(product.id)));
  return [...mostLiked, ...extra].slice(0, limit);
}

export async function getMyProducts(userId: string): Promise<Product[]> {
  if (!isSupabaseConfigured()) return [];

  const supabase = createClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("products")
    .select("*, product_images(url, position)")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error || !data) {
    console.error("SUPABASE ERROR (getMyProducts):", error);
    return [];
  }
  return mapProducts(data as ProductRow[]);
}

async function replaceProductImages(
  supabase: ReturnType<typeof createClient>,
  productId: string,
  image_urls?: string[],
) {
  if (!supabase) return;
  await supabase.from("product_images").delete().eq("product_id", productId);

  const imageRows = (image_urls ?? [])
    .map((url) => url.trim())
    .filter(Boolean)
    .map((url, position) => ({ product_id: productId, url, position }));

  if (imageRows.length) {
    const { error } = await supabase.from("product_images").insert(imageRows);
    if (error) console.error("SUPABASE ERROR (replaceProductImages):", error);
  }
}

async function createProductWrite(
  userId: string,
  payload: {
    name: string;
    category: ProductCategory;
    price: number;
    description: string;
    image_urls?: string[];
    stand_id?: string;
  },
): Promise<{ product: Product | null; error: string | null }> {
  if (!isSupabaseConfigured()) return { product: null, error: "Le service est momentanément indisponible. Réessayez dans quelques minutes." };

  const supabase = createClient();
  if (!supabase) return { product: null, error: "Le service est momentanément indisponible. Réessayez dans quelques minutes." };

  // Description : 350 caractères au plus (la carte n'en affiche que 2 lignes).
  const descriptionError = productDescriptionError(payload.description ?? "");
  if (descriptionError) return { product: null, error: descriptionError };

  const { image_urls, ...productPayload } = payload;
  productPayload.description = productPayload.description.trim();
  const { data, error } = await supabase
    .from("products")
    .insert({ ...productPayload, user_id: userId })
    .select("*, product_images(url, position)")
    .single();

  if (error || !data) {
    console.error("SUPABASE ERROR (createProduct):", error);
    return { product: null, error: friendlyError(error, "Impossible d'enregistrer le produit pour le moment. Réessayez dans quelques instants.") };
  }

  if (image_urls?.length) {
    await replaceProductImages(supabase, data.id, image_urls);
    return { product: await getProductById(data.id), error: null };
  }

  return { product: (await mapProducts([data as ProductRow]))[0] ?? null, error: null };
}

async function updateProductWrite(
  userId: string,
  productId: string,
  payload: {
    name: string;
    category: ProductCategory;
    price: number;
    description: string;
    image_urls?: string[];
  },
): Promise<{ product: Product | null; error: string | null }> {
  if (!isSupabaseConfigured()) return { product: null, error: "Le service est momentanément indisponible. Réessayez dans quelques minutes." };

  const supabase = createClient();
  if (!supabase) return { product: null, error: "Le service est momentanément indisponible. Réessayez dans quelques minutes." };

  // Description : 350 caractères au plus (la carte n'en affiche que 2 lignes).
  const descriptionError = productDescriptionError(payload.description ?? "");
  if (descriptionError) return { product: null, error: descriptionError };

  const { image_urls, ...productPayload } = payload;
  productPayload.description = productPayload.description.trim();
  const { data, error } = await supabase
    .from("products")
    .update(productPayload)
    .eq("id", productId)
    .eq("user_id", userId)
    .select("id")
    .single();

  if (error || !data) {
    console.error("SUPABASE ERROR (updateProduct):", error);
    return { product: null, error: friendlyError(error, "Impossible d'enregistrer le produit pour le moment. Réessayez dans quelques instants.") };
  }

  await replaceProductImages(supabase, productId, image_urls);
  return { product: await getProductById(productId), error: null };
}

async function deleteProductWrite(userId: string, productId: string): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;

  const supabase = createClient();
  if (!supabase) return false;

  const { error } = await supabase
    .from("products")
    .delete()
    .eq("id", productId)
    .eq("user_id", userId);

  if (error) console.error("SUPABASE ERROR (deleteProduct):", error);

  return !error;
}

// Après chaque écriture, le cache des pages est vidé (voir lib/page-refresh.ts).
export const createProduct = withPageRefresh(createProductWrite);
export const updateProduct = withPageRefresh(updateProductWrite);
export const deleteProduct = withPageRefresh(deleteProductWrite);
