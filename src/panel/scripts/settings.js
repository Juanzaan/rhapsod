var H = { "content-type": "application/json" };

// Some descriptions already say it; appending it again read "(solo lectura)
// (solo lectura)".
// The control is a Sí/No select, so the "true/false" hint goes away.
function boolLabel(text) {
  return text
    .replace(/ ?\(true\/false\)/, "")
    .replace(/true\/false, /, "")
    .replace(/por defecto false/, "por defecto: No")
    .replace(/por defecto true/, "por defecto: Sí");
}

// "Puerto (por defecto 9987)" reads better as a name with a hint below.
function splitLabel(text) {
  var m = /^(.*\S) \(([^()]+)\)$/.exec(text);
  return m
    ? { name: m[1], hint: m[2].charAt(0).toUpperCase() + m[2].slice(1) }
    : { name: text, hint: "" };
}
function hintHtml(text) {
  var hint = splitLabel(text).hint;
  return hint ? '<div class="h">' + esc(hint) + "</div>" : "";
}

function readOnlyLabel(text) {
  return /solo lectura/i.test(text) ? text : text + " (solo lectura)";
}

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function load() {
  fetch("/api/env", { headers: H })
    .then(function (r) {
      if (r.status === 401) throw new Error("auth");
      if (!r.ok) throw new Error("http" + r.status);
      return r.json();
    })
    .then(function (d) {
      if (!d.entries || d.entries.length === 0) {
        document.getElementById("ct").innerHTML =
          '<div class="cd"><div class="em">El bot no puede leer su archivo de entorno. Revisá que el usuario del servicio tenga permiso de lectura sobre RHAPSOD_ENV_FILE.</div></div>';
        return;
      }
      var groups = {};
      var order = ["TeamSpeak 3", "Audio", "Spotify", "Panel", "General"];
      for (var i = 0; i < d.entries.length; i++) {
        var entry = d.entries[i];
        var g =
          entry.key.indexOf("RHAPSOD_TS3") === 0
            ? "TeamSpeak 3"
            : entry.key.indexOf("RHAPSOD_SPOT") === 0
              ? "Spotify"
              : entry.key.indexOf("RHAPSOD_OPUS") === 0 ||
                  entry.key.indexOf("RHAPSOD_LOUD") === 0
                ? "Audio"
                : entry.key.indexOf("RHAPSOD_PANEL") === 0
                  ? "Panel"
                  : "General";
        if (!groups[g]) groups[g] = [];
        groups[g].push(entry);
      }
      var h = "";
      for (var gi = 0; gi < order.length; gi++) {
        var gn = order[gi];
        var entries = groups[gn];
        if (!entries) continue;
        h += '<section class="cd"><h2>' + gn + '</h2><div class="fields">';
        for (var j = 0; j < entries.length; j++) {
          var e = entries[j];
          if (e.editable === false) {
            h +=
              '<div class="f"><label class="fl"><span>' +
              esc(splitLabel(readOnlyLabel(e.description || e.key)).name) +
              '</span><code class="fk">' +
              esc(e.key) +
              '</code></label><div class="h ro">' +
              esc(e.value || "") +
              "</div>" +
              hintHtml(readOnlyLabel(e.description || e.key)) +
              "</div>";
            continue;
          }
          var val = e.masked ? "" : e.value || "";
          if (!e.masked && (val === "true" || val === "false")) {
            h +=
              '<div class="f"><label class="fl" for="setting-' +
              esc(e.key) +
              '"><span>' +
              esc(splitLabel(boolLabel(e.description || e.key)).name) +
              '</span><code class="fk">' +
              esc(e.key) +
              '</code></label><select id="setting-' +
              esc(e.key) +
              '" data-key="' +
              esc(e.key) +
              '" data-initial="' +
              val +
              '"><option value="true"' +
              (val === "true" ? " selected" : "") +
              '>Sí</option><option value="false"' +
              (val === "false" ? " selected" : "") +
              ">No</option></select>" +
              hintHtml(boolLabel(e.description || e.key)) +
              "</div>";
            continue;
          }
          h +=
            '<div class="f"><label class="fl" for="setting-' +
            esc(e.key) +
            '"><span>' +
            esc(splitLabel(e.description || e.key).name) +
            '</span><code class="fk">' +
            esc(e.key) +
            '</code></label><input id="setting-' +
            esc(e.key) +
            '" data-key="' +
            esc(e.key) +
            '" data-initial="' +
            esc(val) +
            '" value="' +
            esc(val) +
            '"' +
            (e.masked
              ? ' type="password" autocomplete="new-password" placeholder="(sin cambios)"'
              : "") +
            ">" +
            hintHtml(e.description || e.key) +
            "</div>";
        }
        h += "</div></section>";
      }
      h +=
        '<div class="save-bar" id="saveBar"><span id="saveNote">Los cambios se aplican al reiniciar el bot; el nombre, al guardar.</span><button class="ch" type="button" onclick="discard()">Descartar</button><button class="btn" type="button" id="saveSettings" onclick="save()">Guardar cambios</button><button class="btn" id="restartNow" type="button" onclick="restartNow(this)">Reiniciar ahora</button></div>';
      document.getElementById("ct").innerHTML = h;
    })
    .catch(function (e) {
      loadFailed(e);
    });
}

