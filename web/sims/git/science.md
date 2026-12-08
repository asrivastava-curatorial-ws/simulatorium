## What Git is

Git stores a project as a chain of **commits**. Each commit is a complete snapshot of every tracked file, a message, an author, and a link to the commit or commits it grew from. Because each commit names its parents, the history forms a graph that can fork and join.

- A **branch** is nothing but a name that points at one commit and moves forward when you commit.
- **HEAD** says which branch (or commit) you are on.
- The **working folder** holds the files you edit. The **staging area** (or index) holds what the next commit will contain. `git add` copies from the first to the second; `git commit` turns the second into a new commit.
- A **remote** such as *origin* is another copy of the repository. `git fetch` brings its new commits to you, `git push` sends yours to it, and `git pull` is fetch followed by merge.

## What this simulator does faithfully

- Commits are snapshots with parent links, and names (branches, tags, HEAD, origin/…) are pointers, exactly as in Git.
- The three areas behave as Git's do, including `commit -a`, `restore`, `restore --staged`, `reset --soft/--mixed/--hard` and `stash`.
- **Merging** finds the common ancestor of the two commits and merges every file line by line from it (a three-way merge). If only one side changed a region, that change wins; if both changed the same lines, the file gets Git's conflict markers and the merge waits for you.
- **Fast-forward** when one side has nothing new; a merge commit with two parents otherwise.
- `cherry-pick`, `revert` and `rebase` are built from the same three-way merge.
- **Push** is refused unless the server's branch is an ancestor of yours, which is the rule that protects other people's work.
- The reflog remembers where HEAD has been, so a `reset --hard` can be undone.

## What is simplified

- Commit names are seven-character fingerprints, not real SHA-1 or SHA-256 hashes, and nothing is compressed or stored on disk.
- One flat folder: no sub-folders, no `.gitignore`, no file modes, no renames.
- There is no text editor in the terminal: give commit messages with `-m`. A merge commit gets its usual default message.
- A rebase that meets a conflict is undone as a whole instead of stopping half-way.
- `git log --graph` prints a simple list; the picture above the terminal is the real graph.
- One remote (origin) and no authentication.

## Sources

- S. Chacon, B. Straub, *Pro Git*, 2nd ed., Apress, 2014 (free at git-scm.com/book): chapters 2, 3, 7 and 10.
- The Git reference manual, git-scm.com/docs.
- S. Khanna, K. Kunal, B. C. Pierce, "A formal investigation of diff3", FSTTCS 2007: the three-way merge.
