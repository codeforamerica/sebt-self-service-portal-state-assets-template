import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkBlockedAddresses, checkList, checkSettings } from './blocked-addresses.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const HEADER = 'OFF_ADR_L1__c,OFF_ADR_L2__c,OFF_ADR_CTY__c,OFF_ADR_PO_BOX__c,OFF_ADR_STA__c,OFF_ADR_ZIP__c'
const GOOD_ROW = '100 Example St,,Sampleville,,CO,80000-1234'
const settingsFor = (code) =>
  JSON.stringify({ AddressValidationData: { BlockedAddressFilePath: `state-assets/${code}/blocked-addresses.csv` } }, null, 2)

function tempFolder(t) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'blocked-addresses-')))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}

// ---------------------------------------------------------------------------
// The list

const passes = {
  'the header on its own': `${HEADER}\n`,
  'a header with no line break after it': HEADER,
  'a street with a ZIP+4': `${HEADER}\n${GOOD_ROW}\n`,
  'a street with a 5-digit ZIP': `${HEADER}\n100 Example St,,Sampleville,,CO,80000\n`,
  'a PO box number': `${HEADER}\n,,Sampleville,220,CO,80000\n`,
  'a PO box with letters and a hyphen': `${HEADER}\n,,Sampleville,A-22,CO,80000\n`,
  'spaces around the fields': `${HEADER}\n 100 Example St , , Sampleville , , CO , 80000 \n`,
  'blank lines': `${HEADER}\n\n${GOOD_ROW}\n   \n\n`,
  'Windows line endings': `${HEADER}\r\n${GOOD_ROW}\r\n`,
  'a byte-order mark before the header': `\uFEFF${HEADER}\n${GOOD_ROW}\n`
}
for (const [name, text] of Object.entries(passes)) {
  test(`list passes: ${name}`, () => {
    assert.deepEqual(checkList(text), [])
  })
}

const badHeaders = {
  'an empty file': '',
  'no header, so the first address is lost': `${GOOD_ROW}\n`,
  'columns in another order': `${HEADER.split(',').reverse().join(',')}\n${GOOD_ROW}\n`,
  'lowercase column names': `${HEADER.toLowerCase()}\n${GOOD_ROW}\n`,
  'quoted column names': `${HEADER.replaceAll(/\w+/g, '"$&"')}\n${GOOD_ROW}\n`,
  'a space after the header': `${HEADER} \n${GOOD_ROW}\n`,
  'a blank line before the header': `\n${HEADER}\n${GOOD_ROW}\n`
}
for (const [name, text] of Object.entries(badHeaders)) {
  test(`list fails on its header: ${name}`, () => {
    assert.deepEqual(checkList(text), [`Line 1 must be exactly this header: ${HEADER}`])
  })
}

const badRows = {
  'fewer than 6 columns': ['100 Example St,Sampleville,CO,80000', /6 columns, found 4/],
  'a comma inside the street': ['100 Example St, Ste 5,,Sampleville,,CO,80000', /6 columns, found 7/],
  'a double quote': ['"100 Example St",,Sampleville,,CO,80000', /double quote/],
  'a ZIP with fewer than 5 digits': ['100 Example St,,Sampleville,,CO,8000', /ZIP/],
  'a ZIP with an extra digit': ['100 Example St,,Sampleville,,CO,800001', /ZIP/],
  'a ZIP+4 with an extra leading digit': ['100 Example St,,Sampleville,,CO,180000-1234', /ZIP/],
  'no ZIP': ['100 Example St,,Sampleville,,CO,', /ZIP/],
  'a ZIP+4 that lost its leading zero': ['100 Example St,,Sampleville,,CO,1234-5678', /ZIP/],
  'neither a street nor a PO box': [',,Sampleville,,CO,80000', /no street and no PO box/],
  'both a street and a PO box': ['100 Example St,,Sampleville,220,CO,80000', /both a street and a PO box/],
  'a PO box column that repeats "PO Box"': [',,Sampleville,PO Box 220,CO,80000', /only the box number/]
}
for (const [name, [row, reason]] of Object.entries(badRows)) {
  test(`list fails on a row: ${name}`, () => {
    const problems = checkList(`${HEADER}\n${GOOD_ROW}\n${row}\n`)
    assert.equal(problems.length, 1)
    assert.match(problems[0], /^Line 3\b/)
    assert.match(problems[0], reason)
  })
}

test('list problems never repeat what the file says', () => {
  const rows = Object.values(badRows).map(([row]) => row)
  const messages = [...checkList([HEADER, ...rows].join('\n')), ...checkList(rows.join('\n'))]
  assert.equal(messages.length, rows.length + 1)
  assert.doesNotMatch(messages.join('\n'), /Example St|Sampleville|Ste 5|80000|8000\b|1234-5678/)
})

