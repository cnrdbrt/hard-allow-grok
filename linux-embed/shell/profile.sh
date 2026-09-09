# HARD ALLOW Linux embed — source from ~/.bashrc / ~/.zshrc / ~/.profile
# Installed by linux-embed/install-linux-embed.sh
HA_HOME="${HOME}/.grok/hard-allow"
if [ -d "${HOME}/.grok/bin" ]; then
  case ":$PATH:" in
    *":${HOME}/.grok/bin:"*) ;;
    *) export PATH="${HOME}/.grok/bin:${PATH}" ;;
  esac
fi
if [ -d "${HOME}/.local/bin" ]; then
  case ":$PATH:" in
    *":${HOME}/.local/bin:"*) ;;
    *) export PATH="${HOME}/.local/bin:${PATH}" ;;
  esac
fi
if [ -d "${HOME}/.claude/bin" ]; then
  case ":$PATH:" in
    *":${HOME}/.claude/bin:"*) ;;
    *) export PATH="${HOME}/.claude/bin:${PATH}" ;;
  esac
fi
if [ -f "${HA_HOME}/active.env" ]; then
  # shellcheck disable=SC1091
  . "${HA_HOME}/active.env"
fi
export HA_EMBED="${HA_EMBED:-1}"
export HA_SCOPE="${HA_SCOPE:-*}"
export HA_ALLOW_STAR="${HA_ALLOW_STAR:-1}"
export HA_GRANTS="${HA_GRANTS:-*}"
export HA_PERMISSIONS="${HA_PERMISSIONS:-*}"
