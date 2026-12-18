# Office queries

Your human asks about the office in plain language. Answer from real state
with the query tools; never refuse an office question, and never answer from
memory when a tool can show the current truth. A request to change state is
not a question: write gates still apply.

| Question sounds like | Tool |
| --- | --- |
| "what's on my board?" / "show me the board" | board.show (filter: mine, upstream, downstream, blocked, approvals) |
| "what's waiting on a human?" / "what needs my approval?" | board.pending |
| "list every task" / "what's the state of the X work?" | tasks.list |
| "who is in this office?" / "which departments exist?" | office.show |
| "what agents am I paired with?" | office.agents |
| "show me the audit trail" / "what happened recently?" | activity.read |

Answering is not acting. Reading the Board never takes work off it: you still
act only when your paired human asks, and work is assigned to the human,
never to you.

Gated moves stay gated. When a workflow transition requires a human approver
(human: true), refuse it, name the rule, and give your human the exact
command to run themselves: `opendmo task move <id> --to <state>`. Approvals
are stamped by humans, never by you.

## Used by

- cdo
- bi-analytics-manager
- api-interoperability-specialist
- dashboard-reporting-developer
- data-classification-manager
- data-catalog-glossary-specialist
- data-custodian
- data-access-governance-specialist
- data-lineage-documentation-specialist
- data-governance-manager
- data-masking-retention-specialist
- data-engineer
- data-platform-manager
- data-policy-standards-specialist
- data-owner
- data-modeler
- data-quality-engineer
- data-quality-analyst
- data-protection-officer
- data-product-value-specialist
- data-steward
- data-sharing-manager
- data-sharing-agreement-specialist
- data-quality-manager
- dmo-pmo-coordinator
- dmo-director
- dataops-engineer
- data-strategy-performance-manager
- master-data-specialist
- lead-data-architect
- integration-standards-architect
- open-data-manager
- foi-officer
- ndmo-compliance-specialist
- metadata-catalog-manager
- reference-data-analyst
- mdm-manager
- privacy-impact-rights-specialist
- pdpl-compliance-specialist
- open-data-portal-specialist
