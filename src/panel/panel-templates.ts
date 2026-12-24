import type { PanelStatus } from "./panel-server.js";
import {
  AMBIENCE_JS,
  CONSOLE_CSS,
  IDLE_COLOR,
  LIQUID_FILTERS_HTML,
  LOGIN_CSS,
  PAGE_CSS,
  PANEL_CSS,
  personColor,
  SCENE_TOOLS_HTML,
} from "./dashboard-design.js";
import { panelScript, type PanelScriptName } from "./panel-scripts.js";

const IDLE_TITLE = "Elegí qué suena";
const IDLE_DETAIL = "Agregá una canción y arranca la noche.";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

interface PageShell {
  readonly title: string;
  readonly css: string;
  readonly body: string;
  readonly scripts: readonly PanelScriptName[];
  /** Attributes for the html element. */
  readonly root?: string;
  /** The login page fills its own sea; every other page arrives under it. */
  readonly arrives?: boolean;
}

// The shared code runs at the top of the body: the page that opens under
// water has to be covered before the first paint.
function renderPage(shell: PageShell): string {
  return `<!DOCTYPE html>
<html lang="es"${shell.root ?? ""}>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${shell.title}</title>
  <link rel="preload" href="/fonts/archivo.woff2" as="font" type="font/woff2" crossorigin>
  <style>${PANEL_CSS}${shell.css}</style>
  <script>
${panelScript("early")}  </script>
</head>
<body>
  <canvas id="sea" aria-hidden="true"></canvas>
  <script>
${AMBIENCE_JS}
${panelScript("liquid")}${shell.arrives === false ? "" : "arriveUnderWater();\n"}  </script>
  ${LIQUID_FILTERS_HTML}
  ${shell.body}
  <div class="toast" id="toast" role="status" aria-live="polite"></div>
  <script>
${shell.scripts.map((name) => panelScript(name)).join("\n")}  </script>
</body>
</html>`;
}

const PAGES = [
  ["/", "Consola"],
  ["/server", "Servidor"],
  ["/settings", "Config"],
  ["/commands", "Comandos"],
] as const;

type PagePath = (typeof PAGES)[number][0] | "/setup";

function statusHtml(connected?: boolean): string {
  const on = connected === true;
  const text =
    connected === undefined ? "Conectando…" : on ? "Conectado" : "Desconectado";
  return `<div class="status${on ? " on" : ""}" id="lamp"><i class="dot ${on ? "on" : "off"}" id="dot"></i><span id="stxt">${text}</span></div>`;
}

function headerHtml(active: PagePath, extra: string): string {
  const links = PAGES.map(
    ([path, name]) =>
      `<a class="nk${path === active ? " here" : ""}" href="${path}"${path === active ? ' aria-current="page"' : ""}>${name}</a>`,
  ).join("");
  return `<header class="top"><a class="nb" href="/">rhapsod</a><nav class="nl" aria-label="Secciones">${links}</nav><div class="nr">${extra}<button class="out" type="button" onclick="logOut()">Salir</button></div></header>`;
}

/** The numbers sizeTitle() in liquid.js sets when a title changes. */
function titleSize(text: string): string {
  const longest = Math.max(...text.split(/\s+/).map((word) => word.length));
  return `--word:${Math.max(4, Math.min(24, longest))};--chars:${Math.max(8, text.length)}`;
}

function titleHtml(text: string): string {
  return `<div id="morph"><div id="ntOld" aria-hidden="true"></div><h1 class="title" id="nt" style="${titleSize(text)}">${esc(text)}</h1></div>`;
}

const FOOTER_HTML = `<footer class="foot">${SCENE_TOOLS_HTML}</footer>`;

function heroHtml(active: PagePath, title: string, sub: string): string {
  return `<div id="stage" class="page"><div id="hero"><canvas id="tank" aria-hidden="true"></canvas><div class="hero-in">
    ${headerHtml(active, active === "/setup" ? "" : statusHtml())}
    ${titleHtml(title)}
    <div class="sub">${sub}</div>
  </div></div><canvas id="wave" aria-hidden="true"></canvas></div>`;
}

export function renderLoginPage(): string {
  return renderPage({
    title: "Rhapsod - Entrar",
    css: LOGIN_CSS,
    arrives: false,
    scripts: ["login"],
    body: `<main class="login">
    <form id="loginForm" method="post" action="/login">
      <h1>rhapsod</h1>
      <div class="login-row">
        <label for="user">Usuario<input class="in" id="user" name="username" autocomplete="username" autocapitalize="none" spellcheck="false"></label>
        <label for="pass">Contraseña<input class="in" id="pass" name="password" type="password" autocomplete="current-password" aria-describedby="notice"></label>
        <button class="go" id="enter" type="submit">Entrar</button>
      </div>
      <p id="notice" role="status"></p>
      <noscript><p>El panel necesita JavaScript para funcionar.</p></noscript>
    </form>
    ${FOOTER_HTML}
  </main>`,
  });
}

