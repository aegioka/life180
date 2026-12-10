# Life180

An independent web companion to Gateway Franklin’s Life180 Bible reading plan. It follows the Old Testament for 140 days, then the New Testament for 40 days. Day 21 includes Numbers 28, which the printed 2026 card skips.

## NIV text and audio

The GitHub Pages app uses a Cloudflare Worker to connect to API.Bible. It defaults to WEB on the public site until the Worker URL is set in `scripture-config.js`. Once set, the reader uses NIV 2011 and the audio player streams the Anglicised NIV read by David Suchet. The Worker serves only chapters in the reading plan. API.Bible supplies the per-chapter attribution and usage reporting tokens.

### Publish the Worker

From the repository root, run these commands with Node.js and npm available.

```sh
npx wrangler login
npx wrangler deploy --config scripture-proxy/wrangler.toml
npx wrangler secret put API_BIBLE_KEY --config scripture-proxy/wrangler.toml
```

Enter your API.Bible key at the secret prompt. Paste the Worker’s public `https://…workers.dev` URL into `deployedProxy` in `scripture-config.js`. Commit and push that file to deploy NIV on GitHub Pages. The public JavaScript contains only the Worker URL.

The Worker allows requests from `https://aegioka.github.io` and the localhost preview on port 8080. When the church’s address is ready, add its origin to `ALLOWED_ORIGINS` in `scripture-proxy/wrangler.toml` and redeploy the Worker. Add the hostname to Firebase Authentication’s authorized domains if Google sign-in will be available there.

### Preview the NIV reader locally

Start the static site on port 8080 and run the Worker separately. The local site uses the Worker on port 8787 when `deployedProxy` is empty.

```sh
python -m http.server 8080 --bind 127.0.0.1
npx wrangler dev --config scripture-proxy/wrangler.toml --port 8787
```

For local development, put `API_BIBLE_KEY` in the ignored `scripture-proxy/.dev.vars` file. Use a [Worker secret](https://developers.cloudflare.com/workers/configuration/secrets/) for production. The Worker’s text cache expires after seven days. Audio is requested on demand.
