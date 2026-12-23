import {createHash} from 'node:crypto';

const declaration = '<?xml version="1.0" encoding="UTF-8"?>';
const roots = ['Invoice','CreditNote'].map(name =>
  '<'+name+' xmlns="urn:oasis:names:specification:ubl:schema:xsd:'+name+'-2" ');
const sha = (prefix,xml) => createHash('sha256').update(prefix).update(xml,'utf8').digest('hex');

// Construct candidates from the trusted, immutable archive. Never rewrite a
// provider file or relax content comparison by parsing and reserializing XML.
export function originalProof(xml) {
  const size = Buffer.byteLength(xml,'utf8');
  const candidates = [{form:'exact',size,sha256:sha('',xml)}];
  if (roots.some(root => xml.startsWith(root))) {
    for (const [form,prefix] of [['xml',declaration],['xml-lf',declaration+'\n']]) {
      candidates.push({form,size:size+prefix.length,sha256:sha(prefix,xml)});
    }
  }
  return candidates;
}

// Only full responses qualify. Bound the stream to the largest valid candidate.
export async function matchOriginal(response, candidates) {
  if (response.status !== 200 || !response.body || response.headers?.has('content-range')) return null;
  const max = Math.max(...candidates.map(c => c.size));
  const digest = createHash('sha256');
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > max) return null;
    digest.update(chunk);
  }
  const received = digest.digest('hex');
  return candidates.find(c => c.size === size && c.sha256 === received)?.form ?? null;
}
