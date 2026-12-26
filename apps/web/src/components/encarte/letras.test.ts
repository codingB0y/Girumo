import assert from "node:assert/strict";
import { test } from "node:test";

import { CONTAGEM } from "./contagem";
import { CAIXA, VAO, emCss, tinta, veste, vesteManchete, vesteNumero, type Veste } from "./letras";
import { CARTAZES, VOLTOU } from "./textos";

const vesteLinha = (texto: string, altura: number) => veste(tinta(texto), 100, altura / CAIXA);
const perto = (a: number, b: number, folga: number, recado: string) => assert.ok(Math.abs(a - b) <= folga, `${recado}: ${a} e ${b}`);

/** Quanto a palavra ocupa de tinta a tinta, na mesma unidade do corpo. */
function largura(texto: string, { corpo, eixo }: Veste): number {
  const [estreita, larga] = tinta(texto).largura;
  return corpo * (estreita + ((larga - estreita) * (eixo - 50)) / 100);
}

test("a letra sai do servidor no tamanho que o navegador mediu na maquete", () => {
  const MEDIDO: readonly [texto: string, altura: number, corpo: number, eixo: number, folga: number][] = [
    ["Quanto", 11.4, 16.894, 132.25, 0.034],
    ["cada grupo", 14.8, 21.955, 66.5, 0.0101],
    ["1 link", 22, 32.622, 91.5, 0.0218],
    ["“Quero”?", 15.4, 22.832, 86, 0.0143],
    ["5,5×", 34, 50.32, 97.75, 0.0246],
    ["Tem", 22, 32.61, 140, 0.0573],
  ];
  for (const [texto, altura, corpo, eixo, folga] of MEDIDO) {
    const vestida = vesteLinha(texto, altura);
    perto(vestida.corpo, corpo, 0.03, `corpo de ${texto}`);
    perto(vestida.eixo, eixo, 0.25, `largura de ${texto}`);
    perto(vestida.esquerda, folga, 0.0005, `folga de ${texto}`);
  }
});

test("todo título enche a célula na altura pedida, sem chegar ao fim do eixo", () => {
  const linhas = Object.values(CARTAZES).flatMap((cartaz) => [...cartaz.linhas, ...("noCelular" in cartaz ? cartaz.noCelular : [])]);
  const medidas = [...linhas.flatMap(([texto, ...alturas]) => alturas.map((altura) => [texto, altura] as const)), [VOLTOU, 38], [VOLTOU, 34]] as const;
  for (const [texto, altura] of medidas) {
    const vestida = vesteLinha(texto, altura);
    assert.ok(vestida.eixo > 50 && vestida.eixo < 150, `${texto}: ${vestida.eixo}%`);
    perto(largura(texto, vestida), 100, 0.001, `largura de ${texto}`);
    perto(vestida.corpo * CAIXA, altura, altura * 0.01, `altura de ${texto}`);
  }
});

test("a manchete enche a capa: três filas da mesma largura, na altura livre", () => {
  for (const altura of [73, 83.7, 95]) {
    const m = vesteManchete(altura);
    const filas = [
      largura("1", m.n1) + largura("post", m.w1),
      largura("50", m.n2) + largura("grupos", m.w2),
      largura("0", m.n3) + largura("copia", m.w3),
      largura("0", m.n3) + largura("e cola", m.w4),
    ];
    for (const fila of filas) perto(fila, 100 - VAO.coluna, 0.01, `fila a ${altura}`);
    perto((m.w1.corpo + m.w2.corpo + m.n3.corpo) * CAIXA + 2 * VAO.linha, altura, 1, `altura a ${altura}`);
    perto((m.w3.corpo + m.w4.corpo) * CAIXA + VAO.linha, m.n3.corpo * CAIXA, 1, `duas linhas do zero a ${altura}`);
  }
});

test("o número da contracapa cabe na célula do começo ao fim da contagem", () => {
  for (const altura of [46, 56]) {
    for (let n = CONTAGEM.menos; n <= CONTAGEM.mais; n++) {
      const vestido = vesteNumero(n, altura);
      const ocupa = largura(String(n), vestido);
      assert.ok(ocupa <= 100.001, `${n}: ${ocupa}`);
      perto(vestido.corpo * CAIXA, altura, altura * 0.01, `altura do ${n}`);
      // O que sobra se divide dos dois lados: a margem é a folga da letra menos metade da sobra.
      const margem = -vestido.esquerda * vestido.corpo + tinta(String(n)).esquerda[1] * vestido.corpo;
      if (ocupa < 99) perto(margem, (100 - ocupa) / 2, 0.01, `centro do ${n}`);
    }
  }
});

test("letra que não está no arquivo da fonte para o build, e não a página", () => {
  assert.throws(() => tinta("ação"), /não tem "Ç"/);
});

test("cada janela tem as suas variáveis", () => {
  assert.deepEqual(Object.keys(emCss(vesteLinha("Pode", 20))), ["--k", "--s", "--e", "--d"]);
  assert.deepEqual(Object.keys(emCss(vesteLinha("Pode", 20), "m")), ["--km", "--sm", "--em", "--dm"]);
});
