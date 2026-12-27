// src/jobs/enrich/email-regex.ts
// Shared by resolvers that scrape emails out of free text (HTML bodies, mailto:
// hrefs, gazette blobs). Not anchored — for extraction, not validation; see
// hygiene.ts's normalizeEmail/EMAIL_RE for the strict anchored validator.
//
// The lookbehind and the 64-character limit keep it linear. Without them each character of a long run
// restarts the scan: a page of 4.3 MB with embedded images stopped the whole job (26-12-2026).
export const RAW_EMAIL_RE = /(?<![a-zA-Z0-9._%+-])[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9.-]{1,253}\.[a-zA-Z]{2,}/g;
