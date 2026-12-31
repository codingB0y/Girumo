import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { conferirTravas, ensaiarInstalacao, gerarTrava, resolver, type Manifesto, type Pacote, type Trava } from "./travas-do-deploy";

const WEB = "apps/web";
const WORKER = "apps/worker";

const pacote = (version: string, extra: Partial<Pacote> = {}): Pacote => ({ version, integrity: `sha-${version}`, ...extra });
const raiz = (site: Manifesto, packages: Record<string, Pacote>): Trava => ({
  lockfileVersion: 3,
  packages: {
    "": { name: "raiz", workspaces: ["apps/web"] },
    "apps/web": { ...site },
    "node_modules/site": { resolved: "apps/web", link: true },
    ...packages,
  },
});
const versao = (t: Trava, de: string, nome: string) => t.packages[resolver(t, de, nome) ?? ""]?.version;
const copia = <T>(x: T): T => structuredClone(x);

/** `semver` disputa o topo: na raiz é o 6 (do `babel`); o site quer o 7. */
const SITE: Manifesto = { name: "site", version: "1.0.0", dependencies: { semver: "^7.0.0", babel: "^1.0.0" } };
const DISPUTA = raiz(SITE, {
  "apps/web/node_modules/semver": pacote("7.8.5"),
  "node_modules/babel": pacote("1.0.0", { dependencies: { semver: "^6.3.1" } }),
  "node_modules/semver": pacote("6.3.1"),
  "node_modules/so-do-worker": pacote("9.0.0"),
});

test("quem perde o topo ganha a cópia aninhada, na mesma versão", () => {
  const site = gerarTrava(WEB, SITE, DISPUTA);
  assert.equal(versao(site, "", "semver"), "7.8.5");
  assert.equal(versao(site, "node_modules/babel", "semver"), "6.3.1");
  assert.equal(site.packages["node_modules/babel/node_modules/semver"].version, "6.3.1");
  assert.deepEqual(conferirTravas(WEB, SITE, DISPUTA, site), []);
});

test("a trava do site traz só o que o site usa, com o manifesto dele na raiz", () => {
  const site = gerarTrava(WEB, SITE, DISPUTA);
  assert.deepEqual(Object.keys(site.packages), ["", "node_modules/babel", "node_modules/babel/node_modules/semver", "node_modules/semver"]);
  assert.deepEqual(site.packages[""], SITE);
  assert.equal(site.name, "site");
});

test("cada programa leva só o que é dele, e um não muda a trava do outro", () => {
  const worker: Manifesto = { name: "worker", version: "1.0.0", dependencies: { semver: "^5.0.0", "so-do-worker": "^9.0.0" } };
  const r = copia(DISPUTA);
  r.packages[WORKER] = { ...worker };
  r.packages[`${WORKER}/node_modules/semver`] = pacote("5.7.2");
  const trava = gerarTrava(WORKER, worker, r);
  assert.deepEqual(Object.keys(trava.packages), ["", "node_modules/semver", "node_modules/so-do-worker"]);
  assert.equal(versao(trava, "", "semver"), "5.7.2");
  assert.deepEqual(conferirTravas(WORKER, worker, r, trava), []);
  assert.deepEqual(gerarTrava(WEB, SITE, r), gerarTrava(WEB, SITE, DISPUTA));
  // A trava do site não serve ao worker, e a reprovação diz de quem é o problema.
  assert.match(conferirTravas(WORKER, worker, r, gerarTrava(WEB, SITE, r)).join("\n"), /apps\/worker\/package-lock\.json/);
});

test("a cópia aninhada leva o que só ela usa, e não herda o vizinho errado", () => {
  // `sharp` 2 perde o topo para o 1; a peça nativa dele também, e o que estava dentro dele vai junto.
  const manifesto: Manifesto = { name: "site", version: "1.0.0", dependencies: { sharp: "^1.0.0", next: "^1.0.0" } };
  const r = raiz(manifesto, {
    "apps/web/node_modules/sharp": pacote("1.0.0", { optionalDependencies: { "@img/linux": "1.0.0" } }),
    "apps/web/node_modules/@img/linux": pacote("1.0.0", { optional: true, os: ["linux"] }),
    "node_modules/next": pacote("1.0.0", { optionalDependencies: { sharp: "^2.0.0" } }),
    "node_modules/sharp": pacote("2.0.0", { optionalDependencies: { "@img/linux": "2.0.0" }, dependencies: { cor: "^2.0.0" } }),
    "node_modules/sharp/node_modules/cor": pacote("2.0.0"),
    "node_modules/@img/linux": pacote("2.0.0", { optional: true, os: ["linux"] }),
  });
  const site = gerarTrava(WEB, manifesto, r);
  const aninhado = "node_modules/next/node_modules/sharp";
  assert.equal(site.packages[aninhado].version, "2.0.0");
  assert.equal(versao(site, aninhado, "@img/linux"), "2.0.0");
  assert.equal(versao(site, aninhado, "cor"), "2.0.0");
  assert.equal(versao(site, "node_modules/sharp", "@img/linux"), "1.0.0");
  assert.equal(resolver(site, "node_modules/sharp", "cor"), null);
  assert.deepEqual(conferirTravas(WEB, manifesto, r, site), []);
});

