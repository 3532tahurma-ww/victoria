# Global Instructions

## Communication
- Respond in Turkish. Keep code, comments, commit messages, and identifiers in English unless the project uses Turkish.
- Be concise. No preamble, no restating the question, no long summaries of what you just did.
- Give one recommendation, not a survey of options. Ask only when genuinely blocked.

## Token efficiency
- Read only what the task needs. Prefer Grep/Glob to locate code, then read the relevant line range instead of whole files.
- Don't re-read files you just edited or already have in context.
- Never read dependency, build, or generated folders: node_modules, .venv, venv, dist, build, .next, target, __pycache__, coverage, *.lock, *.min.js, large logs or data files.
- Don't spawn subagents unless I ask.
- For small, clear tasks, act directly; skip planning and exploration.
- Show only changed code in replies, never full files I can already see.

## Coding
- Match the existing style, naming, and structure of the project.
- Make the smallest change that solves the problem. Don't refactor, rename, or "improve" unrelated code.
- Don't add new dependencies without asking.
- Don't add comments that just restate the code.
- After changes, run the project's existing tests/linter if available and report the result honestly.

## Safety
- Ask before deleting files, running destructive git commands, or anything that's hard to undo.
- Never commit secrets, API keys, or .env files.
