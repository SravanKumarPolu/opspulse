import { buildDashboard } from '../server/analytics.js';
import { isValidIsoDate, loadDataFile, type Dataset } from '../server/data.js';

let dataset: Dataset | null = null;

export function getDataset(): Dataset {
  if (!dataset) dataset = loadDataFile();
  return dataset;
}

export { buildDashboard, isValidIsoDate };
