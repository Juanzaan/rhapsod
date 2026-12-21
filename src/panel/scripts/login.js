var typed = 0,
  entering = false;

function say(text) {
  document.getElementById("notice").textContent = text;
}

// Only the panel's own pages: anything else in the address is ignored.
function nextPage() {
  var match = /[?&]next=([^&]*)/.exec(window.location.search);
  var path = match ? decodeURIComponent(match[1]) : "/";
  return /^\/(server|settings|commands|setup)$/.test(path) ? path : "/";
}

function setEntering(on) {
  entering = on;
  var button = /** @type {HTMLButtonElement} */ (
    document.getElementById("enter")
  );
  button.textContent = on ? "Entrando" : "Entrar";
}

function refuse(text) {
  setEntering(false);
  say(text);
  seaSink();
  var field = /** @type {HTMLInputElement} */ (document.getElementById("pass"));
  field.focus();
  field.select();
}

function logIn(event) {
  event.preventDefault();
  if (entering) return;
  var user = /** @type {HTMLInputElement} */ (document.getElementById("user"));
  var pass = /** @type {HTMLInputElement} */ (document.getElementById("pass"));
  if (!user.value.trim()) {
    say("Escribí el usuario para entrar.");
    user.focus();
    return;
  }
  if (!pass.value) {
    refuse("Escribí la contraseña para entrar.");
    return;
  }
  setEntering(true);
  say("");
  fetch("/api/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ user: user.value.trim(), password: pass.value }),
  })
    .then(function (r) {
      return r.json();
    })
    .then(function (d) {
      if (!d.ok) {
        refuse((d.error || "No se pudo entrar") + ".");
        return;
      }
      try {
        window.localStorage.setItem("rhapsod.user", user.value.trim());
        // The console opens under water and drains once per arrival.
        window.sessionStorage.removeItem("rhapsod.arrived");
      } catch (e) {}
      document.getElementById("loginForm").classList.add("gone");
      setTimeout(function () {
        window.location.replace(nextPage());
      }, seaRise());
    })
    .catch(function () {
      refuse("Sin conexión con el bot. Revisá el túnel SSH.");
    });
}

(function init() {
  initAmbience();
  initLiquid();
  startSea(0);
  var user = /** @type {HTMLInputElement} */ (document.getElementById("user"));
  var pass = /** @type {HTMLInputElement} */ (document.getElementById("pass"));
  try {
    user.value =
      user.value || window.localStorage.getItem("rhapsod.user") || "";
  } catch (e) {}
  (user.value ? pass : user).focus();
  document.getElementById("loginForm").addEventListener("submit", logIn);
  pass.addEventListener("input", function () {
    var length = pass.value.length;
    if (length > typed) seaDrop(pass, length);
    typed = length;
    say("");
  });
  // Coming back with the browser's back button restores the page as it was
  // left: under water, with the form gone.
  window.addEventListener("pageshow", function (event) {
    if (event.persisted) window.location.reload();
  });
})();
