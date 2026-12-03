import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { followUpLabel, inr, phoneLinks, STATUSES, urlLinks } from '../format';
import { Empty, Loading, PageHead, statusKey, useToast, usePageTitle } from '../components/ui';

const EMPTY = {
  clientName: '',
  leadBy: '',
  status: 'Under Discussion',
  payment: '',
  url: '',
  notes: '',
};

export default function ProjectForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY);
  const [leads, setLeads] = useState([]);
  const [call, setCall] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(Boolean(id));
  const [confirming, setConfirming] = useState(false);
  const [logged, setLogged] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [saved, setSaved] = useState(JSON.stringify(EMPTY));
  const topRef = useRef(null);
  const notify = useToast();
  const { isAdmin } = useAuth();
  usePageTitle(id ? form.clientName || `Project #${id}` : 'New project');

  const dirty = useMemo(() => JSON.stringify(form) !== saved, [form, saved]);

  useEffect(() => {
    if (!dirty) return undefined;
    function warn(event) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    api('/api/projects')
      .then((rows) => {
        const names = [...new Set(rows.map((project) => project.leadBy).filter(Boolean))];
        setLeads((current) => [...new Set([...current, ...names])].sort());
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!id) {
      setForm(EMPTY);
      setSaved(JSON.stringify(EMPTY));
      setLogged(0);
      setCall(null);
      return;
    }
    setLoading(true);
    setLoadError('');
    setConfirming(false);
    api(`/api/projects/${id}`)
      .then((project) => {
        setLogged(project.received || 0);
        const next = {
          ...EMPTY,
          clientName: project.clientName || '',
          leadBy: project.leadBy || '',
          status: project.status,
          payment: project.payment ?? '',
          url: project.url || '',
          notes: project.notes || '',
        };
        setForm(next);
        setSaved(JSON.stringify(next));
      })
      .catch((err) => setLoadError(err.message))
      .finally(() => setLoading(false));
  }, [id]);

  function set(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  const budget = form.payment === '' ? null : Number(form.payment);
  const open = budget == null || Number.isNaN(budget) ? null : Math.max(budget - logged, 0);

  useEffect(() => {
    if (!id || !isAdmin) {
      setCall(null);
      return;
    }
    api('/api/leads')
      .then((data) => {
        const linked = (data.leads || []).filter((lead) => lead.projectId === Number(id));
        setCall(linked[0] || null);
      })
      .catch(() => {});
  }, [id, isAdmin]);

  async function onSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const payload = {
      clientName: form.clientName,
      leadBy: form.leadBy,
      status: form.status,
      payment: form.payment,
      url: form.url,
      notes: form.notes,
    };
    try {
      const result = await api(id ? `/api/projects/${id}` : '/api/projects', {
        method: id ? 'PUT' : 'POST',
        body: payload,
      });
      if (id) {
        const next = { ...form };
        setForm(next);
        setSaved(JSON.stringify(next));
        setLogged(result.received || 0);
        notify(`${result.clientName} saved.`);
      } else {
        setSaved(JSON.stringify(form));
        notify(`${result.clientName} added to the book.`, isAdmin ? {
          action: { label: 'Log a payment', to: `/payments?project=${result.id}` },
          timeout: 7000,
        } : undefined);
        navigate(`/projects/${result.id}`, { replace: true });
      }
    } catch (err) {
      setError(err.message);
      topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    try {
      await api(`/api/projects/${id}`, { method: 'DELETE' });
      setSaved(JSON.stringify(form));
      notify(`${form.clientName || 'Project'} deleted.`);
      navigate('/projects');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  function goBack(event) {
    if (dirty && !window.confirm('You have unsaved changes. Leave without saving?')) {
      event.preventDefault();
    }
  }

  if (loading) return <Loading label="Loading project…" />;
  if (loadError) {
    return (
      <div className="page narrow">
        <PageHead crumbs={[{ label: 'Projects', to: '/projects' }, { label: `#${id}` }]} title="Project not found" />
        <Empty action={<Link className="btn" to="/projects">Back to projects</Link>}>
          {loadError} It may have been deleted.
        </Empty>
      </div>
    );
  }

  return (
    <form className="page" onSubmit={onSubmit} ref={topRef}>
      <PageHead
        crumbs={[{ label: 'Projects', to: '/projects', onClick: goBack }, { label: id ? `#${id}` : 'New' }]}
        title={form.clientName || (id ? 'Untitled client' : 'New project')}
        meta={id ? (
            <div className="head-meta">
              <span className={`pill pill-${statusKey(form.status)}`}>{form.status}</span>
              {urlLinks(form.url).slice(0, 1).map((link) => (
                <a key={link.label} className="tiny" href={link.href} target="_blank" rel="noreferrer">Open site ↗</a>
              ))}
            </div>
          ) : null}
      >
        {isAdmin && id && <Link className="btn secondary" to={`/server-details/${id}`}>Server details</Link>}
        <Link className="btn secondary" to="/projects" onClick={goBack}>Back</Link>
      </PageHead>
      {error && <p className="banner">{error}</p>}

      <section className="card form-card">
        <h2>Client</h2>
        <div className="grid-2">
          <label className="field">
            <span>Client <em className="req">required</em></span>
            <input value={form.clientName} onChange={(event) => set('clientName', event.target.value)} required minLength={2} autoFocus={!id} />
          </label>
          <label className="field">
            <span>Lead by</span>
            <input list="leads" value={form.leadBy} onChange={(event) => set('leadBy', event.target.value)} />
            <datalist id="leads">
              {leads.map((lead) => <option key={lead} value={lead} />)}
            </datalist>
          </label>
          <div className="field span-2">
            <span>Project status</span>
            <div className="segmented" role="radiogroup" aria-label="Project status">
              {STATUSES.map((status) => (
                <button
                  key={status}
                  type="button"
                  role="radio"
                  aria-checked={form.status === status}
                  className={`seg seg-${statusKey(status)}${form.status === status ? ' on' : ''}`}
                  onClick={() => set('status', status)}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="card form-card">
        <h2>Software budget</h2>
        <label className="field">
          <span>Total software budget (₹)</span>
          <input type="number" min="0" step="1" value={form.payment} onChange={(event) => set('payment', event.target.value)} />
        </label>
        <p className="received">
          Logged so far <strong>{inr(logged)}</strong>
          {open != null && <> · still open <strong className={open ? 'money-due' : 'money-clear'}>{open ? inr(open) : 'Clear'}</strong></>}
        </p>
        {budget != null && budget > 0 && (
          <div className="meter slim" aria-hidden="true">
            <span style={{ width: `${Math.min(100, Math.round((logged / budget) * 100))}%` }} />
          </div>
        )}
        {isAdmin && id && (
          <Link className="btn secondary fit" to={`/payments?project=${id}`} onClick={goBack}>Log a payment for this project</Link>
        )}
      </section>

      <section className="card form-card">
        <h2>Website &amp; notes</h2>
        <div className="grid-2">
          <label className="field span-2">
            <span>URL</span>
            <input value={form.url} onChange={(event) => set('url', event.target.value)} />
            {urlLinks(form.url).length > 0 && (
              <span className="link-row">
                {urlLinks(form.url).map((link) => (
                  <a key={link.label} href={link.href} target="_blank" rel="noreferrer">{link.label}</a>
                ))}
              </span>
            )}
          </label>
          <label className="field span-2">
            <span>Notes</span>
            <textarea value={form.notes} onChange={(event) => set('notes', event.target.value)} rows={4} />
          </label>
        </div>
      </section>

      {isAdmin && call && (
        <section className="card form-card">
          <div className="card-head">
            <h2>Call</h2>
            <Link to="/calls">All calls</Link>
          </div>
          <p className="call-phone">
            {phoneLinks(call.phone)
              ? <a href={phoneLinks(call.phone).tel}>{call.phone}</a>
              : 'No phone'}
          </p>
          <p className="lead-note">{call.note}</p>
          <p className="muted tiny">{[call.callerName, call.followUpAt ? followUpLabel(call.followUpAt) : ''].filter(Boolean).join(' · ')}</p>
        </section>
      )}

      <div className="form-actions sticky-actions">
        <button className="btn" type="submit" disabled={busy || (id && !dirty)}>
          {busy && !confirming ? 'Saving…' : id ? (dirty ? 'Save changes' : 'Saved') : 'Create project'}
        </button>
        {dirty && <span className="unsaved">Unsaved changes</span>}
        {id && isAdmin && (
          <span className="danger-zone">
            {confirming && (
              <>
                <span className="muted tiny">Its payments and server log entries are deleted with it.</span>
                <button type="button" className="btn secondary" onClick={() => setConfirming(false)} disabled={busy}>Keep it</button>
              </>
            )}
            <button type="button" className="btn danger" onClick={remove} disabled={busy}>
              {confirming ? (busy ? 'Deleting…' : 'Yes, delete') : 'Delete'}
            </button>
          </span>
        )}
      </div>
    </form>
  );
}
