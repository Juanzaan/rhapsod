var H = { "content-type": "application/json" };
var PP = "idle",
  POS = 0,
  DUR = 0,
  LIVE = false,
  QN = 0,
  volDrag = false,
  lastTracks = -1,
  lastQ = "",
  lastE = "",
  lastC = "",
  lastS = "",
  lastN = "",
  fails = 0;
var anchorPos = 0,
  anchorAt = 0,
  lastChatLen = -1,
  lastBotCid = null,
  hereDue = false;

function fmtT(ms) {
  if (ms == null || !isFinite(ms) || ms < 0) return "--:--";
  var s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2);
}

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Twice: the command is done when it answers, but a new song takes a moment
// longer to show up in the state.
function refreshSoon() {
  refresh();
  setTimeout(refresh, 700);
}

function cmd(c, button) {
  if (isBusy(button)) return;
  working(button, run(c))
    .then(function (message) {
      toast(message);
      refreshSoon();
    })
    .catch(function (error) {
      toast("Error: " + error.message);
      // Undoes whatever the page showed ahead of the answer.
      refresh();
    });
}

function choose(name, value, button) {
  syncSeg(
    name === "loop" ? "loopSeg" : "autoSeg",
    name === "loop" ? "data-l" : "data-a",
    value,
  );
  cmd(name + " " + value, button);
}

function stopAll(button) {
  // Stopping also empties the queue, so it only asks when there is one.
  if (QN > 0 && !confirmed(button, "¿Detener?", "También se vacía la cola."))
    return;
  cmd("stop", button);
}

function clearQueue(button) {
  if (
    confirmed(
      button,
      "¿Vaciar?",
      QN === 1 ? "Se quita 1 pista." : "Se quitan " + QN + " pistas.",
    )
  )
    cmd("clear", button);
}

var beforeMute = 50;
function toggleMute(button) {
  var vol = /** @type {HTMLInputElement} */ (document.getElementById("vol"));
  var now = Number(vol.value);
  if (now > 0) beforeMute = now;
  var next = now > 0 ? 0 : beforeMute;
  vol.value = String(next);
  paintVolume(next);
  cmd("volume " + next, button);
}

function run(c) {
  return fetch("/api/command", {
    method: "POST",
    headers: Object.assign({}, H, { "content-type": "application/json" }),
    body: JSON.stringify({ command: c }),
  })
    .catch(function () {
      throw new Error("sin conexión con el bot");
    })
    .then(function (r) {
      return r.json();
    })
    .then(function (d) {
      if (!d.ok) throw new Error(d.error || "desconocido");
      return d.response || "OK";
    });
}

var prepareTimer = 0,
  prepared = "";
// The bot starts looking the song up on a typing pause, so it is closer to
// ready when it is added.
function prepareSong() {
  clearTimeout(prepareTimer);
  prepareTimer = setTimeout(function () {
    var el = /** @type {HTMLInputElement} */ (document.getElementById("pi"));
    var q = el.value.trim();
    if (q.length < 4 || q === prepared) return;
    prepared = q;
    fetch("/api/prepare", {
      method: "POST",
      headers: Object.assign({}, H, { "content-type": "application/json" }),
      body: JSON.stringify({ input: q }),
    }).catch(function () {});
  }, 600);
}

function play() {
  clearTimeout(prepareTimer);
  var el = /** @type {HTMLInputElement} */ (document.getElementById("pi"));
  var q = el.value.trim();
  if (!q) {
    askFor(el);
    return;
  }
  var button = /** @type {HTMLButtonElement} */ (
    document.getElementById("addTrack")
  );
  if (isBusy(button)) return;
  button.textContent = "Agregando…";
  var nx = /** @type {HTMLInputElement|null} */ (
    document.getElementById("nxChk")
  );
  working(button, run((nx && nx.checked ? "playnext " : "play ") + q))
    .then(function (message) {
      if (el.value.trim() === q) el.value = "";
      toast(message);
      refresh();
    })
    .catch(function (error) {
      toast("Error: " + error.message);
    })
    .finally(function () {
      button.textContent = "Agregar a la cola";
    });
}

function tuneRadio() {
  var el = /** @type {HTMLInputElement} */ (
    document.getElementById("radioQuery")
  );
  var query = el.value.trim();
  var button = /** @type {HTMLButtonElement} */ (
    document.getElementById("radioTune")
  );
  if (!query) {
    askFor(el);
    return;
  }
  if (isBusy(button)) return;
  working(button, run("radio " + query))
    .then(function (message) {
      toast(message);
      refresh();
    })
    .catch(function (error) {
      toast("Error: " + error.message);
    });
}

