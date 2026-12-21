// The panel's water. Three pieces share one frame loop:
//   tank   the colored water behind the title; its level is the song's
//          progress and its color belongs to whoever asked for the song
//   wave   the next song's color erupting through the page on a change
//   sea    the full-window water of the login page and the way in
// Surfaces are springs in a row, so a push travels and settles like water.
var IDLE_COLOR = "#8FB8FF",
  SEA_COLORS = ["#FF9466", "#FFD15C", "#7FD6B4", "#8FB8FF"],
  SEA_REST = [0.4, 0.31, 0.22, 0.13];
var water = {
  title: null,
  color: IDLE_COLOR,
  playing: false,
  pos: 0,
  dur: 0,
  at: 0,
  fixed: null,
};
var tank = null,
  melt = null,
  sea = null,
  liquidOn = false,
  stillKey = "";

function clamp01(n) {
  return Math.max(0, Math.min(1, n));
}
function mixColor(color, other, share) {
  var out = "#";
  for (var i = 1; i < 7; i += 2) {
    var a = parseInt(color.slice(i, i + 2), 16);
    var b = parseInt(other.slice(i, i + 2), 16);
    out += ("0" + Math.round(a + (b - a) * share).toString(16)).slice(-2);
  }
  return out;
}
function paleOf(color) {
  return mixColor(color, "#FFFFFF", 0.45);
}
function newSurface() {
  return {
    h: new Float32Array(96),
    v: new Float32Array(96),
    phase: Math.random() * 9,
  };
}
function stepSurface(s) {
  var h = s.h,
    v = s.v,
    n = h.length,
    i;
  for (i = 0; i < n; i++) {
    var left = i > 0 ? h[i - 1] : h[i];
    var right = i < n - 1 ? h[i + 1] : h[i];
    v[i] = (v[i] + 0.24 * (left + right - 2 * h[i]) - 0.006 * h[i]) * 0.982;
  }
  for (i = 0; i < n; i++) h[i] = Math.max(-260, Math.min(260, h[i] + v[i]));
}
function pokeSurface(s, x, force, radius) {
  var n = s.h.length,
    center = x * n;
  for (var i = 0; i < n; i++)
    s.v[i] +=
      force * Math.exp(-((i - center) * (i - center)) / (2 * radius * radius));
}
function surfaceAt(s, x, amp, time) {
  var p = Math.max(0, Math.min(0.9999, x)) * (s.h.length - 1),
    i = Math.floor(p),
    f = p - i;
  return (
    s.h[i] * (1 - f) +
    s.h[i + 1] * f +
    amp *
      (Math.sin(x * 7 + time * 1.5 + s.phase) +
        0.6 * Math.sin(x * 13 - time * 2.1 + s.phase * 2))
  );
}
function pourWater(g, s, width, y, bottom, amp, time, color) {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(-4, bottom);
  for (var i = 0; i <= 120; i++)
    g.lineTo((i / 120) * width, y - surfaceAt(s, i / 120, amp, time));
  g.lineTo(width + 4, bottom);
  g.closePath();
  g.fill();
}
function openSheet(id, scale) {
  var c = /** @type {HTMLCanvasElement|null} */ (document.getElementById(id));
  if (!c || !c.offsetWidth || !c.getContext) return null;
  var W = c.offsetWidth,
    H = c.offsetHeight,
    a = Math.round(W * scale),
    b = Math.round(H * scale);
  if (c.width !== a || c.height !== b) {
    c.width = a;
    c.height = b;
  }
  var g = c.getContext("2d");
  if (!g) return null;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.clearRect(0, 0, W, H);
  return { g: g, W: W, H: H };
}
function sharpness() {
  return Math.min(1.5, window.devicePixelRatio || 1);
}

/** How full the tank is: the song's progress, or half for live radio. */
function waterLevel() {
  if (water.fixed !== null) return water.fixed;
  // Before the first answer from the bot the water stays where it was.
  if (water.title === null) return tank ? tank.level : 0.14;
  if (!water.title) return 0.14;
  if (water.dur <= 0) return 0.5;
  var pos = water.pos + (water.playing ? Date.now() - water.at : 0);
  return 0.05 + 0.9 * clamp01(pos / water.dur);
}

/**
 * Follows a status or state answer from the bot. Returns true when the song
 * changed since the last call, so a page can animate its own parts.
 */
