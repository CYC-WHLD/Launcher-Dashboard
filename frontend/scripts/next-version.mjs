import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const directory = path.dirname(fileURLToPath(import.meta.url))
const statePath = path.join(directory, '..', 'version.json')
const sourcePath = path.join(directory, '..', 'src', 'version.ts')
const state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
const now = new Date()
const year = String(now.getFullYear()).slice(-2)
const date = `${year}${now.getMonth() + 1}${now.getDate()}`
state.daily = state.date === date ? state.daily + 1 : 1
state.date = date
state.total += 1
fs.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`)
fs.writeFileSync(sourcePath, `export const APP_VERSION = 'v.${date}.${state.daily}.${state.total}'\n`)
console.log(`釋出版本 v.${date}.${state.daily}.${state.total}`)
