import { writeFileSync } from 'node:fs';
import { withPool } from '../db-export.mjs';

const scores = await withPool(async db => (await db.query(`
  SELECT DISTINCT ON (lower(trim(journal_name)))
    journal_name AS journal, metric_year AS year, metric_value::float8 AS value
  FROM public.journal_metrics
  WHERE metric_source = 'OpenAlex' AND metric_name = '2-year mean citedness'
    AND metric_value IS NOT NULL AND metric_year IS NOT NULL
  ORDER BY lower(trim(journal_name)), metric_year DESC, fetched_at DESC NULLS LAST
`)).rows);
writeFileSync(new URL('../src/v2/journal-citedness.json', import.meta.url), JSON.stringify(scores, null, 2) + '\n');
console.log('Exported scores for', scores.length, 'journal names');
