# Architecture

[Español](architecture.es.md)

Rhapsod is a Node.js ESM application. `src/main.ts` assembles configuration, persistence, providers, playback, commands, the TeamSpeak adapter and the optional Hono panel.

```text
TeamSpeak chat / local panel
             |
Command registry, permissions and rate limits
             |
Playback service -> TrackQueue -> PlaybackController
             |                         |
Media providers -> PreparedAudioStore -> FFmpeg PCM
                                       |
                              Opus / frame scheduler
                                       |
                              TeamSpeak voice adapter
```

## Boundaries

- `src/application/`: intake, queue ownership, playback controller, staleness epochs, prepared URLs, playlists, preferences and listening history.
- `src/audio/`: FFmpeg processes, PCM buffering, loudness profiles, effects, Opus encoding and frame scheduling.
- `src/media/`: provider metadata, URL resolution, searches, ranking, radio and lyrics.
- `src/adapters/ts3/`: voice connection, reconnection, talk power, identity and probes.
- `src/commands/`: command metadata, handlers, permissions and chat responses.
- `src/panel/`: authenticated localhost HTTP endpoints, templates and environment-file editing.
- `src/observability/`: structured logs, playback metrics and sanitized errors.
- `src/config.ts`: runtime schema and default settings.
- `src/bootstrap/`: startup pieces that `src/main.ts` wires in order: exit and crash handling (`exit.ts`), setup mode (`setup-mode.ts`), the JSON stores and their flush (`stores.ts`), the panel's server view sync (`server-view.ts`), chat command admission (`chat-commands.ts`: concurrency cap, per-user rate limit, talk-power gate), the TeamSpeak reconnect loop (`reconnect.ts`: 5 attempts backing off from 5 to 80 s, then flush and exit 1), the connected panel's wiring (`panel.ts`: status, metrics and commands run as the panel admin), the playback service's callbacks (`playback-events.ts`: logs, listening history, song library, metrics and chat announcements) and shared yt-dlp options.

## Commands

A command lives in three places, all keyed by its name: its argument shape in the `ChatCommand` union (`src/commands/chat-command.ts`), an entry in `COMMANDS` (`src/commands/command-registry.ts`) with aliases, category, usage, summary and argument parser, and a handler in `COMMAND_HANDLERS` (`src/commands/command-handlers.ts`). `!help` and `GET /api/commands` read `COMMANDS`. A command missing from either table, or a parser that returns another command's shape, fails `npm run typecheck`. Handlers stay in their own table because they need the playback service and the TeamSpeak connection, while the parser and `!help` load without them.

## Playback and providers

Metadata is resolved at intake; temporary stream URLs are prepared near playback. `PreparedAudioStore` deduplicates lookups and manages expiry and cancellation. `PlaybackEpoch` invalidates stale asynchronous work after transport actions. `PlaybackController` serializes advancement and bounds resolution time.

YouTube uses Innertube and yt-dlp paths, optionally through a persistent Python daemon. SoundCloud uses its public web interface with fallback resolution. Spotify supplies metadata only; SongLink maps supported music-service links to available sources. Direct audio accepts public HTTPS inputs. Outbound checks reject private addresses and pin hostname resolution at connection time.

FFmpeg produces 48 kHz stereo PCM. Opus encodes 20 ms frames within the 497-byte audio payload budget; the TS3 wire codec is Opus Music (5). The scheduler uses monotonic deadlines and sends silence during underruns. Prewarm prepares the next FFmpeg stream and loudness profile before handoff.

## Persistence and personalization

State lives under `RHAPSOD_DATA_DIR`, optionally namespaced by `RHAPSOD_INSTANCE_ID`. JSON stores use temporary-file replacement and serialized or debounced writes. Shutdown waits for pending writes. Read-only or unused stores must not overwrite existing data during shutdown.

Listening history supplies per-user and global statistics and autoplay ranking signals; global statistics count only human requests, plus skips of autoplay picks. Session weighting expires after inactivity; older plays decay. Track-history limits apply in memory and on disk. Title-derived energy is a ranking heuristic, not audio analysis.

## Owner surface

The panel remains bound to `127.0.0.1` behind its own sign-in (basic authentication for scripts) and is reached through SSH. It edits only permitted settings and writes cookie files locally when requested. Secrets therefore exist in local runtime files; logs and API summaries must redact them. Panel-only setup mode does not connect the bot to TeamSpeak.

The panel's browser code lives in `src/panel/scripts/*.js`: classic scripts that share one global scope per page, inlined into each page by `panelScript()` because the CSP allows inline scripts only. `npm run typecheck` checks them with `tsc -p tsconfig.panel.json` (DOM types, `checkJs`), `npm run lint` runs ESLint on them, and `npm run build` copies them to `dist/panel/scripts`. `tests/panel-scripts.test.ts` fails when a page's inline handler (`onclick="name(..."`) names a function its scripts do not define. Pages not yet moved still carry their script in `src/panel/panel-templates.ts`.

## Verification and extension

Run `npm run check` and `npm run test:coverage`. Provider and TeamSpeak tests use controlled substitutes; live audio and deployment checks remain necessary in the target environment. TeamSpeak 6 is planned and must preserve the application-facing connection contract.

`npm run build && npm run smoke` starts `dist/main.js` in setup mode (panel on, TeamSpeak auto-connect off) with a temporary data directory, a random panel password and a free port. It checks that the panel answers, rejects requests without credentials, serves `/api/state` and the dashboard, and that the process exits with code 0 on SIGTERM. `npm run smoke -- --source` runs `src/main.ts` instead; the test suite runs that variant. A failure prints the bot's last output.

Search ranking changes are measured with `npm run eval:search`, which scores `src/media/youtube/search-ranking.ts` against `tests/fixtures/search-eval.json`: each case holds a query, the candidate list the ranker saw and the acceptable picks. The test suite fails when accuracy drops below the fixture's `minAccuracy`; a ranking improvement raises that number in the same PR. To add real cases, run `npm run eval:search -- --record "<query>"` on a host that reaches YouTube, fill in `expected` by hand and append the output to the fixture with `"source": "recorded"`.

Autoplay changes are measured with `npm run eval:autoplay`, which runs the real playback service's DJ rotation for 40 picks over `tests/fixtures/autoplay-eval.json` (tracks, their YouTube mixes and a seeded listening history) with a fixed random seed. It reports repeats within 20 plays, the largest share one artist holds in any 10 picks, the mean energy jump between consecutive titles and the share of picks new to the channel. The test suite checks three seeds against the fixture's `limits`.
