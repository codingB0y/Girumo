import { Fragment, type CSSProperties } from "react";
import { cn } from "@/lib/utils";
import s from "./encarte.module.css";
import { CAIXA, emCss, tinta, veste } from "./letras";
import { CARTAZES, type NomeDoCartaz } from "./textos";

/** Uma linha de cartaz: enche a largura da célula, com a maiúscula na altura pedida (em % dessa largura). */
export function Linha({
  texto,
  altura,
  noCelular = altura,
  className,
}: {
  texto: string;
  altura: number;
  noCelular?: number;
  className?: string;
}) {
  const medida = (qual: number) => veste(tinta(texto), 100, qual / CAIXA);
  const estilo = { ...emCss(medida(altura)), ...(noCelular !== altura && emCss(medida(noCelular), "m")) } as CSSProperties;
  return (
    <span className={cn(s.linha, className)} style={estilo}>
      {/* A vírgula sobe um pouco: a linha tem a altura da maiúscula, e a cauda dela ficaria para fora. */}
      {texto.split(/(,)/).map((parte, i) => (parte === "," ? <i key={i}>,</i> : parte))}
    </span>
  );
}

/** Título de cartaz. O leitor de tela lê a frase inteira, e não as linhas soltas. */
export function Cartaz({ nome, id, className }: { nome: NomeDoCartaz; id?: string; className?: string }) {
  const cartaz = CARTAZES[nome];
  const { linhas } = cartaz;
  const outras = "noCelular" in cartaz ? cartaz.noCelular : [];
  // Letra com cauda (Q e vírgula) numa linha pede mais ar até a de baixo.
  const temCauda = [linhas, outras].some((grupo) => grupo.slice(0, -1).some(([texto]) => /[q,]/i.test(texto)));
  const desenha = (grupo: readonly (readonly [string, number, number?])[], so?: string) =>
    grupo.map(([texto, altura, noCelular]) => (
      <Fragment key={texto}>
        {" "}
        <Linha texto={texto} altura={altura} noCelular={noCelular} className={so} />
      </Fragment>
    ));
  return (
    <h2 id={id} className={cn(s.nome, temCauda && s.folgado, className)} aria-label={linhas.map(([texto]) => texto).join(" ")}>
      {desenha(linhas, outras.length ? s.soPc : undefined)}
      {desenha(outras, s.soCel)}
    </h2>
  );
}
