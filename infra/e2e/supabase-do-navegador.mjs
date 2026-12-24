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
import net from "node:net";

const [certificado, chave, destino] = process.argv.slice(2);
const { hostname, port } = new URL(destino);
const agent = new http.Agent({ keepAlive: true });

const servidor = https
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

// Realtime: WebSocket nao passa pelo handler acima. Refaz o handshake e liga os dois sockets.
servidor.on("upgrade", (req, socket, inicio) => {
  const repasse = net.connect(Number(port), hostname, () => {
    const cabecalhos = [];
    for (let i = 0; i < req.rawHeaders.length; i += 2) cabecalhos.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    repasse.write(`${req.method} ${req.url} HTTP/1.1\r\n${cabecalhos.join("\r\n")}\r\n\r\n`);
    repasse.write(inicio);
    socket.pipe(repasse).pipe(socket);
  });
  repasse.on("error", () => socket.destroy());
  socket.on("error", () => repasse.destroy());
});