// The page flips at once instead of waiting for the bot; a failed command
// refreshes and puts it back.
function togglePlay() {
  if (PP === "idle") {
    var input = document.getElementById("pi");
    input.scrollIntoView({ block: "center" });
    askFor(input);
    return;
  }
  var pausing = PP === "playing" || PP === "buffering";
  POS = anchorPos = livePos();
  anchorAt = Date.now();
  PP = pausing ? "paused" : "playing";
  setLamp(PP);
  cmd(pausing ? "pause" : "resume", document.getElementById("ppBtn"));
}

function rmQ(n, button) {
  if (isBusy(button)) return;
  var row = button && button.closest ? button.closest(".qi") : null;
  var exit = row
    ? fx(
        row,
        [
          { minWidth: row.offsetWidth + "px", opacity: 1, flexGrow: 0 },
          { minWidth: "0px", opacity: 0, flexGrow: 0 },
        ],
        { duration: 260, easing: "ease-in", fill: "forwards" },
      )
    : null;
  // A refused removal (someone else's track) must bring the row back,
  // and a successful one redraws the list so no faded row lingers.
  working(button, run("remove " + n))
    .then(function (message) {
      toast(message);
      lastQ = "";
      refresh();
    })
    .catch(function (error) {
      if (exit) exit.cancel();
      toast("Error: " + error.message);
    });
}

// Dragging is a mouse shortcut; the arrow button does it for everyone else.
function initDrag() {
  var list = document.getElementById("ql"),
    from = -1;
  if (!list.addEventListener) return;
  var row = function (event) {
    var target = /** @type {Element} */ (event.target);
    return target.closest ? target.closest(".qi") : null;
  };
  var place = function (el) {
    return Array.prototype.indexOf.call(list.children, el);
  };
  var clear = function () {
    for (var i = 0; i < list.children.length; i++)
      list.children[i].classList.remove("over", "lifted");
  };
  list.addEventListener("dragstart", function (event) {
    var el = row(event);
    from = place(el);
    if (from < 0) return;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", el.getAttribute("data-title"));
    el.classList.add("lifted");
  });
  list.addEventListener("dragover", function (event) {
    var el = row(event);
    if (from < 0 || !el) return;
    event.preventDefault();
    for (var i = 0; i < list.children.length; i++)
      list.children[i].classList.toggle(
        "over",
        list.children[i] === el && i !== from,
      );
  });
  list.addEventListener("drop", function (event) {
    var to = place(row(event));
    event.preventDefault();
    clear();
    if (from >= 0 && to >= 0 && to !== from)
      cmd("move " + (from + 1) + " " + (to + 1));
    from = -1;
  });
  list.addEventListener("dragend", function () {
    clear();
    from = -1;
  });
}

function initShortcuts() {
  if (!document.addEventListener) return;
  document.addEventListener("keydown", function (event) {
    var on = /** @type {Element} */ (event.target);
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    if (
      on.closest &&
      on.closest("input,textarea,select,button,a,[role=slider]")
    )
      return;
    if (event.key === " ") togglePlay();
    else if (event.key === "/") document.getElementById("pi").focus();
    else return;
    event.preventDefault();
  });
}

// Not the bot's jump: that one drops every song it passes over.
function playNow(n, button) {
  if (isBusy(button)) return;
  var first = n > 1 ? run("move " + n + " 1") : Promise.resolve("");
  working(
    button,
    first.then(function () {
      return run("skip");
    }),
  )
    .then(refreshSoon)
    .catch(function (error) {
      toast("Error: " + error.message);
      refresh();
    });
}

function upQ(n, button) {
  if (isBusy(button)) return;
  working(button, run("move " + n + " 1"))
    .then(function (message) {
      toast(message);
      refresh();
    })
    .catch(function (error) {
      toast("Error: " + error.message);
    });
}

function paintVolume(value) {
  document.getElementById("volv").textContent = value + "%";
  var vol = document.getElementById("vol");
  if (vol.style && vol.style.setProperty)
    vol.style.setProperty("--v", String(value));
  var mute = document.getElementById("mute"),
    off = Number(value) === 0;
  mute.setAttribute("aria-pressed", String(off));
  mute.title = off ? "Volver a activar el sonido" : "Silenciar";
}

function moveBot(cid) {
  var row = channelButton("srvTree", cid);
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
      if (d.ok) setTimeout(refresh, 800);
    })
    .catch(function () {
      toast("Error de conexión");
    });
  working(row, move);
}

