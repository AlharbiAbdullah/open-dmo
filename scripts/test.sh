#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

# Resolve version-manager shims (e.g. mise) before switching HOME/XDG so child
# npm/node calls do not re-enter shims without the caller's trust state.
if [[ "$(command -v npm 2>/dev/null || true)" == */mise/shims/npm ]]; then
    NODE_BIN_DIR="$(dirname "$(node -p 'process.execPath')")"
    export PATH="${NODE_BIN_DIR}:${PATH}"
fi

# Isolate every test run inside a fresh scratch HOME and agent dirs so tests
# never see or touch live credentials under the caller's ~/.open-dmo or ~/.pi.
TEST_HOME="$(mktemp -d "${TMPDIR:-/tmp}/opendmo-test-home.XXXXXX")"
cleanup() {
    rm -rf "$TEST_HOME"
}
trap cleanup EXIT

mkdir -p \
    "$TEST_HOME/.config" \
    "$TEST_HOME/.local/share" \
    "$TEST_HOME/.local/state" \
    "$TEST_HOME/.cache" \
    "$TEST_HOME/.open-dmo/agent/sessions" \
    "$TEST_HOME/.pi/agent/sessions" \
    "$TEST_HOME/.npm"

export HOME="$TEST_HOME"
export USERPROFILE="$TEST_HOME"
export XDG_CONFIG_HOME="$TEST_HOME/.config"
export XDG_DATA_HOME="$TEST_HOME/.local/share"
export XDG_STATE_HOME="$TEST_HOME/.local/state"
export XDG_CACHE_HOME="$TEST_HOME/.cache"
export OPENDMO_CODING_AGENT_DIR="$TEST_HOME/.open-dmo/agent"
export OPENDMO_CODING_AGENT_SESSION_DIR="$TEST_HOME/.open-dmo/agent/sessions"
export PI_CODING_AGENT_DIR="$TEST_HOME/.pi/agent"
export PI_CODING_AGENT_SESSION_DIR="$TEST_HOME/.pi/agent/sessions"
export npm_config_cache="$TEST_HOME/.npm"

# Skip local LLM tests (ollama, lmstudio)
export PI_NO_LOCAL_LLM=1

# Unset API keys (see packages/ai/src/env-api-keys.ts)
unset ANTHROPIC_API_KEY
unset ANTHROPIC_OAUTH_TOKEN
unset ANT_LING_API_KEY
unset NVIDIA_API_KEY
unset OPENAI_API_KEY
unset AZURE_OPENAI_API_KEY
unset DEEPSEEK_API_KEY
unset GEMINI_API_KEY
unset GOOGLE_CLOUD_API_KEY
unset GROQ_API_KEY
unset CEREBRAS_API_KEY
unset XAI_API_KEY
unset OPENROUTER_API_KEY
unset ZAI_API_KEY
unset ZAI_CODING_CN_API_KEY
unset MISTRAL_API_KEY
unset MINIMAX_API_KEY
unset MINIMAX_CN_API_KEY
unset MOONSHOT_API_KEY
unset KIMI_API_KEY
unset HF_TOKEN
unset FIREWORKS_API_KEY
unset TOGETHER_API_KEY
unset AI_GATEWAY_API_KEY
unset OPENCODE_API_KEY
unset CLOUDFLARE_API_KEY
unset CLOUDFLARE_ACCOUNT_ID
unset CLOUDFLARE_GATEWAY_ID
unset XIAOMI_API_KEY
unset XIAOMI_TOKEN_PLAN_CN_API_KEY
unset XIAOMI_TOKEN_PLAN_AMS_API_KEY
unset XIAOMI_TOKEN_PLAN_SGP_API_KEY
unset COPILOT_GITHUB_TOKEN
unset GH_TOKEN
unset GITHUB_TOKEN
unset GOOGLE_APPLICATION_CREDENTIALS
unset GOOGLE_CLOUD_PROJECT
unset GCLOUD_PROJECT
unset GOOGLE_CLOUD_LOCATION
unset AWS_PROFILE
unset AWS_ACCESS_KEY_ID
unset AWS_SECRET_ACCESS_KEY
unset AWS_SESSION_TOKEN
unset AWS_REGION
unset AWS_DEFAULT_REGION
unset AWS_BEARER_TOKEN_BEDROCK
unset AWS_CONTAINER_CREDENTIALS_RELATIVE_URI
unset AWS_CONTAINER_CREDENTIALS_FULL_URI
unset AWS_WEB_IDENTITY_TOKEN_FILE
unset BEDROCK_EXTENSIVE_MODEL_TEST

echo "Running tests without API keys in isolated scratch home..."
npm test