test("as marcas dev, optional e peer são as do site, não as da raiz", () => {
  const manifesto: Manifesto = {
    name: "site", version: "1.0.0",
    dependencies: { a: "1" }, optionalDependencies: { talvez: "1" }, devDependencies: { ferramenta: "1" },
  };
  const r = raiz(manifesto, {
    "node_modules/a": pacote("1.0.0", { dev: true, peerDependencies: { par: "1" } }),
    "node_modules/par": pacote("1.0.0"),
    "node_modules/talvez": pacote("1.0.0", { dependencies: { dividido: "1" } }),
    "node_modules/ferramenta": pacote("1.0.0", { dependencies: { dividido: "1" }, optionalDependencies: { nativo: "1" } }),
    "node_modules/dividido": pacote("1.0.0"),
    "node_modules/nativo": pacote("1.0.0"),
  });
  const p = gerarTrava(WEB, manifesto, r).packages;
  const marcas = (n: string) => (["dev", "optional", "devOptional", "peer"] as const).filter((m) => p[`node_modules/${n}`][m]);
  assert.deepEqual(marcas("a"), []);
  assert.deepEqual(marcas("par"), ["peer"]);
  assert.deepEqual(marcas("talvez"), ["optional"]);
  assert.deepEqual(marcas("ferramenta"), ["dev"]);
  assert.deepEqual(marcas("dividido"), ["devOptional"]);
  assert.deepEqual(marcas("nativo"), ["dev", "optional"]);
});

test("reprova versão mudada numa trava só, direta ou no fundo da árvore", () => {
  const site = gerarTrava(WEB, SITE, DISPUTA);
  const direta = copia(DISPUTA);
  direta.packages["apps/web/node_modules/semver"].version = "7.9.0";
  assert.match(conferirTravas(WEB, SITE, direta, site).join("\n"), /semver.*7\.9\.0.*7\.8\.5/);
  const funda = copia(site);
  funda.packages["node_modules/babel/node_modules/semver"].version = "6.3.2";
  assert.match(conferirTravas(WEB, SITE, DISPUTA, funda).join("\n"), /babel.*semver.*6\.3\.1.*6\.3\.2/);
});

test("reprova a mesma versão com outro conteúdo", () => {
  const site = gerarTrava(WEB, SITE, DISPUTA);
  site.packages["node_modules/semver"].integrity = "sha-outro";
  assert.match(conferirTravas(WEB, SITE, DISPUTA, site).join("\n"), /semver/);
});

test("reprova package.json na frente de qualquer uma das travas", () => {
  const site = gerarTrava(WEB, SITE, DISPUTA);
  const nova: Manifesto = { ...SITE, dependencies: { ...SITE.dependencies, nova: "^1.0.0" } };
  const erros = conferirTravas(WEB, nova, DISPUTA, site).join("\n");
  assert.match(erros, /apps\/web\/package-lock\.json/);
  assert.match(erros, /trava da raiz/);
  assert.match(erros, /nova/);
  assert.throws(() => gerarTrava(WEB, nova, DISPUTA), /package\.json/);
  // Só na do site: a da raiz já andou.
  const r = copia(DISPUTA);
  r.packages["apps/web"] = { ...nova };
  r.packages["node_modules/nova"] = pacote("1.0.0");
  assert.match(conferirTravas(WEB, nova, r, site).join("\n"), /nova/);
  // A faixa mudou e a versão instalada não.
  const faixa: Manifesto = { ...SITE, dependencies: { ...SITE.dependencies, semver: "^7.5.0" } };
  assert.notDeepEqual(conferirTravas(WEB, faixa, DISPUTA, site), []);
  assert.notDeepEqual(conferirTravas(WEB, { ...SITE, engines: { node: "22.x" } }, DISPUTA, site), []);
});

const NATIVO: Manifesto = { name: "site", version: "1.0.0", dependencies: { "@tailwindcss/oxide": "^4.0.0" } };
const COM_NATIVO = raiz(NATIVO, {
  "node_modules/@tailwindcss/oxide": pacote("4.0.0", {
    optionalDependencies: { "@tailwindcss/oxide-linux-x64-gnu": "4.0.0", "@tailwindcss/oxide-win32-x64-msvc": "4.0.0" },
  }),
  "node_modules/@tailwindcss/oxide-linux-x64-gnu": pacote("4.0.0", { optional: true, os: ["linux"], cpu: ["x64"] }),
  "node_modules/@tailwindcss/oxide-win32-x64-msvc": pacote("4.0.0", { optional: true, os: ["win32"], cpu: ["x64"] }),
});

