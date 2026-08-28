# CalmWeb

A Firefox extension that makes the web less overwhelming. CalmWeb reduces motion, pauses autoplay, freezes busy GIFs, dims harsh colour and flashing brightness, and keeps loud media in check — all with adjustable safety controls and per-site overrides.

Built as a Manifest V3 (MV3) extension for Firefox 109+.

## Features

- **Stop animations** — pauses CSS animations, transitions and scroll-behaviour for calmer pages.
- **Pause autoplay** — stops `<video>` / `<audio>` that would start on their own.
- **Freeze GIFs** — keeps animated images from looping.
- **Desaturation** — dial down colour intensity from 0–100%.
- **Theme mode** — light, dark or follow system with an optional inverted, muted appearance.
- **Audio limiter** — caps media volume to a chosen maximum (5–100%).
- **Flash dimming** — rate-limits rapid flashing and lowers flashing brightness to reduce flicker.
- **Page dimming** — lower overall page brightness (10–100%).
- **Per-site overrides** — enable or disable CalmWeb on a site-by-site basis, with a global master switch.

## Permissions & privacy

- `storage` — to remember your settings.
- `activeTab` — to operate on the tab you are looking at.
- **No data collection.** The extension collects nothing and sends nothing anywhere. (Manifest declares `data_collection_permissions: none`.)

## Install

The extension ships as a signed `.xpi`. Install it from the releases page or directly in Firefox via *about:addons → gear menu → Install Add-on From File*.

> The `.xpi` build artifact is excluded from this repository; only the source lives here.

## Development

```
# load unpacked / about:debugging, or:
web-ext run
```

| File | Purpose |
| --- | --- |
| `manifest.json` | MV3 manifest, content scripts and permissions |
| `background.js` | Extension background logic |
| `rules.js` | Default settings, validation, per-site overrides, override CSS builder |
| `content.js` | Motion / media / flash / dimming runtime rules |
| `page-audio.js` | Early (`MAIN` world) audio limiter hook |
| `popup.*` | Popup UI and controls |
| `welcome.*` | First-run welcome screen |
| `icons/` | Extension icons |

## License

Source available under this repository. Reuse the code freely; branding (name, icons) as-is.
