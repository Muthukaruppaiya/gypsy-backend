import cors from 'cors';
import express from 'express';
import { asyncRouter } from '../router.js';
import { query } from '../db.js';
import { mailReady, sendEnquiryMail } from '../mail.js';

// The only public address that writes to the desk. It can add an enquiry and nothing else.
const router = asyncRouter();

const sites = String(process.env.SITE_ORIGINS || '')
  .split(',')
  .map((site) => site.trim().replace(/\/$/, ''))
  .filter(Boolean);
const local = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;

function allowed(origin) {
  if (sites.includes(origin)) return true;
  return process.env.NODE_ENV !== 'production' && local.test(origin || '');
}

router.use(cors({
  origin: (origin, callback) => callback(null, allowed(origin) ? origin : false),
  methods: ['POST'],
  allowedHeaders: ['Content-Type'],
  maxAge: 600,
}));

// Limits: a few per visitor, and a ceiling for everyone so spam cannot fill the desk or the inbox.
const WINDOW = 10 * 60 * 1000;
const PER_VISITOR = 5;
const FOR_ALL = 60;
let seen = [];

function tooMany(ip) {
  const now = Date.now();
  seen = seen.filter((hit) => now - hit.at < WINDOW);
  if (seen.length >= FOR_ALL || seen.filter((hit) => hit.ip === ip).length >= PER_VISITOR) return true;
  seen.push({ ip, at: now });
  return false;
}

function line(value, max) {
  return (typeof value === 'string' ? value : '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
}

function readEnquiry(body) {
  const name = line(body.name, 120);
  if (name.length < 2) return { error: 'Please write your name.' };
  const email = line(body.email, 160);
  if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(email)) return { error: 'Please check your email address.' };
  const phone = line(body.mobile, 30);
  if (phone && !/^[+()\d\s.-]{6,30}$/.test(phone)) return { error: 'Please check your mobile number.' };

  const service = line(body.service, 80);
  const country = line(body.country, 60);
  const budget = line(body.budget, 40);
  const message = (typeof body.message === 'string' ? body.message : '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .trim();
  if (message.length > 600) return { error: 'Please keep the details under 600 characters.' };

  // Leads need a note of 1000 characters or fewer.
  const note = [
    service ? `Service: ${service}` : null,
    country ? `Country: ${country}` : null,
    budget ? `Budget: ${budget}` : null,
    message ? `Details: ${message}` : null,
  ].filter(Boolean).join('\n') || 'No details given.';

  return { value: { name, email, phone, service, note } };
}

router.post('/', (req, res, next) => {
  if (!allowed(req.headers.origin)) return res.status(403).json({ error: 'This site may not send enquiries.' });
  return next();
}, express.json({ limit: '10kb' }), async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  // People cannot see this field. Only a spam program fills it in.
  if (line(body.website, 10)) return res.status(201).json({ ok: true });

  const parsed = readEnquiry(body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  if (tooMany(req.ip)) {
    return res.status(429).json({ error: 'Too many messages just now. Please try again in 10 minutes.' });
  }

  const enquiry = parsed.value;
  // No owner, due now: every person sees it in Website leads and Follow-ups.
  const { rows } = await query(
    `INSERT INTO leads (client_name, phone, email, note, follow_up_at, source)
     VALUES ($1, $2, $3, $4, NOW(), 'Website')
     RETURNING id`,
    [enquiry.name, enquiry.phone || null, enquiry.email, enquiry.note],
  );
  res.status(201).json({ ok: true });

  // The lead is already safe, so a mail problem never reaches the client.
  if (mailReady()) {
    sendEnquiryMail(enquiry).catch((error) => {
      console.error(`Enquiry ${rows[0].id} was saved, but the email failed: ${error.message}`);
    });
  } else {
    console.warn(`Enquiry ${rows[0].id} was saved. Email is not set up in server/.env.`);
  }
});

export default router;
