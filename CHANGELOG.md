# Changelog

All notable changes to this project will be documented in this file.

The format loosely follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and adheres to [Semantic Versioning](https://semver.org/).

---

## [3.19.1] - 2026-11-29

Packaging release. No runtime code, public API, or dependency changed; no
upgrade action is required. The published tarball no longer carries files
that the build did not produce.

### Fixed

* **Published tarballs contained copies of build files.** 3.18.0 through
  3.19.0 shipped files under `dist/cjs/` that are not part of the build:
  numbered copies of real files, such as `adaptive 2.cjs` and
  `profiles.cjs 4.map`. 3.18.0 had 4 of them, 3.18.1 had 6, 3.18.2 had 12,
  and 3.19.0 had 28. No file in the package refers to them, so they were
  never loaded. In 3.19.0, two of them differed from the files they copied:
  `reconfigurable-bulkhead 2.cjs` and its source map.

  `npm run build` never emptied `dist/`, and `"files": ["dist"]` publishes
  whatever that folder holds, so a file left there by an earlier build went
  out with the next release. The copies have the numbered names macOS gives
  a duplicate, and the releases were built in a checkout inside a folder
  that iCloud Drive syncs. What creates them was not reproduced: two
  rebuilds over an existing `dist/` created none.

  `npm run build` now removes `dist/` before it compiles, and `npm pack` and
  `npm publish` check the file list before they write a tarball.

### Changed

* **`npm run build` starts from an empty `dist/`.** A new `clean` script
  removes the folder, and `build` runs it first. The output of a source
  module that has since been deleted no longer survives a rebuild either.

### Added

* **`npm run verify:pack`.** `verify-pack.mjs` asks npm which files it would
  publish and fails unless they are exactly the six build outputs of each
  module under `src/` plus `package.json`, `README.md`, `LICENSE`, and
  `CHANGELOG.md`. It names every file that does not belong and every file
  that is missing. `prepack` runs it after the build, so `npm pack` and
  `npm publish` stop before they write a tarball that fails it, and the pack
  step in CI runs it the same way. Run against the `dist/` folder the 3.19.0
  builds had left, it failed and named the 43 copies the folder held by then.

* **Updated the security support matrix.** `SECURITY.md` now identifies
  3.19.1 as the only supported release.

### Compatibility

* No API, runtime behavior, or dependency changes for consumers. The
  published tarball has 238 files, down from 266. It differs from 3.19.0 in
  the 28 removed files, `CHANGELOG.md`, and `package.json`, where the version
  and the build scripts changed. Every other file is byte-identical.
* The file-list check reads the JSON that `npm pack --dry-run` prints, which
  is an array on npm 10 and an object on npm 12. It was run on both.

---

## [3.19.0] - 2026-11-27

Raises the minimum Node.js version to 22, which is why this is a minor
release, and fixes three bugs: in progressive reconciliation, in the
admission queue, and in `drain()`. No public API or dependency changed.

### Fixed

* **A progressive safety margin could raise a hold above the call's
  reservation.** `reportUsage(usage, { remainingOutputTokens,
  safetyMarginTokens })` held the two values added together, whatever the
  call had reserved. A call that reserved 102 tokens and reported 2 used,
  with `remainingOutputTokens: 100` and `safetyMarginTokens: 256`, held 356.
  The 254 tokens above its reservation were counted in `totalOverrun` and
  taken from the budget other calls are admitted against, and under
  `stop.overrunAllowanceTokens: 0` the call was stopped with cause
  `"overrun"` although it had used nothing beyond its reservation. A fixed
  margin runs into this on every request whose reservation is smaller than
  the margin.

  The declared future output plus the margin is now capped at the call's
  reservation. The progressive hold is
  `min(remainingOutputTokens + safetyMarginTokens, reservation) + output overrun`.
  Output beyond the reserved output cap still raises the hold and still
  counts as overrun. A report whose two values fit inside the reservation
  holds what it held before. On the `usage` event, `safetyMarginTokens`
  remains the value the caller passed and `heldTokens` is the hold after the
  cap.

* **Queue waiters that gave up stayed in memory until the next release.** A
  queued call that was aborted or timed out got its answer at once, but its
  entry stayed in the queue until every waiter ahead of it had been served,
  and the entry kept the caller's request reachable. While every slot was
  held by a long call, each abandoned wait therefore left its request in
  memory until one of those calls finished: with one slot held and 2,000
  queued calls aborted behind it, none of the 2,000 requests could be
  garbage-collected before the slot was released. The same held for queue
  timeouts.

  A waiter now leaves the queue the moment it settles, wherever it stands,
  so the queue holds only the calls still waiting. Only a bulkhead with
  `maxQueue` above 0 queues calls, so only those were affected. Admission
  order, results, stats, and events are unchanged.

* **`drain()` could stay pending on an idle bulkhead.** Lowering
  `maxConcurrent` to 0 keeps accepted waiters queued, so the queue can
  outlive the work in flight. If a `drain()` was waiting at that point and
  the last waiter then timed out or was aborted, nothing was in flight and
  nothing was pending, but the promise never resolved: a drain was woken
  only by a release, a limits update, or `close()`, and none of those
  followed. A `drain({ timeoutMs })` in the same position ran to its
  deadline and reported `drained: false` with `inFlight: 0` and
  `pending: 0`.

  A waiter that leaves the queue without a slot now wakes the drains that
  were waiting, and they resolve if the bulkhead is idle. A drain still
  waits for the other waiters in line and for work in flight.

### Changed

* **Node.js 22 is now the minimum.** `engines.node` moves from `>=20` to
  `>=22`, and CI runs on Node.js 22 and 24. Node.js 20 reached end-of-life
  on 2026-04-30. No source change depends on the newer runtime; the package
  is no longer tested on Node.js 20.

* **The tests are type-checked.** `npm run typecheck` runs `tsc --noEmit`
  over `src` and `test`. It is part of CI, `release:check`, and
  `prepublishOnly`. Until now nothing checked the types of the tests: Vitest
  runs them without checking, and the build compiles only `src`. The one
  error it found is fixed: `test/same_tick_admission.test.ts` read
  `detail.constraint` on a rejection without allowing for a missing
  `detail`.

### Added

* **Safety-margin tests.** Two tests in `test/gateway_features.test.ts`
  cover the cap, the hold below the cap, the `usage` event, and real output
  overrun above a capped hold. One in `test/stop_overrun.test.ts` covers a
  margin larger than the reservation under `overrunAllowanceTokens: 0`. All
  three fail on 3.18.2.

* **Queue-waiter tests.** `test/queue_waiter_release.test.ts` collects
  garbage while the slot is still held and checks that the requests of
  aborted and of timed-out waiters are gone; both tests fail on 3.18.2. Four
  more check arrival order after the first, a middle, and the last waiter
  left, the queue place each departure frees, and `close()` with departed
  waiters.

* **Drain tests.** `test/drain_after_waiter_leaves.test.ts` covers a waiter
  that times out or is aborted behind a zero limit, a bounded drain in the
  same position, several drains waiting at once, and the cases where a
  drain must keep waiting: another waiter in line, work in flight, and
  capacity that comes back. Five of the seven tests fail on 3.18.2.

* **Updated the security support matrix.** `SECURITY.md` now identifies
  3.19.0 as the only supported release.

### Compatibility

* Node.js 20 is no longer supported. With `engine-strict` set, npm refuses
  to install this release there; otherwise it warns.
* Two results differ from 3.18.2. A progressive report whose
  `remainingOutputTokens + safetyMarginTokens` exceeds the call's
  reservation no longer includes the excess in `UsageReport.held`, in the
  `usage` event's `heldTokens` and `deltaTokens`, in `inFlightTokens`, or in
  `totalOverrun` (pool and class), and that excess no longer triggers an
  overrun stop. And a `drain()` that was left pending on an idle bulkhead
  now resolves.
* The queue change was checked by driving the 3.18.2 build and this build
  with the same 3,000 seeded random scenarios of 150 steps each: calls with
  and without abort signals and queue timeouts, releases, usage reports,
  limit changes down to zero concurrency, admission classes, and token
  budgets. Every result, rejection detail, event, and `stats()` snapshot
  matched.
* The runtime dependency remains `async-bulkhead-ts@^1.0.1`.

---

## [3.18.2] - 2026-11-26

Bug-fix release for admission classes. No public API or dependency changed.
Calls that start in the same tick now get the answers the same calls get
when made one at a time.

### Fixed

* **Same-tick calls were rejected under class concurrency floors.** With a
  `protectedConcurrent` floor configured, calls started in the same tick
  could be rejected with `concurrency_limit` and
  `constraint: 'admission_class_protection'` although capacity covered all
  of them. On a bulkhead with 4 slots, 2 of them protected for `premium`,
  two premium and two standard calls in one `Promise.all` admitted only the
  premium calls; a burst of standard calls followed by premium calls
  admitted no standard call at all. Awaited one by one, the same calls were
  all admitted. The bug only rejected work that fit. It never admitted past
  a limit, and token floors were not affected.

  The cause was a gap in the admission sequence. A call took its global
  concurrency slot, and its class was credited only after an `await`. In
  between, the slot counted globally but belonged to no class, so a call
  inside its own floor was briefly counted as a borrower of shared capacity.
  The class credit and the token reservation are now made in the same
  synchronous step that grants the slot, for immediate grants and for
  queued waiters alike, and a slot whose reservation fails is given back in
  that step.

* **`stats()` and `wouldAdmit()` were wrong in the same window.** Right
  after an un-awaited `acquire()`, `stats().admissionClasses.shared.inFlight`
  counted a floor-covered call as shared, the class showed no slot in use,
  and `wouldAdmit()` could answer no for a call that would be admitted. All
  three are now correct as soon as `acquire()` returns its promise.

### Changed

* **An immediately granted call is decided when it is made.** `acquire()`
  and `run()` now reserve tokens and class capacity before they return their
  promise whenever a slot is free. A second call in the same tick therefore
  sees the first call's reservation and can fail the token precheck without
  taking a concurrency slot, so `stats().bulkhead.totalAdmitted` no longer
  counts it. An `applyLimits()` made after an un-awaited `acquire()` no
  longer changes that call's outcome or its `limitRevision`; the call was
  admitted under the limits in force when it was made. Queued calls are
  still decided, and stamped with the revision, when their slot is granted.

* **`queueWaitNs` ends when the slot is granted.** The postcheck now runs
  inside the grant, so on `admit` events and postcheck `reject` events the
  microtask hop after the grant counts toward `decisionDurationNs` and no
  longer toward `queueWaitNs`. The telemetry guide's timing table says so.

### Added

* **Same-tick admission tests.** `test/same_tick_admission.test.ts` covers
  mixed bursts in several arrival orders through `acquire()` and `run()`,
  a floor that stays free when borrowers arrive first, the advisory reads
  before the acquire is awaited, and queued waiters that are granted
  together by `applyLimits()`. All seven tests fail on 3.18.1. Two existing
  tests that relied on the old gap were updated.

* **Updated the security support matrix.** `SECURITY.md` now identifies
  3.18.2 as the only supported release.

---

## [3.18.1] - 2026-11-24

Documentation release. No runtime code, public API, or dependency changed; no
upgrade action is required.

### Changed

* **"How it compares" rewritten against current alternatives.**
  `guides/comparison.md` compared the library with LangChain and LlamaIndex,
  the raw OpenAI SDK, p-limit and Bottleneck, and cockatiel and polly. It now
  covers the tools a reader is more likely to be choosing between:
  concurrency limiters (p-limit, p-queue, Bottleneck, cockatiel), LLM rate
  limiters (ai-sdk-rate-limiter, `@aid-on/llm-throttle`), AI gateways
  (LiteLLM, Kong, Azure API Management, Agent Router, Portkey, Telnyx,
  Gravitee), self-hosted inference schedulers (llm-d, GKE Inference Gateway,
  vLLM), and provider service tiers. Each description is taken from that
  project's own documentation as of November 2026 and links to its source
  page.

* **Per-minute limits and in-flight limits explained as separate controls.**
  The guide now says that a tokens-per-minute window does not bound work in
  flight when a provider slows down, and that an in-flight ceiling does not
  enforce a provider quota or a spend cap, so a service may want both.

* **The guide says where other tools do more.** Gateways share limits across
  replicas and attach them to keys and teams, inference schedulers see
  model-server queue and KV-cache pressure, and rate limiters enforce
  provider quotas. Readers are pointed to them for those jobs.

* **Positioning sections replaced.** The "Quick positioning" list, the rule
  of thumb, and the "Key differentiator" quote give way to an at-a-glance
  table and a rule of thumb that maps four needs to four kinds of tool.

* **README guide index.** The "How it compares" row describes the rewritten
  guide.

### Fixed

* **Two inaccurate cells in the old comparison table.** It listed
  cockatiel's concurrency limit and bounded queue as "indirect"; cockatiel
  has a `bulkhead(limit, queue)` policy that provides both and rejects when
  they are full. It listed the OpenAI SDK as having no retries; the OpenAI
  Node SDK retries rate-limit, timeout, and server errors twice by default.

* **Absence is no longer asserted without a source.** The old table marked
  features as missing from other tools with ❌. The new tables use "—" to
  mean "not described in that project's documentation".

* **Updated the security support matrix.** `SECURITY.md` now identifies
  3.18.1 as the only supported release.

### Compatibility

* No API, runtime behavior, or dependency changes for consumers. The
  published tarball differs from 3.18.0 only in `README.md`, `CHANGELOG.md`,
  and the version in `package.json`; `guides/` is not published.

## [3.18.0] - 2026-11-23

Adds an opt-in way to stop work the bulkhead already admitted. Nothing is
stopped unless a limits snapshot carries a `stop` policy or a drain passes
`stopOnTimeout`; without them this release behaves as 3.17.1.

### Added

* **`LLMAdmissionStoppedError` and one meaning of "stop".** Whatever the
  trigger, stopping a call aborts the signal passed to its `run()` callback,
  rejects the caller with `LLMAdmissionStoppedError` (`admissionId`, `cause`,
  `resources`, `admissionClass`), and returns the concurrency slot at once.
  The token hold stays charged until the callback settles, because a local
  abort does not prove the provider stopped work; the borrowed-slot deadline
  already followed this rule. `cause` is `"overrun"`, `"drain_deadline"`, or
  `"limits"`.

* **Stop policy in the limits snapshot.** `LLMAdmissionLimits` gains optional
  `stop: { overrunAllowanceTokens?, takeBackGraceMs? }`. It is validated with
  the rest of the snapshot and returned by `limits()`, `stats().limits`, and
  the `reconfigure` event while it is applied. Like every other limit it is
  not inherited: a snapshot without `stop` has no policy. `setBudget()`
  carries the applied policy into its new revision.

* **Overrun trigger.** `stop.overrunAllowanceTokens` lets a call's hold grow
  that many tokens above its reservation; one more token stops it with cause
  `"overrun"`. With the allowance set, a usage report that raises a hold and
  leaves a class above `maxInFlightTokens`, or the pool above its budget,
  also stops calls until the holds of the calls still running fit. A class
  above its own ceiling gives up only its own calls. If a snapshot had
  already lowered a ceiling below what is running, a report undoes only its
  own growth. Requires a token budget.

* **Drain trigger.** `drain({ timeoutMs, stopOnTimeout: true })` stops every
  call still running at the deadline with cause `"drain_deadline"`. Its
  result gains `stopped`, the number of calls it stopped. Stopped calls stay
  in `inFlight` until their callbacks settle.

* **Take-back trigger.** `stop.takeBackGraceMs` bounds how long running work
  may stay above the limits of a new snapshot: a lower `maxConcurrent` or
  token budget, lower class ceilings, or a restored class floor. Nothing is
  stopped during the grace period and calls that finish inside it are left
  alone; then enough calls are stopped to fit, with cause `"limits"`. Any
  later applied snapshot replaces a take-back that is still waiting and, if
  it still leaves work above the limits, starts its own grace period.

* **A fixed stop order.** Whenever the engine picks, calls admitted on
  borrowed capacity go first, then normal priority before high, and on a tie
  the call admitted last. A stopped call is never counted or picked again.
  Deduplication followers receive their leader's error and are never picked;
  observe-mode bypasses and queue waiters are never stopped.

* **`stop` event and counters.** A `stop` event fires once per stopped call
  with `cause`, `resources`, and `heldTokens`. `stats().llm` gains `stopped`
  and `stoppedByCause`, and each admission class gains `stopped`. All three
  are absent until the first stop.

* **`stopped: true` on usage reports.** An `acquire()` token has no signal.
  It learns of a stop from the event and from `stopped: true` on its usage
  reports, starting with the report that caused the stop. Its tokens stay
  charged until `release()`.

* **Tests.** Five new files cover each trigger, the stop order, what is never
  stopped, and the default of never stopping: `test/stop_overrun.test.ts`,
  `test/stop_drain.test.ts`, `test/stop_take_back.test.ts`,
  `test/stop_order.test.ts`, and `test/stop_default.test.ts`.

* **Guide.** [Stopping admitted work](guides/stopping-admitted-work.md), with
  matching sections in the README and the runtime-limits, streaming,
  admission-classes, gateway-integration, telemetry, concepts, and migration
  guides.

### Contract

* A stop is a local decision. It returns the local slot and asks the callback
  to end. It does not prove that a provider account, model queue, or
  accelerator stopped work, and a callback that ignores its signal keeps its
  tokens charged for as long as it runs.

* `run()` gives the callback a signal the engine can abort only when a stop
  policy was applied at the moment the call was admitted (`stop: {}` is
  enough). A call admitted without a policy can still be stopped later, by a
  drain or by a policy that arrives afterward: its caller is rejected and its
  slot returns, but its callback is not aborted.

* The grace period of a take-back starts again with every newer snapshot that
  still leaves work above the limits. Revisions that arrive faster than the
  grace period keep postponing it.

### Internal

* Four new engine modules. `src/engine/running-calls.ts` owns the set of
  admitted calls still running and the stop order; the set is a linked
  list threaded through the calls, so registering one costs a few pointer
  writes. `src/engine/stop.ts`
  holds the three triggers and the timer of a waiting take-back.
  `src/engine/limit-fit.ts` answers whether running work fits the applied
  limits and which call to stop next. `src/engine/stop-policy.ts` validates
  the `stop` part of a snapshot. The admitted token registers its call at
  admission and removes it at stop or final release, and the stop policy
  itself lives with the other limits in `limits.ts`.

* The promise `run()` returns for an admitted call is now built by hand
  instead of by an `async` function, so that a stop can reject it early. It
  settles on the same microtask as before.

* Every admission now registers its call as running. The median
  `decisionDurationNs` measured on `admit` events stayed within one clock
  tick (42 ns) of 3.17.1.

### Compatibility

* Existing exports, methods, and event names are unchanged, and every new
  field is optional. The 13 existing test files pass unedited.
* Without a stop policy, a `run()` callback still receives exactly the signal
  its caller passed: the same object, or `undefined`. Under a policy it
  receives an engine-owned signal that the caller's abort is forwarded to.
* Behavior without a stop policy was checked against 3.17.1 by driving both
  builds with the same 1,000 seeded random scenarios, covering classes,
  token budgets, queues, deduplication, observe mode, limit changes, and
  listeners, and comparing every result, error, event, and stats snapshot,
  and the microtask on which each `run()` settled.
* Code that switches exhaustively on `LLMEventType`, or maps every error
  other than `LLMBulkheadRejectedError` to an upstream failure, should
  account for the `stop` event and `LLMAdmissionStoppedError` before opting
  in.
* The runtime dependency remains `async-bulkhead-ts@^1.0.1`.

## [3.17.1] - 2026-11-22

Internal restructuring release. No public API, runtime behavior, or
dependency changed; no upgrade action is required.

### Internal

* **`createLLMBulkhead` split into focused engine modules.** The former
  2,690-line `src/bulkhead.ts` is now a short entry point that validates
  options and wires together 25 modules under `src/engine/`, one concern
  each: limits, token ledger, class slots, admission counts, capacity checks,
  the admitted token, `run()`, observe mode, deduplication, stats, events,
  and shutdown. No file under `src/engine/` is longer than 500 lines and no
  function is longer than 150.

* **One owner per counter.** Every limit and counter is now written in
  exactly one module, and a global counter and its per-class twin are always
  moved by the same function. Token counters live in `token-ledger.ts`;
  admitted, released, rejected, and abandoned counts in
  `admission-counts.ts`; per-class slot counts in `class-slots.ts`; and the
  revision, budget, high-priority reserve, and class limits in `limits.ts`.
  The per-class state object that functions used to pass around is gone: a
  class travels as its id. The global slot count stays inside
  `reconfigurable-bulkhead.ts`, which is unchanged.

* **`rename-cjs.mjs` handles nested output folders.** The CommonJS rename
  step now walks `dist/cjs` recursively, so the `.cjs` renames, `require()`
  rewrites, `sourceMappingURL` trailers, and source-map `file` fields are
  also correct for `dist/cjs/engine/*`.

### Added

* **Class-versus-global counter tests.**
  `test/class_counter_invariants.test.ts` takes admissions through a
  reserve, growing and shrinking usage reports, abandonment, limit updates,
  and release, and checks after every step that each per-class counter adds
  up to its global counterpart. The tests read `stats()` only. Before this,
  nothing in the suite could see a class counter drift from its global twin.

### Compatibility

* The package entry point exports the identical surface, and the declared
  type of `createLLMBulkhead` and of each of its methods is unchanged.
* Results, errors, event payloads, rejection reasons and constraints,
  `stats()` snapshots, and the order of counter updates relative to events
  match 3.17.0. This was checked by driving the 3.17.0 build and this build
  with the same 30,000 seeded random scenarios, including listeners that call
  back into the bulkhead, and comparing everything they returned and emitted.
* `dist/` gains an `engine/` folder for ESM, CJS, and declarations. Deep
  imports of internal modules remain unsupported; the `exports` map still
  exposes only the entry point.
* The runtime dependency remains `async-bulkhead-ts@^1.0.1`.

## [3.17.0] - 2026-09-03

### Added

* **Resource attribution for admitted work.** Successful acquire results,
  tokens, run contexts, and admission/release events now expose immutable
  `resources` with exact borrowed-concurrency and borrowed-token attribution.

* **Borrowed local-slot abandonment.** `LLMToken` and admitted run contexts add
  idempotent `abandonBorrowedConcurrency()`. It returns only a concurrency slot
  that came from shared class capacity; token holds remain charged until final
  release. New global and per-class counters plus the
  `borrowedConcurrencyAbandon` event expose the split lifecycle. The event
  carries a `cause` of `manual` or `deadline`, and
  `llm.borrowedConcurrencyAbandonedByCause` counts each separately, so
  deliberate shedding is distinguishable from a lease configured too tight.

* **Wall-clock borrowed-slot deadline.** `run()` accepts
  `borrowedConcurrencyDeadlineMs`. The post-admission timer applies only to a
  borrowed local slot. Expiry returns that slot, aborts the callback signal,
  and rejects the caller with `LLMBorrowedConcurrencyDeadlineError` while the
  underlying callback retains responsibility for token settlement.

### Fixed

* `drain()` now waits for final LLM settlement even after local concurrency was
  abandoned. Timed drain results report outstanding token-holding admissions
  instead of incorrectly declaring the bulkhead drained when only the local
  slot has returned.

### Contract

* A client-side deadline is an enforceable restoration bound for the local
  admission slot only. It does not prove that a provider account, model queue,
  or accelerator stopped work. Consumers needing a hard upstream guarantee
  must keep an unlent floor or use authoritative provider-side reclamation.

### Compatibility

* Existing methods and event names remain available. Exact object-equality
  consumers should account for new resource fields and counters. Callers that
  do not use borrowed-slot abandonment retain their previous lifecycle.

* After `abandonBorrowedConcurrency()`, `drain()` without `timeoutMs` waits for
  the matching token settlement even though the local slot is already free.
  Manual `acquire()` callers must eventually call `release()` or an unbounded
  drain remains pending; bounded drain reports the admission as outstanding.
  This split lifecycle is new in 3.17 and prevents shutdown from reporting
  false completion.

* `Listener` and `LLMBorrowedConcurrencyAbandonCause` are new entry-point type
  exports. `Listener` was previously reachable only through `on()` without
  being nameable by consumers.

* The runtime dependency remains `async-bulkhead-ts@^1.0.1`.

## [3.16.0] - 2026-08-25

### Added

* **Admission-decision timing on lifecycle events.** Instrumented `admit` and
  admission-decision `reject` events now carry additive optional integer
  nanosecond fields: `decisionDurationNs` and `queueWaitNs`. Timing uses
  Node's monotonic `process.hrtime.bigint()` clock.

* **Decision time is separated from queue wait.** `queueWaitNs` measures the
  complete awaited `bulkhead.acquire()` span. `decisionDurationNs` excludes
  that await and measures only synchronous admission work, so queue contention
  cannot be misreported as local decision cost. Precheck rejects report
  `queueWaitNs === 0` exactly.

* **Admission timing coverage tests and clock-overhead microbenchmark.** Tests
  cover precheck rejection, immediate and queued admission, acquire timeout,
  queue-limit rejection, postcheck rejection after a limits race, and both
  observe-mode bypass shapes. The suite also records the cost of the four
  `process.hrtime.bigint()` reads required on paths that cross the acquire
  await; it is diagnostic rather than a timing-sensitive CI gate.

### Behavior

* Observe-mode calls that are actually bypassed do not expose admission timing.
  The advisory bypass path never enters admission. When a race causes
  `_acquire()` to reject and observe mode converts that result to a bypass, the
  existing `reject` event remains for backward compatibility but its timing
  fields are absent.

* Deduplication-follower rejections remain untimed because they are waits on an
  existing admission rather than new admission decisions.

### Compatibility

* Additive minor release. Existing event fields and event names are unchanged.
  Consumers that use exact event-object equality should account for the new
  optional timing fields on instrumented `admit` / `reject` events.
* No runtime dependency changes.

## [3.15.3] - 2026-08-18

Documentation and package-metadata patch. No runtime code, public API, or
dependency behavior changed.

### Changed

* **Removed the `rate-limiting` npm keyword.** `async-bulkhead-llm` provides
  concurrency and in-flight token admission control; it does not implement a
  conventional request/token rate limiter such as a fixed window, sliding
  window, or token bucket. Removing the keyword avoids implying functionality
  the library intentionally does not provide.

### Fixed

* **Updated the security support matrix.** `SECURITY.md` now identifies 3.15.3
  as the only supported release, consistent with the policy that only the
  latest release receives security fixes.

* **Corrected stale cost-ceiling language in the security policy.** The token
  under-reservation threat now describes exceeding the intended in-flight token
  commitment bound rather than undermining a cumulative cost ceiling. This
  matches the token-budget semantics documented in 3.15.2.

### Compatibility

* No API, runtime behavior, or dependency changes for consumers.

## [3.15.2] - 2026-08-17

Documentation release, with one development-only dependency update. No runtime
code changed and the public API is identical to 3.15.1; no upgrade action is
required.

### Changed

* **README rewritten for first-time readers.** The README is now a short
  landing page (what the library does, install, quick start, token limits,
  handling rejections, shutdown) instead of a 1,850-line reference. The
  thirteen stacked "What's New in vX" sections have been removed from it;
  per-release detail lives in this changelog, and the topical content moved
  into `guides/`.

* **Long-form documentation moved to `guides/`.** Eleven guides now carry the
  material previously inlined in the README: how admission works, token budget
  and estimation, streaming and reconciliation, admission classes, runtime
  limits and reconfiguration, observe mode, deduplication, gateway
  integration, stats and events, comparison, and migration. Content was moved
  rather than rewritten.

* **Hand-maintained API reference retired.** The `## API Reference` section is
  replaced by the generated TypeDoc reference, which is derived from the
  source types and therefore cannot drift from the code.

### Added

* **TypeDoc documentation site.** `npm run docs` generates a static site into
  `docs/` from `src/index.ts`, with the README as the landing page and the
  `guides/` files and this changelog rendered as site pages. Added
  `docs:watch` for local iteration and `docs:coverage` to report symbols
  missing TSDoc comments.

* **GitHub Pages publishing.** `.github/workflows/docs.yml` builds the site on
  every pull request and deploys it from `main`. Publishing requires the
  repository Pages source to be set to "GitHub Actions". Generated output is
  git-ignored and built in CI rather than committed.

### Fixed

* **`npm run lint` no longer fails after a docs build.** `eslint .` linted
  TypeDoc's generated browser assets under `docs/`, producing 367 errors on
  any working tree where documentation had been generated. `docs/**` and
  `coverage/**` are now ignored by ESLint.

* **Removed the cost-ceiling claim.** Earlier documentation described
  `tokenBudget` as enforcing a "cost ceiling" that stops requests "before you
  pay for them." That was wrong. The budget is a ceiling on tokens reserved
  concurrently: admission compares `inFlightTokens + reserved` against the
  budget, and the entire reservation is released when the request completes.
  It bounds in-flight commitment, not cumulative spend, and a given budget
  places no limit on total tokens consumed over time. The documentation now
  states this explicitly, consistent with the library's long-standing
  no-cost-accounting non-goal. No behavior changed — only the description of
  it.

* **Broken documentation links.** The README's `./LICENSE` and `./SECURITY.md`
  links resolved correctly on GitHub but not in the generated site; both now
  use absolute repository URLs so they work from GitHub, npm, and the
  documentation site.

### Security

* **Resolved GHSA-2v37-7h3g-55p8 in `nanoid` (development-only).** `npm audit`
  reported this high-severity advisory -- custom generators can loop
  indefinitely when `size` is zero -- against every `nanoid` before 3.3.18. The
  lockfile now resolves 3.3.18, which carries the fix. `nanoid` reaches this
  repository only as a development-time transitive dependency (`vitest` ->
  `vite` -> `postcss` -> `nanoid`); it has never been a runtime dependency and
  is not part of the published tarball, so consumers of `async-bulkhead-llm`
  were never exposed. `npm audit` now reports no known vulnerabilities at any
  severity.

### Compatibility

* No API, behavior, or runtime dependency changes for consumers; the `nanoid`
  bump is confined to development-only tooling. The published tarball
  contents are unchanged apart from the rewritten `README.md`. `guides/` and
  the documentation tooling are development-only and are not published.

## [3.15.1] - 2026-08-06

### Fixed

* **npm package documentation.** The publish manifest now explicitly includes
  `README.md`, `LICENSE`, and `CHANGELOG.md` so the npm registry package page
  and downloaded package consistently contain the release documentation.

## [3.15.0] - 2026-08-06

### Added

* **Protected admission-class floors.** Admission classes may reserve strict
  local concurrency with `protectedConcurrent` and strict in-flight token
  capacity with `protectedInFlightTokens`. The sum of configured floors must
  fit inside the corresponding global limit, and a class floor may not exceed
  its hard class ceiling.

* **Shared-capacity borrowing.** Capacity remaining after all protected floors
  forms a shared pool. A class consumes its floor first and may then borrow from
  the shared remainder, subject to its class ceilings, global limits, and the
  priority-adjusted token budget.

* **Protection-aware rejection detail.** Requests rejected to preserve another
  class's floor report `constraint: "admission_class_protection"` and include
  shared concurrency/token capacity plus protected and borrowed class usage.

* **Borrowing telemetry.** `stats().admissionClasses.shared` exposes the shared
  remainder. Per-class stats expose current protected and borrowed usage,
  cumulative admissions using shared concurrency, and cumulative reservation
  tokens placed in shared capacity.

### Changed

* **Non-revoking floor reconfiguration.** Floor changes are installed atomically
  with the existing versioned admission snapshot. Increasing a floor never
  revokes active work; new borrowing pauses until normal completion restores
  the protected capacity by attrition.

### Compatibility

* This is an additive minor release. Omitting both protected-floor fields
  preserves v3.14 admission behavior. Exact object-shape assertions must allow
  the new stats, rejection-detail, limit, and capacity-constraint fields.
* Protected floors are strict reservations and are not automatically lent while
  idle. Demand-aware cross-class lending remains a gateway/control-plane policy
  implemented by applying a newer limit snapshot.

## [3.14.0] - 2026-08-04

### Added

* **Bounded admission classes.** `admissionClasses` configures a fixed table of
  policy-class IDs with optional hard `maxConcurrent` and
  `maxInFlightTokens` ceilings. Calls select a class with `admissionClass` or
  fall back to `defaultClass`; unknown IDs throw instead of creating
  unbounded runtime state.

* **Hierarchical capacity decisions.** Successful admission must fit both the
  enclosing global limits and the selected class limits. Class ceilings are
  fail-fast, use shrink-by-attrition under reconfiguration, and remain atomic
  with global concurrency and token accounting.

* **Class-aware progressive accounting.** Reservations, progressive usage
  refunds, output overruns, and final release settlement update global and
  class token holds together.

* **Class-aware telemetry.** Successful results, tokens, run contexts, usage
  reports, lifecycle events, capacity details, and observe-mode bypasses carry
  `admissionClass` when configured. Capacity details identify the binding
  `constraint` as `global` or `admission_class`, and
  `stats().admissionClasses` reports bounded per-class counters.

* **Class-safe deduplication.** Admission class is an automatic deduplication
  partition when classes are configured, preventing one class from inheriting
  another class's admission decision or queue position. Class IDs are validated
  before the dedup follower fast path, and dedup/rejection events retain class
  attribution.

* **Atomic class-limit updates.** `LLMAdmissionLimits.admissionClasses` updates
  every construction-time class in the same versioned snapshot as global
  concurrency, queue, token budget, and priority reserve. Runtime updates may
  change numeric ceilings but cannot add or remove class keys.

### Compatibility

* This is an additive minor release. Existing behavior and object shapes remain
  unchanged when `admissionClasses` is omitted.
* Admission classes are bounded policy buckets, not an authentication layer or
  a replacement for tenant-scoped deduplication. Identity mapping, weighted
  fairness, protected-floor lending, and distributed coordination remain the
  responsibility of the gateway/control plane.

## [3.13.0] - 2026-08-01

### Added

* **Progressive reservation reconciliation.** `reportUsage()` accepts an
  optional `remainingOutputTokens` plus `safetyMarginTokens` declaration.
  Gateways can release processed input and already-generated output capacity
  during a live stream while retaining explicit future-output headroom.
* Progressive updates retain cumulative-usage monotonicity, preserve output
  overrun protection, emit sequence-numbered usage events, and remain no-op
  accounting in observe-mode bypasses.

## [3.12.0] - 2026-07-26

### Added

* **Fail-closed construction.** `createLLMBulkhead()` now accepts
  `maxConcurrent: 0`, allowing gateways to start with no admission capacity and
  remain closed until an external control plane installs a higher-revision
  snapshot. Runtime zero-capacity behavior is unchanged: new work is rejected
  with `concurrency_limit`, while later expansion begins admitting immediately.

## [3.11.1] - 2026-07-24

### Security

* Refreshed the development dependency lockfile so the ESLint/minimatch toolchain
  uses `brace-expansion` 5.0.8, resolving the reported high-severity audit
  finding. This dependency is development-only; the runtime dependency graph is
  unchanged.

### Fixed

* Published the finalized v3.11 contents under a new immutable package version
  after the v3.11.0 registry tarball produced an integrity mismatch. Consumers
  should install v3.11.1 rather than retrying the conflicting v3.11.0 artifact.

* Updated the strict admit-capacity snapshot test to include the additive
  `limitRevision: 0` field introduced in v3.11.

## [3.11.0] - 2026-07-24

### Added

* **Admission-linearized limit revisions.** Successful `acquire()` results,
  `LLMToken`, `LLMRunContext`, `UsageReport`, and admitted/bypassed lifecycle
  events now carry an immutable `limitRevision` captured after both the
  concurrency slot and token reservation are held.

* **Revisioned rejection snapshots.** `LLMRejectDetail.limitRevision` and the
  `reject` event identify the exact limit snapshot used for the capacity
  decision, allowing gateways to report authoritative revisions without a
  later `limits()` lookup.

### Fixed

* A synchronous `admit` listener can apply a newer limit snapshot before the
  `run()` callback starts. The callback, usage events, and release event now
  retain the original admission revision instead of being relabeled with the
  newer configuration.

## [3.10.0] - 2026-07-23

### Added

* **Atomic, versioned admission-limit reconfiguration.**
  `bulkhead.applyLimits(snapshot)` replaces `maxConcurrent`, `maxQueue`,
  `tokenBudget.budget`, and `tokenBudget.highPriorityReserve` as one complete
  snapshot. Updates require a strictly increasing non-negative safe-integer
  `revision`; equal or lower revisions return
  `{ applied: false, reason: "stale_revision" }` without mutation.

* **Runtime concurrency and queue changes.** Lower ceilings use
  shrink-by-attrition: in-flight work and already accepted waiters are not
  cancelled. Raising concurrency pumps accepted waiters immediately. A
  runtime `maxConcurrent: 0` acts as a fail-fast kill switch for new work.

* **Limit inspection and telemetry.** `bulkhead.limits()` and
  `stats().limits` expose the currently applied frozen snapshot.
  `initialRevision` seeds the constructor state, and the new `reconfigure`
  event contains the previous and current snapshots.

### Changed

* `setBudget(tokens)` remains backward compatible but now delegates to a
  complete local reconfiguration and advances the revision by one. Distributed
  control-plane integrations should use `applyLimits()` exclusively so one
  authority owns the revision stream.

* The internal concurrency gate now supports dynamic `maxConcurrent` and
  `maxQueue` while preserving the public stats and rejection semantics used by
  the LLM bulkhead.

## [3.9.0] - 2026-07-22

### Added

* **First-class observe mode for `run()`.** Pass `{ mode: "observe" }` to
  execute work without holding concurrency or token capacity when admission
  would reject for `budget_limit`, `concurrency_limit`, `queue_limit`, or
  `timeout`. The default remains `{ mode: "enforce" }`. `shadowReasons` can
  narrow the bypassable capacity reasons; shutdown, caller cancellation, and
  unsafe deduplication fan-out remain hard failures and cannot be shadowed.

* **Admitted-versus-bypassed run context.** `LLMRunContext.admission` is
  `"admitted"` or `"bypassed"`. Bypassed executions receive a stable
  `shadow-...` identifier, the exact evaluated reservation, and optional
  `bypassReason` / `bypassDetail`. `reportUsage()` remains available and
  returns normal `UsageReport` snapshots without altering capacity accounting.

* **Observe telemetry.** `stats().observe` reports bypass counts, race
  bypasses, reasons, and final usage totals. New `bypass`, `bypassUsage`, and
  `bypassRelease` events expose the same lifecycle without misrepresenting
  bypassed work as admitted or released capacity.

### Changed

* Observe mode performs an exact advisory check before authoritative admission.
  Obvious capacity rejections bypass immediately; a later queue timeout or
  post-slot budget race is also bypassed and counted as `raceBypassed`. The
  same resolved reservation is reused across both checks.

## [3.8.0] - 2026-07-21

### Added

* **Bounded drain: `drain({ timeoutMs })`.** The no-argument form keeps its
  `Promise<void>` contract unchanged. With a deadline, the promise always
  *resolves* (never rejects) with an `LLMDrainResult` —
  `{ drained: true, inFlight: 0, pending: 0 }` when everything completed in
  time, or `{ drained: false, inFlight, pending }` with the outstanding
  counts at the moment the deadline elapsed. The deadline never cancels or
  interrupts in-flight work and leaves accounting untouched: work that
  finishes later still releases normally. Intended for shutdown paths that
  must log what they are abandoning and proceed, rather than parking
  forever behind one stuck upstream stream. `timeoutMs` must be a
  non-negative integer; `0` is an immediate "is it drained right now?"
  snapshot.

* **`wouldAdmit(request, { detail: true })`.** Opt in to receive the same
  `LLMRejectDetail` capacity snapshot that real rejections carry — on
  every outcome, including `admit: true`, where it describes the capacity
  the request would be admitted against (`requested` is the reservation
  this request needs). Routing layers choosing between pools want the
  numbers, not just the boolean. Omitted by default, so the result shape
  and cost are unchanged for existing callers (results still deep-equal
  `{ admit: true }` etc.).

* **`estimate()` results round-trip as the `reservation` override.** The
  per-call override now accepts `LLMReservationOverride`
  (`TokenEstimate & { reserved?: number }`), so the frozen object returned
  by `bulkhead.estimate()` can be passed back verbatim — no need to strip
  `reserved` first. When `reserved` is present it is validated as a
  consistency check: it must equal `input + maxOutput`, otherwise
  admission throws. This catches hand-built overrides whose cached
  `reserved` drifted from edited parts. Plain `{ input, maxOutput }`
  overrides (the 3.7 shape) are unchanged.

* **`createAdaptiveTokenEstimator()` — self-calibrating estimation.** A
  wrapper around `createModelAwareTokenEstimator` that closes the feedback
  loop between estimates and reality. Feed it actual usage from completed
  calls via `observe(request, usage)` (typically wired to the bulkhead's
  `release` event); it maintains a per-model EWMA of
  `actual input / estimated input` and multiplies future *input*
  estimates by that factor — clamped to
  `[minCorrection, maxCorrection]` (default `[0.5, 2]`) and applied only
  after `minSamples` observations (default 5). Output reservations are
  never corrected: `max_tokens` / `outputCap` is a ceiling, not an
  estimate. Observations always measure against the *uncorrected* base
  estimate, so the loop does not compound through its own corrections.
  Tracked models are bounded (`maxModels`, default 64, oldest-inserted
  evicted); `corrections()` exposes the calibration state for stats
  endpoints and `reset(model?)` clears it. Calibration is in-memory and
  per-instance — share one instance per bulkhead.

### Changed

* **`wouldAdmit()` validates before the shutdown check.** The request (and
  any `reservation` override) is now validated *before* the closed fast
  path, matching `acquire()`'s ordering — an invalid request (e.g. a
  negative `max_tokens`) now throws even when the bulkhead is closed,
  instead of returning `{ admit: false, reason: "shutdown" }`. Valid
  requests against a closed bulkhead behave exactly as before.

