import assert from "node:assert/strict";
import { test } from "node:test";

import { ouvirVideos } from "./video";

type Video = { tagName: string; autoplay: boolean; muted: boolean; loop: boolean; currentTime: number; duration: number };

/** Um vídeo de 6 segundos visto até o fim; devolve o que foi registrado. */
function assistir(o: Partial<Video>): string[] {
  const ouvintes: Record<string, (e: Event) => void> = {};
  const marcos: string[] = [];
  ouvirVideos((tipo, fn) => { ouvintes[tipo] = fn; }, (_tipo, d) => { marcos.push(d!.rotulo!); });
  const v: Video = { tagName: "VIDEO", autoplay: false, muted: false, loop: false, currentTime: 0, duration: 6, ...o };
  for (v.currentTime = 1; v.currentTime <= 6; v.currentTime++) ouvintes.timeupdate!({ target: v } as unknown as Event);
  ouvintes.ended!({ target: v } as unknown as Event);
  return marcos;
}

test("o vídeo que a pessoa abre conta uma vez cada marco, mesmo sem som", () => {
  assert.deepEqual(assistir({}), ["3s", "50%", "fim"]);
  assert.deepEqual(assistir({ muted: true }), ["3s", "50%", "fim"]);
  assert.deepEqual(assistir({ loop: true }), ["3s", "50%", "fim"]);
});

test("vídeo de fundo não conta: nem o de `autoplay`, nem o que um script liga sem som e em volta", () => {
  assert.deepEqual(assistir({ autoplay: true, muted: true }), []);
  assert.deepEqual(assistir({ loop: true, muted: true }), []);
  assert.deepEqual(assistir({ autoplay: true, muted: true, loop: true }), []);
});
