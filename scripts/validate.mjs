#!/usr/bin/env node
// Checks this repository's files before the portal ever builds with them.
//
// In the uninitialized template (state.yaml `code: __STATE__`) it checks structure only:
// placeholders and example rows are expected there. Once scripts/init.sh has run, any
// placeholder left behind is an error.
//
// Usage: npm run validate

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import Ajv2020 from 'ajv/dist/2020.js'
import { parse as parseYaml } from 'yaml'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// The repository's real location, for comparing with where a file's symbolic links lead
const realRoot = realpathSync(root)
const TEMPLATE_CODE = '__STATE__'
const MAX_SVG_BYTES = 200 * 1024

// Font names the portal can load (generate-fonts.js: LOCAL_FONTS_MAP and GOOGLE_FONTS_MAP).
// The portal build fails on any other font the tokens name, unless fonts/fonts.yaml lists it.
const HOSTED_FONTS = new Set([
  'atkinson hyperlegible',
  'inter',
  'lato',
  'merriweather',
  'montserrat',
  'museo slab',
  'nunito',
  'open sans',
  'poppins',
  'public sans',
  'raleway',
  'roboto',
  'source sans pro',
  'urbanist',
  'work sans'
])

// Environment variable names that hold secrets in the portal's configuration.
const SECRET_ENV_NAME = /(SECRET|_KEY$|SIGNING_KEY|PASSWORD|TOKEN)/
// Names that match SECRET_ENV_NAME but are browser-facing: the portal serves them to the
// browser (SEBT.Portal.Web/.env.example) and the checker reads them in the browser
// (SEBT.EnrollmentChecker.Web/src/lib/env.ts), so a value in an example file is not a leak.
const PUBLIC_ENV_NAMES = new Set([
  'AMPLITUDE_API_KEY',
  'MIXPANEL_TOKEN',
  'SMARTY_EMBEDDED_KEY',
  'SOCURE_DI_SDK_KEY',
  'NEXT_PUBLIC_AMPLITUDE_API_KEY',
  'NEXT_PUBLIC_MIXPANEL_TOKEN'
])

// USWDS color names a token may refer to without defining them in the file.
const USWDS_BUILT_INS = new Set(['white', 'black', 'transparent'])

// Languages the portal supports, by the code that names each content/{code}.csv.
const LANGUAGE_NAMES = { en: 'English', es: 'Spanish', am: 'Amharic' }

const errors = []
const warnings = []
const error = (file, message) => errors.push({ file, message })
const warn = (file, message) => warnings.push({ file, message })

// ---------------------------------------------------------------------------
// state.yaml

let state
try {
  const text = readRepoFile('state.yaml', join(root, 'state.yaml'))
  if (text === null) finish()
  state = parseYaml(text)
} catch (e) {
  error('state.yaml', `Could not read state.yaml: ${e.message}`)
  finish()
}

const schema = JSON.parse(readFileSync(join(root, 'schemas/state.schema.json'), 'utf8'))
const ajv = new Ajv2020({ allErrors: true })
if (!ajv.validate(schema, state)) {
  for (const e of ajv.errors) {
    error('state.yaml', `${e.instancePath || '(root)'} ${e.message}`)
  }
  finish()
}

const code = state.code
const initialized = code !== TEMPLATE_CODE
// In the template, a problem a state must fix is only worth a note.
const mustReplace = initialized ? error : () => {}

for (const [path, value] of walkStrings(state, '')) {
  if (value.includes('REPLACE_ME')) {
    mustReplace('state.yaml', `${path.slice(1)} is still a REPLACE_ME placeholder.`)
  }
}
for (const [path, href] of walkStrings(state.links, 'links')) {
  if (/^https:\/\/(www\.)?example\.com(\/|$)/.test(href)) {
    mustReplace('state.yaml', `${path} is still an example.com placeholder.`)
  } else if (href === '#') {
    warn('state.yaml', `${path} is "#", so the link goes nowhere.`)
  }
}

