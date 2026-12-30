# YazhiChat

YazhiChat is a TypeScript pnpm workspace based on the architecture in
[`yazhichat_detailed_system_specification.txt`](./yazhichat_detailed_system_specification.txt).

## Stack

- `apps/web`: React, Vite, TypeScript, Socket.IO client
- `apps/api`: Node.js, Express, Socket.IO, Mongoose, Zod
- MongoDB: durable accounts and private data when configured
- Cloudflare R2: production object storage for chat uploads; local development uses disk
- Public chat history, presence and typing state: in-memory state in the single API process

Private messages use Socket.IO delivery first when the recipient has an authenticated live
connection. The API emits `pm:receive` and confirms `pm:sent` before a bounded in-memory worker
writes the message to MongoDB in batches of 25 (150 ms flush interval, 2,000 item capacity).
The recipient acknowledges receipt with `pm:delivered`; this receipt is idempotent across devices.
If no recipient connection is active, the API persists the message before confirming it. On the
first authenticated reconnect, undelivered persisted messages are emitted in creation order.
Online history writes are best effort across process restarts; a full queue is logged and the
message remains delivered even when its history write is dropped. Read receipts are emitted before
their database updates complete. Message expiry is controlled by `CHAT_HISTORY_RETENTION_DAYS`
(default 7) and `CHAT_UNREAD_MAX_RETENTION_DAYS` (default 30).

Public and private chat uploads support JPEG, PNG, GIF, WebP, or AVIF images up to 5 MB,
audio up to 2 minutes, and MP4, MOV, or WebM video up to 7.5 MB. Lounge video attachments
expire 2 hours after posting; private video follows private message retention. Audio is checked
by the API and has a 128 MB transport safety ceiling. Public messages allow up to four uploaded
media files. Community posts allow one image up to 2 MB. Profile pictures are limited to
2 MB, profile music and backgrounds to 3 MB. Staff application recordings must be under 5 MB
and at most 2 minutes and are retained for at least 30 days. The API validates file
signatures and stores binaries outside MongoDB. Global playback continues when navigating between
the lounge, private messages, and other pages.
Underage blocks use a signed HttpOnly device cookie instead of a client-provided identifier.
Clearing browser cookies can reset that device identity; this is not formal age verification.
The YouTube playlist lets each account save up to 50 videos by pasting a YouTube URL; titles and
thumbnails are filled from YouTube metadata, and the optional search is available from the playlist.
Video metadata and search results are cached in MongoDB so users share one video record and repeated
searches reuse saved results. Set `YOUTUBE_KEY` in the API environment to enable searches. The key
stays server-side. `YOUTUBE_API_KEY` remains supported as a legacy fallback.
The GIF picker calls GIPHY directly from the browser. Set separate web keys for the public and
private chat sections using `VITE_GIPHY_PUBLIC_CHAT_API_KEY` and
`VITE_GIPHY_PRIVATE_CHAT_API_KEY` in `apps/web/.env`. Vite exposes these keys in browser code, as
required for direct GIPHY API requests, so treat them as public. The integration uses GIPHY's
attribution mark, stores selected GIF IDs rather than media URLs, and does not proxy or cache
GIPHY responses or media.
The sticker picker also supports GIPHY search and trending alongside the existing local sticker
packs. Configure separate section keys using `VITE_GIPHY_PUBLIC_STICKER_API_KEY` and
`VITE_GIPHY_PRIVATE_STICKER_API_KEY`. GIPHY beta keys are limited to 100 API calls per hour;
production access requires GIPHY review and may involve pricing. Sticker requests are made directly
from the browser, and selected stickers store only their GIPHY ID and creator attribution. The
Powered by GIPHY mark is shown in the sticker search field; sent sticker messages display only
the sticker. Sticker shortcodes are inserted at the composer cursor and replaced by stickers when
sent. Nocturne codes are fixed per sticker, GIPHY codes are unique within the draft, and each
message allows up to 10 stickers.

The collapsed navigation contains Main Lounge, Private Chats, the minimized-chat avatar, and Staff
controls. Its arrow opens an evenly spaced overlay with Leaderboard, Rewards, Friends Wall, News
Broadcast, and Rooms and Games placeholders. The avatar reopens the latest minimized conversation;
Private Chats opens the full conversation list. Active members can post to the shared wall; only
Owner, Admin, and Moderator accounts can publish news. Unread feed posts are tracked per account
and indicated on the navigation arrow.

## Requirements

- Node.js 22 or newer
- pnpm 10 or newer
- MongoDB 7 or newer (local or hosted)

## Local development

1. Install dependencies from the workspace root:

   ```sh
   pnpm install
   ```

2. Copy `apps/api/.env.example` to `apps/api/.env` and set `MONGODB_URI`.
3. Copy `apps/web/.env.example` to `apps/web/.env` if the API is not at its default local URL.
4. Ensure the MongoDB instance configured by `MONGODB_URI` is running, then run:

   ```sh
   pnpm dev
   ```