function followSong(d, source) {
  var title = d.currentTitle || "";
  var first = water.title === null;
  var changed = !first && title !== water.title;
  water.title = title;
  water.playing = d.playerState === "playing";
  water.pos = d.positionMs > 0 ? d.positionMs : 0;
  water.dur = d.durationMs > 0 ? d.durationMs : 0;
  water.at = Date.now();
  var color = title ? personColor(d.currentRequester) : IDLE_COLOR;
  if (changed && title) surgeWater(color, source);
  else water.color = color;
  setSongColor(color);
  return changed;
}

function stageBox(el) {
  var stage = document.getElementById("stage");
  if (!stage || !el || !el.getBoundingClientRect) return null;
  var o = stage.getBoundingClientRect(),
    r = el.getBoundingClientRect();
  return { l: r.left - o.left, t: r.top - o.top, w: r.width, h: r.height };
}

function surgeWater(color, source) {
  water.color = color;
  if (!liquidOn || !tank || !motionOn()) return;
  var stage = document.getElementById("stage");
  if (!stage) return;
  // A second song while the first still rises: what is up becomes the tank.
  var cut = tank.next;
  if (cut && !cut.full) {
    tank.liquid = cut.color;
    tank.surface = cut.surface;
    tank.level = Math.min(1.1, cut.y);
  }
  tank.next = {
    color: color,
    surface: newSurface(),
    y: -0.05,
    t0: performance.now(),
    from: source || {
      l: stage.offsetWidth / 2 - 60,
      t: stage.offsetHeight,
      w: 120,
      h: 60,
    },
    drops: [],
    full: false,
    fired: false,
  };
}

function easeInOut(u) {
  return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
}

function paintTank(ms, steps) {
  var target = waterLevel(),
    time = motionOn() ? ms / 1000 : 0,
    j;
  if (!tank)
    tank = {
      liquid: water.color,
      pale: paleOf(water.color),
      level: savedLevel(target),
      surface: newSurface(),
      amp: 6,
      height: 0,
      next: null,
    };
  var next = tank.next;
  if (!next) {
    tank.liquid = water.color;
    tank.pale = paleOf(water.color);
  }
  var sheet = openSheet("tank", sharpness());
  if (!sheet) return;
  var g = sheet.g,
    W = sheet.W,
    H = sheet.H;
  tank.height = H;
  tank.amp += ((water.playing ? 6 : 1.5) - tank.amp) * 0.04;
  for (j = 0; j < steps; j++) {
    stepSurface(tank.surface);
    if (water.playing && Math.random() < 0.035)
      pokeSurface(tank.surface, Math.random(), 1.6, 5);
  }
  if (!next || next.full)
    tank.level += (target - tank.level) * (motionOn() ? 0.07 : 1);
  g.fillStyle = tank.pale;
  g.fillRect(0, 0, W, H);
  if (!next || !next.full) {
    var y = H * (1 - tank.level);
    pourWater(
      g,
      tank.surface,
      W,
      y - 12,
      H + 4,
      tank.amp * 1.5,
      time * 0.7 + 3,
      mixColor(tank.liquid, tank.pale, 0.55),
    );
    pourWater(g, tank.surface, W, y, H + 4, tank.amp, time, tank.liquid);
  }
  paintWave(ms, steps, target, time);
}

function paintWave(ms, steps, target, time) {
  var wave = document.getElementById("wave"),
    next = tank.next;
  if (!wave) return;
  if (!next) {
    if (wave.style.display !== "none") wave.style.display = "none";
    return;
  }
  wave.style.display = "block";
  // Merging blobs only matters while the water rises; the filter is the
  // most expensive part, so draining runs without it and at full sharpness.
  var filter = next.full ? "none" : "url(#goo)";
  if (wave.style.filter !== filter) wave.style.filter = filter;
  var sheet = openSheet("wave", next.full ? sharpness() : 0.6);
  if (!sheet) return;
  var g = sheet.g,
    W = sheet.W,
    H = tank.height,
    t = ms - next.t0,
    from = next.from,
    X = from.l + from.w / 2,
    sx = X / W,
    j;
  if (!next.fired && t > 230) {
    next.fired = true;
    pokeSurface(next.surface, sx, 30, 6);
    for (j = 0; j < 9; j++)
      next.drops.push({
        x: X + (Math.random() - 0.5) * 70,
        y: H - 10,
        vx: (Math.random() - 0.5) * 11,
        vy: -13 - Math.random() * 13,
        r: 9 + Math.random() * 17,
      });
  }
  if (t < 980) next.y = -0.05 + 1.3 * easeInOut(clamp01((t - 230) / 720));
  else {
    if (!next.full) {
      next.full = true;
      tank.pale = paleOf(next.color);
      tank.level = target;
      pokeSurface(next.surface, 1 - sx, -14, 12);
      pokeSurface(next.surface, sx, 12, 12);
    }
    next.y = 1.25 + (target - 1.25) * easeInOut(clamp01((t - 980) / 950));
  }
  for (j = 0; j < steps; j++) stepSurface(next.surface);
  g.save();
  g.beginPath();
  g.rect(0, -20, W, H + 20);
  g.clip();
  if (next.full)
    pourWater(
      g,
      next.surface,
      W,
      H * (1 - next.y) - 12,
      H + 30,
      tank.amp * 1.5,
      time * 0.7 + 3,
      mixColor(next.color, paleOf(next.color), 0.55),
    );
  pourWater(
    g,
    next.surface,
    W,
    H * (1 - next.y),
    H + 30,
    tank.amp,
    time,
    next.color,
  );
  g.restore();
  g.fillStyle = next.color;
  if (t < 760) paintNeck(g, from, X, H, t);
  next.drops = next.drops.filter(function (d) {
    for (var k = 0; k < steps; k++) {
      d.vy += 0.7;
      d.x += d.vx;
      d.y += d.vy;
    }
    var surfaceY = H * (1 - next.y) - surfaceAt(next.surface, d.x / W, 0, 0);
    if (d.vy > 0 && d.y > surfaceY) {
      pokeSurface(next.surface, d.x / W, -d.r * 0.35, 2.5);
      return false;
    }
    g.beginPath();
    g.arc(d.x, d.y, d.r, 0, 7);
    g.fill();
    return d.y < H + 60;
  });
  if (t > 1960) {
    tank.liquid = next.color;
    tank.surface = next.surface;
    tank.level = next.y;
    tank.next = null;
  }
}

