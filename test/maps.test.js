import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { countries } from '../catalog.js'
import { features } from '../feature-catalog.js'

function readMap(name) {
  return JSON.parse(readFileSync(new URL(`../assets/${name}.json`, import.meta.url), 'utf8'))
}

function contains(rings, [longitude, latitude]) {
  let inside = false
  for (const ring of rings) {
    let [previousX, previousY] = ring.at(-1)
    for (const [x, y] of ring) {
      if ((y > latitude) !== (previousY > latitude) &&
          longitude < x + (previousX - x) * (latitude - y) / (previousY - y)) inside = !inside
      previousX = x
      previousY = y
    }
  }
  return inside
}

const land = readMap('geography')
const regions = readMap('map-units')
const physical = readMap('physical-geography')

test('all bundled map entries have drawable coordinates and an anchor inside their shape', () => {
  for (const entries of [land, regions, physical]) {
    const ids = new Set()
    for (const [id, anchor, polygons] of entries) {
      assert.ok(!ids.has(id), `Duplicate map ID ${id}`)
      ids.add(id)
      for (const polygon of polygons) {
        assert.ok(polygon.length)
        for (const ring of polygon) {
          assert.ok(ring.length >= 3, `${id} has a short ring`)
          for (const [lon, lat] of ring) {
            assert.ok(Number.isFinite(lon) && Math.abs(lon) <= 180 && Number.isFinite(lat) && Math.abs(lat) <= 90, `${id} has an invalid vertex`)
          }
        }
      }
      assert.ok(polygons.some(polygon => contains(polygon, anchor)), `${id} has an anchor outside its shape`)
    }
  }
  const landIds = new Set(land.map(([id]) => id))
  const physicalIds = new Set(physical.map(([id]) => id))
  assert.ok(countries.every(({ id }) => landIds.has(id)))
  assert.ok(features.every(({ id }) => physicalIds.has(id)))
})

test('the Gibraltar anchor and mid-channel are covered by the strait and outside land', () => {
  const [, anchor, polygons] = physical.find(([id]) => id === 'seas-strait-of-gibraltar')
  for (const point of [anchor, [-5.55, 35.96]]) {
    assert.ok(polygons.some(polygon => contains(polygon, point)))
    assert.ok(!land.some(([, , polygons]) => polygons.some(polygon => contains(polygon, point))))
  }
})
