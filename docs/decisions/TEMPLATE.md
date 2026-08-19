# Decision log — <your name>, Stream <A/B/C/D/E>

Short entries. What you were trying to do, what you tried, what went wrong, what
you chose instead and why. Five to ten over the project is plenty.

This records reasoning, which is the part AI cannot hand you. It is the most
useful thing you will have when asked what you personally contributed.

---

## <date> — <one-line title>

**Goal.** What I was trying to achieve.

**Tried.** What I did first, including anything AI-generated and what I asked
for.

**Problem.** What went wrong, and how I found out — which test failed, what I
observed, what disagreed with what.

**Chose.** What I did instead, and why that over the alternatives.

**Evidence.** Commit hash, test name, or a screenshot.

---

## Example entry (delete this)

## 12 Sep — hazard detector missed wraparound adjacency

**Goal.** Detect every static-1 hazard in the minimal SOP.

**Tried.** Specified the detector as "for each pair of minterms differing in one
bit, check whether any single product term covers both." The generated
implementation iterated over pairs within each K-map row.

**Problem.** My test on Σm(0,2,8,10) reported no hazards, but minterms 0 and 8
are adjacent — they differ only in A — and sit in different terms. The row-based
iteration never compared them because the map wraps.

**Chose.** Replaced the row iteration with a bitwise adjacency test: for each
minterm m and each bit b, the neighbour is m XOR (1 << b). No wrapping special
case is needed because adjacency in a K-map *is* single-bit difference.

**Evidence.** Test `finds hazards across a wraparound edge`, commit a1b2c3d.
