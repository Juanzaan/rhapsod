var H = { "content-type": "application/json" };
var lastV = -1;
var lastView = null;
var collapsed = {};

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function render(view) {
  var box = document.getElementById("tree");
  var chs = (view && view.channels) || [];
  lastView = view;
  var cls = (view && view.clients) || [];
  // Spacers are titles in the tree, nobody can be in one.
  var real = chs.filter(function (ch) {
    return !isSpacer(ch.name);
  });
  fxCount(document.getElementById("channelCount"), real.length);
  fxCount(document.getElementById("peopleCount"), cls.length);
  fxCount(
    document.getElementById("emptyCount"),
    real.filter(function (ch) {
      return !cls.some(function (client) {
        return client.cid === ch.cid;
      });
    }).length,
  );
  document.getElementById("visibilityNote").textContent =
    view && view.mode === "full"
      ? "Lista completa. Los cambios aparecen en menos de un minuto."
      : "Vista limitada: todavía se están revisando los canales. Por ahora se ven solo los que tienen gente. Si falta alguien, puede que el bot no tenga permiso para ver ese canal.";
  document.getElementById("treeHint").textContent =
    view && view.mode === "full"
      ? "Hacé clic en un canal para mover el bot ahí."
      : "Vista parcial. Hacé clic en un canal para mover el bot ahí.";
  if (chs.length === 0) {
    renderPeople(chs, cls, "");
    setHtml(
      box,
      '<div class="em">Sin canales disponibles. Comprobá la conexión del bot.</div>',
    );
    return;
  }
  var query = String(
    /** @type {HTMLInputElement} */ (document.getElementById("channelSearch"))
      .value || "",
  )
    .trim()
    .toLowerCase();
  renderPeople(chs, cls, query);
  var filtered = chs;
  if (query) {
    var keep = {};
    var byId = {};
    chs.forEach(function (ch) {
      byId[ch.cid] = ch;
    });
    chs.forEach(function (ch) {
      if (
        ch.name.toLowerCase().indexOf(query) !== -1 ||
        cls.some(function (client) {
          return (
            client.cid === ch.cid &&
            client.name.toLowerCase().indexOf(query) !== -1
          );
        })
      ) {
        var current = ch;
        var path = {};
        while (current && !path[current.cid]) {
          path[current.cid] = true;
          keep[current.cid] = true;
          current = byId[current.parentCid];
        }
      }
    });
    filtered = chs.filter(function (ch) {
      return keep[ch.cid];
    });
  }
  var built = serverTreeHtml(Object.assign({}, view, { channels: filtered }), {
    interactive: true,
    collapsed: query ? {} : collapsed,
  });
  if (!filtered.length) {
    setHtml(
      box,
      '<div class="em">No hay canales ni usuarios que coincidan.</div>',
    );
    return;
  }
  setHtml(box, built.html);
  if (lastV === -1 && document.querySelectorAll)
    fxRise(document.querySelectorAll("#tree .chrow"), 30);
  lastV = view.version;
}

function renderPeople(channels, clients, query) {
  var names = {};
  channels.forEach(function (ch) {
    names[ch.cid] = ch.name;
  });
  var list = clients
    .filter(function (client) {
      return !query || client.name.toLowerCase().indexOf(query) !== -1;
    })
    .sort(function (a, b) {
      return a.name.localeCompare(b.name, "es");
    });
  setHtml(
    document.getElementById("people"),
    list
      .map(function (client) {
        return (
          '<li><button type="button" class="person" title="Llevar el bot con ' +
          esc(client.name) +
          '" onclick="moveBot(' +
          Number(client.cid) +
          ')"><span class="who" style="--c:' +
          personColor(client.name) +
          '">' +
          esc(client.name) +
          '</span><span class="at">' +
          esc(names[client.cid] || "") +
          "</span></button></li>"
        );
      })
      .join("") ||
      '<li class="em">' +
        (query
          ? "Nadie coincide con la búsqueda."
          : "No hay nadie conectado.") +
        "</li>",
  );
}

function filterChannels() {
  if (lastView) render(lastView);
}
function expandChannels(expand) {
  collapsed = {};
  if (lastView) {
    if (!expand)
      (lastView.channels || []).forEach(function (channel) {
        collapsed[channel.cid] = true;
      });
    render(lastView);
  }
}

function toggleCh(e, cid) {
  if (e && e.stopPropagation) e.stopPropagation();
  collapsed[cid] = !collapsed[cid];
  if (lastView) render(lastView);
}

function moveBot(cid) {
  var row = channelButton("tree", cid);
  if (isBusy(row)) return;
  var move = fetch("/api/move", {
    method: "POST",
    headers: Object.assign({}, H, { "content-type": "application/json" }),
    body: JSON.stringify({ cid: cid }),
  })
    .then(function (r) {
      return r.json();
    })
    .then(function (d) {
      toast(
        d.ok ? "Bot en movimiento" : "Error: " + (d.error || "desconocido"),
      );
      if (d.ok) setTimeout(poll, 800);
    })
    .catch(function () {
      toast("Error de conexión");
    });
  working(row, move);
}

function refreshView(button) {
  if (isBusy(button)) return;
  working(button, poll()).then(function (ok) {
    toast(ok ? "Vista actualizada" : "Error de conexión");
  });
}

function poll() {
  return fetch("/api/server", { headers: H })
    .then(function (r) {
      if (r.ok === false) throw new Error("http");
      return r.json();
    })
    .then(function (d) {
      render(d);
      return true;
    })
    .catch(function () {
      paintStatus("retry");
      return false;
    });
}

function live() {
  poll();
  setInterval(function () {
    if (!document.hidden) poll();
  }, 2500);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) poll();
  });
}

(function init() {
  initAmbience();
  initLiquid();
  watchStatus();
  if (document.readyState === "complete") live();
  else window.addEventListener("load", live);
})();
