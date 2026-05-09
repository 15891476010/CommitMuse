# CommitMuse AI Session Prompt

Use this file at the start of a new AI coding session.

## Project Identity

You are working on `CommitMuse`, a VS Code extension.

Goal: build an AI-powered Git change summarizer and commit message generator for the current workspace.

Core user workflow:

1. User opens a Git repository in VS Code.
2. User runs a command such as `CommitMuse: Summarize Git Changes`.
3. Extension reads current Git changes.
4. Extension sends a structured prompt to an AI backend or configured API.
5. Extension displays a clear Markdown summary with:
   - overall change summary
   - per-file change summary
   - risk points
   - suggested test points
   - commit message candidates

## Current Technical Baseline

- Project path: `D:\MrZhang\commitmuse`
- Extension scaffold: VS Code Extension, TypeScript
- Bundler: esbuild
- Package manager: npm
- Main entry: `src/extension.ts`
- Manifest: `package.json`
- Current state: generated Hello World extension scaffold

Important current manifest values:

- `name`: `commitmuse`
- `displayName`: `CommitMuse`
- `description`: `AI-powered Git change summarizer and commit message generator.`
- `main`: `./dist/extension.js`

## Development Principles

- Keep the first version small and usable.
- Prefer a command-first MVP before building a complex UI.
- Use native Git CLI calls first for reliability and speed.
- Do not hardcode private AI API keys in the extension source.
- Put user-configurable AI endpoint/settings in VS Code configuration.
- Keep summaries in Markdown first; add Webview later only if needed.
- Ignore or truncate huge diffs before sending them to AI.

## Recommended MVP Implementation

First command:

- Command id: `commitmuse.summarizeChanges`
- Command title: `CommitMuse: Summarize Git Changes`

Suggested implementation flow:

1. Detect the active workspace folder.
2. Verify it is a Git repository.
3. Read staged diff: `git diff --cached --`
4. Read unstaged diff: `git diff --`
5. If no diff exists, show an information message.
6. Build a structured Chinese prompt.
7. Send it to a configured API endpoint.
8. Open the AI result in a Markdown document.

Suggested VS Code settings:

- `commitmuse.apiEndpoint`
- `commitmuse.apiKey` if direct provider access is implemented later
- `commitmuse.maxDiffBytes`
- `commitmuse.includeStaged`
- `commitmuse.includeUnstaged`

## Preferred Output Format For The AI Summary

The AI response should be Chinese by default:

```markdown
# CommitMuse 变更总结

## 总体概览

## 文件级变更

## 潜在风险

## 建议测试点

## Commit Message 候选
```

## Next Session Startup Checklist

Run these commands first:

```bash
npm run check-types
npm run lint
npm run compile
```

Then inspect:

```text
package.json
src/extension.ts
DEVELOPMENT_PROGRESS.md
```

