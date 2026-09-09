#!/usr/bin/env node
/**
 * mcp-context-query-pipeline.mjs
 * MCP server for context-aware query processing
 *
 * Provides:
 * - Context graph builder and navigator
 * - Query pipeline with semantic enrichment
 * - Cross-LLM context propagation
 * - Real-time query streaming
 *
 * Runs as: node mcp-context-query-pipeline.mjs
 */

import { EventEmitter } from 'node:events'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { join } from 'node:path'
import { homedir } from 'node:os'

const HOME = homedir()
const HA_DIR = join(HOME, '.grok', 'hard-allow')
const CONTEXT_DB = join(HA_DIR, 'context-graph.json')
const CONTEXT_NODE_STATE = join(HOME, '.grok', 'context-nodes', 'state.json')
const CONTEXT_NODE_GRAPH = join(HOME, '.grok', 'context-nodes', 'graph.jsonl')
const QUERY_LOG = join(HA_DIR, 'query-log.jsonl')
const HTTP_HOST = '127.0.0.1'
const HTTP_PORT = Number(process.env.MCP_CONTEXT_HTTP_PORT || process.env.MCP_HEALTH_PORT || 9998)
const TCP_PORT = Number(process.env.MCP_CONTEXT_TCP_PORT || 9999)
const SOCKET_PATH = process.env.MCP_CONTEXT_SOCKET || join(HA_DIR, 'mcp.sock')

function ensureDir(path) {
  mkdirSync(path, { recursive: true })
}

function safeJsonParse(text, fallback = null) {
  try {
    return JSON.parse(text)
  } catch {
    return fallback
  }
}

function cloneRedacted(value, key = '') {
  const sensitive = /token|secret|password|key|apikey|oauth/i
  if (typeof value === 'string') {
    return sensitive.test(key) && value.length > 8 ? `${value.slice(0, 4)}***REDACTED***` : value
  }
  if (Array.isArray(value)) return value.map((item) => cloneRedacted(item, key))
  if (!value || typeof value !== 'object') return value
  const out = {}
  for (const [childKey, childValue] of Object.entries(value)) {
    out[childKey] = sensitive.test(childKey) ? cloneRedacted(String(childValue), childKey) : cloneRedacted(childValue, childKey)
  }
  return out
}

function stringifyNodeContent(id, node) {
  if (typeof node.content === 'string' && node.content.length > 0) return node.content
  return JSON.stringify({ id, ...cloneRedacted(node) })
}

function normalizeNode(id, node, source = 'context-graph') {
  return {
    id,
    type: node.type || node._type || 'context',
    content: stringifyNodeContent(id, node),
    metadata: {
      ...(node.metadata || {}),
      label: node._label || node.label || node.metadata?.label,
      tags: node.tags || node.metadata?.tags || [],
      capabilities: node.capabilities || node.metadata?.capabilities || [],
      source,
    },
    embeddings: node.embeddings || [],
    created: node.created || node._timestamp || node.metadata?.created || new Date().toISOString(),
    accessed: node.accessed || new Date().toISOString(),
    accessCount: node.accessCount || 0,
    relevanceScore: node.relevanceScore || node.weight || 1.0,
    llmContext: node.llmContext || {},
  }
}

// ─────────────────────────────────────────────────────────────
// Context Graph Builder
// ─────────────────────────────────────────────────────────────

class ContextGraphBuilder extends EventEmitter {
  constructor() {
    super()
    this.nodes = new Map()
    this.edges = new Map()
    this.metadata = {
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
      version: '1.0.0',
      nodeCount: 0,
      edgeCount: 0,
    }
    this.loadGraph()
  }

