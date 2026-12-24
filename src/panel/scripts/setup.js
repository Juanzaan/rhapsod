var H = { "content-type": "application/json" };
var S = [
  { id: "welcome", name: "Inicio", r: rW },
  { id: "ts3", name: "Servidor", r: rT },
  { id: "channel", name: "Canal", r: rC },
  { id: "audio", name: "Audio", r: rA },
  { id: "youtube", name: "YouTube", r: rY },
  { id: "optional", name: "Extras", r: rO },
  { id: "review", name: "Resumen", r: rR },
];
// vals is sent as-is to PUT /api/env, which rejects unknown keys: the
// YouTube check result lives apart in yt.
var cur = 0,
  vals = {},
  yt = {},
  shownStep = -1;
var WIZARD_KEYS = [
  "RHAPSOD_TS3_HOST",
  "RHAPSOD_TS3_PORT",
  "RHAPSOD_TS3_NICKNAME",
  "RHAPSOD_TS3_PASSWORD",
  "RHAPSOD_TS3_CHANNEL_NAME",
  "RHAPSOD_TS3_CHANNEL_ID",
  "RHAPSOD_TS3_CHANNEL_PASSWORD",
  "RHAPSOD_OPUS_BITRATE",
  "RHAPSOD_LOUDNESS_TARGET_LUFS",
  "RHAPSOD_VERBOSE",
  "RHAPSOD_SPOTIFY_CLIENT_ID",
  "RHAPSOD_SPOTIFY_CLIENT_SECRET",
  "RHAPSOD_YTDLP_COOKIES_PATH",
  "RHAPSOD_YTDLP_DAEMON_URL",
  "RHAPSOD_ADMIN_UIDS",
];

function render() {
  var h = "";
  for (var i = 0; i < S.length; i++)
    h +=
      i < cur
        ? '<li class="s d"><button type="button" onclick="goTo(' +
          i +
          ')">' +
          S[i].name +
          "</button></li>"
        : '<li class="s' +
          (i === cur ? ' c" aria-current="step"' : '"') +
          ">" +
          S[i].name +
          "</li>";
  var box = document.getElementById("w");
  box.innerHTML =
    '<ol class="p" aria-label="Pasos">' +
    h +
    '</ol><div class="st"><p class="pn">Paso ' +
    (cur + 1) +
    " de " +
    S.length +
    "</p>" +
    S[cur].r() +
    "</div>";
  bind();
  if (shownStep !== -1 && shownStep !== cur && box.children) {
    var shift = cur > shownStep ? 28 : -28,
      kids = Array.prototype.slice.call(
        (box.children[1] && box.children[1].children) || [],
      );
    for (var k = 0; k < kids.length; k++)
      fx(
        kids[k],
        [
          { opacity: 0, transform: "translateX(" + shift + "px)" },
          { opacity: 1, transform: "none" },
        ],
        {
          duration: 460,
          delay: k * 50,
          easing: "cubic-bezier(.2,.8,.2,1)",
          fill: "backwards",
        },
      );
  }
  // Not on touch screens, where focusing opens the keyboard over the page.
  if (
    shownStep !== -1 &&
    shownStep !== cur &&
    box.querySelector &&
    window.matchMedia("(hover:hover)").matches
  ) {
    var first = /** @type {HTMLElement|null} */ (
      box.querySelector(".st input,.st select")
    );
    if (first) first.focus({ preventScroll: true });
  }
  shownStep = cur;
  // The tank behind the title fills as the wizard advances.
  water.fixed = 0.12 + 0.76 * (cur / (S.length - 1));
}

function goTo(step) {
  collect();
  cur = step;
  render();
}

