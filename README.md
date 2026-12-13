<p align="center">
  <img src="./assets/yinla-readme-splash-compact.png" alt="YINLA — weather, translation, baseball, and earthquake information in Discord" width="100%" />
</p>

<!-- README-I18N:START -->

**English** | [繁體中文（台灣）](./README.zh-TW.md)

<!-- README-I18N:END -->

# YINLA

> A Taiwan-focused Discord information assistant for communities that want useful public information, timely alerts, and everyday utilities in one place.

[![Discord](https://img.shields.io/discord/1031159028505641011?color=5865F2&label=Discord&logo=discord&logoColor=white&style=flat-square)](https://discord.gg/mnCHdBbh65)
[![License: GPL v3](https://img.shields.io/badge/License-GPL%20v3-blue.svg?style=flat-square)](./License)
[![Runtime](https://img.shields.io/badge/runtime-Node.js%2026%20LTS-111111?style=flat-square)](./package.json)

YINLA brings Taiwan-centric information services into Discord. Use it to look up weather and disaster information, follow CPBL games, check transport and local services, translate text, and configure server notifications. It is designed for both people using the public bot and communities that want to run their own instance.

## What YINLA does

| Area | Highlights |
| --- | --- |
| Weather and safety | CWA weather summaries, station data, UV index, radar imagery, typhoon information, earthquake reports, and weather alerts. |
| Community notifications | Configurable weather-alert AI summaries, earthquake reports, CPC fuel-price updates, and welcome messages. |
| Sports | Live CPBL scores, standings, and detailed game views. |
| Everyday Taiwan services | YouBike availability, Taipei Metro operating status, public-restroom lookup, and CPC fuel prices. |
| Utilities | Slash-command translation, message-context translation to Chinese, English, Japanese, or Korean, Discord profile tools, and issue reporting. |

## Use the public bot

1. [Invite YINLA to your Discord server](https://discord.com/oauth2/authorize?client_id=914150570250625044&permissions=19456&integration_type=0&scope=applications.commands+bot).
2. Run `/help` in a channel and choose a category to browse the available commands.
3. For notifications, ask a server administrator to configure the relevant `/setup-*` command.

Need help or want to report a problem? Join the [support server](https://discord.gg/mnCHdBbh65) or open an [issue](https://github.com/YINLA-TEAM/YINLA/issues).

## Command guide

Discord presents localized command names when Traditional Chinese (Taiwan) is selected. The command identifiers below are the canonical names used by the API.

| Task | Commands |
| --- | --- |
| Get started and Discord utilities | `/help`, `/invite`, `/bot-info`, `/server-info`, `/user-info`, `getAvatar` (user menu), `/report` |
| Weather, disasters, and alerts | `/weather_tool`, `/weather_station`, `/weather_alert`, `/earthquake_report`, `/radar`, `/typhoon`, `/uv` |
| CPBL | `/cpbl_score`, `/cpbl_standing`, `/cpbl_game` |
| Translation | `/translator` and the message context-menu translators |
| Transport and local information | `/youbike`, `/mrt-trtc`, `/restroom`, `/cpc_oil` |
| Server setup | `/setup-weather-alert`, `/setup-eqchannel`, `/setup-cpcchannel`, `/setup-welcome` |

### Notifications and privacy

Only server administrators can configure subscriptions. The bot needs View Channel, Send Messages and Embed Links at each destination. Grant Manage Roles separately only for automatic welcome roles. Place the bot above the chosen role. Managed roles, @everyone and administrator roles are ineligible.

Weather notifications include the official CWA message even when a server opts in to AI summaries. Only official alert data goes to the configured LiteLLM proxy. Missing or failed summaries leave the original available. Never rely on this bot as the only source of emergency information.

Translation sends the selected text to an unofficial Google endpoint. Discord replies are private to the requester. Do not submit confidential or unauthorized content. Reports send the submitted title and body to the bot maintainers' configured Discord channel. For security issues use [private disclosure](SECURITY.md). See the [translation decision](docs/translation.md).

For abuse investigation and troubleshooting, private operator channels can receive the invoking user's Discord ID, server name and ID, channel, command and interaction IDs, command name, time, build and filtered error diagnostics. Operational embeds exclude arguments, message text and translation content. Operators must restrict readers and define retention and deletion procedures. See the [operator checklist](docs/maintenance/operations.md).

## Self-hosting and development

Use Node.js 26.15.0 LTS and npm 11.21.3. Node 24.24.0 is the tested fallback. The npm lock is authoritative. Use a clean, credential-free development environment for dependency review and tests.

```sh
npm ci --ignore-scripts --no-audit
npm run check:syntax
npm run lint
npm run coverage
npm audit
npm run preflight
```

Preflight loads the command registry without connecting. Tests use local fixtures and Git history including release tags. Update [the registry](src/registry.json) when adding or moving commands, components or events. Read [CI and release operations](docs/ci-release.md) before updating a dependency.

See the [contributor guide](CONTRIBUTING.md), [development entry point](AGENTS.md), [architecture](ARCHITECTURE.md) and [changelog](CHANGELOG.md). Use a complete Git history, release tags and jq.

For an approved staging run, copy [.env.example](.env.example) to a private .env and supply a **separate** application, token and test database. Enable Server Members Intent for welcomes. Message Content Intent is unnecessary for a [message context command](https://docs.discord.com/developers/events/gateway#message-content-intent). Set the provider keys needed for testing. Run `npm start` only when global command registration and scheduled jobs for that application are intended.

```sh
git archive HEAD | docker build --platform linux/amd64 -t yinla:review -
docker run --rm --network none --cap-drop ALL yinla:review node src/preflight.js
```

Use the [deployment, migration and rollback checklist](docs/maintenance/operations.md) before operating an instance. Keep .env, runtime caches and logs private. See also the [research roadmap in Traditional Chinese](docs/maintenance/roadmap.md).

## License

YINLA is distributed under the [GNU General Public License v3.0](./License).

## Credits

Created and maintained by [YinCheng](https://github.com/YinCheng0106).
