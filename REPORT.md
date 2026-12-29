# RowPulse technical report

## Decision and evidence

[Sony's banding guidance](https://www.sony.com/electronics/support/articles/00122281) describes artificial lighting, electronic shutters and adjusting shutter speed. Matching a single cycle is a useful control. With several independent drivers, one lamp can complete a cycle while another is halfway through. Even a single lamp can defeat a sparse timing grid. The question here is which available exposure keeps every pair of rows within tolerance under specified timing assumptions.

[Basler's rolling shutter example](https://docs.baslerweb.com/knowledge/exposure-end-event-on-ace-and-ace-2-rolling-shutter-cameras) gives a 35 µs line time for an acA4024-8gm. We combine only that timing with 120 model rows and an assumed 100 Hz, 50% duty light. At 5 ms the first and last start 4.165 ms apart, giving a maximum 83.3% spread. At 10 ms every row sees one complete period. The studio rig is entirely synthetic. Neither fixture measures a camera, lamp or user outcome.

## Algorithm

The sensor has H rows. Each integrates a duration E and starts t after the preceding row, where the same real t lies in [lo, hi] for the whole frame. Lamps have independent phases, periods P, on times A and positive full-on weights w. All times below use ns. For a delay D between two starts, translate the first start to zero by shifting phases. Either row can be the brighter one by symmetry of rectangular pulses. The worst range over rows and phases equals the maximum over pairs of the worst directed difference.

**One lamp.** Whole cycles cancel. For the remaining r = E mod P, integrated signal is overlap of two arcs of lengths r and A on a circle. Sliding one arc gives a trapezoid. Overlap ranges from max(0, r + A − P) to min(r,A), a height c = min(A, P − A, r, P − r). Each ramp has unit slope in magnitude and length c. For a shift with residue d = D mod P the greatest drop is

```
min(c, d, P − d).
```

Height and unit slope bound the drop. Shifts up to c attain it along the falling ramp. Shifts within c of a full turn attain it on the rising ramp in reverse. From the last high point to the first low point the shift is c. Sliding either endpoint across its plateau extends the attainable shift continuously up to P − c. This also covers zero-height and triangular cases.

**Common timing.** Sum the weighted drops at the same D. Each phase can be set independently. For gap g = 1 to H − 1 the admissible delays form [g lo, g hi]. Merge the tail once consecutive intervals touch, since subsequent overlap only grows. Within each interval the sum is affine between the knots kP and kP ± c for each lamp. Endpoints and knots suffice, including for real t. All these delays are integers. Choose the earliest maximizer and then g = ceil(D / hi), the smallest feasible gap. The witness line time D/g can be fractional.

**Reconstruction.** Each lamp's overlap changes slope at phases 0, A, −E and A − E modulo P. Check these and their translates by −D for the difference of the two rows. Take the earliest phase among maximizing candidates. A light is on when (time + phase) mod P is below A. Assert the reconstructed bright minus dark signal equals the bound. For example, at 500 µs the studio witness uses D = 500000 ns, gap 38 and phases [0, 200000, 335000] ns. The weighted difference is 3800000 / 5500000.

**Cost and precision.** For L lamps and K total knot and endpoint visits per candidate, work is O(H + sum over candidates of L × K). A wide interval and short periods increase K. Storage includes feasible intervals, per-setting witnesses and up to H readings per replayed profile. Full scale is E × sum(w) ≤ 6 × 10¹¹. Multiplying by 10000 or the witness gap stays below 2⁵³. Profile integrals use units of 1/g ns. Cross-products for exposure ranking use BigInt. Display rounding never controls a decision.

The browser and CLI share core.mjs and formats.mjs. The report records both settings and all witnesses. Test charts use fixed square-root shading and 460 samples, so fine bands may alias. The probe and CSV use actual model rows. Each panel replays a separate adversarial scene. The slider advances their start times together. There is no physical prediction of display appearance, spatial texture, motion, noise, clipping, phase coupling, line jitter or nonrectangular modulation.

## Checks and comparisons

Acceptance requires agreement with an independent integration model on at least 500 jobs, detection of corrupted reports, at least 500 paired comparisons and separate 4096-row, 6-light, 48-exposure solves under 3 seconds each and 384 MiB process peak. Environment was Linux x86-64, AMD EPYC 9V74, Node 24.22.3 and Python 3.12.14.

- [Python audit](evidence/reference.txt), seed 490137. Reintegrate rectangular pulses from a periodic primitive at every phase breakpoint of either row. Between differences of breakpoints each lamp's maximum is a maximum of affine functions, hence convex. The sum is convex there too. Its maximum lies at a subinterval endpoint. This uses a larger delay set and no clipped triangle formula. All 604 jobs, 1811 exposures, full row profiles and tie choices agreed. Of these witnesses 290 were interior and 79 had fractional ns line times. For 60 small jobs the audit also enumerated joint phase and delay grids aligned with all knots. It caught 20 alterations.
- The 23 Node tests include a separate phase enumeration, exact thresholds, large weights, 500 seeded full profiles, key reordering and rejection of [a damaged report](evidence/damaged.json). To see the failure run `node cli.mjs verify examples/rig.json evidence/damaged.json` and expect exit 1. This byte comparison detects edits. It supplies no authorship assurance.
- [Benchmark and retained counterexamples](evidence/benchmark.json), Xorshift32 seed 1380996941. Each method uses the same candidates, one JS thread, no timeout, one evaluation per job after 30 warmups. All 120 method orders occur once per group. Only the full solver constructs witnesses. Timings exclude scoring checks. Regret is excess spread in basis points of full scale. Avoidable failures count over-limit choices when some candidate passes.

| Method | Minimum risk attained / 360 | Avoidable failures | Mean regret (bp) | p95 ms across all 720 |
|---|---:|---:|---:|---:|
| Longest | 180 | 34 | 153.36 | 0.0019 |
| Nearest whole cycles of highest weight, residual divided by E | 172 | 48 | 234.10 | 0.0065 |
| Midpoint line time | 357 | 0 | 0.18 | 0.269 |
| Both endpoints and midpoint | 360 | 0 | 0 | 0.676 |
| Continuous range | 360 | 0 | 0 | 0.191 |

Quality columns cover 120 ordinary, 120 short-region and 120 wide-interval synthetic jobs. Only 271 have a passing choice. The three-point method matched minimum risk every time in this pool, while understating its selected risk 7 times. Midpoint understated it 88 times and returned an invalid shortest pass 12 times. Simple heuristics cost less time. Performance depends on line interval width, pulse periods and runtime.

The other 360 jobs are deliberate controls. In 120 whole-cycle cases the longest choice tied on risk. A second lamp defeated strongest-cycle matching in 120 cases. In 120 grid traps three-point sampling picked an over-limit minimum-risk setting but still found the correct shortest pass. For example, with a 130 µs period, 65 µs on, 16 rows and 26–78 µs line time, the grid estimates 52/195 at 195 µs. At a 65 µs line time the actual worst is 65/195, above 30%. The 181 µs choice stays within 51/181. Constructed counts say nothing about field prevalence.

The full solver took 0.043 ms median across 720 jobs. Separate narrow and wide stress runs took 10.02 and 134.54 ms. Peak RSS for the benchmark process was 49456 KiB. These are observed runs, with no universal latency guarantee.

## Browser and release

Use Chromium on PATH as `chromium` (tested 156.0.8078.79). Run from the project root with a new output directory and Python assertions enabled.

```sh
python3 -m venv ../env
../env/bin/python -m pip install -r requirements.txt
npm ci --prefix qa --ignore-scripts
../env/bin/python -I -B browser.py ../shots
../env/bin/python -I -B a11y.py
```

[Browser checks](evidence/browser.txt) stage only the nine site files under /rowpulse/, verify bytes, simulate a broken fixture and exercise English and Simplified Chinese at 1366, 768, 390 and 320 px. They test keyboard controls, recovery, imports, downloads against Node and Python, the large model, console and requests. Add `--live` to browser.py to compare a published site. [Twelve axe scans](evidence/axe.txt) cover six states at two widths with WCAG 2.0/2.1 A and AA tags. No reported violations. Ambiguous contrast nodes underwent additional CSS checks. These are automated checks in Chromium. Physical phones, other engines and screen readers remain untested.

The release script writes new ZIPs from an allowlist. Unzip the source and run `sha256sum -c MANIFEST.sha256` inside RowPulse. Rebuild using the README commands with empty output paths. The static archive contains the app, examples and MIT license. Code, fixtures and canvas artwork are original. QA-only dependencies are Playwright (Apache-2.0), greenlet (MIT and PSF), pyee (MIT), typing_extensions (PSF) and axe-core (MPL-2.0). No dependency binaries are bundled.
