#!/usr/bin/env bash
set -euo pipefail

# Default to Tailscale IP for max-ubuntu-server; override with HA_HOST if needed
HOST="${HA_HOST:-charlieporth1@100.123.122.46}"
CONTAINER="${HA_CONTAINER:-home-assistant}"
HA_CONFIG_DIR="${HA_CONFIG_DIR:-/mnt/HDD/var/lib/docker/volumes/ha-config/_data}"
CARD_VERSION="1.0.0"

# Avoid Tailscale WireGuard MTU blackholes on post-quantum KEX and stale ControlMaster sockets
SSH_OPTS=(-o ControlPath=none -o KexAlgorithms=curve25519-sha256 -o GSSAPIAuthentication=no -o ConnectTimeout=10)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "==> Deploying Agent DVR Dashboard v${CARD_VERSION} to ${HOST}"

# 1. Copy JS card bundle and YAML dashboard to server /tmp
scp "${SSH_OPTS[@]}" -q "$PROJECT_DIR/www/agent-dvr-dashboard-card.js" "${HOST}:/tmp/agent-dvr-dashboard-card.js"
scp "${SSH_OPTS[@]}" -q "$PROJECT_DIR/dashboards/agent_dvr_dashboard.yaml" "${HOST}:/tmp/agent_dvr_dashboard.yaml"

# 2. Install files, register Lovelace resource, and add YAML dashboard entry idempotently
ssh "${SSH_OPTS[@]}" -T "$HOST" "sudo bash -s" <<EOF
set -euo pipefail

CONFIG_DIR="${HA_CONFIG_DIR}"
TS=\$(date +%Y%m%d-%H%M%S)

mkdir -p "\$CONFIG_DIR/www/agent-dvr-dashboard"
cp /tmp/agent-dvr-dashboard-card.js "\$CONFIG_DIR/www/agent-dvr-dashboard/agent-dvr-dashboard-card.js"
cp /tmp/agent_dvr_dashboard.yaml "\$CONFIG_DIR/agent_dvr_dashboard.yaml"
chmod 644 "\$CONFIG_DIR/www/agent-dvr-dashboard/agent-dvr-dashboard-card.js" "\$CONFIG_DIR/agent_dvr_dashboard.yaml"
rm -f /tmp/agent-dvr-dashboard-card.js /tmp/agent_dvr_dashboard.yaml

# Register or update Lovelace resource
python3 - "\$CONFIG_DIR/.storage/lovelace_resources" "${CARD_VERSION}" "\$TS" <<'PYEOF'
import json, shutil, sys, uuid

path, version, ts = sys.argv[1], sys.argv[2], sys.argv[3]
target_prefix = "/local/agent-dvr-dashboard/agent-dvr-dashboard-card.js"
target_url = f"{target_prefix}?v={version}"

with open(path, "r", encoding="utf-8") as f:
    data = json.load(f)

items = data.setdefault("data", {}).setdefault("items", [])
found = False
changed = False
for item in items:
    url = item.get("url", "")
    if url.startswith(target_prefix):
        found = True
        if url != target_url or item.get("type") != "module":
            item["url"] = target_url
            item["type"] = "module"
            changed = True
        break

if not found:
    items.append({
        "id": uuid.uuid4().hex,
        "type": "module",
        "url": target_url,
    })
    changed = True

if changed:
    shutil.copy2(path, f"{path}.bak-{ts}")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    print(f"Updated lovelace_resources -> {target_url}")
else:
    print(f"lovelace_resources already up to date ({target_url})")
PYEOF

# Ensure agent-dvr-dashboard is registered under lovelace.dashboards in configuration.yaml
python3 - "\$CONFIG_DIR/configuration.yaml" "\$TS" <<'PYEOF'
import re, shutil, sys

path, ts = sys.argv[1], sys.argv[2]
with open(path, "r", encoding="utf-8") as f:
    text = f.read()

if "agent-dvr-dashboard:" in text and "agent_dvr_dashboard.yaml" in text:
    print("configuration.yaml already has agent-dvr-dashboard registered")
    sys.exit(0)

block = """    agent-dvr-dashboard:
      mode: yaml
      filename: agent_dvr_dashboard.yaml
      title: Agent DVR
      icon: mdi:cctv
      show_in_sidebar: true
      require_admin: false
"""

m = re.search(r"(^lovelace:\s*\n\s+dashboards:\s*\n)", text, flags=re.MULTILINE)
if m:
    new_text = text[:m.end()] + block + text[m.end():]
else:
    new_text = text.rstrip() + "\n\nlovelace:\n  dashboards:\n" + block

shutil.copy2(path, f"{path}.bak-{ts}")
with open(path, "w", encoding="utf-8") as f:
    f.write(new_text)
print("Registered agent-dvr-dashboard in configuration.yaml")
PYEOF

echo "==> Validating Home Assistant configuration..."
docker exec "${CONTAINER}" python -m homeassistant --script check_config --config /config | tail -n 20
EOF

echo "==> Restarting Home Assistant container (${CONTAINER}) to load new dashboard..."
ssh "${SSH_OPTS[@]}" -T -n "$HOST" "sudo docker restart ${CONTAINER} >/dev/null"

echo "==> Waiting for Home Assistant HTTP on port 8123..."
ssh "${SSH_OPTS[@]}" -T -n "$HOST" 'for i in $(seq 1 45); do
  code=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8123/local/agent-dvr-dashboard/agent-dvr-dashboard-card.js || true)
  if [ "$code" = "200" ]; then
    echo "SUCCESS: /local/agent-dvr-dashboard/agent-dvr-dashboard-card.js returned HTTP 200 (after ${i} checks)"
    exit 0
  fi
  sleep 2
done
echo "WARNING: Timed out waiting for HTTP 200 on port 8123"
exit 1'

echo "==> Deployment complete! Open: http://100.123.122.46:8123/agent-dvr-dashboard/wall"
