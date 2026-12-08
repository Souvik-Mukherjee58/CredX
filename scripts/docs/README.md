# Docs checker

`check-docs.js` checks the Markdown files under `docs/`. Every Phase A prompt (CX-A.01 to CX-A.07) runs it before reporting.

It uses Node.js built-in modules only (`fs`, `path`). It needs no `npm install` and no `package.json`.

## Running it

```sh
node scripts/docs/check-docs.js          # checks ./docs
node scripts/docs/check-docs.js some/dir # checks another root
```

- **Node version:** Node.js 20 or later.
- **Where to run it:** the repository root. Links that start with `/` are resolved from the current working directory.
- **Output:** one line per problem as `file:line: LEVEL message`, then a summary line: `files=N errors=N warnings=N notices=N`.
- **Exit code:** `1` if there is at least one ERROR, otherwise `0`. WARNINGs and NOTICEs do not fail the run.
- **Missing root:** if the docs root does not exist, the checker prints an ERROR and exits `1`.
- **Unreadable files:** an unreadable file or directory is reported as an ERROR, and the checker moves on to the next file.

## Checks

| Check | Level | What it means |
|---|---|---|
| a. Links | ERROR | Every relative Markdown link `[text](target)` must point to a file or folder that exists. It ignores `http:`, `https:` and `mailto:` links and pure `#anchor` links. For `file#anchor` it checks only that the file exists, not the anchor. Links inside code fences and inline code are ignored. |
| b. Code fences | ERROR | Every opening fence (backticks or tildes) needs a matching closing fence. The error points at the line where the unclosed fence opens. |
| c. Mermaid | ERROR | A `mermaid` block must not be empty. Its first non-blank line must start with one of `flowchart`, `graph`, `sequenceDiagram`, `stateDiagram-v2`, `erDiagram`, `classDiagram` or `gantt`. |
| d. ADR headings | ERROR | Every `docs/adr/NNNN-*.md` file except `0000-template.md` must have an H1 title plus every heading in the template: Status, Date, Context, Decision, Alternatives considered, Advantages, Disadvantages, Risks, Consequences, Related requirements, Related open decisions. Order is not checked. |
| e. Requirement IDs | ERROR / NOTICE | This check runs only if `docs/product/04-requirements.md` exists. IDs are defined by table rows whose first cell is an FR or NFR ID, for example `FR-APP-01` or `NFR-SEC-01`. Every ID mentioned elsewhere in `docs/` must be defined. `docs/blueprint/` is skipped. If the file is missing, the checker prints a NOTICE and skips this check. |
| f. Forbidden technology | WARNING | Flags mentions of TypeScript, `.ts` or `.tsx` extensions, Next.js, NestJS, Redux, LangChain, OpenAI, RAG, OpenCV, LLM and GPT. A line is not flagged if it also contains one of: no, not, never, exclude, excluded, forbidden, out of scope, restriction. `docs/blueprint/` is skipped. |

## Known limitations

- **Anchors:** the checker does not verify `#anchor` targets.
- **Mermaid:** only the diagram type is checked, not the full diagram syntax.
- **Forbidden-technology check:** it works line by line, so a negation word anywhere on the line suppresses the warning.
- **Blueprint:** the blueprint is still checked for links and fences, but not for requirement IDs or forbidden technology.
