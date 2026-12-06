export const audiencePrefix = 'and:v1:';
export const maxAudienceConditions = 8;

const groupSegments = new Set([
  'all', 'veteran', 'newcomer', 'feature_active', 'feature_inactive', 'iphone_week_unused',
  'postponed', 'not_presented', 'unanswered', 'disabled',
]);
const featureSegment = /^feature_week_(used|unused):(note_created|note_edited|tag_add|alarm_set|iphone_send|iphone_receive|search_open|note_duplicate|note_archive|launcher_store|outline_toggle|image_attach|web_sync|note_read|web_guide_open)$/;

export function validAudienceSegment(segment) {
  if (typeof segment !== 'string' || segment.trim() !== segment) return false;
  return groupSegments.has(segment) || featureSegment.test(segment)
    || (/^member:[1-9][0-9]{4,15}$/.test(segment) && Number.isSafeInteger(Number(segment.slice(7))));
}

export function parseAudienceConditions(segment) {
  if (typeof segment !== 'string' || !segment.startsWith(audiencePrefix) || segment.length > 512) return null;
  const terms = segment.slice(audiencePrefix.length).split(',');
  if (terms.length > maxAudienceConditions) return null;
  const conditions = [];
  for (const term of terms) {
    const key = term.slice(1);
    if ((term[0] !== '+' && term[0] !== '-') || !validAudienceSegment(key)) return null;
    conditions.push({ segment: key, exclude: term[0] === '-' });
  }
  return conditions;
}

export function serverAudienceMatch(segment, number) {
  if (segment === 'all') return true;
  if (segment === 'veteran') return number >= 10000 && number < 10050;
  if (segment === 'newcomer') return number >= 10100;
  if (segment.startsWith('member:')) return segment === `member:${number}`;
  return null;
}

export function isIndividualAudience(segment) {
  return segment.startsWith('member:') || Boolean(parseAudienceConditions(segment)
    ?.some(condition => !condition.exclude && condition.segment.startsWith('member:')));
}
