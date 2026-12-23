# Hide and Ping

Real-life hide and seek on a live map. Everyone plays from a link in their phone's browser.

## Put it online

1. Unzip this folder.
2. On https://github.com make a new repository, choose "uploading an existing file", and drag in everything from inside the folder, including the `public` folder.
3. On https://render.com sign in with GitHub, choose New, then Blueprint, and pick that repository. `render.yaml` holds the settings.
4. Render gives you a permanent https link. Open it and use Invite in the lobby to show a QR code or send the link.

On Render's free plan the game sleeps after 15 minutes with nobody on it, and the next visit takes about a minute to wake it. Paid plans don't sleep.
Lobbies are kept in memory, so a restart ends any game in progress. Run one instance only.

## Look at it on your own computer

Install Node.js, then run `npm install` and `npm start` in this folder and open http://localhost:3000.
Phones can't use that address, because browsers only allow GPS on https links.

## Phone apps

- `android/` and `ios/` are small native apps that show the live game, so website updates reach them without a new download. They keep GPS going while the phone is locked.
- GitHub builds and tests them on virtual phones when their code changes. Results go to the `android-build` and `ios-build` branches.
- The Android download is `public/hide-and-ping.apk`, shared from `/download.html`. New versions must be signed with the same private key, which is not in this project.
- The iPhone app needs a paid Apple Developer account before it can be installed on real phones. Until then iPhone players use the website.

## Good to know

- In a browser, phones must keep the game open with the screen on, because browsers stop GPS when the phone locks. The Android app doesn't have this limit. Pocket mode blacks out the screen and ignores knocks.
- Positions stay on the server. A phone is only sent what its player may see, when a ping happens. Nothing is saved to disk.
- The map comes from OpenFreeMap, which is free with no usage limits. If it can't load, the game falls back to OpenStreetMap picture tiles. To use another provider's picture tiles, set `TILE_URL` in Render's environment settings.

## Files

- `public/game.js` rules, pings and catching
- `public/app.js` screens and map
- `public/practice.js` practice bots, on your own streets when GPS is on
- `server.js` connects the phones
- `npm test` checks the rules