export function renderSetupWizard(): string {
  return renderPage({
    title: "Rhapsod - Asistente",
    css: PAGE_CSS,
    scripts: ["setup"],
    body: `${heroHtml("/setup", "Primeros pasos", "<span>Conectá tu servidor, ajustá el sonido y dejá todo listo para escuchar en compañía.</span>")}
  <main class="mn"><div class="w" id="w"></div></main>
  ${FOOTER_HTML}`,
  });
}

function trackBy(status: PanelStatus): string {
  return status.currentTitle && status.currentRequester
    ? `A pedido de <b>${esc(status.currentRequester)}</b>`
    : "";
}

const STATE_LABEL: Readonly<Record<string, string>> = {
  playing: "Sonando",
  paused: "En pausa",
  buffering: "Cargando",
};

function fmtTime(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return "--:--";
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

function fmtUptime(ms: number | undefined): string {
  if (ms === undefined) return "";
  const m = Math.floor(ms / 60000);
  if (m < 60) return "activo " + m + " min";
  const h = Math.floor(m / 60);
  return "activo " + (h < 48 ? h + " h" : Math.floor(h / 24) + " d");
}

export function renderDashboard(status: PanelStatus): string {
  const playing = status.currentTitle || "";
  const title = playing || IDLE_TITLE;
  const queueLen = status.queueLength;
  const playerState = status.playerState || "idle";
  const active = playerState === "playing" || playerState === "buffering";
  const idle = !active && playerState !== "paused";
  const volume = status.volume ?? 50;
  const color = playing ? personColor(status.currentRequester) : IDLE_COLOR;
  const youtube =
    status.youtubeAuthHealthy === true
      ? "OK"
      : status.youtubeAuthHealthy === false
        ? "FALLA"
        : "Sin probar";
  const known = playing !== "" && (status.durationMs ?? 0) > 0;
  const autoOn = status.autoplay === true;
  return renderPage({
    title: "Rhapsod",
    css: CONSOLE_CSS,
    root: ` style="--song:${color}" data-live="${playerState === "playing"}"`,
    scripts: ["server-tree", "dashboard"],
    body: `<main>
  <div id="stage"><div id="hero"><canvas id="tank" aria-hidden="true"></canvas><div class="hero-in">
    ${headerHtml("/", `<a class="notices-link" id="noticesLink" href="#noticesCard" hidden></a><span id="chNow"></span>${statusHtml(status.connected)}`)}
    <section class="player-card" id="playerCard" aria-label="Suena ahora" data-playing="${playerState === "playing"}" data-idle="${idle}">
      <div class="deck">
        <div class="tp">
          <button class="tb" type="button" onclick="cmd('previous',this)" title="Anterior" aria-label="Anterior"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5v14M20 5L9 12l11 7z"/></svg></button>
          <button class="tb main" id="ppBtn" type="button" aria-keyshortcuts="Space" title="Barra espaciadora" onclick="togglePlay()"><span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span id="ppLabel">${active ? "Pausar" : idle ? "Elegir música" : "Reanudar"}</span></button>
          <button class="tb" type="button" id="skipBtn" onclick="cmd('skip',this)"${idle ? " disabled" : ""} title="Saltar" aria-label="Saltar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 5v14M4 5l11 7L4 19z"/></svg></button>
          <button class="tb" type="button" id="stopBtn" onclick="stopAll(this)"${idle && queueLen === 0 ? " disabled" : ""} title="Detener y vaciar" aria-label="Detener"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6h12v12H6z"/></svg></button>
        </div>
        <span id="nsState" role="status">${STATE_LABEL[playerState] ?? "En espera"}</span>
        <div class="words"><button class="ch" type="button" onclick="showOut('lyrics',this)">Letra</button><button class="ch" type="button" onclick="showOut('history',this)">Historial</button></div>
        <div class="vg"><button class="ic" id="mute" type="button" onclick="toggleMute(this)" aria-pressed="${volume === 0}" aria-label="Silenciar" title="Silenciar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path class="waves" d="M16.5 9a4.5 4.5 0 0 1 0 6M19 6a9 9 0 0 1 0 12"/><path class="cross" d="M17 9.5l5 5M22 9.5l-5 5"/></svg></button><label for="vol">Volumen</label><input type="range" min="0" max="100" value="${volume}" id="vol" style="--v:${volume}"><span class="vv" id="volv">${volume}%</span></div>
      </div>
      ${titleHtml(title)}
      <div class="sub"><span id="trackDetail">${playing ? esc(status.currentArtist ?? "") : IDLE_DETAIL}</span><span id="trackBy">${trackBy(status)}</span></div>
    </section>
  </div></div>
  <section id="noche" aria-labelledby="nocheTitle">
    <div class="night-head"><h2 id="nocheTitle">La noche</h2><span><span id="qc">${queueLen} en la cola</span><span id="qEnd"></span></span></div>
    <div id="strip" tabindex="0" role="group" aria-label="Lo que suena y lo que sigue"><div class="strip">
      <div class="now"><span class="at">Ahora</span>
        <div class="blk" id="nowBlk"><strong id="nowTitle">${esc(playing) || "Nada todavía"}</strong><span id="nowBy">${playing ? esc(status.currentRequester ?? "") : ""}</span><span class="tm"><span id="tcur">${playing ? fmtTime(status.positionMs) : ""}</span><span id="tsep">${known ? " de " : " "}</span><span id="tdur">${known ? fmtTime(status.durationMs) : playing ? "en vivo" : ""}</span></span></div>
        <div class="sk" id="seek" role="slider" tabindex="0" aria-label="Posición de reproducción" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="skf" id="seekf"></div><span class="sk-tip" id="skTip" aria-hidden="true"></span></div>
      </div>
      <ul class="ql" id="ql"></ul>
      <div class="em" id="qe" style="display:${queueLen === 0 ? "flex" : "none"}">Hay lugar para otra pista. Agregá música para seguir la noche.</div>
    </div></div>
    <button class="more" id="qlMore" type="button" hidden></button>
    <div class="add">
      <input class="in" id="pi" aria-label="Sumar una canción" aria-keyshortcuts="/" placeholder="Sumar artista, canción o enlace" oninput="prepareSong()" onkeydown="if(event.key==='Enter')play()">
      <label class="nx"><input type="checkbox" id="nxChk"> Que sea la próxima</label>
      <button class="go" id="addTrack" type="button" onclick="play()">Agregar a la cola</button>
      <div class="queue-footer" id="qf"${queueLen === 0 ? " hidden" : ""}><button class="ch" type="button" onclick="cmd('shuffle',this)">Mezclar cola</button><button class="ch" type="button" onclick="clearQueue(this)">Vaciar cola</button></div>
    </div>
  </section>
  <canvas id="wave" aria-hidden="true"></canvas></div>
  <section class="band" id="dwCard" style="display:none" aria-label="Salida">
    <div class="ct"><h2 id="dwTitle">Salida</h2><button class="ch" type="button" onclick="closeOut()">Cerrar</button></div>
    <pre class="dw" id="dw" tabindex="0"></pre>
  </section>
  <section class="band notices-card" id="noticesCard" aria-labelledby="noticesTitle" hidden>
    <div class="ct"><h2 id="noticesTitle">Avisos</h2><span id="noticesCount"></span></div>
    <ul class="notice-list" id="noticeList"></ul>
  </section>
  <div class="g">
    <section class="server-card">
      <div class="ct"><h2>Canales</h2><span id="srvCount"></span></div>
      <p class="tree-hint">Tocá uno para mover el bot ahí.</p>
      <div id="srvTree"><div class="em">Conectando…</div></div>
      <button class="more" id="srvMore" type="button" hidden></button>
    </section>
    <section class="chat-card">
      <div class="ct"><h2>Chat del canal</h2></div>
      <ul class="lines" id="chat"></ul>
      <div class="em" id="chatEmpty">Sin mensajes todavía</div>
      <div class="ir"><input class="in" id="chatIn" aria-label="Mensaje al canal" placeholder="Escribir como el bot" onkeydown="if(event.key==='Enter')sendChat()"><button class="ghost" id="chatSend" type="button" onclick="sendChat()">Enviar</button></div>
    </section>
    <section class="sound-card">
      <div class="ct"><h2>Sonido</h2></div>
      <div class="sound">
        <span id="loopName">Repetir</span>
        <div class="sg" id="loopSeg" role="group" aria-labelledby="loopName"><button type="button" data-l="off" onclick="choose('loop','off',this)">No</button><button type="button" data-l="track" onclick="choose('loop','track',this)">Pista</button><button type="button" data-l="queue" onclick="choose('loop','queue',this)">Cola</button></div>
        <span id="autoName" title="Que la música siga cuando termine la cola">Autoplay</span>
        <div class="sg" id="autoSeg" role="group" aria-labelledby="autoName"><button type="button" data-a="on" aria-pressed="${autoOn}" class="${autoOn ? "on" : ""}" onclick="choose('autoplay','on',this)">Encendido</button><button type="button" data-a="off" aria-pressed="${!autoOn}" class="${autoOn ? "" : "on"}" onclick="choose('autoplay','off',this)">Apagado</button></div>
        <label for="radioQuery">Radio</label>
        <div class="ir"><input class="in" id="radioQuery" placeholder="Ej.: jazz" onkeydown="if(event.key==='Enter')tuneRadio()"><button class="ghost" id="radioTune" type="button" onclick="tuneRadio()">Sintonizar</button></div>
      </div>
      <div class="lib"><button class="ch" type="button" onclick="showOut('tops',this)">Más escuchados</button><button class="ch" type="button" onclick="showOut('playlist list',this)">Playlists</button><button class="ch" type="button" onclick="showOut('stats',this)">Estadísticas</button><button class="ch" type="button" onclick="cmd('test-tone',this)">Tono de prueba</button></div>
    </section>
    <section class="system-card">
      <div class="ct"><h2>Sistema</h2><span id="uptime">${fmtUptime(status.uptimeMs)}</span></div>
      <dl class="facts"><dt>Reproducidas</dt><dd id="stTracks" data-v="0">${status.tracksPlayed ?? 0}</dd><dt>Versión</dt><dd id="stVer">${esc(status.version)}</dd><dt>YouTube</dt><dd id="ytRes">${youtube}</dd></dl>
      <button class="ch" type="button" onclick="checkYt(true,this)">Probar YouTube</button>
    </section>
    <section class="errors-card">
      <div class="ct"><h2>Errores</h2><span class="rv" id="ec"></span></div>
      <div id="ek"></div>
      <ul class="lines" id="el"></ul>
      <div class="em" id="ee">Sin errores registrados</div>
    </section>
  </div>
  </main>
  ${FOOTER_HTML}`,
  });
}

export function renderSettingsPage(): string {
  return renderPage({
    title: "Rhapsod - Config",
    css: PAGE_CSS,
    scripts: ["settings"],
    body: `${heroHtml("/settings", "Configuración", '<span>Los secretos sin modificar se conservan al guardar. ¿Primera vez? <a href="/setup">Abrir el asistente</a>.</span><span id="nowLine"></span>')}
  <main class="mn"><div class="settings-grid" id="ct"><div class="cd"><div class="em">Cargando…</div></div></div></main>
  ${FOOTER_HTML}`,
  });
}

const COMMAND_GROUPS = [
  ["", "Todos"],
  ["music", "Reproducción"],
  ["queue", "Cola"],
  ["admin", "Administración"],
  ["misc", "Otros"],
] as const;

export function renderCommandsPage(): string {
  return renderPage({
    title: "Rhapsod - Comandos",
    css: PAGE_CSS,
    scripts: ["commands"],
    body: `${heroHtml("/commands", "Comandos", '<span>Se usan en el chat de TeamSpeak. Tocá uno para copiarlo.</span><span id="nowLine"></span>')}
  <main class="mn">
    <div class="finder"><label class="field-label" for="sr">Buscar por nombre, alias o descripción<span class="command-count" id="commandCount"></span></label><input class="sr" id="sr" placeholder="Probá con play, radio o playlist" oninput="filter()">
      <div class="groups" id="groups" role="group" aria-label="Tipo de comando">${COMMAND_GROUPS.map(([id, name]) => `<button class="ch${id === "" ? " on" : ""}" type="button" data-g="${id}" aria-pressed="${id === ""}" onclick="pickGroup(this)">${name}</button>`).join("")}</div></div>
    <div class="command-grid" id="ls"><div class="cd"><div class="em">Cargando comandos…</div></div></div>
  </main>
  ${FOOTER_HTML}`,
  });
}

export function renderServerPage(): string {
  return renderPage({
    title: "Rhapsod - Servidor",
    css: PAGE_CSS,
    scripts: ["server-tree", "server"],
    body: `${heroHtml("/server", "Servidor", '<span class="counts"><span class="count"><b id="channelCount">0</b> canales</span><span class="count"><b id="peopleCount">0</b> usuarios</span><span class="count"><b id="emptyCount">0</b> vacíos</span></span><span id="nowLine"></span>')}
  <main class="mn"><div class="server-layout"><section>
      <label class="field-label" for="channelSearch">Buscar un canal o usuario</label><div class="toolbar"><input class="sr" id="channelSearch" placeholder="Nombre del canal o usuario" oninput="filterChannels()"><button class="btn secondary" type="button" onclick="expandChannels(true)">Expandir</button><button class="btn secondary" type="button" onclick="expandChannels(false)">Contraer</button></div>
      <p class="tree-hint" id="treeHint">Hacé clic en un canal para mover el bot ahí.</p>
      <div id="tree"><div class="em">Conectando…</div></div>
    </section><aside class="server-side"><h2>Personas</h2><ul class="people" id="people"></ul><p class="visibility-note" id="visibilityNote">Buscando los canales del servidor…</p><button class="btn secondary" type="button" onclick="refreshView(this)">Actualizar vista</button></aside></div></main>
  ${FOOTER_HTML}`,
  });
}
