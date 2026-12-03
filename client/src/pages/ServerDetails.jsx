import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, downloadFile, uploadFile } from '../api';
import { inr } from '../format';
import { Empty, Loading, PageHead, useToast, usePageTitle } from '../components/ui';

const EMPTY = {
  serverName: '',
  serverOs: '',
  ip: '',
  serverUsername: '',
  serverPassword: '',
  serverDueDay: '',
  monthlyServerCost: '',
  clearPassword: false,
  hasPassword: false,
};

function fileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ServerDetails() {
  const { id } = useParams();
  usePageTitle(id ? 'Server details' : 'Servers');
  if (id) return <ServerForm id={id} />;
  return <ServerList />;
}

function ServerList() {
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/api/projects').then(setProjects).catch((err) => setError(err.message));
  }, []);

  return (
    <div className="page">
      <PageHead title="Server details" summary={projects ? `${projects.length} projects` : null} />
      {error && <p className="banner">{error}</p>}
      {!projects && !error && <Loading label="Loading servers…" />}
      {projects && projects.length === 0 && <Empty>No projects yet.</Empty>}
      {projects && projects.length > 0 && (
        <div className="table-wrap card">
          <table className="project-table">
            <thead>
              <tr>
                <th>Client</th>
                <th>Server</th>
                <th>IP</th>
                <th>Username</th>
                <th>Monthly</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {projects.map((project) => (
                <tr key={project.id}>
                  <td>{project.clientName}</td>
                  <td>{project.serverName || <span className="muted">—</span>}</td>
                  <td>{project.ip || <span className="muted">—</span>}</td>
                  <td>{project.serverUsername || <span className="muted">—</span>}</td>
                  <td>{project.monthlyServerCost ? inr(project.monthlyServerCost) : <span className="muted">—</span>}</td>
                  <td><Link to={`/server-details/${project.id}`}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ServerForm({ id }) {
  const notify = useToast();
  const [form, setForm] = useState(EMPTY);
  const [files, setFiles] = useState([]);
  const [clientName, setClientName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      api(`/api/projects/${id}`),
      api(`/api/projects/${id}/files`),
    ])
      .then(([project, stored]) => {
        setClientName(project.clientName || '');
        setForm({
          ...EMPTY,
          serverName: project.serverName || '',
          serverOs: project.serverOs || '',
          ip: project.ip || '',
          serverUsername: project.serverUsername || '',
          serverDueDay: project.serverDueDay ?? '',
          monthlyServerCost: project.monthlyServerCost ?? '',
          hasPassword: Boolean(project.hasPassword),
        });
        setFiles(stored || []);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [id]);

  function set(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const payload = {
      serverName: form.serverName,
      serverOs: form.serverOs,
      ip: form.ip,
      serverUsername: form.serverUsername,
      serverDueDay: form.serverDueDay,
      monthlyServerCost: form.monthlyServerCost,
      clearPassword: form.clearPassword,
    };
    if (form.serverPassword) payload.serverPassword = form.serverPassword;
    try {
      const result = await api(`/api/projects/${id}/server`, { method: 'PUT', body: payload });
      setForm((current) => ({
        ...current,
        serverPassword: '',
        clearPassword: false,
        hasPassword: result.hasPassword,
      }));
      setShowPassword(false);
      notify('Server details saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function reveal() {
    try {
      const data = await api(`/api/projects/${id}/reveal`, { method: 'POST', body: {} });
      set('serverPassword', data.serverPassword || '');
      set('clearPassword', false);
      setShowPassword(true);
    } catch (err) {
      setError(err.message);
    }
  }

  async function onFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    try {
      const saved = await uploadFile(`/api/projects/${id}/files`, file);
      setFiles((current) => [saved, ...current]);
      notify(`${saved.name} added.`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function removeFile(file) {
    setError('');
    try {
      await api(`/api/projects/${id}/files/${file.id}`, { method: 'DELETE' });
      setFiles((current) => current.filter((item) => item.id !== file.id));
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) return <Loading label="Loading server…" />;

  return (
    <form className="page narrow" onSubmit={save}>
      <PageHead
        crumbs={[{ label: 'Server details', to: '/server-details' }, { label: clientName || 'Server' }]}
        title={clientName || 'Server details'}
      >
        <Link className="btn secondary" to={`/projects/${id}`}>Project</Link>
      </PageHead>
      {error && <p className="banner">{error}</p>}

      <section className="card form-card">
        <h2>Server</h2>
        <div className="grid-2">
          <label className="field">
            <span>Server name</span>
            <input value={form.serverName} onChange={(event) => set('serverName', event.target.value)} />
          </label>
          <label className="field">
            <span>Server OS</span>
            <input list="oses" value={form.serverOs} onChange={(event) => set('serverOs', event.target.value)} />
            <datalist id="oses">
              <option value="Ubuntu" />
              <option value="Windows" />
              <option value="Local" />
            </datalist>
          </label>
          <label className="field">
            <span>IP</span>
            <input value={form.ip} onChange={(event) => set('ip', event.target.value)} />
          </label>
          <label className="field">
            <span>Username</span>
            <input value={form.serverUsername} onChange={(event) => set('serverUsername', event.target.value)} autoComplete="off" />
          </label>
          <label className="field">
            <span>Password</span>
            <div className="inline-field">
              <input
                type={showPassword ? 'text' : 'password'}
                value={form.serverPassword}
                onChange={(event) => set('serverPassword', event.target.value)}
                autoComplete="new-password"
              />
              <button type="button" className="btn secondary" onClick={() => setShowPassword((value) => !value)}>
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            {form.hasPassword && !form.serverPassword && (
              <button type="button" className="text-btn" onClick={reveal}>Reveal saved password</button>
            )}
            {form.hasPassword && (
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  set('clearPassword', !form.clearPassword);
                  set('serverPassword', '');
                }}
              >
                {form.clearPassword ? 'Keep the saved password' : 'Remove the saved password'}
              </button>
            )}
          </label>
          <label className="field">
            <span>Server due day</span>
            <input type="number" min="1" max="31" value={form.serverDueDay} onChange={(event) => set('serverDueDay', event.target.value)} />
          </label>
          <label className="field">
            <span>Monthly server cost (₹)</span>
            <input type="number" min="0" step="1" value={form.monthlyServerCost} onChange={(event) => set('monthlyServerCost', event.target.value)} />
          </label>
        </div>
      </section>

      <section className="card form-card">
        <h2>Files</h2>
        {files.length === 0 && <p className="muted">No files.</p>}
        {files.length > 0 && (
          <ul className="file-list">
            {files.map((file) => (
              <li key={file.id}>
                <button type="button" className="text-btn" onClick={() => downloadFile(`/api/projects/${id}/files/${file.id}`, file.name).catch((err) => setError(err.message))}>
                  {file.name}
                </button>
                <span className="muted tiny">{fileSize(file.size)}</span>
                <button type="button" className="text-btn" onClick={() => removeFile(file)}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        <label className="btn secondary fit file-pick">
          Add a file
          <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.csv,.doc,.docx,.xls,.xlsx,.zip,.ppk,.pem" onChange={onFile} />
        </label>
      </section>

      <div className="form-actions">
        <button className="btn" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save server details'}</button>
      </div>
    </form>
  );
}
