"use client";

import { useState } from "react";

import { Folha } from "@/components/painel/folha";
import { BOTAO } from "@/components/painel/resultados/funil/alternar";
import { CLASSE_DO_CAMPO, CLASSE_DO_ROTULO } from "@/components/painel/vendas/itens-da-venda";
import { AVISO_DE_ESQUECER, confirmouEsquecer, PALAVRA_DE_ESQUECER } from "@/lib/jornada/tela-clientes";
import { mensagemDeErro } from "@/lib/painel/vendas";
import { cn } from "@/lib/utils";

const FALHA = "Não deu para esquecer esta pessoa.";

function Lista({ titulo, itens }: { titulo: string; itens: readonly string[] }) {
  return (
    <div>
      <h3 className="text-13 font-semibold text-volt-950">{titulo}</h3>
      <ul className="list-disc pl-5 text-13 text-slate-600">
        {itens.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export function DialogoDeEsquecer({
  id, nome, aoFechar, aoEsquecer,
}: {
  id: string;
  nome: string;
  aoFechar: () => void;
  aoEsquecer: () => void;
}) {
  const [digitado, setDigitado] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const pode = confirmouEsquecer(digitado) && !enviando;

  async function esquecer() {
    if (!pode) return;
    setEnviando(true);
    setErro("");
    try {
      const r = await fetch(`/api/jornada/pessoas/${id}/esquecer`, { method: "POST" });
      if (r.ok) return aoEsquecer();
      setErro(mensagemDeErro(await r.json().catch(() => null), FALHA));
    } catch {
      setErro(FALHA);
    }
    setEnviando(false);
  }

  // Com o pedido no ar não há como desistir: nem "Fechar" nem Esc.
  const fechar = () => {
    if (!enviando) aoFechar();
  };

  return (
    <Folha aberta aoFechar={fechar} titulo="Esquecer esta pessoa" testId="dialogo-esquecer" emQualquerLargura fundoFecha={false}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void esquecer();
        }}
        className="space-y-3 pb-4"
      >
        <p className="break-words text-15 text-volt-950">{`Esquecer ${nome}. Não dá para desfazer.`}</p>
        <Lista titulo="O que é apagado" itens={AVISO_DE_ESQUECER.apaga} />
        <Lista titulo="O que continua" itens={AVISO_DE_ESQUECER.naoApaga} />
        <div>
          <label htmlFor="esquecer-palavra" className={CLASSE_DO_ROTULO}>{`Digite ${PALAVRA_DE_ESQUECER} para confirmar`}</label>
          <input
            id="esquecer-palavra"
            value={digitado}
            onChange={(e) => setDigitado(e.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className={CLASSE_DO_CAMPO}
          />
        </div>
        <p role="alert" className="text-13 text-danger-700 empty:hidden">{erro}</p>
        <button
          type="submit"
          aria-disabled={!pode}
          className={cn(BOTAO, "w-full justify-center !border-danger-700 !bg-danger-700 !text-paper-0 aria-disabled:opacity-50")}
        >
          {enviando ? "Esquecendo…" : "Esquecer"}
        </button>
      </form>
    </Folha>
  );
}
