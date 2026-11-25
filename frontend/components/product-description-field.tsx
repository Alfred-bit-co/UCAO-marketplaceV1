"use client";

import { useEffect, useRef, useState } from "react";
import { PRODUCT_DESCRIPTION_MAX } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * Description d'un produit : 350 caractères au plus, avec un compteur.
 * Une ancienne description plus longue reste affichée : le compteur passe au rouge
 * et l'enregistrement demande de la raccourcir.
 */
export function ProductDescriptionField({ defaultValue }: { defaultValue?: string | null }) {
  const [value, setValue] = useState(defaultValue ?? "");
  const ref = useRef<HTMLTextAreaElement | null>(null);

  // Le tableau de bord vide le formulaire avec form.reset() après un ajout : on suit.
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const onReset = () => setValue(defaultValue ?? "");
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [defaultValue]);
  const length = value.length;
  const over = length > PRODUCT_DESCRIPTION_MAX;
  return (
    <label className="grid gap-1.5">
      <span className="sr-only">Description</span>
      <textarea
        ref={ref}
        className={cn("textarea-field", over && "border-ucao-red focus:border-ucao-red")}
        name="description"
        placeholder={`Description courte et claire (${PRODUCT_DESCRIPTION_MAX} caractères au plus)`}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        maxLength={over ? undefined : PRODUCT_DESCRIPTION_MAX}
        aria-describedby="product-description-count"
        aria-invalid={over}
        required
      />
      <span id="product-description-count" className={cn("text-right text-xs", over ? "font-semibold text-ucao-red" : "text-ucao-muted dark:text-[#a8b8cc]")} aria-live="polite">
        {over ? `${length}/${PRODUCT_DESCRIPTION_MAX} : raccourcissez de ${length - PRODUCT_DESCRIPTION_MAX} caractère${length - PRODUCT_DESCRIPTION_MAX > 1 ? "s" : ""}` : `${length}/${PRODUCT_DESCRIPTION_MAX}`}
      </span>
    </label>
  );
}
