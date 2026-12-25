/**
 * O script do quiz: uma tela por vez, o voltar do celular, os pontos, o resultado, o WhatsApp e o que a Jornada conta.
 * Estático, sem dado de loja: tudo que varia está no HTML. O que a pessoa respondeu fica no `sessionStorage` da aba, então
 * recarregar continua de onde parou.
 */
import { ORCAMENTO, ORDENAR, REGRAS } from "./pontos";

export const SCRIPT = `(function () {
  var main = document.getElementById("quiz");
  if (!main) return;
  ${ORDENAR}
  ${ORCAMENTO}
  ${REGRAS}
  function todos(sel, de) { return [].slice.call((de || document).querySelectorAll(sel)); }
  var telas = {}, ordem = [];
  todos("[data-passo]", main).forEach(function (s) { var id = s.getAttribute("data-passo"); telas[id] = s; ordem.push(id); });
  var perguntas = ordem.filter(function (id) { return /^p\\d/.test(id); });
  if (!perguntas.length) return;
  var voltar = document.querySelector(".voltar"), passoN = document.querySelector(".passo-n");
  var prog = document.querySelector(".prog"), aviso = document.getElementById("aviso");
  var barra = document.querySelector(".barra");
  var calmo = Boolean(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  var chave = "girumo_quiz:" + location.pathname;
  var e = { r: {}, p: "", z: false, n: [], f: false, id: "", s: "" };
  var atual = "", andando = false, trocado = null, relogios = [];
  try {
    var salvo = JSON.parse(sessionStorage.getItem(chave) || "null");
    if (salvo && typeof salvo.r === "object" && salvo.r) for (var k in e) if (k in salvo) e[k] = salvo[k];
  } catch (x) {}
  if (!e.n || !e.n.indexOf) e.n = [];
  // As respostas são guardadas pela posição: se a loja mexeu nas perguntas, o guardado vale para outra resposta. Só o
  // que já foi enviado continua.
  var assinatura = perguntas.map(function (id) {
    return todos(".op", telas[id]).map(function (o) { return o.getAttribute("data-l"); }).join("|");
  }).join("/");
  if (e.s && e.s !== assinatura) { e.r = {}; e.p = ""; e.n = []; e.f = false; }
  e.s = assinatura;
  function salva() { e.p = atual; try { sessionStorage.setItem(chave, JSON.stringify(e)); } catch (x) {} }

  // Jornada: a etiqueta é assíncrona, então o que sair antes dela chegar espera o fim do carregamento. Desligada na loja,
  // ela não existe e nada acontece.
  var espera = [];
  function medir(nome, dados) {
    if (window.Girumo) return window.Girumo.evento(nome, dados);
    espera.push([nome, dados]);
  }
  window.addEventListener("load", function () {
    if (window.Girumo) espera.splice(0).forEach(function (a) { window.Girumo.evento(a[0], a[1]); });
  });
  function respondida(n) {
    if (e.n.indexOf(n) >= 0) return;
    e.n.push(n);
    medir("clique", { rotulo: "pergunta:" + n });
  }

  function num(id) { return Number(id.slice(1)); }
  function opcao(q) {
    var b = telas["p" + q] && !pulada(q) ? telas["p" + q].querySelector('.op[data-i="' + e.r[q] + '"]') : null;
    return b && aVista(b) ? b : null;
  }
  // "1:0": na pergunta 1, a resposta dada foi a 1ª.
  function deu(par) {
    var p = par.split(":"), dada = opcao(Number(p[0]));
    return Boolean(dada) && dada.getAttribute("data-i") === p[1];
  }
  // data-so="1:0": só aparece para quem deu aquela resposta. Escondida, ela não vale como resposta.
  function aVista(b) {
    var so = b.getAttribute("data-so");
    return !so || deu(so);
  }
  // data-pula="3:0,3": não mostrar se na pergunta 3 a resposta foi a 1ª ou a 4ª. Também é pulada a pergunta que ficou sem
  // nenhuma resposta à vista. Pulada, ela vale como sem resposta.
  function pulada(q) {
    var t = telas["p" + q];
    if (!t) return false;
    var regra = t.getAttribute("data-pula");
    if (regra) {
      var par = regra.split(":"), dada = opcao(Number(par[0]));
      if (dada && par[1].split(",").indexOf(dada.getAttribute("data-i")) >= 0) return true;
    }
    // Enquanto a pergunta de que uma resposta depende não foi respondida nem pulada, ainda não se sabe.
    var ops = todos(".op", t);
    return ops.length > 0 && ops.every(function (b) {
      var so = b.getAttribute("data-so");
      if (!so || aVista(b)) return false;
      var de = Number(so.split(":")[0]);
      return Boolean(opcao(de)) || pulada(de);
    });
  }
  function visiveis() { return perguntas.filter(function (id) { return !pulada(num(id)); }); }
  function marcadas() {
    perguntas.forEach(function (id) {
      todos(".op", telas[id]).forEach(function (o) {
        o.setAttribute("aria-pressed", String(o.getAttribute("data-i")) === String(e.r[num(id)]) ? "true" : "false");
      });
    });
  }
  function respondeuTudo() { return visiveis().every(function (id) { return opcao(num(id)); }); }
  function bloco(id) { var o = opcao(Number(telas[id].getAttribute("data-de"))); return o ? telas[id].querySelector('[data-op="' + o.getAttribute("data-i") + '"]') : null; }
  function pula(id) {
    if (id === "zap") return e.z;
    if (/^p\\d/.test(id)) return pulada(num(id));
    return /^m\\d/.test(id) && (pulada(num(id)) || !bloco(id));
  }
  function proximo(id) {
    var i = ordem.indexOf(id) + 1;
    while (i < ordem.length - 1 && pula(ordem[i])) i++;
    return ordem[i];
  }
  // Uma tela só abre com as perguntas de antes respondidas.
  function liberado(id) {
    for (var i = 0; i < ordem.indexOf(id); i++) if (/^p\\d/.test(ordem[i]) && !pulada(num(ordem[i])) && !opcao(num(ordem[i]))) return ordem[i];
    return id;
  }

  // O valor de cada marcador, mesmo o que não aparece escrito na tela e só entra numa mensagem pronta.
  var valores = {};
  function poe(nome, valor) {
    valores[nome] = valor;
    todos('[data-k="' + nome + '"]').forEach(function (el) { el.textContent = valor; });
  }
  function ecos() {
    todos(".op[data-so]", main).forEach(function (o) { o.hidden = !aVista(o); });
    perguntas.forEach(function (id) {
      var q = num(id), o = opcao(q);
      if (!o && !pulada(q)) return;
      poe("r" + q, o ? o.getAttribute("data-r") : "");
      poe("f" + q, o ? o.getAttribute("data-f") : "");
      poe("o" + q, o ? o.getAttribute("data-o") || o.getAttribute("data-f") : "");
    });
    todos("[data-cita]").forEach(function (el) {
      el.hidden = el.getAttribute("data-cita").split(" ").some(function (q) { return pulada(Number(q)); });
    });
    // O texto escrito para o perfil (a resposta da 1ª pergunta); sem um, o padrão.
    var perfil = e.r[num(perguntas[0])];
    todos('[data-perfil="-"]').forEach(function (padrao) {
      var irmaos = todos("[data-perfil]", padrao.parentNode);
      var dele = irmaos.filter(function (s) { return s.getAttribute("data-perfil") === String(perfil); })[0] || padrao;
      irmaos.forEach(function (s) { s.hidden = s !== dele; });
    });
  }
  // Um cartão por posição: o que vale com as respostas dadas.
  function cartoes() {
    return porPosicao(todos("[data-cartao]").map(function (c) {
      var troca = c.hasAttribute("data-so");
      return { el: c, i: Number(c.getAttribute("data-cartao")), troca: troca, vale: troca && aVista(c) };
    })).map(function (x) { return x.el; });
  }
  function cartaoDe(i) { return cartoes().filter(function (c) { return Number(c.getAttribute("data-cartao")) === i; })[0]; }
  // O que liga botões e textos a um cartão: o item dele na lista.
  function chaveDe(c) { return c.getAttribute("data-item") || c.getAttribute("data-cartao"); }
  function ranking() {
    var linhas = perguntas.map(function (id) { var o = opcao(num(id)); return o ? o.getAttribute("data-p") : ""; });
    return ordenar(linhas, cartoes().map(function (c) { return Number(c.getAttribute("data-cartao")); }));
  }
  var CAMPOS = ["produto", "preco", "total", "pecas", "unidade"];
  function poeProduto(c) { CAMPOS.forEach(function (n) { poe(n, c.getAttribute("data-v-" + n)); }); }
  function preenche(msg) {
    return msg.replace(/\\{(r|f)(\\d{1,2})\\}|\\{(\\w+)\\}/g, function (tudo, letra, n, nome) {
      return valores[nome || letra + n] || "";
    });
  }
  function reais(c) {
    var i = String(Math.floor(c / 100)).replace(/\\B(?=(\\d{3})+(?!\\d))/g, "."), r = c % 100;
    return "R$\\u00a0" + i + (r ? "," + (r < 10 ? "0" : "") + r : ",00");
  }
  function links() {
    todos("[data-zap]").forEach(function (a) {
      a.setAttribute("href", a.getAttribute("data-zap") + "?text=" + encodeURIComponent(preenche(a.getAttribute("data-msg"))));
    });
    // O link leva a fonte: sem ela, quem chega pela indicação contaria como visita direta.
    todos("[data-indica]").forEach(function (a) {
      var texto = preenche(a.getAttribute("data-indica")) + " " + location.origin + location.pathname + "?utm_source=indicacao";
      a.setAttribute("href", "https://wa.me/?text=" + encodeURIComponent(texto.replace(/^ /, "")));
    });
  }

  // O orçamento das respostas dadas. O preço de cada posição vem do servidor, também o do que não está à venda.
  var porOrcamento = Boolean(main.querySelector(".op[data-teto], .op[data-ate]"));
  function orcamento() {
    var dadas = [];
    perguntas.forEach(function (id) {
      var o = opcao(num(id));
      if (o) dadas.push({ teto: Number(o.getAttribute("data-teto")), ate: Number(o.getAttribute("data-ate")) });
    });
    var caixa = telas.fim.querySelector(".outro");
    var precos = ((caixa && caixa.getAttribute("data-precos")) || "").split(",").map(Number);
    return faixa(dadas, precos);
  }

  function outro(x, ordenados) {
    var caixa = telas.fim.querySelector(".outro");
    if (!caixa) return;
    var meu = cartaoDe(x.i), voltando, alvo, modelo, botaoCerto = true;
    var f = orcamento();
    // Quem não declarou orçamento (pergunta pulada) vê a caixa como num quiz sem faixas.
    var comFaixa = porOrcamento && f.limitado;
    if (comFaixa) {
      var posicoes = cartoes().map(function (c) { return { i: Number(c.getAttribute("data-cartao")), total: Number(c.getAttribute("data-centavos")) }; });
      var s = sugestao(posicoes, x.i, ordenados[0].i, f.teto, f.topo);
      voltando = Boolean(s) && s.tipo === "vendo";
      alvo = s && { i: s.i };
      modelo = s ? caixa.getAttribute(s.tipo === "chegar" ? "data-modelo" : "data-" + s.tipo) || "" : "";
      botaoCerto = Boolean(modelo) || voltando;
    } else {
      voltando = trocado !== null && trocado !== ordenados[0].i;
      alvo = voltando ? ordenados[0] : ordenados.filter(function (o) { return o.i !== x.i; })[0];
      modelo = voltando ? "" : caixa.getAttribute("data-modelo");
    }
    var c = alvo && cartaoDe(alvo.i);
    var diferenca = c ? Number(meu.getAttribute("data-cada")) - Number(c.getAttribute("data-cada")) : 0;
    var vale = comFaixa
      ? botaoCerto && (modelo.indexOf("{outro_diferenca}") < 0 || diferenca > 0)
      : alvo && alvo.pontos > 0 && (modelo.indexOf("{outro_diferenca}") < 0 || (diferenca > 0 && c && Number(c.getAttribute("data-centavos")) > Number(meu.getAttribute("data-centavos"))));
    var mostra = Boolean(c) && (voltando || Boolean(vale));
    caixa.hidden = !mostra;
    if (!mostra) return;
    var dados = {
      outro: c.getAttribute("data-v-produto"), outro_pecas: c.getAttribute("data-v-pecas"),
      outro_preco: c.getAttribute("data-v-preco"), outro_total: c.getAttribute("data-v-total"), outro_diferenca: reais(diferenca)
    };
    var texto = function (s) { return s.replace(/\\{(outro\\w*)\\}/g, function (t, n) { return dados[n] || ""; }); };
    caixa.querySelector("p").textContent = preenche(texto(modelo));
    caixa.querySelector("p").hidden = !modelo;
    var botao = caixa.querySelector("button");
    botao.textContent = texto(caixa.getAttribute(voltando ? "data-voltar" : "data-botao") || (voltando ? "Voltar ao indicado" : ""));
    botao.hidden = !botao.textContent;
    botao.onclick = function () {
      trocado = voltando || alvo.i === ordenados[0].i ? null : alvo.i;
      resultado();
      var k = telas.fim.querySelector(".kit-card:not([hidden])");
      if (k) k.scrollIntoView({ behavior: calmo ? "auto" : "smooth", block: "center" });
    };
  }

  // Os produtos pelas respostas dadas até aqui, o indicado primeiro.
  function indicar(teto) {
    return porOrcamento ? recomenda(ranking(), teto, Number(e.r[num(perguntas[0])])) : ranking();
  }

  // A tela do meio. O texto de quem não vai ver a próxima pergunta fala do produto que as respostas já decidiram. A escada
  // sai com ele, e também para quem tem outro produto no lugar de um dos degraus.
  function meio(b) {
    var pulo = b.querySelector("[data-pulo]");
    var dele = pulo && pulada(Number(pulo.getAttribute("data-pulo"))) ? indicar(porOrcamento ? orcamento().teto : Infinity)[0] : null;
    if (dele) poeProduto(cartaoDe(dele.i));
    if (pulo) {
      pulo.hidden = !dele;
      todos("[data-sem-pulo]", b).forEach(function (p) { p.hidden = Boolean(dele); });
    }
    todos(".escada", b).forEach(function (el) {
      el.hidden = Boolean(dele) || (el.getAttribute("data-trocas") || "").split(" ").some(function (par) { return par && deu(par); });
    });
  }

  function resultado() {
    ecos();
    var primeiro = e.r[num(perguntas[0])];
    var teto = porOrcamento ? orcamento().teto : Infinity;
    var ordenados = indicar(teto);
    todos(".depo", telas.fim).forEach(function (d) {
      var para = Number(d.getAttribute("data-para"));
      d.hidden = Boolean(para) && para !== Number(primeiro) + 1;
    });
    if (ordenados.length) {
      // O visto pode passar do teto do orçamento ("se der pra chegar"): procure nos cartões, não nos indicados.
      var x = trocado !== null && cartaoDe(trocado) ? { i: trocado } : ordenados[0];
      var c = cartaoDe(x.i), chaveDoCartao = chaveDe(c), base = cartoes()[0];
      todos("[data-cartao]").forEach(function (el) { el.hidden = el !== c; });
      poeProduto(c);
      // Comprar ou pedir no WhatsApp: os botões e textos do cartão à mostra.
      todos("[data-compra]").forEach(function (el) { el.hidden = el.getAttribute("data-compra").split(" ").indexOf(chaveDoCartao) < 0; });
      todos("[data-base]").forEach(function (el) { el.hidden = el.getAttribute("data-base") !== chaveDe(base); });
      var sobe = cartoes().some(function (k) { var i = Number(k.getAttribute("data-cartao")); return i > x.i && i < teto; });
      situacao(c, base, x.i >= teto, teto < Infinity && !sobe);
      outro(x, ordenados);
    }
    // A loja antes da prova, para quem deu a resposta escolhida.
    var loja = telas.fim.querySelector("[data-antes]"), prova = telas.fim.querySelector('[data-parte="prova"]');
    if (loja && prova) {
      var antes = deu(loja.getAttribute("data-antes"));
      // 4: a prova vem depois da loja no documento.
      if (antes !== Boolean(loja.compareDocumentPosition(prova) & 4)) loja.parentNode.insertBefore(antes ? loja : prova, antes ? prova : loja);
    }
    links();
  }

  // Os textos que dependem da situação do produto à mostra. \`passou\`: ele está acima do teto do orçamento, e a linha
  // que cita a resposta do orçamento diria que cabe. \`noTeto\`: o orçamento marcado não deixa subir dele.
  function situacao(c, base, passou, noTeto) {
    var lido = function (el) { return { pecas: Number(el.getAttribute("data-v-pecas")), cada: Number(el.getAttribute("data-cada")) }; };
    var x = lido(c), primeiro = lido(base);
    var minimo = maiorMinimo(perguntas.map(function (id) { var o = opcao(num(id)); return o && o.getAttribute("data-minimo"); }));
    poe("base", base.getAttribute("data-v-produto"));
    poe("base_diferenca", x.pecas && primeiro.pecas && primeiro.cada > x.cada ? reais(primeiro.cada - x.cada) : "");
    function serve(el) {
      var cita = el.getAttribute("data-cita");
      var falha = cita && cita.split(" ").some(function (q) {
        var o = opcao(Number(q));
        return pulada(Number(q)) || (passou && o && (o.hasAttribute("data-teto") || o.hasAttribute("data-ate")));
      });
      return !falha && (!el.hasAttribute("data-so") || aVista(el)) && vale(el.getAttribute("data-quando"), x, primeiro, minimo, noTeto) &&
        (!el.hasAttribute("data-pede") || valores[el.getAttribute("data-pede")] !== "");
    }
    // data-senao: só se o de cima não apareceu; em vários seguidos, vale o primeiro.
    var apareceu = false;
    todos(".porque li:not([data-do]), [data-cita]:not([data-do]):not([data-frase])", telas.fim).forEach(function (el) {
      if (!el.hasAttribute("data-senao")) apareceu = false;
      el.hidden = apareceu || !serve(el);
      apareceu = apareceu || !el.hidden;
    });
    // O motivo próprio do produto toma o lugar do primeiro que aparece.
    todos(".porque [data-do]", telas.fim).forEach(function (li) {
      li.hidden = li.getAttribute("data-do") !== chaveDe(c) || !serve(li);
      if (li.hidden) return;
      var vez = todos(".porque li:not([data-do])", telas.fim).filter(function (el) { return !el.hidden; })[0];
      if (vez) vez.hidden = true;
    });
    var frase = todos("[data-frase]", telas.fim).filter(serve)[0];
    todos("[data-frase]", telas.fim).forEach(function (el) { el.hidden = el !== frase; });
    todos("[data-fecho]", telas.fim).forEach(function (el) { el.hidden = Boolean(frase); });
  }

  function analisa() {
    ecos();
    var itens = todos("[data-check]:not([hidden])", telas.analise), passo = calmo ? 200 : 650;
    itens.forEach(function (li, i) {
      li.classList.remove("ok");
      relogios.push(setTimeout(function () { li.classList.add("ok"); }, passo * (i + 1)));
    });
    relogios.push(setTimeout(function () {
      if (atual !== "analise") return;
      mostra("fim", 1);
      troca("fim");
    }, passo * (itens.length + 1) + 150));
  }

  /** A tela de antes, pulando as que não se aplicam. */
  function anterior(id) {
    var i = ordem.indexOf(id) - 1;
    while (i > 0 && (ordem[i] === "analise" || pula(ordem[i]))) i--;
    return ordem[Math.max(i, 0)];
  }
  function mostra(id, dir) {
    if (!telas[id]) id = perguntas[0];
    relogios.splice(0).forEach(clearTimeout);
    ordem.forEach(function (k) { telas[k].hidden = k !== id; });
    main.className = dir < 0 ? "volta" : "";
    atual = id;
    ecos();
    if (/^m\\d/.test(id)) {
      var b = bloco(id);
      todos("[data-op]", telas[id]).forEach(function (d) { d.hidden = d !== b; });
      if (b) meio(b);
    }
    var i = ordem.indexOf(id);
    var lista = visiveis();
    var feitas = lista.filter(function (p) { return ordem.indexOf(p) < i && opcao(num(p)); }).length;
    var pct = id === "fim" ? 100 : Math.round(feitas / (lista.length + 1) * 100);
    prog.querySelector("i").style.width = pct + "%";
    prog.setAttribute("aria-valuenow", String(pct));
    var n = lista.indexOf(id) + 1;
    passoN.textContent = n ? n + " de " + lista.length : "";
    aviso.textContent = n ? "Pergunta " + n + " de " + lista.length : "";
    voltar.disabled = id === perguntas[0] || id === "analise";
    document.body.classList.toggle("com-barra", id === "fim" && Boolean(barra));
    if (barra && id !== "fim") barra.classList.remove("on");
    // "Terminou o quiz": respondeu tudo, deixe ou não o número.
    if ((id === "zap" || id === "analise" || id === "fim") && !e.f && respondeuTudo()) { e.f = true; medir("form"); }
    window.scrollTo(0, 0);
    var h = todos(".pergunta", telas[id]).filter(function (el) { return el.offsetParent !== null; })[0];
    if (h) { try { h.focus({ preventScroll: true }); } catch (x) { h.focus(); } }
    if (id === "analise") analisa();
    if (id === "fim") resultado();
    salva();
  }
  // Quantas telas do quiz existem atrás no histórico: sem nenhuma, o voltar da página não pode sair do site.
  var fundo = (history.state && history.state.d) || 0;
  function troca(id) { try { history.replaceState({ quiz: id, d: fundo }, "", location.href); } catch (x) {} }
  // Quem passa por cima de uma pergunta conta à parte, uma vez por aba, para não parecer que parou nela.
  function puladas(ate) {
    for (var i = ordem.indexOf(atual) + 1; i < ordem.indexOf(ate); i++) {
      if (!/^p\\d/.test(ordem[i])) continue;
      var q = num(ordem[i]);
      if (!pulada(q) || e.n.indexOf(q) >= 0 || e.n.indexOf("s" + q) >= 0) continue;
      e.n.push("s" + q);
      medir("clique", { rotulo: "pulou:" + q });
    }
  }
  function vai(id, dir) {
    if (dir > 0) puladas(id);
    mostra(id, dir);
    try { history.pushState({ quiz: id, d: fundo + 1 }, "", location.href); fundo++; } catch (x) {}
  }
  window.addEventListener("popstate", function (ev) {
    var id = ev.state && ev.state.quiz;
    if (!id || !telas[id]) return;
    fundo = ev.state.d || 0;
    if (id === "analise" || pula(id)) id = anterior(id);
    mostra(liberado(id), -1);
  });
  voltar.addEventListener("click", function () {
    if (fundo > 0) return history.back();
    var id = anterior(atual);
    mostra(id, -1);
    troca(id);
  });

  // Um toque responde e passa para a próxima tela, com um respiro para ver a marcação.
  main.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest(".op, .seguir, [data-refazer]");
    if (!b || andando) return;
    if (b.hasAttribute("data-refazer")) {
      e.r = {};
      trocado = null;
      marcadas();
      return vai(perguntas[0], -1);
    }
    if (b.classList.contains("seguir")) return vai(proximo(atual), 1);
    var q = Number(b.getAttribute("data-q"));
    e.r[q] = Number(b.getAttribute("data-i"));
    trocado = null;
    // Mudou o perfil: a resposta que só valia para o outro volta a ser perguntada.
    perguntas.forEach(function (id) {
      var n = num(id), dada = telas[id].querySelector('.op[data-i="' + e.r[n] + '"]');
      if (dada && !aVista(dada)) delete e.r[n];
    });
    marcadas();
    respondida(q);
    salva();
    andando = true;
    setTimeout(function () { andando = false; vai(proximo(atual), 1); }, 230);
  });

  var form = document.getElementById("form-quiz");
  var input = document.getElementById("wpp"), msg = document.getElementById("wpp-msg"), btn = document.getElementById("btn-zap");
  var enviando = false;
  function digits(v) {
    var d = v.replace(/\\D/g, "").replace(/^0+/, "");
    if (d.length >= 12 && d.indexOf("55") === 0) {
      if (d.length >= 13 || d.charAt(2) !== "9") d = d.slice(2);
      else return d.slice(0, 12);
    }
    return d.slice(0, 11);
  }
  function mask(d) {
    if (!d) return "";
    if (d.length <= 2) return "(" + d;
    var ddd = d.slice(0, 2), r = d.slice(2);
    if (r.length <= 5) return "(" + ddd + ") " + r;
    return "(" + ddd + ") " + r.slice(0, 5) + "-" + r.slice(5);
  }
  function valid(d) { return /^[1-9]{2}9\\d{8}$/.test(d); }
  function erro() {
    input.setAttribute("aria-invalid", "true");
    msg.textContent = "Confira o número: DDD + 9 dígitos, como (" + input.getAttribute("data-ddd") + ") 99999-9999.";
  }
  function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
  }
  function conhecido(id) {
    var f = window.fbq;
    if (f.getState) return f.getState().pixels.some(function (p) { return p.id === id; });
    return (f.queue || []).some(function (a) { return a[0] === "init" && a[1] === id; });
  }
  function carregaPixel(feito) {
    if (window.fbq) return feito();
    var n = window.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
    if (!window._fbq) window._fbq = n;
    n.push = n; n.loaded = true; n.version = "2.0"; n.queue = [];
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.appendChild(s);
    feito();
  }
  function lead(r) {
    if (!r || !r.pixel) return;
    carregaPixel(function () {
      try {
        if (!conhecido(r.pixel)) {
          window.fbq("set", "autoConfig", false, r.pixel);
          window.fbq("init", r.pixel);
        }
        window.fbq("trackSingle", r.pixel, r.evento, { content_name: "quiz" }, { eventID: r.event_id });
      } catch (x) {}
    });
  }
  if (form) {
    input.addEventListener("input", function () {
      var d = digits(input.value);
      input.value = mask(d);
      if (input.getAttribute("aria-invalid") === "true" && valid(d)) {
        input.removeAttribute("aria-invalid");
        msg.textContent = "";
      }
    });
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (enviando) return;
      var d = digits(input.value);
      if (!valid(d)) { erro(); input.focus(); return; }
      enviando = true;
      btn.disabled = true;
      btn.setAttribute("aria-busy", "true");
      msg.textContent = "";
      if (!e.id) e.id = newId();
      salva();
      var seguiu = false;
      function libera() { enviando = false; btn.disabled = false; btn.removeAttribute("aria-busy"); }
      // O resultado não espera a rede: sem resposta em 4 s, segue assim mesmo.
      function segue() {
        if (seguiu) return;
        seguiu = true;
        libera();
        mostra("analise", 1);
        troca("analise");
      }
      var respostas = perguntas.map(function (id) { var o = opcao(num(id)); return o ? o.getAttribute("data-l") : ""; }).join("\\n");
      fetch(form.getAttribute("action"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        keepalive: true,
        body: JSON.stringify({ whatsapp: d, event_id: e.id, page_url: location.href, referrer: document.referrer, site: document.getElementById("site").value, respostas: respostas })
      }).then(function (res) {
        return res.json().then(function (body) {
          // Só quem foi gravado não vê o pedido de novo; falha deixa tentar outra vez, com o mesmo id.
          if (res.ok) { e.z = true; salva(); lead(body); }
          else if (res.status === 422 && body.error === "numero" && !seguiu) {
            seguiu = true;
            libera();
            erro();
            input.focus();
            return;
          }
          segue();
        });
      }).catch(segue);
      setTimeout(segue, 4000);
    });
  }

  todos("[data-abre]").forEach(function (b) {
    var janela = document.querySelector('[data-janela="' + b.getAttribute("data-abre") + '"]');
    if (!janela) return;
    b.addEventListener("click", function () {
      if (janela.showModal) janela.showModal(); else janela.setAttribute("open", "");
      // O toque que abriu já é o pedido para tocar.
      var v = janela.querySelector("video");
      if (v && v.play) { var tocando = v.play(); if (tocando) tocando.catch(function () {}); }
    });
    function para() { var v = janela.querySelector("video"), f = janela.querySelector("iframe"); if (v) v.pause(); if (f) f.src = f.src; }
    janela.addEventListener("close", para);
    janela.addEventListener("click", function (ev) { if (ev.target === janela || ev.target.closest(".fechar")) janela.close(); });
  });
  var print = null;
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest("[data-print]");
    if (!b) return;
    if (!print) {
      print = document.createElement("dialog");
      print.className = "ver-print";
      print.setAttribute("aria-label", "Print da mensagem");
      print.innerHTML = '<div class="box"><img alt=""><button class="fechar" type="button" aria-label="Fechar o print">✕</button></div>';
      print.addEventListener("click", function (ev2) { if (ev2.target === print || ev2.target.closest(".fechar")) print.close(); });
      document.body.appendChild(print);
    }
    var img = print.querySelector("img");
    img.src = b.getAttribute("data-print");
    img.alt = b.getAttribute("aria-label").replace(/^Ver o /, "");
    if (print.showModal) print.showModal(); else print.setAttribute("open", "");
  });

  // Os botões de cima (um por cartão quando a página vende); a barra entra quando o que está à mostra sai pelo topo.
  var deCima = todos(".btn.comprar, .varios", telas.fim).filter(function (el) { return !el.closest(".fecho") && !el.parentNode.classList.contains("varios"); });
  function doAlto() { return deCima.filter(function (el) { return !el.hidden; })[0]; }
  if (barra && deCima.length && "IntersectionObserver" in window) {
    var olho = new IntersectionObserver(function () {
      var alto = doAlto();
      barra.classList.toggle("on", atual === "fim" && Boolean(alto) && alto.getBoundingClientRect().bottom <= 0);
    });
    deCima.forEach(function (el) { olho.observe(el); });
    todos("[data-sobe]", barra).forEach(function (b) {
      b.addEventListener("click", function () {
        var alto = doAlto();
        if (!alto) return;
        alto.scrollIntoView({ behavior: calmo ? "auto" : "smooth", block: "center" });
        var alvo = alto.matches("a") ? alto : alto.querySelector("a");
        if (alvo) alvo.focus({ preventScroll: true });
      });
    });
  }

  marcadas();
  var inicio = e.p && telas[e.p] ? e.p : perguntas[0];
  if (inicio === "analise") inicio = "fim";
  if (inicio === "zap" && e.z) inicio = "fim";
  inicio = liberado(inicio);
  if (pula(inicio)) inicio = proximo(inicio);
  mostra(inicio, 1);
  troca(inicio);
})();`.replace(/^ +/gm, "");
