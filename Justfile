set shell := ["bash", "-euo", "pipefail", "-c"]

default:
    @just --list

build:
    npm run build

test:
    nix shell nixpkgs#chromium -c bash -c 'IRON_CHROMIUM="$(command -v chromium)" npm test'

browser-tests-software:
    nix shell nixpkgs#chromium -c bash -c 'IRON_CHROMIUM="$(command -v chromium)" IRON_WEBGPU=swiftshader npm test'

gpu-info:
    @bifrost-gpu vulkaninfo --summary
    @bifrost-gpu vulkaninfo | rg -C 3 -i 'deviceName|driverName|deviceType|conformanceVersion'

firefox-webgpu:
    nix shell nixpkgs#firefox nixpkgs#geckodriver -c node scripts/firefox-webgpu-check.mjs

evidence-p3: build
    nix shell nixpkgs#chromium nixpkgs#ffmpeg -c bash -c 'IRON_CHROMIUM="$(command -v chromium)" IRON_WEBGPU=swiftshader npm run evidence:p3'
