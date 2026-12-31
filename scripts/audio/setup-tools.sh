#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TOOLS_DIR="${ROOT_DIR}/.cache/audio-tools"
TANGOFLUX_DIR="${TOOLS_DIR}/tangoflux"
ACESTEP_DIR="${TOOLS_DIR}/acestep"
ACESTEP_REPO_DIR="${ACESTEP_DIR}/repo"

# Env-overridable pinned upstream refs for reproducible installs.
TANGOFLUX_REF="${TANGOFLUX_REF:-164420faa2b3f8a28bb013ccde7006422a616fc7}"
ACESTEP_REF="${ACESTEP_REF:-2e59c9d00d62c86ddb3d3b779203a20663f001f7}"

MODE="${1:-all}"

if command -v mise >/dev/null 2>&1; then
  MISE_BIN="mise"
elif [ -x "${HOME}/bin/mise" ]; then
  MISE_BIN="${HOME}/bin/mise"
else
  MISE_BIN=""
fi

run_in_mise() {
  if [ -n "${MISE_BIN}" ]; then
    "${MISE_BIN}" exec -- "$@"
  else
    "$@"
  fi
}

PYTHON_BIN="$(run_in_mise which python3)"
UV_BIN="$(run_in_mise which uv)"

echo "[audio:setup] Root:   ${ROOT_DIR}"
echo "[audio:setup] Python: $("${PYTHON_BIN}" --version) (${PYTHON_BIN})"
echo "[audio:setup] uv:     $("${UV_BIN}" --version)"

setup_tangoflux() {
  echo "[audio:setup] Setting up project-local TangoFlux (SFX) in ${TANGOFLUX_DIR}..."
  mkdir -p "${TANGOFLUX_DIR}"
  if [ ! -d "${TANGOFLUX_DIR}/.venv" ]; then
    "${UV_BIN}" venv --python "${PYTHON_BIN}" "${TANGOFLUX_DIR}/.venv"
  fi
  local VENV_PY="${TANGOFLUX_DIR}/.venv/bin/python"

  # Install PyTorch (Apple Silicon MPS) + audio/diffusion stack cleanly without broken legacy pins
  "${UV_BIN}" pip install --python "${VENV_PY}" \
    "torch>=2.3,<2.10" \
    "torchaudio>=2.3,<2.10" \
    "diffusers>=0.31,<0.37" \
    "transformers>=4.44,<4.57" \
    "accelerate>=0.34" \
    "safetensors>=0.4.5" \
    "huggingface_hub>=0.25" \
    "soundfile>=0.12.1" \
    "scipy>=1.13" \
    "numpy>=1.26,<2.3" \
    "einops>=0.8" \
    "sentencepiece>=0.2" \
    "protobuf>=4.25" \
    "datasets>=3.0"

  # Install TangoFlux package without overriding our clean Apple Silicon deps
  echo "[audio:setup] Installing TangoFlux @ ${TANGOFLUX_REF}"
  "${UV_BIN}" pip install --python "${VENV_PY}" --no-deps \
    "git+https://github.com/declare-lab/TangoFlux.git@${TANGOFLUX_REF}"

  "${VENV_PY}" -c "import torch, soundfile, tangoflux; print('[audio:setup] TangoFlux OK — torch', torch.__version__, 'mps:', torch.backends.mps.is_available())"
}

setup_acestep() {
  echo "[audio:setup] Setting up project-local ACE-Step 1.5 (Music, MLX) @ ${ACESTEP_REF} in ${ACESTEP_DIR}..."
  mkdir -p "${ACESTEP_DIR}"
  if [ ! -d "${ACESTEP_REPO_DIR}/.git" ]; then
    git init "${ACESTEP_REPO_DIR}"
    git -C "${ACESTEP_REPO_DIR}" remote add origin https://github.com/ACE-Music/ACE-Step-1.5.git
  fi
  if [ "$(git -C "${ACESTEP_REPO_DIR}" rev-parse HEAD 2>/dev/null || true)" != "${ACESTEP_REF}" ]; then
    git -C "${ACESTEP_REPO_DIR}" fetch --depth 1 origin "${ACESTEP_REF}"
    git -C "${ACESTEP_REPO_DIR}" checkout --detach FETCH_HEAD
  fi
  (
    cd "${ACESTEP_REPO_DIR}"
    UV_PYTHON="${PYTHON_BIN}" "${UV_BIN}" sync --python "${PYTHON_BIN}"
    "${UV_BIN}" run --python "${PYTHON_BIN}" python -c "import acestep; print('[audio:setup] ACE-Step 1.5 OK')"
  )
}

case "${MODE}" in
  tangoflux)
    setup_tangoflux
    ;;
  acestep)
    setup_acestep
    ;;
  all)
    setup_tangoflux
    setup_acestep
    ;;
  *)
    echo "Usage: $0 [all|tangoflux|acestep]" >&2
    exit 1
    ;;
esac

echo "[audio:setup] Done."
