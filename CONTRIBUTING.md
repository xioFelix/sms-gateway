# Contributing

**English** | [简体中文](CONTRIBUTING.zh-CN.md)

## Rules

1. **Change files here, never on a device.** Then commit and deploy. Edits made on a phone are overwritten.
2. **No keys in git.** They go in the Surge profile or the iOS Keychain ([SECURITY.md](SECURITY.md)).
3. **Deploy only committed code** — `tools/deploy.sh` refuses anything else.
4. **Check before committing:** `tools/lint.sh && tools/test.sh` (add `--ui` when you touch the widget).
5. **Docs come in pairs:** `name.md` (English) and `name.zh-CN.md` (Chinese), updated in the same commit.

## Setup (once per clone)

```bash
git config core.hooksPath tools/hooks   # secret scan before every commit
git config core.quotepath false         # readable Chinese file names
printf '%s\n' your-domain.com 100.x.y.z >> .git/secret-patterns   # your own values; the scan blocks them
```

Optional, for UI tests and screenshots: `pip install playwright pillow && python3 -m playwright install chromium`.
ShellCheck is used when installed (CI always has it).

## Where things go

| You are changing | Folder | Deployed by |
|---|---|---|
| Something that runs in Surge | `iphone/surge/` | `deploy.sh ios` |
| A Scriptable script | `iphone/scriptable/` | `deploy.sh ios` |
| Something that runs on the gateway as root | `android/service.d/` | `deploy.sh android` |
| A helper run on a computer | `computer/` | — |

New file to install? Add a line to `tools/deploy.conf`. New Surge lines? Add them to
`iphone/surge/smsf-gateway.conf` with `YOUR_…_KEY` placeholders.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`, imperative, ≤ 72 characters.

- Types: `feat` `fix` `refactor` `perf` `docs` `test` `build` `ci` `chore`
- Scopes: `monitor` (smsf_gateway.js), `widget`, `sender`, `keys`, `firewall`, `watchdog`, `deploy`, `tests`, `docs`
- Add `!` and a `BREAKING CHANGE:` footer when a device needs a manual step after deploying.

```
fix(widget): keep chart tooltip inside the card
feat(monitor)!: read the SM4 key from the Surge argument

BREAKING CHANGE: add &sm4Key=... to the heartbeat line in the Surge profile.
```

## Versions

- **Scripts** have their own version in the header (`smsf_gateway.js v2.5`, `SmsF-网关小组件.js v3.2`).
  Bump the minor version for visible changes, the major version when the status-bridge format changes.
- **Releases** are date tags: `vYYYY.MM.DD`, then `.1`, `.2` … for more on the same day.
- `deployed/ios` and `deployed/android` are moved by `deploy.sh`. Do not move them by hand.

## Changelog

Add entries under **[Unreleased]** in both changelogs as you work: Added / Changed / Fixed / Removed / Security.
Anything that needs a manual step on a device is marked **Action required** and says exactly what to do.

## Language

| Area | Language |
|---|---|
| Text shown on devices, comments in `iphone/` and `android/` | Chinese |
| `tools/`, `tests/`, CI, commit messages | English |
| Markdown docs | both (English is the default) |

## Code style

- 2-space indent, LF, UTF-8, final newline (`.editorconfig`).
- Surge: one script, branches chosen by `argument=action=…`; always call `$done()`; time out every request.
- Scriptable: one self-contained file per script; keys from the Keychain; web pages must not scroll sideways at 320 px.
- Gateway scripts: POSIX `sh`, safe to run twice, log under `/data/adb/<name>/`.

## Images

- Screenshots and GIFs: `node tests/ui/build-pages.js && python3 tools/screenshots.py`.
  They use mock data only. Regenerate them when the widget or dashboard changes visibly.
- Architecture diagram: edit and run `python3 tools/architecture-diagram.py`. Use placeholders like
  `100.x.y.z`, never real addresses.
- Real screenshots: follow the redaction rules in [SECURITY.md](SECURITY.md#screenshots-you-add-yourself).

## Releasing

```bash
tools/lint.sh && tools/test.sh --ui
# move [Unreleased] entries under a new heading in both changelogs
git commit -am "docs: release v2026.12.20"
git tag v2026.12.20 && git push && git push --tags
tools/deploy.sh all && tools/deploy.sh status
```
