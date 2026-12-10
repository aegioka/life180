# Life180

An independent web companion to Gateway Franklin’s Life180 Bible reading plan. It follows the Old Testament for 140 days, then the New Testament for 40 days. Day 21 includes Numbers 28, which the printed 2026 card skips.

## Preview locally

Run this from the project folder, then open [Life180 on port 8080](http://localhost:8080/).

```sh
python -m http.server 8080 --bind 127.0.0.1
```

Guest progress is saved per browser and site address. The localhost preview and a published site have separate guest progress. Readers can bring guest checkmarks into their Google account from the Account menu.

## Publish with GitHub Pages

The site uses static HTML, CSS, and JavaScript. Place these files in a public GitHub repository. Under **Settings → Pages**, select **Deploy from a branch** and publish from the repository root. Relative URLs support a GitHub Pages project path.

## Enable Google sign-in and sync

1. Create or select a project in the [Firebase console](https://console.firebase.google.com/). Register a Web app and copy its public web configuration object into `firebase-config.js`. Keep Admin SDK credentials and other private credentials out of the repository.
2. Under **Authentication → Sign-in method**, enable **Google** and choose the project support email.
3. Under **Authentication → Settings → Authorized domains**, add `localhost` for the preview and your `username.github.io` hostname for production. Enter the hostname without a scheme, port, or project path.
4. Create a Cloud Firestore database, then publish the rules from `firestore.rules` in its **Rules** tab. Each signed-in user can read and write only the progress document scoped to their Firebase UID.
5. Sign in on two devices pointed at the configured app and verify that checking different readings on each device preserves both changes. Checkmarks sync individually. The most recent schedule update applies across devices.

## Content sources

- [Gateway Franklin’s 2026 Life180 card](https://www.gatewayfranklin.com/s/Life180-Card-2026.pdf) supplies the reading assignments.
- [World English Bible Classic](https://worldenglish.bible/) is public domain. The 66 books in the app were extracted from eBible.org’s [USFX download](https://ebible.org/Scriptures/eng-web_usfx.zip). To refresh them, run `python scripts/import-web.py path/to/eng-web_usfx.zip`.
- [BibleProject’s official book overviews](https://bibleproject.com/downloads/) are streamed through YouTube. The in-app summaries are original.

