# Florowans Plugins & Events

An English, static website for Florowans Minecraft plugins and events. It uses no Netlify services or runtime dependencies.

## Hosting

Publish this folder as a separate public GitHub Pages project. Use the root of the `main` branch as the Pages source. The site uses relative paths, so it works at `https://florowan.github.io/<repository-name>/`.

## Adding a plugin

Upload the release `.jar` to GitHub Releases (or another trusted HTTPS download host). Add a record to `plugins.json`:

```json
{
  "plugins": [
    {
      "name": "Actual plugin name",
      "summary": "A short, accurate description.",
      "category": "Gameplay",
      "version": "1.0.0",
      "minecraft": "1.21.x",
      "downloadUrl": "https://github.com/OWNER/REPOSITORY/releases/download/TAG/FILE.jar",
      "releaseUrl": "https://github.com/OWNER/REPOSITORY/releases/tag/TAG"
    }
  ]
}
```

The public catalog is empty until real plugins and files are supplied. Do not publish placeholder downloads. The website only accepts HTTPS links and inserts catalog text as plain text.

## Member access (in development)

The separate `member-portal/` project prepares Discord sign-in and current server-booster verification for Cloudflare Workers. It is not deployed or linked from the public website yet. Premium purchasing, release timing, and private plugin downloads still need to be configured before early access can be offered. See `member-portal/README.md` for the setup steps.

## Checks

Run `node --check app.js` and validate `plugins.json` after updates. The site does not require `npm install`.
