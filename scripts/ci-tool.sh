#!/usr/bin/env bash
# Linux x86_64 GitHub-hosted runners only. Verify the release asset before extraction.
set -euo pipefail

case "$1" in
  actionlint)
    asset=rhysd/actionlint/releases/download/v1.7.12/actionlint_1.7.12_linux_amd64.tar.gz
    digest=8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8
    ;;
  zizmor)
    asset=zizmorcore/zizmor/releases/download/v1.33.1/zizmor-x86_64-unknown-linux-gnu.tar.gz
    digest=3e6a301c7a820a2501915f5a9de8c0486da82bdec7965f068477538a98743d43
    ;;
  gitleaks)
    asset=gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz
    digest=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb
    ;;
  trivy)
    asset=aquasecurity/trivy/releases/download/v0.77.0/trivy_0.77.0_Linux-64bit.tar.gz
    digest=c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6
    ;;
  *) echo "Unknown tool" >&2; exit 1 ;;
esac

dir=$(mktemp -d)
trap 'rm -rf -- "$dir"' EXIT
curl --proto '=https' --proto-redir '=https' --fail --silent --show-error --location \
  --max-time 120 --retry 2 "https://github.com/$asset" --output "$dir/tool.tar.gz"
printf '%s  %s\n' "$digest" "$dir/tool.tar.gz" | sha256sum --check
tar --extract --gzip --file "$dir/tool.tar.gz" --directory "$dir" --no-same-owner "$1"
"$dir/$1" "${@:2}"
