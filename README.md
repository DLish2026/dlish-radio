# D-Lish Radio

Source of **https://dlishradio.com**, the official D-Lish fan page: every D-Lish track, played through SoundCloud's official embedded player.

- `site/` is generated automatically from the D-Lish release list after each nightly batch. Don't edit it by hand.
- Images are stored as base64 text (`*.b64`); the `Publish D-Lish Radio` workflow decodes them and publishes the result to the `gh-pages` branch, which GitHub Pages serves.
- No secrets live in this repo. The workflow uses only GitHub's built-in short-lived token.

Music © D-Lish. Listen and follow on [SoundCloud](https://soundcloud.com/space5-850693145).
