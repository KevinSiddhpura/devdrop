# DevDrop

![Node.js](https://img.shields.io/badge/node-%3E%3D22-green) ![License](https://img.shields.io/badge/license-MIT-blue)

DevDrop is a small file upload server that you host yourself. Drop a file in the browser, take a screenshot with ShareX, or run one `curl` command, and you get a link to share. Files live in a plain folder, with no database. You can also connect your own Google Drive and OneDrive accounts and manage their files from the same page.

- [Quick start](#quick-start)
- [Uploading](#uploading)
- [Google Drive and OneDrive](#google-drive-and-onedrive)
- [Settings](#settings)
- [API](#api)
- [Deploying](#deploying)
- [Security](#security)
- [Upgrading from version 1](#upgrading-from-version-1)

## Quick start

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/KevinSiddhpura/devdrop.git
cd devdrop
npm install
npm run setup
npm start
```

`npm run setup` asks for your public address, then creates a `.env` file with random tokens and prints the one you sign in with. Open the address in your browser and paste the token.

## Uploading

**In the browser:** drop files anywhere on the page, choose them, or paste a screenshot. The dashboard also lists, finds and deletes files.

**With cURL:** keep the slash at the end, and cURL adds the file name itself.

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" -T photo.png https://files.example.com/upload/
```

**With ShareX:** sign in to the dashboard, select **Get ShareX file**, and open the downloaded `devdrop.sxcu`. ShareX then asks whether to use DevDrop for uploads. The file contains a token, so do not share it.

**From code:** see [examples/usage.js](examples/usage.js).

## Google Drive and OneDrive

Connect as many accounts of each as you like. For every account you can browse, search, upload, download, replace, rename, move and delete files, and create folders. Deleted items go to that drive's own bin. Google documents download as Office files.

You register DevDrop once with each service that you want to use. The redirect address is your `DOMAIN` followed by the path below, and the dashboard shows it under **Connect a drive**. Both services accept `http://localhost`, and need HTTPS for any other address.

**Google Drive**

1. In the [Google Cloud console](https://console.cloud.google.com), create a project and enable the **Google Drive API**.
2. Set up the OAuth consent screen with the **External** user type, and add the scope `https://www.googleapis.com/auth/drive`.
3. Create an OAuth client ID of type **Web application** with the redirect address `https://files.example.com/cloud/callback/google`.
4. Put its values in `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

While the app's status is **Testing**, only the test users you list can connect, and Google ends each connection after seven days. Choose **Publish app** to avoid that. Until Google verifies the app, people see an "unverified app" warning, and at most 100 can connect.

**OneDrive**

1. In the [Microsoft Entra admin center](https://entra.microsoft.com), register an app for **accounts in any organizational directory and personal Microsoft accounts**.
2. Add a **Web** redirect address: `https://files.example.com/cloud/callback/onedrive`.
3. Under **API permissions**, add the delegated Microsoft Graph permissions `User.Read`, `Files.ReadWrite` and `offline_access`.
4. Create a client secret, then put the values in `.env` as `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET`. The secret expires, so note the date.

If your `.env` has no `CLOUD_ENCRYPTION_KEY`, add one from `openssl rand -hex 32`. Then restart DevDrop.

## Settings

Settings come from `.env` or from real environment variables, which win. Restart DevDrop after a change. If a value is not valid, DevDrop says which one and does not start.

| Setting | Default | What it does |
|---|---|---|
| `AUTH_TOKEN` | required | Full access: the dashboard, uploads, listing and deleting |
| `UPLOAD_TOKEN` | none | Can only upload. Used in the ShareX file when set, and good for scripts and bots |
| `DOMAIN` | `http://localhost:PORT` | Public address, used in the links that uploads return |
| `RANDOM_NAMES` | `false` | Adds random characters to file names so that links cannot be guessed. Setup turns this on |
| `PORT` | `3000` | Port to listen on. `SERVER_PORT` wins over it, for Pterodactyl |
| `HOST` | `0.0.0.0` | Network address to listen on |
| `TRUST_PROXY` | `0` | Number of proxies in front of DevDrop |
| `MAX_FILE_SIZE` | `50MB` | Largest upload: `500KB`, `50MB`, `2GB`, or a number of bytes |
| `UPLOAD_DIR` | `./uploads` | Where files are stored |
| `LOG_DIR` | `./logs` | Where daily request logs are written |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | none | Turn on Google Drive |
| `GOOGLE_DRIVE_ACCESS` | `full` | `app-files` limits DevDrop to files it made itself, using the `drive.file` scope |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | none | Turn on OneDrive |
| `MICROSOFT_TENANT` | `common` | Who can connect: `common`, `consumers`, `organizations` or a tenant ID |
| `CLOUD_ENCRYPTION_KEY` | none | Encrypts saved cloud sign-ins. Needed for either service. If it changes, connect the accounts again |
| `DATA_DIR` | `./data` | Where connected accounts are stored |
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
| `DELETE /files/:name` | `AUTH_TOKEN` | Deletes a file |
| `GET /storage` | `AUTH_TOKEN` | Number of files, space used and the size limit |
| `GET /config` | `AUTH_TOKEN` | The ShareX file |

Connected drives use these, all with `AUTH_TOKEN`. `:folder` is an item ID or `root`.

| Request | Result |
|---|---|
| `GET /cloud` | Services and connected accounts |
| `DELETE /cloud/accounts/:account` | Disconnects an account |
| `GET /cloud/accounts/:account/folders/:folder` | Items in a folder. Send the returned `cursor` back as `?cursor=` for the next page |
| `GET /cloud/accounts/:account/search?q=text` | Matching items |
| `POST /cloud/accounts/:account/folders/:folder/folders` | Creates a folder from `{"name": "Reports"}` |
| `PUT /cloud/accounts/:account/folders/:folder/files/:name` | Uploads the request body, up to `MAX_FILE_SIZE` |
| `GET /cloud/accounts/:account/items/:item` | Details of an item |
| `GET /cloud/accounts/:account/items/:item/content` | Downloads a file |
| `PUT /cloud/accounts/:account/items/:item/content` | Replaces a file's content |
| `PATCH /cloud/accounts/:account/items/:item` | Renames or moves with `{"name": "new.txt", "parent": "folder ID"}` |
| `DELETE /cloud/accounts/:account/items/:item` | Moves an item to the drive's bin |

The upload body is the raw file, not a multipart form. An upload returns:

```json
{ "url": "https://files.example.com/files/photo.png", "name": "photo.png" }
```

Always use the returned `url` or `name`. The stored name can differ from the one you sent, because DevDrop removes unsafe characters, adds `(1)` when a name is taken, and adds random characters when `RANDOM_NAMES` is on.

## Deploying

### Ubuntu server with Nginx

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

### Pterodactyl

Use a Node.js egg with Node 22 or newer and the startup command `node server.js`. Set these variables, or put them in a `.env` file:

```env
SERVER_PORT=2031
DOMAIN=https://files.example.com
AUTH_TOKEN=<openssl rand -hex 32>
UPLOAD_TOKEN=<openssl rand -hex 32>
RANDOM_NAMES=true
TRUST_PROXY=1
```

On the host, use the Nginx configuration above with `proxy_pass http://SERVER_IP:SERVER_PORT;`. Keep `HOST` at its default, and use a firewall so that only Nginx can reach the port.

## Security

- **Anyone with a file's link can open it.** Turn on `RANDOM_NAMES` so that links cannot be guessed, and do not upload secrets.
- **Use HTTPS**, or your token can be read on the network.
- **Give scripts and other devices `UPLOAD_TOKEN`**, so that a leaked copy cannot list or delete files. To replace a token, change it in `.env` and restart.
- **Set `TRUST_PROXY` to the real number of proxies.** If it is too high, visitors can fake their address and avoid the limits.
- Uploaded web pages and SVG images open with scripts turned off, because they share an address with the dashboard.
- **Whoever has `AUTH_TOKEN` can also change the files in your connected drives.** Saved cloud sign-ins are encrypted with `CLOUD_ENCRYPTION_KEY`, so keep backups of `.env` and `data/` apart.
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
