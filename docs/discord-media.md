# Discord photo archive

Managers and admins see it at **Manage > Discord photos** (`#media`). It copies photos, videos and sound files from Discord into the Shared Drive so they are not lost, and lists every file. Decided 2026-12-31: every channel the bot can see, managers only.

## Using it

1. Open **Discord photos** and choose **Start copying**. This also makes the folder, the two tabs and the trigger, so no Repair is needed.
2. It works in the background for 4 minutes every 30 minutes, oldest messages first. A busy server can take days.
3. Once caught up, it looks for new files shortly after midnight each night. **Look for new files** does it sooner.
4. **Pause** stops it within a few files. **Resume** carries on from the same place.

To download photos as a zip, open the folder in Drive, right-click a season or channel folder and choose Download.

## Where things go

- **Files:** Shared Drive > `Discord media` > `2027 season` > channel. Thread photos go in their channel's folder. Names are date, Chicago time, who posted it, 4 digits, then the original name.
- **Index:** `DiscordMedia` tab, one row per file: who, when, channel, thread, message text (first 500 characters), link to the file and to the message, and status.
- **Progress:** `MediaChannels` tab, one row per channel or thread, with the last message read.

Status of a file: `saved`, `too_large` (over 45 MB; Apps Script cannot download more than 50 MB), `missing` (gone from Discord) or `failed` (would not download after 3 runs). The page lists the ones not saved with a link to the message so someone can save them by hand.

## What it does not copy

- Channels the bot cannot open. They show as "Bot cannot open"; give the bot View Channel and Read Message History there and they are picked up the next night.
- Private threads that are closed, direct messages (no bot can read them), anything deleted before it was copied, bot posts, and other files such as PDFs and CAD.

## Privacy

- Most photos show students. The folder is for managers: do not share it or move it. It is storage, not a list of photos cleared for posting, so check the media release first.
- **Removing a photo:** deleting it in Discord does not delete the copy. Find it on the `DiscordMedia` tab, delete the file in Drive, and clear its `message_text` if needed. Keep the row; the file is not copied again.
- Families should be told that shared photos are archived.

## When it stops

- After an error it tries again on the next two runs. Then it skips one file that will not download, or, if the trouble is wider, pauses itself, shows the reason on the page and emails the admins once. Fix the cause and choose **Resume**.
- "A file would not download from Discord (answer 403)" on the first files means Discord blocks downloads from Google's servers, as it does for other calls (`docs/discord-relay.md`). The relay would have to be extended to pass files through.

## Code

- `src/server/media.js`: `discordMedia` (trigger), `api_media`, `api_mediaStart`, `api_mediaPause`. State is in the Script Property `MEDIA_STATE` (not a secret).
- `src/domain/mediaRules.js`: which files count, names, which channels to read, what to do after an error. Tests in `test/media.test.js`.
- `src/client/view-media.html`: the page.
