# Tencent-Style Commit Convention

Use this built-in rule when the project wants a practical team-oriented commit convention.

## Format

Prefer a clear type prefix:

```text
<type>: <subject>
```

Use scope when it improves clarity:

```text
<type>(<scope>): <subject>
```

## Types

- `feat`: feature or product capability change
- `fix`: bug fix or defect repair
- `optimize`: user experience, performance, or implementation optimization
- `refactor`: internal refactor without behavior change
- `docs`: documentation change
- `style`: formatting, lint, or style-only change
- `test`: test-related change
- `build`: dependency, build, package, or tooling change
- `ci`: CI/CD pipeline change
- `chore`: daily maintenance task
- `revert`: revert previous change

## Subject

- Prefer short and explicit messages.
- Focus on user-visible or module-visible impact.
- Avoid empty words such as `modify`, `update`, or `adjust` without specific object.
- If the changed module is clear, include a scope such as `auth`, `api`, `ui`, `config`, or the package/module name.
- Keep the first line concise enough for Git history review.

## Review Guidance

- If the diff mixes unrelated changes, recommend splitting commits in preview mode.
- If risk is visible from the diff, mention it in preview mode.
