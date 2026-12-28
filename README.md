# DevDrop

![Node.js](https://img.shields.io/badge/node-%3E%3D22-green) ![License](https://img.shields.io/badge/license-MIT-blue)

DevDrop is a small file upload server that you host yourself. Drop a file in the browser, take a screenshot with ShareX, or run one `curl` command, and you get a link to share. Files live in a plain folder, with no database.

- [Quick start](#quick-start)
- [Desktop app](#desktop-app)
- [Uploading](#uploading)
- [Settings](#settings)
- [API](#api)
- [Deploying](#deploying)
- [Security](#security)
- [Upgrading from version 1](#upgrading-from-version-1)

## Quick start

### On a server

You need a Linux server with Ubuntu or Debian that isn't used for a website yet. Sign in to it and paste this line:

```bash
curl -fsSL https://raw.githubusercontent.com/KevinSiddhpura/devdrop/main/install.sh | sudo bash
```

It installs everything, sets up HTTPS and prints a link. Paste that link into the [desktop app](#desktop-app) under **Your own server**, and you're connected. If your hosting provider has a firewall, allow ports 80 and 443 there.

You don't need a domain. If you have one that points to the server, add it to the end: `... | sudo bash -s -- files.example.com`

### Your own domain for links

You can also add a domain later, or a subdomain such as `files.example.com`, only for the links you share:

1. In the desktop app, open **Files**, choose the server, then **Domain for links**.
2. Where you bought the domain, add the DNS record that's shown there.
3. Choose **Check and use it**.

DevDrop gets the certificate by itself, and links you gave away before keep working. On a server with [its own certificate](#its-own-certificate), the domain works too, but browsers show a warning. Behind a web server of yours, such as Nginx, add the domain and its certificate there first.

### On a server that's in use

If the server runs a website already, give DevDrop a port of its own. It doesn't touch the website:

```bash
curl -fsSL https://raw.githubusercontent.com/KevinSiddhpura/devdrop/main/install.sh | sudo bash -s -- --port 8443
```

Allow that port in the firewall of your hosting provider, if it has one. On a Linux machine at home, put its address in your network in front: `... | sudo bash -s -- 192.168.1.20 --port 8443`

DevDrop then [makes its own certificate](#its-own-certificate). To use a domain and a normal certificate instead, set it up [behind Nginx](#behind-nginx).

### Commands on the server

These work after either of the two lines above.

| Command on the server | What it does |
|---|---|
| `sudo devdrop connect` | Prints a link for one more computer |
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
| `stop` | Stops DevDrop |

The console also says what happens on the server, such as a connected computer, a saved file or a refused sign-in. Every request is in the `logs` folder.

To update, choose **Reinstall Server** in the server's settings on the panel. With the DevDrop egg, your files and settings stay. On somebody else's Node.js server, ask first what reinstalling deletes.

- **The link has the wrong address:** DevDrop looks its public address up. In your home network, or when you want to use a domain, set **Address** on the **Startup** page, with the port: `https://192.168.1.20:2031`. On a Node.js server, put `DOMAIN=https://192.168.1.20:2031` in the `.env` file.
- **You have a web server with HTTPS in front:** set the address without a port, such as `https://files.example.com`. DevDrop then leaves HTTPS to it. Let it pass everything to the server's IP address and port, as shown under [Behind Nginx](#behind-nginx), and use a firewall so that nothing else can reach that port.

### On your own computer

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/KevinSiddhpura/devdrop.git
cd devdrop
npm install
npm run setup
npm start
```

`npm run setup` asks for your public address, then creates a `.env` file with random tokens and prints the one you sign in with. Open the address in your browser and paste the token. For the desktop app, run `npm run connect` and paste the link it prints.

To reach it from other computers in your network, give setup this computer's address with a port, such as `npm run setup -- https://192.168.1.20:3000`. DevDrop then [makes its own certificate](#its-own-certificate).

## Desktop app

There is also a Windows app that keeps all your DevDrop servers, Google Drive and OneDrive accounts in one window. You can manage the files in it, and edit text, Word and Excel files. See [app/README.md](app/README.md).

## Uploading

**In the browser:** drop files anywhere on the page, choose them, or paste a screenshot. The dashboard also lists, finds and deletes files.

**With cURL:** keep the slash at the end, and cURL adds the file name itself.

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" -T photo.png https://files.example.com/upload/
```

**With ShareX:** sign in to the dashboard, select **Get ShareX file**, and open the downloaded `devdrop.sxcu`. ShareX then asks whether to use DevDrop for uploads. The file contains a token, so do not share it.

**From code:** see [examples/usage.js](examples/usage.js).

## Settings

Settings come from `.env` or from real environment variables, which win. Restart DevDrop after a change. If a value is not valid, DevDrop says which one and does not start.

| Setting | Default | What it does |
|---|---|---|
| `AUTH_TOKEN` | required | Full access: the dashboard, uploads, listing and deleting |
| `UPLOAD_TOKEN` | none | Can only upload. Used in the ShareX file when set, and good for scripts and bots |
| `DOMAIN` | `http://localhost:PORT` | Public address, used in the links that uploads return |
| `HTTPS` | `false` | `true` makes DevDrop do HTTPS itself, with [its own certificate](#its-own-certificate). `auto` does so unless `DOMAIN` has another port than DevDrop, which means that a web server is in front |
| `RANDOM_NAMES` | `false` | Adds random characters to file names so that links cannot be guessed. Setup turns this on |
| `PORT` | `3000` | Port to listen on. `SERVER_PORT` wins over it, for Pterodactyl |
| `HOST` | `0.0.0.0` | Network address to listen on |
| `TRUST_PROXY` | `0` | Number of proxies in front of DevDrop |
| `MAX_FILE_SIZE` | `50MB` | Largest upload: `500KB`, `50MB`, `2GB`, or a number of bytes |
| `TRASH_DAYS` | `30` | How long deleted files stay in the trash. `0` deletes them for good right away |
| `UPLOAD_DIR` | `./uploads` | Where files are stored |
| `LOG_DIR` | `./logs` | Where daily request logs are written |
| `RATE_LIMIT_WINDOW` | `15m` | Period for the next two limits |
| `RATE_LIMIT_MAX` | `100` | Requests per address without a valid token, including downloads |
| `AUTH_FAIL_MAX` | `10` | Wrong tokens per address before it is blocked |
| `UPLOAD_LIMIT_WINDOW` | `15m` | Period for the upload limit |
| `UPLOAD_LIMIT_MAX` | `100` | Uploads per address |

## API

Send the token as `Authorization: Bearer YOUR_TOKEN`. Errors look like `{"error": "File not found"}`.

| Request | Token | Result |
|---|---|---|
| `GET /` | none | `{"status": "OK"}`, or the dashboard in a browser |
| `PUT /upload/:name` | either | Stores the request body as `:name` |
| `POST /upload` | either | The same, with the name in an `x-filename` header |
| `GET /files/:name` | none | The file |
| `GET /files` | `AUTH_TOKEN` | All files, newest first |
| `DELETE /files/:name` | `AUTH_TOKEN` | Moves a file to the trash. Its link stops working right away |
| `GET /storage` | `AUTH_TOKEN` | Number of files, space used and the size limit |
| `GET /config` | `AUTH_TOKEN` | The ShareX file |

`GET /files` lists the top folder only. The upload body is the raw file, not a multipart form. An upload returns:

```json
{ "url": "https://files.example.com/files/photo.png", "name": "photo.png" }
```

Always use the returned `url` or `name`. The stored name can differ from the one you sent, because DevDrop removes unsafe characters, adds `(1)` when a name is taken, and adds random characters when `RANDOM_NAMES` is on.

### Folders, moving and the trash

The desktop app uses these. They need `AUTH_TOKEN`, or the token of a connected computer. Errors also have a `code`, such as `exists`. Paths look like `photos/summer.jpg`, and an empty path is the top folder.

| Request | Result |
|---|---|
| `GET /api/items?path=` | What is in a folder |
| `GET /api/search?q=` | Everything with `q` in its name, in all folders |
| `POST /api/folders` | Makes the folder in `{"path"}` |
| `POST /api/move` | Moves or renames `{"from", "to"}`. It never overwrites |
| `GET /api/content?path=` | Downloads a file |
| `PUT /api/content?path=&conflict=` | Stores the request body. If the name is taken, `fail` refuses, `keep` picks a free name, and `replace` moves the old file to the trash. With `&version=`, it is only replaced if it is still that version |
| `PUT /api/link` | Limits who can open the file in `{"path"}`: `expires` is a time or `null`, `password` a text or `null`, and `"off": true` turns the link off. Returns the file with its `url`. What you leave out stays as it is |
| `DELETE /api/link?path=` | Takes the limits away, so that the usual link works again |
| `GET /api/address`, `PUT /api/address`, `DELETE /api/address` | What links begin with, using the domain in `{"url"}`, and using `DOMAIN` again |
| `POST /api/address/try` | Has to come before that, with the same `{"url"}`. `/.well-known/devdrop` at the domain then has to answer with the `proof` it returns |
| `DELETE /api/items?path=` | Moves a file or folder to the trash |
| `GET /api/trash` | What is in the trash |
| `POST /api/trash/:id/restore` | Puts an item back |
| `DELETE /api/trash/:id`, `DELETE /api/trash` | Deletes one item, or everything in the trash, for good |
| `POST /api/invites` | Makes a connection link. Its code works for one computer and for one hour. Needs `AUTH_TOKEN` |
| `POST /api/devices` | Gives a computer its own token, for `{"name"}`. Needs `AUTH_TOKEN`, or the code of a connection link |
| `GET /api/devices`, `DELETE /api/devices/:id` | Lists the connected computers, and disconnects one |

Trash, connected computers, the limits of links and their domain are kept in hidden folders inside `UPLOAD_DIR`, so a backup of that folder has everything.

## Deploying

### Its own certificate

A certificate that every browser knows needs port 80 or 443, or a domain. Without those, DevDrop makes its own. The connection is just as well encrypted, and the connection link tells the desktop app which certificate is the right one, so nobody can pretend to be your server.

Browsers don't know that certificate and warn about it. Everyone who opens a link to one of your files sees that warning too. If you share a lot of links, use a domain, with [the first line](#on-a-server) or [behind Nginx](#behind-nginx).

The certificate is in `.devdrop` inside `UPLOAD_DIR`. If it is deleted, DevDrop makes a new one, and every computer needs a new connection link.

### Behind Nginx

Install Node.js with [nvm](https://github.com/nvm-sh/nvm), then DevDrop:

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.42.0/install.sh | bash
source ~/.bashrc
nvm install 24

git clone https://github.com/KevinSiddhpura/devdrop.git
cd devdrop
npm ci
npm run setup -- https://files.example.com
```

In `.env`, set `HOST=127.0.0.1` so that DevDrop can only be reached through Nginx. Then keep it running with PM2:

```bash
npm install -g pm2
pm2 start server.js --name devdrop
pm2 save
pm2 startup   # prints a command to run
```

Create `/etc/nginx/sites-available/devdrop`:

```nginx
server {
    listen 80;
    server_name files.example.com;

    # At least as large as MAX_FILE_SIZE
    client_max_body_size 50M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;

        # Pass uploads straight through instead of writing them to disk twice
        proxy_request_buffering off;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
    }
}
```

Turn it on and add HTTPS:

```bash
sudo ln -s /etc/nginx/sites-available/devdrop /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d files.example.com
```

## Security

- **Anyone with a file's link can open it.** Turn on `RANDOM_NAMES` so that links cannot be guessed, and do not upload secrets.
- **A link can end or need a password.** In the desktop app, choose **Who can open the link…** on a file. It then has a new link that can't be guessed, `/s/…`, and its usual link stops working. The limits follow the file when it's moved, and come back with it from the trash. Passwords are stored only as salted scrypt hashes, and `AUTH_FAIL_MAX` also limits wrong passwords. Somebody who already opened a file may have kept a copy.
- **Use HTTPS**, or your token can be read on the network. Every way under [Quick start](#quick-start) sets it up, except on your own computer without an address.
- **Give scripts and other devices `UPLOAD_TOKEN`**, so that a leaked copy cannot list or delete files. To replace a token, change it in `.env` and restart.
- **Set `TRUST_PROXY` to the real number of proxies.** If it is too high, visitors can fake their address and avoid the limits.
- **A connection link gives full access to one computer.** It works once and for one hour. Don't send it to anyone.
- **Each computer with the desktop app has its own token.** It cannot see the other tokens or let others in. If you lose a computer, remove it in the app under **Computers**.
- Links to files in folders are public too. A folder's name is part of the link, and cannot be listed without a token.
- Uploaded web pages and SVG images open with scripts turned off, because they share an address with the dashboard.
- The dashboard keeps your token only until you close the tab.

## Upgrading from version 1

1. Install Node.js 22 or newer. Versions 18 and 20 no longer get security fixes.
2. Run `git pull && npm ci`, then restart. Existing files, links and `.env` files keep working.
3. DevDrop no longer starts without an `AUTH_TOKEN`, or with the example one. If you relied on the old default, run `npm run setup`.
4. Download the ShareX file again. The old one used a placeholder that ShareX does not support.

If you add `UPLOAD_TOKEN` or `RANDOM_NAMES=true` to an existing `.env`, they apply to new uploads only.

## Development

```bash
npm run dev   # restarts when a file changes
npm test
```
