# Deploying the vote service

What is in this folder, and the steps of a first deployment. The reasons behind the choices
are in `_bmad-output/planning-artifacts/spec-web-vote.md`, sections 8, 11 and 12.

| File                       | What it is                                                          |
| -------------------------- | ------------------------------------------------------------------- |
| `../Dockerfile`            | builds the image: one program in an otherwise empty image           |
| `compose.yaml`             | the service and the tunnel, as they run on the server               |
| `compose.local.yaml`       | an addition to try the image on a laptop, without the tunnel        |
| `cloudflared.yml`          | what the tunnel does with a request                                 |
| `.env.example`             | the settings that live on the server only                           |
| `deploy.sh`                | test, build, send, copy the database, start, go back if it fails    |
| `firewall.sh`              | keeps the tunnel's container away from the home network (not tried) |
| `polling-firewall.service` | puts those rules back when the machine restarts (not tried)         |

## Who can reach what

```
phone ── HTTPS ──> Cloudflare <══ tunnel, opened from inside ══ cloudflared ── HTTP ──> polling
                                                                    │                      │
                                                             network "outside"      network "inside"
                                                             (way to the internet)  (no way out at all)
```

The service is on one Docker network, declared `internal`: it can reach neither the internet
nor the house, and only `cloudflared` can reach it. No port is published on the machine. Its
only writable place is a Docker volume of its own; no folder of the machine is mounted, the
shared disk least of all.

## Trying the image on a laptop

```sh
cd polling-app
docker build -t polling-app:local .
cd deploy
export POLLING_VERSION=local TUNNEL_ID=none
docker compose -p polling-local -f compose.yaml -f compose.local.yaml up -d --wait polling
docker compose -p polling-local -f compose.yaml -f compose.local.yaml exec polling /server admin YOURNAME
# http://127.0.0.1:18474/admin
docker compose -p polling-local -f compose.yaml -f compose.local.yaml down -v   # -v deletes its database
```

## First deployment

Steps 1 to 3 need you: an account, a browser, the server. None of them was done or tried by
the assistant that wrote these files.

### 1. The domain at Cloudflare

Section 11.9 of the spec: create the account, add `missgameever.fun`, replace the name servers
at Hostinger, wait until Cloudflare shows the domain as active, delete the imported records
that point to the parking page.

### 2. The tunnel

A tunnel has an identifier (a UUID, not secret) and a credentials file (secret). Both are
made once, from your laptop, with `cloudflared` itself. Either install it, or use the image:

```sh
mkdir -p ~/.cloudflared
cf() { docker run --rm -it --user "$(id -u):$(id -g)" -e HOME=/h \
         -v "$HOME/.cloudflared:/h/.cloudflared" cloudflare/cloudflared:2026.12.2 "$@"; }

cf tunnel login                              # prints an address to open: choose the domain
cf tunnel create polling                     # prints the UUID, writes ~/.cloudflared/UUID.json
cf tunnel route dns polling missgameever.fun # creates the DNS record that points to the tunnel
```

`login` leaves `~/.cloudflared/cert.pem`, which can manage every tunnel of the account. It
stays on the laptop. The server receives only `UUID.json`, which can run this one tunnel.

The other way is to create the tunnel in Cloudflare's dashboard and give `cloudflared` a
token. It is fewer steps, and the routing rule then lives in the dashboard instead of
`cloudflared.yml`. The file was preferred so that the rule is versioned with the rest.

### 3. The server

```sh
ssh HOST 'docker compose version && id -u && id -g && uname -m'
ssh HOST 'mkdir -p polling'
scp ~/.cloudflared/UUID.json HOST:polling/tunnel-credentials.json
ssh HOST 'chmod 600 polling/tunnel-credentials.json'
```

### 4. Deploy

```sh
polling-app/deploy/deploy.sh HOST
```

The first run stops after creating `polling/.env` on the server. Fill it there (`TUNNEL_ID`,
and `TUNNEL_UID`, `TUNNEL_GID` from the `id` commands above), then run the script again. It
ends by asking `https://missgameever.fun/healthz` through the whole path.

### 5. The first admin, and the cost of a password check

```sh
ssh -t HOST 'cd polling && docker compose exec polling /server admin YOURNAME'
ssh HOST 'cd polling && docker compose exec -T polling /server argon-bench'
```

The password is typed twice and never appears in a command line. `argon-bench` says how long
one check takes on that machine: aim for 200 to 500 ms by changing `POLLING_ARGON2` in `.env`
(raise `t` first), then `docker compose up -d`. Existing passwords keep working and are
re-encoded at the next sign-in. If you raise `m`, two checks at once take twice that much
memory: keep it well under the `mem_limit` of `compose.yaml`.

### 6. The firewall rule (prudent, not blocking)

```sh
scp polling-app/deploy/firewall.sh polling-app/deploy/polling-firewall.service HOST:polling/
ssh -t HOST 'cd polling && sudo ./firewall.sh'
```

Then check both halves, on the server:

```sh
docker run --rm --network polling_outside busybox:stable nc -w 3 1.1.1.1 443 </dev/null && echo "internet: yes"
docker run --rm --network polling_outside busybox:stable nc -w 3 192.168.1.1 80 </dev/null || echo "router: no"
docker compose logs --tail 5 cloudflared     # still connected
```

Replace `192.168.1.1` by your router's address. To keep the rules across restarts, follow the
three lines at the top of `polling-firewall.service`. To undo: `sudo ./firewall.sh remove`.

### 7. A copy of the database every night

On the server, `crontab -e`:

```
15 4 * * * cd $HOME/polling && docker compose exec -T polling /server backup -keep 14 /data/backups && docker compose cp polling:/data/backups . >/dev/null
```

The copies end in `polling/backups`, on the same disk as the database: they protect against a
bad version and a mistake, not against the disk failing. Copying that folder elsewhere is a
job for the machine itself, never a reason to mount another disk into the container.

### 8. From a phone on mobile data

Section 13 of the spec: join page over HTTPS, sign in, open a room, scan, vote, close.

## Later deployments

Commit, then `polling-app/deploy/deploy.sh HOST`. The script refuses uncommitted changes
(`--allow-dirty` overrides), copies the database first, and goes back by itself if the new
version does not answer its health check. Going back restores the copy, so what was recorded
between the copy and the failure (under a minute) is lost: deploy between shows, not during
one.

By hand, to go back to an image still on the server:

```sh
cd polling
docker compose stop polling
docker compose run --rm --no-deps -T polling restore /data/backups/polling-DATE-TIME.db   # only if the tables changed
sed -i 's/^POLLING_VERSION=.*/POLLING_VERSION=THE-OLD-ONE/' .env
docker compose up -d --wait
```

## What was verified, and what was not

Verified on a laptop (Docker 29.9, linux/amd64): the image builds and passes the tests with
its own compiler; the container runs as user 65532 with no capability on a read-only file
system and can write only to `/data`; a container on the `inside` network reaches the service
and cannot reach the internet; `cloudflared.yml` passes `cloudflared tunnel ingress validate`
and routes only `missgameever.fun`; `deploy.sh` was rehearsed against a local folder for a
first deployment, an upgrade, and a broken version that changes the tables (it went back to
the previous image with the database as it was); the logic of `firewall.sh` was run against a
stand-in for `iptables`.

Not verified: anything involving Cloudflare (the `cf` commands above, the tunnel connecting,
the event stream through it, the `CF-Connecting-IP` header); the SSH half of `deploy.sh`;
`firewall.sh` and its unit on a real machine; whether the server's Docker uses iptables; the
speed of the server's disk and processor.
