# spicy-ko2

A [Spicetify](https://spicetify.app) extension that shows a translation under each line of [Spicy Lyrics](https://github.com/Spikerko/spicy-lyrics). It translates into Korean, English, Japanese, Spanish and Brazilian Portuguese.

Unofficial; not affiliated with Spicy Lyrics, Spicetify or Spotify.

![Japanese lyrics with a Korean translation under each line, and the settings panel](preview.png)

## Get started

1. **Install** spicy-ko2 from Spicetify Marketplace, or [by hand](https://github.com/HHHHRRRRRR/spicy-ko2-translate#install). You need [Spicy Lyrics](https://github.com/Spikerko/spicy-lyrics) too.
2. Open **spicy-ko2 settings** from the Spotify profile menu.
3. Open **Engines** and turn one on. Google Translate needs no key. Every engine is off at first, and nothing is translated until you do this.
4. Choose your **Translation language**.
5. Play a song, open Spicy Lyrics and press the translate button (文A).

**Tips**

- Shift + click the translate button to open the settings.
- Turn on **Keep translating the next songs** to translate every song without pressing the button.
- If a translation reads oddly, press **Retranslate**, try another style, or edit the line yourself.

## Features

- **Three translation styles for AI engines:** Context (default, reads the whole song), Free (reads like a song written in your language) and Literal (stays close to the original).
- **Your choice of engine:**
  - Google Translate, no key needed
  - AI with your own API key: Gemini, Claude, or any OpenAI-compatible service (OpenAI, OpenRouter, Groq, DeepSeek, Mistral, xAI, Ollama, LM Studio and others)
  - DeepL with your own API key, through a relay server (see Privacy below)
- **Fallback:** add several engines and several keys per engine. When one fails or reaches its limit, the next one takes over.
- **Saved translations:** a translated song is not requested again. You can edit a line, retranslate a single line, and export or import your lyrics.
- **Optional review:** a second AI pass that fixes awkward lines.
- **Display settings:** text size, brightness, line spacing and blur.
- **Interface** in Korean, English, Japanese, Spanish and Brazilian Portuguese.

## Install

You need [Spicetify](https://spicetify.app/docs/getting-started) and [Spicy Lyrics](https://github.com/Spikerko/spicy-lyrics) first.

### Marketplace

1. Open [Spicetify Marketplace](https://github.com/spicetify/marketplace) in Spotify and go to **Extensions**.
2. Search for **spicy-ko2** and install it. If it isn't listed, sort by **Newest** or scroll down: the search only covers what has been loaded.

New versions arrive on their own when you restart Spotify; this can take a while after a release. To remove it, press **Remove** in Marketplace.

Use only one way to install. If you installed the file by hand before, remove it first (see below).

### Manual

Download `spicy-ko2.js` from [the repository](https://github.com/HHHHRRRRRR/spicy-ko2-translate), then run the commands in the folder you saved it to.

**Windows (PowerShell)**

```powershell
Copy-Item spicy-ko2.js "$(spicetify path userdata)\Extensions\"
spicetify config extensions spicy-ko2.js
spicetify apply
```

**macOS / Linux**

```bash
cp spicy-ko2.js "$(spicetify path userdata)/Extensions/"
spicetify config extensions spicy-ko2.js
spicetify apply
```

To update, replace the file and run `spicetify apply` again. To remove a manual install:

```bash
spicetify config extensions spicy-ko2.js-
spicetify apply
```

## Privacy

This extension has no server of its own and collects no usage data. Lyrics go only to the engines you turn on.

| Sent to | What is sent |
|---|---|
| Google Translate | Lyric lines |
| AI service you set up | Lyric lines, song title, and artist and producer names |
| DeepL | Lyric lines and your DeepL key, through a relay server |
| Wikidata | Artist and producer names, to find their Korean spelling. Only when translating into Korean; you can turn it off under **Translation quality** |

- API keys are stored on your computer, in Spotify's local storage, without encryption. They are sent only to the service they belong to (the DeepL key also passes through the relay), and are never included in exported files.
- DeepL can't be called from Spotify directly, so requests go through the public Spicetify relay (`cors-proxy.spicetify.app`), which someone else runs, or through a relay you set yourself. DeepL stays off until you agree to this in the settings.

## Good to know

- AI services may charge you for use. Check the pricing and limits of the service you choose.
- Google Translate uses a free web address, not the official API, so it may stop working at any time.
- Translation quality depends on the model you choose.
- Spicy Lyrics updates can affect how translations are shown. The automated tests use the styles and code of Spicy Lyrics 6.6.10.

## Contributors

- [HHHHRRRRRR](https://github.com/HHHHRRRRRR)
- [Claude](https://claude.com) (AI, by Anthropic)

## License

[MIT](https://github.com/HHHHRRRRRR/spicy-ko2-translate/blob/main/LICENSE)