### Internal

* **Source split into focused modules.** The former single-file
  `src/index.ts` (~2,400 lines) is now a barrel over `types.ts`,
  `errors.ts`, `profiles.ts`, `validation.ts`, `estimators.ts`,
  `adaptive.ts`, `dedup.ts`, and `bulkhead.ts`. No public API change:
  the package entry point re-exports the identical surface (verified
  against the pre-split build), and the `exports` map still exposes
  only the entry point — deep imports of the internal modules remain
  unsupported. `dist/` now contains one file per module for ESM, CJS
  (`.cjs`, with local requires rewritten), and declarations.

### Notes

* All changes are additive and backward compatible for valid inputs:
  `drain()` without arguments, `wouldAdmit()` without `detail`, and
  `{ input, maxOutput }` reservation overrides behave exactly as in
  3.7.0. The only observable difference is the validation-ordering change
  above, which affects invalid requests on closed bulkheads only.

---

## [3.7.0] - 2026-07-20

### Added

* **`LLMRequest.system`** — optional system prompt (string or content-block
  array), counted by both built-in estimators exactly like message content.
  Previously, callers had to fold the system prompt into a synthetic message
  for it to participate in estimation, which also distorted events, logs,
  and deduplication keys.

* **`LLMRequest.extraInputTokens`** — a first-class channel for input tokens
  the character-based estimators cannot see (tool schemas kept outside
  `messages`, provider-priced media, etc.). Built-in estimators add the
  value verbatim; custom estimators may honor or ignore it. Must be a
  non-negative integer. Because it is an ordinary request field, it
  participates in the default deduplication key — requests differing only
  here are never conflated. This replaces the pattern of smuggling
  out-of-band token costs through wrapper estimators or hidden properties.

