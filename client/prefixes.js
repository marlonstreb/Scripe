// Titles before a character's name, such as DR. SMITH: splitting them off and matching them again.
const words = (s) => new Set(s.split(' '))
const PREFIXES = words('MR MRS MS MISS MX DR DOCTOR PROF PROFESSOR SIR DAME LORD LADY REV REVEREND FR FATHER MOTHER SISTER BROTHER AUNT AUNTIE UNCLE GRANDMA GRANDPA GRANNY CAPTAIN CAPT SERGEANT SGT LIEUTENANT LT COLONEL COL GENERAL GEN MAJOR PRIVATE PVT CORPORAL CPL ADMIRAL COMMANDER OFFICER DETECTIVE DET AGENT DEPUTY SHERIFF CHIEF JUDGE SENATOR SEN GOVERNOR MAYOR PRESIDENT KING QUEEN PRINCE PRINCESS NURSE COACH PASTOR RABBI')
// after these, a single name is a first name (AUNT MAY) rather than a surname (DR. SMITH)
const FIRST = words('SIR DAME AUNT AUNTIE UNCLE SISTER BROTHER KING QUEEN PRINCE PRINCESS GRANDMA GRANDPA GRANNY')
// what follows the title is a description, not a name
const NOT_A_NAME = words('MAN WOMAN BOY GIRL GUY LADY PERSON KID OFFICER NURSE DOCTOR GUARD SUPERIOR VOICE IN OF THE')

export function splitPrefix(full) {
  const all = full.split(' ')
  let i = 0
  while (i < all.length - 1 && PREFIXES.has(all[i].replace(/\.$/, ''))) i++
  const rest = all.slice(i)
  if (!i || /[0-9#&\/]/.test(full) || rest.some((w) => NOT_A_NAME.has(w))) return null
  const prefix = all.slice(0, i).join(' ')
  const suffix = rest.length > 2 && /^(JR|SR|II|III|IV)\.?$/.test(rest.at(-1)) ? rest.pop() : ''
  if (rest.length === 1) return FIRST.has(all[i - 1].replace(/\.$/, '')) ? { prefix, name: rest[0], last: '', suffix } : { prefix, name: '', last: rest[0], suffix }
  return { prefix, name: rest.slice(0, -1).join(' '), last: rest.at(-1), suffix }
}

const join = (...p) => p.filter(Boolean).join(' ')
const dotted = (prefix) => (prefix ? [prefix.replace(/\.$/, ''), prefix.replace(/\.$/, '') + '.'] : [])
// the name a card goes by, then every full way of writing it
export function spell(prefix, first, last, suffix) {
  const full = first ? join(first, last) : last ? join(prefix, last) : ''
  const out = [full, join(full, suffix)]
  for (const p of dotted(prefix)) out.push(join(p, first, last), join(p, first, last, suffix))
  if (prefix && !first) out.push(last) // a titled card with no first name also answers to the surname
  return out.filter(Boolean)
}
// shorter ways that two cards could share
export const titled = (prefix, first, last) => (prefix && last ? [...dotted(prefix).map((p) => join(p, last)), ...(first ? [] : [last])] : [])
