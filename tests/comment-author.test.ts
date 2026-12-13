import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  normalizeUid,
  verificationInfo,
} from '../registry/lib/components/utils/comments/author-info/identity'
import { migrateSettings } from '../src/core/settings/transfer.mjs'

const read = (filename: string) => JSON.parse(readFileSync(`src/core/${filename}.json`, 'utf8'))
const manifest = read('distribution-manifest')
const defaults = read('distribution-defaults')

test('UID copies only canonical positive digits without losing precision', () => {
  assert.equal(normalizeUid(' 9223372036854775807 '), '9223372036854775807')
  assert.equal(normalizeUid(123), '123')
  for (const invalid of [0, -1, 3.5, null, true, {}, '', '0', '1e2', 'uid 42', 2 ** 53]) {
    assert.equal(normalizeUid(invalid), '')
  }
})

test('only confirmed personal and organization types are displayed', () => {
  for (const type of [0, '0']) {
    assert.deepEqual(verificationInfo({ type, desc: ' 摄影师 ' }), {
      label: '个人认证',
      description: '摄影师',
    })
  }
  for (const type of [1, '1']) {
    assert.equal(verificationInfo({ type, desc: '博物馆' })?.label, '机构认证')
    assert.equal(verificationInfo({ type, desc: {} })?.description, '')
  }
  for (const type of [-1, '-1', null, '', false, 2, undefined]) {
    assert.equal(verificationInfo({ type, desc: 'not verified' }), undefined)
  }
})

test('comment medal visibility is positive, opt-out persists and live preferences stay separate', () => {
  assert.equal(defaults.simplifyComments['switch-showFansMedal'], true)
  assert.equal(defaults.simplifyLiveroom['switch-fansMedal'], true)
  for (const previous of [false, true]) {
    const old = {
      components: {
        simplifyComments: {
          enabled: true,
          options: {
            'switch-fansMedal': previous,
            'switch-userLevel': true,
            simplifyOptions: {
              switches: {
                fansMedal: { defaultValue: false, displayName: '粉丝勋章' },
                userLevel: { defaultValue: false, displayName: '隐藏账号等级' },
              },
            },
          },
        },
        simplifyLiveroom: { enabled: true, options: { 'switch-fansMedal': previous } },
        ipShow: { enabled: false, options: {} },
      },
    }
    const next = migrateSettings(old, manifest)
    const { options } = next.components.simplifyComments
    assert.equal(options['switch-showFansMedal'], true)
    assert.equal(options['switch-userLevel'], true)
    assert.equal(next.components.ipShow.enabled, false)
    assert.deepEqual(next.components.simplifyLiveroom, old.components.simplifyLiveroom)
    assert.ok(!('switch-fansMedal' in options))
    options['switch-showFansMedal'] = false
    assert.deepEqual(migrateSettings(next, manifest), next)
  }
})
