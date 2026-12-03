// A website lead keeps its answers as lines in one note: "Service: …", "Country: …",
// "Budget: …", then "Details: …", which may run over several lines.
const LABELS = { Service: 'service', Country: 'country', Budget: 'budget' };

export function splitNote(note) {
  const out = { service: '', country: '', budget: '', details: '' };
  const lines = String(note || '').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const found = /^(Service|Country|Budget): (.*)$/.exec(lines[i]);
    if (found && !out[LABELS[found[1]]]) {
      out[LABELS[found[1]]] = found[2].trim();
    } else {
      out.details = lines.slice(i).join('\n').replace(/^Details: /, '').trim();
      break;
    }
  }
  if (out.details === 'No details given.') out.details = '';
  return out;
}

export function joinNote({ service, country, budget, details }) {
  return [
    service.trim() && `Service: ${service.trim()}`,
    country.trim() && `Country: ${country.trim()}`,
    budget.trim() && `Budget: ${budget.trim()}`,
    details.trim() && `Details: ${details.trim()}`,
  ].filter(Boolean).join('\n') || 'No details given.';
}