test('list reports every bad row by its line number, blank lines included', () => {
  const problems = checkList([HEADER, '', 'too,short', GOOD_ROW, 'too,short'].join('\r\n'))
  assert.deepEqual(problems.map((p) => p.match(/^Line \d+/)[0]), ['Line 3', 'Line 5'])
})

test('list splits lines where the portal does, at a carriage return on its own', () => {
  const problems = checkList(`${HEADER}\n100 Example\rSt,,Sampleville,,CO,80000\n`)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /^Line 2: .*6 columns, found 1/)
})

// ---------------------------------------------------------------------------
// The settings file

test('settings pass with only the path for this state', () => {
  assert.deepEqual(checkSettings(settingsFor('co'), 'co'), [])
  assert.deepEqual(checkSettings(settingsFor('co').replaceAll('\n', '\r\n'), 'co'), [])
  assert.deepEqual(checkSettings(`\uFEFF${settingsFor('co')}`, 'co'), [])
})

test('settings pass in the template, before a state code is set', () => {
  assert.deepEqual(checkSettings(settingsFor('__STATE__'), '__STATE__'), [])
})

const PATH = 'state-assets/co/blocked-addresses.csv'
const badSettings = {
  'a second setting in the section': `{"AddressValidationData":{"BlockedAddressFilePath":"${PATH}","MaxStreetAddressLength":5}}`,
  'a second section': `{"AddressValidationData":{"BlockedAddressFilePath":"${PATH}"},"Smarty":{"AuthToken":"hunter2"}}`,
  "another state's folder": settingsFor('dc'),
  'a path outside the folder': '{"AddressValidationData":{"BlockedAddressFilePath":"/etc/hosts"}}',
  'a space inside the path': `{"AddressValidationData":{"BlockedAddressFilePath":"${PATH.replace('co/', 'co/ ')}"}}`,
  'the key in other letter case': `{"addressvalidationdata":{"blockedaddressfilepath":"${PATH}"}}`,
  'the same section twice, which .NET merges': `{"AddressValidationData":{"MaxStreetAddressLength":5},"AddressValidationData":{"BlockedAddressFilePath":"${PATH}"}}`,
  'an empty object': '{}',
  null: 'null'
}
for (const [name, text] of Object.entries(badSettings)) {
  test(`settings fail: ${name}`, () => {
    const problems = checkSettings(text, 'co')
    assert.equal(problems.length, 1)
    assert.match(problems[0], /must set AddressValidationData\.BlockedAddressFilePath to "state-assets\/co\/blocked-addresses\.csv" and nothing else/)
  })
}

const notJson = {
  'an empty file': '',
  'a comment': `// Where the list is\n${settingsFor('co')}`,
  'a trailing comma': `{"AddressValidationData":{"BlockedAddressFilePath":"${PATH}",}}`,
  'two documents': `${settingsFor('co')}\n${settingsFor('co')}`
}
for (const [name, text] of Object.entries(notJson)) {
  test(`settings fail as JSON: ${name}`, () => {
    const problems = checkSettings(text, 'co')
    assert.equal(problems.length, 1)
    assert.match(problems[0], /Not valid JSON/)
  })
}

test('settings problems never repeat what the file says, which could be a secret', () => {
  const messages = [
    ...checkSettings('{"Smarty":{"AuthToken":"hunter2"}}', 'co'),
    ...checkSettings('{"Smarty":{"AuthToken":hunter2}}', 'co'),
    ...checkSettings('hunter2', 'co')
  ]
  assert.equal(messages.length, 3)
  assert.doesNotMatch(messages.join('\n'), /hunter2/)
})

// ---------------------------------------------------------------------------
// Both files together

test('both files are required, and each problem names its file', () => {
  assert.deepEqual(
    checkBlockedAddresses('co', () => undefined).map((p) => [p.name, p.message.split('.')[0]]),
    [
      ['blocked-addresses.csv', 'Missing'],
      ['appsettings.json', 'Missing']
    ]
  )
})

test('a file the caller refused to read is not reported twice', () => {
  assert.deepEqual(checkBlockedAddresses('co', () => null), [])
})

// ---------------------------------------------------------------------------
// On its own: node scripts/blocked-addresses.mjs <state-code> <config-folder>

const script = join(root, 'scripts/blocked-addresses.mjs')
function run(args, { path = script, cwd = root, env = {} } = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [path, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_ACTIONS: '', ...env }
  })
  return { status, output: stdout + stderr }
}
function configFolder(t, { list = `${HEADER}\n${GOOD_ROW}\n`, settings = settingsFor('co') } = {}) {
  const folder = tempFolder(t)
  mkdirSync(join(folder, 'config'))
  if (list !== null) writeFileSync(join(folder, 'config/blocked-addresses.csv'), list)
  if (settings !== null) writeFileSync(join(folder, 'config/appsettings.json'), settings)
  return folder
}