* **`opaqueBlockTokens` on `createModelAwareTokenEstimator`** — a
  configurable input-token surcharge for opaque (non-text) content blocks:
  either a flat number per block, or `{ default?, byType? }` keyed by
  `block.type`. Applies to blocks in `messages[].content` and `system`
  arrays; validated at estimator creation. Without it, opaque blocks
  contribute 0 input tokens (unchanged default) — an image-heavy request
  estimates as nearly free, which is the wrong direction for admission
  control. Malformed text blocks (`type: "text"` without a string `text`)
  are treated as opaque, erring toward over-reservation.

* **Per-call reservation override** — `reservation?: TokenEstimate` on
  `acquire()` / `run()` options and on `wouldAdmit()` options. When
  provided with `tokenBudget` configured, admission reserves
  `input + maxOutput` from the override verbatim and skips the estimator
  for that call. Intended for gateways that already compute a more accurate
  estimate from the full provider request than any character-ratio
  estimator could. Validated as non-negative integers; ignored when
  `tokenBudget` is not configured; not reflected by `estimate()`, which
  always previews the estimator path.

### Notes

* All changes are additive and backward compatible: requests without the
  new fields, and estimators without the new option, behave exactly as in
  3.6.0. Requests that do carry `system` / `extraInputTokens` produce
  different default deduplication keys than hand-rolled 3.6.0 projections
  of the same prompt — as intended, since those fields now distinguish
  requests.

