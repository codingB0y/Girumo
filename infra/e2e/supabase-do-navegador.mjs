/**
 * Porta HTTPS do Supabase local, para o navegador do e2e.
 *
 * A CSP do app só deixa o navegador falar com `https://*.supabase.co`, e `http://127.0.0.1`
 * seria barrado: a sessão do navegador nunca seria gravada e a suíte passaria provando menos.
 * Em vez de afrouxar a CSP para o teste, o runner responde por um nome que cabe nela
 * (`/etc/hosts` → 127.0.0.1, ver subir-banco-local.sh) e repassa para a porta do CLI.
 */
import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";

const [certificado, chave, destino] = process.argv.slice(2);
const { hostname, port } = new URL(destino);
const agent = new http.Agent({ keepAlive: true });

https
  .createServer({ cert: readFileSync(certificado), key: readFileSync(chave) }, (req, res) => {
    const repasse = http.request(
      { hostname, port, agent, method: req.method, path: req.url, headers: req.headers },
      (resposta) => {
        res.writeHead(resposta.statusCode ?? 502, resposta.headers);
        resposta.pipe(res);
      },
    );
    repasse.on("error", () => {
      if (res.headersSent) res.destroy();
      else res.writeHead(502).end();
    });
    req.pipe(repasse);
  })
  .listen(443, "127.0.0.1");
