import s from "./pagina.module.css";

/** A hora de cada parada, com o furo na haste. */
export function Quando({ children }: { children: string }) {
  return <span className={s.quando}>{children}</span>;
}
