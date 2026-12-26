"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import s from "./pagina.module.css";

/** As etiquetas balançam uma vez, quando entram na tela. Sem script ou com menos movimento, ficam paradas. */
export function Cordas({ children }: { children: ReactNode }) {
  const caixa = useRef<HTMLDivElement>(null);
  const [visto, setVisto] = useState(false);

  useEffect(() => {
    if (!caixa.current) return;
    const olho = new IntersectionObserver(
      ([entrada]) => {
        if (!entrada.isIntersecting) return;
        olho.disconnect();
        setVisto(true);
      },
      { threshold: 0.15 },
    );
    olho.observe(caixa.current);
    return () => olho.disconnect();
  }, []);

  return (
    <div ref={caixa} className={cn(s.etiquetas, visto && s.visto)}>
      {children}
    </div>
  );
}