// The stretch of liquid that climbs from the queue block into the tank.
function paintNeck(g, from, X, H, t) {
  var up = easeInOut(clamp01(t / 260)),
    thin = clamp01((t - 330) / 400),
    half = (from.w / 2) * (1 - 0.45 * up) * (1 - thin),
    top = from.t + (H - 14 - from.t) * up,
    bottom = from.t + from.h * (1 - 0.35 * up) + (H - from.t - from.h) * thin,
    waist = half * (1 - 0.45 * up),
    mid = (top + bottom) / 2;
  if (half <= 3) return;
  g.beginPath();
  g.moveTo(X - half, top + 20);
  g.quadraticCurveTo(X - half, top, X, top - 26 * up);
  g.quadraticCurveTo(X + half, top, X + half, top + 20);
  g.bezierCurveTo(X + waist, mid, X + waist, mid, X + half, bottom - 16);
  g.quadraticCurveTo(X + half, bottom, X, bottom);
  g.quadraticCurveTo(X - half, bottom, X - half, bottom - 16);
  g.bezierCurveTo(X - waist, mid, X - waist, mid, X - half, top + 20);
  g.fill();
}

// Titles come from anywhere, so the size follows both the longest word and
// the whole length. panel-templates.ts sets the same numbers on first paint.
function sizeTitle(el, text) {
  if (!el || !el.style || !el.style.setProperty) return;
  var longest = Math.max.apply(
    null,
    text.split(/\s+/).map(function (word) {
      return word.length;
    }),
  );
  el.style.setProperty("--word", String(Math.max(4, Math.min(24, longest))));
  el.style.setProperty("--chars", String(Math.max(8, text.length)));
}

/** Melts the title on screen into a new one. */
function meltTitle(text, previous) {
  var title = document.getElementById("nt"),
    ghost = document.getElementById("ntOld");
  if (!title) return;
  var before = previous === undefined ? title.textContent : previous;
  if (before === text && title.textContent === text) return;
  title.textContent = text;
  sizeTitle(title, text);
  if (!liquidOn || !ghost || !motionOn() || !before || before === text) return;
  ghost.textContent = before;
  sizeTitle(ghost, before);
  melt = { t0: performance.now() };
}

function paintTitle(ms) {
  if (!melt) return;
  var title = document.getElementById("nt"),
    ghost = document.getElementById("ntOld"),
    box = document.getElementById("morph");
  var t = ms - melt.t0,
    inn = Math.max(0.0001, clamp01((t - 400) / 860)),
    out = Math.max(0.0001, 1 - Math.max(0, t - 160) / 560);
  if (inn >= 1 || !motionOn()) {
    box.style.filter = title.style.filter = title.style.opacity = "";
    ghost.textContent = ghost.style.filter = ghost.style.opacity = "";
    melt = null;
    return;
  }
  // Blur plus a hard alpha threshold makes letters run together like drops;
  // both scale with the type size or small titles would vanish entirely.
  var k = Math.min(1.2, parseFloat(getComputedStyle(title).fontSize) / 150),
    swell = Math.sin(Math.PI * Math.min(1, t / 1300));
  var blur = function (share) {
    return "blur(" + k * Math.min(90, 9 / share - 9) + "px)";
  };
  box.style.filter = "url(#melt)";
  title.style.filter = blur(inn);
  title.style.opacity = String(Math.pow(inn, 0.4));
  ghost.style.filter = blur(out);
  ghost.style.opacity = String(Math.pow(out, 0.4));
  var wobble = document.getElementById("meltWobble"),
    smooth = document.getElementById("meltSmooth");
  if (wobble) wobble.setAttribute("scale", String(Math.round(k * 110 * swell)));
  if (smooth) smooth.setAttribute("stdDeviation", (k * 4 * swell).toFixed(2));
}

