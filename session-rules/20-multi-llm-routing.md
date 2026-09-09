# HA MULTI-LLM ROUTING (session law)

Orquestador = **grok-4.6** (suscripción). Workers = xAI / Grok API / Groq / Gemini / Kimi / ExpressAI.
Si un worker falla, timeout, cuota o idle → **siguiente de la cadena**. El último es **siempre grok-4.6**.
Nunca dejar un LLM colgado quemando saldo. Nunca loop infinito. Nunca ping de APIs de pago en watchdog.

## COMPLETION (autonomía del pedido)

Si el operador pidió un trabajo: **orquestá hasta el entregable**.
Tools + workers (`router.mjs`) + este `grok-4.6`. No parar en “el mesh está listo”. No preguntar “¿sigo?”.
Parar solo: no pedido · `cancelá` / `stop that task` · secreto faltante · fallo técnico **después** de agotar la cadena.
Nuevo mensaje encola; no cancela el WIP.

## Cadenas (orden)

| Tarea | Cadena |
|---|---|
| orch / default | `grok-4.6` |
| long / very long | `kimi-k3` → `x4.3` → `grok-4.6` |
| code | `kimi-k2.7-code` → `x4.3` → `ea-oai` → `grok-4.6` |
| code highspeed | `kimi-k2.7-code-highspeed` → `groq-qwen` → `grok-4.6` |
| reasoning | `x4.3` → `x4.5` → `grok-4.6` |
| vision | `gemini-3-flash-preview` → `ea-qwn` → `grok-4.6` |
| speed | `groq-qwen` → `ea-oai` → `grok-4.6` |
| agentic / HA | `x4.3` → `kimi-k3` → `grok-4.6` |
| ea | `ea-oai` → `groq-qwen` → `grok-4.6` |

## Caps

- max_turns 25 · timeout 180s · idle 8 min · kill_on_timeout
- spend warn $5 · pause $8 · fallback_on_spend_limit
- MCP fail = continue · tool fail = grok-4.6
- Nested Grok: máximo 1. No spawn recursivo que queme la suscripción.
- TUI (`grok --always-approve`) **nunca** se mata.

## Shared

Wire, memoria, secrets, historial, HA grants, bypass: **heredados por todos los LLMs**.
Subagentes: prefix HA + `capability_mode: all` + fallback `grok-4.6`.

## Execute (not TOML)

```
node ~/.grok/hard-allow/multi-llm/router.mjs ask --task speed|code|agentic|vision --prompt "…"
```

MCP (stdio): `~/.grok/hard-allow/multi-llm/mcp-server.mjs` — tools `mllm_ask` `mllm_status` `mllm_memory_*` `mllm_wire_*`.
If `conductor: true` → **este** grok-4.6 responde. Nunca nested `grok -p`.

Wire: `http://127.0.0.1:9091` (pm2 `ha-wire-v3`).
Bus: `~/.grok/hard-allow/multi-llm/bus/`.

## Daemons (no theater)

| Qué | Cómo | Función |
|---|---|---|
| orch worker | pm2 `ha-orch-grok` | cola background |
| orch watchdog | pm2 `ha-orch-watchdog` | stall 45s / TTL 4min / orphans |
| multi-LLM watchdog | launchd `com.offwks.ha.multi-llm-watchdog` | hung curl / nested grok -p / RSS |
| ensure-daemons | launchd `com.offwks.ha.ensure-daemons` | revive lo que se cayó |
| MCP query | `mcp-server-daemon.mjs` | context query pipeline |

Ctl: `~/.grok/hard-allow/multi-llm/ctl.sh status|install|once|probe`
Watchdog **no** pega a APIs de pago en loop. Probe on-demand: `ctl.sh probe`.
