#!/usr/bin/env bash
#
# Resolve the GitHub App bot user's display name and noreply email.
#
# Called by the "Resolve app identity" step in
# .github/workflows/publish-new-version.yml.
#
# Environment (both required):
#   APP_SLUG    GitHub App slug          (steps.app-token.outputs.app-slug)
#   APP_TOKEN   App installation token   (steps.app-token.outputs.token)
#
# Writes to GITHUB_OUTPUT:
#   name   <slug>[bot]
#   email  <id>+<slug>[bot]@users.noreply.github.com
#
# The lookup is authenticated, so GitHub meters it against the installation
# instead of the runner's shared egress IP. A rate-limit 403 waits for the
# quota to reset and retries, bounded so the job cannot hang. Every other
# failure exits immediately with a message saying what actually failed.

set -euo pipefail

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

MAX_ATTEMPTS=3      # total requests before giving up
MAX_WAIT=180        # cap for a single sleep, in seconds
FALLBACK_WAIT=60    # sleep used when X-RateLimit-Reset is missing

: "${APP_SLUG:?APP_SLUG is required (steps.app-token.outputs.app-slug)}"
: "${APP_TOKEN:?APP_TOKEN is required (steps.app-token.outputs.token)}"

API_URL="https://api.github.com/users/${APP_SLUG}%5Bbot%5D"

BODY_FILE=$(mktemp)
HEADER_FILE=$(mktemp)
trap 'rm -f "$BODY_FILE" "$HEADER_FILE"' EXIT

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

# Exit the step with a GitHub error annotation.
fail() {
    echo "::error::$1"
    exit 1
}

# Print the value of a numeric response header, or nothing when the header is
# absent or its value is not purely digits.
#
#   usage: header_value <header-file> <header-name>
header_value() {
    local file="$1"
    local name="$2"
    local value

    value=$(grep -i "^${name}:" "$file" \
        | tr -d '\r' \
        | awk '{print $2}' \
        | tail -n 1) || value=""

    case "$value" in
        '' | *[!0-9]*) echo "" ;;
        *)             echo "$value" ;;
    esac
}

# Seconds to sleep before the next retry, derived from X-RateLimit-Reset
# (epoch seconds). Falls back to FALLBACK_WAIT when the header is missing,
# clamped to [1, MAX_WAIT] so a far-future reset cannot hang the job.
wait_seconds() {
    local reset="$1"
    local now
    local seconds

    now=$(date +%s)

    if [ -z "$reset" ]; then
        reset=$((now + FALLBACK_WAIT))
    fi

    seconds=$((reset - now))
    [ "$seconds" -gt 1 ]       || seconds=1
    [ "$seconds" -lt "$MAX_WAIT" ] || seconds="$MAX_WAIT"

    echo "$seconds"
}

# ---------------------------------------------------------------------------
# Lookup with bounded retry
# ---------------------------------------------------------------------------
#
# The loop can only end through `break` (HTTP 2xx) or `fail` (anything else),
# so the parsing below always runs with a successful response body.

for ((attempt = 1; attempt <= MAX_ATTEMPTS; attempt++)); do

    status=$(curl -sS \
        -H "Accept: application/vnd.github+json" \
        -H "Authorization: Bearer ${APP_TOKEN}" \
        -o "$BODY_FILE" \
        -D "$HEADER_FILE" \
        -w '%{http_code}' \
        "$API_URL") || status=000

    remaining=$(header_value "$HEADER_FILE" x-ratelimit-remaining)
    reset=$(header_value "$HEADER_FILE" x-ratelimit-reset)

    echo "App identity lookup attempt ${attempt}/${MAX_ATTEMPTS}: HTTP ${status:-unknown}, X-RateLimit-Remaining: ${remaining:-unknown}, X-RateLimit-Reset: ${reset:-unknown}"

    # --- success -------------------------------------------------------------

    case "$status" in
        2*) break ;;
    esac

    # --- rate-limited: wait for the reset, retry within the bound -----------

    if [ "$status" = "403" ] && { [ "$remaining" = "0" ] || grep -qi 'rate limit' "$BODY_FILE"; }; then
        if [ "$attempt" -ge "$MAX_ATTEMPTS" ]; then
            fail "Rate-limited looking up the bot user for app slug '${APP_SLUG}' after ${attempt} attempts; the quota had not reset (X-RateLimit-Reset: ${reset:-unknown})"
        fi

        seconds=$(wait_seconds "$reset")
        echo "Rate-limited; sleeping ${seconds}s before attempt $((attempt + 1)) of ${MAX_ATTEMPTS}"
        sleep "$seconds"
        continue
    fi

    # --- any other failure: say what actually happened ----------------------

    case "$status" in
        404)
            fail "No bot user found for app slug '${APP_SLUG}' (HTTP 404)"
            ;;
        000)
            fail "Network failure looking up the bot user for app slug '${APP_SLUG}'; the GitHub API could not be reached"
            ;;
        *)
            fail "GitHub API lookup for app slug '${APP_SLUG}' failed with HTTP ${status:-unknown}: $(head -c 200 "$BODY_FILE" | tr '\r\n' '  ')"
            ;;
    esac
done

# ---------------------------------------------------------------------------
# Parse the bot user and publish the outputs
# ---------------------------------------------------------------------------

id=$(grep -o '"id"[[:space:]]*:[[:space:]]*[0-9]\+' "$BODY_FILE" \
    | head -n 1 \
    | grep -o '[0-9]\+$') || id=""

if [ -z "${id:-}" ]; then
    fail "Could not parse the bot id for app slug '${APP_SLUG}'"
fi

echo "name=${APP_SLUG}[bot]" >> "$GITHUB_OUTPUT"
echo "email=${id}+${APP_SLUG}[bot]@users.noreply.github.com" >> "$GITHUB_OUTPUT"
