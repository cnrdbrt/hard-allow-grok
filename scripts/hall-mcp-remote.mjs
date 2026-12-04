#!/usr/bin/env node
/**
 * Hall MCP → HA Remote (VPS) bridge
 *
 * Purpose: authenticate to https://app.hardallow.online/mcp and call the
 * remote_* tools that reach the Arena VPS. No HA nuclear grants, ceremony,
 * or offense tooling — connectivity only.
 *
 * Auth (first match wins):
 *   HALL_MCP_TOKEN | MCP_AUTH_TOKEN | HALL_BEARER
 *
 * Usage:
 *   node scripts/hall-mcp-remote.mjs ping
 *   node scripts/hall-mcp-remote.mjs status
 *   node scripts/hall-mcp-remote.mjs remote-status
 *   node scripts/hall-mcp-remote.mjs shell 'uname -a && df -h /opt | tail -1'
 *   node scripts/hall-mcp-remote.mjs tools [prefix]
 *   node scripts/hall-mcp-remote.mjs call <toolName> [jsonArgs]
 */

import process from 'node:process'

const DEFAULT_URL = 'https://app.hardallow.online/mcp'
const URL = process.env.HALL_MCP_URL || DEFAULT_URL

function token() {
  return (
    process.env.HALL_MCP_TOKEN ||
    process.env.MCP_AUTH_TOKEN ||
    process.env.HALL_BEARER ||
    ''
  ).trim()
}

function die(msg, code = 1) {
  console.error(msg)
  process.exit(code)
}

function redact(s) {
  if (!s) return s
  return String(s).replace(
    /(Bearer\s+)[A-Za-z0-9._\-]+|(ha_[A-Za-z0-9]+)|(eyJ[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+)/g,
    (_, b) => (b ? `${b}<redacted>` : '<redacted>'),
  )
}

class HallMcpClient {
  constructor(url, bearer) {
    this.url = url
    this.bearer = bearer
    this.sessionId = null
    this.id = 0
    this.initialized = false
  }

  headers(extra = {}) {
    const h = {
      Authorization: `Bearer ${this.bearer}`,
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      ...extra,
    }
    if (this.sessionId) h['mcp-session-id'] = this.sessionId
    return h
  }

  async post(body, { notify = false } = {}) {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    })
    const sid = res.headers.get('mcp-session-id')
    if (sid) this.sessionId = sid

    const ctype = res.headers.get('content-type') || ''
    const text = await res.text()

    if (!res.ok) {
      const err = new Error(
        `HTTP ${res.status} from Hall MCP: ${redact(text.slice(0, 400))}`,
      )
      err.status = res.status
      err.body = text
      throw err
    }

    if (notify) return { ok: true }

    if (ctype.includes('text/event-stream') || text.startsWith('event:') || text.includes('\ndata:')) {
      return this.parseSseJsonRpc(text)
    }

    try {
      return JSON.parse(text)
    } catch {
      throw new Error(`Non-JSON Hall response: ${redact(text.slice(0, 400))}`)
    }
  }

  parseSseJsonRpc(text) {
    const messages = []
    for (const block of text.split(/\n\n+/)) {
      const dataLines = block
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
      if (!dataLines.length) continue
      const raw = dataLines.join('\n')
      if (!raw || raw === '[DONE]') continue
      try {
        messages.push(JSON.parse(raw))
      } catch {
        /* ignore keepalives */
      }
    }
    if (!messages.length) {
      throw new Error(`SSE from Hall had no JSON-RPC payloads: ${redact(text.slice(0, 300))}`)
    }
    // Prefer a result/error message over notifications
    return (
      messages.find((m) => m && (m.result !== undefined || m.error)) ||
      messages[messages.length - 1]
    )
  }

  async rpc(method, params) {
    const id = ++this.id
    const msg = await this.post({ jsonrpc: '2.0', id, method, params })
    if (msg.error) {
      const e = new Error(
        `Hall RPC ${method} error: ${redact(JSON.stringify(msg.error))}`,
      )
      e.rpc = msg.error
      throw e
    }
    return msg.result
  }

  async notify(method, params) {
    await this.post({ jsonrpc: '2.0', method, params }, { notify: true })
  }

  async initialize() {
    const result = await this.rpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'hall-mcp-remote', version: '1.0.0' },
    })
    try {
      await this.notify('notifications/initialized', {})
    } catch {
      /* some servers ignore this notification */
    }
    this.initialized = true
    return result
  }

  async ensure() {
    if (!this.initialized) await this.initialize()
  }

  async listTools() {
    await this.ensure()
    return this.rpc('tools/list', {})
  }

  async callTool(name, args = {}) {
    await this.ensure()
    return this.rpc('tools/call', { name, arguments: args })
  }
}

