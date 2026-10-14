---
name: dacapo-api
description: Operate a running DaCapo instance through its HTTP API and WebSocket - manage instances, templates, scheduler queues, settings, and updates. Use when controlling DaCapo programmatically/remotely or consuming its OpenAPI contract. Not for authoring DaCapo templates or adapters (use dacapo-adapter).
---

# DaCapo API Operator

Drive a running DaCapo instance through its HTTP API. DaCapo is a desktop launcher whose backend listens on port 48596.

## Discovery and auth

1. Fetch `GET http://127.0.0.1:48596/api/openapi.json` first. It is unauthenticated and the authoritative contract; if it disagrees with this skill, follow the contract.
2. If a previous call returns 401, DaCapo runs with an access token. Send it as `Authorization: Bearer <token>`; for the WebSocket use `?token=<token>` instead. Never guess the token: read `access_token` from `settings.yml` in DaCapo's working directory when locally accessible, otherwise ask the user.
3. Empty token means local mode with no auth - do not send an Authorization header.

## Operating workflow

Typical control sequence, each step via the endpoints listed in the contract:

1. Read/patch settings (`/api/settings`). Enabling LAN listening (`listen_remote`) requires a non-empty `access_token`; the server rejects the update otherwise.
2. Inspect templates (`/api/template*`), then create instances locally (`/api/instance/local`) or remotely (`/api/instance/remote`). A remote instance clones the template repository; creation is not instant.
3. Reorder instances (`/api/instance/order`) if display order matters.
4. Control scheduling: queue changes (`/api/scheduler/queue*`), scheduler on/off (`/api/scheduler/state`), cron (`/api/scheduler/cron`).
5. Instance updates go through `/api/updater/{instance_name}`; the app self-update check is a separate endpoint (`/api/app/check-update`).

## WebSocket events

Connect to `ws://<host>:48596/api/ws` for live state. The OpenAPI document does not describe the message protocol, so rely on this section:

- On connect the server sends a snapshot: one `queue` message per instance plus `state` messages for every instance and the global scheduler (`instance_name` empty, `state` = `running`/`pending`).
- Ongoing broadcasts use `type` discriminators: `queue` (task queue), `state` (instance/scheduler state), `log` (`content` holds appended output), `file_change` (`filename`, `timestamp`). All carry `instance_name`.
- The only client-to-server messages are confirmations: `{"type": "update_confirm_response" | "restart_confirm_response", "data": {"confirmed": true|false}}`. Anything else is ignored.

## Boundaries

- Manipulate state through the API, never by editing `instances/`, `repos/`, or `config/` files directly.
- Do not run mutating operations (queue changes, updates, settings writes) without the user requesting them.
