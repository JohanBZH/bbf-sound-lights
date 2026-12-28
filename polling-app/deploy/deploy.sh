#!/usr/bin/env bash
# Puts the current commit in service on the machine at home. Run by hand, from anywhere:
#
#   polling-app/deploy/deploy.sh HOST [--allow-dirty] [--skip-tests]
#
# HOST is what you would give to ssh (a name from ~/.ssh/config, or user@address). The machine
# needs Docker and nothing else. The steps, in order:
#
#   1. run the tests, with the compiler that builds the image
#   2. build the image for the server's processor
#   3. send it over SSH, with the Compose file and the tunnel's rules
#   4. copy the database (the new version may change its tables when it starts)
#   5. start the new image and wait until it says it is well
#   6. if it does not: put the previous image back, and the copy of the database with it
#
# Settings, from the environment:
#   POLLING_REMOTE_DIR   folder on the server, from its home folder     (polling)
#   POLLING_SERVICES     services to start; empty means all of them     ()
#   POLLING_LOCAL_DIR    with HOST "local": deploy into this folder of this machine, without
#                        SSH. For rehearsing the script itself.

set -euo pipefail

say() { printf '\n== %s\n' "$*"; }
fail() {
  printf '\nerror: %s\n' "$*" >&2
  exit 1
}

host=""
allow_dirty=no
run_tests=yes
for arg in "$@"; do
  case "$arg" in
  --allow-dirty) allow_dirty=yes ;;
  --skip-tests) run_tests=no ;;
  -h | --help)
    sed -n '2,22s/^# \{0,1\}//p' "$0"
    exit 0
    ;;
  -*) fail "unknown option $arg" ;;
  *) [ -z "$host" ] || fail "one host only"
    host=$arg ;;
  esac
done
[ -n "$host" ] || fail "usage: deploy.sh HOST [--allow-dirty] [--skip-tests]"

here=$(cd "$(dirname "$0")" && pwd)
app=$(dirname "$here")
dir=${POLLING_REMOTE_DIR:-polling}
services=${POLLING_SERVICES:-}

# remote runs a command in the service's folder on the server; send copies a file there.
# Everything the script does on the server goes through these two.
if [ "$host" = local ]; then
  dir=${POLLING_LOCAL_DIR:?with HOST local, set POLLING_LOCAL_DIR}
  mkdir -p "$dir"
  remote() { (cd "$dir" && bash -euo pipefail -c "$1"); }
  send() { cp "$1" "$dir/$2"; }
else
  # %q quotes the command so that it reaches the far shell as one argument, whatever it holds.
  remote() { ssh "$host" "cd $(printf %q "$dir") && bash -euo pipefail -c $(printf %q "$1")"; }
  send() { scp -q "$1" "$host:$dir/$2"; }
  ssh "$host" "mkdir -p $(printf %q "$dir")"
fi

# ---- What is being deployed

if [ -n "${POLLING_DEPLOY_VERSION:-}" ]; then
  version=$POLLING_DEPLOY_VERSION
else
  # An image must be traceable to a commit. Files changed since the commit make that false.
  dirty=""
  if [ -n "$(git -C "$app" status --porcelain -- .)" ]; then
    [ "$allow_dirty" = yes ] || fail "polling-app has changes that are not committed. Commit them, or pass --allow-dirty."
    dirty="-dirty"
  fi
  version="$(date -u +%Y%m%d)-$(git -C "$app" rev-parse --short HEAD)$dirty"
fi
image="polling-app:$version"

case "$(remote 'uname -m')" in
x86_64) arch=amd64 ;;
aarch64 | arm64) arch=arm64 ;;
*) fail "unknown processor on $host: $(remote 'uname -m')" ;;
esac
say "Deploying $image to $host (linux/$arch)"

# ---- 1 and 2: test, build

if [ "$run_tests" = yes ]; then
  say "Tests"
  docker build --quiet --target test "$app" >/dev/null || fail "the tests fail: nothing was sent"
fi
say "Build"
docker build --quiet --platform "linux/$arch" --build-arg "VERSION=$version" -t "$image" "$app" >/dev/null

# ---- 3: send

