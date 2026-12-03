import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';

const uploadDir = path.resolve(process.cwd(), 'data', 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const ALLOWED = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.txt', '.csv', '.doc', '.docx', '.xls', '.xlsx', '.zip', '.ppk', '.pem']);

export const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename(req, file, cb) {
      const ext = path.extname(file.originalname || '').toLowerCase();
      cb(null, `${crypto.randomBytes(16).toString('hex')}${ALLOWED.has(ext) ? ext : ''}`);
    },
  }),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter(req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED.has(ext)) {
      req.rejectedType = true;
      cb(null, false);
      return;
    }
    cb(null, true);
  },
});

export function storedPath(name) {
  if (!/^[a-f0-9]{32}(\.[a-z0-9]{1,8})?$/.test(name || '')) return null;
  const full = path.resolve(uploadDir, name);
  if (!full.startsWith(uploadDir + path.sep)) return null;
  return full;
}

export function safeOriginalName(name) {
  const base = path.basename(String(name || 'file')).replace(/[^\w.\- ()[\]]+/g, '_').slice(0, 180);
  return base || 'file';
}

export async function unlinkStored(name) {
  const full = storedPath(name);
  if (!full) return;
  await fs.promises.unlink(full).catch(() => {});
}