test('on its own, good files exit with 0 and say what was checked', (t) => {
  const { status, output } = run(['co', 'config'], { cwd: configFolder(t) })
  assert.equal(status, 0)
  assert.match(output, /config\/blocked-addresses\.csv/)
  assert.match(output, /config\/appsettings\.json/)
})

test('on its own, a bad row exits with 1 and names the file, the line and the reason', (t) => {
  const { status, output } = run(['co', 'config'], { cwd: configFolder(t, { list: `${HEADER}\ntoo,short\n` }) })
  assert.equal(status, 1)
  assert.match(output, /config\/blocked-addresses\.csv: Line 2: .*6 columns, found 2/)
})

test('on its own, a missing file exits with 1 and is named', (t) => {
  const { status, output } = run(['co', 'config'], { cwd: configFolder(t, { settings: null }) })
  assert.equal(status, 1)
  assert.match(output, /config\/appsettings\.json: Missing/)
})

test('on its own, settings for another state exit with 1', (t) => {
  const { status, output } = run(['dc', 'config'], { cwd: configFolder(t) })
  assert.equal(status, 1)
  assert.match(output, /config\/appsettings\.json: .*state-assets\/dc\//)
})

test('on its own, in GitHub Actions a problem is an annotation on the file', (t) => {
  const cwd = configFolder(t, { list: `${HEADER}\ntoo,short\n` })
  const { output } = run(['co', 'config'], { cwd, env: { GITHUB_ACTIONS: 'true' } })
  assert.match(output, /^::error file=config\/blocked-addresses\.csv::Line 2/m)
})

for (const args of [[], ['co'], ['CO', 'config'], ['../co', 'config']]) {
  test(`on its own, "${args.join(' ')}" exits with 1 and shows the usage`, () => {
    const { status, output } = run(args)
    assert.equal(status, 1)
    assert.match(output, /Usage: node scripts\/blocked-addresses\.mjs <state-code> <config-folder>/)
  })
}

test('on its own, it still runs when reached through a symbolic link', (t) => {
  const cwd = configFolder(t, { list: `${HEADER}\ntoo,short\n` })
  symlinkSync(join(root, 'scripts'), join(cwd, 'linked'))
  assert.equal(run(['co', 'config'], { cwd, path: join(cwd, 'linked/blocked-addresses.mjs') }).status, 1)
})

test('on its own, it needs no installed packages', (t) => {
  const cwd = configFolder(t)
  cpSync(script, join(cwd, 'blocked-addresses.mjs'))
  const { status, output } = run(['co', 'config'], { cwd, path: join(cwd, 'blocked-addresses.mjs') })
  assert.equal(status, 0)
  assert.match(output, /config\/blocked-addresses\.csv/)
})

// ---------------------------------------------------------------------------
// npm run validate

function copyOfRepo(t) {
  const copy = tempFolder(t)
  const skip = new Set(['node_modules', '.git', 'docs'])
  cpSync(root, copy, { recursive: true, filter: (from) => from === root || !skip.has(basename(from)) })
  symlinkSync(join(root, 'node_modules'), join(copy, 'node_modules'))
  return copy
}

test('npm run validate reports problems in both files', (t) => {
  const copy = copyOfRepo(t)
  writeFileSync(join(copy, 'config/blocked-addresses.csv'), `${HEADER}\ntoo,short\n`)
  writeFileSync(join(copy, 'config/appsettings.json'), '{}')

  const { status, output } = run([], { path: join(copy, 'scripts/validate.mjs'), cwd: copy })
  assert.equal(status, 1)
  assert.match(output, /config\/blocked-addresses\.csv: Line 2: .*6 columns, found 2/)
  assert.match(output, /config\/appsettings\.json: .*and nothing else/)
})

test('npm run validate refuses a list that links outside the repository', (t) => {
  const copy = copyOfRepo(t)
  const outside = join(tempFolder(t), 'list.csv')
  writeFileSync(outside, `${HEADER}\ntoo,short\n`)
  rmSync(join(copy, 'config/blocked-addresses.csv'))
  symlinkSync(outside, join(copy, 'config/blocked-addresses.csv'))

  const { status, output } = run([], { path: join(copy, 'scripts/validate.mjs'), cwd: copy })
  assert.equal(status, 1)
  assert.match(output, /config\/blocked-addresses\.csv: Leads outside this repository/)
  assert.doesNotMatch(output, /Line 2/)
})
