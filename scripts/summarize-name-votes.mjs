import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function parseCsv(source) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const text = source.replace(/^\uFEFF/, '');
  for (let position = 0; position < text.length; position += 1) {
    const character = text[position];
    if (character === '"') {
      if (quoted && text[position + 1] === '"') {
        field += '"';
        position += 1;
      } else if (quoted || field === '') quoted = !quoted;
      else throw new Error('A CSV quote is not valid.');
    } else if (character === ',' && !quoted) {
      row.push(field);
      field = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      row.push(field);
      if (row.some(value => value !== '')) rows.push(row);
      row = [];
      field = '';
      if (character === '\r' && text[position + 1] === '\n') position += 1;
    } else field += character;
  }
  if (quoted) throw new Error('A quoted CSV field was not closed.');
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  if (rows.length === 0) throw new Error('The CSV file is empty.');
  const header = rows.shift().map(value => value.trim());
  if (new Set(header).size !== header.length) throw new Error('The CSV contains duplicate column names.');
  return rows.map(values => Object.fromEntries(header.map((name, index) => [name, values[index] ?? ''])));
}

export function summarizeVotes(records, definition) {
  const ballotIds = new Map();
  const counts = new Map(definition.companions.flatMap(companion => companion.names.map(name => [`${companion.id}:${name}`, 0])));
  const suggestions = [];
  const issues = [];
  let duplicateRows = 0;
  let invalidRows = 0;
  let uniqueBallots = 0;
  const pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  for (const [index, record] of records.entries()) {
    const identifier = String(record.submission_id ?? '').toLowerCase();
    const chosen = definition.companions.map(companion => ({
      companion,
      names: String(record[companion.id] ?? '').split(',').map(name => name.trim()).filter(Boolean),
    }));
    const valid = record.campaign === definition.id && pattern.test(identifier)
      && chosen.some(group => group.names.length > 0)
      && chosen.every(group => new Set(group.names).size === group.names.length && group.names.every(name => group.companion.names.includes(name)));
    if (!valid) {
      invalidRows += 1;
      issues.push({ row: index + 2, reason: 'Invalid campaign, identifier, or candidate names.' });
      continue;
    }
    const signature = JSON.stringify(chosen.map(group => group.companion.names.filter(name => group.names.includes(name))));
    if (ballotIds.has(identifier)) {
      duplicateRows += 1;
      if (ballotIds.get(identifier) !== signature) issues.push({ row: index + 2, reason: 'Conflicting choices for an existing ballot identifier; row excluded.' });
      continue;
    }
    ballotIds.set(identifier, signature);
    uniqueBallots += 1;
    for (const group of chosen) {
      for (const name of group.names) {
        const key = `${group.companion.id}:${name}`;
        counts.set(key, counts.get(key) + 1);
      }
    }
    if (record.suggestion?.trim()) suggestions.push([identifier, record.suggestion.trim()]);
  }
  const summary = definition.companions.flatMap(companion => companion.names
    .map(name => [companion.feature, name, counts.get(`${companion.id}:${name}`)])
    .sort((first, second) => second[2] - first[2]));
  return { uniqueBallots, duplicateRows, invalidRows, summary, suggestions, issues };
}

export function encodeCsv(rows) {
  return rows.map(row => row.map(value => {
    const text = String(value);
    const safe = /^[\s\u0000-\u001f]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  }).join(',')).join('\r\n') + '\r\n';
}

export async function readBallotFiles(inputPath) {
  const input = path.resolve(inputPath);
  const files = (await stat(input)).isDirectory()
    ? (await readdir(input, { withFileTypes: true }))
      .filter(entry => entry.isFile() && /\.(json|csv)$/i.test(entry.name))
      .sort((first, second) => first.name.localeCompare(second.name))
      .map(entry => path.join(input, entry.name))
    : [input];
  if (files.length === 0) throw new Error('No JSON ballot attachments or CSV files were found.');
  const records = [];
  for (const filename of files) {
    const contents = await readFile(filename, 'utf8');
    if (/\.json$/i.test(filename)) {
      const ballot = JSON.parse(contents);
      if (!ballot || typeof ballot !== 'object' || Array.isArray(ballot)) {
        throw new Error('A JSON attachment must contain one ballot object.');
      }
      records.push(ballot);
    } else if (/\.csv$/i.test(filename)) records.push(...parseCsv(contents));
    else throw new Error('Provide a JSON attachment, CSV file, or folder of ballot attachments.');
  }
  return records;
}

async function main() {
  if (!process.argv[2]) throw new Error('Usage: node scripts/summarize-name-votes.mjs <ballot.json|ballots-folder|votes.csv> [output-prefix]');
  const root = fileURLToPath(new URL('../', import.meta.url));
  const definition = JSON.parse(await readFile(path.join(root, 'assets/name-vote/ballot.json'), 'utf8'));
  const records = await readBallotFiles(process.argv[2]);
  const result = summarizeVotes(records, definition);
  const prefix = process.argv[3] || path.join(path.dirname(path.resolve(process.argv[2])), 'enki-name-votes');
  await writeFile(`${prefix}-summary.csv`, encodeCsv([['Feature', 'Name', 'Votes'], ...result.summary]));
  await writeFile(`${prefix}-suggestions.csv`, encodeCsv([['Ballot ID', 'Suggestion'], ...result.suggestions]));
  await writeFile(`${prefix}-report.json`, JSON.stringify({
    uniqueBallots: result.uniqueBallots, duplicateRows: result.duplicateRows,
    invalidRows: result.invalidRows, issues: result.issues,
  }, null, 2) + '\n');
  console.log(`${result.uniqueBallots} unique ballots; ${result.duplicateRows} duplicate rows excluded; ${result.invalidRows} invalid rows excluded.`);
  console.log(`Saved ${prefix}-summary.csv, ${prefix}-suggestions.csv, and ${prefix}-report.json`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
