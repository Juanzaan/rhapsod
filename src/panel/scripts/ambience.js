function setScene(value) {
  if (["aurora", "ember", "ocean", "off"].indexOf(value) < 0) value = "aurora";
  var root = document.documentElement;
  if (root && root.setAttribute) root.setAttribute("data-scene", value);
  var sel = /** @type {HTMLSelectElement|null} */ (
    document.getElementById ? document.getElementById("scene") : null
  );
  if (sel) sel.value = value;
  try {
    if (window.localStorage)
      window.localStorage.setItem("rhapsod.scene", value);
  } catch (e) {}
}
// The OS reduced-motion setting is ignored on purpose: Windows turns it on
// with "Animation effects" off, which owners rarely know about, and the
// owner asked for the panel to move regardless. This is an
// owner console, not a public page; the button is the way to stop motion.
var motionPref = null;
function motionMode() {
  return motionPref === "paused" ? "paused" : "running";
}
function applyMotion() {
  var mode = motionMode();
  var root = document.documentElement;
  if (root && root.setAttribute)
    root.setAttribute(
      "data-motion",
      mode === "running" && document.hidden === true ? "paused" : mode,
    );
  var button = /** @type {HTMLButtonElement|null} */ (
    document.getElementById ? document.getElementById("motionToggle") : null
  );
  if (!button) return;
  button.textContent =
    mode === "running" ? "Pausar movimiento" : "Activar movimiento";
  if (button.setAttribute)
    button.setAttribute("aria-pressed", String(mode !== "running"));
  button.disabled = false;
}
function toggleMotion() {
  motionPref = motionMode() === "running" ? "paused" : "running";
  try {
    if (window.localStorage)
      window.localStorage.setItem("rhapsod.motion", motionPref);
  } catch (e) {}
  applyMotion();
}
function initAmbience() {
  var scene = "aurora";
  try {
    if (window.localStorage) {
      scene = window.localStorage.getItem("rhapsod.scene") || scene;
      motionPref = window.localStorage.getItem("rhapsod.motion");
    }
  } catch (e) {}
  setScene(scene);
  applyMotion();
  if (document.addEventListener)
    document.addEventListener("visibilitychange", applyMotion);
  initMotion();
  initScrollFade();
}
// With the scrollbars hidden, a clipped list gives no hint there is more;
// its cut edge fades instead.
function initScrollFade() {
  if (!document.querySelectorAll || !window.addEventListener) return;
  var paint = function () {
    var els = document.querySelectorAll("#srvTree,#chat,#el,.dw");
    for (var i = 0; i < els.length; i++) {
      var el = /** @type {HTMLElement} */ (els[i]);
      var rest = el.scrollHeight - el.clientHeight - el.scrollTop;
      el.style.setProperty("--sf-top", el.scrollTop > 2 ? "28px" : "0px");
      el.style.setProperty("--sf-bot", rest > 2 ? "24px" : "0px");
    }
  };
  document.addEventListener("scroll", paint, true);
  window.addEventListener("resize", paint);
  setInterval(paint, 1000);
  paint();
}
function motionOn() {
  var root = document.documentElement;
  if (!root || !root.getAttribute) return true;
  var mode = root.getAttribute("data-motion");
  return mode !== "paused";
}
function fx(el, frames, opts) {
  if (!motionOn()) return null;
  return fxAlways(el, frames, opts);
}
// Feedback to a click stays on under reduced or paused motion: it is short,
// the person caused it, and without it buttons read as unresponsive.
function fxAlways(el, frames, opts) {
  if (!el || typeof el.animate !== "function") return null;
  try {
    return el.animate(frames, opts);
  } catch (e) {
    return null;
  }
}
function fxRise(nodes, step) {
  if (!nodes) return;
  for (var i = 0; i < nodes.length; i++) {
    fx(
      nodes[i],
      [
        { opacity: 0, transform: "translateY(16px) scale(.985)" },
        { opacity: 1, transform: "none" },
      ],
      {
        duration: 640,
        delay: i * (step || 55),
        easing: "cubic-bezier(.2,.8,.2,1)",
        fill: "backwards",
      },
    );
  }
}
function fxPress(el) {
  fxAlways(
    el,
    [
      { transform: "scale(1)" },
      { transform: "scale(1.05,.86)" },
      { transform: "scale(.97,1.06)" },
      { transform: "scale(1)" },
    ],
    { duration: 380, easing: "ease-out" },
  );
}
function fxCount(el, to, suffix) {
  if (!el) return;
  suffix = suffix || "";
  var from = parseFloat((el.getAttribute && el.getAttribute("data-v")) || "");
  if (el.setAttribute) el.setAttribute("data-v", String(to));
  if (
    !isFinite(from) ||
    from === to ||
    !motionOn() ||
    typeof requestAnimationFrame !== "function"
  ) {
    el.textContent = to + suffix;
    return;
  }
  var start = null;
  function step(ts) {
    if (start === null) start = ts;
    var p = Math.min(1, (ts - start) / 900);
    el.textContent =
      Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))) + suffix;
    if (p < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}
