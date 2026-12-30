// Spotting script names that are another way of writing a character, such as YOUNG OPPENHEIMER for OPPENHEIMER.
// Only words that describe the same person are set aside, so MRS. OPPENHEIMER or KITTY OPPENHEIMER stay their own people.
const words = (s) => new Set(s.split(' '))
const MODIFIERS = words("YOUNG YOUNGER OLD OLDER ELDERLY ADULT CHILD KID TEEN TEENAGE TEENAGED BABY LITTLE MIDDLE-AGED DR DR. DOCTOR PROF PROF. PROFESSOR PAST FUTURE DREAM GHOST VOICE")
// too general to say who is meant: YOUNG MAN is not the same person as MAN
const GENERIC = words('MAN WOMAN BOY GIRL GUY LADY PERSON KID CHILD BABY MOTHER FATHER MOM DAD DOCTOR NURSE OFFICER POLICE COP GUARD SOLDIER CLERK WAITER WAITRESS DRIVER TEACHER STUDENT REPORTER VOICE MR MR. MRS MRS. MS MS. MISS SIR THE A OTHER NEW')

// "YOUNG OPPENHEIMER" -> "OPPENHEIMER"; '' when there is nothing to set aside, or nothing useful left
export function baseName(name) {
  const all = name.split(' ')
  const kept = all.filter((w) => !MODIFIERS.has(w.replace(/['’]S$/, ''))).map((w) => w.replace(/['’]S$/, ''))
  if (kept.length === all.length || !kept.length || kept.every((w) => GENERIC.has(w))) return ''
  return kept.join(' ')
}
// could this single word stand for a longer name it begins? "ROBERT" for "ROBERT OPPENHEIMER", but not "DR." or "POLICE"
export const usableFirstName = (word) => !GENERIC.has(word) && !MODIFIERS.has(word)

// honorifics, ranks and family titles that come before a name and are never anybody's first name
const PREFIXES = words('MR MRS MS MISS MX DR DOCTOR PROF PROFESSOR SIR DAME LORD LADY REV REVEREND FR FATHER MOTHER SISTER BROTHER AUNT AUNTIE UNCLE GRANDMA GRANDPA GRANNY CAPTAIN CAPT SERGEANT SGT LIEUTENANT LT COLONEL COL GENERAL GEN MAJOR PRIVATE PVT CORPORAL CPL ADMIRAL COMMANDER OFFICER DETECTIVE DET AGENT DEPUTY SHERIFF CHIEF JUDGE SENATOR SEN GOVERNOR MAYOR PRESIDENT KING QUEEN PRINCE PRINCESS NURSE COACH PASTOR RABBI')
const isPrefix = (w) => PREFIXES.has(w.replace(/\.$/, ''))

// The shorter ways a script may refer to a card after introducing them:
// "DR. JANE" + "SMITH" -> "JANE SMITH", "JANE". A prefix is never returned on its own.
export function shortNames(first, last) {
  const all = first.split(' ')
  while (all.length && isPrefix(all[0])) all.shift()
  if (!all.length) return []
  const out = new Set()
  const prefixed = all.length < first.split(' ').length
  if (prefixed && last) out.add(`${all.join(' ')} ${last}`)
  for (const s of [all.join(' '), all[0]]) {
    const w = s.split(' ')[0]
    if (usableFirstName(w) && !ROLES.has(w) && !/[0-9#&\/]/.test(s)) out.add(s)
  }
  return [...out]
}

// words that make a two-word cue a description rather than somebody's first and last name
const ROLES = words('MAN MEN WOMAN WOMEN BOY BOYS GIRL GIRLS GUY LADY PERSON KID CHILD BABY MOTHER FATHER MOM DAD SON DAUGHTER WIFE HUSBAND BROTHER SISTER FRIEND NEIGHBOR STRANGER NURSE OFFICER POLICE COP GUARD SOLDIER SERGEANT CAPTAIN AGENT DETECTIVE CLERK WAITER WAITRESS BARTENDER DRIVER PILOT TEACHER STUDENT REPORTER ANCHOR ANNOUNCER MANAGER BOSS ASSISTANT SECRETARY RECEPTIONIST WORKER OWNER CUSTOMER PATIENT LAWYER JUDGE PRIEST SCIENTIST PHYSICIST PROFESSOR DOCTOR SENATOR PRESIDENT GENERAL COLONEL VOICE CROWD THE A AN OTHER NEW FIRST SECOND THIRD TV RADIO SECURITY')
const SUFFIXES = words('JR JR. SR SR. II III IV')
const PARTICLES = words('VAN VON DE DEL DA LA LE ST. MAC')

// "KITTY OPPENHEIMER" -> { name: 'KITTY', last: 'OPPENHEIMER', suffix: '' }. Descriptions such as YOUNG MAN or GUARD #2 stay whole.
export function splitName(full) {
  const whole = { name: full, last: '', suffix: '' }
  const all = full.split(' ')
  const suffix = all.length > 2 && SUFFIXES.has(all.at(-1)) ? all.pop() : ''
  if (all.length < 2 || /[0-9#&\/]/.test(full)) return whole
  const described = all.some((w, i) => !(i === 0 && isPrefix(w)) && (ROLES.has(w.replace(/['’]S$/, '')) || MODIFIERS.has(w)))
  if (described) return whole
  let from = all.length - 1
  while (from > 1 && PARTICLES.has(all[from - 1])) from--
  if (all.slice(0, from).every(isPrefix)) return whole // "DR. SMITH" has no first name
  return { name: all.slice(0, from).join(' '), last: all.slice(from).join(' '), suffix }
}
