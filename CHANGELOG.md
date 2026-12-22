# Changelog

All notable changes to Rhapsod are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project aims
for [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- A login page with a seven-day session and a sign-out button, in place of
  the browser's password prompt. Basic auth still works for scripts.
- Queue tracks show when they start, how long they last and a button that
  moves them to the front.
- `RHAPSOD_SONG_CACHE_MB` keeps copies of the songs the bot plays, up to the
  given size, and repeats start from disk without asking YouTube. While idle,
  the bot also stores the songs the server plays most, the ones saved in
  favorites and playlists, and what YouTube suggests after them. Off by
  default.
- The panel starts looking a song up while it is being typed, so most of
  YouTube's wait is over by the time it is added.
- `!seek` takes minutes (`1:30`) and moves relative to the current position
  (`+30`, `-10`).

### Changed

- Songs start sooner. The resolver no longer waits for one YouTube client to
  time out before trying the next, the daemon keeps the parsed player in
  memory, and YouTube links skip a request that looked for a loose audio file.
- The first audio packet leaves at once instead of one 20 ms frame later.
- The bot waits for the moment YouTube starts serving an audio URL. Before, it
  took the 403 of those first seconds for a dead link and started over.
- Search weighs plays, verified channels and YouTube's own order, so short
  titles such as "stay" or "zombie" reach the well-known song.
- New design for every panel page: moving water that follows the song, one
  color per person and a title that melts into the next one.

### Fixed

- Videos that YouTube offers only with picture and sound together no longer
  fail with "Requested format is not available".
- The bot answers in chat on servers where it has no special permissions. It
  asked for every possible channel id at startup, and TeamSpeak refused its
  replies as flooding. It now reads the channel list the server sends.
- The installer and `rhapsod update` work from a directory the service user
  cannot read, such as `/root`.
- Autoplay reads YouTube's mixes again. YouTube refused the address the bot
  used for them.
- An audio link that YouTube refuses from the start is replaced at once; the
  bot spent about three seconds retrying it.
- An unrelated result from the music search no longer replaces a good list.

## [4.1.0] - 2026-10-03

The release that makes the bot report what is wrong with it and makes
measured loudness work: notices in TeamSpeak, the panel and
`/api/health`, a fixed loudness gain with a true-peak limiter, the
`rhapsod` command, an install that ends in TeamSpeak with `!claim`, a
multi-arch Docker image and a Windows tray app.

### Added

- Notices in `data/notices.json` (#174), `!avisos` and private messages
  to admins (#177), a console card with ignore (#179) and the verdict in
  `/api/health` (#183).
- The `rhapsod` command: `status`, `doctor` and `password` (#171), then
  `backup`, `update`, `rollback` and `uninstall` (#181).
- Installer setup of the TeamSpeak connection and `!claim` for the first
  admin (#164).
- `ghcr.io/juanzaan/rhapsod` for amd64 and arm64 that starts without a
  `.env` (#176, #184).
- Windows tray app for the panel (#134, #141), published with each
  release, unsigned, with host key confirmation (#197, #198).
- `RHAPSOD_SKIP_NON_MUSIC` to cut the non-music intro and outro of music
  videos through SponsorBlock (#157, #188).
- Metrics: audio tick lateness and clock slips (#170), silence between
  tracks and command to first audio (#173), delivered loudness with
  BS.1770 (#175, #191).
- CI installs on Ubuntu, Debian, Rocky and Oracle Linux against TeamSpeak
  3 and the TeamSpeak 6 beta (#178, #185, #186).

### Changed

- Measured tracks play through a fixed gain and `alimiter` instead of
  `loudnorm` linear mode (#168), with the gain stopped at the measured true
  peak (#180), measured over the whole track (#167) from the prefetch
  (#161).
- The installer adds WARP only with `RHAPSOD_WITH_WARP=1` (#164).
- Autoplay chooses its next track while the last queued one plays, so it
  starts with a prefetched URL and a warm stream (#208).
- `ffmpeg-static` is optional and the image uses Debian's ffmpeg (#172).
- Panel: one page frame, even rows and hover motion that survives polling
  (#166); the dashboard script moved into a checked file (#158).
- Panel: new type, the "r." mark and intro, one connection pill and
  lists without scrollbars (#210).

### Fixed

- The loudness profiler read the wrong stream and never produced a
  profile (#159).
- A track ends on its last audio tick and keeps its final partial frame
  (#182).
- A song resumes when ffmpeg dies mid-play (#165), at the position where
  its music stopped (#194).
- Queued duplicates are skipped by error type (#163).
- Health reports yt-dlp daemon fallbacks and TeamSpeak reconnects (#162).
- Clean stops no longer count as a restart loop (#187); admin paging state
  survives restarts (#193); ignores of unsaved notices expire (#195).
- `rhapsod restart` and `backup` refuse to guess when the panel does not
  answer (#189); `uninstall --purge` keeps a user that can log in (#192).
- The service user is created first on install (#178); `runuser` replaces
  `sudo -u` on RHEL (#186); deploy rollback restarts the yt-dlp daemon
  (#196).
- The release notes no longer tell existing installs to rerun the
  installer (#190).
- Small fixes for the panel login delay, the radio title cache and CI
  pinning (#172).
- A TeamSpeak login the server refuses is retried instead of hanging
  (#203).
- Low `!volume` settings stay clean: the gain is applied in float (#204).
- Voice packets stay inside TeamSpeak's 500-byte limit (#205).
- A track whose upload is unavailable or blocked in the host's country
  plays from another upload (#206).
- The bot nickname saved in the panel applies on the live server (#211).

## [4.0.0] - 2026-09-26

The release that turns autoplay into a channel DJ, makes playback recover
from stalls and expiring URLs, measures search and autoplay quality, and
hardens the panel, the deployment and startup. The audio filters are gone,
which makes it a major version.

### Removed

- The audio filters (`!bassboost`, `!nightcore`, `!vaporwave`, `!8d`,
  `!filter`, `!effects`) and their panel controls (#101). `!test-tone` and
  `!chart` remain as their own commands; a filter saved in `state.json` is
  ignored.

### Added

- Autoplay as a DJ rotating similar tracks, channel classics and
  discoveries from the channel's favorite artists, seeded from listening
  history after a restart (#100).
- Optional vote skip with `RHAPSOD_VOTE_SKIP` (#136) and `!help <command>`
  with a pointer to the next category on each `!help <n>` page (#135).
- Per-track playback latency logs and a playback report in
  `scripts/log-stats.mjs` (#126); `GET /api/metrics` in Prometheus text
  format on the panel (#127).
- Offline evaluations: `npm run eval:search` with a 100% floor in the test
  suite (#130, #131) and `npm run eval:autoplay` (#132).
- `npm run smoke`, which starts the built bot in setup mode and checks the
  panel (#140).
- `scripts/deploy.sh` with a wait for idle playback, backup and automatic
  rollback (#138); aarch64 support in the installer (#117).
- Radio: HEAD-less streams, pasted TuneIn links, ffprobe builds without
  `-max_redirects`; Apple Music links through the iTunes lookup.
- `docs/privacy.md`: what is stored per TeamSpeak user and how to delete it
  (#122).

### Changed

- The panel dashboard and every page redesigned around a shared animated
  background, with a server tree that includes empty channels (#82, #83,
  #84, #94).
- The event-loop watchdog runs every 15 seconds by default
  (`RHAPSOD_WATCHDOG_INTERVAL_SECONDS`, #120).
- `!stop` and `!clear` follow the ownership rule of `!skip`; tracks of users
  who left the server are communal (#98).
- History and library saves are coalesced and loaded at startup (#113).
- Internals: `src/main.ts` split into tested modules under
  `src/bootstrap/` (#142 to #149), table-driven commands (#137), one chat
  message catalog (#133), and the panel's browser code in linted,
  type-checked files (#151 to #155).

### Fixed

- A stalled stream resumes at its position instead of being skipped
  (#128); prepared URLs are reused only when they last the whole track
  (#129); 403 retries and `!seek` count as the same play (#93).
- The setup wizard finishes an install: it advances after the connection
  test, keeps earlier answers and saves only settings (#156).
- Startup exits with code 1 when TeamSpeak is unreachable, so systemd
  restarts it (#143); setup mode stops cleanly on SIGTERM (#140).
- Data safety: every exit flushes pending state (#92), unreadable files are
  kept and every write is fsynced (#104).
- The yt-dlp daemon no longer crashes on short links or hangs (#105) and
  answers in one write (#110); yt-dlp timeouts are validated (#106).
- Chat: long messages are split and kept together (#95, #99),
  `!channel-move` works while muted (#96), connection-lost handlers
  unsubscribe (#114).
- Search ranking no longer lets short title words match query terms
  (#131); SoundCloud keeps its last `client_id` and radio rotates mirrors
  (#116).

### Security

- Every ffmpeg and ffprobe connection goes through a local egress guard
  (#97, #109).
- Panel writes must be same-origin JSON, pages no longer embed the
  password and default passwords refuse to start (#92).
- `scripts/spotify-auth.mjs` binds to loopback and verifies the OAuth
  `state` (#111); installer downloads are verified, containers drop root
  (#102) and systemd units are sandboxed (#115).

## [3.0.0] - 2026-09-11

The release that turns the bot into a personal DJ and hardens everything
around it: per-user taste with adaptive autoplay, radio with live titles,
queue tools, a split playback core, multi-instance hosting, and a panel
whose config save actually works.

### Added

- Per-user favorites (`!fav`, `!favs`, `!unfav`, `!favplay`) backed by a
  per-UID JSON store with atomic writes and legacy migration.
- Preferred search source (`!fuente [youtube|soundcloud|auto]`): free-text
  `!play` and `!yt` honor it, with SoundCloud track search over the public
  api-v2 and YouTube fallback on empty results. Links keep their provider.
- Listening history with `!tops`/`!top` and `!mystats`: plays, completes
  and skips per user and globally, the same signals autoplay learns from.
- Adaptive autoplay (`!autoplay [on|off]`): when the queue drains, the bot
  expands the YouTube mix of recently played tracks (Innertube related
  fallback) and picks by per-user taste — current session dominates with
  decay, cold starts blend channel taste, energy continuity keeps
  transitions fluid, explore stays in-mood, repeats and artist spam are
  vetoed. Picks are communal (anyone may skip), stop/clear disarm the
  drain, a 60s watchdog parks instead of holding the driver, and the flag
  persists in `state.json`.
- Radio: `!radio`/`!rb` searches the community directory with TuneIn
  fallback and tunes the top match; icecast/shoutcast streams show the
  live on-air title in `!np` and the panel via ICY metadata.
- Queue tools: `!jump`/`!j` plays the n-th queued track under the same
  ownership rule as skip/remove, and `!queue` ends with the remaining time.
- Multi-instance hosting base: `RHAPSOD_INSTANCE_ID` namespaces identity,
  state, playlists, telemetry, favorites, caches and logs under
  `data/instances/<id>`, with a `rhapsod@.service` template unit.
- Startup refuses to run as a second copy of the bot: if this identity or
  nickname is already connected, the new instance logs which one it saw,
  disconnects, and exits with code 42 instead of joining as a duplicate.
  The systemd unit exempts that code from restart; reconnects skip the check
  so a lingering ghost after a network drop cannot keep a live bot down.

### Changed

- `!skip` (and `!jump`/`!remove`) now require the track requester or an
  admin; previously anyone could skip anyone's track. Autoplay picks stay
  communal and skippable by everyone.
- The 2k-line playback service is split into tested modules: prepared-URL
  store, staleness epochs, queue ownership with limit policy, and the
  driver/transport controller. The public service API is unchanged.
- Panel config page: unknown keys render read-only instead of failing the
  whole save, the bind address is shown but never writable from the web,
  and save errors surface the server message.
- Panel dashboard: no third-party subresources, Spanish labels throughout,
  and a visible reconnect state instead of failing silently.

### Fixed

- A log file the roller cannot open (fd -1) no longer takes the process
  down on the first log line: the file stream degrades to dropped lines
  and reports the root error to stderr.
- Config save failed on any env file containing `RHAPSOD_PANEL_HOST`
  (documented but not whitelisted) and wiped masked secrets on every save.
- SoundCloud search skips 30s SNIP previews.

## [2.4.1] - 2026-09-08

### Fixed

- Release automation published phantom minors (2.5.0, proposed 2.6.0) with
  full-history notes: draft releases create no git tag until publish, so the
  baseline lookup never found the previous release and rescanned everything.
  Releases now publish immediately, and the bogus 2.5.0 tag/notes were
  removed. No runtime changes in this patch.

## [2.4.0] - 2026-09-08

The release that makes playback transitions actually gapless and the driver
observable: the prewarm machinery that had never fired in production now
drives track handoffs, loudness normalization finally reaches ffmpeg, and a
watchdog guarantees a wedged resolution can no longer silence the bot.

### Added

- **Gapless handoffs that work**: the prewarm system (warm ffmpeg stream for
  the next track) was fully built and enabled but never ran — its only call
  site executed when every real session still had zero frames sent. The
  stability poll now schedules the prewarm check, and skips preserve a
  matching warm stream. Gap between tracks: ~0.7–2 s → ~20–50 ms (#47).
- **Two-pass loudness, for real**: profiles are measured during prewarm and
  `main.ts` no longer drops them before ffmpeg, so warm- and cold-started
  tracks normalize identically (#47).
- **Resolve watchdog**: a URL resolution that never settles used to wedge the
  whole driver loop forever (nothing played until restart). Past 90 s the
  track is reported and skipped like a failed one, and the chain moves on.
  The panel reports `buffering` instead of `idle` while resolving (#52).
- **Explicit staleness protocol**: the `generation`/`stopEpoch` counters that
  coordinated skip/stop/seek/expansion races are now a named `PlaybackEpoch`
  value object with unit tests — a skip abandons the handoff but spares an
  in-flight playlist expansion, a stop parks everything (#51).
- **Prepared-URL store**: the resolved-URL layer (in-memory entries, in-flight
  dedupe, per-entry abort, persistent-cache seeding) extracted from the
  2k-line playback service into its own tested module (#49).
- **Shared yt-dlp resolver factory**: the connected bot and panel-only setup
  mode built the executor/resolver pair twice with drifting optionals; one
  factory wires both, and it is the first unit-tested piece of `main.ts`
  wiring (#50).
- **Opus 128 kbps default** (was 96): the TS3 packet ceiling is ~199 kbps and
  the encoder already clamps VBR peaks, so 128 k fits with headroom;
  complexity was already maxed at 10. New deployments only (#48).
- **Parallel music-aware search**: the music index now runs alongside generic
  search instead of only behind it, and the pool grew from 15 to 30
  candidates. Queries like "poland" stop paying up to 5 s extra (#48).
- **One-command install survives a fresh VPS**: the installer had never been
  run end-to-end and broke three ways (daemon `ProtectHome` hid its own
  script, empty `TS3_HOST` failed validation so the wizard was unreachable,
  the bot was never started). Fresh installs now boot panel-only into a
  setup-mode wizard that re-enables auto-connect on save (#45).

### Fixed

- 403-retry timers leaked an orphaned ffmpeg when a skip landed inside the
  retry window; the pending timer is now cancelled in `stop()` (#48).
- The 403 path invalidated the daemon cache fire-and-forget, so the requeue
  could re-fetch the same dead URL — burning a retry on a known-bad host.
  The invalidate is awaited before requeueing (#48).
- SoundCloud and direct-URL resolutions skipped the persistent cache, so
  every repeat play re-resolved; both now persist, and the no-expire TTL
  went from 10 to 60 minutes (#48).
- Empty search results were cached for the full 60-minute TTL, so one
  transient failure poisoned the query for an hour. Only successful searches
  are cached now (#42).
- The OAuth helper reflected an attacker-controllable query param into its
  HTTP response body (CodeQL high). It now answers static text as
  `text/plain` (#46).

## [2.3.1] - 2026-09-07

### Fixed

- Panel dashboard hung forever in browsers and re-prompted for the password:
  the gzip path declared `content-length` from the compressed buffer while the
  runtime wrote the uncompressed bytes, so browsers waited for a response they
  already considered complete. The dashboard is now served uncompressed
  (#37).
- `PUT /api/env` accepted any key/value pair, letting the panel write
  arbitrary variables into the env file the whole process reads. Writes are
  now restricted to known `RHAPSOD_*` settings (#38).
- The panel always reported version "2.2.0" under systemd because
  `npm_package_version` is only set when Node launches via npm; the version is
  now read from `package.json` at startup (#38).
- URL resolution failed for hosts that reject HEAD requests (405): the
  redirect resolver now falls back to a 1-byte ranged GET without masking
  genuine client errors (#38).

### Added

- Security headers on every panel response: `X-Frame-Options: DENY`,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and a
  same-origin Content-Security-Policy (#38).

## [2.3.0] - 2026-09-03

The release that gives Rhapsod an owner-facing surface: a web console for
control and diagnosis, a one-command installer, and hardening against the
intermittent YouTube 403s seen from datacenter IPs.

### Added

- **Setup panel** (`RHAPSOD_PANEL_ENABLED`, default off): a Hono web console on
  `127.0.0.1:8080`, basic-auth protected, never meant to face the internet
  (reach it through an SSH tunnel). Bind address is configurable via
  `RHAPSOD_PANEL_HOST`, and the env file it reads/writes via
  `RHAPSOD_ENV_FILE`.
- **ON AIR console**: program deck with live state readout, seek bar,
  transport, and volume / loop / filter synced to the bot; queue rows with
  remove and play-next; an output drawer for lyrics, stats, and history; and a
  system rack with stat count-ups and a YouTube health check. GSAP is a
  progressive enhancement, not a requirement.
- **Server tab**: a TeamSpeak-style nested channel tree with click-to-move,
  patched live from TS3 events. Falls back to an occupied-channels-only view
  on servers that restrict `channellist`. No client UIDs or group ids ever
  leave the server.
- **Bidirectional channel chat**: read the bot's channel traffic and send as
  the bot from the dashboard. Private messages are never captured.
- **Owner-facing error visibility**: `GET /api/errors` and a dashboard card
  with totals per category and recent sanitized errors, including the track
  that failed. `scripts/log-stats.mjs` prints a per-category guide.
- **Disconnect tracking**: TeamSpeak disconnects are counted with their last
  timestamp and reason, surfaced next to uptime.
- **One-command installer** (`install.sh`): distro-aware VPS setup covering
  Node 22, yt-dlp, FFmpeg, the WARP proxy, the POT provider, systemd units, a
  weekly update cron, and a generated panel password.
- **Guided YouTube wizard step**: live auth health check, paste-and-save for
  `cookies.txt` (written `0600`), and a re-test button, backed by
  `GET /api/youtube-health` and `PUT /api/cookies`.
- **POT provider integration**: the yt-dlp daemon now uses
  bgutil-ytdlp-pot-provider to get past YouTube's bot check.
- **WARP fallback egress** (`RHAPSOD_WARP_PROXY`, empty = disabled): FFmpeg
  retries 403s through the proxy after exhausting direct retries, and the
  daemon retries extraction and validation through it, tagging the result
  `egress: warp`. Fallback only, never the primary path.
- **Docker distribution**: `Dockerfile` and `docker-compose.yml`.
- **Gapless prewarm**: the N+1 track is resolved and warmed ahead of time,
  with per-track loudness profiling and a larger audio URL cache.
- **Two-level `!help`**: command metadata is centralized in
  `src/commands/command-registry.ts` and the help menu is generated from it.

### Changed

- Search now uses `ytsearch` as the primary path. Query parsing strips leading
  articles across ES/DE/FR/IT/PT, fuzzy matching starts at 3-character terms
  with named distance constants, and the view-count bonus is normalized against
  the batch maximum instead of a log scale.
- `/api/state` carries queue, errors, chat, and server tree in a single round
  trip: one fetch per refresh. The dashboard diff-renders, pauses polling on
  hidden tabs, and ships gzipped inline (21.9 KB to 6.8 KB).
- Unified visual language across dashboard, settings, commands, and wizard
  through shared `CHROME_CSS` tokens, with dark-tuned semantic accents.
- SSRF protection pins DNS at connect time instead of re-resolving.

### Fixed

- **Silent and zero-byte playback**: removed the FFmpeg reconnect flags
  (`-reconnect_max_retries`, `-reconnect_on_network_error`,
  `-reconnect_on_http_error`) that are unsupported for this input and crashed
  playback instantly, raised probesize from 32k to 320k, and stopped the PCM
  pipe from ending the destination stream.
- **Intermittent YouTube 403s**: FFmpeg retries in place (twice direct, once
  through WARP) and the playback service retries up to
  `MAX_AUDIO_URL_403_RETRIES` by invalidating the cached URL through the
  daemon's `/invalidate` endpoint. The daemon validates URLs with a `HEAD`
  request before caching and tries `web_embedded` before `web_safari`.
- **Panel request stalls**: responses now close their connection instead of
  returning a pooled keep-alive socket, which intermittently stalled
  server-side. For a low-traffic admin panel the extra handshake costs
  nothing.
- **Dashboard buttons**: `/api/command` accepts bare commands and normalizes
  the `!` prefix server-side; the wizard test step runs a real TS3 connection
  probe; settings shows a permission hint when the env file is unreadable.
- Reconnect attempts fail fast with a capped 30-second backoff instead of
  hanging, and clean up after themselves.
- The chat log no longer echoes the bot's own messages back from the server.
- Skip counting, per-UID limits, daemon SSRF guard, and message rate limiting
  corrected after a re-audit.
- Observability callbacks are isolated, seeks are tied to their own track, and
  stale prefetches are cancelled with prepared entries drained.

## [2.2.0] - 2026-08-28

### Added

- **Audio fast path (Innertube)**: stream URLs for videos that are not behind
  YouTube's bot-check wall now resolve in ~150 ms via a single POST to
  `/youtubei/v1/player` (ANDROID_VR client), with automatic fallback to
  yt-dlp when a video is gated or the endpoint fails.
- **Fast-path search**: `!play <query>` now searches through the Innertube
  `/youtubei/v1/search` endpoint (~0.5 s) feeding the existing result ranking,
  falling back to the yt-dlp `ytsearch5` path when needed.
- **Link redirect resolution**: pasted links that redirect (Spotify share
  links, URL shorteners, social shares) are followed safely (SSRF-guarded,
  hop-limited) and re-classified to their real provider.
- **YouTube Music links**: `music.youtube.com` video and playlist URLs now
  work like regular YouTube links.
- **Persistent yt-dlp daemon** (`scripts/yt-dlp-daemon.py`): an optional
  `RHAPSOD_YTDLP_DAEMON_URL` tier that keeps a warm `YoutubeDL` process with a
  per-video URL cache, resolving gated videos in ~1.5 s instead of ~3.5 s.
  The bot tries it before spawning yt-dlp and falls back automatically if the
  daemon is down or a video is not embeddable.

### Removed

- Dead resolver stacks (youtubei.js and Piped) and their configuration options,
  after it was confirmed that yt-dlp `web_safari` with a PO token is the only
  reliable path from the datacenter IP.

## [2.1.0] - 2026-08-27

### Added

- **Saved playlists**: `!playlist save|load|list|show|delete` and
  `!playlist add|remove|rename|info` (alias `!pl`). JSON persistence under
  `data/playlists.json` (schema v1, atomic writes, corrupt-file recovery),
  20 playlists per user, 200 tracks per playlist, names `[a-z0-9-_]{1,32}`,
  per-user ownership with admin override for delete/remove/rename.
  `!playlist add` accepts YouTube playlists and single videos, resolved via
  yt-dlp `--flat-playlist` without downloading audio.
- **Audio effects**: `!bassboost` (`!bb`), `!nightcore` (`!nc`), `!vaporwave`
  (`!vw`) and `!8d` filters, applied through FFmpeg after loudness
  normalization, persisted across restarts, and restarted live when changed
  mid-track. `!filter` shows or clears the active filter.
- **Unified effects panel**: `!effects 8d|nightcore|bassboost|vaporwave
[on|off]`, `!effects list`, `!effects reset`, plus delegation to
  `!test-tone` and `!chart`.
- **Ops tooling**: `scripts/log-stats.mjs` to analyze the structured logs
  (playback sessions, prefetch, timing) with `--since`/`--until` filtering.
- **Repo / community improvements**: `CODE_OF_CONDUCT.md`, GitHub issue
  templates (bug + feature), README troubleshooting section, Prettier
  formatting baseline, CI now runs on `next/*` branches with coverage
  artifacts and CodeQL static analysis.

### Changed

- Command handling refactored into typed handlers
  (`src/commands/command-handlers.ts`).
- Playlist and effects errors now surface clear, consistent user messages
  instead of the generic fallback.

### Fixed

- YouTube resolver fallback and authentication health checks hardened.
- Prefetch status is recorded before awaiting, so in-flight prefetches are
  observable instead of always reading as "miss".

## [2.0.0] - 2026-08-24

Production release for the OCI profile (4 vCPUs, 3 GB RAM). This is a
major version bump: the bot now targets higher-capacity deployments while
preserving low-end fallbacks where practical.

### Added

- **Multi-source playback**: YouTube (video, Shorts, playlists), SoundCloud
  tracks and sets, Spotify tracks/albums/playlists (metadata only, playback
  via YouTube), Apple Music and Amazon Music links (resolved via SongLink),
  and direct HTTP(S) audio URLs / HLS streams.
- **Search ranking**: fuzzy term matching, channel-name credits,
  duration-based candidate selection, shortened-query retry, and penalty
  rules for altered audio (bass boosted, 8d, instrumental, mashup, etc.).
- **Playlist expansion**: YouTube, Spotify, and Apple Music / Amazon Music
  playlists expand up to 100 tracks per `!play` with duplicate detection
  and a progress report.
- **Queue persistence**: the pending queue and current track survive bot
  restarts through `data/state.json`; tracks are restored only for users
  still connected to the TeamSpeak server, matched by UID.
- **Loop modes**: `!loop off|track|queue` repeats the current track or the
  whole queue; persists across restarts.
- **Seek and previous**: `!seek <seconds>` jumps within the current track;
  `!previous` replays the last finished track.
- **Direct audio URLs**: `!play <url>` accepts HTTP(S) audio files, HLS
  playlists, and extensionless streams; probed with ffprobe for metadata;
  private/loopback hosts are rejected (SSRF protection).
- **Audio pipeline upgrades**: Opus Music codec (correct TS3 wire format),
  EBU R128 loudness normalization (`RHAPSOD_LOUDNESS_TARGET_LUFS`, default
  -14 LUFS) with a -1.5 dBTP true-peak limiter, configurable Opus bitrate
  and complexity, and optional in-band FEC.
- **yt-dlp optimizations**: sequential fallback from `web_safari` to
  `web_embedded` player clients, reduced metadata timeout (3.5s baseline),
  single extractor retry, and `nice -n 10` priority on Linux.
- **Caching**: search results cached for 60 minutes (500
  entries), audio URLs persisted across restarts with 12-hour TTL, and
  a shared in-flight resolution for prefetch and playback.
- **Playlist prefetch**: depth 20 for playlists (>10 tracks), batch
  of 5 immediate + 5 deferred resolutions, parallel batch URL resolution
  (batch size 10), and max 4 concurrent yt-dlp jobs on the OCI profile.
- **Minimalist messages**: "Reproduciendo: {title}" on first play, "Ahora:
  {title}" on subsequent tracks; intermediate messages hidden by default
  (`RHAPSOD_VERBOSE=true` enables them).
- **OAuth 2.0 for youtubei.js**: automatic token refresh with structured
  logging; PO token provider (bgutil-ytdlp-pot-provider) as fallback.
- **Health checks**: YouTube authentication check on startup and every 24h,
  TeamSpeak liveness heartbeat (`RHAPSOD_TS3_HEARTBEAT_SECONDS`), and an
  event-loop watchdog that restarts the process on stalls.
- **Structured logging**: JSON logs to stdout and rotating files under
  `{RHAPSOD_DATA_DIR}/logs` with configurable retention; per-track playback
  session summaries joining metadata, timing, and audio metrics.
- **Audio health in `!stats`**: surfaces underruns, rebuffer events, and
  first-frame delay per track.
- **20+ commands with aliases**: `!play` (`!p`), `!playnext` (`!pn`),
  `!yt` (`!search`), `!queue` (`!q`), `!history` (`!hist`),
  `!now-playing` (`!np`), `!stats` (`!st`), `!volume` (`!vol`),
  `!move` (`!mv`), `!channel-move` (`!ch`), `!remove` (`!rm`),
  `!clear` (`!c`), `!shuffle`, `!loop`, `!lyrics` (`!ly`),
  `!test-tone` (`!tone`), `!help` (`!h`), and more.
- **Overload protection**: command concurrency gate
  (`RHAPSOD_MAX_CONCURRENT_COMMANDS`, default 3), queue cap (200 tracks),
  per-user limit (30 tracks), single-flight playlist expansion, and rate
  limiting on commands.
- **Search ranking improvements**: noise-word filtering, title-penalty
  rules for lyric videos and "official video", duration-proximity bonus,
  and channel-name credits.
- **FFmpeg low-latency flags**: `-fflags +nobuffer -flags +low_delay
-analyzeduration 0 -probesize 32` for reduced time-to-first-audio.
- **Persistent audio URL cache**: `{RHAPSOD_DATA_DIR}/audio-url-cache.json`
  (500 entries, pruned by expiry) so repeat plays start instantly.
- **YouTube client rotation**: rotating pool of 3 Innertube instances
  (IOS, ANDROID, WEB) with round-robin selection and correct player for
  stream decipher.
- **Custom libraries**: `src/lib/query-parser.ts` (music query parsing),
  `src/lib/timeout-config.ts` (timeout configuration),
  `src/lib/ranking-boosts.ts` (search ranking rules).
- **CI pipeline**: GitHub Actions runs format, lint, typecheck, tests, and
  build on every push and pull request.

### Changed

- Target OCI production profile with 4 vCPUs and 3 GB RAM.
- `!channel-move` restricted to configured admins.
- `RHAPSOD_MAX_CONCURRENT_YTDLP_JOBS=4` recommended for OCI profile.
- Queue prefetch depth raised from 3 to 10 (normal) / 20 (playlists).
- Search cache TTL raised from 15 minutes to 60 minutes.
- Audio URL timeout reduced from 45s to 30s for faster failure detection.
- Max concurrent yt-dlp jobs raised from 2 to 4 (with min 2 floor).
- Default volume remains 50%; Opus complexity raised to 10.

### Fixed

- Voice packets use codec 5 (Opus Music) as defined by the TS3 wire
  protocol; codec 6 was out of range.
- yt-dlp now requests the `web_embedded` YouTube player client, which is
  not blocked on datacenter IPs.
- Prefetch skips expired cached URLs so long-queued tracks are re-resolved
  during prefetch instead of stalling at play time.
- SoundCloud client-id discovery fetches asset scripts in parallel, cutting
  worst-case discovery time from ~144s to a single batch.
- Rate-limited commands now get a "wait a moment" reply instead of being
  silently dropped.
- The yt-dlp metadata output cap was raised from 2MB to 8MB so large video
  info JSONs can no longer fail track resolution.

## [1.2.0] - 2026-08-20

### Fixed

- Reconnects no longer strand the bot: a failed connect attempt now resets the
  client state before retrying (previously every retry threw
  "already connected" instantly and the bot gave up after ~20s), the heartbeat
  only declares the connection lost after two consecutive failed probes, and
  reconnect attempts back off exponentially (5s to 80s) instead of every 5s.
- After exhausting reconnect attempts the process now actually exits (was a
  zombie that kept the event loop alive with the heartbeat timer, defeating
  any supervisor restart policy) and stops the heartbeat first.
- A `!play http://...` or a full disk no longer silently kills the playback
  chain: `#createPlayback` failures are reported and the queue keeps playing,
  and the state file write is now best-effort and debounced.
- A running Spotify playlist/album expansion no longer restarts playback after
  `!stop` or `!clear`: the expansion detects the stop and aborts, both before
  and after each per-track search.
- Graceful restarts (SIGTERM/SIGINT) no longer wipe the persisted queue: the
  shutdown path stops without persisting the emptied queue, and pending state
  and audio-URL-cache writes are flushed before exit.
- Queue restore on startup now retries `listClients` a few times before giving
  up, so a single transient command failure no longer discards the whole
  persisted queue.
- `!remove` authorization is now UID-based: a third party can no longer remove
  someone else's tracks just by renaming to their nickname (nickname matching
  is only used as a fallback for legacy tracks without a stored UID).
- A rejected prefetched audio URL no longer poisons the shared `#prepared`
  entry for that source; the failed promise is cleaned up so the next attempt
  resolves fresh.
- Prefetch now skips expired cached URLs, so long-queued tracks are re-resolved
  during prefetch instead of stalling at play time.
- A transient 5s command timeout on the heartbeat probe no longer triggers a
  full disconnect/reconnect (requires two consecutive failures).
- Errors inside the audio frame callback (e.g. an oversized Opus VBR packet)
  are now routed through the player's failure path instead of crashing the
  process.
- `!test-tone` is rejected while music is playing instead of interleaving
  garbled frames over the active session.
- Direct audio URLs must now be `https:` (they could never play over `http:`
  anyway) and hosts pointing at private/loopback networks are rejected,
  removing an SSRF-ish probing primitive from `!play`.
- The client description is now fully escaped (control characters included),
  so a description with a newline no longer produces a malformed `clientset`.
- SoundCloud client-id discovery now fetches the asset scripts in parallel
  instead of sequentially, cutting the worst-case discovery time from ~144s to
  a single batch.
- Rate-limited commands now get a "wait a moment" reply instead of being
  silently dropped.
- The per-user rate-limiter map and the track-timing map in main are now
  bounded, so long-running bots stop growing memory on every distinct user or
  skipped track.
- The yt-dlp metadata output cap was raised from 2MB to 8MB so large video
  info JSONs can no longer fail track resolution with a buffer overflow.

### Removed

- Dead code cleanup: dropped the unused `RHAPSOD_LOG_DIR` config option, the
  never-called `YoutubeResolver.match`/`isAvailable`/`getAudioUrl(resource)`
  methods, and the unused `getAudioUrl(resource)`/`match` members of the
  service-side resolver interfaces.

### Fixed

- `RHAPSOD_MAX_CONCURRENT_COMMANDS` was documented and validated but never
  read; the bot now actually honors the configured value instead of always
  using 3.

### Added

- FFmpeg now limits the input probe (`-analyzeduration 1M -probesize 1M`),
  cutting the time-to-first-audio-frame roughly tenfold (measured 81ms vs
  1102ms on a YouTube stream) so playback starts sooner on every track.
- yt-dlp runs at reduced priority on Linux (`nice -n 10`): resolving a
  track's URL while another song is playing no longer competes for the CPU
  with ffmpeg and the Opus encoder, removing the stutter during lookups.
- The bot now prefetches the next three queued tracks instead of one, so
  rapid `!skip` chains land on already-resolved URLs instead of stalling
  playback while yt-dlp resolves each one.
- Search results are cached for 15 minutes: replaying the same song skips
  the yt-dlp search round-trip entirely (measured 3.5s per search).
- When the top-ranked candidate has no playable audio, the fallback
  candidates are now resolved in parallel instead of one after another,
  cutting the worst-case recovery time from several serial 4-6s lookups
  down to a single parallel batch.

- Search ranking prefers audio-length versions over the longer official video:
  noise words in the query (o, and, de, la, official, audio, lyrics, ...) no
  longer count as title terms (the letter "o" previously matched almost any
  title and pushed unrelated results to the top), "official video" titles stop
  getting an automatic bonus, and when the track length is unknown the ranking
  rewards candidates whose duration sits near the median of the results so a
  song's audio/lyric version (e.g. 236s) beats the music video with a silent
  intro/outro (e.g. 298s).

- YouTube authentication health check: on startup and every 24h the bot
  resolves a known video's stream URL; if it fails, a clear log line reports
  that the cookies are probably expired and must be re-exported. Playback
  errors caused by YouTube demanding sign-in now tell users the cookies may be
  expired instead of dumping the raw extractor message.

- TeamSpeak liveness heartbeat: the bot asks the server for its client list
  every `RHAPSOD_TS3_HEARTBEAT_SECONDS` (default 60, `0` disables). A silent
  session loss — e.g. the server restarting while the UDP socket stays open —
  is now detected within a minute and the existing reconnect loop kicks in,
  instead of leaving the bot hanging "connected" forever.

- Persisted audio URL cache (`{RHAPSOD_DATA_DIR}/audio-url-cache.json`, 500
  entries, pruned by expiry): once a track's stream URL has been resolved it is
  reused across bot restarts until it expires, so repeat plays start instantly
  without another yt-dlp round trip.
- yt-dlp runs with a single extractor retry (`--extractor-retries 1`) instead
  of the default three, so a YouTube-side throttling hiccup costs ~6s instead
  of ~15s.

- Persistent structured logs: every line is written as JSON both to stdout
  (captured by systemd) and to a rotating file under `{RHAPSOD_DATA_DIR}/logs`
  (`RHAPSOD_LOG_DIR` overrides the directory, `RHAPSOD_LOG_RETENTION_DAYS`
  controls how many days of files are kept, default 14). Each played track
  produces a single `Playback session` summary line joining metadata, audio
  URL resolution (with cache hit), first frame delay and end-of-track buffer
  metrics, so latency problems are diagnosed from one log line.

- `!seek <segundos>` jumps the current track to a new position (FFmpeg restarts
  the source with a `-ss` offset; the queue position is preserved) and
  `!previous` / `!prev` replays the last finished track. See
  [issue #19](https://github.com/Juanzaan/rhapsod/issues/19).
- Direct audio URLs and radio streams: `!play <url>` (and plain pasting) now
  accepts http(s) audio files (`.mp3`, `.ogg`, `.m4a`, `.aac`, `.opus`,
  `.flac`, `.wav`), HLS playlists (`.m3u8`) and extensionless streams whose
  `Content-Type` is audio (probed with a HEAD request). Tracks are probed with
  `ffprobe` (title/artist tags or the filename; infinite streams are named
  `Radio: <host>`), played straight through FFmpeg — no yt-dlp round trip.
  See [issue #20](https://github.com/Juanzaan/rhapsod/issues/20).
- FFmpeg sends a configurable User-Agent when opening audio URLs
  (`RHAPSOD_FFMPEG_USER_AGENT`); some streams and CDNs reject the default
  `Lavf/…` agent. See [issue #23](https://github.com/Juanzaan/rhapsod/issues/23).
- The queue survives a bot restart, but only for users who are still connected
  to the TeamSpeak server at startup: pending tracks whose requester is offline
  are dropped. The persisted state (`state.json`) now includes the queue
  (current track first), so `!colar`, `!mover`, `!quitar`, `!shuffle` and
  playback position changes are saved continuously.
- The queue restore matches requesters by their TeamSpeak unique ID
  (`client_uid`) instead of their display name, so tracks survive a restart
  even when a user is reconnecting with a different nickname. The requester
  UID is stored alongside each queued track.
- Audio URL lookups for playback no longer wait for an in-flight playlist
  expansion: yt-dlp jobs for the currently playing track run in parallel with
  metadata jobs (up to two concurrent yt-dlp processes). A track starts as soon
  as its URL is resolved instead of stalling ~5-10 s behind every queued
  search, which made the start of a playlist sound laggy.
- The next track's audio URL is prefetched only after the current track has
  sent its first frame (instead of at session start), so the ffmpeg startup of
  a new track does not fight the yt-dlp process for the CPU on single-core
  machines. Track URLs are also resolved at most once: a prefetch and the
  playback chain share the same in-flight resolution, and the queue head is
  prefetched as soon as it is enqueued.
- Spotify playlist support after Spotify's February 2026 API migration, which
  dropped anonymous playlist reads (`/playlists/{id}/tracks` now returns 403,
  `/items` requires extended quota mode that only organizations can request).
  Playlist expansion now falls back to the public `open.spotify.com/embed`
  page (title/artists/duration per track, no auth needed). The optional
  `RHAPSOD_SPOTIFY_REFRESH_TOKEN` (obtained with `node scripts/spotify-auth.mjs`)
  switches playlist reads to the Web API `/items` endpoint when available.
- yt-dlp now requests the `web_embedded` YouTube player client, which is not
  blocked on datacenter IPs ("The page needs to be reloaded" / bot-check
  errors).
- Overload protection:
  - Commands are processed with a concurrency gate
    (`RHAPSOD_MAX_CONCURRENT_COMMANDS`, default 3): extra commands get a
    rate-limited "busy" reply instead of piling up yt-dlp jobs.
  - The queue is capped (`RHAPSOD_MAX_QUEUE_TRACKS`, default 200) and each user
    can only hold up to `RHAPSOD_MAX_TRACKS_PER_USER` (default 30) pending
    tracks.
  - Only one playlist/album expansion runs at a time; concurrent expansions get
    a "wait" error and playlist imports stop early once a cap is hit.

### Fixed

- Voice packets use codec 5 (Opus Music) as defined by the TS3 wire protocol;
  codec 6 was out of range. (Introduced in v1.1.0.)

## [1.1.0] - 2026-08-19

### Added

- Audio quality and stability pass:
  - Opus in-band FEC is now off by default (`RHAPSOD_OPUS_PACKET_LOSS_PERCENT`
    defaults to `0`). The old default of 10% made the encoder permanently
    reserve bitrate for packet loss, producing the muffled "underwater" sound.
  - The frame scheduler no longer bursts catch-up frames after an event-loop
    stall: it drops the missed frames and keeps a steady 20 ms cadence, so the
    server never receives a jitter spike.
  - Voice packets are declared as Opus Music (codec 6) instead of Opus Voice
    (codec 5), matching how the stream is encoded.
  - Global `unhandledRejection`/`uncaughtException` handlers keep the bot
    running on transient failures and restart it via systemd on hard crashes.
  - Playback pauses while the bot reconnects to TeamSpeak and resumes right
    after, so no audio is sent into a dead socket.
  - Graceful shutdown now bounds the disconnect wait to 5 seconds.

### Added

- GitHub Actions CI: every push and pull request runs the full check pipeline
  (format, lint, typecheck, tests, build).
- Watchdog (`RHAPSOD_WATCHDOG_INTERVAL_MINUTES`, default 15, `0` disables):
  if the event loop stalls past twice the interval, the process exits with
  code 1 so systemd restarts it.
- TeamSpeak reconnect protection: after a kick or runtime disconnect, the bot
  retries at most five times with a five-second delay, then shuts down instead
  of reconnecting forever.

### Changed

- `!volume`, `!stop`, `!clear`, `!shuffle` and `!loop` are no longer
  admin-only: every command is open to everyone, and `RHAPSOD_ADMIN_UIDS`
  only covers removing other users' tracks.
- The default output volume is now 50% (previously 100%).

### Added

- State persistence: `!volume` and `!loop` survive restarts through
  `data/state.json` (atomic writes, corrupt files ignored).
- `RHAPSOD_ADMIN_UIDS` (comma-separated TeamSpeak uids): allows admins to
  remove tracks requested by other users with `!remove`.
- `!stats` (`!st`): uptime, tracks played since start, current track, queue
  length and current volume/loop mode.
- SoundCloud sets (`/sets/` links) now expand through SongLink, playing the
  equivalent YouTube playlist when available.
- `!yt <n> <query>` queues the n-th ranked search result instead of the first
  one.
- Queue ergonomics: `!playnext` (`!pn`/`!next`) promotes a single track,
  `!move` (`!mv`) reorders pending tracks, `!remove` accepts inclusive ranges,
  `!queue [page]` displays 10 tracks per page, and `!history` (`!hist`) shows
  recently started tracks.
- Spotify playlists and albums in `!play`: paged expansion through the Web API
  (up to 20 tracks, 429 backoff, duplicates skipped) with the same
  artist/title search and expected-duration ranking as tracks.
- `!shuffle`: randomize the pending queue (the current track keeps playing).
- Versions titled `clean`/`edited` are penalized in YouTube search unless the
  query explicitly asks for one (same rule as live/remix).
- Altered-audio versions (`bass boosted`, `8d`, `instrumental`, `mashup`,
  `reverb`, `extended`, ...) are penalized unless the query asks for them,
  keeping album/playlist playback close to the original masters.
- Failed commands are now logged (`Command failed`) and transient network
  errors (`fetch failed`) get a retry message.
- Lyric videos are lightly penalized so official masters win when available,
  but still play when nothing else matches (same skip rule when asked).
- Audio pipeline: EBU R128 loudness normalization
  (`RHAPSOD_LOUDNESS_TARGET_LUFS`, default -14 LUFS, `0` disables) so every
  track plays at a consistent level with a -1.5 dBTP true-peak limiter; the
  default Opus bitrate is now 96 kbit/s to keep VBR packets inside the
  TeamSpeak 497-byte ceiling (no truncated frames on loud passages).
- `!volume` now maps 0-100 to a perceptual gain curve (-40 dB to 0 dB),
  matching how real volume controls behave.
- Opus encoder: complexity raised to 10 (best quality; measured +0.06 ms/frame
  on the 1-vCPU VM) and in-band FEC enabled at 10% expected packet loss
  (`RHAPSOD_OPUS_COMPLEXITY`, `RHAPSOD_OPUS_PACKET_LOSS_PERCENT`, `0` disables
  FEC) so lost voice packets are recovered instead of dropping audio.
- Apple Music and Amazon Music links in `!play`: resolved through SongLink to
  the YouTube equivalent (single tracks and playlists) with SoundCloud as
  fallback, since neither service exposes a public audio API.
- `!lyrics` (`!ly`): plain lyrics for the current track through LRCLIB (free
  public API, no account), parsed from the track title; truncated to 1600
  characters to fit a TeamSpeak message.
- `!queue`/`!now-playing` show per-track durations when known.

### Fixed

- Frame delivery no longer drops audio when the event loop stalls (e.g. while
  yt-dlp resolves metadata after `!play`): missed frames are now sent as a
  short catch-up burst (capped at 25 frames) instead of being skipped, so the
  current track stops lagging while a new one is being queued.
- Rapid `!skip` bursts no longer wedge the bot: playback runs as a single
  serialized chain, so consecutive skips coalesce into one audio resolution
  instead of piling up wasted yt-dlp jobs that froze the queue for minutes
  on long, uncached queues (search/playlist tracks).
- yt-dlp jobs beyond 8 pending are rejected with a Spanish message
  instead of queuing forever ("El bot está saturado..."), and observer
  callbacks (`onPlaybackStarted`) can no longer crash the playback chain.
- `!volume <0-100>`: PCM gain applied to frames before Opus encoding, affecting
  every listener; changes apply live to the current track.
- `!loop [off|track|queue]`: repeat the current track (`track`) or the whole
  queue (`queue`); `!stop`/`!clear` disable looping.
- `RHAPSOD_METRICS_INTERVAL_MINUTES`: periodic RSS/heap logging (default 15
  minutes, `0` disables) for the 897MB-VM memory monitoring.
- `RHAPSOD_TS3_CLIENT_DESCRIPTION` sets the bot's TeamSpeak client description
  (any client can set its own description; no server permissions needed).
- `test:coverage` script.

## [1.0.0] - 2026-08-19

### Added

- Spotify track links in `!play`: metadata via the Spotify Web API (client
  credentials flow, no user login) and the matching "artist title" searched on
  YouTube for playback. Requires `RHAPSOD_SPOTIFY_CLIENT_ID` /
  `RHAPSOD_SPOTIFY_CLIENT_SECRET`.
- `!play` accepts free text and runs the YouTube search (same behavior as
  `!yt`). Unsupported providers (local files, generic URLs, Spotify
  playlists/albums) fail with clear messages.
- Resolver contract defined by the application service
  (`YoutubePlaybackResolver`) with `name`/`match` on each media provider.

### Fixed

- ffmpeg zombies after `!skip`: `SIGKILL` after 3s when `SIGTERM` is ignored
  by an HLS download stuck in a futex wait (`998fe2d`).
- Audio drift on buffer underruns: continuous silence frames instead of gaps
  in the frame flow, lower prebuffer, immediate recovery, opus complexity 10→5
  (`59a7778`).
- Search ranking rejected valid results: no penalty for version terms present
  in the query, fuzzy term matching (Levenshtein ≤ 1), channel-name credits,
  and a shortened-query retry (`4b1101a`, `67bc1d5`).
- Spotify credentials on the production unit file: `SPOTIFY_*` renamed to
  `RHAPSOD_SPOTIFY_*` so the config schema picks them up.

### Changed

- Chat messages no longer announce "fuente alternativa".
- Deployment documented for systemd with the production unit file
  (`docs/deployment.md`), including `MemoryMax`/`MemorySwapMax` limits.
- Removed dead `src/ports` contracts and superseded abstractions; the TS3
  adapter now exposes the only connection contract the application needs.

[unreleased]: https://github.com/Juanzaan/rhapsod/compare/v4.0.0...HEAD
[4.0.0]: https://github.com/Juanzaan/rhapsod/compare/v3.0.0...v4.0.0
[3.0.0]: https://github.com/Juanzaan/rhapsod/compare/v2.4.1...v3.0.0
[2.4.1]: https://github.com/Juanzaan/rhapsod/compare/v2.4.0...v2.4.1
[2.4.0]: https://github.com/Juanzaan/rhapsod/compare/v2.3.1...v2.4.0
[2.3.1]: https://github.com/Juanzaan/rhapsod/compare/v2.3.0...v2.3.1
[2.3.0]: https://github.com/Juanzaan/rhapsod/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/Juanzaan/rhapsod/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/Juanzaan/rhapsod/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/Juanzaan/rhapsod/compare/v1.2.1...v2.0.0
[1.2.0]: https://github.com/Juanzaan/rhapsod/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/Juanzaan/rhapsod/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/Juanzaan/rhapsod/releases/tag/v1.0.0
