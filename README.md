# bitbucket-mcp

A production-grade, open-source **Model Context Protocol (MCP)** server that integrates with **Bitbucket Cloud**. Expose your Bitbucket repositories and pull requests as MCP tools — ready to use with Claude Desktop and any other MCP-compatible client.

---

## What is MCP?

The [Model Context Protocol](https://modelcontextprotocol.io) is an open standard that lets AI models (like Claude) communicate with external tools and data sources in a structured, secure way. An MCP server exposes *tools* that an AI client can call, with typed inputs and structured outputs.

## What is this project?

`bitbucket-mcp` is an MCP server that wraps the Bitbucket Cloud REST API v2. Once connected to Claude Desktop, you can ask Claude to:

- List all repos in your workspace
- Show open (or merged/declined) pull requests
- Fetch PR details, diffs, and commit history
- Post, reply to, edit, delete, publish and resolve review comments
- Approve, request changes on, create, merge or decline PRs
- Check changed files, CI status and PR activity
- Read files and browse branches, tags, commits and pipelines
- Manage tasks on PRs (list, create, resolve, delete)

---

## Features

### Pull requests

| Tool | Description |
|---|---|
| `list_pull_requests` | List PRs; filter by state, author, reviewer, source/destination branch, or a raw Bitbucket `query` |
| `get_pull_request_details` | Full PR info: reviewers, participants, merge commit |
| `get_pull_request_diff` | Raw unified diff (large diffs safely truncated) |
| `get_pull_request_diffstat` | Changed files with status and added/removed line counts (cheap alternative to the full diff) |
| `list_pull_request_commits` | All commits in a PR |
| `get_pull_request_statuses` | CI/build statuses for a PR (is it safe to merge?) |
| `get_pull_request_activity` | Activity log: updates, approvals, comments |
| `create_pull_request` | Create a PR (title, source/destination branch, description, reviewers) |
| `update_pull_request` | Update a PR's title, description and/or reviewers |
| `merge_pull_request` | Merge a PR (merge commit / squash / fast-forward). Requires `confirm: true` |
| `decline_pull_request` | Decline a PR with an optional reason. Requires `confirm: true` |

### Review

| Tool | Description |
|---|---|
| `approve_pull_request` / `unapprove_pull_request` | Approve a PR, or remove your approval |
| `request_changes_pull_request` / `remove_request_changes_pull_request` | Request changes, or withdraw the request |
| `list_pull_request_comments` | List all comments (general and inline), including `parent_id` for replies and `pending` for drafts |
| `create_pull_request_comment` | Post a general comment, or reply in-thread (including to inline comments) with `parent_id` |
| `create_inline_pull_request_comment` | Post an inline comment pinned to a file and line |
| `update_pull_request_comment` | Edit one of your comments |
| `delete_pull_request_comment` | Delete one of your comments |
| `publish_pending_comments` | Publish your draft comments (all, or specific `comment_ids`) |
| `resolve_comment_thread` / `reopen_comment_thread` | Resolve or reopen an inline comment thread |

> Comments are created as **pending (draft)**. Use `publish_pending_comments` to submit them so others can see them.

### Tasks

| Tool | Description |
|---|---|
| `list_pull_request_tasks` | List all tasks on a PR |
| `create_pull_request_task` | Create a task on a PR (optionally attach to a comment) |
| `update_pull_request_task` | Update task content or mark it RESOLVED / UNRESOLVED |
| `delete_pull_request_task` | Delete a task from a PR |

### Repository

| Tool | Description |
|---|---|
| `list_repositories` | List all repos in a workspace (paginated) |
| `get_file_content` | Read a file at a branch, tag or commit (large files truncated) |
| `list_branches` / `list_tags` | List branches or tags, optionally filtered by name |
| `get_commit` | Get a single commit by hash |
| `get_default_reviewers` | List default reviewers and their UUIDs |
| `list_pipelines` / `get_pipeline` | View recent Pipelines runs and one run's state/result |
| `trigger_pipeline` | Start a pipeline on a branch (optionally a custom pipeline). Requires `confirm: true` |

> **Safety:** `merge_pull_request`, `decline_pull_request` and `trigger_pipeline` require an explicit `confirm: true` argument, so the model can't call them by accident.

---|---|
| `list_repositories` | List all repos in a workspace (paginated) |
| `list_pull_requests` | List PRs with optional state filter |
| `get_pull_request_details` | Full PR info: reviewers, participants, merge commit |
| `get_pull_request_diff` | Raw unified diff (large diffs safely truncated) |
| `list_pull_request_commits` | All commits in a PR |
| `list_pull_request_comments` | List all comments on a PR (general and inline) |
| `create_pull_request_comment` | Post a general comment on a PR (posted as pending/draft) |
| `create_inline_pull_request_comment` | Post an inline review comment pinned to a file and line (posted as pending/draft) |
| `list_pull_request_tasks` | List all tasks on a PR |
| `create_pull_request_task` | Create a task on a PR (optionally attach to a comment) |
| `update_pull_request` | Update a PR's title and/or description |
| `update_pull_request_task` | Update task content or mark it RESOLVED / UNRESOLVED |
| `delete_pull_request_task` | Delete a task from a PR |

---

## Requirements

- **Node.js 18+**
- A **Bitbucket Cloud** account
- A **Bitbucket App Password** (see below)

---

## Installation

```bash
# Clone the repository
git clone https://github.com/your-org/bitbucket-mcp.git
cd bitbucket-mcp

# Install dependencies
npm install

# Build
npm run build
```

---

## Environment Setup

Copy the example env file and fill in your credentials:

```bash
cp .env.example .env
```

Edit `.env`:

```env
BITBUCKET_USERNAME=your_bitbucket_username
BITBUCKET_APP_PASSWORD=your_app_password
LOG_LEVEL=info
```

### How to create a Bitbucket App Password

1. Log in to [bitbucket.org](https://bitbucket.org)
2. Click your avatar → **Personal settings**
3. Go to **App passwords** → **Create app password**
4. Give it a label (e.g. `mcp-server`)
5. Select the following permissions:
   - **Repositories**: `Read`
   - **Pull requests**: `Read`, `Write` (Write needed for comments, approvals, creating/updating/merging PRs)
   - **Pipelines**: `Read`, `Write` (only needed for the pipeline tools; Write only for `trigger_pipeline`)
6. Click **Create** and copy the generated password into `.env`

> **Security:** App passwords are scoped and can be revoked at any time. Never use your actual Bitbucket password.

---

## Running Locally

```bash
# Development mode (with hot reload)
npm run dev

# Production
npm run build
npm start
```

The server communicates over **stdio** — it has no HTTP port. It is designed to be launched by an MCP client such as Claude Desktop.

---

## Connecting to Claude Desktop

Add the following to your Claude Desktop config file:

**macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
**Windows:** `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "bitbucket": {
      "command": "node",
      "args": ["/absolute/path/to/bitbucket-mcp/dist/server.js"],
      "env": {
        "BITBUCKET_USERNAME": "your_bitbucket_username",
        "BITBUCKET_APP_PASSWORD": "your_app_password",
        "LOG_LEVEL": "info"
      }
    }
  }
}
```

> Replace `/absolute/path/to/bitbucket-mcp` with the actual path where you cloned the repo.

After saving, **restart Claude Desktop**. You should see the Bitbucket tools available in Claude's tool list.

### Example prompts

```
"List all repositories in my workspace 'acme-corp'"
"Show me the open pull requests in repo 'backend-api'"
"Fetch the diff for PR #42 in workspace 'acme-corp', repo 'backend-api'"
"List all comments on PR #42 in 'backend-api'"
"Post a comment on PR #42: 'LGTM! Great work on the refactor.'"
"List all tasks on PR #42 in 'backend-api'"
"Create a task on PR #42: 'Add unit tests for the new endpoint'"
"Mark task 7 on PR #42 as resolved"
"Delete task 7 from PR #42"
"Reply to comment 101 on PR #42: 'Fixed in the latest commit'"
"Show which files changed in PR #42 and how many lines"
"Approve PR #42" / "Request changes on PR #42"
"Publish my draft comments on PR #42"
"Is CI passing on PR #42?"
"Create a PR from 'feature/login' into 'main' titled 'Add login'"
"Update the title and description of PR #42"
"Show me the contents of src/server.ts on branch 'feature/login'"
"List open PRs by Ada Lovelace targeting 'main'"
"Merge PR #42 with squash"
```

---

## Development

```bash
# Lint
npm run lint

# Tests
npm test

# Format
npm run format

# Watch mode
npm run dev
```

---

## Troubleshooting

**Server fails to start with "Missing required environment variable"**
→ Make sure `.env` exists and both `BITBUCKET_USERNAME` and `BITBUCKET_APP_PASSWORD` are set.

**401 Unauthorized errors**
→ Verify your App Password is correct and has the required permissions (Repositories: Read, Pull requests: Read/Write).

**403 Forbidden errors**
→ Your account may not have access to the workspace or repository you're querying.

**Tools not appearing in Claude Desktop**
→ Check that the path in `claude_desktop_config.json` is correct and the build has run (`npm run build`). Restart Claude Desktop after config changes.

**Replies or inline comments don't show up for others**
→ Comments are created as drafts. Run `publish_pending_comments` to submit them.

**Inline comment fails with a 400 error**
→ The `file_path` and `line_number` must exist in the PR diff. Use `get_pull_request_diffstat` / `get_pull_request_diff` to confirm the path and a changed line.

**Large diffs are truncated**
→ By design. Diffs over 500,000 characters are truncated with a notice appended. This prevents overwhelming the LLM context window.

---

## Security Considerations

- **Credentials are never logged.** The Axios interceptors strip auth headers from all log output.
- **No hardcoded secrets.** All credentials are loaded exclusively from environment variables.
- **All tool inputs are validated** with [Zod](https://zod.dev) before any API call is made.
- **Comment length is capped** at 10,000 characters to prevent abuse.
- Use App Passwords (not your account password); they can be individually revoked.
- Run the server with the minimum required App Password permissions.

---

## Project Structure

```
bitbucket-mcp/
├── src/
│   ├── server.ts              # MCP server entry point
│   ├── config/
│   │   └── index.ts           # Env var loading & validation
│   ├── services/
│   │   ├── bitbucket.client.ts  # Axios client with auth & interceptors
│   │   └── bitbucket.service.ts # Bitbucket API methods
│   ├── tools/
│   │   ├── define-tool.ts       # Shared registration helper (logging + error handling)
│   │   ├── review-tools.ts      # Approve, request changes, comment edit/delete/publish/resolve
│   │   ├── pr-lifecycle-tools.ts # Create/merge/decline PR, diffstat, statuses, activity
│   │   ├── repo-tools.ts        # File content, branches, tags, commits, reviewers, pipelines
│   │   ├── list-repositories.ts
│   │   ├── list-pull-requests.ts
│   │   ├── get-pull-request-details.ts
│   │   ├── get-pull-request-diff.ts
│   │   ├── list-pr-commits.ts
│   │   ├── list-pr-comments.ts
│   │   ├── create-pr-comment.ts
│   │   ├── create-inline-pr-comment.ts
│   │   ├── list-pr-tasks.ts
│   │   ├── create-pr-task.ts
│   │   ├── update-pr-task.ts
│   │   ├── update-pull-request.ts
│   │   └── delete-pr-task.ts
│   └── utils/
│       ├── logger.ts          # Pino logger (stderr only)
│       ├── errors.ts          # Error normalization
│       └── pagination.ts      # Auto-pagination utility
├── tests/                     # node:test suites (service + MCP tool tests)
├── .env.example
├── .gitignore
├── .eslintrc.json
├── .prettierrc
├── LICENSE
├── package.json
├── tsconfig.json
└── README.md
```

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
