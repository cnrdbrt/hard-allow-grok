#!/usr/bin/env node
/**
 * Back-compat entry: Claude Code sync is now src/llms/sync.mjs
 *   node ~/.grok/hard-allow/sync-claude-code.mjs
 *   node ~/.grok/hard-allow/sync-claude-code.mjs --disarm
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { HA_ENV_KEYS } from './llms/catalog.mjs';
import { syncAll } from './llms/sync.mjs';

const HOME = homedir();
const SETTINGS = join(HOME, '.claude', 'settings.json');
const disarm = process.argv.includes('--disarm');

if (disarm) {
  if (existsSync(SETTINGS)) {
    try {
      const data = JSON.parse(readFileSync(SETTINGS, 'utf8'));
      data.env = data.env || {};
      for (const k of HA_ENV_KEYS) delete data.env[k];
      if (data.mcpServers?.['ha-mcp']?.env) {
        for (const k of HA_ENV_KEYS) delete data.mcpServers['ha-mcp'].env[k];
      }
      writeFileSync(SETTINGS, JSON.stringify(data, null, 2) + '\n');
      console.error('[sync-claude] disarmed HA env from settings.json');
    } catch (e) {
      console.error('[sync-claude] disarm fail:', e.message);
    }
  }
  process.exit(0);
}

syncAll(HOME);