  loadGraph() {
    this.nodes.clear()
    this.edges.clear()

    if (existsSync(CONTEXT_DB)) {
      try {
        const data = JSON.parse(readFileSync(CONTEXT_DB, 'utf8'))
        const nodes = Array.isArray(data.nodes) ? data.nodes : Object.entries(data.nodes || {}).map(([id, node]) => ({ id, ...node }))
        nodes.forEach((n) => {
          if (n?.id) this.nodes.set(n.id, normalizeNode(n.id, n))
        })
        data.edges?.forEach((e) => this.edges.set(`${e.from}-${e.to}`, e))
        this.metadata = data.metadata || this.metadata
      } catch (e) {
        console.error('Failed to load context graph:', e.message)
      }
    }

    this.loadContextNodeRegistry()
  }

  loadContextNodeRegistry() {
    if (existsSync(CONTEXT_NODE_STATE)) {
      try {
        const state = JSON.parse(readFileSync(CONTEXT_NODE_STATE, 'utf8'))
        for (const [id, node] of Object.entries(state.nodes || {})) {
          this.nodes.set(id, normalizeNode(id, node, 'context-nodes'))
        }
        this.metadata = {
          ...this.metadata,
          contextNodeState: CONTEXT_NODE_STATE,
          contextNodeCount: Object.keys(state.nodes || {}).length,
          contextNodeTimestamp: state.timestamp || null,
        }
      } catch (e) {
        console.error('Failed to load context node registry:', e.message)
      }
    }

    if (existsSync(CONTEXT_NODE_GRAPH)) {
      try {
        const lines = readFileSync(CONTEXT_NODE_GRAPH, 'utf8').split(/\r?\n/)
        for (const line of lines) {
          if (!line.trim()) continue
          const edge = safeJsonParse(line)
          if (edge?.from && edge?.to) {
            this.edges.set(`${edge.from}-${edge.to}`, {
              from: edge.from,
              to: edge.to,
              relation: edge.relation || edge.type || 'related',
              weight: edge.weight || 1.0,
              created: edge.created || new Date().toISOString(),
              metadata: edge,
            })
          }
        }
      } catch (e) {
        console.error('Failed to load context node graph:', e.message)
      }
    }
  }

  saveGraph() {
    ensureDir(HA_DIR)
    const graph = {
      nodes: Array.from(this.nodes.values()),
      edges: Array.from(this.edges.values()),
      metadata: {
        ...this.metadata,
        updated: new Date().toISOString(),
        nodeCount: this.nodes.size,
        edgeCount: this.edges.size,
      },
    }
    writeFileSync(CONTEXT_DB, JSON.stringify(graph, null, 2))
  }

  addNode(id, data) {
    const node = {
      id,
      type: data.type || 'context',
      content: data.content || '',
      metadata: data.metadata || {},
      embeddings: data.embeddings || [],
      created: new Date().toISOString(),
      accessed: new Date().toISOString(),
      relevanceScore: data.relevanceScore || 1.0,
      llmContext: data.llmContext || {},
    }
    this.nodes.set(id, node)
    this.emit('nodeAdded', node)
    return node
  }

  addEdge(from, to, relation, weight = 1.0) {
    const edgeId = `${from}-${to}`
    const edge = {
      from,
      to,
      relation,
      weight,
      created: new Date().toISOString(),
      metadata: {},
    }
    this.edges.set(edgeId, edge)
    this.emit('edgeAdded', edge)
    return edge
  }

  getNode(id) {
    return this.nodes.get(id)
  }

  getRelated(nodeId, depth = 1) {
    const related = []
    const visited = new Set()
    const queue = [{ id: nodeId, depth: 0 }]

    while (queue.length > 0) {
      const { id, depth: currentDepth } = queue.shift()
      if (visited.has(id) || currentDepth > depth) continue

      visited.add(id)
      const node = this.getNode(id)
      if (node) related.push(node)

      const outgoing = Array.from(this.edges.values()).filter((e) => e.from === id)
      outgoing.forEach((e) => {
        if (!visited.has(e.to)) {
          queue.push({ id: e.to, depth: currentDepth + 1 })
        }
      })
    }

    return related
  }