// ---------------------------------------------------------------------------
// fonts/fonts.yaml: checked before the tokens, which may name the fonts it lists

const stateFonts = checkFonts()

// ---------------------------------------------------------------------------
// tokens/{code}.json

const tokensFile = `tokens/${code}.json`
const tokensPath = pathInside(join(root, 'tokens'), `${code}.json`)
if (!tokensPath) {
  error('state.yaml', `code "${code}" doesn't name a file inside tokens/.`)
} else if (!existsSync(tokensPath)) {
  error(tokensFile, 'Missing. The portal reads this exact file name.')
} else {
  checkTokens(tokensFile, tokensPath)
}

// ---------------------------------------------------------------------------
// content/{language}.csv: one file per language, in the CSV format Weblate reads and writes

const contentDir = join(root, 'content')
const contentFiles = existsSync(contentDir)
  ? readdirSync(contentDir).filter((f) => f.endsWith('.csv'))
  : []
// Weblate takes the list of strings from en.csv, so other languages are checked against it.
const englishKeys = new Set()
if (!contentFiles.includes('en.csv')) {
  error('content/en.csv', 'Missing. Weblate uses it as the base file: keep it, even with no rows.')
}
for (const name of [...contentFiles].sort((a, b) => (a === 'en.csv' ? -1 : b === 'en.csv' ? 1 : a.localeCompare(b)))) {
  const file = `content/${name}`
  const lang = name.slice(0, -'.csv'.length)
  if (!(lang in LANGUAGE_NAMES)) {
    const names = Object.keys(LANGUAGE_NAMES).map((l) => `${l}.csv`).join(', ')
    error(file, `Not a language the portal supports. Name each file after its language: ${names}.`)
    continue
  }
  if (!state.supportedLanguages.includes(lang)) {
    warn(file, `state.yaml doesn't offer "${lang}", so this file is never shown.`)
  }
  checkContent(file, join(contentDir, name), lang)
}

// ---------------------------------------------------------------------------
// styles

const stylesDir = join(root, 'styles')
const expectedStyles = initialized ? `_${code}.scss` : `_${TEMPLATE_CODE}.scss`
for (const name of existsSync(stylesDir) ? readdirSync(stylesDir) : []) {
  if (name.endsWith('.scss') && name !== expectedStyles) {
    error(`styles/${name}`, `The portal only loads styles/${expectedStyles}.`)
  }
}
if (!existsSync(join(stylesDir, expectedStyles))) {
  error(`styles/${expectedStyles}`, 'Missing. The build points the portal at it; keep it, even as comments only.')
}

// ---------------------------------------------------------------------------
// images

checkImages()

// ---------------------------------------------------------------------------
// config

checkConfig()

// ---------------------------------------------------------------------------
// config/state-backend.yaml

checkStateBackend()

finish()

// ===========================================================================

function checkTokens(file, fullPath) {
  const text = readRepoFile(file, fullPath)
  if (text === null) return
  let tokens
  try {
    tokens = JSON.parse(text)
  } catch (e) {
    error(file, `Not valid JSON: ${e.message}`)
    return
  }

  for (const set of ['system', 'theme']) {
    if (typeof tokens[set] !== 'object' || tokens[set] === null) {
      error(file, `Missing the "${set}" token set.`)
      return
    }
  }
  const order = tokens.$metadata?.tokenSetOrder
  if (!Array.isArray(order) || !order.includes('system') || !order.includes('theme')) {
    error(file, '$metadata.tokenSetOrder must list "system" and "theme".')
  }

  // Every token, by name, across both sets. References use bare names: {cyan-50}.
  const values = new Map()
  for (const set of ['system', 'theme']) {
    for (const [name, token] of Object.entries(tokens[set])) {
      if (typeof token !== 'object' || token === null || !('$value' in token)) {
        error(file, `${set}.${name} has no $value.`)
        continue
      }
      values.set(name, token.$value)
    }
  }

  for (const [name, value] of values) {
    for (const ref of referencesIn(value)) {
      if (!values.has(ref) && !USWDS_BUILT_INS.has(ref)) {
        // A warning, not an error: the portal's generators may know USWDS names this list lacks.
        warn(file, `${name} refers to {${ref}}, which isn't a token in this file or a USWDS built-in. Check for a typo.`)
      }
    }
  }

  for (const role of ['theme-font-type-sans', 'theme-font-type-serif']) {
    const font = values.get(role)
    const name = typeof font === 'string' ? font.replace(/'/g, '').toLowerCase() : null
    if (name && !font.startsWith('{') && !HOSTED_FONTS.has(name) && !stateFonts.has(name)) {
      error(file, `${role} is "${font}", which the portal doesn't host. List its files in fonts/fonts.yaml.`)
    }
  }
}

function referencesIn(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return [...text.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1])
}

