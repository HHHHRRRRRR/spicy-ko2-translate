# spicy-ko2

A [Spicetify](https://spicetify.app) extension that shows a Korean translation under [Spicy Lyrics](https://github.com/Spikerko/spicy-lyrics) lyrics. Unofficial; not affiliated with Spicy Lyrics, Spicetify or Spotify.

![Preview](preview.png)

## Features

- Three translation styles: **context** (default, reads the whole song), **free** (reads like a Korean song) and **literal** (stays close to the source).
- Engines: Google Translate (no key) and AI services with your own API key: Gemini, Claude, OpenAI-compatible (OpenAI, OpenRouter, Groq, DeepSeek, Mistral, xAI, Ollama, LM Studio, custom). Several engines and several keys per engine; when one hits its limit the next is used.
- Optional review pass, name-spelling lookup, and background/cultural context for the AI.
- Saved translations per song: browse, edit single lines, re-translate one line, export and import a backup (API keys are never exported).
- Display settings: translation size, brightness, gap between lines, blur, button visibility. Works in the sidebar and PiP lyrics too.

Keys are kept in the browser's local storage only.

## Install

Requires Spicetify and Spicy Lyrics.

```
cp spicy-ko2.js "$(spicetify path userdata)/Extensions/"
spicetify config extensions spicy-ko2.js
spicetify apply
```

Restart Spotify, then open **Spicy Lyrics translation settings** from the profile menu.

To update, replace the file and run `spicetify apply`. To remove:

```
spicetify config extensions spicy-ko2.js-
spicetify apply
```

## Usage

1. Open the settings from the profile menu and turn on an engine in the **Engines** tab. Google Translate works without a key.
2. Press the translate button in Spicy Lyrics' button row (or the floating button) to translate the current song.
3. Adjust the look in the **Display** tab and manage stored translations in the **Saved** tab.

## License

MIT
