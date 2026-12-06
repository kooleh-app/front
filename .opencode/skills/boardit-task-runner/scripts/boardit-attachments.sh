#!/usr/bin/env bash
# Download every attachment of a Boardit card using the REST API.
# Usage: boardit-attachments.sh <card-id> [out-dir]
# Token: BOARDIT_API_TOKEN env var, or BOARDIT_API_TOKEN=... in .env (cwd or up to 3 parents).
set -euo pipefail

card_id="${1:?usage: $0 <card-id> [out-dir]}"
out_dir="${2:-/tmp/opencode/boardit/card-$card_id}"

token="${BOARDIT_API_TOKEN:-}"
if [[ -z "$token" ]]; then
  dir="$PWD"
  for _ in 1 2 3 4; do
    if [[ -f "$dir/.env" ]] && grep -q '^BOARDIT_API_TOKEN=' "$dir/.env"; then
      token="$(sed -n 's/^BOARDIT_API_TOKEN=//p' "$dir/.env" | tail -n 1 | tr -d '\r')"
      token="${token%\"}"; token="${token#\"}"
      token="${token%\'}"; token="${token#\'}"
      break
    fi
    dir="$(dirname "$dir")"
    [[ "$dir" == "/" ]] && break
  done
fi

if [[ -z "$token" ]]; then
  echo "BOARDIT_API_TOKEN not found. Add it to the project .env (gitignored) or export it." >&2
  exit 1
fi

export BOARDIT_API_TOKEN="$token"
exec python3 - "$card_id" "$out_dir" <<'PY'
import json, os, re, sys, urllib.request

card_id, out_dir = sys.argv[1], sys.argv[2]
token = os.environ["BOARDIT_API_TOKEN"]
api = "https://api.boardit.ir/api/v1"

def get(url):
    req = urllib.request.Request(url, headers={
        "Authorization": f"Bearer {token}",
        "Accept": "application/json",
    })
    return urllib.request.urlopen(req, timeout=60)

with get(f"{api}/cards/{card_id}") as response:
    card = json.load(response)["data"]["card"]

attachments = card.get("attachments") or []
os.makedirs(out_dir, exist_ok=True)
print(f"card: {card_id} — {card['title']}")
print(f"out:  {out_dir}")
if not attachments:
    print("no attachments")

for item in attachments:
    name = item.get("file_name") or f"attachment-{item['id']}"
    safe = re.sub(r"[^A-Za-z0-9._-]+", "_", name).strip("._") or f"attachment-{item['id']}"
    path = os.path.join(out_dir, f"{item['id']}-{safe}")
    with get(f"{api}/attachments/{item['id']}/download") as response, open(path, "wb") as handle:
        handle.write(response.read())
    print(f"downloaded: {path} ({item.get('mime_type', 'unknown')})")
PY
