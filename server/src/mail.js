import nodemailer from 'nodemailer';

// Email is optional. Without SMTP settings the desk still saves every enquiry.
export function mailReady() {
  return Boolean(process.env.SMTP_HOST && process.env.ENQUIRY_TO && (process.env.SMTP_USER || process.env.SMTP_FROM));
}

let transport;

function getTransport() {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 465);
    const user = process.env.SMTP_USER;
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      // Never send the mailbox password over an open connection.
      requireTLS: port !== 465 && Boolean(user),
      auth: user ? { user, pass: process.env.SMTP_PASS } : undefined,
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 20000,
    });
  }
  return transport;
}

export async function sendEnquiryMail(enquiry) {
  const lines = [
    'New enquiry from the website',
    '',
    `Name: ${enquiry.name}`,
    `Email: ${enquiry.email}`,
    enquiry.phone ? `Mobile: ${enquiry.phone}` : null,
    enquiry.note,
    '',
    'It is saved in Gypsy Desk under Website leads. Reply to this email to answer the client.',
  ].filter((line) => line !== null);

  await getTransport().sendMail({
    from: { name: 'Gypsy Coder website', address: process.env.SMTP_FROM || process.env.SMTP_USER },
    to: process.env.ENQUIRY_TO,
    replyTo: { name: enquiry.name, address: enquiry.email },
    subject: `New enquiry: ${enquiry.name}${enquiry.service ? `, ${enquiry.service}` : ''}`,
    text: lines.join('\n'),
  });
}