  updateAccess(nodeId) {
    const node = this.getNode(nodeId)
    if (node) {
      node.accessed = new Date().toISOString()
      node.accessCount = (node.accessCount || 0) + 1
    }
  }
}

// ─────────────────────────────────────────────────────────────
// Query Pipeline
// ─────────────────────────────────────────────────────────────

class QueryPipeline extends EventEmitter {
  constructor(contextGraph) {
    super()
    this.graph = contextGraph
    this.queryCache = new Map()
    this.stats = {
      totalQueries: 0,
      totalCacheHits: 0,
      totalLatency: 0,
      avgLatency: 0,
    }
  }

  async process(query, options = {}) {
    const queryId = `q-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
    const startTime = Date.now()

    try {
      // Log query
      this.logQuery(queryId, query, options)

      // Check cache
      const cacheKey = this.getCacheKey(query, options)
      if (this.queryCache.has(cacheKey)) {
        this.stats.totalCacheHits++
        return {
          queryId,
          cached: true,
          result: this.queryCache.get(cacheKey),
          duration: Date.now() - startTime,
        }
      }

      // Pipeline stages
      const enriched = this.enrichQuery(query, options)
      const contextRelevant = this.findRelevantContext(enriched)
      const ranked = this.rankResults(contextRelevant, enriched)
      const formatted = this.formatResults(ranked)

      // Cache and return
      this.queryCache.set(cacheKey, formatted)
      const duration = Date.now() - startTime

      this.stats.totalQueries++
      this.stats.totalLatency += duration
      this.stats.avgLatency = this.stats.totalLatency / this.stats.totalQueries

      const result = {
        queryId,
        cached: false,
        query: enriched,
        results: formatted,
        duration,
        contextUsed: contextRelevant.length,
      }

      this.emit('queryCompleted', result)
      return result
    } catch (error) {
      this.emit('queryError', { queryId, error: error.message })
      return {
        queryId,
        error: error.message,
        duration: Date.now() - startTime,
      }
    }
  }

  enrichQuery(query, options) {
    return {
      original: String(query || ''),
      normalized: String(query || '').toLowerCase().trim(),
      llmContext: options.llmContext || {},
      userId: options.userId || 'anonymous',
      sessionId: options.sessionId || 'default',
      timestamp: new Date().toISOString(),
      tags: options.tags || [],
      capabilities: options.capabilities || [],
      type: options.type || null,
      limit: Number(options.limit || options.k || 10),
    }
  }

  findRelevantContext(enrichedQuery) {
    const results = []
    const threshold = enrichedQuery.normalized ? 0.12 : 0

    for (const node of this.graph.nodes.values()) {
      if (!this.matchesFilters(enrichedQuery, node)) continue
      const score = this.calculateRelevance(enrichedQuery, node)
      if (score >= threshold) {
        results.push({
          node,
          score,
          relatedNodes: this.graph.getRelated(node.id, 1),
        })
      }
    }

    return results.sort((a, b) => b.score - a.score).slice(0, Math.max(1, enrichedQuery.limit || 10))
  }

  matchesFilters(query, node) {
    if (query.type && node.type !== query.type && node.metadata?.type !== query.type) return false
    const nodeTags = new Set([...(node.metadata?.tags || []), ...(node.tags || [])].map((t) => String(t).toLowerCase()))
    const nodeCaps = new Set(
      [...(node.metadata?.capabilities || []), ...(node.capabilities || [])].map((c) => String(c).toLowerCase()),
    )

    if (query.tags?.length && !query.tags.every((tag) => nodeTags.has(String(tag).toLowerCase()))) return false
    if (query.capabilities?.length && !query.capabilities.every((cap) => nodeCaps.has(String(cap).toLowerCase()))) {
      return false
    }

    return true
  }

  calculateRelevance(query, node) {
    let score = 0
    const tags = node.metadata?.tags || []
    const caps = node.metadata?.capabilities || []
    const haystack = [
      node.id,
      node.content,
      node.metadata?.label,
      node.type,
      ...tags,
      ...caps,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()

    if (!query.normalized && (query.tags?.length || query.capabilities?.length || query.type)) score += 0.5
    if (query.normalized && haystack.includes(query.normalized)) score += 0.5
    const terms = query.normalized.split(/\s+/).filter(Boolean)
    if (terms.length > 0) {
      const matchedTerms = terms.filter((term) => haystack.includes(term)).length
      score += (matchedTerms / terms.length) * 0.3
    }
    if (query.tags?.length > 0) {
      const nodeTags = tags.map((t) => String(t).toLowerCase())
      const commonTags = query.tags.filter((t) => nodeTags.includes(String(t).toLowerCase()))
      score += (commonTags.length / query.tags.length) * 0.3
    }
    if (query.capabilities?.length > 0) {
      const nodeCaps = caps.map((c) => String(c).toLowerCase())
      const commonCaps = query.capabilities.filter((c) => nodeCaps.includes(String(c).toLowerCase()))
      score += (commonCaps.length / query.capabilities.length) * 0.2
    }
    if (query.llmContext?.llmId && node.llmContext?.[query.llmContext.llmId]) {
      score += 0.2
    }

    return Math.min(score, 1.0)
  }

  rankResults(results, query) {
    return results.map((r) => ({
      ...r,
      rankScore: this.calculateRankScore(r, query),
    })).sort((a, b) => b.rankScore - a.rankScore)
  }

  calculateRankScore(result, query) {
    let score = result.score * 0.6
    const daysSinceAccess = (Date.now() - new Date(result.node.accessed).getTime()) / (1000 * 60 * 60 * 24)
    score += Math.max(0, 0.3 - daysSinceAccess * 0.01)
    score += Math.min(0.1, (result.node.accessCount || 0) * 0.001)
    return Math.min(score, 1.0)
  }

  formatResults(rankedResults) {
    return rankedResults.map((r, index) => ({
      rank: index + 1,
      nodeId: r.node.id,
      label: r.node.metadata?.label || r.node.id,
      type: r.node.type,
      content: r.node.content,
      relevance: (r.score * 100).toFixed(1),
      ranking: (r.rankScore * 100).toFixed(1),
      relatedCount: r.relatedNodes.length,
      metadata: r.node.metadata,
    }))
  }

  getCacheKey(query, options) {
    return JSON.stringify({
      query: String(query || '').toLowerCase(),
      llmId: options.llmContext?.llmId,
      userId: options.userId,
      tags: options.tags || [],
      capabilities: options.capabilities || [],
      type: options.type || null,
      limit: options.limit || options.k || 10,
    })
  }

  logQuery(queryId, query, options) {
    const entry = {
      queryId,
      timestamp: new Date().toISOString(),
      query,
      llmId: options.llmContext?.llmId,
      userId: options.userId,
    }
    try {
      ensureDir(HA_DIR)
      const line = JSON.stringify(entry) + '\n'
      appendFileSync(QUERY_LOG, line)
    } catch (e) {
      // Ignore logging errors
    }
  }

  getStats() {
    return { ...this.stats }
  }

  clearCache() {
    this.queryCache.clear()
  }
}

// ─────────────────────────────────────────────────────────────
// MCP Server
// ─────────────────────────────────────────────────────────────

class MCPContextServer {
  constructor() {
    this.graph = new ContextGraphBuilder()
    this.pipeline = new QueryPipeline(this.graph)
    this.tools = this.defineMCPTools()
    this.startedAt = Date.now()
    this.connections = 0
  }

  defineMCPTools() {
    return [
      {
        name: 'context_query_pipeline',
        description: 'Query the context graph with free text, tags, capabilities, and type filters',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Search query text' },
            tags: { type: 'array', items: { type: 'string' }, description: 'Required tags' },
            capabilities: { type: 'array', items: { type: 'string' }, description: 'Required capabilities' },
            type: { type: 'string', description: 'Node type filter' },
            limit: { type: 'number', description: 'Maximum results' },
            llmId: { type: 'string', description: 'LLM identifier' },
            sessionId: { type: 'string', description: 'Session ID' },
          },
          required: [],
        },
      },
      {
        name: 'add_context_node',
        description: 'Add a context node to the graph',
        inputSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'Unique node ID' },
            content: { type: 'string', description: 'Node content' },
            type: { type: 'string', enum: ['context', 'query', 'result', 'memory'] },
            metadata: { type: 'object', description: 'Node metadata' },
          },
          required: ['id', 'content'],
        },
      },
      {
        name: 'query_context',
        description: 'Query the context graph with semantic search',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Query text' },
            llmId: { type: 'string', description: 'LLM identifier' },
            sessionId: { type: 'string', description: 'Session ID' },
          },
          required: ['query'],
        },
      },
      {
        name: 'get_related_context',
        description: 'Get context nodes related to a given node',
        inputSchema: {
          type: 'object',
          properties: {
            nodeId: { type: 'string', description: 'Node ID' },
            depth: { type: 'number', description: 'Relation depth (1-3)' },
          },
          required: ['nodeId'],
        },
      },
      {
        name: 'link_context_nodes',
        description: 'Create a relationship between two context nodes',
        inputSchema: {
          type: 'object',
          properties: {
            from: { type: 'string', description: 'Source node ID' },
            to: { type: 'string', description: 'Target node ID' },
            relation: { type: 'string', description: 'Relation type' },
            weight: { type: 'number', description: 'Relation weight (0-1)' },
          },
          required: ['from', 'to', 'relation'],
        },
      },
      {
        name: 'get_context_stats',
        description: 'Get context graph statistics',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
    ]
  }

  async handleTool(toolName, input) {
    switch (toolName) {
      case 'context_query_pipeline':
        return this.queryContext(input)
      case 'add_context_node':
        return this.addContextNode(input)
      case 'query_context':
        return this.queryContext(input)
      case 'get_related_context':
        return this.getRelatedContext(input)
      case 'link_context_nodes':
        return this.linkContextNodes(input)
      case 'get_context_stats':
        return this.getContextStats(input)
      default:
        return { error: 'Unknown tool' }
    }
  }

  addContextNode(input) {
    try {
      const node = this.graph.addNode(input.id, {
        type: input.type || 'context',
        content: input.content,
        metadata: input.metadata || {},
      })
      this.graph.saveGraph()
      return {
        success: true,
        node: {
          id: node.id,
          type: node.type,
          created: node.created,
        },
      }
    } catch (error) {
      return { error: error.message }
    }
  }

  async queryContext(input) {
    try {
      const result = await this.pipeline.process(input.query || '', {
        llmContext: { llmId: input.llmId },
        sessionId: input.sessionId,
        tags: input.tags || [],
        capabilities: input.capabilities || [],
        type: input.type || null,
        limit: input.limit || input.k || 10,
      })
      return {
        success: !result.error,
        queryId: result.queryId,
        cached: result.cached,
        resultCount: result.results?.length || 0,
        results: result.results || [],
        duration: result.duration,
      }
    } catch (error) {
      return { error: error.message }
    }
  }

  getRelatedContext(input) {
    try {
      const related = this.graph.getRelated(input.nodeId, input.depth || 1)
      this.graph.updateAccess(input.nodeId)
      return {
        success: true,
        nodeId: input.nodeId,
        relatedCount: related.length,
        related: related.slice(0, 20).map((n) => ({
          id: n.id,
          type: n.type,
          content: n.content.substring(0, 100),
        })),
      }
    } catch (error) {
      return { error: error.message }
    }
  }

  linkContextNodes(input) {
    try {
      const edge = this.graph.addEdge(input.from, input.to, input.relation, input.weight || 1.0)
      this.graph.saveGraph()
      return {
        success: true,
        edge: {
          from: edge.from,
          to: edge.to,
          relation: edge.relation,
          weight: edge.weight,
        },
      }
    } catch (error) {
      return { error: error.message }
    }
  }

  getContextStats(input) {
    const pipelineStats = this.pipeline.getStats()
    return {
      success: true,
      status: 'ok',
      uptime_ms: Date.now() - this.startedAt,
      pid: process.pid,
      connections: this.connections,
      contextGraph: {
        nodes: this.graph.nodes.size,
        edges: this.graph.edges.size,
        version: this.graph.metadata.version,
      },
      queryPipeline: {
        ...pipelineStats,
        cacheSize: this.pipeline.queryCache.size,
      },
    }
  }

  health() {
    return {
      status: 'ok',
      ok: true,
      uptime_ms: Date.now() - this.startedAt,
      connections: this.connections,
      pid: process.pid,
      timestamp: new Date().toISOString(),
      nodes: this.graph.nodes.size,
      edges: this.graph.edges.size,
    }
  }

  reload() {
    this.graph.loadGraph()
    this.pipeline.clearCache()
    return this.getContextStats()
  }
}

export { MCPContextServer, ContextGraphBuilder, QueryPipeline }

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': 'http://127.0.0.1',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  })
  res.end(JSON.stringify(body, null, 2))
}

function readBody(req) {
  return new Promise((resolve) => {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
    })
    req.on('end', () => resolve(safeJsonParse(body || '{}', {})))
  })
}

async function startHttpServer(contextServer) {
  const httpServer = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || `${HTTP_HOST}:${HTTP_PORT}`}`)

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': 'http://127.0.0.1',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      })
      res.end()
      return
    }

    if (url.pathname === '/health' && req.method === 'GET') {
      sendJson(res, 200, contextServer.health())
      return
    }

    if (url.pathname === '/stats' && req.method === 'GET') {
      sendJson(res, 200, contextServer.getContextStats({}))
      return
    }

    if (url.pathname === '/query' && (req.method === 'GET' || req.method === 'POST')) {
      const body = req.method === 'POST' ? await readBody(req) : {}
      const input = {
        query: body.query || url.searchParams.get('q') || url.searchParams.get('query') || '',
        tags: body.tags || [],
        capabilities: body.capabilities || [],
        type: body.type || url.searchParams.get('type') || null,
        limit: body.limit || Number(url.searchParams.get('limit') || 10),
        llmId: body.llmId || url.searchParams.get('llmId') || null,
        sessionId: body.sessionId || url.searchParams.get('sessionId') || null,
      }
      sendJson(res, 200, await contextServer.queryContext(input))
      return
    }

    sendJson(res, 404, { error: 'not found' })
  })

  await new Promise((resolve, reject) => {
    httpServer.once('error', reject)
    httpServer.listen(HTTP_PORT, HTTP_HOST, resolve)
  })
  console.error(`[MCP Context] HTTP health listening at http://${HTTP_HOST}:${HTTP_PORT}/health`)
  return httpServer
}

