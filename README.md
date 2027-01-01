# DevDrop

![Node.js](https://img.shields.io/badge/node-%3E%3D22-green) ![License](https://img.shields.io/badge/license-MIT-blue)

Your files in one window: Google Drive, OneDrive and servers of your own. This repository has the [Windows app](app/README.md), the server, and the [website](https://devdrop.kevinsidd.dev).

The server is optional. It keeps files in a plain folder, without a database, and gives you links to share them.

## Quick start

### On a server

You need a Linux server with Ubuntu or Debian that isn't used for a website yet. Sign in to it and paste this line:

```bash
curl -fsSL https://raw.githubusercontent.com/KevinSiddhpura/devdrop/main/install.sh | sudo bash
```

It installs everything, sets up HTTPS and prints a link. Paste that link into the [desktop app](#desktop-app) under **Your own server**, and you're connected. If your hosting provider has a firewall, allow ports 80 and 443 there.

You don't need a domain. If you have one that points to the server, add it to the end: `... | sudo bash -s -- files.example.com`. You can also [add one later](docs/server.md#your-own-domain-for-links).

### On a server that's in use

If the server runs a website already, give DevDrop a port of its own. It doesn't touch the website:

```bash
curl -fsSL https://raw.githubusercontent.com/KevinSiddhpura/devdrop/main/install.sh | sudo bash -s -- --port 8443
```

Allow that port in the firewall of your hosting provider, if it has one. On a Linux machine at home, put its address in your network in front: `... | sudo bash -s -- 192.168.1.20 --port 8443`

DevDrop then [makes its own certificate](docs/server.md#its-own-certificate). For links without a browser warning, [give it a domain](docs/server.md#your-own-domain-for-links).

### Commands on the server

These work after either of the two lines above.

| Command on the server | What it does |
|---|---|
| `sudo devdrop connect` | Prints a link for one more computer |
| `sudo devdrop connections` | Shows all connected computers, and when each was last used |
| `sudo devdrop unlink 1` | Disconnects a computer, by its number in that list or its name. Your files stay |
| `sudo devdrop update` | Installs the newest version. Your files and settings stay |
| `sudo devdrop log` | Shows what went wrong |

Files are in `/var/lib/devdrop`, and the settings and tokens in `/etc/devdrop/devdrop.env`.

### On a Pterodactyl panel

This works on Pterodactyl and Pelican. There are no settings to fill in.

**If you manage the panel:**

1. Download [egg-devdrop.json](pterodactyl/egg-devdrop.json).
2. In the admin area, open **Nests**, choose **Import Egg** and select the file.
3. Make a server with the DevDrop egg. 512 MB of memory is enough. Its disk space is what your files can use.

**If you rent a server on somebody else's panel:** choose their Node.js server, with Node.js 22 or newer. Set the Git repository to `https://github.com/KevinSiddhpura/devdrop` and the main file to `server.js`.

Then start the server. The console shows a connection link to paste into the [desktop app](#desktop-app).

| In the console | What it does |
|---|---|
| `connect` | Shows a link for one more computer |
| `connections` | Shows all connected computers, and when each was last used |
| `unlink 1` | Disconnects a computer, by its number in that list or its name. Your files stay |
| `update` | Looks for a newer version |
| `upgrade` | Installs the newest version and restarts. Your files and settings stay |
| `stop` | Stops DevDrop |

If your console doesn't know `upgrade` yet, choose **Reinstall Server** once in the server's settings on the panel. With the DevDrop egg, your files and settings stay. On somebody else's Node.js server, ask first what reinstalling deletes.

If the link has the wrong address, or you have a web server in front, see [the server guide](docs/server.md#on-a-pterodactyl-panel).

### On your own computer

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/KevinSiddhpura/devdrop.git
cd devdrop
npm install
npm run setup
npm start
```

`npm run setup` asks for your public address, then creates a `.env` file with random tokens and prints the one you sign in with. Open the address in your browser and paste the token. For the desktop app, run `npm run connect` and paste the link it prints. `npm run connections` shows the connected computers, and `npm run unlink 1` disconnects one.

To reach it from other computers in your network, give setup this computer's address with a port, such as `npm run setup -- https://192.168.1.20:3000`. DevDrop then [makes its own certificate](docs/server.md#its-own-certificate).

## Desktop app

The Windows app manages files in all your connections, opens and edits them, and captures your screen. See [app/README.md](app/README.md).

## Uploading

**In the browser:** drop files anywhere on the page, choose them, or paste a screenshot. The dashboard also lists, finds and deletes files.

**With cURL:** keep the slash at the end, and cURL adds the file name itself.

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" -T photo.png https://files.example.com/upload/
```

**With ShareX:** sign in to the dashboard, select **Get ShareX file**, and open the downloaded `devdrop.sxcu`. ShareX then asks whether to use DevDrop for uploads. The file contains a token, so do not share it.

## More

- [Running your own server](docs/server.md): settings, your own domain, certificates and Nginx
- [API](docs/api.md)

## Security

- **Anyone with a file's link can open it.** Setup makes links that can't be guessed. In the app, **Share** adds an end date or a password. With a password, nothing about the file is shown before it, and a page with its name, size and a **Download** button after it. Several files or a folder can be behind one link, and their usual links stop working meanwhile.
- **A link that asks for files only takes them.** Whoever has it can't see, open or replace what's in the folder. They check their files and names before anything is sent. A folder keeps everything in it where it was, and never mixes with one that's there already. It can take only some kinds of files, up to a size, and sort them into several folders. The server checks these rules, by the ending of the name and the real size. It can have a password and an end date too.
- **Use HTTPS**, or your token can be read on the network. Every way above sets it up, except on your own computer without an address.
- **Each computer has its own token.** A connection link works once, for one hour. If you lose a computer, open the menu next to the server in the app and remove it under **Connected computers**.
- **Give scripts `UPLOAD_TOKEN`.** A leaked copy can't list or delete files.
- **Set `TRUST_PROXY` to the real number of proxies**, or visitors can fake their address.
- Uploaded web pages and SVG images open with scripts turned off.

## Development

```bash
npm run dev   # restarts when a file changes
npm test
```
