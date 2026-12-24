import assert from "node:assert/strict";
import { test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ADMIN, servirAdmin } from "@/test/admin-falso";

// O Next usa o runtime automático; sob o tsx o JSX vira `React.createElement` e procura no escopo global.
Object.assign(globalThis, { React });

const EX_ADMIN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const DONA = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const linha = (id: string, l: object) => ({ id, level: "info", message: id, metadata: {}, tenant_id: null, created_at: "2026-12-24T12:00:00Z", ...l });
const mundo = servirAdmin({
  organizations: [],
  logs: [
    linha("da-lista", { event: "admin.chat.liberacao", actor_user_id: ADMIN.id }),
    linha("ja-saiu", { event: "admin.chat.liberacao", actor_user_id: EX_ADMIN }),
    linha("so-no-metadata", { event: "admin.impersonate.start", actor_user_id: null, metadata: { admin_user_id: ADMIN.id } }),
    linha("da-loja", { event: "member.invited", actor_user_id: DONA }),
  ],
});

test("a tela de logs diz quem fez, com o e-mail buscado no servidor", async () => {
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const { default: AdminLogsPage } = await import("./page");
  const tela = await mundo.comoAdmin(() => AdminLogsPage({ searchParams: Promise.resolve({}) }));
  const html = renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never }, tela));

  const quemFez = (mensagem: string) => html.split(`>${mensagem}<`)[1].split("<svg")[0].match(/Por: ([^<]+)/)?.[1];
  assert.equal(quemFez("da-lista"), ADMIN.email);
  assert.equal(quemFez("ja-saiu"), EX_ADMIN);
  assert.equal(quemFez("so-no-metadata"), ADMIN.email);
  assert.equal(quemFez("da-loja"), undefined);
});
