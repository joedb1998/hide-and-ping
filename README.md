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

## Good to know

- Phones must keep the game open with the screen on. Browsers stop GPS when the phone locks. Pocket mode blacks out the screen and ignores knocks.
- Positions stay on the server. A phone is only sent what its player may see, when a ping happens. Nothing is saved to disk.
- Map tiles come from OpenStreetMap, which is fine for friends. Before a public launch, switch to a tile provider with its own plan: set `TILE_URL` in Render's environment settings, and update the map credit in `public/app.js` to match.

## Files

- `public/game.js` rules, pings and catching
- `public/app.js` screens and map
- `public/practice.js` practice bots, on your own streets when GPS is on
- `server.js` connects the phones
- `npm test` checks the rules