// Everyone gets one color, used for their songs, their messages and their
// name in the channel list. dashboard-design.ts repeats this exact hash so
// the server-rendered first paint and later updates agree.
var PEOPLE_COLORS = [
  "#FF9466",
  "#FFD15C",
  "#8FB8FF",
  "#7FD6B4",
  "#FF9EBB",
  "#C4B0FF",
  "#D3E36B",
  "#7CD3E6",
];
function personColor(name) {
  var text = String(name || "?").toLowerCase();
  var h = 2166136261;
  for (var i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return PEOPLE_COLORS[(h >>> 0) % PEOPLE_COLORS.length];
}
function setSongColor(color) {
  var root = document.documentElement;
  if (root && root.style && root.style.setProperty)
    root.style.setProperty("--song", color);
  try {
    if (window.localStorage)
      window.localStorage.setItem("rhapsod.color", color);
  } catch (e) {}
}
function songColor() {
  var root = document.documentElement;
  var color =
    root && root.style && root.style.getPropertyValue
      ? root.style.getPropertyValue("--song").trim()
      : "";
  return /^#[0-9a-f]{6}$/i.test(color) ? color.toUpperCase() : "#8FB8FF";
}
function setLive(on) {
  var root = document.documentElement;
  if (root && root.setAttribute)
    root.setAttribute("data-live", on ? "true" : "false");
}
var FX_TARGETS = "button,.btn";
function initMotion() {
  if (!document.addEventListener) return;
  document.addEventListener(
    "pointerdown",
    function (ev) {
      var t = /** @type {Element|null} */ (ev.target),
        b = /** @type {HTMLButtonElement|null} */ (
          t && t.closest ? t.closest(FX_TARGETS) : null
        );
      if (b && !b.disabled) fxPress(b);
    },
    { passive: true },
  );
}
// The button shows it is working until the promise settles, and a second
// click meanwhile does nothing.
function isBusy(button) {
  return !!(
    button &&
    button.getAttribute &&
    button.getAttribute("aria-busy") === "true"
  );
}
function working(button, promise) {
  if (!button || !button.setAttribute) return promise;
  button.setAttribute("aria-busy", "true");
  var done = function () {
    button.setAttribute("aria-busy", "false");
  };
  promise.then(done, done);
  return promise;
}
// Asks on the button itself: the first click arms it, the second one within
// four seconds goes ahead.
function confirmed(button, question, warning) {
  var disarm = button.disarm;
  if (disarm) {
    disarm();
    return true;
  }
  var html = button.innerHTML,
    label = button.getAttribute("aria-label");
  button.textContent = question;
  button.removeAttribute("aria-label");
  button.classList.add("ask");
  toast(warning + " Tocá de nuevo para confirmar.");
  var timer = setTimeout(function () {
    button.disarm();
  }, 4000);
  button.disarm = function () {
    clearTimeout(timer);
    button.disarm = null;
    button.innerHTML = html;
    if (label) button.setAttribute("aria-label", label);
    button.classList.remove("ask");
  };
  return false;
}
// Any answer, even a refusal to a closed session, means the bot is back.
function restartBot(button, back) {
  var alive = function (left) {
    return fetch("/api/health").catch(function () {
      if (left <= 0) throw new Error("timeout");
      return later(1000).then(function () {
        return alive(left - 1);
      });
    });
  };
  button.textContent = "Reiniciando…";
  return working(
    button,
    fetch("/api/restart", {
      method: "POST",
      headers: { "content-type": "application/json" },
    })
      .then(function () {
        return later(2500);
      })
      .then(function () {
        return alive(60);
      })
      .then(back, function () {
        button.textContent = "Reiniciar ahora";
        toast("Error: el bot no volvió. Revisá que el servicio esté activo.");
      }),
  );
}
function later(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}
// An empty field used to swallow the click; point at it instead.
function askFor(input) {
  if (input.focus) input.focus();
  fxAlways(
    input,
    [
      { transform: "none" },
      { transform: "translateX(-7px)" },
      { transform: "translateX(6px)" },
      { transform: "translateX(-3px)" },
      { transform: "none" },
    ],
    { duration: 320, easing: "ease-out" },
  );
}
var toastTimer = 0;
function toast(m) {
  var el = document.getElementById("toast");
  el.textContent = m;
  if (/^Error/.test(String(m))) el.classList.add("err");
  else el.classList.remove("err");
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () {
    el.classList.remove("show");
  }, 3200);
}

