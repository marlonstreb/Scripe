// Invite codes. The code is the only secret: it says where on ntfy.sh the host left its address, and unlocks it.
// ntfy.sh only ever sees scrambled text.
import crypto from 'node:crypto'
import { promisify } from 'node:util'

const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ' // no 0/O or 1/I/L
const scrypt = promisify(crypto.scrypt)

export const newCode = () => Array.from({ length: 8 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('')
export const showCode = (c) => `${c.slice(0, 4)}-${c.slice(4)}`
export function readCode(text) {
  const c = String(text).toUpperCase().replace(/[\s-]/g, '')
  return c.length === 8 && [...c].every((x) => LETTERS.includes(x)) ? c : ''
}
// slow on purpose, so trying codes one after another is not practical
export async function codeKeys(code) {
  const b = await scrypt(code, 'scripe invite code v1', 52, { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 })
  return { topic: 'https://ntfy.sh/scripe-c-' + b.subarray(0, 20).toString('hex'), key: b.subarray(20).toString('hex') }
}
