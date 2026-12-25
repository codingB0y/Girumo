import React from "react";

import { nomeDoSku } from "@/lib/modelos/catalogo/produtos";
import { avisoDoCampo } from "@/lib/modelos/avisos";
import { idDoCampo, mudarCampo } from "@/lib/modelos/editor";
import { ancoraDaParte, SECOES } from "@/lib/modelos/secoes";
import type { Campo, IdDoModelo, ValorDeLink } from "@/lib/modelos/tipos";

import { FalhaDosProdutos } from "./campo-produtos";
import { ENTRADA, produtosVisiveis, type Formulario } from "./formulario";
import { Moldura } from "./moldura-do-campo";

type Tipo = ValorDeLink["tipo"];
type Props = {
  campo: Extract<Campo, { tipo: "link" }>;
  caminho: string;
  valor: ValorDeLink | null | undefined;
  form: Formulario;
};

const MENSAGEM_MAX = 300;
const TIPOS: readonly [Tipo, string][] = [
  ["pagina", "Página da loja"],
  ["grupo", "Grupo de uma campanha"],
  ["whatsapp", "WhatsApp da loja"],
  ["produto", "Produto"],
  ["url", "Outro endereço"],
];

export function CampoLink({ campo, caminho, valor, form }: Props) {
  const id = idDoCampo(caminho);
  const erro = form.erros.get(caminho);
  const aviso = avisoDoCampo(campo, valor, form.avisos);
  const descritoPor = [aviso && `${id}-aviso`, erro && `${id}-erro`].filter(Boolean).join(" ") || undefined;
  const produtos = produtosVisiveis(form.produtos);
  const semOpcao: Partial<Record<Tipo, boolean>> = { grupo: form.campanhas.length === 0, produto: produtos.length === 0 };

  /** O valor com que cada tipo nasce; `null` = sem link. */
  function inicial(tipo: string): ValorDeLink | null {
    switch (tipo as Tipo) {
      case "pagina":
        return { tipo: "pagina", caminho: form.paginas[0]?.caminho ?? "/" };
      case "grupo":
        return { tipo: "grupo", campanha: form.campanhas[0]?.id ?? "" };
      case "whatsapp":
        return { tipo: "whatsapp" };
      case "produto":
        return { tipo: "produto", slug: produtos[0]?.slug ?? "" };
      case "url":
        return { tipo: "url", url: "" };
      default:
        return null;
    }
  }
  const gravar = (link: ValorDeLink | null, chave: string | null) => form.aplicar((c) => mudarCampo(c, caminho, link), chave);

  /** A altura da página onde o link abre; só nos modelos que têm partes com âncora. */
  function parteDaPagina(link: Extract<ValorDeLink, { tipo: "pagina" }>) {
    const modelo = form.paginas.find((p) => p.caminho === link.caminho)?.modelo as IdDoModelo | undefined;
    const secoes = (modelo && SECOES[modelo]) || [];
    const atual = ancoraDaParte(link.parte);
    if (!secoes.length && !atual) return null;
    return (
      <label className="grid gap-1 text-13 font-semibold text-volt-950">
        Parte da página (opcional)
        <select
          className={ENTRADA}
          aria-label={`${campo.nome}: parte da página`}
          value={atual}
          onChange={(e) => gravar({ tipo: "pagina", caminho: link.caminho, ...(e.target.value ? { parte: e.target.value } : {}) }, null)}
        >
          <option value="">O começo da página</option>
          {secoes.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
          {atual && !secoes.some((s) => s.id === atual) && <option value={atual}>Parte que não existe nesta página</option>}
        </select>
      </label>
    );
  }

  function destino() {
    const comum = {
      id: `${id}-destino`,
      className: ENTRADA,
      "aria-invalid": erro ? true : undefined,
      "aria-describedby": descritoPor,
    } as const;
    switch (valor?.tipo) {
      case "pagina":
        return (
          <select {...comum} aria-label={`${campo.nome}: página`} value={valor.caminho} onChange={(e) => gravar({ tipo: "pagina", caminho: e.target.value }, null)}>
            {form.paginas.map((p) => <option key={p.caminho} value={p.caminho}>{`${p.nome} (${p.caminho})`}</option>)}
            {!form.paginas.some((p) => p.caminho === valor.caminho) && <option value={valor.caminho}>{valor.caminho}</option>}
          </select>
        );
      case "grupo":
        return (
          <select {...comum} aria-label={`${campo.nome}: campanha`} value={valor.campanha} onChange={(e) => gravar({ tipo: "grupo", campanha: e.target.value }, null)}>
            {form.campanhas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            {!form.campanhas.some((c) => c.id === valor.campanha) && <option value={valor.campanha}>Não existe mais</option>}
          </select>
        );
      case "whatsapp":
        return (
          <textarea
            {...comum}
            aria-label={`${campo.nome}: mensagem que já vem escrita`}
            placeholder="Mensagem que já vem escrita (opcional)"
            rows={2}
            maxLength={MENSAGEM_MAX}
            value={valor.mensagem ?? ""}
            onChange={(e) => gravar({ tipo: "whatsapp", mensagem: e.target.value }, caminho)}
          />
        );
      case "produto":
        return (
          <select {...comum} aria-label={`${campo.nome}: produto`} value={valor.slug} onChange={(e) => gravar({ tipo: "produto", slug: e.target.value }, null)}>
            {produtos.map((p) => <option key={p.sku} value={p.slug}>{nomeDoSku(p)}</option>)}
            {!produtos.some((p) => p.slug === valor.slug) && <option value={valor.slug}>{valor.slug || "Escolha um produto"}</option>}
          </select>
        );
      case "url":
        return (
          <input {...comum} type="url" inputMode="url" aria-label={`${campo.nome}: endereço`} placeholder="https://" value={valor.url} onChange={(e) => gravar({ tipo: "url", url: e.target.value }, caminho)} />
        );
      default:
        return null;
    }
  }

  return (
    <Moldura campo={campo} caminho={caminho} erro={erro} aviso={aviso}>
      <select id={id} className={ENTRADA} aria-describedby={descritoPor} value={valor?.tipo ?? ""} onChange={(e) => gravar(inicial(e.target.value), null)}>
        {(campo.opcional || !valor) && <option value="">{campo.opcional ? "Nenhum" : "Escolha para onde vai"}</option>}
        {TIPOS.map(([tipo, nome]) => (
          <option key={tipo} value={tipo} disabled={semOpcao[tipo] && valor?.tipo !== tipo}>{nome}</option>
        ))}
      </select>
      {destino()}
      {valor?.tipo === "pagina" && parteDaPagina(valor)}
      {form.produtosFalharam && <FalhaDosProdutos form={form} />}
    </Moldura>
  );
}
