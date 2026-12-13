# Connecting apps (ORY-354): plan

Status: proposal for Shubham to approve. Research only, no feature code. 2026-12-13.

## Recommendation

Use each vendor's official remote MCP server for the tools. Run the OAuth ourselves in the Workers API. Keep the tokens encrypted in the user's `UserStore` Durable Object. Before each turn, hand the local agent a short-lived access token per app, sent as `Authorization: Bearer` to the vendor's server.

So we write no tool code and host no MCP server. We only write a small OAuth broker, and Atlas can use the same tokens later.

- **Linear, Notion, GitHub, Google Calendar:** as above. Calendar needs Google's sensitive-scope verification, but no security assessment.
- **Gmail:** as above, after Google's restricted-scope verification and the yearly CASA assessment. Until then, a beta of under 100 users.
- **Slack:** on hold. Its MCP server only serves Marketplace apps and internal apps [9]. The Marketplace turns down apps that "do not include functionality in Slack" [10].

Ship Linear and Google Calendar first.

## The three approaches

| | 1. Vendor MCP, Claude Code signs in | 2. Our OAuth in the Workers API | 3. Connector service |
|---|---|---|---|
| Setup (estimate) | Little code, but the user needs a terminal | About 1 week, then ½ day per app | 2–3 days |
| Apps today | Six of six have a server (table below) | Same servers. Slack is blocked | Six of six |
| Who holds tokens | Claude Code, in the macOS Keychain [1] | Us, encrypted in the user's Durable Object | The vendor's cloud [17][18] |
| Cost | $0 | $0 in fees. CASA for Gmail costs about $500–4,500 a year | $25–150 a month to start (table below) |
| Local agent now | Only without our lock-down | Yes | Yes |
| Atlas later | No: the tokens stay on the Mac | Yes, with the same tokens | Yes |
| What the user sees | Terminal, `claude mcp login`, then a browser | Connect, one browser window, back in Oryxa: 2–4 clicks | Same as 2. The consent screen names the vendor unless we bring our own OAuth apps |

**1. Claude Code signs in.** The Agent SDK "doesn't open a browser or run an interactive OAuth flow". A server without a token shows as `needs-auth`. The fix is to "complete the OAuth flow in your own application and pass the resulting access token in the server's `headers`" [2]. The CLI signs in with `/mcp` or `claude mcp login`, stores tokens in the macOS keychain and refreshes them [1]. Oryxa can't start that flow, and our lock-down (`strictMcpConfig: true`, `settingSources: []`) ignores it anyway. So yes, the app can run OAuth and hand in the token, and it should.

- **Side option (half-day spike):** Claude Code loads a user's claude.ai connectors when they sign in with a Claude plan, but `strictMcpConfig` turns them off [3][24]. It would be a free bonus, not the plan: API-key users and Atlas can't use it.

**2. Our OAuth.** GitHub, Slack and Google have no dynamic client registration [4][9][12], and GitHub and Slack need a client secret, so a server must be in the loop. A Durable Object runs one request at a time, so refreshes can't race; Notion is reported to rotate refresh tokens [6]. Hosting our own MCP server too (Cloudflare `McpAgent` [15]) means writing every tool, about 1–2 weeks per app, so skip it. The cost: we become a custodian, and one leaked key exposes every user's apps.

**3. Connector service.** It's quick, but the vendor holds the tokens, and every user must reconnect if we leave.

| Service | Entry price | Tokens |
|---|---|---|
| Composio | Free: 10,000 tool calls a month. Paid "Standard" ($18 a seat) is "Coming soon" [17] | "Composio has custody". Bring your own cloud on Enterprise [17] |
| Pipedream Connect | $99 a month yearly or $150 monthly, with 100 users, then $2 per user [18] | "never exposed to your app" [18] |
| Arcade | Free: 2,000 calls a month. $25 a month + $0.01 per call [19] | Arcade's cloud. Your own cloud on Enterprise [19] |
| Nango | Free: 10 connections. $50 a month + $0.29 per connection [20] | Nango's cloud. Free self-hosting covers auth only (open source, less lock-in) [20] |

## Per-app availability today

