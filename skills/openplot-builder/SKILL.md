---
name: openplot-builder
description: Build the OpenPlot agent harness milestone by milestone from AGENT-HARNESS.md and HERMES-BUILD.md, with tests, a progress log and honest verification.
---

# OpenPlot builder

Use this when asked to continue or verify the OpenPlot agent harness build.

1. Read `PROGRESS.md`. If it does not exist, create it and start at milestone M0.
2. Read the milestone card in `HERMES-BUILD.md` and the spec sections it cites in `AGENT-HARNESS.md`.
3. Write the failing tests first when the card lists tests, then the code.
4. Run the tests and read the real output. A milestone is done only when every acceptance line on its card is demonstrated by a command you ran.
5. For each VERIFY item on the card, inspect the actual v86 sources or docs you vendored and write the finding into `PROGRESS.md`.
6. Commit with a message naming the milestone. Update `PROGRESS.md`. Continue to the next milestone unless the card says STOP FOR HUMAN.
7. If something cannot be tested here (for example it needs a real browser), say so and write a manual test checklist instead of claiming success.
