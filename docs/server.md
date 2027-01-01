# Running your own server

The [README](../README.md) has the quick way. This is the rest: [settings](#settings), [domain](#your-own-domain-for-links), [certificate](#its-own-certificate), [panel](#on-a-pterodactyl-panel), [Nginx](#behind-nginx) and [upgrading](#upgrading-from-version-1).

## Settings

Settings come from `.env` or from real environment variables, which win. Restart DevDrop after a change. If a value is not valid, DevDrop says which one and does not start.

| Setting | Default | What it does |
|---|---|---|
| `AUTH_TOKEN` | required | Full access: the dashboard, uploads, listing and deleting |
| `UPLOAD_TOKEN` | none | Can only upload. Used in the ShareX file when set, and good for scripts and bots |
| `DOMAIN` | `http://localhost:PORT` | Public address, used in the links that uploads return |
| `HTTPS` | `false` | `true` makes DevDrop do HTTPS itself, with [its own certificate](#its-own-certificate). `auto` does so unless `DOMAIN` has another port than DevDrop, which means that a web server is in front |
| `RANDOM_NAMES` | `false` | Adds `~` and random characters to file names so that links cannot be guessed. Shared links and the app leave them out of a download. Setup turns this on |
| `PORT` | `3000` | Port to listen on. `SERVER_PORT` wins over it, for Pterodactyl |
| `HOST` | `0.0.0.0` | Network address to listen on |
| `TRUST_PROXY` | `0` | Number of proxies in front of DevDrop |
| `MAX_FILE_SIZE` | `50MB` | Largest upload: `500KB`, `50MB`, `2GB`, or a number of bytes |
| `TRASH_DAYS` | `30` | How long deleted files stay in the trash. `0` deletes them for good right away |
| `UPLOAD_DIR` | `./uploads` | Where files are stored |
| `LOG_DIR` | `./logs` | Where daily request logs are written. They are kept for 30 days |
| `RATE_LIMIT_WINDOW` | `15m` | Period for the next two limits |
| `RATE_LIMIT_MAX` | `100` | Requests per address without a valid token, including downloads |
| `AUTH_FAIL_MAX` | `10` | Wrong tokens per address before it is blocked |
| `UPLOAD_LIMIT_WINDOW` | `15m` | Period for the upload limit |
| `UPLOAD_LIMIT_MAX` | `100` | Uploads per address |

## Your own domain for links

You can also add a domain later, or a subdomain such as `files.example.com`, only for the links you share:

1. In the desktop app, open **Shared** and choose **Domain for links**.
2. Where you bought the domain, add the DNS record that's shown there.
3. Choose **Check and use it**.

DevDrop gets the certificate by itself, and links you gave away before keep working.

**On a panel, or with `--port`,** DevDrop can't use the ports that certificates are usually checked on. It proves with a DNS record that the domain is yours. That record is another one each time the certificate is renewed, so DevDrop has to be able to change it.

**If the domain's DNS is at Cloudflare:**

1. At Cloudflare, make an [API token](https://dash.cloudflare.com/profile/api-tokens) with the template **Edit zone DNS**, and choose your domain in it.
2. In **Domain for links**, type the domain and paste the token. DevDrop adds the record too.

**If it's at any other provider,** the domain stays there. [DuckDNS](https://www.duckdns.org), a free service, holds only the record that changes:

1. Sign in at DuckDNS and add a new name, such as `my-files`, only for this.
2. In **Domain for links**, type the domain and choose **Somewhere else**. Then type the name and paste the token from the top of the DuckDNS page.
3. At your domain provider, add the two records that are shown: one that leads to your server, and a `CNAME` from `_acme-challenge.files.example.com` to `my-files.duckdns.org`. You do this only once.

As long as that `CNAME` is there, whoever controls the DuckDNS name can get a certificate for this one domain. Keep the token to yourself, and delete the record when you stop using the domain here.

The certificate comes from Let's Encrypt, so browsers show no warning, and it renews by itself. Links keep the port, such as `https://files.example.com:3000`. The token and the certificate are in `.devdrop` inside `UPLOAD_DIR`.

Behind a web server of yours, such as Nginx, add the domain and its certificate there first.

## Its own certificate

A certificate that every browser knows needs port 80 or 443, or a domain. Without those, DevDrop makes its own. The connection is just as well encrypted, and the connection link tells the desktop app which certificate is the right one, so nobody can pretend to be your server.

Browsers don't know that certificate and warn about it. Everyone who opens a link to one of your files sees that warning too. If you share links, use [a domain](#your-own-domain-for-links).

The certificate is in `.devdrop` inside `UPLOAD_DIR`. If it is deleted, DevDrop makes a new one, and every computer needs a new connection link.

## On a Pterodactyl panel

- **The link has the wrong address:** DevDrop looks its public address up. In your home network, or when you want to use a domain, set **Address** on the **Startup** page, with the port: `https://192.168.1.20:2031`. On a Node.js server, put `DOMAIN=https://192.168.1.20:2031` in the `.env` file.
- **You have a web server with HTTPS in front:** set the address without a port, such as `https://files.example.com`. DevDrop then leaves HTTPS to it. Let it pass everything to the server's IP address and port, as shown under [Behind Nginx](#behind-nginx), and use a firewall so that nothing else can reach that port.

## Behind Nginx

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

## Upgrading from version 1

1. Install Node.js 22 or newer. Versions 18 and 20 no longer get security fixes.
2. Run `git pull && npm ci`, then restart. Existing files, links and `.env` files keep working.
3. DevDrop no longer starts without an `AUTH_TOKEN`, or with the example one. If you relied on the old default, run `npm run setup`.
4. Download the ShareX file again. The old one used a placeholder that ShareX does not support.

If you add `UPLOAD_TOKEN` or `RANDOM_NAMES=true` to an existing `.env`, they apply to new uploads only.
