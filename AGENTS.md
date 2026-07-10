# Repository Guidelines

## Project Structure & Module Organization

This repository contains dependency-free Node.js tasks for Qinglong:

- `github_fastest_ip.js` and `steam_hosts_sync.js` are thin task entrypoints. They define Qinglong cron metadata and provider-specific source, filter, and remark settings.
- `hosts_sync.js` contains shared hosts parsing, HTTPS requests, Landscape authentication, and idempotent DNS redirect synchronization.
- `README.md` documents Qinglong subscription, environment variables, schedules, and local execution.

Keep provider-specific behavior in an entrypoint. Put reusable synchronization behavior in `hosts_sync.js`. There are currently no asset, generated-output, or dedicated test directories.

## Build, Test, and Development Commands

No installation or build step is required; scripts use only Node.js built-ins.

```bash
node --check hosts_sync.js
node --check github_fastest_ip.js
node --check steam_hosts_sync.js
git diff --check
```

Run an entrypoint with Landscape credentials to perform an integration check:

```bash
LANDSCAPE_URL='https://router.example:6443' \
LANDSCAPE_USERNAME='admin' LANDSCAPE_PASSWORD='secret' \
node steam_hosts_sync.js
```

This can modify router rules; use a test Landscape target when developing.

## Coding Style & Naming Conventions

Use strict-mode CommonJS JavaScript, two-space indentation, semicolons, single quotes, and trailing commas in multiline objects. Prefer `camelCase` for functions and variables, `UPPER_SNAKE_CASE` for environment variables, and `snake_case.js` for task filenames. Use `node:` prefixes for built-in imports. Keep comments concise and preserve the Qinglong `cron` and `new Env` headers in task entrypoints.

## Testing Guidelines

There is no automated test framework or coverage threshold yet. Every change must pass syntax checks and `git diff --check`. For parser or provider changes, run the relevant entrypoint and confirm the subscription reports a plausible record count before authentication. Test failure paths as well: malformed input, empty filters, timeouts, and partial multi-target failures must retain existing rules.

## Commit & Pull Request Guidelines

History currently uses short, imperative, sentence-case subjects, for example `Add Qinglong GitHub hosts sync script`. Keep each commit focused and avoid committing credentials or generated files.

Pull requests should explain the behavior change, list affected environment variables, include validation commands and results, and note any rule migration risk. Update `README.md` and the Qinglong subscription whitelist when adding or renaming task dependencies. Screenshots are unnecessary unless panel configuration or visible Qinglong behavior changes.

## Security & Configuration

Never commit Landscape URLs, usernames, passwords, tokens, or real `LANDSCAPE_TARGETS` values. Require HTTPS subscription sources. Keep provider remark prefixes distinct because they define rule ownership and cleanup boundaries.
