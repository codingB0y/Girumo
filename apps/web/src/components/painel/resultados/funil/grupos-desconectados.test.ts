import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FaixaDosGrupos } from "./grupos-desconectados";

test("a faixa diz desde quando as entradas não são contadas e leva à conexão", () => {
  const html = renderToStaticMarkup(React.createElement(FaixaDosGrupos, { desde: "2026-12-22T17:05:00Z" }));
  assert.match(html, /não são contadas desde 22\/12 às 14:05/);
  assert.match(html, /href="\/painel\/conectar"/);
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(FaixaDosGrupos, { desde: null })), /desde/);
});
