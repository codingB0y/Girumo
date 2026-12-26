"use client";

import { useEffect, useState, type ReactNode } from "react";
import s from "./encarte.module.css";

/** No celular, o preço e o WhatsApp acompanham a rolagem, menos quando o botão da capa ou o da contracapa está à vista. */
export function Barra({ children }: { children: ReactNode }) {
  const [vem, setVem] = useState(false);

  useEffect(() => {
    const aVista = new Set<Element>();
    const olho = new IntersectionObserver((entradas) => {
      for (const { target, isIntersecting } of entradas) {
        if (isIntersecting) aVista.add(target);
        else aVista.delete(target);
      }
      setVem(aVista.size === 0);
    });
    document.querySelectorAll("[data-dispensa-barra]").forEach((botao) => olho.observe(botao));
    return () => olho.disconnect();
  }, []);

  return (
    <aside className={vem ? s.barra : `${s.barra} ${s.fora}`} aria-label="Preço e WhatsApp" inert={!vem}>
      {children}
    </aside>
  );
}
