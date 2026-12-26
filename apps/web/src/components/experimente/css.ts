import s from "./experimente.module.css";

/** `k("bt lima", ligado && "indo")`: os nomes de classe da maquete, resolvidos no módulo. */
export function k(...nomes: (string | false | null | undefined)[]): string {
  return nomes
    .filter(Boolean)
    .join(" ")
    .split(" ")
    .map((nome) => s[nome] ?? "")
    .filter(Boolean)
    .join(" ");
}
