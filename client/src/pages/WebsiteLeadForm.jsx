import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { fromLocalInput, toLocalInput } from '../leadTime';
import { joinNote, splitNote } from '../websiteLead';
import { Empty, Loading, PageHead, useToast, usePageTitle } from '../components/ui';

const COUNTRIES = [
  'India', 'United States', 'United Kingdom', 'United Arab Emirates', 'Singapore', 'Australia', 'Canada', 'Germany', 'Other',
];

const blank = () => ({
  clientName: '', phone: '', email: '', service: '', country: '', budget: '', details: '',
  followUpAt: toLocalInput(new Date()), calledBy: '', status: 'Open',
});

export default function WebsiteLeadForm() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const editing = Boolean(id);
  const back = params.get('from') === 'follow-ups' ? '/leads/due' : '/website-leads';
  const { user } = useAuth();
  const navigate = useNavigate();
  const notify = useToast();
  usePageTitle(editing ? 'Edit website lead' : 'Add a website lead');

  const [form, setForm] = useState(blank);
  const [users, setUsers] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    api('/api/leads')
      .then((data) => {
        setUsers(data.users || []);
        if (!editing) return;
        const lead = data.leads.find((item) => String(item.id) === String(id) && item.source === 'Website');
        if (!lead || lead.status === 'Converted') {
          setMissing(true);
          return;
        }
        setForm({
          clientName: lead.clientName,
          phone: lead.phone || '',
          email: lead.email || '',
          ...splitNote(lead.note),
          followUpAt: toLocalInput(new Date(lead.followUpAt)),
          calledBy: lead.calledBy ? String(lead.calledBy) : '',
          status: lead.status,
        });
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [id, editing]);

  const bind = (key) => ({
    value: form[key],
    onChange: (event) => setForm((current) => ({ ...current, [key]: event.target.value })),
  });

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const body = {
      clientName: form.clientName,
      phone: form.phone,
      email: form.email,
      note: joinNote(form),
      followUpAt: fromLocalInput(form.followUpAt),
      calledBy: form.calledBy ? Number(form.calledBy) : null,
      status: form.status,
      source: 'Website',
    };
    try {
      if (editing) await api(`/api/leads/${id}`, { method: 'PUT', body });
      else await api('/api/leads', { method: 'POST', body });
      window.dispatchEvent(new Event('gypsy-leads'));
      notify(`${form.clientName} ${editing ? 'updated' : 'added'}.`);
      navigate(back);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  if (loading) return <Loading label="Loading the lead…" />;
  if (missing) {
    return (
      <div className="page narrow">
        <PageHead crumbs={[{ label: 'Website leads', to: '/website-leads' }, { label: 'Edit' }]} title="Lead not found" />
        <Empty action={<Link className="btn" to="/website-leads">Back to website leads</Link>}>
          This lead was deleted or has already become a project.
        </Empty>
      </div>
    );
  }

  const countries = !form.country || COUNTRIES.includes(form.country) ? COUNTRIES : [form.country, ...COUNTRIES];

  return (
    <div className="page narrow">
      <PageHead
        crumbs={[{ label: 'Website leads', to: '/website-leads' }, { label: editing ? 'Edit' : 'Add' }]}
        title={editing ? 'Edit website lead' : 'Add a website lead'}
      />
      {error && <p className="banner">{error}</p>}
      <form className="card form-card" onSubmit={save}>
        <div className="grid-2">
          <label className="field span-2">
            <span>Client or company <em className="req">required</em></span>
            <input {...bind('clientName')} required minLength={2} maxLength={200} autoFocus={!editing} />
          </label>
          <label className="field">
            <span>Email</span>
            <input type="email" {...bind('email')} maxLength={200} />
          </label>
          <label className="field">
            <span>Phone</span>
            <input type="tel" inputMode="tel" {...bind('phone')} maxLength={30} />
          </label>
          <label className="field">
            <span>Country</span>
            <select {...bind('country')}>
              <option value="">Not given</option>
              {countries.map((name) => <option key={name}>{name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Budget</span>
            <input {...bind('budget')} maxLength={40} />
          </label>
          <label className="field span-2">
            <span>Service</span>
            <input {...bind('service')} maxLength={80} />
          </label>
          <label className="field span-2">
            <span>Details</span>
            <textarea {...bind('details')} maxLength={700} rows={5} />
          </label>
          <label className="field">
            <span>Handled by</span>
            <select {...bind('calledBy')}>
              <option value="">Not assigned</option>
              {users.map((person) => (
                <option key={person.id} value={person.id}>{person.name}{person.id === user?.id ? ' (you)' : ''}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Contact them on <em className="req">required</em></span>
            <input type="datetime-local" {...bind('followUpAt')} required />
          </label>
          {editing && (
            <label className="field">
              <span>Status</span>
              <select {...bind('status')}>
                <option>Open</option>
                <option>Closed</option>
              </select>
            </label>
          )}
        </div>
        <div className="form-actions">
          <button className="btn" type="submit" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Add lead'}</button>
          <Link className="btn secondary" to={back}>Cancel</Link>
        </div>
      </form>
    </div>
  );
}
