import assert from "node:assert/strict";
import { test } from "node:test";

import type { Final } from "./estado";
import {
  PASSOU_MS,
  armazem,
  esquecerConversa,
  gravarConversa,
  gravarPassou,
  lerConversa,
  lerPassou,
  podeRecarregar,
  type Guardado,
} from "./guardar";

const CHAT = "gw_0000000000000000";

function memoria(): Storage & { dados: Map<string, string> } {
  const dados = new Map<string, string>();
  return {
    dados,
    get length() {
      return dados.size;
    },
    clear: () => dados.clear(),
    key: (i: number) => Array.from(dados.keys())[i] ?? null,
    getItem: (k: string) => (dados.has(k) ? (dados.get(k) as string) : null),
    setItem: (k: string, v: string) => void dados.set(k, String(v)),
    removeItem: (k: string) => void dados.delete(k),
  };
}

/** Safari com armazenamento negado: toda chamada lança. */
const negado = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("SecurityError");
  },
  removeItem: () => {
    throw new Error("SecurityError");
  },
};

const FINAL: Final = {
  evento: "11111111-1111-4111-8111-111111111111",
  etiqueta: "quente",
  codigo: "AT-Q",
  resumo: [{ rotulo: "Pra quê", valor: "Tenho loja" }],
  destino: { tipo: "whatsapp", https: "https://wa.me/5511900000000?text=Oi", deep: null },
  texto: "Pronto, Ana! Tudo certo.",
};

const GUARDADO: Guardado = {
  v: 1,
  versao: 3,
  respostas: { escolhas: { p1: "loja" }, campos: { n1: "Ana", e1: "" } },
  sessao: "22222222-2222-4222-8222-222222222222",
  final: null,
  avisou: false,
  pixel: false,
  fechou: true,
  aberto: false,
};

test("a conversa volta igual na mesma versão do roteiro, e some em outra versão", () => {
  const s = memoria();
  gravarConversa(s, CHAT, GUARDADO);
  assert.deepEqual(lerConversa(s, CHAT, 3), GUARDADO);
  assert.equal(lerConversa(s, CHAT, 4), null);
  esquecerConversa(s, CHAT);
  assert.equal(lerConversa(s, CHAT, 3), null);
});

test("guardado torto ou de outro formato não volta", () => {
  const s = memoria();
  s.setItem(`gw_conversa_${CHAT}`, "{nao e json");
  assert.equal(lerConversa(s, CHAT, 3), null);
  s.setItem(`gw_conversa_${CHAT}`, JSON.stringify({ ...GUARDADO, respostas: { escolhas: { p1: 3 }, campos: {} } }));
  assert.equal(lerConversa(s, CHAT, 3), null);
  s.setItem(`gw_conversa_${CHAT}`, JSON.stringify({ ...GUARDADO, v: 2 }));
  assert.equal(lerConversa(s, CHAT, 3), null);
});

test("já passou: vale 30 dias, depois some", () => {
  const l = memoria();
  const agora = Date.UTC(2026, 11, 7);
  gravarPassou(l, CHAT, FINAL, agora);
  assert.deepEqual(lerPassou(l, CHAT, agora + PASSOU_MS), FINAL);
  assert.equal(lerPassou(l, CHAT, agora + PASSOU_MS + 1), null);
  assert.equal(l.dados.size, 0);
});

test("armazenamento negado: nada lança, nada volta", () => {
  assert.doesNotThrow(() => gravarConversa(negado, CHAT, GUARDADO));
  assert.equal(lerConversa(negado, CHAT, 3), null);
  assert.equal(lerPassou(negado, CHAT, Date.now()), null);
  assert.equal(podeRecarregar(negado, CHAT), false);
  assert.equal(podeRecarregar(null, CHAT), false);
  const janela = {
    get sessionStorage(): Storage {
      throw new Error("SecurityError");
    },
  };
  assert.equal(armazem("sessionStorage", janela as unknown as Window), null);
});

test("recarga por token vencido: uma vez por aba", () => {
  const s = memoria();
  assert.equal(podeRecarregar(s, CHAT), true);
  assert.equal(podeRecarregar(s, CHAT), false);
});
