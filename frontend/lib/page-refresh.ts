import { refreshPublicPages } from "./page-refresh-action";

/** Vide le cache des pages ; un échec (réseau, serveur) ne doit jamais faire échouer l'écriture elle-même. */
export async function refreshPagesAfterWrite(): Promise<void> {
  if (typeof window === "undefined") return; // appelé depuis le navigateur uniquement
  try {
    await refreshPublicPages();
  } catch (error) {
    console.warn("Actualisation des pages impossible :", error);
  }
}

/**
 * Enveloppe une fonction d'écriture : une fois l'écriture terminée (réussie ou non), le cache
 * des pages est vidé, pour que la modification apparaisse tout de suite, F5 compris.
 */
export function withPageRefresh<Args extends unknown[], Result>(
  write: (...args: Args) => Promise<Result>,
): (...args: Args) => Promise<Result> {
  return async (...args: Args) => {
    const result = await write(...args);
    await refreshPagesAfterWrite();
    return result;
  };
}
