"""Independent RowPulse audit with piecewise affine phase anchors and integer arithmetic."""
from copy import deepcopy
from fractions import Fraction
from functools import lru_cache
from itertools import product
import json
from pathlib import Path
from random import Random
import subprocess

ROOT = Path(__file__).resolve().parent
SEED = 490137


def number(n, low, high):
    assert type(n) is int and low <= n <= high


def validate(j):
    assert type(j) is dict and set(j) == {'height', 'line', 'lights', 'exposures', 'limit'}
    for key in ('line', 'lights', 'exposures'):
        assert type(j[key]) is list
    number(j['height'], 2, 4096)
    number(j['limit'], 0, 10000)
    assert len(j['line']) == 2
    low, high = j['line']
    number(low, 1, 100000)
    number(high, low, 100000)
    assert 1 <= len(j['lights']) <= 6
    for light in j['lights']:
        assert type(light) is list and len(light) == 3
        p, on, weight = light
        number(p, 100, 100000)
        number(on, 0, p)
        number(weight, 1, 1000)
    for e in j['exposures']:
        number(e, 1, 100000)
    assert 1 <= len(j['exposures']) <= 48 and len(set(j['exposures'])) == len(j['exposures'])


def primitive(t, period, on):
    """Integral from zero, including signed times before the origin."""
    whole, tail = divmod(t, period)
    return whole * on + min(tail, on)


class Lamp:
    def __init__(self, light, exposure):
        period, on, self.weight = light
        self.period = period * 1000
        self.on = on * 1000
        self.duration = exposure * 1000
        self.breaks = sorted({(edge - x) % self.period for edge in (0, self.on)
                              for x in (0, self.duration)})
        self.anchors = [(s, self.flux(s)) for s in self.breaks]

    def flux(self, start):
        return (primitive(start + self.duration, self.period, self.on)
                - primitive(start, self.period, self.on)) * self.weight

    def maximum(self, delay):
        # For a fixed delay, choose a phase where either row is at a kink.
        return max(max(f - self.flux(s + delay), self.flux(s - delay) - f)
                   for s, f in self.anchors)


