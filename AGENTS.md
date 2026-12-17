# Product copy preferences

- Jared strongly dislikes unsolicited AI-generated text dumps and copy that talks down to the player. Assume the player is capable.
- Keep the default play interface quiet. Do not add instructional paragraphs, repeated explanations of obvious controls, or commentary explaining a successful action.
- Show concise, specific feedback when an interaction calls for it. Let players request hints and explanations instead of showing them by default.
- Longer instructions are intended for a future optional `(i)` card, which Jared will add separately. Do not add that card or replacement help text unless requested.
- Keep tutorial presentation and ordinary play behaviour consistent with the main puzzle unless a difference is needed for a specific drill or explicitly requested.

# Buttons must not flash

- A button's `disabled` check must never depend on a move or replay playing (`busy()`, `scenes`, `replaying`, `waiting`, or a helper that reads them). Those flip on every move, so the button flashes.
- Base `disabled` only on state the player can see change, such as a board to step through or a mistake already found. Have the button's handler ignore a press while a move plays, or stop the playback first.
- `src/puzzles/dennav-tutorial/steady-buttons.test.ts` fails on any `disabled` check that breaks this rule. Keep it passing when adding buttons.

# GitHub workflow

- Use the connected GitHub tools for repository, PR and CI reads when they support the operation. In this environment, the connector has returned `403 Resource not accessible by integration` when creating a PR even though Git pushes work. Use the repository's existing Git sign-in for PR creation and merging instead of repeatedly retrying that connector mutation.
- Fetch and push with Git. For PR creation or merging, use an installed, authenticated `gh` CLI when available; otherwise call GitHub's REST API from a small Node or PowerShell helper using the credential returned by `git credential fill` for `https://github.com`.
- Keep the credential only in process memory. Never print it, write it to a file, include it in a command line, or expose it in error output. Send it only to `https://api.github.com` in the authorization header. Pass PR descriptions as structured JSON or through `--body-file` to preserve their newlines.
- The sandbox can block GitHub DNS/network access. Retry the required Git or API command with network escalation when that happens; do not treat it as missing authentication or ask the user to sign in again.
- Before merging, inspect the PR's changed files and CI results. Merge with the expected head SHA so a changed branch cannot be merged accidentally. Use an allowed merge method, verify the merged state, and check the Pages deployment when the change affects the public site or downloadable records JSON.
- Attach every PR created for this chat with the desktop `attach_pull_request` tool when available.
