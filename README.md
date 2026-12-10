# Life180

An independent web companion to Gateway Franklin’s Life180 Bible reading plan. It follows the Old Testament for 140 days, then the New Testament for 40 days. Day 21 includes Numbers 28, which the printed 2026 card skips.

## NIV text and audio

Life180 can serve the NIV reader and David Suchet’s Anglicised NIV audio from a single Node server. It makes the licensed API.Bible requests at runtime, with the API key held by the server. The text cache expires after seven days. Audio is requested when a reader chooses a chapter.

### Run Life180 with NIV

Use Node.js 22 or later. Create a local `scripture-proxy/.env` file with `API_BIBLE_KEY` set to your API.Bible key. Git ignores this file. Run:

```sh
node --env-file=scripture-proxy/.env scripture-proxy/server.mjs
```

Open `http://localhost:8080/`. The server hosts both the web app and its Scripture routes. For localhost Google sign-in, add `localhost` to Firebase Authentication’s authorized domains.

### Deploy to a church host with Node support

Set `API_BIBLE_KEY` as a server environment variable, run `node scripture-proxy/server.mjs`, and point the church domain at that server through the host’s HTTPS service. Set `HOST=0.0.0.0` if the host requires an external bind. Set `PORT` if your host supplies a port. Add the church’s hostname to Firebase Authentication’s authorized domains for Google sign-in.

If GitHub Pages continues hosting the frontend, deploy the Node server on an HTTPS host and set `scriptureProxyUrl` in `scripture-config.js` to its public Scripture URL, such as `https://example.com/scripture`. Set `ALLOWED_ORIGINS` on the server to include the frontend’s origin. GitHub Pages uses WEB until it has a Scripture endpoint.


### Deploy NIV through Firebase

The Firebase Function is configured for Node.js 22 and uses the same Scripture service as the standalone Node server. With access to `life180-d8961` on the Blaze plan, run the following from the repo root:

```sh
npm ci
firebase functions:secrets:set API_BIBLE_KEY --project life180-d8961
firebase deploy --only functions:life180-scripture --project life180-d8961
```

Enter the API key in the Firebase secret prompt. This deployment updates only the Scripture function. After verifying the function, set `scriptureProxyUrl` in `scripture-config.js` to its reported HTTPS URL and publish that change to GitHub Pages. To allow a church website to use the function later, add its origin to the comma-separated `SCRIPTURE_ALLOWED_ORIGINS` function parameter.
