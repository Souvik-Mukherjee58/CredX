# ADR-0007: Text-layer PDF and CSV only (proposed: pdfplumber)

## Status

Proposed (pending OD-02)

## Date

2026-12-08

## Context

Computer vision and OCR are excluded, yet bank statements arrive as PDFs (blueprint ADR-007).

## Decision

- **PDFs:** extract the text layer with pdfplumber (Proposed, OD-02), and reject image-only PDFs with `NO_TEXT_LAYER`. No OCR is ever attempted.
- **CSV:** accept CSV statement exports, parsed with the Python standard library.

## Alternatives considered

- **pdfminer.six:** a lower-level option under OD-02.
- **pdf.js or pdf-parse in Node:** weaker table extraction, and it would move parsing into the API process.

## Advantages

Stays within the restrictions; deterministic; reconciliation gives a correctness check.

## Disadvantages

Scanned statements are unsupported.

## Risks

Low coverage for borrowers who only have scans.

## Consequences

- **User guidance:** the UI explains the rejection and suggests a CSV export.
- **Product metric:** the NO_TEXT_LAYER rejection rate is tracked.
- **Upload limits:** limits and active-content rejection apply (NFR-SEC-07).
- **Affected documents:** [Data processing architecture](../architecture/data-processing-architecture.md), [11 Security architecture](../architecture/11-security-architecture.md), [Observability strategy](../architecture/observability-strategy.md).

## Related requirements

FR-DOC-03, FR-DOC-05, NFR-SEC-07.

## Related open decisions

OD-02 (PDF extraction library).