| App | Official remote MCP server | Takes our OAuth token | Review before launch |
|---|---|---|---|
| Linear | `mcp.linear.app/mcp`, plus `/mcp/readonly` [5] | Yes, as `Bearer` [5] | None |
| Notion | `mcp.notion.com/mcp` [7] | Yes, through its MCP OAuth with PKCE [6] | None |
| GitHub | `api.githubcopilot.com/mcp/`, GA [4] | Yes, an OAuth-app token or PAT. No dynamic registration [4] | None. Org admins may need to approve our app [4] |
| Google Calendar | `calendarmcp.googleapis.com/mcp/v1` [12] | Yes, from our Google client marked "AI-powered agent" [12] | Sensitive-scope verification |
| Gmail | `gmailmcp.googleapis.com/mcp/v1` [12] | Same as Calendar | Restricted-scope verification + yearly CASA |
| Slack | `mcp.slack.com/mcp` [9] | Only from Marketplace or internal apps. Unlisted apps "can't" [9] | Marketplace review [10] |

The Slack Web API is no way around this either. Apps outside the Marketplace get `conversations.history` at 1 request a minute [11].

## Gmail and Google Calendar

- **Use Google's MCP servers.** From 1 February 2027, "External AI agents … must use Google Workspace MCP servers or the Google Workspace command-line interface". Agents that call the REST APIs directly are held to Standard Tier quotas, which are 5,000 requests a day per project [13].
- **Scopes.** Google's Gmail server asks for `gmail.readonly`, `gmail.compose`, `gmail.modify` and `gmail.settings.basic` [12]. All four are restricted [14]. The Calendar server asks for `calendar.calendarlist.readonly`, `calendar.events.freebusy`, `calendar.events.readonly` and `calendar.events` [12]. None of those is restricted [14].
- **Scopes that avoid CASA:** `gmail.send` (sensitive), `gmail.labels` (non-sensitive) and the Calendar scopes [14]. Google's Gmail server needs more, so reading mail means CASA.
- **Why CASA applies:** "If you store restricted scope data on servers (or transmit), then you must go through a security assessment" [14]. Mail content goes to Anthropic's API.
- **Timeline and cost:** about 6 weeks for verification (not guaranteed), then 2–3 weeks for a Tier 2 assessment. Plan for 2–3 months, every 12 months [14][22]. Google charges nothing; assessors charge about $500–4,500 [22][23].
- **Before verification:** apps with "fewer than 100 users" are exempt but show an "unverified app" screen [16]. In testing mode, only listed test users can sign in, and refresh tokens last 7 days [16][25].
- **Policy duties:** apps must "granularly require users to confirm" each agentic tool call, and must protect against prompt injection [13].

## Approvals (ORY-341)

- MCP tools arrive as `mcp__<server>__<tool>` and need permission by default [2]. Our `PreToolUse` hook and `canUseTool` already see every call.
- **Rule:** allow a short per-app list of read tools (search, get, list). Every other call shows an approval card with the app, the action and the exact input (recipients and body, or issue title). No answer means deny.
- Annotations such as `readOnlyHint` can label the card but are only hints [8], so we keep our own list. As a second layer, `setMcpServers` takes `permission_policy: 'always_ask'` per tool [24].
- Mail, issue and page text is untrusted. Approval cards are our main defense against prompt injection, so sends are never auto-approved. For read-only Linear, use `/mcp/readonly` [5].

## Rollout

- **Phase 0, about 1 week:** broker routes, storage, the `oryxa://apps/callback` deep link, the token hand-off, approval rules, and Settings › Apps with Connect and Disconnect. Plus the claude.ai spike.
- **Phase 1: Linear, then Google Calendar.** Linear is the simplest full test: dynamic registration, a `Bearer` token, a read-only endpoint and no review. We also use it every day. Calendar proves the Google path that Gmail needs, without CASA. It starts Google's review, the slowest step, on day one.
- **Phase 2: GitHub and Notion.** No review is needed.
- **Phase 3: Gmail,** once verification and CASA pass. Until then, a beta of under 100 users.
- **Phase 4: Slack,** after question 3.

## API routes and storage

- `GET /apps`: for each app, whether it's connected, the account, the scopes and when it was connected.
- `POST /apps/:app/connect`: returns the vendor's sign-in URL, with PKCE and a `state` that names the user's Durable Object and expires in 10 minutes.
- `GET /apps/:app/callback`: public. It checks `state`, exchanges the code with the client secret, stores the tokens and redirects to `oryxa://apps/callback`.
- `POST /apps/tokens`: returns `{ app: { url, accessToken, expiresAt } }` and refreshes tokens when needed. The desktop calls it before each turn.
- `DELETE /apps/:app`: revokes the token where the vendor allows it, then deletes it.
- **Storage in `UserStore`:** `app:<id>` holds the encrypted tokens, expiry, scopes and account. `oauth-state:<state>` holds a pending sign-in. Tokens use AES-GCM with a new Worker secret `APPS_TOKEN_KEY` and the user ID as additional data. Refresh tokens never leave the API. Each vendor's client secret is a Worker secret.
- **Local agent:** add `apps` to `WorkspaceExtra`. Add the servers with `query.setMcpServers(...)`, not the `mcpServers` option. The SDK passes that option as a `--mcp-config` argument, where `ps` can show the token [24]. Add an `mcp__` branch to `checkToolCall`.

