import { cn } from "@/lib/utils";

function Bone({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "skeleton rounded-ucao",
        className,
      )}
    />
  );
}

export function PageSkeleton() {
  return (
    <div className="container-ucao space-y-6 py-[84px]">
      <Bone className="mx-auto h-8 w-64" />
      <Bone className="mx-auto h-4 w-96 max-w-full" />
      <div className="grid gap-4 md:grid-cols-3">
        <Bone className="h-32" />
        <Bone className="h-32" />
        <Bone className="h-32" />
      </div>
      <Bone className="h-64 w-full" />
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="container-ucao space-y-6 py-[42px]">
      <div className="grid gap-5 md:grid-cols-3">
        <Bone className="h-36" />
        <Bone className="h-36" />
        <Bone className="h-36" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Bone className="h-80" />
        <Bone className="h-80" />
      </div>
    </div>
  );
}

export function AdminSkeleton() {
  return (
    <div className="container-ucao space-y-6 py-[30px]">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Bone key={index} className="h-28" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Bone className="h-80" />
        <Bone className="h-80" />
      </div>
      <Bone className="h-96 w-full" />
    </div>
  );
}

export function ProfileSkeleton() {
  return (
    <div className="container-ucao grid max-w-4xl gap-5 py-[54px] md:grid-cols-[0.75fr_1.25fr]">
      <Bone className="h-72" />
      <Bone className="h-96" />
    </div>
  );
}

/** Même grille et mêmes proportions que les vraies cartes produit : rien ne saute à l'arrivée des données. */
// Téléphone : hauteurs variées pour imiter la mosaïque (les photos y gardent leurs proportions).
const MOSAIC_RATIOS = ["aspect-[4/5]", "aspect-square", "aspect-[3/4]", "aspect-[5/4]", "aspect-[2/3]"];

export function ProductGridSkeleton({ count = 10 }: { count?: number }) {
  const items = Array.from({ length: count }, (_, index) => index);
  return (
    <div className="flex items-start gap-2.5 pb-[42px] sm:grid sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5" aria-busy="true" aria-label="Chargement des produits">
      {[0, 1].map((column) => (
        <div key={column} className="flex min-w-0 flex-1 flex-col gap-4 sm:contents">
          {items
            .filter((index) => index % 2 === column)
            .map((index) => (
              <div
                key={index}
                style={{ order: index }}
                className="sm:overflow-hidden sm:rounded-2xl sm:bg-white sm:ring-1 sm:ring-black/5 sm:dark:bg-[#10233b] sm:dark:ring-white/10"
              >
                <Bone className={`${MOSAIC_RATIOS[index % MOSAIC_RATIOS.length]} w-full rounded-2xl sm:aspect-square sm:rounded-none`} />
                <div className="space-y-2 px-1 pt-2 sm:space-y-2.5 sm:p-3 sm:pt-5">
                  <Bone className="h-4 w-4/5 sm:h-5 sm:w-1/2" />
                  <Bone className="h-4 w-1/2 sm:w-4/5" />
                  <Bone className="hidden h-3 w-1/3 sm:block" />
                  <Bone className="mt-3 hidden h-9 w-full sm:block" />
                </div>
              </div>
            ))}
        </div>
      ))}
    </div>
  );
}

/** Grille des stands (2 colonnes), couverture + logo rond. */
export function StandGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2" aria-busy="true" aria-label="Chargement des stands">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="overflow-hidden rounded-ucao border border-ucao-line bg-white dark:border-[#2a3a52] dark:bg-[#132238]">
          <Bone className="h-40 w-full rounded-none" />
          <div className="relative space-y-3 p-5 pt-10">
            <Bone className="absolute -top-8 left-5 size-16 rounded-full border-4 border-white dark:border-[#132238]" />
            <Bone className="h-5 w-1/2" />
            <Bone className="h-4 w-full" />
            <Bone className="h-4 w-2/3" />
            <Bone className="mt-2 h-[46px] w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Bandeau de page (même hauteur que PageHero) affiché pendant le chargement. */
export function HeroSkeleton() {
  return (
    <div className="bg-[linear-gradient(100deg,#1e2a6e,#2c3a7a_58%,#5a2440)] py-[88px]">
      <div className="container-ucao space-y-4">
        <div className="h-4 w-28 rounded-ucao bg-white/20" />
        <div className="h-12 w-[min(520px,90%)] rounded-ucao bg-white/20" />
        <div className="h-4 w-[min(380px,70%)] rounded-ucao bg-white/15" />
      </div>
    </div>
  );
}

/** Page d'un produit ou d'un stand : image à gauche, informations à droite. */
export function DetailSkeleton() {
  return (
    <div className="container-ucao grid gap-8 py-[54px] md:grid-cols-2" aria-busy="true" aria-label="Chargement">
      <Bone className="aspect-square w-full" />
      <div className="space-y-4">
        <Bone className="h-7 w-24" />
        <Bone className="h-12 w-4/5" />
        <Bone className="h-8 w-32" />
        <Bone className="h-4 w-full" />
        <Bone className="h-4 w-5/6" />
        <Bone className="h-36 w-full" />
        <div className="flex gap-3">
          <Bone className="h-[46px] w-48" />
          <Bone className="h-[46px] w-40" />
        </div>
      </div>
    </div>
  );
}

/**
 * Squelette de la page d'un stand : même forme que app/stands/[id]/page.tsx
 * (bannière, logo rond, nom, modes, « À propos », étapes, colonne « Contacter le vendeur »).
 * Volontairement SANS grille de produits ni prix : un stand n'affiche jamais les produits du vendeur.
 */
export function StandDetailSkeleton() {
  return (
    <div className="container-ucao py-8 sm:py-10" aria-busy="true" aria-label="Chargement du stand">
      <Bone className="mb-5 h-[46px] w-40" />
      <div className="relative">
        <Bone className="h-56 w-full sm:h-72" />
        <span className="absolute -bottom-10 left-5 size-24 rounded-full border-4 border-white bg-ucao-soft dark:border-[#0b1c31] dark:bg-[#1b2d47]" />
      </div>
      <div className="mt-14 px-1 sm:px-3 sm:pt-2">
        <Bone className="h-6 w-28 rounded-full" />
        <Bone className="mt-3 h-11 w-3/5" />
        <div className="mt-3 flex gap-1.5">
          <Bone className="h-7 w-20 rounded-full" />
          <Bone className="h-7 w-24 rounded-full" />
          <Bone className="h-7 w-16 rounded-full" />
        </div>
      </div>
      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <div className="panel space-y-3 p-6">
            <Bone className="h-6 w-40" />
            <Bone className="h-4 w-full" />
            <Bone className="h-4 w-5/6" />
            <Bone className="h-4 w-2/3" />
          </div>
          <div className="panel space-y-4 p-6">
            <Bone className="h-6 w-48" />
            {[0, 1, 2].map((step) => (
              <div key={step} className="flex items-start gap-3">
                <Bone className="size-8 shrink-0 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Bone className="h-4 w-1/3" />
                  <Bone className="h-3 w-3/4" />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-5">
          <div className="panel space-y-3 p-5">
            <Bone className="h-5 w-44" />
            <Bone className="h-[46px] w-full" />
            <Bone className="h-[46px] w-full" />
          </div>
          <div className="panel p-5">
            <Bone className="h-10 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}
