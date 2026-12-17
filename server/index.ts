import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDashboard } from './analytics';
import { isValidIsoDate, loadDataFile, type Dataset } from './data';
import type { ApiError, DashboardPayload, HealthPayload, ServicesPayload } from '../src/types';

const PORT = Number(process.env.PORT ?? 8787);
const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const distDir = path.resolve(projectRoot, 'dist');

let dataset: Dataset;
try {
  dataset = loadDataFile();
} catch (error) {
  console.error(
    `[opspulse] Failed to load dataset: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}

const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/health', (_req: Request, res: Response<HealthPayload>) => {
  res.json({
    status: 'ok',
    dataset: {
      sourceRecords: dataset.quality.sourceRecords,
      recordsUsed: dataset.quality.recordsUsed,
      unresolvedRecords: dataset.quality.unresolvedRecords,
      services: dataset.services.length,
      minDate: dataset.minDate,
      maxDate: dataset.maxDate,
    },
  });
});

app.get('/api/services', (_req: Request, res: Response<ServicesPayload>) => {
  res.json({ services: dataset.services });
});

function badRequest(res: Response<ApiError>, message: string): void {
  res.status(400).json({ error: 'bad_request', message });
}

app.get('/api/dashboard', (req: Request, res: Response<DashboardPayload | ApiError>) => {
  const rawService = req.query.service;
  const rawFrom = req.query.from;
  const rawTo = req.query.to;
  if (
    (rawService !== undefined && typeof rawService !== 'string') ||
    (rawFrom !== undefined && typeof rawFrom !== 'string') ||
    (rawTo !== undefined && typeof rawTo !== 'string')
  ) {
    badRequest(res, 'Each query parameter must have a single value.');
    return;
  }

  const serviceParam = typeof rawService === 'string' ? rawService : 'all';
  const fromParam = typeof rawFrom === 'string' ? rawFrom : undefined;
  const toParam = typeof rawTo === 'string' ? rawTo : undefined;

  if ((fromParam === undefined) !== (toParam === undefined)) {
    badRequest(res, 'Provide both "from" and "to", or neither.');
    return;
  }

  const from = fromParam ?? dataset.minDate;
  const to = toParam ?? dataset.maxDate;

  if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
    badRequest(res, '"from" and "to" must be valid dates in YYYY-MM-DD format.');
    return;
  }
  if (from > to) {
    badRequest(res, '"from" must be on or before "to".');
    return;
  }
  if (from < dataset.minDate || to > dataset.maxDate) {
    badRequest(res, `Dates must be within the available dataset range (${dataset.minDate} to ${dataset.maxDate}).`);
    return;
  }

  let service: string | null = null;
  if (serviceParam !== 'all') {
    const known = dataset.services.find((meta) => meta.id === serviceParam);
    if (!known) {
      badRequest(res, `Unknown service "${serviceParam}".`);
      return;
    }
    service = known.id;
  }

  const payload = buildDashboard(
    dataset.records,
    dataset.services,
    dataset.quality,
    dataset.unresolved,
    {
      service,
      from,
      to,
    },
  );

  res.json({ ...payload, generatedAt: new Date().toISOString() });
});

app.use('/api', (_req: Request, res: Response<ApiError>) => {
  res.status(404).json({ error: 'not_found', message: 'Unknown API endpoint.' });
});

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req: Request, res: Response) => {
    if (req.path.startsWith('/api')) {
      res.status(404).json({ error: 'not_found', message: 'Unknown API endpoint.' });
      return;
    }
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[opspulse] Unhandled error:', err);
  res.status(500).json({ error: 'internal_error', message: 'Unexpected server error.' });
});

app.listen(PORT, () => {
  console.log(`[opspulse] API listening on http://localhost:${PORT}`);
  console.log(
    `[opspulse] dataset: ${dataset.quality.recordsUsed} usable records, ` +
      `${dataset.services.length} services, ${dataset.minDate} → ${dataset.maxDate}`,
  );
});
