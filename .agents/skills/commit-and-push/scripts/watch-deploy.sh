#!/usr/bin/env bash
set -euo pipefail

WORKFLOW_FILE="${WORKFLOW_FILE:-deploy.yml}"
FIND_TIMEOUT_SECONDS="${FIND_TIMEOUT_SECONDS:-90}"
POLL_INTERVAL_SECONDS="${POLL_INTERVAL_SECONDS:-5}"
WATCH_INTERVAL_SECONDS="${WATCH_INTERVAL_SECONDS:-10}"

TARGET_SHA="${1:-$(git rev-parse HEAD)}"

resolve_gh() {
  if command -v gh >/dev/null 2>&1; then
    GH_CMD=(gh)
    return 0
  fi
  if [[ -x "${HOME}/.local/share/mise/shims/gh" ]]; then
    GH_CMD=("${HOME}/.local/share/mise/shims/gh")
    return 0
  fi
  if command -v mise >/dev/null 2>&1; then
    GH_CMD=(mise exec -- gh)
    return 0
  fi
  if [[ -x "${HOME}/bin/mise" ]]; then
    GH_CMD=("${HOME}/bin/mise" exec -- gh)
    return 0
  fi
  echo "Error: GitHub CLI (gh) not found on PATH or via mise." >&2
  return 1
}

resolve_gh

if ! "${GH_CMD[@]}" auth status >/dev/null 2>&1; then
  echo "Error: gh is not authenticated. Run 'gh auth login' and try again." >&2
  exit 1
fi

echo "Waiting for ${WORKFLOW_FILE} run for commit ${TARGET_SHA:0:7} (${TARGET_SHA})..."

elapsed=0
run_id=""
run_url=""

while (( elapsed <= FIND_TIMEOUT_SECONDS )); do
  run_info="$("${GH_CMD[@]}" run list \
    --workflow "${WORKFLOW_FILE}" \
    --commit "${TARGET_SHA}" \
    --limit 1 \
    --json databaseId,url,status,conclusion \
    --jq 'if length > 0 then "\(.[0].databaseId)\t\(.[0].url)\t\(.[0].status)\t\(.[0].conclusion // "")" else "" end')"

  if [[ -n "${run_info}" ]]; then
    IFS=$'\t' read -r run_id run_url _status _conclusion <<<"${run_info}"
    break
  fi

  if (( elapsed >= FIND_TIMEOUT_SECONDS )); then
    break
  fi

  sleep "${POLL_INTERVAL_SECONDS}"
  elapsed=$((elapsed + POLL_INTERVAL_SECONDS))
done

if [[ -z "${run_id}" ]]; then
  echo "Error: No ${WORKFLOW_FILE} workflow run appeared for ${TARGET_SHA} within ${FIND_TIMEOUT_SECONDS}s." >&2
  echo "Recent ${WORKFLOW_FILE} runs:" >&2
  "${GH_CMD[@]}" run list --workflow "${WORKFLOW_FILE}" --limit 5 >&2 || true
  exit 1
fi

echo "Found run ${run_id}: ${run_url}"

set +e
"${GH_CMD[@]}" run watch "${run_id}" --exit-status --interval "${WATCH_INTERVAL_SECONDS}" --compact
watch_exit=$?
set -e

if (( watch_exit == 0 )); then
  pages_url="$("${GH_CMD[@]}" api repos/{owner}/{repo}/pages --jq .html_url 2>/dev/null || true)"
  echo "Deployment succeeded!"
  echo "Run URL: ${run_url}"
  if [[ -n "${pages_url}" ]]; then
    echo "Pages URL: ${pages_url}"
  fi
  exit 0
fi

echo "Deployment failed (exit ${watch_exit})." >&2
echo "Run URL: ${run_url}" >&2
echo "--- Run Summary ---" >&2
"${GH_CMD[@]}" run view "${run_id}" >&2 || true
echo "--- Failed Step Logs (last 120 lines) ---" >&2
"${GH_CMD[@]}" run view "${run_id}" --log-failed 2>&1 | tail -n 120 >&2 || true
exit "${watch_exit}"
