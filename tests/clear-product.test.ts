import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { categories, settingsGroups } from '../src/components/settings-panel/categories'
import { migrateSettings } from '../src/core/settings/transfer.mjs'

const manifest = JSON.parse(readFileSync('src/core/distribution-manifest.json', 'utf8'))
const protectedDefaults = [
  'disableFeedsDetails',
  'disableScrollVolume',
  'hideRelatedVideos',
  'hideRecommendedLive',
  'fullFeedsContent',
  'unfoldFeeds',
  'liveGiftBox',
  'removeLiveWatermark',
  'subscribeTimeShow',
  'ipShow',
  'commentAuthorInfo',
  'commentActivity',
]

test('every bundled feature has one primary settings category, plus optional shortcuts', () => {
  const names = manifest.components.map(item => item.name)
  const pages = categories.filter(category => category.name !== 'frequent')
  const entries = pages.flatMap(category => category.groups.flatMap(group => group.ids))
  assert.equal(names.length, 34)
  assert.equal(new Set(entries).size, entries.length)
  for (const name of [...names, ...protectedDefaults]) {
    assert.ok(names.includes(name) && entries.includes(name), name)
  }
  const other = { name: 'otherFeature' } as any
  assert.equal(settingsGroups('advanced', [other])[0].items[0], other)
  assert.equal(settingsGroups('video', [other]).length, 0)
})

test('old bundled scripts cannot be reactivated through imports or old update URLs', () => {
  const removed = [
    'checkInCenter',
    'badgeKeepalive',
    'deleteFeeds',
    'downloadEmoticons',
    'hideLivePlayerBlur',
  ]
  const recent = 'settingsPanel.tagFilters.recentComponents'
  const old: any = {
    schemaVersion: 1,
    components: {
      autoUpdate: {
        enabled: true,
        options: {
          urls: {
            components: {
              deleteFeeds: { url: 'https://example.com/d.js' },
              ipShow: { url: 'https://example.com/ip.js' },
            },
            plugins: { [recent]: { url: 'https://example.com/r.js' } },
          },
        },
      },
      disableScrollVolume: { enabled: false, options: {} },
      ipShow: { enabled: false, options: {} },
    },
    userComponents: Object.fromEntries(
      [...removed, 'ipShow', 'thirdParty'].map(name => [
        name,
        {
          code: 'old source',
          metadata: { name },
          settings: { enabled: true, options: { stored: 'kept' } },
        },
      ]),
    ),
    userPlugins: { [recent]: { name: recent, code: 'old code' } },
  }
  const next = migrateSettings(old, manifest)
  assert.deepEqual(Object.keys(next.userComponents), ['thirdParty'])
  assert.deepEqual(next.userPlugins, {})
  assert.deepEqual(next.components.autoUpdate.options.urls, { components: {}, plugins: {} })
  assert.equal(next.components.disableScrollVolume.enabled, false)
  assert.equal(next.components.ipShow.enabled, false)
  assert.ok(!manifest.retiredComponents.includes('ipShow'))
  for (const name of removed) {
    assert.equal(next.components[name].options.stored, 'kept')
    assert.ok(!manifest.components.some(component => component.name === name))
  }
  assert.deepEqual(migrateSettings(next, manifest), next)
})

test('comment levels become visible once without resetting subsequent choices', () => {
  const settings = {
    components: {
      simplifyComments: {
        enabled: true,
        options: {
          'switch-userLevel': true,
          'switch-fansMedal': true,
          simplifyOptions: { switches: { userLevel: { defaultValue: true } } },
        },
      },
    },
  }
  const migrated = migrateSettings(settings, manifest)
  const { options } = migrated.components.simplifyComments
  assert.equal(options['switch-userLevel'], false)
  assert.equal(options['switch-showFansMedal'], true)
  assert.ok(!('switch-fansMedal' in options))
  options['switch-showFansMedal'] = false
  options['switch-userLevel'] = true
  assert.deepEqual(migrateSettings(migrated, manifest), migrated)
})
