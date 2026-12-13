import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { charts } from '../../scripts/phase-charts.mjs'

test('published charts match all eight phase reports', () => {
  const readme = readFileSync('README.md', 'utf8')
  assert.equal(charts.size, 2)
  for (const [path, svg] of charts) {
    assert.ok(readme.includes('(' + path + ')'))
    assert.equal(readFileSync(path, 'utf8').replaceAll('\r\n', '\n'), svg)
    assert.equal(svg.match(/<g id="phase-/g)?.length, 4)
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/)
  }
})