// Works where the clipboard API is refused, such as inside a frame.
function copyBySelection(text) {
  var box = document.createElement("textarea"),
    back = /** @type {HTMLElement|null} */ (document.activeElement);
  box.value = text;
  box.style.position = "fixed";
  box.style.opacity = "0";
  document.body.appendChild(box);
  box.select();
  var ok = false;
  try {
    ok = document.execCommand("copy");
  } catch (e) {}
  box.remove();
  if (back && back.focus) back.focus();
  return ok;
}
function copyText(text) {
  var done = function (ok) {
    toast(
      ok || copyBySelection(text)
        ? "Copiado: " + text
        : "Error: no se pudo copiar",
    );
  };
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () {
          done(true);
        },
        function () {
          done(false);
        },
      );
      return;
    }
  } catch (e) {}
  done(false);
}
// Polling rebuilds the same markup every few seconds; writing it anyway
// replaces the nodes under the pointer, which cuts hover and focus
// transitions mid-way and made them look broken.
var lastHtml = typeof WeakMap === "function" ? new WeakMap() : null;
function setHtml(el, html) {
  if (!el) return false;
  if (lastHtml && lastHtml.get(el) === html) return false;
  el.innerHTML = html;
  if (lastHtml) lastHtml.set(el, html);
  return true;
}

// One connection pill in the nav of every page, same words everywhere.
function paintStatus(state) {
  var lamp = document.getElementById("lamp");
  if (!lamp) return;
  lamp.className = "status" + (state === "on" ? " on" : "");
  var dot = document.getElementById("dot");
  if (dot) dot.className = "dot " + (state === "on" ? "on" : "off");
  var txt = document.getElementById("stxt");
  if (txt)
    txt.textContent =
      state === "on"
        ? "Conectado"
        : state === "retry"
          ? "Reconectando…"
          : "Desconectado";
}
function watchStatus() {
  var check = function () {
    fetch("/api/health", { headers: { "content-type": "application/json" } })
      .then(function (r) {
        return r.json();
      })
      .then(function (d) {
        paintStatus(d.connected ? "on" : d.reconnecting ? "retry" : "off");
        followSong(d);
        var now = document.getElementById("nowLine");
        if (now)
          now.textContent = d.currentTitle ? "Suena " + d.currentTitle : "";
      })
      .catch(function () {
        paintStatus("retry");
      });
  };
  check();
  setInterval(function () {
    if (!document.hidden) check();
  }, 5000);
}

// The session cookie can run out while a page is open. Every request goes
// through here so the page moves to the login instead of failing in place.
(function () {
  if (typeof window.fetch !== "function") return;
  var request = window.fetch;
  var leaving = false;
  window.fetch = function (input, init) {
    return request.call(window, input, init).then(function (r) {
      if (
        r.status === 401 &&
        !leaving &&
        window.location.pathname !== "/login"
      ) {
        leaving = true;
        window.location.assign(
          "/login?next=" + encodeURIComponent(window.location.pathname),
        );
      }
      return r;
    });
  };
})();
function logOut() {
  fetch("/api/logout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  })
    .then(function () {
      window.location.assign("/login");
    })
    .catch(function () {
      paintStatus("retry");
    });
}
