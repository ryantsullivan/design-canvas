# How changes are joined and merged

The same rules hold for every canvas and for this repository. They say how work is joined. Who may merge, and
what a review and the checks must show first, stays as each repository has it.

1. **One joined branch per round.** Pieces made side by side meet on one branch, are tested together on your own
   machine, and go to main as one pull request with one full run of the checks. Each piece has its own code
   review before it joins, because the joined pull request is bigger.
2. **Stacks only for true chains.** When one change needs another, stacked pull requests can merge both together.
   A stack is a single line, every layer runs the checks, and a rebase runs them again. So let slow checks, such
   as those on Windows, run only on the top layer.
3. **Shared code in batches.** A canvas takes updates from this repository once per round, not after each merge
   here. An urgent fix is a fair exception.

Work that is nearly merged is not started again to fit these rules.
