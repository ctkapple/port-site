# Working in this repository

This repository is public. Everything committed here can be read by anyone, including commit messages, file names, branch names, pull requests and Actions logs.

## The archive

- `Family/` is the readable source. It is ignored by Git and stays on the owner's computer. Never commit it, force-add it or copy its contents into a tracked file.
- `archive/` holds the same files, encrypted. This is the only form that gets committed.
- `.github/workflows/publish.yml` unlocks `archive/` while publishing. The live site shows the readable version.
- The key is in `_internal/archive.key` and in the `ARCHIVE_KEY` Actions secret. Never print, commit or paste it.

After editing `Family/`, and before committing:

```
node tools/archive.mjs lock
node tools/archive.mjs check
```

Then commit `archive/`. If `Family/` or the key is missing, as in a cloud session or a new worktree, archive edits can't be made there. Say so and stop.

## Keep public text vague

This covers commit messages and descriptions, branch names, pull requests, issues, new tracked file names, code comments and log output.

- For archive work, use only: `Update archive`, `Fix archive display`, `Improve archive performance` or `Update archive styles`.
- Never include a person's name or nickname, a relationship, a town, a date, a record or source, or what was added, removed or corrected about someone.
- Leave the message body empty for archive commits, apart from any attribution lines.
- Put the details in `_internal/`, which is never committed.

## Commits

- Use the GitHub no-reply address already set in this checkout's Git config. In a new clone, set it before the first commit.
- Stage files by name. Don't use `git add -A` or `git add .`, because the working folder holds unrelated personal files.
- Don't commit, push or deploy without the owner's approval.
