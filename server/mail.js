// Invite emails (only sent when SMTP_URL is set).

import nodemailer from 'nodemailer'

// ---------- optional email (set SMTP_URL to enable) ----------
export const mailer = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : null
export async function sendInviteEmail(to, projectTitle, inviterName, role, link) {
  if (!mailer) return false
  try {
    await mailer.sendMail({
      from: process.env.MAIL_FROM || 'Scripe <no-reply@localhost>',
      to,
      subject: `${inviterName} invited you to "${projectTitle}"`,
      text: `${inviterName} invited you to work on "${projectTitle}" as ${role}.\n\nOpen this link and sign in (or create an account) with ${to}:\n${link}\n\nThe link works once, for 14 days.`,
    })
    return true
  } catch (e) {
    console.error('Email failed:', e.message)
    return false
  }
}
