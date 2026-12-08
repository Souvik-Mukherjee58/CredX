# ADR-0009: Humans decide; models recommend

## Status

Accepted

## Date

2026-12-08

## Context

Automated credit decisions carry fairness, regulatory and model risk (blueprint ADR-009).

## Decision

- **Human decisions:** every final decision (APPROVED, CONDITIONALLY_APPROVED, REJECTED) is a recorded human action with reason codes.
- **Rules and models recommend only:** knock-out rules and models recommend or force a referral.
- **Straight-through processing:** off by default, and possible only as a policy flag on a published version with RISK_MANAGER approval at Staff level.

## Alternatives considered

- **Auto-approve below a PD threshold:** rejected.

## Advantages

Accountability; safer model rollout.

## Disadvantages

Lower throughput.

## Risks

Automation bias, where reviewers rubber-stamp recommendations.

## Consequences

- **Monitoring:** override and agreement rates are monitored, and sampled decisions are reviewed at Principal level.
- **Overrides:** need a justification.
- **Code-path test:** FR-UW-07 is tested by enumerating every code path that writes a final status.
- **Affected documents:** [06 Domain model](../architecture/06-domain-model.md), [09 ML architecture](../architecture/09-ml-architecture.md), [Authorization](../architecture/authorization.md), [01 PRD](../product/01-prd.md).

## Related requirements

FR-UW-05, FR-UW-07, FR-UW-08, FR-ASM-02.

## Related open decisions

None.