// What the bot already uses. Without it, going through the wizard a second
// time saved the factory values over the name, port and bitrate.
var stored = {},
  loaded = fetch("/api/env", { headers: H })
    .then(function (r) {
      return r.json();
    })
    .then(function (d) {
      (d.entries || []).forEach(function (e) {
        if (!e.value || e.editable === false || WIZARD_KEYS.indexOf(e.key) < 0)
          return;
        if (e.masked) stored[e.key] = true;
        else if (vals[e.key] === undefined) vals[e.key] = e.value;
      });
    })
    .catch(function () {});

function start(button) {
  if (!isBusy(button)) working(button, loaded).then(next);
}

function secretHint(key, empty) {
  return stored[key] ? "Ya hay una guardada; vacío no la cambia" : empty;
}

function rW() {
  return (
    '<h2>Antes de empezar</h2><p class="sub">Tené a mano estos datos:</p>' +
    '<div class="fe"><strong>La dirección de tu servidor</strong><br><span>La misma que usás para entrar con TeamSpeak.</span></div>' +
    '<div class="fe"><strong>El canal donde va a sonar</strong><br><span>Si lo dejás vacío, el bot queda en el canal de entrada.</span></div>' +
    '<div class="fe"><strong>Tus cookies de YouTube</strong><br><span>Opcional. Evitan que YouTube bloquee al bot.</span></div>' +
    '<div class="a"><button class="b bp" onclick="start(this)">Empezar</button></div>'
  );
}

function rT() {
  return (
    '<h2>Servidor TeamSpeak</h2><p class="sub">A qué servidor se conecta el bot</p>' +
    '<div class="f" id="fh"><label for="ih">Dirección del servidor</label><input id="ih" placeholder="ts.example.com" value="' +
    escJs(vals.RHAPSOD_TS3_HOST || "") +
    '"><div class="h">Nombre o IP, sin el puerto</div><div class="e">Escribí la dirección para seguir</div></div>' +
    '<div class="f"><label for="ip">Puerto</label><input id="ip" type="number" placeholder="9987" value="' +
    escJs(vals.RHAPSOD_TS3_PORT || "9987") +
    '"><div class="h">Casi siempre es 9987</div></div>' +
    '<div class="f"><label for="in">Nombre del bot</label><input id="in" placeholder="Rhapsod" value="' +
    escJs(vals.RHAPSOD_TS3_NICKNAME || "Rhapsod") +
    '"><div class="h">Máximo 30 caracteres</div></div>' +
    '<div class="f"><label for="iw">Contraseña <span class="ob">opcional</span></label><input id="iw" type="password" placeholder="' +
    secretHint("RHAPSOD_TS3_PASSWORD", "Si el servidor tiene contraseña") +
    '"></div>' +
    '<div id="tt" class="tr"></div>' +
    '<div class="a"><button class="b bs" onclick="prev()">Atrás</button><button class="b bp" onclick="testTs3(this)">Probar y siguiente</button></div>'
  );
}

function rC() {
  var useId = vals.RHAPSOD_TS3_CHANNEL_ID ? "block" : "none";
  return (
    '<h2>Canal</h2><p class="sub">Dónde entra el bot al conectarse</p>' +
    '<div class="f"><label for="ic">Nombre del canal</label><input id="ic" placeholder="Música" value="' +
    escJs(vals.RHAPSOD_TS3_CHANNEL_NAME || "") +
    '"><div class="h">Tal cual figura en TeamSpeak. Vacío: el canal de entrada</div></div>' +
    '<div class="f"><label class="nx"><input type="checkbox" id="iu"' +
    (vals.RHAPSOD_TS3_CHANNEL_ID ? " checked" : "") +
    "> Usar el número del canal en vez del nombre</label></div>" +
    '<div class="f" id="fid" style="display:' +
    useId +
    '"><label for="icid">Número del canal (ID)</label><input id="icid" type="number" placeholder="110" value="' +
    escJs(vals.RHAPSOD_TS3_CHANNEL_ID || "") +
    '"><div class="h">En TeamSpeak, tocá el canal y mirá el panel de la derecha</div></div>' +
    '<div class="f"><label for="icp">Contraseña del canal <span class="ob">opcional</span></label><input id="icp" type="password" placeholder="' +
    secretHint("RHAPSOD_TS3_CHANNEL_PASSWORD", "Si el canal tiene contraseña") +
    '"></div>' +
    '<div class="a"><button class="b bs" onclick="prev()">Atrás</button><button class="b bp" onclick="next()">Siguiente</button></div>'
  );
}