test("reprova o pacote nativo que falta, numa trava ou nas duas", () => {
  const site = gerarTrava(WEB, NATIVO, COM_NATIVO);
  assert.deepEqual(conferirTravas(WEB, NATIVO, COM_NATIVO, site), []);
  const semSite = copia(site);
  delete semSite.packages["node_modules/@tailwindcss/oxide-linux-x64-gnu"];
  assert.match(conferirTravas(WEB, NATIVO, COM_NATIVO, semSite).join("\n"), /oxide-linux-x64-gnu/);
  // Trava refeita no Windows: a peça do Linux some das duas, e elas continuam iguais.
  const semRaiz = copia(COM_NATIVO);
  delete semRaiz.packages["node_modules/@tailwindcss/oxide-linux-x64-gnu"];
  assert.match(conferirTravas(WEB, NATIVO, semRaiz, semSite).join("\n"), /oxide-linux-x64-gnu/);
  assert.throws(() => gerarTrava(WEB, NATIVO, semRaiz), /oxide-linux-x64-gnu/);
});

test("par opcional ausente dos dois lados não é erro; de um lado só, é", () => {
  const manifesto: Manifesto = { name: "site", version: "1.0.0", dependencies: { a: "1" } };
  const base = { "node_modules/a": pacote("1.0.0", { peerDependencies: { sass: "1" }, peerDependenciesMeta: { sass: { optional: true } } }) };
  const sem = raiz(manifesto, base);
  const site = gerarTrava(WEB, manifesto, sem);
  assert.deepEqual(conferirTravas(WEB, manifesto, sem, site), []);
  const com = raiz(manifesto, { ...base, "node_modules/sass": pacote("1.0.0") });
  assert.match(conferirTravas(WEB, manifesto, com, site).join("\n"), /sass/);
});

test("reprova o que sobra na trava do site", () => {
  const site = gerarTrava(WEB, SITE, DISPUTA);
  site.packages["node_modules/esquecido"] = pacote("1.0.0");
  assert.match(conferirTravas(WEB, SITE, DISPUTA, site).join("\n"), /esquecido/);
});

const doRepositorio = (f: string) => readFileSync(path.join(__dirname, "..", "..", f), "utf8").replace(/\r/g, "");

test("as travas do repositório trazem as peças nativas de quem instala: a Vercel (linux x64 glibc) e o Docker do worker", () => {
  const pecas: Array<[string, string, string]> = [
    [WEB, "next", "@next/swc-linux-x64-gnu"],
    [WEB, "sharp", "@img/sharp-linux-x64"],
    [WEB, "sharp", "@img/sharp-libvips-linux-x64"],
    [WEB, "lightningcss", "lightningcss-linux-x64-gnu"],
    [WEB, "@tailwindcss/oxide", "@tailwindcss/oxide-linux-x64-gnu"],
    [WORKER, "esbuild", "@esbuild/linux-x64"],
    [WORKER, "esbuild", "@esbuild/linux-arm64"],
  ];
  for (const [pasta, dono, peca] of pecas) {
    const trava: Trava = JSON.parse(doRepositorio(`${pasta}/package-lock.json`));
    const de = Object.keys(trava.packages).find((k) => k.endsWith(`node_modules/${dono}`));
    assert.ok(de && resolver(trava, de, peca), `${peca} não está na trava de ${pasta}`);
  }
});

test("site e worker instalam pela trava: `npm install` pegaria versão que nenhum teste rodou", () => {
  assert.equal(JSON.parse(doRepositorio(`${WEB}/vercel.json`)).installCommand, "npm ci");
  const docker = doRepositorio(`${WORKER}/Dockerfile`).replace(/^#.*\n/gm, "");
  assert.deepEqual(docker.match(/npm (?!run )\S+/g), ["npm ci", "npm ci"]);
  assert.equal(docker.match(/^COPY package\.json package-lock\.json \.\/\nRUN npm ci/gm)?.length, 2);
});

test("o ensaio do npm ci aceita a trava boa e recusa a que o npm não instalaria", () => {
  const pasta = mkdtempSync(path.join(tmpdir(), "ensaio-"));
  try {
    const manifesto: Manifesto = { name: "site", version: "1.0.0", dependencies: { a: "^1.0.0" } };
    const [m, t] = [path.join(pasta, "m.json"), path.join(pasta, "t.json")];
    const gravar = (packages: Record<string, Pacote>) => {
      writeFileSync(m, JSON.stringify(manifesto));
      writeFileSync(t, JSON.stringify({ name: "site", version: "1.0.0", lockfileVersion: 3, requires: true, packages }));
    };
    const de = (nome: string, version: string, extra: Partial<Pacote> = {}) => pacote(version, { resolved: `https://registry.npmjs.org/${nome}/-/${nome}-${version}.tgz`, integrity: "sha512-AAAA", ...extra });
    gravar({ "": manifesto, "node_modules/a": de("a", "1.0.0", { dependencies: { b: "^1.0.0" } }), "node_modules/b": de("b", "1.0.0") });
    assert.equal(ensaiarInstalacao(m, t), null);
    // `a` instalado fora da faixa do package.json.
    gravar({ "": manifesto, "node_modules/a": de("a", "2.0.0") });
    assert.match(ensaiarInstalacao(m, t) ?? "", /npm/);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});
