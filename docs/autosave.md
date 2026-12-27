# Automatic saving

[scripts/sync-work.ps1](../scripts/sync-work.ps1) runs from two Claude Code hooks:

- **When a session starts:** gets the latest `main` and reports what state the folder is in.
- **Each time Claude finishes a reply:** commits everything and pushes it, in this folder and its other worktrees. Work on `main` goes to a new `wip/<date>` branch, because `main` only changes through pull requests.

It never merges, deletes or force-pushes. Recordings, files over 5 MB and anything
git ignores (such as `.env`) stay on the computer, and it refuses to save if a
change looks like it contains a key. You see a message for each save and each failure.

## Set it up on another computer

Create `.claude/settings.local.json` in the ChordCatch folder, or add the `hooks`
part if the file exists, then start a new Claude Code session:

```json
{
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "powershell -NoProfile -ExecutionPolicy Bypass -File \"$CLAUDE_PROJECT_DIR/scripts/sync-work.ps1\" -Start",
            "timeout": 60
          }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "powershell -NoProfile -ExecutionPolicy Bypass -File \"$CLAUDE_PROJECT_DIR/scripts/sync-work.ps1\" -Save",
            "timeout": 120
          }
        ]
      }
    ]
  }
}
```

To save by hand:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\sync-work.ps1 -Save
```
