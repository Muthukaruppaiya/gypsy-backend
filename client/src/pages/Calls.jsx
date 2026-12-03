import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { followUpLabel, phoneLinks } from '../format';
import { Empty, Icon, Loading, PageHead, usePageTitle } from '../components/ui';

export default function Calls() {
  usePageTitle('Calls');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    api('/api/leads').then(setData).catch((err) => setError(err.message));
  }, []);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data?.leads || [])
      .filter((lead) => {
        if (!term) return true;
        return [lead.clientName, lead.phone, lead.email, lead.note, lead.callerName, lead.status]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(term);
      })
      .sort((a, b) => new Date(b.createdAt || b.followUpAt) - new Date(a.createdAt || a.followUpAt));
  }, [data, q]);

  return (
    <div className="page">
      <PageHead title="Calls" summary={data ? `${data.leads.length} logged` : null}>
        <Link className="btn" to="/leads/new"><Icon name="plus" /> Log a call</Link>
      </PageHead>

      <div className="filters">
        <label className="field slim search-field">
          <span className="sr">Search calls</span>
          <input type="search" value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search name, phone or note" />
        </label>
      </div>

      {error && <p className="banner">{error}</p>}
      {!data && !error && <Loading label="Loading calls…" />}
      {data && rows.length === 0 && <Empty>No calls.</Empty>}

      {rows.length > 0 && (
        <div className="lead-list">
          {rows.map((lead) => {
            const links = phoneLinks(lead.phone);
            return (
              <article className="lead-row" key={lead.id}>
                <div className="lead-when">
                  <span className={`pill ${lead.status === 'Converted' ? 'pill-live' : lead.status === 'Closed' ? 'pill-talk' : 'pill-dev'}`}>{lead.status}</span>
                </div>
                <div className="lead-main">
                  <div className="lead-title">
                    <h3>{lead.clientName}</h3>
                    {lead.source && <span className="pill pill-dev">{lead.source}</span>}
                    {links && (
                      <span className="contact-links">
                        <a className="phone-link" href={links.tel}><Icon name="phone" />{lead.phone}</a>
                        <a className="wa-link" href={links.wa} target="_blank" rel="noreferrer"><Icon name="chat" />WhatsApp</a>
                      </span>
                    )}
                    {!lead.phone && <span className="muted">No phone</span>}
                  </div>
                  {lead.email && <p className="tiny"><a href={`mailto:${lead.email}`}>{lead.email}</a></p>}
                  <p className="lead-note" style={{ whiteSpace: 'pre-line' }}>{lead.note}</p>
                  <p className="muted tiny">
                    {[lead.callerName, lead.followUpAt ? followUpLabel(lead.followUpAt) : ''].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <div className="lead-actions">
                  {lead.status === 'Converted' && lead.projectId
                    ? <Link className="btn secondary" to={`/projects/${lead.projectId}`}>Open project</Link>
                    : <Link className="btn secondary" to={`/leads/${lead.id}/edit`}>Open</Link>}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
