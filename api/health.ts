import type { IncomingMessage, ServerResponse } from 'node:http';
import { getDataset } from './_data.js';

export default function handler(_req: IncomingMessage, res: ServerResponse): void {
  const dataset = getDataset();
  res.setHeader('Content-Type', 'application/json');
  res.statusCode = 200;
  res.end(JSON.stringify({
    status: 'ok',
    dataset: {
      sourceRecords: dataset.quality.sourceRecords,
      recordsUsed: dataset.quality.recordsUsed,
      unresolvedRecords: dataset.quality.unresolvedRecords,
      services: dataset.services.length,
      minDate: dataset.minDate,
      maxDate: dataset.maxDate,
    },
  }));
}