function renderServerCard(view) {
  var box = document.getElementById("srvTree");
  if (!view || !view.channels || view.channels.length === 0) {
    box.innerHTML =
      '<div class="em">Sin canales todavía. Comprobá que el bot esté conectado.</div>';
    document.getElementById("srvCount").textContent = "";
    return;
  }
  var built = serverTreeHtml(view, { interactive: false, collapsed: {} });
  var n = (view.clients || []).length;
  var here = view.channels.filter(function (ch) {
    return ch.cid === view.botChannelId;
  })[0];
  document.getElementById("chNow").textContent = here ? "En " + here.name : "";
  document.getElementById("srvCount").textContent =
    n + (n === 1 ? " usuario" : " usuarios");
  box.innerHTML = built.html;
  // On a big server the bot's channel sat below the fold, blanked out by
  // the counter. Bring it into view when it first shows or the bot moves,
  // never on other refreshes, so a user's own scroll is left alone.
  if (view.botChannelId !== lastBotCid) {
    lastBotCid = view.botChannelId;
    hereDue = true;
  }
  showHere();
}

function showHere() {
  if (!hereDue) return;
  // Row heights change when the web fonts arrive; measuring before that
  // left the channel below the edge on some loads. paintMores retries.
  if (document.fonts && document.fonts.status !== "loaded") return;
  hereDue = false;
  var box = document.getElementById("srvTree");
  var here = box.querySelector ? box.querySelector(".chrow.here") : null;
  if (!here) return;
  var top = box.getBoundingClientRect().top;
  var r = here.getBoundingClientRect();
  if (r.bottom > box.getBoundingClientRect().bottom - 24)
    box.scrollTop += r.top - top - 8;
}

function sendChat() {
  var el = /** @type {HTMLInputElement} */ (document.getElementById("chatIn"));
  var button = document.getElementById("chatSend");
  var q = el.value.trim();
  if (!q) {
    askFor(el);
    return;
  }
  if (isBusy(button)) return;
  var sending = fetch("/api/chat", {
    method: "POST",
    headers: Object.assign({}, H, { "content-type": "application/json" }),
    body: JSON.stringify({ text: q }),
  })
    .then(function (r) {
      return r.json();
    })
    .then(function (d) {
      if (!d.ok) {
        toast("Error: " + (d.error || "desconocido"));
        return;
      }
      // Kept until it is sent, so a failed message is not lost.
      if (el.value.trim() === q) el.value = "";
      refreshSoon();
    })
    .catch(function () {
      toast("Error de conexión");
    });
  working(button, sending);
}

function renderChat(msgs) {
  var list = document.getElementById("chat");
  var empty = document.getElementById("chatEmpty");
  if (!msgs || msgs.length === 0) {
    list.innerHTML = "";
    empty.style.display = "block";
    return;
  }
  empty.style.display = "none";
  var nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
  var h = "";
  for (var i = 0; i < msgs.length; i++) {
    var m = msgs[i];
    var who = m.from || (m.outgoing ? "Rhapsod" : "?");
    var tint = m.outgoing ? "" : ' style="--c:' + personColor(who) + '"';
    h +=
      '<li><span class="qn">' +
      esc(hourOf(m.ts)) +
      '</span><span class="' +
      (m.outgoing ? "cmB" : "cnm") +
      '"' +
      tint +
      ">" +
      esc(who) +
      '</span><span class="cmt">' +
      esc(m.text) +
      "</span></li>";
  }
  list.innerHTML = h;
  if (lastChatLen >= 0 && msgs.length > lastChatLen && list.children)
    fxRise(
      Array.prototype.slice.call(
        list.children,
        list.children.length - (msgs.length - lastChatLen),
      ),
      60,
    );
  lastChatLen = msgs.length;
  if (nearBottom) list.scrollTop = list.scrollHeight;
}

function seekEv(e) {
  if (!DUR || DUR <= 0) return;
  var bar = document.getElementById("seek");
  var r = bar.getBoundingClientRect();
  var x =
    (e.touches && e.touches[0] ? e.touches[0].clientX : e.clientX) - r.left;
  var ratio = Math.max(0, Math.min(1, x / r.width));
  var sec = Math.floor((ratio * DUR) / 1000);
  POS = ratio * DUR;
  anchorPos = POS;
  anchorAt = Date.now();
  paintTime();
  cmd("seek " + sec);
}

var OUT_TITLE = {
  lyrics: "Letra",
  history: "Historial",
  tops: "Más escuchados",
  "playlist list": "Playlists",
  stats: "Estadísticas",
};
// The bot answers in text; past songs get a button to ask for them again.
function historyHtml(text) {
  return text
    .split("\n")
    .map(function (line) {
      var m = /^\d+\. (.+) \(por .*\)$/.exec(line);
      return m
        ? '<div class="again"><span>' +
            esc(line) +
            '</span><button type="button" class="ch" data-title="' +
            esc(m[1]) +
            '" onclick="playAgain(this)">Agregar</button></div>'
        : "";
    })
    .join("");
}
function playAgain(button) {
  cmd("play " + button.getAttribute("data-title"), button);
}

