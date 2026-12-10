# PHASE 1 — REQUIREMENT ANALYSIS

Read the complete original Incubyte Event Ticket Booking System assessment PDF.

Do not write application code during this phase.

Your task is to transform the assessment into a clear and complete engineering specification.

## Tasks

### 1. Extract functional requirements
Identify every backend, authentication, event management, booking, cancellation and frontend requirement.

Preserve the terminology and endpoint requirements from the assessment.

### 2. Extract business rules
Explicitly document:
- Unique event codes.
- Valid ticket quantities.
- Inventory availability.
- Prevention of booking past events.
- Booking price snapshots.
- Booking ownership.
- Cancellation before event start.
- Prevention of duplicate cancellation.
- Inventory restoration.

### 3. Identify non-functional requirements
Identify security, maintainability, testability, responsiveness and reliability expectations.

Clearly distinguish explicit assignment requirements from your engineering recommendations.

### 4. Identify edge cases
Create a detailed edge-case matrix for every module.

Consider invalid inputs, missing records, unauthorized access, concurrent operations, database failures and boundary conditions.

### 5. Identify ambiguities
List requirements that need interpretation.

For each ambiguity:
- Explain the issue.
- Explain possible interpretations.
- Recommend a sensible default.
- Mark whether clarification is essential.

Do not silently change requirements.

### 6. Create documentation

Create:

docs/requirements.md
docs/business-rules.md
docs/edge-cases.md
docs/assumptions.md

### 7. Traceability

Create a requirements traceability matrix mapping:

Requirement ID → Requirement → Module → Planned test cases → Status.

Every explicit requirement must have a corresponding testable acceptance criterion.

## Constraints

- No implementation.
- No unnecessary features.
- No microservices.
- Do not invent requirements.
- Do not omit frontend requirements.
- Preserve all mandatory AI usage and submission instructions.

## Completion criteria

The phase is complete when every assignment requirement has been extracted, categorized and mapped to an acceptance criterion.

Update docs/engineering-context.md.

Present a concise requirement summary and wait for my review before proceeding.