var loadRetried = false;
function loadFailed(error) {
  var msg =
    error && error.message === "auth"
      ? "No autorizado: revisá el usuario y la contraseña del panel."
      : error && String(error.message || "").indexOf("http") === 0
        ? "El bot respondió un error (" + error.message + ")."
        : null;
  document.getElementById("ct").innerHTML =
    '<div class="cd"><div class="em">' +
    (msg || "Sin conexión con el bot. Revisá el túnel SSH.") +
    '</div><button class="btn" onclick="load()">Reintentar</button></div>';
  if (!loadRetried && (!error || error.message !== "auth")) {
    loadRetried = true;
    setTimeout(load, 3000);
  }
}

function save() {
  var inputs = /** @type {NodeListOf<HTMLInputElement>} */ (
    document.querySelectorAll("[data-key]")
  );
  var button = /** @type {HTMLButtonElement|null} */ (
    document.getElementById("saveSettings")
  );
  if (isBusy(button)) return;
  if (button) button.textContent = "Guardando…";
  var vals = {};
  for (var i = 0; i < inputs.length; i++) {
    var v = inputs[i].value.trim();
    // Masked secrets render empty: never submit them untouched, or the
    // server would delete them from the env file on every save.
    if (!v && inputs[i].placeholder === "(sin cambios)") continue;
    vals[inputs[i].dataset.key] = v;
  }
  var saving = fetch("/api/env", {
    method: "PUT",
    headers: Object.assign({}, H, { "content-type": "application/json" }),
    body: JSON.stringify(vals),
  })
    .then(function (r) {
      return r.json();
    })
    .then(function (d) {
      toast(
        !d.ok
          ? "Error al guardar: " + (d.error || "desconocido")
          : d.renamed
            ? "Config guardada. El bot ya se llama " +
              d.renamed +
              " en TeamSpeak"
            : d.renameError
              ? "Config guardada. TeamSpeak rechazó el nombre nuevo (" +
                d.renameError +
                "); se aplica al reiniciar"
              : "Config guardada",
      );
      if (d.ok) markSaved();
    })
    .catch(function () {
      toast("Error de conexión");
    })
    .finally(function () {
      if (button) button.textContent = "Guardar cambios";
    });
  working(button, saving);
}

function restartNow(button) {
  if (isBusy(button)) return;
  if (!confirmed(button, "¿Reiniciar?", "La música se corta unos segundos."))
    return;
  restartBot(button, function () {
    window.location.reload();
  });
}

function hasUnsaved() {
  var bar = document.getElementById("saveBar");
  return !!bar && bar.classList.contains("dirty");
}

function discard() {
  var inputs = /** @type {NodeListOf<HTMLInputElement>} */ (
    document.querySelectorAll("[data-key]")
  );
  for (var i = 0; i < inputs.length; i++)
    inputs[i].value = inputs[i].getAttribute("data-initial") || "";
  markDirty();
  toast("Cambios descartados");
}

// Edited fields and the save bar light up until the change is saved, so
// a forgotten edit is visible before navigating away.
function markDirty() {
  var inputs = document.querySelectorAll
    ? document.querySelectorAll("[data-key]")
    : [];
  var changed = 0;
  for (var i = 0; i < inputs.length; i++) {
    var input = inputs[i],
      dirty = input.value !== (input.getAttribute("data-initial") || "");
    if (dirty) changed++;
    if (input.parentNode && input.parentNode.classList)
      input.parentNode.classList.toggle("dirty", dirty);
  }
  var bar = document.getElementById("saveBar"),
    note = document.getElementById("saveNote");
  if (bar && bar.classList) {
    bar.classList.toggle("dirty", changed > 0);
    bar.classList.remove("saved");
  }
  if (note)
    note.textContent =
      changed > 0
        ? (changed === 1
            ? "1 cambio sin guardar"
            : changed + " cambios sin guardar") +
          ". Se aplican al reiniciar el bot; el nombre, al guardar."
        : "Los cambios se aplican al reiniciar el bot; el nombre, al guardar.";
}

function markSaved() {
  var inputs = document.querySelectorAll
    ? document.querySelectorAll("[data-key]")
    : [];
  for (var i = 0; i < inputs.length; i++)
    inputs[i].setAttribute("data-initial", inputs[i].value);
  markDirty();
  var bar = document.getElementById("saveBar"),
    note = document.getElementById("saveNote");
  if (bar && bar.classList) {
    bar.classList.add("saved");
    fx(
      bar,
      [
        { transform: "scale(1)" },
        { transform: "scale(1.015)" },
        { transform: "scale(1)" },
      ],
      { duration: 420, easing: "ease-out" },
    );
  }
  if (note) note.textContent = "Guardado. Se aplica al reiniciar el bot.";
}

initAmbience();
initLiquid();
watchStatus();
var settingsRoot = document.getElementById("ct");
if (settingsRoot && settingsRoot.addEventListener)
  settingsRoot.addEventListener("input", markDirty);
if (settingsRoot && settingsRoot.addEventListener)
  settingsRoot.addEventListener("change", markDirty);
if (window.addEventListener)
  window.addEventListener("beforeunload", function (event) {
    if (hasUnsaved()) event.preventDefault();
  });
load();