// Each file is Weblate's monolingual "CSV file" format: a "source,target" header, then one
// row per string with its key in source and its text in target. An empty target means the
// string isn't translated in this file, so the portal's default shows.
function checkContent(file, fullPath, lang) {
  const text = readRepoFile(file, fullPath)
  if (text === null) return
  const rows = parseCsv(text)
  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase())
  if (header.length !== 2 || header[0] !== 'source' || header[1] !== 'target') {
    error(file, 'The first row must be the header "source,target": the key, then the text.')
    return
  }

  const seen = new Map()
  rows.slice(1).forEach((row, i) => {
    const line = `row ${i + 2}`
    const key = (row[0] ?? '').trim()
    if (row.length > 2) {
      error(file, `${line} has more than two fields. Put text that contains a comma in double quotes.`)
    }
    if (!key) {
      error(file, `${line} has text but no key.`)
      return
    }
    // The portal matches keys ignoring case and repeated spaces.
    const normalized = key.toLowerCase().replace(/\s+/g, ' ')
    if (seen.has(normalized)) {
      error(file, `${line} repeats the key "${key}" from row ${seen.get(normalized)}.`)
    }
    seen.set(normalized, i + 2)

    if (lang === 'en') {
      englishKeys.add(normalized)
    } else if (!englishKeys.has(normalized)) {
      warn(file, `${line} ("${key}") isn't in content/en.csv. Weblate takes its strings from en.csv, so add it there too.`)
    }
    if (/^(EXAMPLE|EJEMPLO):/.test((row[1] ?? '').trim())) {
      mustReplace(file, `${line} ("${key}") is a template example. Change its text or delete the row.`)
    }
  })
}

// RFC 4180 CSV: quoted fields may hold commas, quotes ("") and line breaks.
function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      } else if (c === '"') {
        quoted = false
      } else {
        field += c
      }
    } else if (c === '"') {
      quoted = true
    } else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      if (row.some((f) => f.trim())) rows.push(row)
      row = []
      field = ''
    } else {
      field += c
    }
  }
  row.push(field)
  if (row.some((f) => f.trim())) rows.push(row)
  return rows
}