function startSea(from, front) {
  var own = front || songColor();
  // The current song's color goes in front, so the last water to leave the
  // window is the one that stays in the tank.
  var colors = SEA_COLORS.filter(function (c) {
    return c !== own;
  })
    .slice(0, 3)
    .concat(own);
  var still = !motionOn();
  sea = {
    drops: [],
    layers: colors.map(function (color, i) {
      return {
        color: color,
        surface: newSurface(),
        rest: SEA_REST[i],
        y: still ? SEA_REST[i] : from,
        from: from,
        to: SEA_REST[i],
        t0: performance.now() + i * 90,
        ms: 1300,
      };
    }),
  };
  if (still) return;
  sea.layers.forEach(function (layer, i) {
    pokeSurface(layer.surface, 0.15 + i * 0.23, 9, 9);
  });
}
function sailSea(to, ms, gap, frontFirst) {
  if (!sea) return;
  var now = performance.now(),
    layers = sea.layers;
  layers.forEach(function (layer, i) {
    layer.from = layer.y;
    layer.to = to === null ? layer.rest : to;
    layer.ms = ms;
    layer.t0 = now + (frontFirst ? layers.length - 1 - i : i) * gap;
    pokeSurface(layer.surface, (i * 0.37 + 0.2) % 1, to > 1 ? 16 : -12, 10);
  });
}
/** Fills the window; returns how long to wait before changing page. */
function seaRise() {
  if (!sea || !motionOn()) return 0;
  sailSea(1.25, 800, 90, false);
  try {
    window.sessionStorage.setItem("rhapsod.sea", sea.layers[3].color);
  } catch (e) {}
  return 1130;
}
function seaSink() {
  if (!sea || !motionOn()) return;
  sailSea(0.05, 380, 0, false);
  setTimeout(function () {
    // A correct password may already be filling the window again.
    if (sea && sea.layers[0].to === 0.05) sailSea(null, 900, 60, false);
  }, 430);
}
/** One drop per typed character, falling from where the character sits. */
function seaDrop(field, length) {
  if (!sea || !motionOn()) return;
  var r = field.getBoundingClientRect();
  sea.drops.push({
    x: r.left + Math.min(r.width - 20, 26 + length * 11),
    y: r.bottom,
    vy: 1,
    r: 13,
    layer: length % 4,
  });
}
function paintSea(ms, steps) {
  if (!sea) return;
  var sheet = openSheet("sea", sharpness());
  if (!sheet) return;
  var g = sheet.g,
    W = sheet.W,
    H = sheet.H,
    still = !motionOn(),
    time = still ? 0 : ms / 1000;
  sea.layers.forEach(function (layer, i) {
    var u = clamp01((ms - layer.t0) / layer.ms),
      e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    layer.y = still ? layer.to : layer.from + (layer.to - layer.from) * e;
    for (var j = 0; j < steps; j++) stepSurface(layer.surface);
    pourWater(
      g,
      layer.surface,
      W,
      H * (1 - layer.y),
      H + 4,
      9,
      time * (0.8 + i * 0.12),
      layer.color,
    );
  });
  sea.drops = sea.drops.filter(function (d) {
    var layer = sea.layers[d.layer];
    for (var j = 0; j < steps; j++) {
      d.vy += 0.75;
      d.y += d.vy;
    }
    var y = H * (1 - layer.y) - surfaceAt(layer.surface, d.x / W, 9, time);
    if (d.y > y) {
      pokeSurface(layer.surface, d.x / W, -11, 2.2);
      return false;
    }
    var s = Math.min(1.5, 1 + d.vy * 0.03);
    g.fillStyle = layer.color;
    g.beginPath();
    g.ellipse(d.x, d.y, d.r / s, d.r * s, 0, 0, 7);
    g.fill();
    return true;
  });
}

/**
 * The first page of a tab opens under water and drains. Called right after
 * the canvas in the markup, so the covered window is the first thing seen.
 */
