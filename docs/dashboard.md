# Dashboard

[Español](dashboard.es.md)

Open the panel at `http://127.0.0.1:8080/`. For a remote host, use the SSH tunnel in [deployment](deployment.md). The console combines playback, queue, sound controls, radio, server presence, channel chat and diagnostics.

## Signing in

The panel opens on its own login page and asks for `RHAPSOD_PANEL_USER` and `RHAPSOD_PANEL_PASSWORD`. Signing in stores a session cookie for seven days. It survives bot restarts, and changing the user or password ends every session. **Salir** ends the session in this browser. When a session ends while a page is open, the panel returns to the login page and then to that same page.

Scripts, Prometheus and the Windows app keep using basic authentication: `curl -u admin http://127.0.0.1:8080/api/health` works as before.

## Playback and queue

The top of the console shows the current song on a tank of moving water. The water level follows the playback position, and it calms down when the bot pauses. When the song changes, the new color floods the panel and one title melts into the next.

Each person gets their own color, derived from their TeamSpeak name. Their songs, chat messages and entry in the channel list share it, and the panel takes the color of whoever requested the current song. The last color is stored in this browser and reused by the other panel pages.

**La noche** shows the current song and the queue from left to right, with the start time of each track and the time the music ends. Block width follows duration. Tracks after a live stream or one without a known duration read "Después", because their start time is unknown. The arrow moves a track to the front and the cross removes it. When the queue does not fit, a link below shows how many tracks are left and moves the strip along.

Search by title, artist or supported link. Select the next-track checkbox to insert ahead of the pending queue. A failed request keeps the search text so it can be retried. Previous, pause/resume, skip, stop and volume operate on the shared bot session.

Every button shows that it is working until the bot answers, and a second click meanwhile does nothing. Stop also empties the queue, so with songs waiting it asks first: the button turns red and a second click within four seconds confirms. Clear queue asks the same way. With nothing playing, skip is off and the main button takes you to the search box. The speaker button mutes the bot and brings back the previous volume. In the configuration page, Descartar undoes every edit that has not been saved.

Each queued song has a button to play it now (it moves to the front and the current one is skipped, the rest stay), one to make it next and one to remove it. With a mouse you can also drag songs to reorder them. History lists past songs with a button to add them again. The space bar pauses and resumes, and `/` jumps to the search box.

The server page lists everyone connected; clicking a person takes the bot to their channel. The configuration page offers to restart the bot after saving, and warns before leaving with unsaved changes. The setup wizard starts from the current settings, so it can be run again without losing them.

Hover the progress bar to see the time under the cursor, then click to seek. When focused, arrow keys move five seconds; Home and End move to the beginning and end. Live streams without a known duration cannot be sought. The bars on the pause button move while the bot plays; they are decorative, not an audio spectrum.

The sound section provides loop, autoplay and radio search. Playlist and statistics buttons use the panel's bot command context; they do not impersonate a TeamSpeak user's personal library. Lyrics, history and those lists open in the output section.

## Background and motion

Choose Niebla, Atardecer, Océano or Blanco from the background selector at the bottom of any page. The water is drawn locally on a canvas; there are no third-party images, animation libraries or tracking requests.

If the panel loses contact with the bot, the player, queue and server sections turn gray and the status reads "Reconectando" until the next successful refresh.

The motion button stops the water, the title animation and the page transitions. It is the only control for motion: the panel does not follow the reduced-motion setting of the operating system. Background and motion preferences are stored in this browser, independently from bot configuration, and hidden tabs pause movement. If browser storage is unavailable, the controls still work for the current page.

## Settings, commands and setup

The other panel pages use the same colors, water and typography, and show the current song in their header. Settings are grouped by service and labeled by meaning, with the variable name shown next to each label; read-only values are identified and masked secrets preserved. Edited fields are marked and the save bar counts unsaved changes until they are saved. Commands can be searched by name, alias or description, including a leading `!`; matches are highlighted and required arguments remain visible. Clicking a command copies its name, for example `!radio`, to the clipboard. The setup wizard provides guided configuration and a link back to the console.

## Server and empty channels

The Server page displays channel and visible-user counts, channel/user search, expand/collapse controls and keyboard-accessible channel movement. Searching retains parent channels for context. Channels with a missing parent are shown at the root instead of disappearing.

Voice clients cannot run `channellist` (the server answers `command not found`), so Rhapsod reads the channel list the server sends every client at login, and follows its notices when a channel is created, renamed, moved or deleted. The list has every channel, including empty ones, which is why the panel shows the same rooms a normal client sees. The panel applies those changes within a minute; joins and moves show at once.

If the panel reports a limited view, the server sent no channel list and the tree shows only channels with visible users. No special server permission is needed. The refresh button re-reads the current snapshot.

## Verify the pages

Change the scene and reload to check persistence. Pause movement, reload and confirm the water stays still. Sign out and confirm that opening `/settings` asks for the password and then returns to that page. At narrow widths, sections stack into a single column and playback controls remain accessible.

Check the displayed channel, queue and connection state against TeamSpeak. The YouTube test is manual; an untested indicator is not a success result. Requests from the panel affect everyone listening to the bot.
