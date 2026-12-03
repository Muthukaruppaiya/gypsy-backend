import { asyncRouter } from '../router.js';
import { query } from '../db.js';
import { encrypt } from '../crypto.js';
import { isAdmin, requireAdmin, requireAuth } from '../middleware.js';
import { buildOverview, forRole, hasHostedServer, toProject } from '../domain.js';
import { validateProject } from '../validate.js';
import { safeOriginalName, storedPath, unlinkStored, upload } from '../uploads.js';
import fs from 'fs';

const router = asyncRouter();

router.use(requireAuth);

function csvCell(value) {
  if (value == null) return '';
  const text = String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

const PROJECT_FROM = `
  FROM projects p
  LEFT JOIN (
    SELECT project_id, SUM(amount) AS collected
    FROM software_payments
    GROUP BY project_id
  ) pay ON pay.project_id = p.id
`;

async function loadAll(filters = {}) {
  const params = [];
  const where = [];
  if (filters.status) {
    params.push(filters.status);
    where.push(`p.status = $${params.length}`);
  }
  if (filters.lead) {
    params.push(filters.lead);
    where.push(`p.lead_by = $${params.length}`);
  }
  if (filters.q) {
    params.push(`%${filters.q}%`);
    where.push(`(
      p.client_name ILIKE $${params.length}
      OR COALESCE(p.lead_by, '') ILIKE $${params.length}
      OR COALESCE(p.server_name, '') ILIKE $${params.length}
      OR COALESCE(p.url, '') ILIKE $${params.length}
      OR COALESCE(p.ip, '') ILIKE $${params.length}
    )`);
  }
  const sql = `
    SELECT p.*, COALESCE(pay.collected, 0) AS collected
    ${PROJECT_FROM}
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY CASE p.status
      WHEN 'Live' THEN 1
      WHEN 'Under Development' THEN 2
      ELSE 3
    END, p.client_name
  `;
  const { rows } = await query(sql, params);
  return rows;
}

async function findProject(id) {
  const { rows } = await query(
    `SELECT p.*, COALESCE(pay.collected, 0) AS collected ${PROJECT_FROM} WHERE p.id = $1`,
    [id],
  );
  return rows[0] || null;
}

router.get('/overview', async (req, res) => {
  const rows = await loadAll();
  const projects = rows.map((row) => toProject(row));
  const overview = buildOverview(projects);
  const leadCounts = await query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'Open' AND follow_up_at <= NOW())::int AS due,
       COUNT(*) FILTER (WHERE status = 'Open' AND follow_up_at > NOW())::int AS later,
       COUNT(*) FILTER (WHERE status = 'Converted')::int AS converted,
       COUNT(*) FILTER (WHERE status = 'Open' AND follow_up_at <= NOW() AND (called_by = $1 OR called_by IS NULL))::int AS mine_due
     FROM leads`,
    [req.user.id],
  );
  overview.calls = leadCounts.rows[0];
  if (!isAdmin(req)) {
    // Sales sees the pipeline and money owed, never servers or the digest.
    return res.json({
      role: 'sales',
      counts: overview.counts,
      money: overview.money,
      unpaid: overview.unpaid.map((project) => forRole(project, 'sales')),
      leads: overview.leads,
      calls: overview.calls,
      todayLabel: overview.todayLabel,
    });
  }
  overview.role = 'admin';
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const collected = await query(
    'SELECT project_id, amount FROM server_collections WHERE year = $1 AND month = $2',
    [year, month],
  );
  const got = new Map(collected.rows.map((row) => [Number(row.project_id), Number(row.amount)]));
  let expected = 0;
  let taken = 0;
  let openCount = 0;
  for (const project of projects) {
    if (!hasHostedServer(project)) continue;
    const rate = project.monthlyServerCost || 0;
    if (!rate) continue;
    expected += rate;
    if (got.has(project.id)) taken += got.get(project.id);
    else openCount += 1;
  }
  const monthLabel = now.toLocaleDateString('en-IN', { month: 'long' });
  overview.serverMonth = { year, month, label: monthLabel, expected, collected: taken, openCount };
  res.json(overview);
});

router.get('/export.csv', requireAdmin, async (req, res) => {
  const rows = await loadAll();
  const header = [
    'S.no', 'Client', 'Lead By', 'Server name', 'Server OS', 'Project status',
    'Payment(for software)', 'Balance', 'IP', 'username', 'Password', 'Server due date', 'Url', 'Notes',
  ];
  const lines = [header.join(',')];
  rows.forEach((row, index) => {
    const project = toProject(row, true);
    lines.push([
      index + 1,
      project.clientName,
      project.leadBy,
      project.serverName,
      project.serverOs,
      project.status,
      project.payment,
      project.balance,
      project.ip,
      project.serverUsername,
      project.serverPassword,
      project.serverDueDay,
      project.url,
      project.notes,
    ].map(csvCell).join(','));
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="project-details.csv"');
  res.send(`\uFEFF${lines.join('\n')}`);
});

router.get('/', async (req, res) => {
  const rows = await loadAll({
    status: req.query.status,
    lead: req.query.lead,
    q: req.query.q,
  });
  res.json(rows.map((row) => forRole(toProject(row), req.user.role)));
});

router.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid project.' });
  const row = await findProject(id);
  if (!row) return res.status(404).json({ error: 'Project not found.' });
  res.json(forRole(toProject(row), req.user.role));
});

router.post('/:id/reveal', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid project.' });
  const { rows } = await query('SELECT * FROM projects WHERE id = $1', [id]);
  if (!rows[0]) return res.status(404).json({ error: 'Project not found.' });
  const project = toProject(rows[0], true);
  res.json({ serverPassword: project.serverPassword });
});

router.post('/', async (req, res) => {
  const parsed = validateProject(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const project = parsed.value;
  if (!isAdmin(req)) {
    // Sales can open a project but not set server details.
    Object.assign(project, {
      serverName: null, serverOs: null, ip: null, serverUsername: null,
      serverPassword: undefined, serverDueDay: null, monthlyServerCost: null,
    });
  }
  const { rows } = await query(
    `INSERT INTO projects (
      client_name, lead_by, server_name, server_os, status, payment, balance,
      ip, server_username, server_password, server_due_day, url, notes,
      monthly_server_cost, created_by
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15
    ) RETURNING *`,
    [
      project.clientName,
      project.leadBy,
      project.serverName,
      project.serverOs,
      project.status,
      project.payment,
      project.balance,
      project.ip,
      project.serverUsername,
      encrypt(project.serverPassword),
      project.serverDueDay,
      project.url,
      project.notes,
      project.monthlyServerCost,
      req.user.id,
    ],
  );
  res.status(201).json(forRole(toProject(await findProject(rows[0].id)), req.user.role));
});

router.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid project.' });
  const parsed = validateProject(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const existing = await query('SELECT * FROM projects WHERE id = $1', [id]);
  if (!existing.rows[0]) return res.status(404).json({ error: 'Project not found.' });

  const project = parsed.value;
  const current = existing.rows[0];
  // Server name, login, and hosting cost are edited only on the server-details page.
  const passwordValue = current.server_password;
  Object.assign(project, {
    serverName: current.server_name,
    serverOs: current.server_os,
    ip: current.ip,
    serverUsername: current.server_username,
    serverDueDay: current.server_due_day,
    monthlyServerCost: current.monthly_server_cost,
  });

  const { rows } = await query(
    `UPDATE projects SET
      client_name = $1,
      lead_by = $2,
      server_name = $3,
      server_os = $4,
      status = $5,
      payment = $6,
      balance = $7,
      ip = $8,
      server_username = $9,
      server_password = $10,
      server_due_day = $11,
      url = $12,
      notes = $13,
      monthly_server_cost = $14,
      updated_at = NOW()
    WHERE id = $15
    RETURNING *`,
    [
      project.clientName,
      project.leadBy,
      project.serverName,
      project.serverOs,
      project.status,
      project.payment,
      project.balance,
      project.ip,
      project.serverUsername,
      passwordValue,
      project.serverDueDay,
      project.url,
      project.notes,
      project.monthlyServerCost,
      id,
    ],
  );
  res.json(forRole(toProject(await findProject(id)), req.user.role));
});

router.put('/:id/server', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid project.' });
  const existing = await query('SELECT * FROM projects WHERE id = $1', [id]);
  if (!existing.rows[0]) return res.status(404).json({ error: 'Project not found.' });
  const current = toProject(existing.rows[0], true);
  const parsed = validateProject({
    clientName: current.clientName,
    leadBy: current.leadBy,
    status: current.status,
    payment: current.payment,
    url: current.url,
    notes: current.notes,
    serverName: req.body.serverName,
    serverOs: req.body.serverOs,
    ip: req.body.ip,
    serverUsername: req.body.serverUsername,
    serverDueDay: req.body.serverDueDay,
    monthlyServerCost: req.body.monthlyServerCost,
    serverPassword: req.body.serverPassword,
    clearPassword: req.body.clearPassword,
  });
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const project = parsed.value;
  let passwordValue = existing.rows[0].server_password;
  if (project.clearPassword) passwordValue = null;
  else if (project.serverPassword) passwordValue = encrypt(project.serverPassword);
  await query(
    `UPDATE projects SET
      server_name = $1,
      server_os = $2,
      ip = $3,
      server_username = $4,
      server_password = $5,
      server_due_day = $6,
      monthly_server_cost = $7,
      updated_at = NOW()
     WHERE id = $8`,
    [
      project.serverName,
      project.serverOs,
      project.ip,
      project.serverUsername,
      passwordValue,
      project.serverDueDay,
      project.monthlyServerCost,
      id,
    ],
  );
  res.json(forRole(toProject(await findProject(id)), req.user.role));
});

function toFile(row) {
  return {
    id: Number(row.id),
    name: row.original_name,
    size: Number(row.size_bytes),
    mime: row.mime,
    createdAt: row.created_at,
  };
}

router.get('/:id/files', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid project.' });
  const { rows } = await query(
    'SELECT * FROM server_files WHERE project_id = $1 ORDER BY created_at DESC, id DESC',
    [id],
  );
  res.json(rows.map(toFile));
});

router.post('/:id/files', requireAdmin, upload.single('file'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid project.' });
  if (req.rejectedType) {
    if (req.file) await unlinkStored(req.file.filename);
    return res.status(400).json({ error: 'Upload a PDF, image, spreadsheet, document, zip, or key file (.ppk, .pem).' });
  }
  if (!req.file) return res.status(400).json({ error: 'Choose a file.' });
  const project = await query('SELECT id FROM projects WHERE id = $1', [id]);
  if (!project.rows[0]) {
    await unlinkStored(req.file.filename);
    return res.status(404).json({ error: 'Project not found.' });
  }
  const { rows } = await query(
    `INSERT INTO server_files (project_id, original_name, stored_name, mime, size_bytes, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [id, safeOriginalName(req.file.originalname), req.file.filename, req.file.mimetype || null, req.file.size, req.user.id],
  );
  res.status(201).json(toFile(rows[0]));
});

