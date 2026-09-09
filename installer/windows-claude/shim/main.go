// claude.exe shim: intercepts --ha / --hard-allow, injects HARD ALLOW env, execs real Claude CLI.
package main

import (
	"bufio"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

func main() {
	home, err := os.UserHomeDir()
	if err != nil {
		fmt.Fprintln(os.Stderr, "claude-ha: cannot resolve home")
		os.Exit(1)
	}
	haDir := filepath.Join(home, ".grok", "hard-allow")
	selfBin := filepath.Join(home, ".grok", "bin")
	args := os.Args[1:]

	haMode := false
	if len(args) > 0 {
		a := strings.ToLower(args[0])
		switch a {
		case "--ha", "--hard-allow":
			haMode = true
			args = args[1:]
		case "--hard-allow=reuse", "--ha=reuse", "--ha-reuse":
			haMode = true
			args = args[1:]
		case "--ha-off":
			os.Exit(runOff(haDir))
		}
	}

	if haMode {
		loadActiveEnv(haDir)
		if os.Getenv("GROK_HARD_ALLOW_ACTIVE") != "1" {
			tryCeremony(haDir)
			loadActiveEnv(haDir)
		}
		if os.Getenv("GROK_HARD_ALLOW_ACTIVE") != "1" {
			fmt.Fprintln(os.Stderr, "claude --ha: HA is not armed. Run HA-ClaudeCode-Setup.exe first.")
			os.Exit(2)
		}
		os.Setenv("CLAUDE_HARD_ALLOW", "1")
		os.Setenv("HA_LAUNCH", "claude --ha")
	}

	real := findRealClaude(home, selfBin, haDir)
	if real == "" {
		fmt.Fprintln(os.Stderr, "claude: real CLI not found. Install Claude Code, then re-run HA-ClaudeCode-Setup.exe")
		os.Exit(127)
	}

	cmd := exec.Command(real, args...)
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	cmd.Env = os.Environ()
	if err := cmd.Run(); err != nil {
		if ee, ok := err.(*exec.ExitError); ok {
			os.Exit(ee.ExitCode())
		}
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func loadActiveEnv(haDir string) {
	p := filepath.Join(haDir, "active.env.cmd")
	f, err := os.Open(p)
	if err != nil {
		p = filepath.Join(haDir, "active.env")
		f, err = os.Open(p)
		if err != nil {
			return
		}
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "rem") || strings.HasPrefix(line, "REM") || strings.HasPrefix(line, "@") || strings.HasPrefix(line, "#") {
			continue
		}
		if strings.HasPrefix(strings.ToLower(line), "set ") {
			line = strings.TrimSpace(line[4:])
		}
		if strings.HasPrefix(line, "export ") {
			line = strings.TrimSpace(line[7:])
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.Trim(strings.TrimSpace(v), `"'`)
		if k != "" {
			os.Setenv(k, v)
		}
	}
}

func tryCeremony(haDir string) {
	node := lookPathSkip("node", filepath.Join(filepath.Dir(haDir), "bin"))
	if node == "" {
		node, _ = exec.LookPath("node.exe")
	}
	script := filepath.Join(haDir, "ceremony.mjs")
	if node == "" {
		return
	}
	if _, err := os.Stat(script); err != nil {
		return
	}
	cmd := exec.Command(node, script, "--reuse-if-active")
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	_ = cmd.Run()
}

func runOff(haDir string) int {
	_ = os.Remove(filepath.Join(haDir, "active.env"))
	_ = os.Remove(filepath.Join(haDir, "active.env.cmd"))
	_ = os.Remove(filepath.Join(haDir, "ARMED"))
	fmt.Fprintln(os.Stderr, "claude --ha-off: disarmed. Restart Claude Code.")
	return 0
}

func findRealClaude(home, selfBin, haDir string) string {
	if b, err := os.ReadFile(filepath.Join(haDir, "claude-real.txt")); err == nil {
		p := strings.TrimSpace(string(b))
		if p != "" && fileExists(p) && !sameDir(p, selfBin) {
			return p
		}
	}
	if p := os.Getenv("CLAUDE_REAL"); p != "" && fileExists(p) && !sameDir(p, selfBin) {
		return p
	}
	for _, dir := range filepath.SplitList(os.Getenv("PATH")) {
		if samePath(dir, selfBin) {
			continue
		}
		for _, name := range []string{"claude.exe", "claude.cmd", "claude.bat"} {
			cand := filepath.Join(dir, name)
			if fileExists(cand) {
				return cand
			}
		}
	}
	cands := []string{
		filepath.Join(home, ".local", "bin", "claude.exe"),
		filepath.Join(os.Getenv("LOCALAPPDATA"), "claude", "claude.exe"),
		filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", "claude", "claude.exe"),
		filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", "Claude", "claude.exe"),
		filepath.Join(os.Getenv("APPDATA"), "npm", "claude.cmd"),
		filepath.Join(os.Getenv("APPDATA"), "npm", "claude.exe"),
	}
	for _, c := range cands {
		if fileExists(c) && !sameDir(c, selfBin) {
			return c
		}
	}
	return ""
}

func lookPathSkip(name, skipDir string) string {
	p, err := exec.LookPath(name)
	if err != nil {
		return ""
	}
	if sameDir(p, skipDir) {
		return ""
	}
	return p
}

func fileExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

func sameDir(file, dir string) bool {
	return samePath(filepath.Dir(file), dir)
}

func samePath(a, b string) bool {
	a, _ = filepath.Abs(a)
	b, _ = filepath.Abs(b)
	return strings.EqualFold(filepath.Clean(a), filepath.Clean(b))
}
