/**
 * O script da página: máscara e conferência do celular, e o envio ao cadastro. Estático, sem dado de loja: o pixel da
 * campanha e o destino chegam na resposta. Sem JavaScript o formulário envia sozinho.
 */
export const SCRIPT = `(function () {
  var form = document.getElementById("form-vip");
  if (!form) return;
  var input = document.getElementById("wpp");
  var msg = document.getElementById("wpp-msg");
  var btn = document.getElementById("btn");
  var label = btn.querySelector(".label");
  var labelHtml = label.innerHTML;
  var sending = false, sent = false, lastDigits = "", lastId = "";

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
  function showError() {
    input.setAttribute("aria-invalid", "true");
    msg.textContent = "Confira o número: DDD + 9 dígitos, como (" + input.getAttribute("data-ddd") + ") 99999-9999.";
  }
  function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
  }
  function reset() {
    sending = false;
    sent = false;
    btn.disabled = false;
    btn.removeAttribute("aria-busy");
    label.innerHTML = labelHtml;
  }
  function known(id) {
    var f = window.fbq;
    if (f.getState) return f.getState().pixels.some(function (p) { return p.id === id; });
    return (f.queue || []).some(function (a) { return a[0] === "init" && a[1] === id; });
  }
  function load(done) {
    if (window.fbq) return done();
    var n = window.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
    if (!window._fbq) window._fbq = n;
    n.push = n; n.loaded = true; n.version = "2.0"; n.queue = [];
    var once = false;
    function go() { if (!once) { once = true; done(); } }
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://connect.facebook.net/en_US/fbevents.js";
    s.onload = go;
    s.onerror = go;
    document.head.appendChild(s);
    setTimeout(go, 1500);
  }
  function leave(to) {
    sent = true;
    location.assign(to);
  }
  function answered(r) {
    if (!r.redirect) return reset();
    if (!r.pixel) return leave(r.redirect);
    load(function () {
      try {
        if (!known(r.pixel)) {
          window.fbq("set", "autoConfig", false, r.pixel);
          window.fbq("init", r.pixel);
        }
        window.fbq("trackSingle", r.pixel, r.evento, { content_name: "grupo-vip" }, { eventID: r.event_id });
      } catch (x) {}
      setTimeout(function () { leave(r.redirect); }, 400);
    });
  }
  function failed(numero) {
    reset();
    if (numero) {
      showError();
      input.focus();
    } else {
      msg.textContent = "Não conseguimos enviar agora. Tente de novo.";
    }
  }

  // Voltar da tela do grupo recarrega a página: o mesmo número segue com o mesmo id, e não vira outro cadastro.
  var key = "girumo_cad:" + location.pathname;
  function idFor(d) {
    var id = "";
    try {
      var saved = (sessionStorage.getItem(key) || "").split("|");
      if (saved[0] === d) id = saved[1] || "";
    } catch (x) {}
    if (!id) id = newId();
    try { sessionStorage.setItem(key, d + "|" + id); } catch (x) {}
    return id;
  }

  if (/[?&]erro=numero\\b/.test(location.search)) showError();

  input.addEventListener("input", function () {
    var d = digits(input.value);
    input.value = mask(d);
    if (input.getAttribute("aria-invalid") === "true" && valid(d)) {
      input.removeAttribute("aria-invalid");
      msg.textContent = "";
    }
  });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (sending) return;
    var d = digits(input.value);
    if (!valid(d)) {
      showError();
      input.focus();
      return;
    }
    sending = true;
    if (d !== lastDigits) {
      lastDigits = d;
      lastId = idFor(d);
    }
    msg.textContent = "";
    document.getElementById("event-id").value = lastId;
    document.getElementById("page-url").value = location.href;
    document.getElementById("referrer").value = document.referrer;
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    label.textContent = "Abrindo o grupo...";
    fetch(form.getAttribute("action"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ whatsapp: d, event_id: lastId, page_url: location.href, referrer: document.referrer, site: document.getElementById("site").value })
    }).then(function (res) {
      return res.json().then(function (body) {
        if (res.ok) answered(body);
        else failed(res.status === 422 && body.error === "numero");
      });
    }).catch(function () { failed(false); });
  });

  window.addEventListener("pageshow", function (e) { if (e.persisted) reset(); });
  document.addEventListener("visibilitychange", function () { if (sent && !document.hidden) reset(); });

  var topo = document.querySelector(".topo");
  if (topo) topo.addEventListener("click", function (e) {
    e.preventDefault();
    var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    input.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    input.focus({ preventScroll: true });
  });
})();`.replace(/^ +/gm, "");
