# Alibaba-Style Commit Convention

Use this built-in rule when the current repository does not provide its own commit convention.

## Format

Prefer Conventional Commits:

```text
<type>(<scope>): <subject>
```

`scope` is optional. Use it when the changed module is clear.

## Types

- `feat`: new feature
- `fix`: bug fix
- `docs`: documentation only
- `style`: formatting, whitespace, or style-only changes
- `refactor`: code change that is neither a feature nor a bug fix
- `perf`: performance improvement
- `test`: tests
- `build`: build system or dependency changes
- `ci`: CI/CD changes
- `chore`: maintenance task
- `revert`: revert previous commit

## Subject

- Keep it concise and accurate.
- Describe the actual change.
- Prefer present tense.
- Do not use vague messages such as `update code`.
- Do not invent behavior that is not present in the diff.

## Split Commit Guidance

If the diff contains multiple unrelated changes, recommend splitting them in preview mode.