/** Checks fonts/fonts.yaml and its files; returns the lowercase family names it lists. */
function checkFonts() {
  const fontsDir = join(root, 'fonts')
  const file = 'fonts/fonts.yaml'
  const families = new Set()
  const listed = new Set()

  const text = readRepoFile(file, join(root, file))
  if (text === null) return families
  let fonts
  try {
    fonts = parseYaml(text) ?? {}
    // An empty `fonts:` reads as null; the portal treats it as no fonts.
    if (fonts.fonts === null) delete fonts.fonts
  } catch (e) {
    error(file, `Could not read it: ${e.message}`)
    return families
  }
  const fontsSchema = JSON.parse(readFileSync(join(root, 'schemas/fonts.schema.json'), 'utf8'))
  if (!ajv.validate(fontsSchema, fonts)) {
    for (const e of ajv.errors) error(file, `${e.instancePath || '(root)'} ${e.message}`)
    return families
  }

  for (const [family, faces] of Object.entries(fonts.fonts ?? {})) {
    families.add(family.toLowerCase())
    faces.forEach((face, i) => {
      const full = pathInside(fontsDir, face.file)
      if (!full) {
        error(file, `fonts.${family}[${i}].file names "${face.file}", which isn't inside fonts/.`)
      } else if (!existsSync(full)) {
        error(file, `fonts.${family}[${i}].file names fonts/${face.file}, which doesn't exist.`)
      } else if (readRepoFile(`fonts/${face.file}`, full) !== null) {
        listed.add(full)
      }
    })
  }

  for (const full of listFiles(fontsDir)) {
    if (full.endsWith('.woff2') && !listed.has(full)) {
      warn(relative(root, full), "Not listed in fonts/fonts.yaml, so the portal won't use it.")
    }
  }
  return families
}

