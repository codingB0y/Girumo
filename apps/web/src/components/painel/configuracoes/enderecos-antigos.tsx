"use client";

import { useEffect, useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { INPUT, PRIMARIO } from "@/components/painel/configuracoes/dominio-partes";
import { useToast } from "@/components/toast";
import { authenticatedFetch } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const ROTA = "/api/dominio/enderecos-antigos";
type Endereco = { de: string; para: string };

async function buscar(): Promise<Endereco[] | null> {
  const res = await authenticatedFetch(ROTA).catch(() => null);
  return res?.ok ? ((await res.json()) as { enderecos: Endereco[] }).enderecos : null;
}

/**
 * Os endereços do site antigo da loja (Jornada, M14b): quem chega por um link velho cai na página nova. Entra a lista
 * inteira ou nada; o erro diz a linha.
 */
export function EnderecosAntigos() {
  const toast = useToast();
  const id = useId();
  /** null = não deu para ler: a tela não diz "nenhum". */
  const [salvos, setSalvos] = useState<Endereco[] | null>(null);
  const [lista, setLista] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    void buscar().then(setSalvos);
  }, []);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setSalvando(true);
    try {
      const res = await authenticatedFetch(ROTA, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lista }),
      });
      const corpo = (await res.json().catch(() => ({}))) as { error?: string; linha?: number | null };
      if (!res.ok) {
        const motivo = corpo.error ?? "Não deu certo. Tente de novo.";
        setErro(corpo.linha ? `Linha ${corpo.linha}: ${motivo} Nada foi salvo.` : `${motivo} Nada foi salvo.`);
        return;
      }
      setLista("");
      toast("Endereços antigos salvos.");
      setSalvos(await buscar());
    } catch {
      setErro("Erro de conexão. Tente de novo.");
    } finally {
      setSalvando(false);
    }
  }

  const vazia = !lista.trim();
  return (
    <form onSubmit={salvar} className="mt-6 border-t border-line-200 pt-5" data-testid="enderecos-antigos" noValidate>
      <h3 className="text-15 font-semibold text-volt-950">Endereços do site antigo</h3>
      <p id={`${id}-ajuda`} className="mt-1 text-13 text-slate-600">
        Quem abrir um link velho cai na página nova. Cole um por linha: o antigo, uma vírgula e o novo.
      </p>
      <label htmlFor={`${id}-lista`} className="mb-1.5 mt-4 block text-13 font-semibold text-volt-950">
        Lista de endereços
      </label>
      <textarea
        id={`${id}-lista`}
        className={cn(INPUT, "font-data min-h-28 py-3")}
        value={lista}
        onChange={(e) => setLista(e.target.value)}
        placeholder={"/produtos/grupo-vip.html, /vip\n/contato.php, /atendimento"}
        spellCheck={false}
        aria-invalid={erro ? true : undefined}
        aria-describedby={erro ? `${id}-erro` : `${id}-ajuda`}
      />
      {erro && (
        <p id={`${id}-erro`} role="alert" className="mt-1 break-words text-13 text-danger-700">
          {erro}
        </p>
      )}
      <button
        type="submit"
        disabled={salvando || vazia}
        className={cn(PRIMARIO, "mt-3", salvando || vazia ? "cursor-not-allowed bg-volt-950/30" : "bg-volt-950 hover:bg-volt-800")}
      >
        {salvando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        Salvar endereços
      </button>
      {salvos && salvos.length > 0 && (
        <details className="mt-4">
          <summary className="min-h-11 cursor-pointer py-3 text-13 font-semibold text-volt-950">
            {salvos.length === 1 ? "1 endereço antigo salvo" : `${salvos.length} endereços antigos salvos`}
          </summary>
          <ul className="max-h-64 space-y-1 overflow-y-auto text-13 text-slate-600">
            {salvos.map(({ de, para }) => (
              <li key={de} className="font-data break-all">
                {de} → {para}
              </li>
            ))}
          </ul>
        </details>
      )}
    </form>
  );
}
