#!/usr/bin/env node
// Checks a state's blocked-address list and the settings file that points the API at it.
// Runs as part of `npm run validate`, or on its own with no packages installed.
//
// Usage: node scripts/blocked-addresses.mjs <state-code> <config-folder>

import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const LIST = 'blocked-addresses.csv'
const SETTINGS = 'appsettings.json'
// The portal refuses to start on any other first line (CsvBlockedAddressDataSource.cs).
const HEADER = 'OFF_ADR_L1__c,OFF_ADR_L2__c,OFF_ADR_CTY__c,OFF_ADR_PO_BOX__c,OFF_ADR_STA__c,OFF_ADR_ZIP__c'
const COLUMN_COUNT = HEADER.split(',').length

/**
 * Checks both files. `read(name)` returns a file's text, undefined when it's missing,
 * or null when the caller has already reported why it can't be read.
 */
export function checkBlockedAddresses(code, read) {
  const checks = { [LIST]: checkList, [SETTINGS]: (text) => checkSettings(text, code) }
  return Object.entries(checks).flatMap(([name, check]) => {
    const text = read(name)
    if (text === null) return []
    const messages = text === undefined ? ['Missing. The portal API reads it.'] : check(text)
    return messages.map((message) => ({ name, message }))
  })
}

/**
 * Finds rows the portal would drop or could never match. Messages give the line number
 * and never the row, because CI logs can be public.
 */
export function checkList(text) {
  // Split where .NET's ReadLine does, so line numbers and rows are the ones the portal sees.
  const lines = withoutByteOrderMark(text).split(/\r\n|\n|\r/)
  if (lines[0] !== HEADER) return [`Line 1 must be exactly this header: ${HEADER}`]

  return lines.flatMap((line, i) => {
    const problem = i > 0 && line.trim() ? rowProblem(line) : null
    return problem ? [`Line ${i + 1}: ${problem}`] : []
  })
}

function rowProblem(line) {
  if (line.includes('"')) {
    return 'Remove the double quote. The portal reads quotes as part of the address.'
  }
  const fields = line.split(',').map((field) => field.trim())
  if (fields.length !== COLUMN_COUNT) {
    return `Expected ${COLUMN_COUNT} columns, found ${fields.length}. Every comma starts a new column, even inside an address.`
  }
  const [street, , , poBox, , zip] = fields
  if (!/^\d{5}(-\d{4})?$/.test(zip)) {
    return 'The ZIP must be 5 digits or ZIP+4, like 12345 or 12345-6789. Check for a lost leading zero.'
  }
  if (!street && !poBox) {
    return 'There is no street and no PO box, so the row blocks nothing.'
  }
  if (street && poBox) {
    return 'The row has both a street and a PO box, and the portal would block only the street. Put the PO box in its own row.'
  }
  if (!street && !/^[A-Za-z0-9-]+$/.test(poBox)) {
    return 'The PO box column takes only the box number, like 220. The portal adds "PO BOX" itself.'
  }
  return null
}

/**
 * Checks that the settings hold the path to this state's list and nothing else: the API
 * loads this file as live configuration. Messages never repeat its text, in case of a secret.
 */
export function checkSettings(text, code) {
  const json = withoutByteOrderMark(text)
  let settings
  try {
    settings = JSON.parse(json)
  } catch {
    return ["Not valid JSON. Comments and trailing commas aren't allowed in this file."]
  }

  const path = `state-assets/${code}/${LIST}`
  const expected = JSON.stringify({ AddressValidationData: { BlockedAddressFilePath: path } })
  // The text is compared too: JSON.parse keeps the last of two equal keys, and .NET merges them.
  if (JSON.stringify(settings) === expected && json.replaceAll(/\s/g, '') === expected) return []
  return [`This file must set AddressValidationData.BlockedAddressFilePath to "${path}" and nothing else.`]
}

function withoutByteOrderMark(text) {
  return text.replace(/^\uFEFF/, '')
}

function main([code, folder]) {
  if (!/^[a-z]{2,8}$/.test(code ?? '') || !folder) {
    console.error('Usage: node scripts/blocked-addresses.mjs <state-code> <config-folder>')
    return 1
  }

  const problems = checkBlockedAddresses(code, (name) => {
    const path = join(folder, name)
    return existsSync(path) ? readFileSync(path, 'utf8') : undefined
  })
  for (const { name, message } of problems) {
    const file = join(folder, name)
    console.log(process.env.GITHUB_ACTIONS === 'true' ? `::error file=${file}::${message}` : `ERROR  ${file}: ${message}`)
  }
  console.log(`Checked ${join(folder, LIST)} and ${join(folder, SETTINGS)}: ${problems.length} error(s)`)
  return problems.length ? 1 : 0
}

// Compare real paths: Node resolves symbolic links in import.meta.url and not in argv.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2))
}
