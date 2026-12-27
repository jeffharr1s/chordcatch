# Keeps work from getting lost between sessions and computers.
#   -Start : get the latest main and say what state this folder is in.
#   -Save  : commit everything and push it to a branch, in this folder and its
#            other worktrees. Never commits to main, merges or force-pushes.
# Run by the Claude Code hooks (docs/autosave.md), or by hand.
param([switch]$Start, [switch]$Save)

$ErrorActionPreference = 'Continue'
# Fail with a message instead of waiting for a sign-in nobody sees.
$env:GIT_TERMINAL_PROMPT = '0'
$env:GCM_INTERACTIVE = 'never'
Set-Location (Split-Path $PSScriptRoot -Parent)

# The repository is public: stop if anything added looks like a key.
$keyPattern = 'sk-[A-Za-z0-9_-]{20,}|gsk_[A-Za-z0-9]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|mongodb(\+srv)?://[^/\s:]+:[^@\s]+@|-----BEGIN [A-Z ]*PRIVATE KEY'
$audioPattern = '\.(m4a|webm|mp3|wav|aac|ogg|flac|mp4|caf|3gp)$'
$notes = New-Object System.Collections.Generic.List[string]

function Save-Folder($folder) {
    Set-Location -LiteralPath $folder
    $name = Split-Path $folder -Leaf
    $branch = git branch --show-current
    $changes = @(git status --porcelain)
    $made = $false

    foreach ($state in 'MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD') {
        if (Test-Path (git rev-parse --git-path $state)) {
            $notes.Add("$name NOT saved to GitHub: a merge or rebase is unfinished.")
            return
        }
    }
    $unpushed = [int](git rev-list --count HEAD --not --remotes=origin)
    if ($changes.Count -eq 0 -and $unpushed -eq 0) { return }

    # main only changes through pull requests, so unfinished work gets its own branch.
    if (-not $branch -or $branch -eq 'main') {
        $before = @(if ($branch) { 'main' } else { '--detach'; git rev-parse HEAD })
        $branch = "wip/$(Get-Date -Format 'yyyyMMdd-HHmmss')"
        git switch --quiet -c $branch 2>$null | Out-Null
        if ($LASTEXITCODE -ne 0) { $notes.Add("$name NOT saved: could not make a branch."); return }
        $made = $true
    }

    $kept = @()
    if ($changes.Count -gt 0) {
        git add --all 2>$null | Out-Null
        # New recordings and very large files stay on this computer.
        foreach ($file in @(git -c core.quotepath=off diff --cached --name-only --diff-filter=A)) {
            $size = if (Test-Path -LiteralPath $file) { (Get-Item -LiteralPath $file -Force).Length } else { 0 }
            if ($file -match $audioPattern -or $size -gt 5MB) {
                git reset --quiet -- $file 2>$null | Out-Null
                $kept += $file
            }
        }
        if (@(git diff --cached --unified=0 | Where-Object { $_ -match '^\+' -and $_ -match $keyPattern }).Count -gt 0) {
            git reset --quiet 2>$null | Out-Null
            $notes.Add("$name NOT saved to GitHub: a changed file looks like it contains a key or password. Ask Claude to find it.")
            return
        }
        git diff --cached --quiet
        if ($LASTEXITCODE -ne 0) {
            git commit --quiet -m "WIP: automatic save" 2>$null | Out-Null
            if ($LASTEXITCODE -ne 0) { $notes.Add("$name NOT saved: the commit failed."); return }
        }
        if ([int](git rev-list --count HEAD --not --remotes=origin) -eq 0) {
            # Only files that stay here changed: don't leave an empty branch behind.
            if ($made) {
                git switch --quiet @before 2>$null | Out-Null
                git branch --quiet -D $branch 2>$null | Out-Null
            }
            return
        }
    }

    git push --quiet -u origin "HEAD:refs/heads/$branch" 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) {
        $notes.Add("$name saved on this computer, but NOT on GitHub: the push to $branch failed.")
        return
    }
    $left = if ($kept.Count) { " Left on this computer only: $($kept -join ', ')." } else { '' }
    $notes.Add("$name saved to GitHub on branch $branch.$left")
}

if ($Start) {
    git fetch --quiet origin 2>$null
    if ($LASTEXITCODE -ne 0) { "Could not reach GitHub, so this ChordCatch folder may be out of date."; exit 0 }
    $branch = git branch --show-current
    $changes = @(git status --porcelain).Count
    if ($branch -eq 'main' -and $changes -eq 0) { git merge --quiet --ff-only origin/main 2>$null | Out-Null }
    $behind = [int](git rev-list --count HEAD..origin/main)
    $ahead = [int](git rev-list --count origin/main..HEAD)
    "ChordCatch folder: branch '$branch', $changes unsaved files, $behind commits behind main, $ahead not in main."
    if ($behind -gt 0) { "Tell the user, and merge origin/main into this branch before changing anything." }
    exit 0
}
if (-not $Save) { "Use -Start or -Save."; exit 1 }

foreach ($line in @(git worktree list --porcelain)) {
    if ($line -match '^worktree (.+)$' -and (Test-Path -LiteralPath $Matches[1])) { Save-Folder $Matches[1] }
}
# Claude Code shows systemMessage to the user.
if ($notes.Count) { @{ systemMessage = "ChordCatch: " + ($notes -join ' ') } | ConvertTo-Json -Compress }
exit 0
