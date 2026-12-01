# MADR guide

MADR (Markdown Architectural Decision Records, https://adr.github.io/madr/) as used by every
portfolio repository. File name `docs/adr/NNNN-kebab-title.md`, four digits, never reused.

| Section | What goes in | Common mistake |
|---|---|---|
| Title `# ADR-NNNN: ...` | the decision as a statement | a question or a topic ("Database") |
| Status | `proposed`, `accepted`, `superseded by ADR-NNNN`, `deprecated` | marking `accepted` before review |
| Date | `YYYY-MM-DD` of the last status change | the scaffold month only |
| Deciders | names or roles | empty |
| Context and problem statement | forces, constraints, numbers with sources | restating the solution |
| Decision drivers | 2-5 criteria the options are judged by | criteria invented after choosing |
| Considered options | each option with **pros** and **cons** | one real option and two strawmen |
| Decision | chosen option, justified by the drivers | "because it is the best" |
| Consequences | good and bad, operational cost, what becomes harder | only benefits |
| Validation | test, metric, alert or review date that proves it holds | none |

Options with trade-offs, recommended shape:

```markdown
## Considered options

1. **pgvector in the existing Postgres**
   - Good: one database to operate; transactional updates with the source rows.
   - Bad: recall degrades past ~10 M vectors without tuning (assumption; see pgvector docs).
2. **Qdrant as a separate service**
   - Good: filtering and HNSW tuning built in.
   - Bad: one more container, backup and upgrade path.
```

Superseding: the new ADR says "Supersedes ADR-0003" in its context; the old one keeps its
text and only its status line changes to `superseded by ADR-0007` (the script does this).

Depersonalized projects (doc 06 §7 step 7) need one ADR that explains what was generalized
(names, data, integrations), how (config, adapters, synthetic data) and what was removed.