### Added

* **Exact reservation preview via `bulkhead.estimate(request)`.** The new
  method runs the same estimator and validation path used by
  `acquire()`, `run()`, and `wouldAdmit()`, returning
  `{ input, maxOutput, reserved }` without acquiring capacity. It returns
  `null` when token-budget admission is disabled. This gives gateways and
  external capacity coordinators one authoritative reservation calculation
  instead of forcing them to duplicate estimator logic.

* **Stable admission IDs.** Every successful admission now receives a
  process-unique UUID exposed on the successful `acquire()` result,
  `LLMToken`, `LLMRunContext`, and the `admit` / `release` lifecycle events.
  Admission events also expose the resolved priority, and release events now
  include the pre-release held-token count plus the final usage-event
  sequence. These fields let gateways correlate HTTP requests, traces,
  distributed leases, usage updates, and release records without maintaining
  fragile side maps.

* **Ordered `usage` lifecycle events.** Effective cumulative
  `reportUsage()` updates now emit an event containing the admission ID,
  priority, monotonically increasing per-admission sequence, previous/current
  hold, hold delta, cumulative usage, output-cap state, and over-reservation
  status. Duplicate or stale reports that do not increase either cumulative
  usage field are suppressed. Sequence numbers allow external coordinators to
  reject duplicate or out-of-order updates safely. The returned `UsageReport`
  now also includes `admissionId` and the current `sequence`, so a gateway can
  await an external absolute-hold update before forwarding more streamed data.

