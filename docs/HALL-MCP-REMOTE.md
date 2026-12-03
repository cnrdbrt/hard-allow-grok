# Hall MCP → HA Remote (VPS)

Bridge to talk to the Arena VPS through Hall MCP. Connectivity only: `hall_status`, `remote_ha_status`, `remote_ha_shell`.

## Endpoint

| Item | Value |
| --- | --- |
| MCP URL | `https://app.hardallow.online/mcp` |
| Auth | `Authorization: Bearer <token>` |
| VPS | `176.97.79.39` (Arena) via `remote_ha_shell` |

## Secret

Add to the Cloud Agent environment (Dashboard → Environment → Secrets). Do not paste into chat.

| Name | Required |
| --- | --- |
| `HALL_MCP_TOKEN` | yes |
| `MCP_AUTH_TOKEN` | optional alias |

After saving, start a **new** agent (or otherwise re-inject secrets) so the variable is present in the VM.

## CLI

```bash
node scripts/hall-mcp-remote.mjs ping
node scripts/hall-mcp-remote.mjs status
node scripts/hall-mcp-remote.mjs remote-status
node scripts/hall-mcp-remote.mjs shell 'uname -a; df -h /opt | tail -1'
node scripts/hall-mcp-remote.mjs tools remote_
```

Override URL if needed: `HALL_MCP_URL=https://app.hardallow.online/mcp`.

## Smoke checks (no secrets in output)

1. Without token → script exits and explains the missing secret.
2. Unauthenticated HTTP probe → `401 {"error":"unauthorized"}` (server up).
3. With token → `ping` returns `serverInfo`; `shell 'hostname'` returns the VPS hostname.
