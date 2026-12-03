import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { ago, followUpLabel, phoneLinks } from '../format';
import { splitNote } from '../websiteLead';
import { ConfirmButton, Empty, Icon, Loading, PageHead, useToast, usePageTitle } from '../components/ui';

const TABS = [
  ['Open', 'Open', 'No open website leads.'],
  ['Converted', 'Made into projects', 'No website lead has become a project yet.'],
  ['Closed', 'Closed', 'No closed website leads.'],
];

function dateLabel(iso) {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function WebLead({ lead, busy, onConvert, onStatus, onRemove }) {
  const info = splitNote(lead.note);
  const links = phoneLinks(lead.phone);
  const open = lead.status === 'Open';
  const facts = [info.service, info.country, info.budget && `Budget: ${info.budget}`].filter(Boolean);
  return (
    <article className={`lead-row${open ? '' : ' done'}`}>
      <div className="lead-when">
        <span>{dateLabel(lead.createdAt)}</span>
        {Date.now() - new Date(lead.createdAt).getTime() < 7 * 86400000 && <p className="tiny muted">{ago(lead.createdAt)}</p>}
      </div>
      <div className="lead-main">
        <div className="lead-title">
          <h3>{lead.clientName}</h3>
          <span className="contact-links">
            {links && (
              <>
                <a className="phone-link" href={links.tel} aria-label={`Call ${lead.clientName}`}><Icon name="phone" />{lead.phone}</a>
                <a className="wa-link" href={links.wa} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${lead.clientName}`}><Icon name="chat" />WhatsApp</a>
              </>
            )}
            {lead.email && <a className="phone-link" href={`mailto:${lead.email}`} aria-label={`Email ${lead.clientName}`}><Icon name="mail" />{lead.email}</a>}
          </span>
        </div>
        {facts.length > 0 && <p className="web-facts">{facts.map((fact) => <span key={fact} className="pill pill-dev">{fact}</span>)}</p>}
        <p className="lead-note" style={{ whiteSpace: 'pre-line' }}>{info.details || 'No details given.'}</p>
        <p className="lead-owner">
          {lead.callerName || 'Not assigned'}
          {open && ` · Contact: ${followUpLabel(lead.followUpAt).split(' · ')[0]}`}
        </p>
      </div>
      <div className="lead-actions">
        {open && (
          <ConfirmButton className="btn" confirmLabel="Yes, make a project" onConfirm={() => onConvert(lead)} disabled={busy}>
            Convert to project
          </ConfirmButton>
        )}
        {lead.status === 'Converted' && lead.projectId && (
          <Link className="btn secondary" to={`/projects/${lead.projectId}`}>Open project</Link>
        )}
        <div className="lead-links">
          {lead.status !== 'Converted' && <Link className="text-btn" to={`/website-leads/${lead.id}/edit`}>Edit</Link>}
          {open && <button type="button" className="text-btn" disabled={busy} onClick={() => onStatus(lead, 'Closed')}>Close</button>}
          {lead.status === 'Closed' && <button type="button" className="text-btn" disabled={busy} onClick={() => onStatus(lead, 'Open')}>Reopen</button>}
          <ConfirmButton confirmLabel="Yes, delete" onConfirm={() => onRemove(lead)} disabled={busy}>Delete</ConfirmButton>
        </div>
      </div>
    </article>
  );
}

export default function WebsiteLeads() {
  usePageTitle('Website leads');
  const navigate = useNavigate();
  const notify = useToast();
  const [params, setParams] = useSearchParams();
  const [leads, setLeads] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const tab = TABS.find(([key]) => key === params.get('status')) || TABS[0];
  const q = params.get('q') || '';

  function load() {
    return api('/api/leads')
      .then((data) => {
        // Newest first
        setLeads(data.leads.filter((lead) => lead.source === 'Website').sort((a, b) => b.id - a.id));
        setError('');
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    load();
    // New enquiries show up without a reload
    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, []);

  function setParam(key, value, blank) {
    const next = new URLSearchParams(params);
    if (value === blank) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  }

  async function run(task, message) {
    setBusy(true);
    try {
      await task();
      await load();
      window.dispatchEvent(new Event('gypsy-leads'));
      notify(message);
    } catch (err) {
      notify(err.message, { tone: 'error' });
    } finally {
      setBusy(false);
    }
  }

  const handlers = {
    busy,
    onRemove: (lead) => run(() => api(`/api/leads/${lead.id}`, { method: 'DELETE' }), `${lead.clientName} deleted.`),
    onStatus: (lead, status) => run(
      () => api(`/api/leads/${lead.id}`, {
        method: 'PUT',
        body: {
          clientName: lead.clientName,
          phone: lead.phone || '',
          note: lead.note,
          followUpAt: lead.followUpAt,
          status,
        },
      }),
      `${lead.clientName} ${status === 'Closed' ? 'closed' : 'reopened'}.`,
    ),
    onConvert: async (lead) => {
      setBusy(true);
      try {
        const result = await api(`/api/leads/${lead.id}/convert`, { method: 'POST', body: {} });
        window.dispatchEvent(new Event('gypsy-leads'));
        notify(`${lead.clientName} is now a project.`);
        navigate(`/projects/${result.project.id}`);
      } catch (err) {
        notify(err.message, { tone: 'error' });
        setBusy(false);
      }
    },
  };

  const term = q.trim().toLowerCase();
  const all = leads || [];
  const count = (status) => all.filter((lead) => lead.status === status).length;
  const rows = all.filter((lead) => lead.status === tab[0]
    && (!term || [lead.clientName, lead.phone, lead.email, lead.note].filter(Boolean).join(' ').toLowerCase().includes(term)));

  return (
    <div className="page">
      <PageHead title="Website leads" summary={leads ? `${count('Open')} open · ${all.length} in total` : null}>
        <Link className="btn" to="/website-leads/new"><Icon name="plus" /> Add a lead</Link>
      </PageHead>

      <div className="tabs" role="group" aria-label="Website lead lists">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" className={`tab${tab[0] === key ? ' on' : ''}`} aria-pressed={tab[0] === key} onClick={() => setParam('status', key, 'Open')}>
            {label} <span className="tab-count">{leads ? count(key) : '·'}</span>
          </button>
        ))}
      </div>

      <div className="filters">
        <label className="field slim search-field">
          <span className="sr">Search website leads</span>
          <input type="search" placeholder="Search name, phone, email, country or service" value={q} onChange={(event) => setParam('q', event.target.value, '')} />
        </label>
      </div>

      {error && <p className="banner">{error}</p>}
      {!leads && !error && <Loading label="Loading website leads…" />}
      {leads && rows.length === 0 && (
        <Empty>
          {term
            ? `No leads here match “${q}”.`
            : `${tab[2]}${tab[0] === 'Open' ? ' New enquiries from the website appear here.' : ''}`}
        </Empty>
      )}
      {rows.length > 0 && (
        <div className="lead-list">
          {rows.map((lead) => <WebLead key={lead.id} lead={lead} {...handlers} />)}
        </div>
      )}
    </div>
  );
}