### Changed

* `LLMEventMap["admit"]` and `LLMEventMap["release"]` include additional
  correlation and accounting fields. Existing listener behavior is unchanged;
  the additions are backward-compatible for consumers that read only the
  previous fields.

* `request.max_tokens` validation is centralized in the shared reservation
  path, so `estimate()`, `wouldAdmit()`, `acquire()`, and `run()` now validate
  it consistently even when a custom estimator ignores that field.

---

## [3.5.0] - 2026-07-19

### Fixed

* **Deduplication no longer silently hands followers a single-consumer
  result.** Dedup shares the leader's resolved value with every follower
  by reference. For plain JSON results that is correct, but for streaming
  results — `ReadableStream`, Node `Readable`, async iterables, `Response`
  bodies — the shared object can only be consumed once: whichever caller
  read first won, and the rest received a locked or drained stream, with
  no error at the bulkhead. Followers whose shared result is detected as
  single-consumer now reject with
  `LLMBulkheadRejectedError("unshareable_result")` (new reject reason,
  counted in `stats().llm.rejectedByReason` and emitted via the `reject`
  event, without capacity detail — like other dedup-wait rejections).
  The **leader is never affected** and always receives the original
  result. Detection is deliberately shallow: only the result value itself
  is inspected, so a stream nested inside a wrapper object is still
  shared by reference as before.