@lru_cache(maxsize=256)
def worst(height, line, lights, exposure):
    lamps = [Lamp(light, exposure) for light in lights]
    lo, hi = line
    delays = {g * edge for g in range(1, height) for edge in line}
    # Each anchored difference is affine between differences of breakpoints.
    # The sum over lamps of the maxima over anchors is convex there. Its
    # maximum on each feasible subinterval occurs at an endpoint.
    if hi != lo:
        for lamp in lamps:
            residues = {(a-b) % lamp.period for a in lamp.breaks for b in lamp.breaks}
            for r in residues:
                for d in range(r, hi * (height-1) + 1, lamp.period):
                    # Is there an integer row separation g with g*lo <= d <= g*hi?
                    if max(1, (d + hi - 1)//hi) <= min(height-1, d//lo):
                        delays.add(d)
    greatest = -1
    for d in sorted(delays):
        value = sum(lamp.maximum(d) for lamp in lamps)
        if value > greatest:
            greatest = value
            first = d
    return greatest, first


def profile(j, row):
    # Work in units of 1/gap ns to avoid rounding the shared line time.
    gap = row['gap']
    width = row['exposure'] * 1000 * gap
    trace = [0] * j['height']
    for (period, on, weight), phase in zip(j['lights'], row['phases'], strict=True):
        p, a = period * 1000 * gap, on * 1000 * gap
        for i in range(j['height']):
            x = phase * gap + i * row['delay']
            trace[i] += weight * (primitive(x+width, p, a) - primitive(x, p, a))
    return trace


def check(report):
    """Validate every field, allowing equivalent witnesses of the same optimum."""
    if not __debug__:
        raise RuntimeError('Assertions must be enabled')
    assert type(report) is dict and set(report) == {'job', 'rows', 'best', 'fast'}
    j = report['job']
    validate(j)
    height, line = j['height'], tuple(j['line'])
    lights = tuple(map(tuple, j['lights']))
    assert type(report['rows']) is list and len(report['rows']) == len(j['exposures'])
    ranking, passing = [], []
    for e, row in zip(sorted(j['exposures']), report['rows'], strict=True):
        assert type(row) is dict and set(row) == {
            'exposure', 'scale', 'spread', 'bright', 'dark', 'delay', 'gap', 'pass', 'phases'}
        scale = e * 1000 * sum(w for _, _, w in lights)
        number(row['exposure'], e, e)
        number(row['scale'], scale, scale)
        for k in ('spread', 'bright', 'dark'):
            number(row[k], 0, scale)
        g = row['gap']
        number(g, 1, height-1)
        number(row['delay'], g * line[0], g * line[1])
        assert type(row['phases']) is list and len(row['phases']) == len(lights)
        for x, (period, _, _) in zip(row['phases'], lights, strict=True):
            number(x, 0, period * 1000 - 1)
        trace = profile(j, row)
        assert max(trace) == trace[0] == row['bright'] * g
        assert min(trace) == trace[g] == row['dark'] * g
        spread, _ = worst(height, line, lights, e)
        assert row['bright'] - row['dark'] == row['spread'] == spread
        ratio = Fraction(spread, scale)
        assert row['pass'] is (ratio <= Fraction(j['limit'], 10000))
        ranking.append((ratio, e))
        if row['pass']:
            passing.append(e)
    assert type(report['best']) is int and report['best'] == min(ranking)[1]
    if passing:
        assert type(report['fast']) is int and report['fast'] == min(passing)
    else:
        assert report['fast'] is None
    return True


def check_ties(j, row):
    # The primary audit accepts equivalent maximisers. Separately check
    # the solver's convention for which of those to return.
    line = tuple(j['line'])
    _, delay = worst(j['height'], line, tuple(map(tuple, j['lights'])), row['exposure'])
    assert delay == row['delay']
    assert row['gap'] == max(1, (delay + line[1] - 1)//line[1])
    for phase, light in zip(row['phases'], j['lights'], strict=True):
        lamp = Lamp(light, row['exposure'])
        choices = sorted(set(lamp.breaks) | {(s-delay) % lamp.period for s in lamp.breaks})
        assert phase == max(choices, key=lambda p: lamp.flux(p) - lamp.flux(p + delay))


def lattice(j, exposure):
    """Complete joint-phase enumeration on the 20 us grid for aligned jobs.

    All delay cuts and anchored phases lie on this grid for these jobs.
    Enumerate even the non-kink grid points and integrate by counting lit slots.
    """
    tables = []
    for period, on, weight in j['lights']:
        p, a = period // 20, on // 20
        tables.append([weight * 20000 * sum((s+i) % p < a for i in range(exposure//20))
                       for s in range(p)])
    lo, hi = (t // 20000 for t in j['line'])
    delays = {d for g in range(1, j['height']) for d in range(g*lo, g*hi+1)}
    greatest = 0
    for d in delays:
        diffs = [[b - curve[(i+d) % len(curve)] for i, b in enumerate(curve)]
                 for curve in tables]
        greatest = max(greatest, max(map(sum, product(*diffs))))
    return greatest


def cases():
    rng = Random(SEED)
    for i in range(60):
        lights = []
        for _ in range(1 + i % 3):
            p = rng.randint(5, 9)
            lights.append([20*p, 20*rng.randint(0, p), rng.randint(1, 20)])
        yield dict(height=rng.randint(2, 6), line=[20000, rng.randint(1, 5)*20000],
                   lights=lights, exposures=[20, 100, 360], limit=rng.randint(0, 10000))
    yield dict(height=3, line=[50000, 50000], lights=[[200, 100, 1]],
               exposures=[150, 200, 100], limit=5000)
    yield dict(height=2, line=[1, 1], lights=[[100000, 1, 1000], [100, 0, 999]],
               exposures=[1, 99999, 100000], limit=0)
    yield dict(height=2, line=[100000, 100000], lights=[[100, 100, 1000]]*6,
               exposures=[100000, 1], limit=10000)
    yield dict(height=6, line=[33333, 33334], lights=[[200, 100, 2], [300, 90, 3]],
               exposures=[100, 200, 300], limit=0)
    for i in range(540):
        lo = rng.randint(1, 100000)
        hi = min(100000, lo + [0, 1, rng.randint(2, 20000), 100000][i % 4])
        lights = []
        for k in range(1 + i % 6):
            p = rng.choice([100, rng.randint(100, 400), rng.randint(400, 100000)])
            on = rng.choice([0, p, 1, p-1]) if i % 7 == 0 else rng.randint(1, p-1)
            lights.append([p, on, rng.randint(1, 1000)])
        p = lights[0][0]
        yield dict(height=rng.randint(2, 16), line=[lo, hi], lights=lights,
                   exposures=list(dict.fromkeys([rng.randint(1, 100000), p, p-1])),
                   limit=rng.choice([0, 10000, rng.randint(1, 9999)]))


def damaged(base):
    for path, replacement in [
        (('best',), 150), (('fast',), 200), (('best',), 200.0), (('fast',), None),
        (('rows',), []), (('rows',), list(reversed(base['rows']))),
        (('job', 'height'), True), (('job', 'unexpected'), 0),
        (('rows', 0, 'pass'), True), (('rows', 0, 'pass'), 0),
        (('rows', 0, 'exposure'), 101), (('rows', 0, 'spread'), 49999),
        (('rows', 0, 'scale'), 99999), (('rows', 0, 'gap'), 1),
        (('rows', 0, 'delay'), 99999), (('rows', 0, 'bright'), 1),
        (('rows', 0, 'dark'), 1), (('rows', 0, 'phases'), [100000]),
        (('rows', 0, 'phases'), [200000]), (('rows', 0, 'phases'), []),
    ]:
        altered = deepcopy(base)
        cursor = altered
        for key in path[:-1]:
            cursor = cursor[key]
        cursor[path[-1]] = replacement
        yield altered


def main():
    jobs = list(cases())
    source = """
      import {readFileSync} from 'node:fs'
      import {solve,profile} from './core.mjs'
      for(const j of JSON.parse(readFileSync(0,'utf8'))){
        const r=solve(j)
        console.log(JSON.stringify([r,r.rows.map(row=>Array.from(profile(j,row)))]))
      }
    """
    lines = subprocess.run(['node', '--input-type=module', '-e', source], cwd=ROOT,
                           text=True, input=json.dumps(jobs), check=True,
                           stdout=subprocess.PIPE).stdout.splitlines()
    fractional = inside = checked = 0
    for i, (j, line) in enumerate(zip(jobs, lines, strict=True)):
        report, traces = json.loads(line)
        try:
            assert report['job'] == j
            check(report)
            for row, trace in zip(report['rows'], traces, strict=True):
                assert profile(j, row) == trace
                check_ties(j, row)
                if i < 60:
                    assert lattice(j, row['exposure']) == row['spread']
                fractional += row['delay'] % row['gap'] != 0
                inside += (j['line'][0]*row['gap'] < row['delay'] < j['line'][1]*row['gap'])
                checked += 1
        except AssertionError:
            print('Failing input', json.dumps(j))
            raise
    assert inside and fractional
    caught = 0
    for bad in damaged(json.loads(lines[60])[0]):
        try:
            check(bad)
        except AssertionError:
            caught += 1
        else:
            raise AssertionError('Uncaught corruption ' + json.dumps(bad))
    print(f'PASS seed {SEED}, {len(jobs)} jobs, {checked} exposures and full row profiles')
    print(f'60 jobs also checked by exhaustive joint phases, {caught} corruptions caught')
    print(f'{inside} interior witnesses, {fractional} with fractional line time in ns')


if __name__ == '__main__':
    main()
