"use client";

import type { ReactNode } from "react";

/** O menu do celular: abre e fecha sem script; com ele, também fecha quando a pessoa escolhe um link ou aperta Esc. */
export function Menu({ className, children }: { className: string; children: ReactNode }) {
  return (
    <details
      className={className}
      onClick={(e) => {
        if ((e.target as Element).closest("a")) e.currentTarget.open = false;
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") e.currentTarget.open = false;
      }}
    >
      <summary>Menu</summary>
      {children}
    </details>
  );
}