### Added

* **`deduplication.shareResult` fan-out hook.** Called once per follower
  with the leader's resolved result; its return value is what that
  follower receives. This is the seam for making streaming dedup
  *work* rather than merely fail loudly — e.g.
  `shareResult: (r) => (r as Response).clone()` for `fetch` responses, or
  a tee/replay of your provider stream. When provided, the hook runs for
  every follower delivery (safe results included) and the
  single-consumer detection is bypassed — the hook owns fan-out policy.
  A throwing hook rejects that follower with the thrown error as-is;
  leader and other followers are unaffected.

* **Per-call `dedup: false` on `run()` options.** Opts a single call out
  of deduplication entirely — it neither joins an existing in-flight
  call nor registers as joinable. Intended for streaming routes on a
  bulkhead where dedup is otherwise useful, replacing the previous
  workaround of encoding exemptions in a bulkhead-wide `keyFn`.
  `dedup: true` cannot enable deduplication when it is disabled at the
  bulkhead level and is treated as omitted.

---

## [3.4.1] - 2026-07-18

> **Note:** This release is identical in content to what was intended to be
> published as `3.4.0`. That version was published to npm and then
> unpublished, and npm's registry policy prevents re-publishing a version
> number once it has been unpublished. This release republishes the same
> changes as `3.4.1`.

### Changed


* **Default deduplication key now covers the entire request.** The old key
  serialized only `{messages, max_tokens, model}`, silently conflating
  requests that differed in any other field — identical messages with
  `temperature: 0` vs `temperature: 1` shared one call, and the second
  caller received a response generated under the first caller's parameters.
  The default key is now a key-order-stable serialization of the whole
  request object, so any own enumerable property difference prevents
  conflation. Tradeoff: volatile per-request fields (request IDs,
  timestamps) now also defeat deduplication — supply a custom `keyFn` that
  omits them if your requests carry such fields. Missing a dedup
  opportunity is cheap; serving a wrong-parameters response is a
  correctness bug, so the default errs entirely toward non-conflation.
  Dedup **hit rates may drop** for callers whose requests carry extra
  fields; admission behavior is otherwise unchanged.

* **Dedup keys are SHA-256 hashed before storage.** The in-flight map
  previously held full serialized prompt text as its keys — unbounded
  per-entry key memory, and prompt content resident for the lifetime of
  the entry. Keys are now hashed (scope + `\0` + raw key), bounding key
  size and keeping prompt text out of the map. `keyFn` semantics are
  unchanged: it still returns a plain string, and `""` still opts out.

* **Bulkhead-level `timeoutMs` no longer applies to dedup followers.**
  `timeoutMs` is documented as a *queue-wait* timeout, but it was also
  being applied to a follower's wait on an already-running shared call.
  Under the `batch` profile (30s default), any LLM call slower than the
  timeout caused every follower to reject with `"timeout"` while the
  leader succeeded — defeating deduplication exactly when calls are long.
  Followers are now capped only by their own `signal` and an *explicitly
  passed* per-call `timeoutMs`. Callers who relied on the bulkhead
  default bounding follower waits should pass `timeoutMs` per call.

* **`reportUsage()` after `release()` now reports `held: 0`.** The token's
  internal hold counter was not zeroed at release, so post-release
  snapshots reported the stale pre-release hold while
  `stats().tokenBudget.inFlightTokens` correctly showed the tokens
  returned. Budget accounting was always correct; only the snapshot lied.
  `reserved` continues to report the historical pre-admission reservation.

### Added

* **`dedupScope` option on `run()`.** Requests deduplicate only within the
  same scope; different scopes never share an in-flight call even with
  identical keys. Intended for multi-tenant gateways: the default key has
  no tenant dimension, so without a scope (or a tenant-aware `keyFn`),
  two tenants sending byte-identical requests would share one response.
  Default: `""` (single global scope — prior behavior).

* Documented explicitly: deduplication applies to `run()` only;
  `acquire()` never deduplicates. (Existing behavior, previously
  undocumented.)

---

## [3.3.1] - 2026-07-17

### Changed


* **`effectiveBudget("normal")` now clamps to `0` instead of going negative.**
  Construction validates `0 <= highPriorityReserve <= budget` (a startup check
  that catches config typos), but `setBudget()` does not re-run that
  validation — a runtime budget update (e.g. driven by a lease-renewal
  ledger) is trusted as-is, since rejecting the ledger's grant would be
  incorrect. This means `currentBudget` can legitimately drop below
  `highPriorityReserve` after `setBudget()`. Previously, the normal-priority
  ceiling (`currentBudget - highPriorityReserve`) could go negative in that
  state, which was surfaced as a negative `effectiveBudget`/`available` in
  `stats()` and rejection `detail`. It is now `Math.max(0, currentBudget -
  highPriorityReserve)`.
  * **Behavioral consequence (unchanged, now made explicit):** when the
    budget grant drops below the reserve, normal-priority requests are
    fully rejected with `"budget_limit"` while `priority: "high"` requests
    are still checked against the full (shrunk) `currentBudget` and can
    keep admitting whatever capacity remains. This is the intended degraded
    behavior — `highPriorityReserve` exists specifically to protect
    interactive traffic when capacity is scarce, and capacity is never
    scarcer than when the grant itself falls below the reserve.
  * Admission decisions were already correct in this scenario (a negative
    ceiling already rejected every normal-priority request); this change
    only corrects the *reported* numbers (`stats().tokenBudget`, rejection
    `detail.tokenBudget`) from negative to `0`.
  * Construction-time validation (`highPriorityReserve <= budget`) is
    unchanged.

---


## [3.3.0] - 2026-07-17

### Changed

* **`tokenBudget.budget: 0` is now accepted at construction.** Previously,
  `createLLMBulkhead({ tokenBudget: { budget: 0 } })` threw because `budget`
  was validated as a positive integer. A budget of `0` is a legitimate state
  — e.g. a lease ledger reporting pool exhaustion for the current cycle — and
  the bulkhead now represents it as "reject all budget-gated admissions"
  rather than an invalid configuration. `budget` is now validated as a
  non-negative integer, matching the existing validation already used by
  `setBudget()`. Admission behavior is unaffected for any `budget > 0`; a
  `budget: 0` bulkhead rejects every admission that needs `> 0` tokens with
  `"budget_limit"`, and admits requests whose estimator produces a `0`-token
  reservation, consistent with `effectiveBudget()`/`tryReserveTokens()`
  semantics already in place for runtime-lowered budgets.

### Added

