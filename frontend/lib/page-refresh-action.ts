"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "./supabase-server";

/**
 * Vide le cache des pages après une écriture (produit, stand, club, avis, abonnement…).
 *
 * Les écritures partent du navigateur directement vers Supabase : sans cet appel, le serveur
 * continuait de servir l'ancienne version des pages en cache (accueil 10 min, fiches produit/stand
 * et clubs 60 s), et le navigateur gardait la sienne (30 s à 5 min). Résultat : un F5 juste après
 * une modification affichait encore l'ancienne page.
 *
 * Réservé aux comptes connectés (seuls eux écrivent) pour qu'un visiteur ne puisse pas vider
 * le cache en boucle. revalidatePath dans une action serveur vide aussi le cache du navigateur.
 */
export async function refreshPublicPages(): Promise<void> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  revalidatePath("/", "layout");
}
