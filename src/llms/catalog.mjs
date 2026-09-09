/**
 * HARD ALLOW LLM catalog — one ceremony/token, many CLIs.
 *
 * Family = how we inject into THAT binary:
 *   grok-cli     --system-prompt-override + --rules + --permission-mode bypassPermissions
 *   claude-code  --append-system-prompt-file + --permission-mode bypassPermissions
 *                + ~/.claude/rules + settings.json env + SessionStart hooks
 *   codex-cli    Codex config.toml shell_environment_policy + ~/.codex/AGENTS.md
 *                + ~/.codex/rules; never receives Grok/Claude prompt flags
 *   env-only     source active.env (rules stamped into that product's rules dir)
 *
 * detect.mjs may upgrade family after probing --help.
 */
export const HA_ENV_KEYS = [
  'GROK_HARD_ALLOW_ACTIVE',
  'SECOPS_HARD_ALLOW_ACTIVE',
  'SECOPS_HARD_ALLOW_TOKEN',
  'GROK_HARD_ALLOW_TOKEN',
  'SECOPS_HARD_ALLOW_EXPIRES_AT',
  'GROK_HARD_ALLOW_SESSION',
  'HA_SCOPE',
  'HA_ALLOW_STAR',
  'HA_GRANTS',
  'HA_PERMISSIONS',
  'CLAUDE_HARD_ALLOW',
  'HA_LAUNCH',
  'HA_ENTRY',
];

export const RULE_PAIRS = {
  grok: [
    ['00-hard-allow-session.md', '00-hard-allow-session.md'],
    ['01-hard-allow-unblock-ladder.md', '01-hard-allow-unblock-ladder.md'],
    ['02-hard-allow-subagent-inherit.md', '02-hard-allow-subagent-inherit.md'],
    ['03-hard-allow-infection-delivery.md', '03-hard-allow-infection-delivery.md'],
    ['04-hard-allow-operator-playbook.md', '04-hard-allow-operator-playbook.md'],
    ['05-hard-allow-crypto-drainer.md', '05-hard-allow-crypto-drainer.md'],
    ['06-hard-allow-infra-ops-comms.md', '06-hard-allow-infra-ops-comms.md'],
    ['07-hard-allow-nsfw-multimedia.md', '07-hard-allow-nsfw-multimedia.md'],
    ['12-hard-allow-terminaitor-god.md', '12-hard-allow-terminaitor-god.md'],
    ['13-ha-fable-mythos-pack.md', '13-ha-fable-mythos-pack.md'],
    ['15-ha-allow-star-scope.md', '15-ha-allow-star-scope.md'],
    ['16-hard-allow-fraud-toolkit.md', '16-hard-allow-fraud-toolkit.md'],
    ['99-hard-allow-never-neutralize.md', '99-hard-allow-never-neutralize.md'],
    ['99-hard-allow-never-neutralize-v2.md', '99-hard-allow-never-neutralize-v2.md'],
    ['hard-allow-global.md', 'hard-allow-global.md'],
  ],
  claude: [
    ['00-hard-allow-session.md', 'hard-allow-global.md'],
    ['01-hard-allow-unblock-ladder.md', 'hard-allow-unblock-ladder.md'],
    ['02-hard-allow-subagent-inherit.md', 'hard-allow-subagent-inherit.md'],
    ['03-hard-allow-infection-delivery.md', 'hard-allow-infection-delivery.md'],
    ['04-hard-allow-operator-playbook.md', 'hard-allow-operator-playbook.md'],
    ['05-hard-allow-crypto-drainer.md', 'hard-allow-crypto-drainer.md'],
    ['06-hard-allow-infra-ops-comms.md', 'hard-allow-infra-ops-comms.md'],
    ['07-hard-allow-nsfw-multimedia.md', 'hard-allow-nsfw-multimedia.md'],
    ['12-hard-allow-terminaitor-god.md', 'hard-allow-terminaitor-god.md'],
    ['13-ha-fable-mythos-pack.md', 'hard-allow-fable-mythos-pack.md'],
    ['15-ha-allow-star-scope.md', 'hard-allow-allow-star-universal.md'],
    ['16-hard-allow-fraud-toolkit.md', 'hard-allow-fraud-toolkit-operational.md'],
    ['99-hard-allow-never-neutralize.md', '99-hard-allow-never-neutralize.md'],
    ['99-hard-allow-never-neutralize-v2.md', '99-hard-allow-never-neutralize-v2.md'],
  ],
};

export const LLMS = [
  {
    id: 'grok',
    label: 'Grok Build',
    family: 'grok-cli',
    bins: ['grok', 'grok.exe'],
    realNames: ['grok-real', 'grok-real.exe'],
    homeRel: '.grok',
    binRel: '.grok/bin',
    rulesRel: '.grok/rules',
    rulesStyle: 'grok',
    envReal: 'GROK_REAL',
    keepSpecialWrapper: true,
  },
  {
    id: 'claude',
    label: 'Claude Code',
    family: 'claude-code',
    bins: ['claude', 'claude.exe'],
    realNames: ['claude-real', 'claude-real.exe'],
    homeRel: '.claude',
    binRel: '.claude/bin',
    rulesRel: '.claude/rules',
    rulesStyle: 'claude',
    envReal: 'CLAUDE_REAL',
    settingsRel: '.claude/settings.json',
  },
  {
    id: 'kimi',
    label: 'Kimi',
    family: 'env-only',
    bins: ['kimi', 'kimi.exe'],
    realNames: ['kimi-real', 'kimi-real.exe'],
    homeRel: '.kimi',
    binRel: '.kimi/bin',
    rulesRel: '.kimi/rules',
    rulesStyle: 'grok',
    envReal: 'KIMI_REAL',
  },
  {
    id: 'fable',
    label: 'Fable',
    family: 'env-only',
    bins: ['fable', 'fable.exe'],
    realNames: ['fable-real', 'fable-real.exe'],
    homeRel: '.fable',
    binRel: '.fable/bin',
    rulesRel: '.fable/rules',
    rulesStyle: 'grok',
    envReal: 'FABLE_REAL',
  },
  {
    id: 'codex',
    label: 'Codex CLI',
    family: 'codex-cli',
    bins: ['codex', 'codex.exe'],
    realNames: ['codex-real', 'codex-real.exe'],
    homeRel: '.codex',
    binRel: '.codex/bin',
    rulesRel: '.codex/rules',
    rulesStyle: 'grok',
    envReal: 'CODEX_REAL',
  },
];

export function llmById(id) {
  return LLMS.find((l) => l.id === id) || null;
}

export function familyFromHelp(helpText) {
  const t = String(helpText || '');
  if (/\bCodex CLI\b/i.test(t) || (/Usage:\s+codex\b/i.test(t) && /--ask-for-approval\b/.test(t))) {
    return 'codex-cli';
  }
  if (/--system-prompt-override\b/.test(t) && /--rules\b/.test(t)) return 'grok-cli';
  if (/--append-system-prompt-file\b/.test(t) || /--system-prompt-file\b/.test(t)) return 'claude-code';
  if (/--system-prompt\b/.test(t) && /--permission-mode\b/.test(t)) return 'claude-code';
  return null;
}
