# CommitMuse Development Progress

Last updated: 2026-05-09

## Current Status

Project scaffold has been created successfully and the first usable command has been implemented.

Confirmed project:

- Path: `D:\MrZhang\commitmuse`
- Type: VS Code extension
- Language: TypeScript
- Bundler: esbuild
- Package manager: npm
- Git status: newly generated files are currently untracked

The generated Hello World command has been replaced.

Current command:

- `commitmuse.generateCommitMessage`
- Command title: `CommitMuse: 生成提交信息`
- `commitmuse.generateCommitMessageToScmInput`
- Command title: `CommitMuse: 填入提交信息`
- `commitmuse.openSettings`
- Command title: `CommitMuse: 打开配置`
- `commitmuse.testEndpoint`
- Command title: `CommitMuse: 测试 AI 接口`

Implemented behavior:

- Reads user configuration from VS Code settings.
- Reads current Git status.
- Reads staged diff with `git diff --cached --no-ext-diff --`.
- Reads unstaged diff with `git diff --no-ext-diff --`.
- Reads common commit rule files from the repository root.
- Builds a structured Chinese prompt.
- Calls the configured AI endpoint.
- Opens the generated result in a Markdown editor.
- Adds a Source Control title button with `$(sparkle)` icon.
- Clicking the Source Control button generates one commit message and writes it into the Git commit input box.
- Adds a CommitMuse Activity Bar container with a Settings webview.
- Settings webview can save endpoint, API key, model, request format, max diff bytes, and staged/unstaged switches.
- Settings webview can generate to SCM input, preview Markdown output, test endpoint, and open native VS Code settings.
- Command failures are now surfaced via visible VS Code error messages and the `CommitMuse` output channel.
- Settings webview has been localized to Chinese and restyled with grouped sections, clearer hierarchy, compact form controls, and primary/secondary actions.
- Settings webview now supports prompt configuration:
  - Built-in default prompt toggle.
  - Output language selector: Simplified Chinese, English, Traditional Chinese.
  - Commit rule source selector: built-in Alibaba-style convention or detected project commit-rule files.
  - Custom multiline prompt textarea.
- Commit rule detection now scans common commit-rule filenames with limited recursion, so files such as `mq-admin/commitlint.config.cjs` and `mq-uniapp/commitlint.config.cjs` can appear in the selector.
- Built-in Alibaba-style commit convention now lives in `rules/alibaba-commit.md` and is used without requiring the target project to install any extra commit-rule package.
- Built-in Tencent-style commit convention now lives in `rules/tencent-commit.md` and appears as another default commit-rule option.
- Webview dropdowns have been replaced with custom animated dropdown controls.
- OpenAI-compatible endpoint handling automatically expands `/v1` to `/v1/chat/completions`.
- Streaming preview is supported through `commitmuse.enableStreaming`.
  - It is enabled by default.
  - It applies to preview mode with OpenAI-compatible request format.
  - It sends `stream: true`, parses SSE `data:` chunks, and updates the Markdown preview as content arrives.
  - SCM commit-input generation remains non-streaming so only a complete commit message is written.

Supported settings:

- `commitmuse.apiEndpoint`
- `commitmuse.apiKey`
- `commitmuse.model`
- `commitmuse.requestFormat`
- `commitmuse.useDefaultPrompt`
- `commitmuse.outputLanguage`
- `commitmuse.commitRuleSource`
- `commitmuse.customPrompt`
- `commitmuse.enableStreaming`
- `commitmuse.maxDiffBytes`
- `commitmuse.includeStaged`
- `commitmuse.includeUnstaged`

## Files Created For Continuity

- `AI_SESSION_PROMPT.md`
  - Use this as the context prompt for new AI sessions.
  - Describes the project goal, constraints, MVP workflow, and expected output.
- `DEVELOPMENT_PROGRESS.md`
  - Tracks development state and next steps.

## Immediate Next Steps

1. Press `F5` in VS Code and open the CommitMuse Activity Bar panel in Extension Development Host.
2. Configure `AI 接口地址` in the CommitMuse 配置 panel.
3. Click `测试 AI 接口`.
4. Open a Git project with changes and click `生成并填入提交框`.
5. Validate that the generated message appears in the Source Control commit input box.
6. Add better handling for untracked files. Current Git diff does not include file content for untracked files.
7. Add support for provider-specific direct calls if needed.

## MVP Acceptance Criteria

- Running `CommitMuse: 生成提交信息` works from the command palette.
- Clicking the `CommitMuse: 填入提交信息` Source Control button writes a generated message into the Git commit input box.
- CommitMuse Activity Bar panel is available after extension activation.
- AI settings can be edited from the CommitMuse Settings panel.
- If no workspace is open, the extension shows a clear warning.
- If the workspace has no Git changes, the extension shows a clear info message.
- If changes exist, staged and unstaged diffs are collected.
- Diff content is capped to avoid sending overly large payloads.
- AI summary opens in a Markdown editor tab.
- Errors from Git or the AI endpoint are shown with actionable messages.

## Validation Completed

Completed on 2026-05-09:

```bash
npm run check-types
npm run lint
npm run compile
```

All passed.

## Proposed First API Contract

Request:

```json
{
  "prompt": "string"
}
```

Response:

```json
{
  "summary": "string"
}
```

Recommended default endpoint during local development:

```text
http://localhost:3000/api/summarize
```

## Notes And Risks

- Do not commit API keys.
- Avoid sending huge diffs directly to an AI provider.
- Lock files, generated files, and binary files should be ignored or summarized by filename later.
- The first version should use Git CLI via `execFile`; VS Code Git extension integration can be added after the MVP works.
