#!/usr/bin/env bash
# Keeps the tunnel's container away from the home network. Run on the server, as root:
#
#   sudo ./firewall.sh          add the rules
#   sudo ./firewall.sh remove   take them away
#
# Why: the service itself has no way out at all (its Docker network is internal). cloudflared
# must reach Cloudflare, so its network has one, and by default that way also leads to the
# router, the other machines of the house and the server's own ports. These rules leave it the
# internet and nothing else. They matter only if cloudflared itself were taken over: a second
# line, not the first.
#
# The rules name the bridge of that network, br-tunnel (see compose.yaml), so they touch no
# other traffic: SSH, WireGuard and the other containers are not concerned.
#
# NOT TRIED on the server. It assumes Docker manages its rules with iptables and offers the
# DOCKER-USER chain, which is where Docker lets an administrator add rules of their own. If
# this Docker uses nftables instead, the script stops and says so.

set -euo pipefail

bridge=br-tunnel
# Addresses that are never on the internet: private networks, link-local, and the range
# providers use for shared addresses (WireGuard setups often borrow it too).
private="10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 169.254.0.0/16 100.64.0.0/10"

[ "$(id -u)" = 0 ] || {
  echo "run as root: sudo $0" >&2
  exit 1
}
iptables -n -L DOCKER-USER >/dev/null 2>&1 || {
  echo "no DOCKER-USER chain: this Docker does not manage its rules with iptables. Nothing was changed." >&2
  exit 1
}

# rule ACTION CHAIN ARGS...: -C asks whether the rule is there, so that running the script
# twice adds nothing twice and removing what is absent is not an error.
rule() {
  local action=$1 chain=$2
  shift 2
  if [ "$action" = add ]; then
    iptables -C "$chain" "$@" 2>/dev/null || iptables -I "$chain" "$@"
  else
    ! iptables -C "$chain" "$@" 2>/dev/null || iptables -D "$chain" "$@"
  fi
}

action=add
[ "${1:-}" != remove ] || action=remove

# Through the machine, towards another network: the FORWARD path, where Docker calls
# DOCKER-USER first.
for net in $private; do
  rule "$action" DOCKER-USER -i "$bridge" -d "$net" -j DROP
done
# To the machine itself (its SSH port, its other services): the INPUT path.
rule "$action" INPUT -i "$bridge" -j DROP

if [ "$action" = add ]; then
  echo "Rules added. They last until the next restart of the machine: see deploy/README.md."
else
  echo "Rules removed."
fi
