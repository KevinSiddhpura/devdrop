# The DevDrop app

A Windows app that manages the files on your own DevDrop servers from one window. Google Drive and OneDrive come in a later version.

## Using it

1. Unzip `DevDrop-<version>-windows.zip` somewhere you may save files, such as Documents.
2. Open `DevDrop.exe`. Windows may warn about an unknown publisher, because the app has no paid certificate yet: choose **More info**, then **Run anyway**.
3. Choose **New connection**, and fill in the address of your server and `AUTH_TOKEN` from its `.env` file.

Everything DevDrop keeps is in the `data` folder next to `DevDrop.exe`. To move DevDrop, quit it and move the whole folder. On another computer, it asks for each token once more.

This first version connects to servers and shows how they are. For the files themselves, use **Open its web page**.

## How it's kept safe

- **Tokens** are encrypted with AES-256-GCM. The key is protected by your Windows account (DPAPI), and each token is tied to the address it was saved for.
- **Servers** need HTTPS, except on the same computer. Redirects aren't followed, so a token never goes anywhere else.
- **The local service** only listens on `127.0.0.1`, and only answers the window, with a secret that's new at every start.
- **Updates** need the maker's Ed25519 signature. A version that doesn't start is replaced by the one before.

A program that already runs under your own Windows account can still get at what you can get at. No app can prevent that.

## Working on it

You need Node.js 22 or newer.

```bash
cd app
npm ci
npm run ui:install && npm run ui:build
npm run desktop:install
npm start
```

| Command | What it does |
|---|---|
| `npm test` | Tests everything behind the page |
| `npm run test:screens` | Uses every page in a real browser. Set `BROWSER` to a Chromium to use that one |
| `npm run desktop:pack` | Makes the Windows app in `release/`, on Windows only |
| `npm run test:packed` | Tries out what was packed |

| Folder | What's in it |
|---|---|
| `desktop/` | The window, the icon next to the clock, and packing. Updates don't replace this part |
| `src/` | The local service: connections, tokens and updates. It has no dependencies |
| `ui/` | The page, in React. It's built into `public/` |

## Publishing a version

Once, before the first release: run `npm run key` and follow what it says. A copy made before that never updates itself.

1. Raise `version` in `package.json`, and write what's new in `src/news.json`.
2. Push a tag such as `app-v0.1.0`. GitHub tests it, packs it, signs it and publishes it.

The design and the updater come from [MongoMan](https://github.com/KevinSiddhpura/MongoMan).