function rA() {
  var br = vals.RHAPSOD_OPUS_BITRATE || "128000";
  return (
    '<h2>Audio</h2><p class="sub">Los valores de fábrica andan bien para casi todos</p>' +
    '<div class="f"><label for="ibr">Calidad</label><select id="ibr"><option value="64000"' +
    (br === "64000" ? " selected" : "") +
    '>64 kbps</option><option value="96000"' +
    (br === "96000" ? " selected" : "") +
    '>96 kbps</option><option value="128000"' +
    (br === "128000" ? " selected" : "") +
    '>128 kbps (recomendado)</option><option value="160000"' +
    (br === "160000" ? " selected" : "") +
    '>160 kbps</option></select><div class="h">Más alto suena mejor y usa más internet</div></div>' +
    '<div class="f"><label for="il">Volumen parejo entre canciones (LUFS)</label><input id="il" type="number" min="-30" max="0" step="1" placeholder="-14" value="' +
    escJs(vals.RHAPSOD_LOUDNESS_TARGET_LUFS || "-14") +
    '"><div class="h">-14 es lo que usan Spotify y YouTube. Más bajo suena más suave</div></div>' +
    '<div class="f"><label for="iv">Mensajes en el chat</label><select id="iv"><option value="false"' +
    (vals.RHAPSOD_VERBOSE !== "true" ? " selected" : "") +
    '>Solo lo importante</option><option value="true"' +
    (vals.RHAPSOD_VERBOSE === "true" ? " selected" : "") +
    '>Detallados</option></select><div class="h">Detallados avisa también cada paso de la búsqueda</div></div>' +
    '<div class="a"><button class="b bs" onclick="prev()">Atrás</button><button class="b bp" onclick="next()">Siguiente</button></div>'
  );
}

function rY() {
  setTimeout(checkYt, 50);
  var st =
    yt.ok === true
      ? '<div class="tr ok">YouTube OK' +
        (yt.ms ? " (" + yt.ms + " ms)" : "") +
        "</div>"
      : yt.ok === false
        ? '<div class="tr fl">Fallo: ' +
          escJs(yt.err || "desconocido") +
          "</div>"
        : '<div class="tr ld">Probando YouTube...</div>';
  return (
    '<h2>YouTube</h2><p class="sub">Sin esto el bot no reproduce música de YouTube</p>' +
    '<div id="yh">' +
    st +
    "</div>" +
    '<div class="f"><label for="ick2">Cookies de YouTube (cookies.txt) <span class="ob">recomendado</span></label><textarea id="ick2" rows="4" placeholder="Pegá acá el contenido de tu cookies.txt"></textarea><div class="h">En tu navegador: extensión Get cookies.txt LOCALLY, exportá con la sesión de youtube.com abierta y pegá el contenido</div></div>' +
    '<div id="yts" class="tr"></div>' +
    '<div class="a"><button class="b bs" onclick="prev()">Atrás</button><button class="b bs" onclick="saveCookies(this)">Guardar cookies</button><button class="b bp" onclick="next()">Siguiente</button></div>'
  );
}

