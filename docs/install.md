# Installing the web game

The container hands out the game and does nothing else. It stores nothing, talks to nothing, and needs no other service. Scores and settings stay in each person's browser.

- Image: `ghcr.io/au12/unable:latest`, for amd64 and arm64
- One port: 1549, the flight number
- About 25 MB on disk and 20 MB of memory

## Unraid

1. Open **Docker**, then **Add Container**, and paste this into **Template**:
   ```
   https://raw.githubusercontent.com/au12/Unable/main/unraid/unable.xml
   ```
2. Change the port if 1549 is taken, then **Apply**.
3. Open `http://your-server:1549`.

## Docker

```sh
docker run -d --name unable -p 1549:1549 --read-only --cap-drop=ALL \
  --security-opt=no-new-privileges:true --restart unless-stopped ghcr.io/au12/unable:latest
```

Or with [docker-compose.yml](../docker-compose.yml): `docker compose up -d`.

## Settings

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `1549` | The port inside the container |

There are no others. Everything a player can change is in the game, under the button at the top right.

## Use https on phones

Phones give a web page the motion sensor only over https. Over plain http the game works, and a dragged thumb steers instead. The home screen install and playing without a network need https as well.

With Nginx Proxy Manager: add a proxy host that points to your server and port 1549, choose a certificate, and turn on **Force SSL**. No WebSockets and no other settings are needed.

Then, on the phone:

- **iPhone:** Share, **Add to Home Screen**. It opens full screen from there. Turn on rotation, or hold the phone sideways before you open it. Safari cannot hold the screen still, so a very steep bank may turn it over. The [app](apps.md) can and does.
- **Android:** the browser's menu, **Install app** or **Add to Home screen**.

After the first visit over https the whole game is kept in the browser and starts without a network. An update is fetched in the background and used the next time.

## Is it safe to put on the internet?

It is a fixed set of files behind a small Go server with no accounts, no uploads and no state. It runs as an unprivileged user in an image without a shell, and it needs neither a writable disk nor any capability. There is nothing in it to steal and nothing to change.
