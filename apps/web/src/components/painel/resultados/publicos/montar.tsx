"use client";

import React, { useState } from "react";

import { useConfirmacao } from "@/components/painel/confirmacao";
import { Folha } from "@/components/painel/folha";
import type { PublicosDaLoja } from "@/lib/jornada/publicos/painel";
import type { UsoDoPublico } from "@/lib/jornada/publicos/regra";
import {
  BASES, comProduto, FUNIS_DO_FILTRO, motivoDeVazia, NOME_DA_BASE, NOME_DO_USO, nomeDoFunil, regraDoFormulario, regraMudou,
  textoDaMudanca, type Formulario, type PublicoDaTela,
} from "@/lib/jornada/publicos/tela";
import { cn } from "@/lib/utils";

import { BOTAO } from "../funil/alternar";
import { AJUDA, Aviso, CAMPO, gravar, PRINCIPAL, type Recado } from "../rastreamento/comum";

const ROTULO = "block text-15 font-semibold text-volt-950";

type Props = {
  /** `null` = novo. */
  publico: PublicoDaTela | null;
  aoFechar: () => void;
  aoSalvar: (dados: PublicosDaLoja) => void;
};

export function FolhaDeMontar({ publico, aoFechar, aoSalvar }: Props) {
  const r = publico?.regra;
  const [nome, setNome] = useState(publico?.nome ?? "");
  const [uso, setUso] = useState<UsoDoPublico>(publico?.uso ?? "volta");
  const [f, setF] = useState<Formulario>({
    base: r?.base ?? "pagou", dias: String(r?.dias ?? 30), valor: r?.valor === undefined ? "" : String(r.valor).replace(".", ","),
    produto: r?.produto ?? "", funil: r?.funil ?? "todos",
  });
  const [contagem, setContagem] = useState<string | null>(null);
  const [recado, setRecado] = useState<Recado>(null);
  const [ocupado, setOcupado] = useState(false);
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();
  const mudar = (m: Partial<Formulario>) => {
    setF({ ...f, ...m });
    setContagem(null);
    setRecado(null);
  };
  // Lista com funil próprio da loja mantém a opção.
  const funis: string[] = [...FUNIS_DO_FILTRO];
  if (!funis.includes(f.funil)) funis.push(f.funil);

  async function contar() {
    const lida = regraDoFormulario(f);
    if ("falta" in lida) return setRecado({ erro: true, texto: lida.falta });
    setOcupado(true);
    const c = await gravar("/api/jornada/publicos/contar", { regra: lida.regra }, "POST");
    setOcupado(false);
    if (!c.ok) return setRecado({ erro: true, texto: c.erro });
    const { achadas } = c.corpo as { achadas: number };
    setContagem(
      achadas === 0
        ? `0 cumprem a regra hoje. ${motivoDeVazia(lida.regra)} Você pode salvar assim mesmo.`
        : `${achadas.toLocaleString("pt-BR")} ${achadas === 1 ? "cumpre" : "cumprem"} a regra hoje.`,
    );
  }

  /** Lista ligada muda lá fora: conta antes e pergunta. `false` = não gravar. */
  async function confirmarMudanca(p: PublicoDaTela, regra: PublicoDaTela["regra"]): Promise<boolean> {
    if (!p.google?.ligado && !p.meta?.ligado) return true;
    const c = await gravar("/api/jornada/publicos/contar", { regra }, "POST");
    if (!c.ok) {
      setRecado({ erro: true, texto: c.erro });
      return false;
    }
    const texto = textoDaMudanca(p, (c.corpo as { achadas: number }).achadas);
    return !texto || pedirConfirmacao({ titulo: "Mudar a regra", texto, rotulo: "Salvar a regra nova" });
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    const lida = regraDoFormulario(f);
    if ("falta" in lida) return setRecado({ erro: true, texto: lida.falta });
    if (!nome.trim()) return setRecado({ erro: true, texto: "Dê um nome ao público." });
    setOcupado(true);
    if (publico && regraMudou(publico.regra, lida.regra) && !(await confirmarMudanca(publico, lida.regra))) return setOcupado(false);
    const corpo = { nome, regra: lida.regra, uso };
    const s = publico ? await gravar(`/api/jornada/publicos/${publico.id}`, corpo) : await gravar("/api/jornada/publicos", corpo, "POST");
    setOcupado(false);
    if (!s.ok) return setRecado({ erro: true, texto: s.erro });
    aoSalvar(s.corpo as PublicosDaLoja);
  }

  return (
    <Folha aberta aoFechar={aoFechar} titulo={publico ? "Editar público" : "Montar um público"} testId="publicos-montar" emQualquerLargura fundoFecha={false}>
      <form onSubmit={salvar} className="space-y-3 pb-2">
        <label className="block">
          <span className={ROTULO}>Nome</span>
          <input maxLength={80} value={nome} onChange={(e) => setNome(e.target.value)} className={cn(CAMPO, "mt-1")} />
        </label>
        <label className="block">
          <span className={ROTULO}>Quem entra</span>
          <select value={f.base} onChange={(e) => mudar({ base: e.target.value as Formulario["base"] })} className={cn(CAMPO, "mt-1")}>
            {BASES.map((b) => <option key={b} value={b}>{NOME_DA_BASE[b]}</option>)}
          </select>
        </label>
        {f.base !== "no_grupo" && (
          <label className="block">
            <span className={ROTULO}>Período em dias</span>
            <input type="number" inputMode="numeric" min={1} max={365} value={f.dias} onChange={(e) => mudar({ dias: e.target.value })} className={cn(CAMPO, "mt-1")} />
          </label>
        )}
        {f.base === "acima_de" && (
          <label className="block">
            <span className={ROTULO}>Valor mínimo do pedido (R$)</span>
            <input inputMode="decimal" value={f.valor} onChange={(e) => mudar({ valor: e.target.value })} className={cn(CAMPO, "mt-1")} />
          </label>
        )}
        {comProduto(f.base) && (
          <label className="block">
            <span className={ROTULO}>Produto (opcional)</span>
            <input maxLength={80} value={f.produto} onChange={(e) => mudar({ produto: e.target.value })} className={cn(CAMPO, "mt-1")} />
          </label>
        )}
        {f.base !== "no_grupo" && f.base !== "acima_de" && !(comProduto(f.base) && f.produto.trim()) && (
          <label className="block">
            <span className={ROTULO}>Funil</span>
            <select value={f.funil} onChange={(e) => mudar({ funil: e.target.value })} className={cn(CAMPO, "mt-1")}>
              {funis.map((k) => <option key={k} value={k}>{nomeDoFunil(k)}</option>)}
            </select>
          </label>
        )}
        <label className="block">
          <span className={ROTULO}>Serve para</span>
          <select value={uso} onChange={(e) => setUso(e.target.value as UsoDoPublico)} className={cn(CAMPO, "mt-1")}>
            {Object.entries(NOME_DO_USO).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </label>
        {publico && <p className={AJUDA}>Mudar a regra conta de novo na próxima rodada.</p>}
        <div role="status" className="text-15 font-semibold text-volt-950">{contagem}</div>
        <Aviso recado={recado} />
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={ocupado} onClick={contar} className={BOTAO}>Contar</button>
          <button type="submit" disabled={ocupado} className={PRINCIPAL}>Salvar</button>
        </div>
      </form>
      {folhaDeConfirmacao}
    </Folha>
  );
}
