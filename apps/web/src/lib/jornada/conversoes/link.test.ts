import assert from "node:assert/strict";
import { test } from "node:test";

import { leadDoLink, type LeadDoLink } from "./link";
import type { Caminho } from "./troca";

const AVISO = { modo: "sem_aviso" as const, versao: 1, texto: null, link: null, sem_visita: true, declarado_em: null, declarado_por: null };
const LEAD: LeadDoLink = {
  tenantId: "aaaaaaaa-0000-4000-8000-000000000001", slug: "vip", pixelId: "123456789", token: "t".repeat(60), payload: { data: [] } as never, navegador: null,
  noCookie: { chave: "do-cookie", soMedir: false }, podeNoCookie: () => false, cadastroId: null,
};

test("loja que desligou a Jornada com o aviso ligado: o navegador e o 'só medir' vêm do cookie; nas outras, nada muda", async () => {
  const nunca: Caminho = { conversoes: null, loja: null };
  const guardado: Caminho = { ...nunca, guardado: { aviso: AVISO, telefonesDaLoja: [] } };
  for (const [nome, caminho, soMedir, sai, navegador] of [
    ["guardou", guardado, false, true, "do-cookie"], ["guardou, só medir", guardado, true, false, undefined],
    ["nunca teve", nunca, false, true, null], ["nunca teve, só medir", nunca, true, true, null],
  ] as const) {
    let perguntou: string | null | undefined;
    let enviados = 0;
    await leadDoLink({ ...LEAD, noCookie: { ...LEAD.noCookie, soMedir } }, {
      caminho: async () => caminho, pode: async (_t, _c, q) => { perguntou = q.navegador; return true; }, enviar: async () => { enviados += 1; return { ok: true }; },
    });
    assert.deepEqual([enviados === 1, perguntou], [sai, navegador], nome);
  }
});