router.get('/:id/files/:fileId', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const fileId = Number(req.params.fileId);
  if (!Number.isInteger(id) || !Number.isInteger(fileId)) return res.status(400).json({ error: 'Invalid file.' });
  const { rows } = await query(
    'SELECT * FROM server_files WHERE id = $1 AND project_id = $2',
    [fileId, id],
  );
  if (!rows[0]) return res.status(404).json({ error: 'File not found.' });
  const full = storedPath(rows[0].stored_name);
  if (!full || !fs.existsSync(full)) return res.status(404).json({ error: 'File not found.' });
  res.download(full, rows[0].original_name);
});

router.delete('/:id/files/:fileId', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const fileId = Number(req.params.fileId);
  if (!Number.isInteger(id) || !Number.isInteger(fileId)) return res.status(400).json({ error: 'Invalid file.' });
  const { rows } = await query(
    'DELETE FROM server_files WHERE id = $1 AND project_id = $2 RETURNING stored_name',
    [fileId, id],
  );
  if (!rows[0]) return res.status(404).json({ error: 'File not found.' });
  await unlinkStored(rows[0].stored_name);
  res.status(204).end();
});

router.delete('/:id', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid project.' });
  const files = await query('SELECT stored_name FROM server_files WHERE project_id = $1', [id]);
  const { rowCount } = await query('DELETE FROM projects WHERE id = $1', [id]);
  if (!rowCount) return res.status(404).json({ error: 'Project not found.' });
  for (const row of files.rows) await unlinkStored(row.stored_name);
  res.status(204).end();
});

export default router;