say "Send"
if [ "$host" != local ]; then
  # The image travels as an archive through the SSH connection: no registry to run or to trust.
  docker save "$image" | gzip | ssh "$host" 'gunzip | docker load'
fi
send "$here/compose.yaml" compose.yaml
send "$here/cloudflared.yml" cloudflared.yml
remote 'mkdir -p backups'

if ! remote 'test -f .env'; then
  send "$here/.env.example" .env
  remote 'chmod 600 .env'
  if [ -z "$services" ]; then
    fail "first deployment: $dir/.env was created on $host from the example. Fill it (TUNNEL_ID, TUNNEL_UID, TUNNEL_GID), put tunnel-credentials.json beside it, and run this script again. See deploy/README.md."
  fi
fi
if [ -z "$services" ] || [[ " $services " == *" cloudflared "* ]]; then
  # Docker creates a folder in place of a missing file it is asked to mount; check first.
  remote 'test -f tunnel-credentials.json' || fail "$dir/tunnel-credentials.json is missing on $host. See deploy/README.md."
fi

# ---- 4: copy the database

previous=$(remote "sed -n 's/^POLLING_VERSION=//p' .env")
backup=""
if [ -n "$previous" ] && [ -n "$(remote 'docker compose ps --status running -q polling 2>/dev/null')" ]; then
  say "Copy of the database"
  # The path printed is inside the container, on the volume. The copy is then taken out of
  # the volume into the folder on the server, where it survives the volume.
  backup=$(remote 'docker compose exec -T polling /server backup /data/backups' | sed -n 's/^Database copied to //p')
  [ -n "$backup" ] || fail "the copy of the database failed: nothing was changed"
  remote "docker compose cp polling:$backup backups/ >/dev/null"
  echo "$backup, also in $dir/backups on $host"
fi

set_version() {
  remote "if grep -q '^POLLING_VERSION=' .env; then sed -i 's|^POLLING_VERSION=.*|POLLING_VERSION=$1|' .env; else echo 'POLLING_VERSION=$1' >> .env; fi"
}

# start brings the services to the version in .env and succeeds only once the service
# answers its health check.
start() {
  remote "docker compose up -d --wait --wait-timeout 90 $services" &&
    remote 'docker compose exec -T polling /server healthcheck' >/dev/null
}

# ---- 5 and 6: start, or go back

say "Start $version"
set_version "$version"
if ! start; then
  printf '\nThe new version does not start. Its last lines:\n' >&2
  remote 'docker compose logs --tail 20 polling' >&2 || true
  if [ -z "$previous" ]; then
    remote 'docker compose stop polling' || true
    fail "there is no previous version to go back to. The service is stopped."
  fi
  say "Going back to $previous"
  remote 'docker compose stop polling'
  if [ -n "$backup" ]; then
    # --no-deps: a container of its own for this one command, with the same volume.
    remote "docker compose run --rm --no-deps -T polling restore $backup"
  fi
  set_version "$previous"
  start || fail "the previous version does not start either. Look at: docker compose logs polling"
  fail "deployment of $version failed; $previous is running again, with the database as it was."
fi
echo "$version is running and answers its health check."

# ---- The whole path, as a phone takes it

if [ -z "$services" ] && [ "$host" != local ]; then
  url=$(remote "sed -n 's/^POLLING_PUBLIC_URL=//p' .env")
  url=${url:-https://missgameever.fun}
  say "Through the tunnel: $url/healthz"
  # The service is well at this point. If this fails, the cause is on the way to it (the
  # tunnel, the domain), and going back to the previous version would change nothing.
  ok=no
  for _ in 1 2 3 4 5 6; do
    if curl --fail --silent --show-error --max-time 10 "$url/healthz" >/dev/null 2>&1; then
      ok=yes
      break
    fi
    sleep 5
  done
  if [ "$ok" = yes ]; then
    echo "The site answers."
  else
    printf 'The service runs, but %s does not answer. Look at: docker compose logs cloudflared\n' "$url" >&2
    exit 2
  fi
fi

if [ -n "$previous" ] && [ "$previous" != "$version" ]; then
  printf '\nThe previous image, polling-app:%s, is still on the server. Once this version has done a show:\n  docker image rm polling-app:%s\n' "$previous" "$previous"
fi
