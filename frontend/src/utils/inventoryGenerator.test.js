/*
 * Copyright Alejandro Martínez Corriá and the Thinkube contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { parse } from 'yaml'

import { generateDynamicInventory, inventoryToYAML } from './inventoryGenerator.js'

function memoryStorage(entries) {
  const data = new Map(Object.entries(entries))
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  }
}

const baseConfig = {
  domainName: 'example.org',
  clusterName: 'thinkube',
  systemUsername: 'thinkube',
  overlayProvider: 'tailscale',
  tailscaleAuthKey: 'tskey-auth',
  tailscaleApiToken: 'tskey-api',
  gitAuthorName: 'Alejandro Martínez Corriá',
  gitAuthorEmail: 'alex@example.org',
  timeZone: 'Europe/Madrid',
}

function setUpBrowserState(config, serverHardware = []) {
  globalThis.localStorage = memoryStorage({ 'thinkube-config': JSON.stringify(config) })
  globalThis.sessionStorage = memoryStorage({
    serverHardware: JSON.stringify(serverHardware),
    networkConfiguration: JSON.stringify({
      networkConfig: { cidr: '192.168.1.0/24', gateway: '192.168.1.1' },
      physicalServers: [{ hostname: 'node1', ip: '192.168.1.10' }],
    }),
    discoveredServers: JSON.stringify([{ hostname: 'node1', ip: '192.168.1.10', architecture: 'x86_64', is_local: true }]),
    clusterNodes: JSON.stringify([{ hostname: 'node1', ip: '192.168.1.10', role: 'control_plane', type: 'baremetal' }]),
    buildArchitecture: 'amd64',
    cloudflareToken: 'cf-token',
    githubToken: 'gh-token',
  })
}

beforeEach(() => {
  console.log = () => {}
})

test('writes the git author name and email into the inventory as valid YAML', () => {
  setUpBrowserState(baseConfig)
  const yamlText = inventoryToYAML(generateDynamicInventory())
  const parsed = parse(yamlText)

  assert.equal(parsed.all.vars.git_author_name, 'Alejandro Martínez Corriá')
  assert.equal(parsed.all.vars.git_author_email, 'alex@example.org')
  assert.equal(parsed.all.vars.ansible_become_pass, "{{ lookup('env', 'ANSIBLE_BECOME_PASSWORD') }}")
})

test('writes the time zone into the inventory', () => {
  setUpBrowserState(baseConfig)
  const parsed = parse(inventoryToYAML(generateDynamicInventory()))

  assert.equal(parsed.all.vars.time_zone, 'Europe/Madrid')
})

test('refuses a configuration without a time zone', () => {
  const { timeZone, ...withoutTimeZone } = baseConfig
  setUpBrowserState(withoutTimeZone)

  assert.throws(() => generateDynamicInventory(), /time zone is required/)
})

test('escapes quotes and backslashes in the author name', () => {
  const name = 'Seán "Jack" O\'Brien \\ Ñúñez'
  setUpBrowserState({ ...baseConfig, gitAuthorName: name })
  const parsed = parse(inventoryToYAML(generateDynamicInventory()))

  assert.equal(parsed.all.vars.git_author_name, name)
})

test('does not construct an admin@<domain> email', () => {
  setUpBrowserState(baseConfig)
  const yamlText = inventoryToYAML(generateDynamicInventory())

  assert.ok(!yamlText.includes('admin@example.org'))
  assert.equal(parse(yamlText).all.vars.admin_email, undefined)
})

test('lists a node with a supported GPU in baremetal_gpus', () => {
  setUpBrowserState(baseConfig, [{ hostname: 'node1', hardware: {
    gpu_detected: true, gpu_count: 2, gpu_model: '2x NVIDIA GeForce RTX 3090', driver_status: 'compatible' } }])
  const parsed = parse(inventoryToYAML(generateDynamicInventory()))

  assert.deepEqual(parsed.all.children.baremetal_gpus.hosts.node1, { gpu_count: 2, gpu_model: '2x NVIDIA GeForce RTX 3090' })
})

test('leaves a node with a GPU older than Volta out of baremetal_gpus', () => {
  setUpBrowserState(baseConfig, [{ hostname: 'node1', hardware: {
    gpu_detected: true, gpu_count: 1, gpu_model: 'NVIDIA GeForce GTX 1080 Ti', driver_status: 'unsupported_gpu' } }])
  const parsed = parse(inventoryToYAML(generateDynamicInventory()))

  assert.equal(parsed.all.children.baremetal_gpus.hosts?.node1, undefined)
})

test('stops when the git author name is missing', () => {
  const { gitAuthorName, ...config } = baseConfig
  setUpBrowserState(config)

  assert.throws(() => generateDynamicInventory(), /Your name for git commits is required/)
})

test('stops when the git author email is missing', () => {
  const { gitAuthorEmail, ...config } = baseConfig
  setUpBrowserState(config)

  assert.throws(() => generateDynamicInventory(), /Your email for git commits is required/)
})
