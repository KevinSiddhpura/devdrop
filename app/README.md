# The DevDrop app

A Windows app that manages your files in Google Drive, in OneDrive and on your own DevDrop servers from one window. You can connect as many accounts and servers as you like.

## Using it

1. Unzip `DevDrop-<version>-windows.zip` somewhere you may save files, such as Documents.
2. Open `DevDrop.exe`. Windows may warn about an unknown publisher, because the app has no paid certificate yet: choose **More info**, then **Run anyway**.
3. Choose **New connection**. For Google Drive or OneDrive, sign in in your browser. For your own server, paste its connection link. The [setup line](../README.md#on-a-server) prints one, and so does `sudo devdrop connect` on the server.

Everything DevDrop keeps is in the `data` folder next to `DevDrop.exe`. To move DevDrop, quit it and move the whole folder. On another computer, it asks for each token and sign-in once more.

Choose **Files** next to a connection to browse it. A click opens something. Once something is ticked, a click ticks other things too, and the eye shows a preview without leaving the list. Each folder can be shown as a grid with small pictures, a list or a compact list. You can drag files and folders in from your computer, and drag them from one folder to another, or cut and paste them with Ctrl+X and Ctrl+V. Right-click a connection, a folder or an empty place to see what else you can do. PDF files, pictures, films and music open in the app, and the arrow keys go to the next file. PDF files can also be marked up, signed and filled in, and their pages moved, added or deleted. Text that's already in a PDF can't be rewritten, and a change makes a digital signature that's in the file invalid. Files and folders can be copied from one connection to another, by dragging them onto it, with Ctrl+C and Ctrl+V, or with **Copy to…**. Ctrl+K searches every connection at once. The arrow next to a connection unfolds its folders in the list on the left, where the starred files and the ones opened last are too. **Filter** shows only one kind of file, or only what changed lately. Connections can be put in groups, and the edges of the list on the left and of the details on the right can be dragged. **Domain for links** below a server of your own makes its links begin with your domain or subdomain. It shows the record to add at your domain provider, checks that it leads to the server, and only then uses it. **Who can open the link…** on a file of your own server gives it a link that ends after a day, a week or a month, or that needs a password, or turns its link off. What you delete goes to the trash of the server, for 30 days unless its `TRASH_DAYS` says otherwise. The server has to run the version that belongs to this app, or a newer one.

### Captures

**Captures** takes a picture of an area, a window or the whole screen. Before it's sent, you can crop it, draw arrows, boxes and lines, write on it, highlight parts and hide private details. **Send and copy link** uploads it to the connection and folder you chose. With **Share automatically** turned on, every capture and recording is uploaded by itself and its link is copied. The switch is also in the menu of the icon next to the clock.

Drag over an area, or choose **Whole screen** at the top. **Record the screen** makes a video of an area or the whole screen in the same way, for up to an hour and without sound. A bar with the time and a **Stop** button lies next to it, and the shortcut stops it as well. Before it's sent, the first minute can be turned into a GIF. **Copy text or a QR code** reads the text in an area, or what a QR code there says, and copies it. Pictures you open have a button for the same. The reading happens on this computer, for English and other languages in Latin letters.

**Pin to the screen** keeps a part of the screen on top of all windows. Drag it to move it, turn the mouse wheel to change its size, and double-click or press Esc to close it. Pinned pictures are gone when DevDrop quits. **Pick a colour** shows the dots around the pointer in large and copies the colour you click, such as `#2E6FE9`.

A link can be shown as a QR code, so that a phone can open it: right-click the file, or use the button next to a capture that was sent.

- The keyboard shortcuts are off until you turn them on. They then work in every program while DevDrop is running, and each one can be changed: Ctrl+Print Screen for an area, Ctrl+Alt+Print Screen for a window, Ctrl+Shift+Print Screen for the whole screen, Shift+Print Screen to record, Ctrl+Alt+T to copy text, and Ctrl+Alt+V to upload a copied picture or text. Pinning and picking a colour have none until you choose one.
- What's hidden or cropped away isn't in the file that's sent.
- On your own server, anybody with the link can open a capture, and its name can't be guessed. **When their links end** makes the links of new captures stop after a day, a week or a month. Links to Google Drive and OneDrive only open for people who can already open the file there.
- Captures that aren't sent yet stay in the `data` folder, the newest 10 of them. The list of the last 100 that were sent is kept there too.

### Google Drive and OneDrive

- Google Docs, Sheets and Slides are shown for reading. **Edit in Google Drive** opens them in your browser. Right-click one to download it as an Office file.
- Saving or replacing a file makes a new version of it, and the service keeps the one before for a while.
- Files you delete go to the trash of the service. Microsoft doesn't let apps look into OneDrive's recycle bin, so DevDrop links to it on the web.
- When two things in a Google Drive folder have the same name, DevDrop shows the second one as `name (2)`. Its real name stays as it is.
- Only your own drive is shown for now, not **Shared with me** or shared drives.

### Editing

| Files | What you can do |
|---|---|
| Text, code and Markdown, up to 5 MB | Edit and save. Markdown shows the result next to it |
| Word: `.docx`, `.docm`, `.dotx`, up to 25 MB | Edit and save |
| Excel: `.xlsx`, `.xlsm`, `.xltx`, up to 25 MB | Edit and save. Charts, pictures and comments aren't shown, but stay in the file |
| Pictures | Look at them |

Saving only changes what you changed. The version before goes to the trash of a server, or stays an earlier version in Google Drive and OneDrive. If somebody else saved the file meanwhile, yours becomes a copy. The same happens when a change can't be combined with something else in the file, such as a new row in a workbook with charts: DevDrop says what a copy would be without, and leaves the original alone.

## How it's kept safe

- **A connection link** works once and for an hour. The app trades it, or an `AUTH_TOKEN`, for a token of this computer's own. You can take that back under **Computers** if you lose the computer.
- **Your Google or Microsoft password** never reaches DevDrop. You sign in in your own browser, and the answer comes back to an address on this computer that only exists meanwhile. PKCE makes that answer useless to other programs.
- **Tokens and sign-ins** are encrypted with AES-256-GCM. The key is protected by your Windows account (DPAPI), and each token is tied to the address it was saved for.
- **Servers** need HTTPS, except on the same computer. Redirects aren't followed, so a token never goes anywhere else.
- **The local service** only listens on `127.0.0.1`, and only answers the window, with a secret that's new at every start.
- **Documents** never leave the app: the editors are part of it, and the page can't reach anything but the local service.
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
| `npm run clients` | Fills in how DevDrop is registered with Google and Microsoft. See [the guide](docs/register.md) |
| `npm run desktop:pack` | Makes the Windows app in `release/`, on Windows only |
| `npm run test:packed` | Tries out what was packed |

| Folder | What's in it |
|---|---|
| `desktop/` | The window, the icon next to the clock, and packing. Updates don't replace this part |
| `src/` | The local service: connections, tokens, files and updates. It has no dependencies |
| `ui/` | The page, in React. It's built into `public/`. `lib/document.js` and `lib/workbook.js` put changes into Word and Excel files |

## Publishing a version

Once, before the first release: run `npm run key` and follow what it says. A copy made before that never updates itself.

1. Raise `version` in `package.json`, and write what's new in `src/news.json`.
2. Push a tag such as `app-v0.1.0`. GitHub tests it, packs it, signs it and publishes it.

The design and the updater come from [MongoMan](https://github.com/KevinSiddhpura/MongoMan).
