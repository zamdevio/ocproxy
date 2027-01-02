# Bugs

Open defects in code that has already landed. Small features, tweaks, decisions, and
cleanup live in [`checklist.md`](./checklist.md); multi-slice work lives in its own phase
doc ([`README.md`](./README.md)).

## How to use

1. Found a real bug you are not fixing right now? Add an entry under its area with the
   next free ID. IDs are never reused.
2. **blocker** and **high** entries gate the next release. Fix them before any `v*` tag.
   **medium** and **low** ride along with related work or wait for a cleanup pass.
3. Every fix lands with a regression test that fails on the old code.
4. When fixed, delete the entry and add a one-line note to
   [`../shipped/README.md`](../shipped/README.md).
5. If an entry grows into a multi-slice project, move it to its own phase doc and leave
   nothing behind here.

Entries marked **reproduced** were observed running against an isolated home or a fake
upstream. The rest were confirmed by reading the code.

Next free ID: **BUG-075**

```markdown
### BUG-NNN — short title
- **Found:** YYYY-MM-DD · where (file / surface)
- **Severity:** blocker | high | medium | low
- **Repro:** …
- **Notes:** cause and the expected fix
- **Related:** phase doc / checklist item (if any)
```

---


