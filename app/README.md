# The DevDrop app

A Windows app that manages your files in Google Drive, in OneDrive and on your own DevDrop servers from one window. You can connect as many accounts and servers as you like.

## Using it

1. Unzip `DevDrop-<version>-windows.zip` somewhere you may save files, such as Documents.
2. Open `DevDrop.exe`. Windows may warn about an unknown publisher, because the app has no paid certificate yet: choose **More info**, then **Run anyway**.
3. Choose **Connect** at the top. For Google Drive or OneDrive, sign in in your browser. For your own server, paste its connection link. The [setup line](../README.md#on-a-server) prints one, and so does `sudo devdrop connect` on the server.

Everything DevDrop keeps is in the `data` folder next to `DevDrop.exe`. To move DevDrop, quit it and move the whole folder. On another computer, it asks for each token and sign-in once more.

### Files

- A click opens something. Tick one thing, and a click ticks others too. The eye shows a preview. Right-click for everything else.
- Drag files and folders in from your computer, or choose **Upload files** or **Upload a folder** under **New**. You can also drag them between folders, or onto another connection to copy them there. Drag a file out of the window to put a copy on the desktop or in a folder of Windows. Some other programs take it too.
- PowerPoint, LibreOffice, RTF and old Word and Excel files open for reading, without Office on your computer.
- PDFs, pictures, films and music open in the app. PDFs can be marked up, signed and filled in, and their pages moved, added or deleted. Text that's already in a PDF can't be rewritten, and a change makes a digital signature in it invalid.
- Ctrl+K searches everywhere, or in one connection. In **Files**, Ctrl+F searches the folder you're in and everything below it.
- The star next to a file or folder keeps it in the list on the left. **Add** in that list makes a new connection, and the menu of a connection changes or removes it.
- **Older versions** in the menu of a file shows what it was before: look at it, download it or put it back. Your own server keeps them for 30 days, Google Drive and OneDrive decide for themselves.
- The **Home** page has a block for each connection, and starts what you do most: uploading, capturing, copying text from the screen and asking for files. Below that is what you opened lately, and next to it what you starred, how much space is used and what you share now.
- On your own server, **Share** puts folders or several files behind one link, with a password and an end date. Whoever gets it sees a page with everything, can look at the files, sort them, and download all or only some of them, with their folders. The **Shared** page lists every link from all your servers: search it, filter it, see how often something was opened, change it or stop it.
- On your own server, **New** and **Ask for files** make a link where others put files and whole folders into a folder of yours. They can't see what's in it. You can choose which kinds of files fit and how large they can be, and ask for several folders, each with rules and a note of its own.
- **Domain for links** uses your own domain. For all of this, the server has to be as new as the app.
- Windows tells you when somebody uses one of your links, or when a long upload is done while you do something else. **Settings** turns that off, and starts DevDrop with Windows if you like.
- What you delete goes to the trash, on your own server for 30 days.

### Captures

- Take a picture of an area, a window or the whole screen. Crop it, draw on it and hide private parts, then **Send and copy link**. What's hidden or cropped away isn't in the file that's sent.
- **Record the screen** makes a video for up to an hour, without sound. Its first minute can become a GIF.
- **Share automatically** uploads every capture and copies its link by itself.
- **Copy text or a QR code** reads an area of the screen on this computer, for English and other languages in Latin letters.
- **Pin to the screen** keeps an area on top, and **Pick a colour** copies a colour.
- Shortcuts are off until you turn them on under **Captures**, where you can also change them.
- Captures that weren't sent stay in the `data` folder, the newest 10 of them.

### Google Drive and OneDrive

- Links only open for people who can already open the file there.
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
| Older and other documents: `.doc`, `.xls`, `.ppt`, `.pptx`, `.odt`, `.ods`, `.odp`, `.rtf` and more, up to 50 MB | Read and search them. **Edit a copy** makes a Word or Excel file of a text or a table |
| PDFs, up to 50 MB | Read, mark, sign and fill them in, and move pages |
| Pictures, films and music | Look at them and play them |

Saving only changes what you changed. The version before goes to the trash of a server, or stays an earlier version in Google Drive and OneDrive. If somebody else saved the file meanwhile, yours becomes a copy. The same happens when a change can't be combined with something else in the file, such as a new row in a workbook with charts: DevDrop says what a copy would be without, and leaves the original alone.

## How it's kept safe

- **A connection link** works once and for an hour. The app trades it, or an `AUTH_TOKEN`, for a token of this computer's own. You can take that back under **Connected computers** if you lose the computer.
- **Your Google or Microsoft password** never reaches DevDrop. You sign in in your own browser, and the answer comes back to an address on this computer that only exists meanwhile. PKCE makes that answer useless to other programs.
- **Tokens and sign-ins** are encrypted with AES-256-GCM. The key is protected by your Windows account (DPAPI), and each token is tied to the address it was saved for. The passwords of links you make are encrypted the same way, so you can copy them again. Your server only keeps them scrambled.
- **Servers** need HTTPS, except on the same computer. Redirects aren't followed, so a token never goes anywhere else.
- **The local service** only listens on `127.0.0.1`, and only answers the window, with a secret that's new at every start.
- **Documents** never leave the app: the editors are part of it, and the page can't reach anything but the local service. Older documents are read by LibreOffice, which runs inside the page and only gets its own files, not your connections.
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
