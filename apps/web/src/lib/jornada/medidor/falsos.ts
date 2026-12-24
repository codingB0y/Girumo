/** Navegador de mentira dos testes do medidor. Não entra no pacote. */

export const G = "7k3f2abcdefghjkmnpqrstvwxy";
export const S = "8m4g3abcdefghjkmnpqrstvwxy";
export const S2 = "9n5h4abcdefghjkmnpqrstvwxy";

export type JanelaFalsa = {
  localStorage: Storage;
  document: { cookie: string };
  local: Record<string, string>;
  potes: Record<string, string>;
  /** Cada gravação de cookie, como o código escreveu. */
  escritos: string[];
  /** Domínio que o navegador recusa (sufixo público). */
  recusa: string | null;
};

export function janelaFalsa(): JanelaFalsa {
  const w: JanelaFalsa = {
    local: {},
    potes: {},
    escritos: [],
    recusa: null,
    localStorage: {
      getItem: (k: string) => w.local[k] ?? null,
      setItem: (k: string, v: string) => void (w.local[k] = v),
      removeItem: (k: string) => void delete w.local[k],
    } as unknown as Storage,
    document: {
      get cookie() {
        return Object.keys(w.potes).map((k) => `${k}=${w.potes[k]}`).join("; ");
      },
      set cookie(texto: string) {
        w.escritos.push(texto);
        if (w.recusa && texto.includes(`domain=${w.recusa}`)) return;
        const [nome, valor] = texto.split(";", 1)[0].split("=");
        w.potes[nome] = valor;
      },
    },
  };
  return w;
}