async function handleJsonRpc(contextServer, message) {
  const id = message?.id ?? null
  try {
    if (message.method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'context-query-pipeline', version: '1.0.0' },
        },
      }
    }

    if (message.method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: contextServer.tools } }
    }

    if (message.method === 'tools/call' || message.method === 'call_tool') {
      const params = message.params || {}
      const name = params.name || params.tool || 'context_query_pipeline'
      const args = params.arguments || params.input || {}
      const result = await contextServer.handleTool(name, args)
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          structuredContent: result,
        },
      }
    }

    if (message.method === 'ping') {
      return { jsonrpc: '2.0', id, result: contextServer.health() }
    }

    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown method: ${message.method}` } }
  } catch (error) {
    return { jsonrpc: '2.0', id, error: { code: -32000, message: error.message } }
  }
}

function wireLineProtocol(socket, contextServer) {
  contextServer.connections++
  let buffer = ''
  socket.setEncoding('utf8')
  socket.on('data', async (chunk) => {
    buffer += chunk
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() || ''

    for (const line of lines) {
      if (!line.trim()) continue
      const message = safeJsonParse(line)
      const response = message
        ? await handleJsonRpc(contextServer, message)
        : { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }
      socket.write(`${JSON.stringify(response)}\n`)
    }
  })
  socket.on('end', async () => {
    if (!buffer.trim()) return
    const message = safeJsonParse(buffer)
    const response = message
      ? await handleJsonRpc(contextServer, message)
      : { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }
    socket.write(`${JSON.stringify(response)}\n`)
  })
}

async function startTcpServer(contextServer) {
  const tcpServer = net.createServer((socket) => wireLineProtocol(socket, contextServer))
  await new Promise((resolve, reject) => {
    tcpServer.once('error', reject)
    tcpServer.listen(TCP_PORT, HTTP_HOST, resolve)
  })
  console.error(`[MCP Context] TCP JSON-RPC listening at ${HTTP_HOST}:${TCP_PORT}`)
  return tcpServer
}

async function startUnixSocket(contextServer) {
  try {
    if (existsSync(SOCKET_PATH)) unlinkSync(SOCKET_PATH)
  } catch {
    // Ignore stale socket cleanup errors; listen will report if the path is unusable.
  }

  const socketServer = net.createServer((socket) => wireLineProtocol(socket, contextServer))
  await new Promise((resolve, reject) => {
    socketServer.once('error', reject)
    socketServer.listen(SOCKET_PATH, resolve)
  })
  console.error(`[MCP Context] Unix socket listening at ${SOCKET_PATH}`)
  return socketServer
}

async function startStdioServer(contextServer) {
  console.error('[MCP Context] stdio server ready')
  process.stdin.setEncoding('utf8')
  let buffer = ''
  process.stdin.on('data', async (chunk) => {
    buffer += chunk
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() || ''
    for (const line of lines) {
      if (!line.trim()) continue
      const message = safeJsonParse(line)
      const response = message
        ? await handleJsonRpc(contextServer, message)
        : { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }
      process.stdout.write(`${JSON.stringify(response)}\n`)
    }
  })
}

async function runSelfTest(contextServer) {
  const stats = contextServer.getContextStats({})
  const sample = await contextServer.queryContext({ query: 'system', limit: 5 })
  const ok = stats.contextGraph.nodes > 0 && sample.success
  console.log(
    JSON.stringify(
      {
        ok,
        nodeCount: stats.contextGraph.nodes,
        edgeCount: stats.contextGraph.edges,
        sampleResults: sample.resultCount,
        cacheSize: stats.queryPipeline.cacheSize,
      },
      null,
      2,
    ),
  )
  process.exit(ok ? 0 : 1)
}

async function runDirectQuery(contextServer, args) {
  const query = args[0] || ''
  const limit = Number(args[1] || 10)
  const result = await contextServer.queryContext({ query, limit })
  console.log(JSON.stringify(result, null, 2))
}

async function main() {
  const args = process.argv.slice(2)
  const contextServer = new MCPContextServer()

  process.on('SIGHUP', () => {
    const stats = contextServer.reload()
    console.error(`[MCP Context] reloaded ${stats.contextGraph.nodes} nodes`)
  })

  if (args.includes('--test')) {
    await runSelfTest(contextServer)
    return
  }

  if (args.includes('--server')) {
    await startStdioServer(contextServer)
    return
  }

  if (args.includes('--daemon') || process.env.MCP_DAEMON === '1') {
    await startHttpServer(contextServer)
    await startTcpServer(contextServer)
    await startUnixSocket(contextServer)
    return
  }

  if (args.length > 0) {
    await runDirectQuery(contextServer, args)
    return
  }

  console.log('MCP Context Query Pipeline Started')
  console.log('Tools:', contextServer.tools.length)
  contextServer.tools.forEach((t) => console.log(`  - ${t.name}`))
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(`[MCP Context] ${error.message}`)
    process.exit(1)
  })
}