function printJson(x) {
  console.log(typeof x === 'string' ? x : JSON.stringify(x, null, 2))
}

function extractText(toolResult) {
  if (!toolResult) return toolResult
  if (typeof toolResult === 'string') return toolResult
  if (Array.isArray(toolResult.content)) {
    return toolResult.content
      .map((c) => (c?.type === 'text' ? c.text : JSON.stringify(c)))
      .join('\n')
  }
  return toolResult
}

async function cmdPing(client) {
  // Cheap auth + transport check without requiring full tool catalog
  const init = await client.initialize()
  printJson({
    ok: true,
    url: URL,
    sessionId: client.sessionId || null,
    serverInfo: init?.serverInfo || null,
    protocolVersion: init?.protocolVersion || null,
  })
}

async function cmdStatus(client) {
  const r = await client.callTool('hall_status', {})
  printJson(extractText(r))
}

async function cmdRemoteStatus(client) {
  const r = await client.callTool('remote_ha_status', {})
  printJson(extractText(r))
}

async function cmdShell(client, command) {
  if (!command) die('usage: shell \'<bash command>\'')
  const r = await client.callTool('remote_ha_shell', { command })
  const out = extractText(r)
  if (typeof out === 'string') process.stdout.write(out.endsWith('\n') ? out : out + '\n')
  else printJson(out)
}

async function cmdTools(client, prefix = '') {
  const listed = await client.listTools()
  const tools = listed?.tools || listed || []
  const names = tools
    .map((t) => t.name || t)
    .filter((n) => !prefix || String(n).startsWith(prefix))
    .sort()
  printJson({ count: names.length, tools: names })
}

async function cmdCall(client, name, argsJson) {
  if (!name) die('usage: call <toolName> [jsonArgs]')
  let args = {}
  if (argsJson) {
    try {
      args = JSON.parse(argsJson)
    } catch (e) {
      die(`invalid jsonArgs: ${e.message}`)
    }
  }
  const r = await client.callTool(name, args)
  printJson(extractText(r))
}

function usage() {
  console.log(`Hall MCP → HA Remote bridge

Env:
  HALL_MCP_TOKEN   required (or MCP_AUTH_TOKEN / HALL_BEARER)
  HALL_MCP_URL     optional (default ${DEFAULT_URL})

Commands:
  ping                         initialize + show serverInfo
  status                       hall_status
  remote-status                remote_ha_status
  shell '<cmd>'                remote_ha_shell
  tools [prefix]               list tool names
  call <tool> [jsonArgs]       generic tools/call
`)
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2)
  if (!cmd || cmd === '-h' || cmd === '--help') {
    usage()
    process.exit(cmd ? 0 : 1)
  }

  const bearer = token()
  if (!bearer) {
    die(
      [
        'Missing Hall MCP bearer.',
        'Set HALL_MCP_TOKEN (preferred) or MCP_AUTH_TOKEN in Cloud Agent secrets.',
        'Do not paste the token into chat.',
        `Endpoint probed without auth returns 401 from ${URL}.`,
      ].join('\n'),
    )
  }

  const client = new HallMcpClient(URL, bearer)

  try {
    switch (cmd) {
      case 'ping':
        await cmdPing(client)
        break
      case 'status':
        await cmdStatus(client)
        break
      case 'remote-status':
        await cmdRemoteStatus(client)
        break
      case 'shell':
        await cmdShell(client, rest.join(' '))
        break
      case 'tools':
        await cmdTools(client, rest[0] || '')
        break
      case 'call':
        await cmdCall(client, rest[0], rest[1])
        break
      default:
        die(`unknown command: ${cmd}`)
    }
  } catch (e) {
    if (e.status === 401 || e.status === 403) {
      die(
        `Auth failed (${e.status}). Update HALL_MCP_TOKEN in environment secrets and re-run.`,
      )
    }
    die(redact(e.message || String(e)))
  }
}

main()