function checkImages() {
  const imagesDir = join(root, 'images')
  const referenced = [
    ['assets.logo', state.assets.logo.file, state.assets.logo],
    ...(state.assets.seal ? [['assets.seal', state.assets.seal.file, state.assets.seal]] : []),
    ...Object.entries(state.assets.icons ?? {}).map(([k, f]) => [`assets.icons.${k}`, f]),
    ...Object.entries(state.assets.checker ?? {}).map(([k, f]) => [`assets.checker.${k}`, f])
  ]

  for (const [path, file, size] of referenced) {
    const full = pathInside(imagesDir, file)
    if (!full) {
      error('state.yaml', `${path} names "${file}", which isn't inside images/.`)
      continue
    }
    if (!existsSync(full)) {
      error('state.yaml', `${path} names images/${file}, which doesn't exist.`)
      continue
    }
    if (size) {
      const svg = readRepoFile(`images/${file}`, full)
      if (svg !== null) checkAspectRatio(`images/${file}`, svg, size, path)
    }
  }

  for (const full of listFiles(imagesDir)) {
    const file = relative(root, full)
    if (!file.endsWith('.svg')) {
      if (!file.endsWith('.md') && !file.endsWith('.gitkeep')) {
        error(file, 'Only SVG images are supported.')
      }
      continue
    }
    const svg = readRepoFile(file, full)
    if (svg === null) continue
    if (statSync(full).size > MAX_SVG_BYTES) {
      error(file, `Larger than ${MAX_SVG_BYTES / 1024} KB. Optimize it (for example with SVGO).`)
    }
    if (/<script[\s>]/i.test(svg)) error(file, 'Contains a <script> element.')
    if (/\son[a-z]+\s*=/i.test(svg)) error(file, 'Contains an event handler attribute (on...=).')
    if (/(?:xlink:)?href\s*=\s*["'](?:https?:)?\/\//i.test(svg)) {
      error(file, 'Refers to an external file. Embed everything the image needs.')
    }
    if (/data-template-placeholder/.test(svg)) {
      mustReplace(file, 'Is the template placeholder. Replace it with your own image.')
    }
  }
}

function checkConfig() {
  const behaviorFile = 'config/behavior.yaml'
  let behavior
  const behaviorText = readRepoFile(behaviorFile, join(root, behaviorFile))
  if (behaviorText !== null) {
    try {
      behavior = parseYaml(behaviorText)
    } catch (e) {
      error(behaviorFile, `Could not read it: ${e.message}`)
    }
  }
  if (behavior !== undefined) {
    const behaviorSchema = JSON.parse(readFileSync(join(root, 'schemas/behavior.schema.json'), 'utf8'))
    if (!ajv.validate(behaviorSchema, behavior)) {
      for (const e of ajv.errors) error(behaviorFile, `${e.instancePath || '(root)'} ${e.message}`)
    }
    for (const [path, value] of walkStrings(behavior, '')) {
      if (value.includes('REPLACE_ME')) {
        mustReplace(behaviorFile, `${path.slice(1)} is still a REPLACE_ME placeholder.`)
      }
    }
  }

  const appsettingsFile = 'config/appsettings.example.json'
  if (existsSync(join(root, appsettingsFile))) {
    ;(readRepoFile(appsettingsFile, join(root, appsettingsFile)) ?? '')
      .split(/\r?\n/)
      .forEach((line, i) => {
        if (!line.trim().startsWith('//') && line.includes('REPLACE_ME')) {
          mustReplace(appsettingsFile, `Line ${i + 1} still has a REPLACE_ME placeholder.`)
        }
      })
  }

  // Secrets belong in the deployment's secret store, never in an example file.
  for (const name of ['portal.env.example', 'checker.env.example']) {
    const file = `config/${name}`
    if (!existsSync(join(root, file))) continue
    // Split on CRLF too: a trailing \r stops `(.*)$` from matching, so the secret would pass.
    ;(readRepoFile(file, join(root, file)) ?? '')
      .split(/\r?\n/)
      .forEach((line, i) => {
        const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
        if (match && SECRET_ENV_NAME.test(match[1]) && !PUBLIC_ENV_NAMES.has(match[1]) && match[2].trim()) {
          error(file, `Line ${i + 1}: ${match[1]} looks like a secret. Leave it empty here and set it in the secret store.`)
        }
      })
  }

  if (initialized) {
    for (const full of listFiles(join(root, 'config'))) {
      if ((readRepoFile(relative(root, full), full) ?? '').includes(TEMPLATE_CODE)) {
        error(relative(root, full), `Still contains ${TEMPLATE_CODE}. Replace it with "${code}".`)
      }
    }
  }
}

/**
 * Checks the outline of the backend file and what only this repository can see: placeholders,
 * committed hostnames, and agreement with appsettings.example.json. The portal's own loader
 * checks every mapping in detail when the API starts.
 */
function checkStateBackend() {
  const file = 'config/state-backend.yaml'
  if (!existsSync(join(root, file))) {
    error(file, 'Missing. The portal API reads it to reach this state\'s backend.')
    return
  }
  const text = readRepoFile(file, join(root, file))
  if (text === null) return
  let backend
  try {
    backend = parseYaml(text)
  } catch (e) {
    error(file, `Could not read it: ${e.message}`)
    return
  }

  const backendSchema = JSON.parse(readFileSync(join(root, 'schemas/state-backend.schema.json'), 'utf8'))
  if (!ajv.validate(backendSchema, backend)) {
    for (const e of ajv.errors) {
      // The failing "then" branch is already reported by the errors inside it.
      if (e.keyword === 'if') continue
      const message =
        e.keyword === 'false schema'
          ? `isn't used with auth scheme "${backend.auth?.scheme}".`
          : e.keyword === 'oneOf' && e.instancePath === '/auth'
            ? 'must set exactly one of clientId or clientIdRef.'
            : e.message
      error(file, `${e.instancePath || '(root)'} ${message}`)
    }
    return
  }

  for (const [path, value] of walkStrings(backend, '')) {
    if (value.includes('REPLACE_ME')) {
      mustReplace(file, `${path.slice(1)} is still a REPLACE_ME placeholder.`)
    }
  }

  for (const required of ['householdLookup', 'health']) {
    if (!backend.operations?.[required]) {
      mustReplace(file, `operations.${required} is required: the portal can't work without it.`)
    }
  }

  // A hostname in the file ties it to one environment and publishes the backend's address.
  for (const [path, url] of [['baseUrl', backend.baseUrl], ['auth.tokenUrl', backend.auth?.tokenUrl]]) {
    if (url && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url)) {
      warn(file, `${path} commits a hostname. Name a setting with ${path}Ref instead, so each environment sets its own.`)
    }
  }

  // Every identifier the API may look a household up by must reach the backend's request.
  const appsettingsFile = 'config/appsettings.example.json'
  const appsettings = existsSync(join(root, appsettingsFile)) ? readRepoFile(appsettingsFile, join(root, appsettingsFile)) : null
  const idTypes = appsettings?.match(/"PreferredHouseholdIdTypes"\s*:\s*\[([^\]]*)\]/)
  const lookup = backend.operations?.householdLookup
  if (idTypes && lookup) {
    // The portal's names for each PreferredHouseholdIdType (FeatureGatedSummerEbtCaseService.ToSignalType)
    const inputs = { Email: 'email', Phone: 'phone', SnapId: 'snapId', TanfId: 'tanfId', Ssn: 'ssn' }
    const mapped = new Set([...Object.keys(lookup.request?.map ?? {}), ...Object.keys(lookup.request?.mapOptional ?? {})])
    for (const [, type] of idTypes[1].matchAll(/"([^"]+)"/g)) {
      if (inputs[type] && !mapped.has(inputs[type])) {
        mustReplace(
          file,
          `${appsettingsFile} looks households up by ${type}, but operations.householdLookup.request doesn't map "${inputs[type]}".`
        )
      }
    }
  }
}