function arriveUnderWater() {
  var front;
  try {
    if (window.sessionStorage.getItem("rhapsod.arrived") === "1") return;
    window.sessionStorage.setItem("rhapsod.arrived", "1");
    // The color that filled the login, or the window would blink to another.
    front = window.sessionStorage.getItem("rhapsod.sea");
  } catch (e) {
    return;
  }
  if (!motionOn()) return;
  var canvas = document.getElementById("sea");
  if (!canvas) return;
  canvas.classList.add("over");
  startSea(1.25, front);
  sailSea(1.25, 1, 0, false);
  paintSea(performance.now() + 10, 0);
  var drain = function () {
    sailSea(-0.35, 1000, 130, true);
    setTimeout(function () {
      sea = null;
      canvas.classList.remove("over");
    }, 1600);
  };
  // Titles are measured in Archivo; draining before it arrives would show
  // the system font swapping under the water line.
  var fonts = document.fonts;
  var gone = false;
  var once = function () {
    if (gone) return;
    gone = true;
    drain();
  };
  if (fonts && fonts.ready && document.readyState !== "loading")
    fonts.ready.then(once);
  else
    window.addEventListener("load", function () {
      if (fonts && fonts.ready) fonts.ready.then(once);
      else once();
    });
  setTimeout(once, 900);
}

// The next page picks up the water and the title where this one left them.
function savedLevel(fallback) {
  try {
    var level = parseFloat(window.sessionStorage.getItem("rhapsod.level"));
    if (level >= 0 && level <= 1) return level;
  } catch (e) {}
  return fallback;
}
function carryOver() {
  var title = document.getElementById("nt");
  try {
    if (tank)
      window.sessionStorage.setItem(
        "rhapsod.level",
        String(clamp01(tank.level)),
      );
    if (title)
      window.sessionStorage.setItem("rhapsod.title", title.textContent);
  } catch (e) {}
}
function meltFromLastPage() {
  var title = document.getElementById("nt");
  if (!title || sea) return;
  try {
    var last = window.sessionStorage.getItem("rhapsod.title");
    if (last) meltTitle(title.textContent, last);
  } catch (e) {}
}

function rippleAt(x, y, force) {
  var el = document.getElementById("stage") || document.getElementById("sea");
  if (!el) return;
  var o = el.getBoundingClientRect(),
    px = (x - o.left) / o.width,
    py = y - o.top;
  if (sea)
    sea.layers.forEach(function (layer) {
      if (Math.abs(py - o.height * (1 - layer.y)) < 110)
        pokeSurface(layer.surface, px, force * 0.05, 3);
    });
  else if (tank && py < tank.height) {
    var off = Math.abs(py - tank.height * (1 - tank.level));
    if (off < 130)
      pokeSurface(tank.surface, px, force * 0.055 * (1 - off / 130), 3);
  }
}

function initLiquid() {
  if (
    liquidOn ||
    typeof requestAnimationFrame !== "function" ||
    typeof HTMLCanvasElement !== "function"
  )
    return;
  liquidOn = true;
  water.color = songColor();
  meltFromLastPage();
  window.addEventListener("pagehide", carryOver);
  var lastX = null;
  document.addEventListener(
    "pointermove",
    function (event) {
      var speed =
        lastX === null ? 0 : Math.min(40, Math.abs(event.clientX - lastX));
      lastX = event.clientX;
      if (motionOn()) rippleAt(event.clientX, event.clientY, speed);
    },
    { passive: true },
  );
  var prev = 0,
    owed = 0;
  var frame = function (ms) {
    requestAnimationFrame(frame);
    owed = Math.min(50, owed + ms - (prev || ms));
    prev = ms;
    var steps = 0;
    while (owed >= 16.6) {
      owed -= 16.6;
      steps++;
    }
    if (!motionOn()) {
      // Paused water is a still picture: redraw it only when it changes.
      var hero = document.getElementById("hero");
      var key = [
        water.color,
        waterLevel().toFixed(2),
        window.innerWidth,
        window.innerHeight,
        hero ? hero.offsetHeight : 0,
      ].join();
      if (key === stillKey && !melt) return;
      stillKey = key;
      if (tank) tank.next = null;
      steps = 0;
    } else stillKey = "";
    paintSea(ms, steps);
    // Scrolled past, the tank keeps its state but is not worth painting.
    if (
      document.getElementById("hero") &&
      (!tank || tank.next || window.scrollY <= tank.height)
    )
      paintTank(ms, steps);
    paintTitle(ms);
  };
  requestAnimationFrame(frame);
}