function showOut(c, button) {
  if (isBusy(button)) return;
  var card = document.getElementById("dwCard");
  var pre = document.getElementById("dw");
  var wasOpen = card.style.display === "block";
  card.style.display = "block";
  document.getElementById("dwTitle").textContent = OUT_TITLE[c] || "Salida";
  pre.textContent = "Cargando…";
  card.scrollIntoView({ block: "nearest" });
  if (!wasOpen)
    fx(
      card,
      [
        { opacity: 0, transform: "translateY(14px) scale(.98)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 420, easing: "cubic-bezier(.2,.8,.2,1)" },
    );
  working(button, run(c))
    .then(function (t) {
      var songs = c === "history" ? historyHtml(t) : "";
      if (songs) pre.innerHTML = songs;
      else pre.textContent = t;
    })
    .catch(function (e) {
      pre.textContent = "Error: " + e.message;
    });
}

function closeOut() {
  document.getElementById("dwCard").style.display = "none";
}

function livePos() {
  return PP === "playing" && DUR > 0
    ? Math.min(DUR, anchorPos + (Date.now() - anchorAt))
    : POS;
}

function paintBar() {
  if (DUR <= 0) return;
  document.getElementById("seekf").style.width =
    Math.min(100, (livePos() / DUR) * 100) + "%";
}

function setOffline(off) {
  var root = document.documentElement;
  if (root && root.setAttribute)
    root.setAttribute("data-offline", off ? "true" : "false");
  if (off) water.playing = false;
}

function paintTime() {
  document.getElementById("tcur").textContent =
    DUR > 0 || LIVE ? fmtT(POS) : "";
  document.getElementById("tdur").textContent =
    DUR > 0 ? fmtT(DUR) : LIVE ? "en vivo" : "";
  document.getElementById("tsep").textContent = DUR > 0 ? " de " : " ";
  var f = document.getElementById("seekf");
  var bar = document.getElementById("seek");
  bar.setAttribute(
    "aria-valuenow",
    String(DUR > 0 ? Math.min(100, Math.round((POS / DUR) * 100)) : 0),
  );
  bar.setAttribute(
    "aria-valuetext",
    DUR > 0 ? fmtT(POS) + " de " + fmtT(DUR) : "Sin duración disponible",
  );
  bar.setAttribute("aria-disabled", String(DUR <= 0));
  if (DUR > 0) {
    bar.classList.remove("live");
    f.style.width = Math.min(100, (livePos() / DUR) * 100) + "%";
  } else if (PP === "playing" || PP === "buffering") {
    bar.classList.add("live");
    f.style.width = "100%";
  } else {
    bar.classList.remove("live");
    f.style.width = "0%";
  }
}

var STATE_LABEL = {
  playing: "Sonando",
  buffering: "Cargando",
  paused: "En pausa",
};
function setLamp(state) {
  document
    .getElementById("playerCard")
    .setAttribute("data-playing", String(state === "playing"));
  setLive(state === "playing");
  document.getElementById("nsState").textContent =
    STATE_LABEL[state] || "En espera";
  document.getElementById("ppLabel").textContent =
    state === "playing" || state === "buffering"
      ? "Pausar"
      : state === "paused"
        ? "Reanudar"
        : "Elegir música";
  var idle = state === "idle";
  document.getElementById("playerCard").setAttribute("data-idle", String(idle));
  setEnabled("skipBtn", !idle);
  setEnabled("stopBtn", !idle || QN > 0);
}

function setEnabled(id, on) {
  /** @type {HTMLButtonElement} */ (document.getElementById(id)).disabled = !on;
}

function syncSeg(id, attr, val) {
  var btns = document.getElementById(id).querySelectorAll("button");
  for (var i = 0; i < btns.length; i++) {
    var b = btns[i];
    var on = b.getAttribute(attr) === val;
    if (on) b.classList.add("on");
    else b.classList.remove("on");
    b.setAttribute("aria-pressed", String(on));
  }
}

function checkYt(manual, button) {
  if (isBusy(button)) return;
  var el = document.getElementById("ytRes");
  if (manual) {
    el.textContent = "...";
    el.className = "sv";
  }
  var check = fetch("/api/youtube-health", { headers: H })
    .then(function (r) {
      return r.json();
    })
    .then(function (d) {
      if (d.ok) {
        el.textContent = "OK";
        el.className = "sv am";
      } else {
        el.textContent = "FALLA";
        el.className = "sv bad";
      }
    })
    .catch(function () {
      el.textContent = "?";
    });
  working(button, check);
}

function refresh() {
  fetch("/api/state", { headers: H })
    .then(function (r) {
      return r.json();
    })
    .then(function (d) {
      fails = 0;
      setOffline(false);
      PP = d.playerState || "idle";
      POS =
        typeof d.positionMs === "number" && d.positionMs >= 0
          ? d.positionMs
          : 0;
      DUR =
        typeof d.durationMs === "number" && d.durationMs > 0 ? d.durationMs : 0;
      anchorPos = POS;
      anchorAt = Date.now();
      QN = d.queueLength || 0;
      setLamp(PP);
      var titleNow = d.currentTitle || "";
      LIVE = titleNow !== "" && DUR <= 0;
      // Measured before the queue is redrawn: the new song's color rises
      // from the block it was waiting in.
      followSong(d, queueBox(titleNow));
      meltTitle(titleNow || "Elegí qué suena");
      document.getElementById("nt").title = titleNow;
      document.title =
        (titleNow
          ? (PP === "paused" ? "En pausa: " : "") + titleNow + " - "
          : "") + "Rhapsod";
      paintTime();
      var by = titleNow ? d.currentRequester || "" : "";
      document.getElementById("trackDetail").textContent = titleNow
        ? d.currentArtist || ""
        : "Agregá una canción y arranca la noche.";
      document.getElementById("trackBy").innerHTML = by
        ? "A pedido de <b>" + esc(by) + "</b>"
        : "";
      document.getElementById("nowTitle").textContent =
        titleNow || "Nada todavía";
      document.getElementById("nowBy").textContent = by;
      fxCount(document.getElementById("qc"), d.queueLength, " en la cola");
      if (!volDrag && typeof d.volume === "number") {
        /** @type {HTMLInputElement} */ (document.getElementById("vol")).value =
          d.volume;
        paintVolume(d.volume);
      }
      syncSeg("loopSeg", "data-l", d.loopMode || "off");
      syncSeg("autoSeg", "data-a", d.autoplay ? "on" : "off");
      if (typeof d.tracksPlayed === "number" && d.tracksPlayed !== lastTracks) {
        lastTracks = d.tracksPlayed;
        fxCount(document.getElementById("stTracks"), d.tracksPlayed);
      }
      if (typeof d.uptimeMs === "number") {
        var m = Math.floor(d.uptimeMs / 60000);
        var up =
          m < 60
            ? "activo " + m + " min"
            : "activo " + Math.floor(m / 60) + " h";
        var dc =
          d.disconnects && typeof d.disconnects.count === "number"
            ? d.disconnects.count
            : 0;
        document.getElementById("uptime").textContent =
          dc > 0 ? up + " · " + dc + (dc === 1 ? " corte" : " cortes") : up;
      }
      // Connection only: playback state lives in the player card, and the
      // nav repeating it was the redundancy the old lamp had.
      paintStatus(d.connected ? "on" : "off");
      var qj = JSON.stringify(d.queue || []);
      if (qj !== lastQ) {
        lastQ = qj;
        renderQueue(d.queue || []);
      }
      paintStarts(d.queue || []);
      renderErrors(d.errors || { totalErrors: 0, byCategory: {}, recent: [] });
      renderNotices(d.notices || []);
      var cj = JSON.stringify(d.chat || []);
      if (cj !== lastC) {
        lastC = cj;
        renderChat(d.chat || []);
      }
      var sj = JSON.stringify(d.server || null);
      if (sj !== lastS) {
        lastS = sj;
        renderServerCard(d.server);
      }
      paintMores();
    })
    .catch(function () {
      // Never fail silently: a stalled tunnel or a waking VPS looks like a
      // dead page otherwise. The 5s poll keeps retrying on its own.
      fails++;
      if (fails > 1) {
        setOffline(true);
        paintStatus("retry");
      }
    });
}

function queueBox(title) {
  var list = document.getElementById("ql");
  var rows = (list && list.children) || [];
  for (var i = 0; i < rows.length; i++)
    if (rows[i].getAttribute("data-title") === title)
      return stageBox(rows[i].querySelector(".blk"));
  return stageBox(document.getElementById("nowBlk"));
}

// Tracks carry no id, so the same song queued twice is told apart by count.
function queueKeys(queue) {
  var seen = {};
  return queue.map(function (t) {
    var key = (t.source || "") + "|" + t.title + "|" + (t.requestedBy || "");
    seen[key] = (seen[key] || 0) + 1;
    return key + "|" + seen[key];
  });
}

function renderQueue(queue) {
  var list = document.getElementById("ql");
  var none = queue.length === 0;
  // Shuffle and clear do nothing on an empty queue.
  document.getElementById("qf").hidden = none;
  document.getElementById("qe").style.display = none ? "flex" : "none";
  var before = {};
  var rows = list.children || [];
  for (var r = 0; r < rows.length; r++)
    before[rows[r].getAttribute("data-key")] =
      rows[r].getBoundingClientRect().left;
  var drawn = list.getAttribute("data-drawn") === "true";
  var keys = queueKeys(queue);
  var h = "";
  for (var i = 0; i < queue.length; i++) {
    var t = queue[i];
    var title = esc(t.title || "Sin título");
    var n = i + 1;
    h +=
      '<li class="qi" draggable="true" data-key="' +
      esc(keys[i]) +
      '" data-title="' +
      title +
      '" style="--c:' +
      personColor(t.requestedBy) +
      ";--d:" +
      Math.round((t.durationMs || 210000) / 1000) +
      '"><span class="at"></span><div class="blk"><strong class="qt" title="' +
      title +
      '">' +
      title +
      "</strong>" +
      (t.requestedBy
        ? '<span class="qr">' + esc(t.requestedBy) + "</span>"
        : "") +
      '<span class="qd">' +
      (t.durationMs ? fmtT(t.durationMs) : "") +
      '</span></div><div class="qa"><button type="button" class="ic" title="Escuchar ahora" aria-label="Escuchar ahora la pista ' +
      n +
      '" onclick="playNow(' +
      n +
      ',this)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5l12 7-12 7z" fill="currentColor"/></svg></button>' +
      (i > 0
        ? '<button type="button" class="ic" title="Poner primera" aria-label="Poner primera la pista ' +
          n +
          '" onclick="upQ(' +
          n +
          ',this)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V5M5 12l7-7 7 7"/></svg></button>'
        : "") +
      '<button type="button" class="ic qx" title="Quitar" aria-label="Quitar pista ' +
      n +
      '" onclick="rmQ(' +
      n +
      ',this)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div></li>';
  }
  list.innerHTML = h;
  list.setAttribute("data-drawn", "true");
  // Emptied while scrolled along: the block that plays now would stay cut.
  if (none) document.getElementById("strip").scrollLeft = 0;
  if (drawn) settleQueue(list, before);
}

// Blocks that were already there slide to their place and overshoot a
// little; new ones land like a drop.
function settleQueue(list, before) {
  var rows = list.children || [];
  for (var i = 0; i < rows.length; i++) {
    var left = before[rows[i].getAttribute("data-key")];
    if (left === undefined) {
      fx(
        rows[i].querySelector(".blk"),
        [
          { transform: "translateY(-90px) scale(.25)", opacity: 0 },
          { transform: "scale(1.14,.84)", opacity: 1, offset: 0.45 },
          { transform: "scale(.94,1.08)", offset: 0.65 },
          { transform: "scale(1.03,.98)", offset: 0.82 },
          { transform: "none" },
        ],
        { duration: 520, easing: "ease-out" },
      );
      continue;
    }
    var dx = left - rows[i].getBoundingClientRect().left;
    if (Math.abs(dx) < 2) continue;
    fx(
      rows[i],
      [
        { transform: "translateX(" + dx + "px)" },
        { transform: "translateX(" + -dx * 0.06 + "px)", offset: 0.6 },
        { transform: "translateX(" + dx * 0.025 + "px)", offset: 0.82 },
        { transform: "none" },
      ],
      { duration: 620, easing: "cubic-bezier(.2,.8,.2,1)" },
    );
  }
}

function hourOf(ts) {
  return new Date(ts).toLocaleTimeString("es", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

// When each song starts. Live radio and unknown lengths have no end, so
// everything after one is only "después".
function paintStarts(queue) {
  var rows = document.getElementById("ql").children || [];
  var at = PP === "idle" ? Date.now() : LIVE ? NaN : Date.now() + DUR - POS;
  for (var i = 0; i < queue.length; i++) {
    var slot =
      rows[i] && rows[i].querySelector ? rows[i].querySelector(".at") : null;
    if (slot) slot.textContent = isFinite(at) ? hourOf(at) : "Después";
    at += queue[i].durationMs || NaN;
  }
  document.getElementById("qEnd").textContent =
    isFinite(at) && at > Date.now() + 1000
      ? ", música hasta las " + hourOf(at)
      : "";
}

var SEVERITY_LABEL = {
  critical: "Crítico",
  error: "Error",
  warning: "Atención",
  info: "Info",
};

function sinceLabel(ts) {
  var mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (mins < 1) return "recién";
  if (mins < 60) return "hace " + mins + " min";
  var hours = Math.round(mins / 60);
  if (hours < 48) return "hace " + hours + " h";
  return "hace " + Math.round(hours / 24) + " días";
}

// Open notices come worst first from the registry; ignored ones stay listed,
// dimmed, so the owner still sees them until they resolve or worsen.
function renderNotices(list) {
  var nj = JSON.stringify(list);
  if (nj === lastN) return;
  lastN = nj;
  var card = document.getElementById("noticesCard");
  var link = document.getElementById("noticesLink");
  if (!list.length) {
    card.hidden = link.hidden = true;
    return;
  }
  var active = list.filter(function (n) {
    return !n.ignored;
  });
  card.hidden = false;
  link.hidden = active.length === 0;
  link.textContent =
    active.length + (active.length === 1 ? " aviso" : " avisos");
  card.setAttribute("data-worst", active.length ? active[0].severity : "none");
  var ignored = list.length - active.length;
  document.getElementById("noticesCount").textContent =
    active.length +
    (active.length === 1 ? " abierto" : " abiertos") +
    (ignored
      ? " · " + ignored + (ignored === 1 ? " ignorado" : " ignorados")
      : "");
  var h = "";
  for (var i = 0; i < list.length; i++) {
    var n = list[i];
    var sev = SEVERITY_LABEL[n.severity] ? n.severity : "info";
    h +=
      '<li class="notice' +
      (n.ignored ? " ignored" : "") +
      '"><span class="sev sev-' +
      sev +
      '">' +
      SEVERITY_LABEL[sev] +
      '</span><div><div class="notice-title">' +
      esc(n.title) +
      '</div><div class="notice-detail">' +
      esc(n.detail) +
      '</div><div class="notice-meta">' +
      esc(sinceLabel(n.since)) +
      (n.count > 1 ? " · " + n.count + " veces" : "") +
      (n.ignored ? " · ignorado hasta que empeore" : "") +
      "</div></div>" +
      (n.ignored
        ? "<span></span>"
        : '<button class="ch" data-key="' +
          esc(n.key) +
          '" onclick="ignoreNotice(this)" title="Ocultar hasta que empeore">Ignorar</button>') +
      "</li>";
  }
  setHtml(document.getElementById("noticeList"), h);
}

function ignoreNotice(button) {
  var key = button.getAttribute("data-key");
  button.disabled = true;
  fetch("/api/notices/ignore", {
    method: "POST",
    headers: H,
    body: JSON.stringify({ key: key }),
  })
    .then(function (r) {
      return r.json();
    })
    .then(function (d) {
      if (!d.ok) {
        button.disabled = false;
        toast("Error: " + (d.error || "desconocido"));
        return;
      }
      toast("Aviso ignorado hasta que empeore");
      lastN = "";
      refresh();
    })
    .catch(function () {
      button.disabled = false;
      toast("Error de conexión");
    });
}

var ERROR_LABEL = {
  auth: "Acceso",
  timeout: "Sin respuesta",
  "rate-limit": "Demasiados pedidos",
  "not-found": "No encontrado",
  playback: "Reproducción",
};

function renderErrors(e) {
  var ej = JSON.stringify(e);
  if (ej === lastE) return;
  lastE = ej;
  var ec = document.getElementById("ec");
  // At zero the empty state already says so.
  ec.textContent = e.totalErrors > 0 ? e.totalErrors + " total" : "";
  ec.className = e.totalErrors > 0 ? "rv bad" : "rv";
  var k = document.getElementById("ek");
  var cats = e.byCategory || {};
  var names = Object.keys(cats);
  var kh = "";
  // With one category the chip only repeats the total.
  for (var i = 0; names.length > 1 && i < names.length; i++) {
    var n = names[i];
    kh +=
      '<span class="chip">' +
      esc(ERROR_LABEL[n] || "Otro") +
      " " +
      cats[n] +
      "</span>";
  }
  k.innerHTML = kh;
  var list = document.getElementById("el");
  var empty = document.getElementById("ee");
  var rec = e.recent || [];
  if (rec.length === 0) {
    list.innerHTML = "";
    empty.style.display = "block";
    return;
  }
  empty.style.display = "none";
  var h = "";
  for (var j = rec.length - 1; j >= 0; j--) {
    var r2 = rec[j];
    var t = hourOf(r2.ts);
    var ti = r2.trackTitle || r2.trackId || "";
    h +=
      '<li><span class="qn">' +
      esc(t) +
      '</span><span class="cat">' +
      esc(ERROR_LABEL[r2.category] || "Otro") +
      "</span>" +
      (ti ? esc(ti) + ": " : "") +
      esc(r2.message) +
      "</li>";
  }
  list.innerHTML = h;
}

(function init() {
  initAmbience();
  initLiquid();
  initMore();
  initDrag();
  initShortcuts();
  var seek = document.getElementById("seek");
  seek.addEventListener("click", seekEv);
  seek.addEventListener("keydown", function (event) {
    if (DUR <= 0) return;
    var next = POS;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") next += 5000;
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown")
      next -= 5000;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = DUR;
    else return;
    event.preventDefault();
    POS = Math.max(0, Math.min(DUR, next));
    anchorPos = POS;
    anchorAt = Date.now();
    paintTime();
    cmd("seek " + Math.floor(POS / 1000));
  });
  var vol = /** @type {HTMLInputElement} */ (document.getElementById("vol"));
  vol.addEventListener("pointerdown", function () {
    volDrag = true;
  });
  window.addEventListener("pointerup", function () {
    volDrag = false;
  });
  vol.addEventListener("input", function () {
    paintVolume(vol.value);
  });
  vol.addEventListener("change", function () {
    paintVolume(vol.value);
    cmd("volume " + vol.value);
  });
  seek.addEventListener("pointermove", function (event) {
    var tip = document.getElementById("skTip");
    if (DUR <= 0 || !seek.getBoundingClientRect) {
      tip.textContent = "";
      return;
    }
    var r = seek.getBoundingClientRect(),
      x = Math.max(0, Math.min(r.width, event.clientX - r.left));
    tip.style.left = x + "px";
    tip.textContent = fmtT((x / r.width) * DUR);
  });
  function tick() {
    if (document.hidden) return;
    refresh();
  }
  refresh();
  setInterval(tick, 5000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) refresh();
  });
  setInterval(function () {
    if (PP === "playing" && DUR > 0) {
      POS = livePos();
      paintTime();
    }
  }, 1000);
  // The bar glides between one-second text updates; the text stays on
  // whole seconds so the readout never jitters.
  if (typeof requestAnimationFrame === "function") {
    var glide = function () {
      if (PP === "playing" && !document.hidden && motionOn()) paintBar();
      requestAnimationFrame(glide);
    };
    requestAnimationFrame(glide);
  }
})();

// Hidden scrollbars left a half row as the only hint that a list went on.
function paintMore(boxId, buttonId, units, frameSelector) {
  var box = document.getElementById(boxId);
  var btn = document.getElementById(buttonId);
  if (!box || !btn || !box.querySelectorAll || !box.getBoundingClientRect)
    return;
  // Rows under the bottom fade count as hidden: they read as cut off.
  var limit = box.getBoundingClientRect().bottom - 24;
  // At the end of the list (or with nothing to scroll) nothing is hidden.
  var atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 1;
  var parts = [];
  // A channel box that runs past the edge hides as a whole; the lines that
  // still fit stay visible on their own, so no half box is drawn.
  var frames = frameSelector ? box.querySelectorAll(frameSelector) : [];
  for (var f = 0; f < frames.length; f++) {
    var past = !atEnd && frames[f].getBoundingClientRect().bottom > limit;
    if (frames[f].style) frames[f].style.visibility = past ? "hidden" : "";
  }
  var shown = frames.length > 0 ? "visible" : "";
  for (var u = 0; u < units.length; u++) {
    var rows = box.querySelectorAll(units[u][0]);
    var hidden = 0;
    for (var i = 0; i < rows.length; i++) {
      var cut = !atEnd && rows[i].getBoundingClientRect().bottom > limit;
      // A counted row is blanked out, not left as an unreadable sliver.
      if (rows[i].style) rows[i].style.visibility = cut ? "hidden" : shown;
      if (cut) hidden++;
    }
    if (hidden > 0)
      parts.push(hidden + " " + (hidden === 1 ? units[u][1] : units[u][2]));
  }
  btn.hidden = parts.length === 0;
  btn.textContent = parts.join(" y ") + " más abajo";
}
function paintMores() {
  showHere();
  paintQueueMore();
  paintMore(
    "srvTree",
    "srvMore",
    [
      [".chhead", "canal", "canales"],
      [".users li", "usuario", "usuarios"],
    ],
    ".chrow",
  );
}
// The queue runs sideways, so what does not fit is past the right edge.
function paintQueueMore() {
  var strip = document.getElementById("strip"),
    btn = document.getElementById("qlMore");
  if (!strip || !btn || !strip.querySelectorAll) return;
  var edge = strip.getBoundingClientRect().right - 40,
    rows = strip.querySelectorAll(".qi"),
    hidden = 0;
  for (var i = 0; i < rows.length; i++)
    if (rows[i].getBoundingClientRect().left > edge) hidden++;
  btn.hidden = hidden === 0 && strip.scrollLeft < 2;
  btn.textContent =
    hidden === 0
      ? "Volver al principio"
      : hidden + (hidden === 1 ? " pista más" : " pistas más");
}
function initMore() {
  var strip = document.getElementById("strip"),
    next = document.getElementById("qlMore"),
    tree = document.getElementById("srvTree"),
    down = document.getElementById("srvMore");
  if (next && strip && next.addEventListener)
    next.addEventListener("click", function () {
      var room = strip.scrollWidth - strip.clientWidth - strip.scrollLeft;
      strip.scrollTo({
        left: room < 2 ? 0 : strip.scrollLeft + strip.clientWidth * 0.8,
        behavior: "smooth",
      });
    });
  if (down && tree && down.addEventListener)
    down.addEventListener("click", function () {
      tree.scrollBy({ top: tree.clientHeight * 0.8, behavior: "smooth" });
    });
  if (document.addEventListener)
    document.addEventListener("scroll", paintMores, true);
  setInterval(paintMores, 1000);
  // Web fonts change row heights after the first paint.
  if (document.fonts && document.fonts.ready)
    document.fonts.ready.then(paintMores);
}
