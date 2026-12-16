import { createHash } from 'node:crypto';

const identifierPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function votingEnabled(value) {
  return value === true || value === 'true';
}

export function validateNameVote(body, definition) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('A naming ballot is required.');
  if (body.campaign !== definition.id) throw new Error('This naming campaign is not available.');
  if (typeof body.submissionId !== 'string' || !identifierPattern.test(body.submissionId)) {
    throw new Error('A valid ballot identifier is required.');
  }
  if (!body.choices || typeof body.choices !== 'object' || Array.isArray(body.choices)) {
    throw new Error('Please choose at least one name.');
  }
  const companions = new Map(definition.companions.map(companion => [companion.id, companion]));
  const choices = {};
  let selectionCount = 0;
  for (const [group, names] of Object.entries(body.choices)) {
    const companion = companions.get(group);
    if (!companion || !Array.isArray(names) || names.length > companion.names.length) {
      throw new Error('A ballot group is not valid.');
    }
    if (new Set(names).size !== names.length || names.some(name => typeof name !== 'string' || !companion.names.includes(name))) {
      throw new Error('Please select names from the current ballot.');
    }
    choices[group] = companion.names.filter(name => names.includes(name));
    selectionCount += names.length;
  }
  if (selectionCount === 0) throw new Error('Please choose at least one name.');
  const suggestion = body.suggestion === undefined ? '' : body.suggestion;
  if (typeof suggestion !== 'string' || suggestion.length > 300) {
    throw new Error('Other name suggestions must be no longer than 300 characters.');
  }
  const fields = {
    campaign: definition.id,
    submission_id: body.submissionId.toLowerCase(),
    submitted_at: new Date().toISOString(),
  };
  for (const companion of definition.companions) fields[companion.id] = (choices[companion.id] ?? []).join(', ');
  fields.suggestion = suggestion.trim();
  fields.payload_hash = createHash('sha256').update(JSON.stringify([
    definition.id,
    ...definition.companions.map(companion => choices[companion.id] ?? []),
    fields.suggestion,
  ])).digest('hex');
  return fields;
}
