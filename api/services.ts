import type { IncomingMessage, ServerResponse } from 'node:http';
import { getDataset } from './_data.js';

export default function handler(_req: IncomingMessage, res: ServerResponse): void {
  res.setHeader('Content-Type', 'application/json');
  res.statusCode = 200;
  res.end(JSON.stringify({ services: getDataset().services }));
}