* **`bulkhead.setBudget(tokens)`** — mutate the token budget ceiling at
  runtime. All admission math (`acquire`/`run`, `wouldAdmit`, rejection

  `detail`, `stats()`) reads the ceiling dynamically, so a call to
  `setBudget()` propagates immediately with no other behavioral changes.
  * **Raising takes effect immediately** — the very next admission check
    sees the new headroom.
  * **Lowering below `inFlightTokens` is legal — shrink by attrition.**
    No in-flight work is revoked or cancelled. New admissions reject with
    `"budget_limit"` until enough in-flight work releases to bring
    `inFlightTokens` back under the new ceiling. This is consistent with
    the library's existing overrun tolerance (`inFlightTokens` can already
    exceed `budget` via `reportUsage()` overrun) and is pinned with a
    dedicated test.
  * **Throws if `tokenBudget` was never configured** at construction — an
    explicit error beats a silent no-op.
  * **Validates `tokens`** as a non-negative integer (`0` is valid and
    fully closes admission).

### Notes

* Purely additive: existing `tokenBudget.budget` behavior is unchanged for
  bulkheads that never call `setBudget()`.

---

## [3.2.0] - 2026-07-14


Gateway-readiness release. All changes are additive (semver-minor).

### Added

* **`LLMToken.reportUsage(usage)` / run-context `ctx.reportUsage(usage)`** —
  mid-flight cumulative usage reporting for streaming workloads.
  * Input over-estimates are refunded to the budget immediately (the full
    output reservation is retained until release).
  * Consumption beyond the hold `expands it (overrun), which can push
    `inFlightTokens` above `budget` and correctly blocks new admissions
    until the overrunning request releases.
  * Reports are clamped monotonically non-decreasing per field.
  * `release()` without explicit usage falls back to the last reported
    usage for the final refund.
  * Returns a `UsageReport` snapshot (`reserved`, `held`, `consumed`,
    `outputCap`, `outputRemaining`, `overReservation`).
* **Priority admission** — `tokenBudget.highPriorityReserve` plus per-call
  `priority: "high" | "normal"` on `acquire()`/`run()`. Normal-priority
  admission is checked against `budget - highPriorityReserve`; high-priority
  against the full budget.
* **Rejection detail** — failed `acquire()` results, `reject` events, and
  `LLMBulkheadRejectedError` now carry an optional `detail: LLMRejectDetail`
  capacity snapshot (slots, queue, priority-adjusted budget numbers).
* **`wouldAdmit(request, { priority })`** — advisory, non-reserving dry-run
  for routing decisions. Documented as racy.
* **Stats** — `tokenBudget.totalOverrun` and `tokenBudget.highPriorityReserve`.
* New exported types: `UsageReport`, ``LLMRunContext`, `LLMPriority`,
  `LLMRejectDetail`, `LLMAcquireOptions`.

### Changed

* `run()` callbacks now receive an optional second argument
  (`LLMRunContext`). Existing single-argument callbacks are unaffected.
* Release-event semantics when `reportUsage()` was used: `refundedTokens`
  on the `release` event reflects the refund *at release* (against the
  current hold); early refunds from `reportUsage()` are already included
  in `stats().tokenBudget.totalRefunded` as they occur. When
  `reportUsage()` is never called, behavior is byte-identical to 3.1.x.

### Notes

* Single-process by design: distributed budget coordination across replicas
  is explicitly out of scope (see README "Scope note").
* Backward compatible: the full 3.1.x test suite passes unmodified.

---

