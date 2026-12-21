# Together

A small, offline-friendly app for two: question games for getting to know each other, built for a single phone passed back and forth.

- Plain HTML, CSS and JavaScript. No build step.
- Large text, high contrast, dark by default, big buttons, VoiceOver-friendly.
- The question content is **not** in this repo. It's fetched from a private repo with a GitHub token saved on the phone, then cached for offline use.

## Local testing

`content.local.json` (gitignored) should point at the private content file, e.g.
`ln -s ../together-content/content.json content.local.json`, then run `python3 -m http.server` and open http://localhost:8000.

## Adding exercises

Add data to the private content repo. Each exercise has a `type`; `RENDERERS` in `app.js` maps types to screens (`deck`, `game20` today).