The web app is served at `http://localhost:5173`; the API listens on
`http://localhost:4000`. Vite proxies `/api` and `/socket.io` to the API in development.
The Vite server also listens on LAN interfaces so another device on the same Wi-Fi can use
`http://<machine-ip>:5173`. Allow access on private networks only if Windows Firewall prompts.

## Checks

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

## Deployment notes

Deploy `apps/web` as a static Vite site (for example, Cloudflare Pages) and deploy `apps/api` to a
Node.js host that supports long-lived WebSocket connections. Set `CLIENT_ORIGIN` to the primary
deployed web origin and `ADDITIONAL_CLIENT_ORIGINS` to a comma-separated list of other exact
origins when needed. Set `MONGODB_URI` to the database connection string and
`VITE_API_BASE_URL` to the API origin when building the web app. Configure `TRUST_PROXY_HOPS` only
to match the trusted proxy chain provided by the selected host. For production media uploads,
configure `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, and
`R2_PUBLIC_BASE_URL` to use Cloudflare R2. Local development uses `apps/api/uploads/` instead.
Set `SESSION_SECRET` to a unique random value of at least 32 characters; production startup fails
when it is missing or uses the development fallback. Generate one with
`node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`.
Set `YOUTUBE_KEY` to enable video search in the chat composer. `YOUTUBE_API_KEY` remains supported
as a legacy fallback.

The initial architecture is single-instance: the in-memory public buffer and presence are local to
one API process. Add a Socket.IO adapter and shared state only if horizontal scaling becomes
necessary. Free-tier limits and WebSocket support must be checked against the selected providers.

## Future Implementation: Capacitor Android Wrapper

Standard web browsers strictly sandbox websites and prevent automatic access to a user's device
gallery (`DCIM`, `Downloads`, recent photos/videos). To get the full native WhatsApp-style media
experience while keeping the existing web codebase and backend intact, YazhiChat can be wrapped as
a native Android app using **Capacitor**.

### Why Capacitor (and Other Advantages)

- **No rewrite required**: Packages the existing `apps/web` Vite build (`dist/`) inside a native
  Android WebView shell while keeping `apps/api`, Socket.IO, MongoDB, and Cloudflare R2 unchanged.
- **Native device gallery & Recents slider**: Requests Android `READ_MEDIA_IMAGES` and
  `READ_MEDIA_VIDEO` permissions and queries Android's `MediaStore` directly to populate the
  `WhatsAppMediaPicker` horizontal quick-pick slider and expandable **Recents** grid with real
  device media sorted newest first.
- **Native camera, microphone, and torch**: Better reliability for photo capture, hold-to-record
  video, voice messages, and flashlight/torch controls than browser `getUserMedia`.
- **Native push notifications (FCM)**: Enables background message, mention, friend request, and
  private chat notifications even when the app is closed.
- **Better mobile UX**: Hardware back-button handling for sheets/modals/threads, native status bar
  and navigation bar colors synced with Light/Dark theme, haptic feedback on reactions and voice
  recording, and smoother keyboard resizing.
- **App distribution**: Produces installable `.apk` builds for direct sharing or `.aab` bundles for
  Google Play.
- **Web app stays intact**: Desktop and mobile browser users continue using the exact same hosted
  website with the standard OS file/camera picker fallback.

### Implementation Overview (When Ready)

1. Install Capacitor packages in `apps/web`:
   ```sh
   pnpm --filter @yazhichat/web add @capacitor/core
   pnpm --filter @yazhichat/web add -D @capacitor/cli @capacitor/android
   ```
2. Initialize Capacitor pointing `webDir` to `dist` (`apps/web/capacitor.config.ts`) and add the
   Android platform (`npx cap add android`).
3. Add a small Android plugin (or community `MediaStore` plugin) to query recent images/videos and
   request `READ_MEDIA_IMAGES` / `READ_MEDIA_VIDEO` permissions (and `READ_EXTERNAL_STORAGE` for
   older Android versions).
4. Update `apps/web/src/components/WhatsAppMediaPicker.tsx` to load device `MediaStore` items when
   `Capacitor.isNativePlatform()` is `true`, while keeping the existing browser picker fallback on
   web.
5. Configure `VITE_API_BASE_URL` to point to the live HTTPS API server, and add Capacitor's WebView
   origin (`https://localhost` / `capacitor://localhost`) to `ADDITIONAL_CLIENT_ORIGINS` in
   `apps/api/.env`.
6. Build and open in Android Studio (`pnpm --filter @yazhichat/web build && npx cap sync android &&
   npx cap open android`).

### Requirements & Tradeoffs

- Requires **Android Studio / Android SDK** to compile `.apk` / `.aab` releases.
- Native UI bundle updates require rebuilding and republishing the app (unless using live server
  loading or an OTA update solution).
