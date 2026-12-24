import assert from "node:assert/strict";
import { test } from "node:test";

import { ErroGoogleAds } from "@/lib/google-ads/api";

import type { Conversoes } from "./config";
import { conferirConversoes, type DepsDaConferencia } from "./conferir";

const c = (contato_bom: string | null, venda: string | null, account_id = "1234567890"): Conversoes => ({ yampi_ja_avisa: { meta: false, google: false }, meta_campaign_id: null, google: { account_id, contato_bom, venda } });
const acao = (id: string, type = "UPLOAD_CLICKS", status = "ENABLED") => ({ conversionAction: { id, type, status } });

function deps(linhas: unknown[] | Error, customerId = "1234567890") {
  const consultas: string[] = [];
  const d: DepsDaConferencia = {
    campanhas: async () => [],
    token: async () => ({ ok: true, token: "tk", conexao: { customerId, loginCustomerId: null } as never }),
    pesquisar: async (_t, p) => { consultas.push(p.query); if (linhas instanceof Error) throw linhas; return linhas; },
  };
  return { d, consultas };
}

test("a conta é a conectada, e cada ação existe nela, ativa e de importação", async () => {
  const boa = deps([acao("11"), acao("22")]);
  assert.equal(await conferirConversoes("t", c("11", "22"), boa.d), null);
  assert.match(boa.consultas[0], /IN \(11, 22\)$/);
  assert.match((await conferirConversoes("t", c("11", "22", "9999999999"), deps([]).d)) ?? "", /não é a que a loja conectou/);
  for (const linhas of [[acao("11")], [acao("11"), acao("22", "WEBPAGE")], [acao("11"), acao("22", "UPLOAD_CLICKS", "REMOVED")]]) {
    assert.match((await conferirConversoes("t", c("11", "22"), deps(linhas).d)) ?? "", /não serve/);
  }
  assert.match((await conferirConversoes("t", c("11", null), deps(new ErroGoogleAds("transitorio", 503, null as never)).d)) ?? "", /não respondeu/);
  assert.match((await conferirConversoes("t", c(null, "22"), { ...deps([]).d, token: async () => ({ ok: false, motivo: "sem_conexao" }) })) ?? "", /não está conectado/);
});
