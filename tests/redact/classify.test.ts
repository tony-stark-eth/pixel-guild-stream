import { describe, expect, it } from "vitest";
import { classifyTool } from "../../src/redact/classify.ts";

describe("classifyTool", () => {
  it.each([
    ["Read", "read"], ["NotebookRead", "read"], ["Grep", "search"], ["Glob", "search"], ["ToolSearch", "search"],
    ["Edit", "write"], ["Write", "write"], ["NotebookEdit", "write"], ["WebSearch", "web"], ["WebFetch", "web"],
    ["Agent", "delegate"], ["Task", "delegate"], ["Workflow", "delegate"], ["SendMessage", "message"],
    ["Mystery", "other"], ["mcp__x__y", "other"], ["constructor", "other"],
  ])("%s -> %s", (name, kind) => {
    expect(classifyTool(name)).toBe(kind);
  });

  it.each([
    ["vitest run", "test"], ["npx vitest run tests/x", "test"], ["make test c=foo", "test"], ["npm test", "test"],
    ["cargo test", "test"], ["go test ./...", "test"], ["vendor/bin/phpunit", "test"], ["python -m pytest", "test"],
    ["tsc --noEmit", "build"], ["npm run build", "build"], ["make build", "build"], ["vite build", "build"],
    ["composer install", "build"], ["npm ci", "build"], ["npm install", "build"],
    ["git status", "git"], ["gh pr view 3", "git"], ["docker compose up -d", "container"], ["podman ps", "container"],
    ["ls -la", "read"], ["", "run"],
    ["grep -rn foo src | head -5", "search"],
    ["cat a.txt | wc -l", "read"],
    ["node build.js | tail -3", "run"],
    ["curl -s https://example.org | jq .x", "web"],
    ["mkdir -p out && cp a b", "write"],
    ["sed -i s/a/b/ f.txt", "write"],
    ["sed -n 1,5p f.txt", "read"],
    ["timeout 60 npx vitest run", "test"],
    ["echo hi", "run"],
    ["cd x && git status | head", "git"],
    ["cd x && git log", "git"], ["FOO=1 BAR=2 make test", "test"], ["sudo docker ps", "container"],
    ["rtk proxy git status", "git"], ["rtk proxy npx vitest run", "test"], ["rtk proxy node x.js", "run"], ["rtk gain", "run"],
    ["for f in a b; do cat $f; done", "read"], ["for f in a b; do node x.js $f; done", "run"],
    ["while read l; do grep x $l; done < list", "search"], ["if [ -f a ]; then git status; fi", "git"],
    ["{ git log; }", "git"], ["(cd x && make test)", "test"],
    ["cat > a.txt <<EOF\nnode x.js\nrm y\nEOF", "write"], ["cat <<'EOF' > a.txt\ndocker ps\nEOF", "write"],
    ["printf 'a b' > out.txt", "write"], ["echo hi >> log.txt", "write"], ["echo a | tee out.txt", "write"],
    ["node build.js > out.txt", "run"], ["tsc > out.txt", "build"], ["echo hi 2>&1", "run"], ["cat a 2>/dev/null", "read"],
    ["cat a.txt", "read"], ["command -v node", "run"], ["date", "run"], ["python3 - <<EOF\nprint(1)\nEOF", "run"],
    ["echo 'a; docker ps' > f", "write"], ["id=$(rtk proxy git log)", "git"], ["t=$(date +%s)", "run"],
    ["cd /a && npm run build | tee out", "build"], ["git add . && make test", "test"], ["cd /tmp", "run"],
  ])("Bash %j -> %s", (cmd, kind) => {
    expect(classifyTool("Bash", cmd)).toBe(kind);
  });

  it("Bash without command is run", () => {
    expect(classifyTool("Bash")).toBe("run");
  });
});
