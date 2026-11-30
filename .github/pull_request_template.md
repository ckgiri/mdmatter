## What this changes

<!-- One or two sentences, with an example input and output. Link the issue it fixes, e.g. "Fixes #12". -->

## Checklist

- [ ] `npm test`, `npm run typecheck` and `npm run build` pass
- [ ] Tests for the new case, and a near miss that must be left alone
- [ ] YAML results still match js-yaml (or the README explains the difference)
- [ ] Writing then reading returns the same data
- [ ] No `eval`, no prototype changes, no Node-only APIs outside `src/fs.ts`