## [3.1.2] — 2026-05-11
`
### Fixed

* **Hardened token accounting input validation.** `tokenBudget.budget`, `tokenBudget.outputCap`, `request.max_tokens`, estimator output, and reported `TokenUsage` are now validated as finite non-negative integer token counts, with `tokenBudget.budget` required to be positive. Invalid usage passed to `release()` still releases capacity before surfacing the validation error.
* **Avoided duplicate estimator calls during admission.** Token reservation is now estimated once per acquisition attempt, then rechecked against the current budget after the underlying bulkhead slot is acquired.
* **Deduped caller cancellation.** Callers that join an existing in-flight deduplicated request now honor their own `AbortSignal` and `timeoutMs` while leaving the shared provider call running for other waiters.
* **CJS source maps after rename.** The CommonJS rename script now rewrites `sourceMappingURL` trailers and source map `file` fields from `.js` to `.cjs`.
* **Coverage setup.** Added the missing V8 coverage provider and a `test:coverage` script so `vitest run --coverage` works from a clean install.
* **Release checks.** Added stricter release scripts for lint, deterministic test runs, coverage, package smoke checks, and `npm pack --dry-run`.
* **Reduced build noise.** The CommonJS rename script no longer writes routine diagnostics during build or pack.
* **Security policy.** Updated supported versions to the current `3.x` line and removed the placeholder security email.
* **Deduplication docs.** Fixed the public JSDoc for the default deduplication key to include `model`, matching the implementation and README.

### Tests

* Added coverage for invalid token options, invalid request `max_tokens`, invalid estimator output, invalid usage reporting, one-estimation-per-acquire behavior, deduped abort/timeout behavior, and packaged ESM/CJS smoke checks.

### Notes

* Patch release: this is a hardening and packaging maintenance release. It rejects invalid numeric inputs that previously produced undefined or unsafe accounting states, but does not intentionally change supported valid API usage.

---

## [3.1.1] — 2026-05-06

### Fixed

* **`createModelAwareTokenEstimator({ defaultModel })` typing.** The estimator factory now accepts an options object as the first argument when it includes `defaultModel`, matching external call-site expectations and avoiding the previous TypeScript error where `defaultModel` was interpreted as a numeric ratio override.

### Notes

* Backward-compatible patch release. Existing `createModelAwareTokenEstimator(overrides, opts)` calls continue to work.
* Single-argument ratio overrides remain supported.
* No runtime changes to token estimation, admission, release, refund, deduplication, event, or shutdown semantics.

---

## [3.1.0] — 2026-04-26
 
### Added
 
* **`stats().tokenBudget.totalReserved`** — cumulative tokens reserved at admission across all successful admissions. Monotonically increasing. Useful as the numerator companion to `inFlightTokens`/`available` for rate and saturation analysis over time.
* **`stats().tokenBudget.totalConsumed`** — cumulative actual tokens consumed (`usage.input + usage.output`), summed across releases that reported `TokenUsage` via `token.release(usage)` or `run({ getUsage })`. Releases without usage contribute 0 — `totalConsumed` is meaningful only when `getUsage` is wired up consistently. Not clamped: over-consumption (actual > reserved) is reported as-is.
When `getUsage` is wired consistently and no over-consumption occurs, the invariant `totalReserved == totalConsumed + totalRefunded` holds after all in-flight requests settle.
 
### Changed
 
* No changes to admission, release, refund, deduplication, event, or shutdown semantics.
* **Documentation:** expanded the `release` event JSDoc to document the per-request consumption math (`usage ? usage.input + usage.output : null`) and the `null` vs `0` distinction for unreported usage. Pure docstring change — no API or behavior change.

### Notes
 
* Strict superset of the existing `totalRefunded` field — no breaking changes.
* Both new fields are present whenever `tokenBudget` is configured (alongside `totalRefunded`); both are absent when `tokenBudget` is omitted.
* These counters are designed for the library's existing scope: saturation tracking, throughput analysis, and refund-efficiency tuning (e.g., `totalRefunded / totalReserved` to surface overly generous `max_tokens` settings).
* For accurate cost accounting, the `release` event remains the right primitive — it preserves the input/output split from `TokenUsage`, which `totalConsumed` collapses into a single sum. Token estimation in this library is approximate and intentionally suited to load-shedding, not finance-grade reconciliation.

---

## [3.0.0] — 2026-04-15

### Breaking Changes

* **`LLMStats` shape changed.** `bulkhead.stats()` no longer returns base `Stats` fields at the top level.
  Base bulkhead stats now live under `stats().bulkhead`, and LLM-layer counters now live under
  `stats().llm`.
* Code that previously accessed:
  * `stats().inFlight`
  * `stats().pending`
  * `stats().maxConcurrent`
  * `stats().maxQueue`
  * `stats().closed`
  
  must now read:
  * `stats().bulkhead.inFlight`
  * `stats().bulkhead.pending`
  * `stats().bulkhead.maxConcurrent`
  * `stats().bulkhead.maxQueue`
  * `stats().bulkhead.closed`

### Added

* `stats().llm` block with LLM-layer request counters:
  * `admitted`
  * `released`
  * `rejected`
  * `rejectedByReason`

### Changed

* The `run()` callback signal type now derives from `AcquireOptions["signal"]`
  instead of referring to the global `AbortSignal` type directly.
* Test utilities now avoid direct dependency on ambient `AbortController` globals.
* Bumped `async-bulkhead-ts` to `^0.4.1`.

### Migration Guide

**From v2 → v3, update stats access only.**

Before:

```ts
const s = bulkhead.stats();
s.inFlight;
s.pending;
```

After:

```ts
const s = bulkhead.stats();
s.bulkhead.inFlight;
s.bulkhead.pending;
```

LLM-layer counters are now separate:

```ts
const s = bulkhead.stats();
s.llm.admitted;
s.llm.rejected;
s.llm.rejectedByReason.budget_limit;
```

### Notes

* No change to admission semantics, token budget semantics, deduplication behavior,
  or graceful shutdown behavior.
* This release separates underlying bulkhead telemetry from LLM-layer request telemetry.

---

## [2.0.0] — 2026-03-03

### Breaking Changes

* **Multimodal content:** `LLMMessage.content` is now `string | ContentBlock[]`. Plain strings remain valid — no changes required for text-only callers. Code that assumed `content` is always a `string` (e.g. `m.content.length`) must be updated to use `extractTextLength()` or handle both shapes.
* **Deduplication key:** the default key now includes `max_tokens` and `model` in addition to message content. Requests with identical messages but different `max_tokens` are no longer treated as duplicates (they were in v1). This is a behavioral change with no API signature change.
* **`LLMToken` replaces `Token`:** the token returned by `acquire()` now accepts optional `TokenUsage` at release time: `token.release(usage?)`. Callers that call `release()` with no arguments are unaffected.
* **`LLMStats.tokenBudget` shape:** added `totalRefunded` field to the token budget stats block.

### Added

* **Token refund mechanism.** When `TokenUsage` is passed to `token.release(usage)` or extracted via `getUsage` in `run()`, the bulkhead returns the difference between the pre-admission reservation and actual consumption to the budget immediately. This dramatically improves budget utilization — requests that use fewer output tokens than `max_tokens` no longer hold phantom capacity.
* **`run()` `getUsage` option.** `run(request, fn, { getUsage })` accepts a function that extracts `TokenUsage` from the result of `fn`. The refund is applied automatically on successful completion.
* **Per-request model override.** `LLMRequest.model` is now an optional field. When present, the model-aware estimator uses it for ratio lookup instead of the bulkhead-level `defaultModel`. Supports A/B testing, canary deployments, and mixed-model routing.
* **Multimodal content blocks.** `LLMMessage.content` accepts `ContentBlock[]` with typed `TextContentBlock` and `OpaqueContentBlock` variants. Built-in estimators extract text from text blocks and ignore non-text blocks. `extractTextLength()` is exported as a utility.
* **Custom deduplication key.** `deduplication` now accepts `DeduplicationOptions` with a `keyFn` property. The default key function includes `messages`, `max_tokens`, and `model`. Return an empty string from `keyFn` to opt a specific request out of deduplication.
* **Event system.** `bulkhead.on(event, listener)` subscribes to lifecycle events: `'admit'`, `'reject'`, `'release'`, `'dedup'`. Returns an unsubscribe function. Listeners are called synchronously; exceptions are silently caught.
* **Graceful shutdown.** `bulkhead.close()` stops admission permanently. `bulkhead.drain()` returns a promise that resolves when all in-flight work completes. Compose as `close()` → `drain()` for clean shutdown. Both are forwarded from `async-bulkhead-ts`.
* **Expanded model ratios.** Built-in ratio table now includes: `claude-haiku-4`, `claude-sonnet-4-5`, `claude-opus-4-5`, `claude-haiku-4-5`, `gpt-4.1`, `o4-mini`, `gemini-2.5`.
* **`LLMStats.tokenBudget.totalRefunded`** — cumulative tokens returned to the budget via the refund mechanism.

### Changed

* `createModelAwareTokenEstimator` now checks `request.model` before `defaultModel` for ratio lookup.
* Default deduplication key includes `max_tokens` and `model` (see Breaking Changes).
* Prefix matching in the estimator now uses an iterative longest-match scan instead of `filter + sort`, avoiding an allocation per call.
* `LLMBulkhead` return type now includes `close`, `drain`, and `on` methods.

### Removed

* Nothing removed. All v1 public types remain exported.

### Migration Guide

**From v1 → v2, most callers need zero changes.** The common path — `createLLMBulkhead(opts)` → `bulkhead.run(request, fn)` — is fully backward-compatible for text-only requests.

Changes required only if you:

1. **Access `content` directly on `LLMMessage`:** replace `m.content.length` with `extractTextLength(m.content)` or guard with `typeof m.content === 'string'`.
2. **Rely on dedup treating different `max_tokens` as identical:** pass a custom `keyFn` that omits `max_tokens`: `deduplication: { keyFn: (r) => JSON.stringify(r.messages) }`.
3. **Inspect `tokenBudget` stats structurally:** the new `totalRefunded` field is always present when `tokenBudget` is configured.

### Design Notes

* Token refund is opt-in and zero-cost when not used. Calling `release()` with no argument behaves identically to v1.
* `getUsage` is intentionally separated from `fn` to avoid coupling the LLM call signature to the bulkhead. The caller extracts usage from whatever their provider returns.
* The event system is deliberately minimal — synchronous, fire-and-forget, no async listeners. It's designed for metrics counters and logging, not for control flow.
* `close()` and `drain()` are thin forwards to `async-bulkhead-ts`. The LLM layer adds no new shutdown semantics — it inherits the base library's guarantees.
* Multimodal estimation is intentionally conservative. Non-text blocks contribute zero to the estimate. Callers who need accurate multimodal estimation should provide a custom `estimator`.

---

## [1.0.3] — 2026-02-26

### Changed

* Aligned package.json license field with the repository license (Apache-2.0)
* No runtime, API, or type changes

### Notes

* Metadata-only correction
* Fully compatible with 1.0.0–1.0.2
* Safe upgrade

---

## [1.0.2] — 2026-02-26

### Changed

* Corrected GitHub URLs in `package.json` (homepage, repository, bugs) to point to the canonical repository
* No runtime, API, or type changes

### Notes

* Packaging outputs (ESM, CJS, types) unchanged
* Fully compatible with `1.0.0` and `1.0.1`
* Safe upgrade — metadata-only correction

---

## [1.0.1] — 2026-02-26

### Changed

* Bumped `async-bulkhead-ts` to `^0.3.0`

### Notes

* No API changes
* No functional behavior changes in `async-bulkhead-llm`

---

## [1.0.0] — 2026-02-24

### Added

* Initial release of **async-bulkhead-llm**
* `createLLMBulkhead(options)` — fail-fast admission control for LLM workloads, wrapping `async-bulkhead-ts`
* `model` required at construction time — one bulkhead per model is the enforced deployment pattern
* `profile` option — `'interactive'` (fail-fast, default) and `'batch'` (bounded queue, 30s timeout) presets; escape hatch via plain `LLMBulkheadPreset` object; explicit options always override preset defaults
* Token-aware admission via `tokenBudget` — reserves `input + maxOutput` tokens pre-admission; fail-fast when the budget ceiling is hit, independent of concurrency headroom and profile
* `naiveTokenEstimator` — flat 4.0 character-per-token ratio; zero configuration; suitable for load-shedding
* `createModelAwareTokenEstimator` — per-model character ratios for known model families across Anthropic, OpenAI, and Google; longest-prefix match; exact caller overrides checked before prefix scan; `onUnknownModel` hook; falls back to 4.0 ratio for unknown models
* In-flight request deduplication via `deduplication: true` — identical requests (keyed on `JSON.stringify(messages)`) share one in-flight LLM call; dedup hits tracked in `stats()`
* `bulkhead.run(request, fn, options?)` — primary API; acquire + release handled automatically; throws `LLMBulkheadRejectedError` on rejection
* `bulkhead.acquire(request, options?)` — manual acquire / release for advanced control flow; returns typed result object
* `LLMBulkheadRejectedError` — typed error with `code: 'LLM_BULKHEAD_REJECTED'` and `reason: LLMRejectReason`
* `LLMRejectReason` — extends base `RejectReason` from `async-bulkhead-ts` with `'budget_limit'`
* `TokenUsage` type — exported as a forward-looking type for v2 refund support; not acted on in v1
* `bulkhead.stats()` — returns `LLMStats` extending the base `Stats` type with optional `tokenBudget` and `deduplication` blocks; optional blocks are absent when the feature is disabled
* `PROFILES` exported — named presets available for direct inspection and composition
* AbortSignal and `timeoutMs` cancellation — threaded through to `fn` via `run()`; waiting-only timeout semantics inherited from `async-bulkhead-ts`
* ESM and CommonJS builds
* Full TypeScript typings
* Vitest test suite covering estimation, admission, token budget, deduplication, cancellation, profile resolution, and a 4-second soak test validating all invariants under churn

### Design Notes

* Fail-fast is the opinionated default — `maxQueue: 0` unless overridden via `profile` or explicit option
* Token budget admission is always fail-fast, independent of queue configuration — budget is a cost ceiling, not a scheduling constraint
* One bulkhead per model is enforced by design; `model` is a required constructor argument and does not appear on `LLMRequest`; multi-model routing is documented as a README recipe
* Token estimation is intentionally approximate — suitable for load-shedding, not cost accounting
* Refund mechanism (correcting reservations against actual post-call usage) is deferred to v2; `TokenUsage` type is exported now to allow call sites to be written correctly ahead of v2
* Multimodal content (images, structured blocks) is a known v1 limitation — `content` must be a plain string; estimators ignore non-string content; documented on `LLMRequest`
* Deduplication key is `JSON.stringify(messages)` in v1 — requests with identical messages but different `max_tokens` are treated as duplicates; key design improvements deferred to v2
* `tryAcquire()` from the base library is not exposed — synchronous non-blocking admission is not meaningful for LLM workloads where token budget requires the full request object
* Zero dependencies beyond `async-bulkhead-ts`

---