## Open questions for Shubham

1. Are you OK with our servers holding users' refresh tokens? The privacy policy must say so.
2. Gmail: pay for CASA, stay under 100 users, or start with Composio's managed Google app? That app skips our verification but shows Composio's name on the consent screen [21].
3. Slack: build a real in-Slack app for the Marketplace, use a connector service for Slack only, or drop Slack from v1?
4. Can users "always allow" a write tool (for example, creating a Linear issue), or is every write asked?
5. The agent may not edit files today. May it write to apps once the user approves?
6. If Atlas stays on hold for more than about 6 months, do we still want tokens on the server?
7. Google needs a verified domain, a homepage and a privacy policy. Which domain do we use?

## Sources

1. Claude Code, MCP (OAuth, `claude mcp login`, keychain storage): https://code.claude.com/docs/en/mcp
2. Agent SDK, MCP (no OAuth flow, `needs-auth`, `headers`, tool permissions): https://code.claude.com/docs/en/agent-sdk/mcp
3. Claude Code issue on claude.ai connectors loading automatically: https://github.com/anthropics/claude-code/issues/22301
4. GitHub MCP server setup: https://docs.github.com/en/copilot/how-tos/provide-context/use-mcp-in-your-ide/set-up-the-github-mcp-server and GA notice: https://github.blog/changelog/2025-09-04-remote-github-mcp-server-is-now-generally-available/
5. Linear MCP: https://linear.app/docs/mcp
6. Notion MCP client guide: https://developers.notion.com/guides/mcp/build-mcp-client. Refresh-token rotation, a community report: https://kriasoft.com/oauth-callback/examples/notion
7. Notion hosted MCP: https://developers.notion.com/guides/mcp/get-started-with-mcp
8. MCP tool annotations: https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/
9. Slack MCP server: https://docs.slack.dev/ai/slack-mcp-server/ and https://docs.slack.dev/ai/slack-mcp-server/developing
10. Slack Marketplace guidelines: https://docs.slack.dev/slack-marketplace/slack-marketplace-app-guidelines-and-requirements/
11. Slack rate limits for non-Marketplace apps: https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps
12. Google Workspace MCP servers: https://developers.google.com/workspace/guides/configure-mcp-servers
13. Google Workspace tools safety: https://developers.google.com/workspace/tools-safety and user data policy: https://developers.google.com/workspace/workspace-api-user-data-developer-policy
14. Gmail scopes: https://developers.google.com/workspace/gmail/api/auth/scopes, restricted scopes: https://support.google.com/cloud/answer/13464325, assessment: https://support.google.com/cloud/answer/13465431
15. Cloudflare MCP authorization: https://developers.cloudflare.com/agents/model-context-protocol/authorization
16. When Google verification isn't needed: https://support.google.com/cloud/answer/13464323
17. Composio pricing and token custody: https://composio.dev/pricing, https://docs.composio.dev/docs/security/token-custody
18. Pipedream pricing: https://pipedream.com/pricing
19. Arcade pricing: https://arcade.dev/pricing
20. Nango pricing and free self-hosting: https://nango.dev/pricing, https://docs.nango.dev/guides/self-hosting/free-self-hosting/overview
21. Composio managed Gmail: https://composio.dev/blog/ship-gmail-integration-in-minutes, https://docs.composio.dev/kb/guide/platform-google-oauth
22. Verification and CASA timeline (secondary): https://www.unipile.com/integrating-google-oauth-2-0-user-authentication-into-your-app/, https://developers.google.com/health/app-verification
23. CASA assessor prices (vendor): https://www.secusy.ai/blog/google-casa-assessment-cost
24. Agent SDK 0.3.341 types and bundle in local `node_modules`: `strictMcpConfig`, `disableClaudeAiConnectors`, `McpServerToolPolicy`, `setMcpServers`, `--mcp-config`
25. Google OAuth refresh-token expiry: https://developers.google.com/identity/protocols/oauth2#expiration
