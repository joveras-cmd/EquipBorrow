// mailer.js - sends every e-mail of the system (verification links and request notices).
// Three ways to send, chosen by which environment variables are set:
//   1. BREVO_API_KEY  -> Brevo's web API over https. Use this on free hosts (Render, ...) that BLOCK SMTP ports.
//   2. SMTP_HOST      -> normal SMTP (Gmail app password, ...). Fine on your own computer.
//   3. neither        -> development: the message is printed in the terminal instead.
const nodemailer = require('nodemailer');
require('dotenv').config();
const { fmtDateTime } = require('./helpers');

const BREVO_KEY = process.env.BREVO_API_KEY;
const BREVO_URL = process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email';

let transport = null;
if (!BREVO_KEY && process.env.SMTP_HOST) {
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_SECURE || 'true') === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
}

// MAIL_FROM may be   "CSPC Equipment Borrowing" <you@example.com>   or just   you@example.com
function parseFrom(value) {
  const v = String(value || '').trim();
  const m = /^"?([^"<]*?)"?\s*<([^>]+)>$/.exec(v);
  return m ? { name: m[1].trim() || 'CSPC Equipment Borrowing', email: m[2].trim() }
           : { name: 'CSPC Equipment Borrowing', email: v };
}

async function viaBrevo({ to, subject, text }) {
  const sender = parseFrom(process.env.MAIL_FROM || process.env.SMTP_USER);
  if (!sender.email) throw new Error('MAIL_FROM is not set (use the sender address you verified in Brevo)');
  const res = await fetch(BREVO_URL, {
    method: 'POST',
    headers: { 'api-key': BREVO_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender, to: [{ email: to }], subject, textContent: text }),
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw new Error(`Brevo API answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

// One place that really sends (or, in development, prints) a plain-text e-mail.
async function deliver(msg) {
  if (BREVO_KEY) {
    await viaBrevo(msg);
    console.log(`E-mail "${msg.subject}" sent to ${msg.to} (Brevo)`);
    return;
  }
  if (transport) {
    const info = await transport.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, ...msg });
    console.log(`E-mail "${msg.subject}" sent to ${msg.to} (accepted by the mail server: ${info.accepted.join(', ') || 'nobody'})`);
    return;
  }
  // Printing messages is ONLY acceptable on your own computer
  if (process.env.NODE_ENV === 'production') throw new Error('No e-mail service is configured (set BREVO_API_KEY and MAIL_FROM)');
  console.log(`[DEV MAIL - no e-mail service set] To: ${msg.to} | Subject: ${msg.subject}\n${msg.text}\n[END DEV MAIL]`);
}

async function sendVerificationEmail(to, name, link) {
  if (!BREVO_KEY && !transport && process.env.NODE_ENV !== 'production') {
    console.log(`[DEV MAIL - no SMTP set] Verification link for ${to}: ${link}`);
    return;
  }
  await deliver({
    to,
    subject: 'Verify your CSPC Equipment Borrowing account',
    text: `Hi ${name},\n\nOpen this link to verify your email (valid for 24 hours):\n${link}\n\n` +
          `If you did not create this account, you can ignore this email.`
  });
}

// ---- Tell a student what the property office did with their request ----
const NOTICE = {
  approved:  { word: 'approved',  line: 'Good news! Your equipment request was APPROVED.',
               next: 'Please go to the property office at your start time to pick up the equipment.' },
  declined:  { word: 'declined',  line: 'Your equipment request was DECLINED by the property office.',
               next: 'You can send a new request for another time, or ask the property office why.' },
  cancelled: { word: 'cancelled', line: 'Your equipment request was CANCELLED by the property office.',
               next: 'You can send a new request if you still need the equipment.' }
};

// d = the row from reservationModel.findDetails();  kind = 'approved' | 'declined' | 'cancelled'
async function sendReservationNotice(d, kind) {
  const n = NOTICE[kind];
  if (!n || !d || !d.email) return;
  const base = (process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, '');
  const lines = [
    `Hi ${String(d.full_name).split(' ')[0]},`, '',
    n.line, '',
    `Equipment: ${d.asset_name} (${d.asset_tag})`,
    `Quantity:  ${d.qty}`,
    `From:      ${fmtDateTime(d.start_date)}`,
    `Until:     ${fmtDateTime(d.due_date)}`
  ];
  if (d.notes) lines.push(`Your note: ${d.notes}`);
  lines.push('', n.next, '', `See all your requests: ${base}/reservations`, '', 'CSPC Equipment Borrowing');
  await deliver({ to: d.email, subject: `Your request was ${n.word}: ${d.asset_name}`, text: lines.join('\n') });
}

module.exports = { sendVerificationEmail, sendReservationNotice };