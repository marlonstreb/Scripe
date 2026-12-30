// Sign-in related screens and legal pages.

// Login, sign-up, password reset and the legal pages
import { h, api, session } from './util.js'
import splashRaw from './splash.txt?raw'

const SPLASHES = splashRaw.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
// a random line from splash.txt; *stars* mean italics
function splashLine() {
  const text = SPLASHES[Math.floor(Math.random() * SPLASHES.length)] || ''
  return h('div', { class: 'auth-splash' }, ...text.split(/\*([^*]+)\*/).map((t, i) => (i % 2 ? h('em', {}, t) : t)))
}

let gsi
const loadGoogle = () => (gsi ||= new Promise((ok, fail) => {
  document.head.append(h('script', { src: 'https://accounts.google.com/gsi/client', onload: ok, onerror: () => { gsi = null; fail() } }))
}))

const TITLES = { login: 'Log in to your account', signup: 'Create your account', forgot: 'Forgot password?', reset: 'Choose a new password', terms: 'Terms of Use', privacy: 'Privacy Policy' }
const link = (href, text) => h('a', { href }, text)

export function renderAuth(hash, render) {
  const [, view = 'login', token] = hash.split('/')
  const desktop = window.scripeDesktop && location.hostname === '127.0.0.1'
  const err = h('div', { class: 'auth-msg', role: 'alert' })
  const fail = (m) => { err.classList.remove('ok'); err.textContent = m }
  const field = (type, label, autocomplete) => h('input', { type, placeholder: label, 'aria-label': label, autocomplete, required: true })
  const name = field('text', 'Display Name', 'name')
  const email = field('email', 'Email', 'email')
  const pass = field('password', view === 'login' ? 'Password' : 'Password (8+ characters)', view === 'login' ? 'current-password' : 'new-password')
  const eye = h('button', { type: 'button', class: 'auth-eye', 'aria-label': 'Show password', 'aria-pressed': 'false', onclick: () => {
    const show = pass.type === 'password'
    pass.type = show ? 'text' : 'password'
    eye.setAttribute('aria-pressed', String(show))
    eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password')
  } })
  eye.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M4 4l16 16"/></svg>'
  const passRow = h('div', { class: 'auth-pass' }, pass, eye)
  const keep = h('input', { type: 'checkbox', checked: true })
  const keepRow = h('label', { class: 'auth-keep' }, keep, 'Keep me logged in for 8 days')
  const always = h('input', { type: 'checkbox' })
  const alwaysRow = h('label', { class: 'auth-keep' }, always, 'Keep me logged in for longer')
  // only one of the two can be ticked
  keep.onchange = () => { if (keep.checked) always.checked = false }
  always.onchange = () => { if (always.checked) keep.checked = false }
  const remember = () => (always.checked ? 'always' : keep.checked)
  const signedIn = (r) => { session.save(r.token, remember()); location.hash = sessionStorage.getItem('scripe_next') || '#/'; sessionStorage.removeItem('scripe_next') }

  const form = (fields, text, path, body, done) => {
    const button = h('button', { class: 'auth-go', type: 'submit' }, text)
    return h('form', { onsubmit: async (e) => {
      e.preventDefault(); err.textContent = ''; button.disabled = true
      try { done(await api(path, 'POST', body())) } catch (x) { fail(x.message === 'Failed to fetch' ? 'Can’t reach the server. Check your connection and try again.' : x.message) }
      button.disabled = false
    } }, ...fields, err, button)
  }

  let content = []
  if (view === 'login' || view === 'signup') {
    const isLogin = view === 'login'
    const google = h('div', { class: 'auth-google' })
    // hidden until the server has a GOOGLE_CLIENT_ID
    const or = h('div', { hidden: true }, 'or')
    google.hidden = true
    content = [
      form(isLogin ? [email, passRow, keepRow, alwaysRow] : [name, email, passRow, keepRow, alwaysRow], isLogin ? 'Log in' : 'Sign up', isLogin ? '/login' : '/register',
        () => ({ name: name.value, email: email.value, password: pass.value, remember: remember() }), signedIn),
      or, google,
      h('p', {}, `By ${isLogin ? 'logging in' : 'signing up'} you agree to our `, link('#/terms', 'Terms of Use'), ' and our ', link('#/privacy', 'Privacy Policy')),
      isLogin && h('a', { class: 'auth-plain', href: '#/forgot' }, 'Forgot password? Trouble logging in?'),
      isLogin && h('a', { class: 'auth-signup', href: '#/signup' }, 'Sign up'),
    ]
    api('/auth-config').then(async ({ googleClientId }) => {
      if (!googleClientId) return
      or.hidden = google.hidden = false
      await loadGoogle()
      window.google.accounts.id.initialize({ client_id: googleClientId, callback: async ({ credential }) => {
        try { signedIn(await api('/google', 'POST', { credential, remember: remember() })) } catch (x) { fail(x.message) }
      } })
      // Google draws the button itself, which keeps it within their branding rules (400px is their maximum width)
      window.google.accounts.id.renderButton(google, { theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', width: Math.min(400, google.clientWidth || 300) })
    }).catch(() => { or.hidden = google.hidden = false; google.textContent = 'Google sign-in couldn’t load. Use your email instead.' })
  } else if (view === 'forgot') {
    content = [
      h('p', {}, desktop ? 'Enter the email of your account on this computer to choose a new password.' : 'Enter your email and we’ll send a link to set a new password. Check your spam folder if it doesn’t arrive.'),
      form([email], desktop ? 'Continue' : 'Send reset link', '/forgot', () => ({ email: email.value }), (r) => { if (r.reset) return void (location.hash = r.reset); err.classList.add('ok'); err.textContent = 'If that email has an account, a reset link is on its way. It works for 1 hour.' }),
      link('#/login', 'Back to log in'),
    ]
  } else if (view === 'reset') {
    content = [form([pass], 'Save password', '/reset', () => ({ token, password: pass.value }), () => { session.save(null); location.hash = '#/login' }), link('#/forgot', 'Get a new link')]
  } else {
    content = [h('p', {}, 'This page hasn’t been written yet.'), link('#/login', 'Back to log in')]
  }

  // desktop app only: a text link under the sign up button
  if (desktop && (view === 'login' || view === 'signup')) {
    content.push(h('button', { class: 'auth-offline', type: 'button', onclick: async () => {
      try { const r = await api('/offline', 'POST', {}); session.save(r.token, 'always'); location.hash = '#/' } catch (x) { fail(x.message) }
    } }, 'No thanks, I’ll work offline'))
  }

  const signup = view === 'signup'
  render(h('div', {}, h('div', { class: 'auth' },
    h('main', {}, h('div', { class: 'auth-logo' }, 'Scripe.'), view === 'login' || view === 'signup' ? splashLine() : '', h('h1', {}, TITLES[view] || TITLES.login), ...content.filter(Boolean)),
    h('footer', {}, signup ? 'Already have an account? ' : 'Don’t have an account? ', link(signup ? '#/login' : '#/signup', signup ? 'Log in!' : 'Sign up!')))))
}
