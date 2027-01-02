# API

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

Always use the returned `url` or `name`. The stored name can differ from the one you sent, because DevDrop removes unsafe characters, adds `(1)` when a name is taken, and adds `~` and random characters when `RANDOM_NAMES` is on. A download through a shared link or the app leaves them out again.

## Folders, moving and the trash

The desktop app uses these. They need `AUTH_TOKEN`, or the token of a connected computer. Errors also have a `code`, such as `exists`. Paths look like `photos/summer.jpg`, and an empty path is the top folder.

| Request | Result |
|---|---|
| `GET /api/items?path=` | What is in a folder |
| `GET /api/recent` | The 24 files that were changed last, in all folders |
| `GET /api/search?q=` | Everything with `q` in its name, in all folders |
| `POST /api/folders` | Makes the folder in `{"path"}` |
| `POST /api/move` | Moves or renames `{"from", "to"}`. It never overwrites |
| `GET /api/content?path=` | Downloads a file |
| `PUT /api/content?path=&conflict=` | Stores the request body. If the name is taken, `fail` refuses, `keep` picks a free name, and `replace` moves the old file to the trash. With `&version=`, it is only replaced if it is still that version |
| `PUT /api/link` | Limits who can open the file in `{"path"}`: `expires` is a time or `null`, `password` a text or `null`, and `"off": true` turns the link off. Returns the file with its `url`. `address` is as for shares below. What you leave out stays as it is |
| `DELETE /api/link?path=` | Takes the limits away, so that the usual link works again |
| `POST /api/shares` | Puts the files and folders in `{"paths"}` behind one link, with a `name`, `expires`, `password` and `address`. The `address` is what the link ends with, such as `summer-photos`: 3 to 40 small letters, digits and single dashes, and `null` for a code nobody can guess. Returns the share with its `id` and `url` |
| `GET /api/shares` | Everything that is shared, with how often it was `opened` and its `downloads`: `items`, the `links` of single files, and `requests` with how many files were `received` |
| `PUT /api/shares/:id` | Changes `name`, `expires`, `password`, `address` or `off`. Turned on again, it has a new `url` |
| `DELETE /api/shares/:id` | Stops sharing. The files stay |
| `POST /api/requests` | Makes a link that asks for files: whoever has it can put files into the folder `{"path"}`, and sees nothing of what is there. Takes a `name`, `expires`, `password` and `address` too, and is changed and removed like a share. Each link takes up to 5,000 files and 20 GB. `types` are the kinds of files that fit: `photos`, `videos`, `sound`, `pdf`, `documents`, `zip` or endings such as `.psd`, and `null` for all. `most` is the largest size in bytes. With `folders`, a list of up to 40 `{"name", "types", "most", "note", "needed"}`, files only go to these folders in `path`, which are made if they aren't there. To change them, send the whole list, with the `id` of those that stay |
| `GET /api/versions?path=` | The older versions of a file, newest first. They are what was replaced and is still in the trash |
| `GET /api/versions/:id/content`, `POST /api/versions/:id/use` | Downloads an older version, or puts it in the place of the file, which becomes an older version itself |
| `GET /api/address`, `PUT /api/address`, `DELETE /api/address` | What links begin with, using the domain in `{"url"}`, and using `DOMAIN` again |
| `POST /api/address/try` | Has to come before that, with the same `{"url"}`. `/.well-known/devdrop` at the domain then has to answer with the `proof` it returns |
| `POST /api/address/certificate` | On a server that does HTTPS itself, starts getting a certificate for `{"url", "token", "target"}`, with a Cloudflare token and what the domain has to lead to, such as `{"type": "A", "value": "192.0.2.1"}`. With `"duck"`, a name at DuckDNS, the token is for that, and the owner makes the records. `GET /api/address` then says how it goes, under `certificate` |
| `DELETE /api/items?path=` | Moves a file or folder to the trash |
| `GET /api/trash` | What is in the trash |
| `POST /api/trash/:id/restore` | Puts an item back |
| `DELETE /api/trash/:id`, `DELETE /api/trash` | Deletes one item, or everything in the trash, for good |
| `POST /api/invites` | Makes a connection link. Its code works for one computer and for one hour. Needs `AUTH_TOKEN` |
| `POST /api/devices` | Gives a computer its own token, for `{"name"}`. Needs `AUTH_TOKEN`, or the code of a connection link |
| `GET /api/devices`, `DELETE /api/devices/:id` | Lists the connected computers, and disconnects one |

Trash, connected computers, the limits of links, shares and their domain are kept in hidden folders inside `UPLOAD_DIR`, so a backup of that folder has everything.
