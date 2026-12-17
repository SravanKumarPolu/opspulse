import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildDashboard, getDataset, isValidIsoDate } from './_data.js';

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.setHeader('Content-Type', 'application/json');
  res.statusCode = status;
  res.end(JSON.stringify(payload));
}

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'method_not_allowed', message: 'Only GET is supported.' });
    return;
  }

  const dataset = getDataset();
  const url = new URL(req.url ?? '/', 'http://localhost');
  const repeated = (key: string) => url.searchParams.getAll(key).length > 1;
  if (repeated('service') || repeated('from') || repeated('to')) {
    sendJson(res, 400, { error: 'bad_request', message: 'Each query parameter must have a single value.' });
    return;
  }

  const serviceParam = url.searchParams.get('service') ?? 'all';
  const rawFrom = url.searchParams.get('from');
  const rawTo = url.searchParams.get('to');
  if ((rawFrom === null) !== (rawTo === null)) {
    sendJson(res, 400, { error: 'bad_request', message: 'Provide both "from" and "to", or neither.' });
    return;
  }

  const from = rawFrom ?? dataset.minDate;
  const to = rawTo ?? dataset.maxDate;
  if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
    sendJson(res, 400, { error: 'bad_request', message: '"from" and "to" must be valid dates in YYYY-MM-DD format.' });
    return;
  }
  if (from > to) {
    sendJson(res, 400, { error: 'bad_request', message: '"from" must be on or before "to".' });
    return;
  }
  if (from < dataset.minDate || to > dataset.maxDate) {
    sendJson(res, 400, {
      error: 'bad_request',
      message: `Dates must be within the available dataset range (${dataset.minDate} to ${dataset.maxDate}).`,
    });
    return;
  }

  let service: string | null = null;
  if (serviceParam !== 'all') {
    const known = dataset.services.find((meta) => meta.id === serviceParam);
    if (!known) {
      sendJson(res, 400, { error: 'bad_request', message: `Unknown service "${serviceParam}".` });
      return;
    }
    service = known.id;
  }

  const payload = buildDashboard(
    dataset.records,
    dataset.services,
    dataset.quality,
    dataset.unresolved,
    { service, from, to },
  );
  sendJson(res, 200, { ...payload, generatedAt: new Date().toISOString() });
}