function checkAspectRatio(file, svg, { width, height }, path) {
  const match = svg.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/)
  if (!match) {
    warn(file, 'Has no viewBox, so it may not scale cleanly.')
    return
  }
  const [vbWidth, vbHeight] = [Number(match[1]), Number(match[2])]
  const drift = Math.abs(vbWidth / vbHeight - width / height) / (vbWidth / vbHeight)
  if (drift > 0.02) {
    warn(file, `${path} is ${width}×${height}, but the viewBox is ${vbWidth}×${vbHeight}, so the image will be stretched or padded.`)
  }
}

/**
 * Resolves a path built from state.yaml values, or returns null when it would leave `base`.
 * The schema already limits those values to safe characters; this check keeps every read
 * inside the repository even if the schema or the order of checks changes.
 */
function pathInside(base, relPath) {
  const full = resolve(base, relPath)
  const rel = relative(base, full)
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? full : null
}

/**
 * Reads a file of this repository. Every read of a state's files goes through here, so a
 * path or a committed symbolic link can never lead outside the repository. Refuses anything
 * that resolves outside it or isn't a regular file, reports why, and returns null.
 */
function readRepoFile(file, fullPath) {
  let real
  try {
    real = realpathSync(fullPath)
  } catch (e) {
    error(file, `Could not read it: ${e.message}`)
    return null
  }
  const rel = relative(realRoot, real)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    error(file, 'Leads outside this repository, probably through a symbolic link. Commit the file itself.')
    return null
  }
  if (!statSync(real).isFile()) {
    error(file, 'Not a regular file.')
    return null
  }
  return readFileSync(real, 'utf8')
}

function listFiles(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    return entry.isDirectory() ? listFiles(full) : [full]
  })
}

function* walkStrings(value, path) {
  if (typeof value === 'string') {
    yield [path, value]
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) yield* walkStrings(v, `${path}.${k}`)
  }
}

function finish() {
  const annotate = process.env.GITHUB_ACTIONS === 'true'
  const print = (level, { file, message }) =>
    console.log(annotate ? `::${level} file=${file}::${message}` : `${level.toUpperCase()}  ${file}: ${message}`)

  // Read state.code here, not `initialized`: finish() can run before that's set.
  if (state?.code === TEMPLATE_CODE) {
    console.log('Uninitialized template: checking structure only. Run scripts/init.sh <state-code> first.\n')
  }
  warnings.forEach((w) => print('warning', w))
  errors.forEach((e) => print('error', e))
  console.log(`\n${errors.length} error(s), ${warnings.length} warning(s)`)
  process.exit(errors.length ? 1 : 0)
}
