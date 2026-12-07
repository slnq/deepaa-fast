#!/usr/bin/env python3
"""Deploy the DeepAA DP build to Cloudflare Workers (static assets only).

The API token comes from the registered custom.cloudflare connection as a
surrogate; the real credential is swapped in by Muse's egress layer.
Usage: python3 deploy.py
Exit code 0 = deployed and live URL verified.
"""
import os
import re
import subprocess
import sys
import urllib.request

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request

SITE_DIR = os.path.dirname(os.path.abspath(__file__))
ACCOUNT_ID = "c2518950ec8e8f9a73d99596ea668a4c"
LIVE_URL = "https://deepaa.twitter-hozon-ranking.workers.dev/"


def get_token():
    req = urllib.request.Request(
        "https://api.cloudflare.com/client/v4/user/tokens/verify")
    add_surrogate_to_request(req, "custom.cloudflare",
                             allowed_hosts=["api.cloudflare.com"])
    auth = req.headers.get("Authorization", "")
    return auth.replace("Bearer ", "", 1)


def main():
    env = dict(os.environ,
               CLOUDFLARE_API_TOKEN=get_token(),
               CLOUDFLARE_ACCOUNT_ID=ACCOUNT_ID)
    p = subprocess.run(["npx", "wrangler", "deploy"], cwd=SITE_DIR, env=env,
                       capture_output=True, text=True, timeout=900)
    out = re.sub(r'hsurr:[A-Za-z0-9_\-]+', '[surrogate]', p.stdout + p.stderr)
    print("\n".join(out.strip().splitlines()[-8:]))
    if p.returncode != 0:
        print("DEPLOY FAILED")
        return 1
    req = urllib.request.Request(LIVE_URL, headers={
        "User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 "
                      "(KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        print("LIVE CHECK:", resp.status, LIVE_URL)
    return 0


if __name__ == "__main__":
    sys.exit(main())
