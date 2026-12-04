---
name: the-advocate
description: Explain where a claim or complaint stands before it is declined, using The Advocate's MCP tools in Jira (explain-decision, resolve-wording, diff-clause, check-letter).
---

# The Advocate (MCP skill)

Connect your agent to The Advocate's Forge MCP server (`advocate-mcp`) on your Atlassian site. Four read-only tools:

| Tool | Input | Returns |
|---|---|---|
| `explain-decision` | `issueKey` (for example `CLM-1`) | the agreed and cited editions, each argument for the customer and how it was answered, the overturn risk score (out of 100, not a probability), and whether a decline is allowed now |
| `resolve-wording` | `issueKey` | the edition of the terms that binds this customer and why |
| `diff-clause` | `issueKey` | the cited clause against the agreed wording: absent, changed or identical, with the differing words |
| `check-letter` | `issueKey`, `letterText` | the clause refs and quoted words in a decline letter, which editions each quote is found in, and whether the quote is in the edition the customer agreed to |

## Rules for the agent

1. Always call `explain-decision` before saying anything about whether a decline can go out.
2. The binding wording is the edition in force when the customer took out or last renewed the cover, never the version live on the loss date.
3. Quote numbers exactly. Refer to arguments by number.
4. You support the handler; you never decide. Say "decision support, not legal advice" when asked for a decision.
5. If a tool says the user cannot see a work item, stop.

## Example

> **User:** Can we decline CLM-1?
> **Agent:** (calls `explain-decision` with `CLM-1`) Not yet. Jira will refuse it: 3 arguments are unanswered (1, 2, 3). Argument 1 is decisive: clause 4.7 was not in edition E3, the terms the customer agreed to. The overturn risk score is 78 out of 100 (a score from the argument weights, not a probability).
