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

/** Elemento de mentira: só o que o aviso e a etiqueta tocam. */
export class ElementoFalso {
  filhos: ElementoFalso[] = [];
  pai: ElementoFalso | null = null;
  atributos: Record<string, string> = {};
  style = { cssText: "", paddingTop: "" };
  sombra: ElementoFalso | null = null;
  textContent = "";
  offsetHeight = 120;
  src = "";
  href = "";
  type = "";
  target = "";
  rel = "";
  onload?: () => void;
  onclick?: () => void;
  onkeydown?: (e: { key: string }) => void;

  constructor(readonly tag: string) {}

  get firstChild(): ElementoFalso | null {
    return this.filhos[0] || null;
  }
  appendChild(e: ElementoFalso): ElementoFalso {
    e.pai = this;
    this.filhos.push(e);
    return e;
  }
  append(...e: ElementoFalso[]): void {
    e.forEach((x) => this.appendChild(x));
  }
  insertBefore(e: ElementoFalso, antes: ElementoFalso | null): ElementoFalso {
    e.pai = this;
    this.filhos.splice(antes ? this.filhos.indexOf(antes) : this.filhos.length, 0, e);
    return e;
  }
  remove(): void {
    if (this.pai) this.pai.filhos.splice(this.pai.filhos.indexOf(this), 1);
    this.pai = null;
  }
  setAttribute(nome: string, valor: string): void {
    this.atributos[nome] = valor;
  }
  focus(): void {}
  attachShadow(): ElementoFalso {
    return (this.sombra = new ElementoFalso("#sombra"));
  }
  /** Este e tudo o que está dentro, com a sombra. */
  todos(): ElementoFalso[] {
    return [this as ElementoFalso].concat(...this.filhos.map((f) => f.todos()), this.sombra ? this.sombra.todos() : []);
  }
}