function escJs(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function checkYt() {
  var el = document.getElementById("yh");
  if (!el) return;
  el.innerHTML = '<div class="tr ld">Probando YouTube...</div>';
  fetch("/api/youtube-health", { headers: H })
    .then(function (r) {
      return r.json();
    })
    .then(function (d) {
      if (d.ok) {
        yt.ok = true;
        yt.ms = d.ms;
        el.innerHTML = '<div class="tr ok">YouTube OK (' + d.ms + " ms)</div>";
      } else {
        yt.ok = false;
        yt.err = d.error;
        el.innerHTML =
          '<div class="tr fl">Fallo: ' +
          escJs(d.error || "desconocido") +
          ". Pegá tus cookies abajo y probá de nuevo.</div>";
      }
    })
    .catch(function (e) {
      yt.ok = false;
      yt.err = e.message;
      el.innerHTML =
        '<div class="tr fl">No se pudo probar: ' + escJs(e.message) + "</div>";
    });
}

function saveCookies(button) {
  if (isBusy(button)) return;
  var t = /** @type {HTMLTextAreaElement|null} */ (
    document.getElementById("ick2")
  );
  var body = t ? t.value.trim() : "";
  if (!body) {
    toast("Pegá el contenido de cookies.txt primero");
    return;
  }
  var el = document.getElementById("yts");
  el.className = "tr ld";
  el.textContent = "Guardando...";
  var saving = fetch("/api/cookies", {
    method: "PUT",
    headers: Object.assign({}, H, { "content-type": "application/json" }),
    body: JSON.stringify({ content: body }),
  })
    .then(function (r) {
      return r.json();
    })
    .then(function (d) {
      if (d.ok) {
        el.className = "tr ok";
        el.textContent = "Cookies guardadas. Probando de nuevo...";
        vals.RHAPSOD_YTDLP_COOKIES_PATH = d.path;
        checkYt();
      } else {
        el.className = "tr fl";
        el.textContent = "Error: " + (d.error || "desconocido");
      }
    })
    .catch(function (e) {
      el.className = "tr fl";
      el.textContent = "No se pudo guardar: " + e.message;
    });
  working(button, saving);
}

function rO() {
  return (
    '<h2>Extras</h2><p class="sub">Todo opcional. Podés seguir sin tocar nada</p>' +
    '<div class="f"><label for="isi">Spotify Client ID <span class="ob">opcional</span></label><input id="isi" placeholder="Para playlists de Spotify" value="' +
    escJs(vals.RHAPSOD_SPOTIFY_CLIENT_ID || "") +
    '"></div>' +
    '<div class="f"><label for="iss">Spotify Client Secret <span class="ob">opcional</span></label><input id="iss" type="password" placeholder="' +
    secretHint("RHAPSOD_SPOTIFY_CLIENT_SECRET", "Client Secret") +
    '" value="' +
    escJs(vals.RHAPSOD_SPOTIFY_CLIENT_SECRET || "") +
    '"></div>' +
    '<div class="dv"></div>' +
    '<div class="f"><label for="ick">Archivo de cookies de YouTube <span class="ob">opcional</span></label><input id="ick" placeholder="Ruta al archivo cookies.txt" value="' +
    escJs(vals.RHAPSOD_YTDLP_COOKIES_PATH || "") +
    '"><div class="h">Se completa solo si las pegaste en el paso anterior</div></div>' +
    '<div class="f"><label for="ida">Dirección del servicio yt-dlp <span class="ob">opcional</span></label><input id="ida" placeholder="http://127.0.0.1:8765" value="' +
    escJs(vals.RHAPSOD_YTDLP_DAEMON_URL || "") +
    '"><div class="h">Hace que las canciones arranquen antes. El instalador ya lo configura</div></div>' +
    '<div class="dv"></div>' +
    '<p class="h">Para hacerte admin, escribí <code>!claim &lt;código&gt;</code> en el chat de TeamSpeak cuando el bot se conecte. El código está en el log del bot.</p>' +
    "<details" +
    (vals.RHAPSOD_ADMIN_UIDS ? " open" : "") +
    '><summary class="h">Avanzado: cargar UIDs de admin a mano</summary>' +
    '<div class="f"><label for="iua">UIDs de admin <span class="ob">opcional</span></label><input id="iua" placeholder="uid1,uid2,uid3" value="' +
    escJs(vals.RHAPSOD_ADMIN_UIDS || "") +
    '"><div class="h">Separados por coma. Dan acceso a !move, !diag, etc.</div></div></details>' +
    '<div class="a"><button class="b bs" onclick="prev()">Atrás</button><button class="b bp" onclick="next()">Siguiente</button></div>'
  );
}

function rR() {
  var rows = [
    ["Servidor", vals.RHAPSOD_TS3_HOST || "Falta"],
    ["Puerto", vals.RHAPSOD_TS3_PORT || "9987"],
    ["Nombre", vals.RHAPSOD_TS3_NICKNAME || "Rhapsod"],
    [
      "Canal",
      vals.RHAPSOD_TS3_CHANNEL_NAME ||
        vals.RHAPSOD_TS3_CHANNEL_ID ||
        "El de entrada",
    ],
    ["Calidad", (vals.RHAPSOD_OPUS_BITRATE || "128000") / 1000 + " kbps"],
    ["Volumen parejo", (vals.RHAPSOD_LOUDNESS_TARGET_LUFS || "-14") + " LUFS"],
    ["Spotify", vals.RHAPSOD_SPOTIFY_CLIENT_ID ? "Configurado" : "No"],
    [
      "YouTube",
      yt.ok === true
        ? "OK"
        : yt.ok === false
          ? "Falla (ver paso YouTube)"
          : "Sin probar",
    ],
    ["Cookies", vals.RHAPSOD_YTDLP_COOKIES_PATH ? "Configurado" : "No"],
    ["Servicio yt-dlp", vals.RHAPSOD_YTDLP_DAEMON_URL ? "Configurado" : "No"],
    ["Admins", vals.RHAPSOD_ADMIN_UIDS || "Con !claim en TeamSpeak"],
  ];
  var h =
    '<h2>Resumen</h2><p class="sub">Revisá que esté todo bien antes de guardar</p>';
  for (var i = 0; i < rows.length; i++) {
    h +=
      '<div class="row"><span>' +
      rows[i][0] +
      "</span><strong>" +
      escJs(rows[i][1]) +
      "</strong></div>";
  }
  h +=
    '<div class="a"><button class="b bs" onclick="prev()">Atrás</button><button class="b bp" onclick="save()">Guardar y reiniciar</button></div>';
  return h;
}

function bind() {
  var box = document.getElementById("w");
  box.onkeydown = function (event) {
    var from = /** @type {HTMLElement} */ (event.target);
    if (event.key !== "Enter" || from.tagName !== "INPUT") return;
    event.preventDefault();
    /** @type {HTMLElement} */ (box.querySelector(".bp")).click();
  };
  var c = document.getElementById("iu");
  if (c)
    c.onchange = function () {
      document.getElementById("fid").style.display =
        /** @type {HTMLInputElement} */ (this).checked ? "block" : "none";
    };
}

// Each step renders only its own fields. Reading a missing field as ""
// blanked what earlier steps collected (the host was gone by the review),
// so a key is only updated when its field is on screen.
function g(id) {
  var e = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
  return e ? e.value.trim() : undefined;
}
function setField(key, id, fallback) {
  var value = g(id);
  if (value !== undefined) vals[key] = value || fallback || "";
}
function setIfFilled(key, id) {
  var value = g(id);
  if (value) vals[key] = value;
}
// Emptying a field that had a value removes it; one that never had any is
// left out.
function setOrClear(key, id) {
  var value = g(id);
  if (value || (value === "" && vals[key])) vals[key] = value;
}
function collect() {
  setField("RHAPSOD_TS3_HOST", "ih");
  setField("RHAPSOD_TS3_PORT", "ip", "9987");
  setField("RHAPSOD_TS3_NICKNAME", "in", "Rhapsod");
  setIfFilled("RHAPSOD_TS3_PASSWORD", "iw");
  setField("RHAPSOD_TS3_CHANNEL_NAME", "ic");
  var byId = /** @type {HTMLInputElement|null} */ (
    document.getElementById("iu")
  );
  if (byId && !byId.checked) {
    if (vals.RHAPSOD_TS3_CHANNEL_ID) vals.RHAPSOD_TS3_CHANNEL_ID = "";
  } else setOrClear("RHAPSOD_TS3_CHANNEL_ID", "icid");
  setIfFilled("RHAPSOD_TS3_CHANNEL_PASSWORD", "icp");
  setField("RHAPSOD_OPUS_BITRATE", "ibr", "128000");
  setField("RHAPSOD_LOUDNESS_TARGET_LUFS", "il", "-14");
  setField("RHAPSOD_VERBOSE", "iv", "false");
  setOrClear("RHAPSOD_SPOTIFY_CLIENT_ID", "isi");
  setIfFilled("RHAPSOD_SPOTIFY_CLIENT_SECRET", "iss");
  setOrClear("RHAPSOD_YTDLP_COOKIES_PATH", "ick");
  setOrClear("RHAPSOD_YTDLP_DAEMON_URL", "ida");
  setOrClear("RHAPSOD_ADMIN_UIDS", "iua");
}

function next() {
  collect();
  if (cur < S.length - 1) {
    cur++;
    render();
  }
}
function prev() {
  collect();
  if (cur > 0) {
    cur--;
    render();
  }
}

function testTs3(button) {
  if (isBusy(button)) return;
  collect();
  if (!vals.RHAPSOD_TS3_HOST) {
    document.getElementById("fh").classList.add("i");
    return;
  }
  var el = document.getElementById("tt");
  el.className = "tr ld";
  el.textContent = "Probando conexión...";
  el.style.display = "block";
  var test = fetch("/api/test-connection", {
    method: "POST",
    headers: Object.assign({}, H, { "content-type": "application/json" }),
    body: JSON.stringify(vals),
  })
    .then(function (r) {
      return r.json();
    })
    .then(function (d) {
      if (d.ok) {
        el.className = "tr ok";
        el.textContent = "Conexión exitosa: " + d.serverName;
        next();
      } else {
        testFailed(el, "Error: " + d.error);
      }
    })
    .catch(function (e) {
      testFailed(el, "No se pudo probar: " + e.message);
    });
  working(button, test);
}

// The probe can fail for reasons that do not stop the bot (a firewall on
// the panel host, ICMP filtering), so a failed test offers to go on.
function testFailed(el, message) {
  el.className = "tr fl";
  el.innerHTML =
    escJs(message) +
    ' <button class="b bs" onclick="next()">Continuar sin probar</button>';
}

function save() {
  collect();
  // Completing the wizard with a real host re-enables auto-connect: the
  // installer ships AUTO_CONNECT=false so the bot boots panel-only for
  // this wizard. Saving without a host leaves that untouched.
  if (vals.RHAPSOD_TS3_HOST) vals.RHAPSOD_TS3_AUTO_CONNECT = "true";
  var btn = /** @type {HTMLButtonElement} */ (document.querySelector(".bp"));
  if (isBusy(btn)) return;
  btn.textContent = "Guardando…";
  var failed = function (message) {
    btn.textContent = "Guardar y reiniciar";
    toast("Error: " + message);
  };
  var saving = fetch("/api/env", {
    method: "PUT",
    headers: Object.assign({}, H, { "content-type": "application/json" }),
    body: JSON.stringify(vals),
  })
    .then(function (r) {
      return r.json();
    })
    .then(function (d) {
      if (d.ok)
        restartBot(btn, function () {
          window.location.href = "/";
        });
      else failed(d.error || "desconocido");
    })
    .catch(function (e) {
      failed(e.message);
    });
  working(btn, saving);
}

initAmbience();
initLiquid();
render();
