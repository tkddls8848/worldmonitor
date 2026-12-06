// @ts-check
//
// HTTPS to iss.moex.com for the Moscow Exchange ISS API.
//
// The ISS host presents a chain that ends at the "Russian Trusted Root CA"
// (Ministry of Digital Development), which public trust stores (Node's bundled
// list, the OS stores outside Russia) do not carry, so a plain fetch dies with
// SELF_SIGNED_CERT_IN_CHAIN. Disabling verification or switching to http would
// make the quote unauthenticated. This helper instead trusts exactly that one
// root, and only for the one MOEX host: the PEM is committed beside this file
// (scripts/shared/russian-trusted-root-ca.pem, valid until 2032-02-27) and its SHA-256
// fingerprint is checked against MOEX_ROOT_CA_SHA256 before every use. No other
// host is reachable through this function. It never alters process-wide TLS settings.

import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import https from 'node:https';

export const MOEX_HOST = 'iss.moex.com';
export const MOEX_ROOT_CA_SHA256 = 'D2:6D:2D:02:31:B7:C3:9F:92:CC:73:85:12:BA:54:10:35:19:E4:40:5D:68:B5:BD:70:3E:97:88:CA:8E:CF:31';

/** @type {string | undefined} */
let rootPem;

/** Load the committed root and refuse to use it if it is not the pinned certificate. */
export function loadMoexRootCa() {
  if (rootPem) return rootPem;
  const pem = readFileSync(new URL('./shared/russian-trusted-root-ca.pem', import.meta.url), 'utf8');
  const fingerprint = new X509Certificate(pem).fingerprint256;
  if (fingerprint !== MOEX_ROOT_CA_SHA256) throw new Error(`Unexpected MOEX root CA ${fingerprint}`);
  rootPem = pem;
  return pem;
}

/**
 * fetch()-compatible GET for iss.moex.com only.
 * @param {string | URL} input
 * @param {{ headers?: Record<string, string>, signal?: AbortSignal }} [init]
 * @returns {Promise<Response>}
 */
export function moexFetch(input, init = {}) {
  const url = new URL(String(input));
  if (url.protocol !== 'https:' || url.hostname !== MOEX_HOST) {
    return Promise.reject(new Error(`moexFetch only serves https://${MOEX_HOST}`));
  }
  return new Promise((resolve, reject) => {
    const request = https.get(url, { ca: loadMoexRootCa(), headers: init.headers, signal: init.signal }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        const status = response.statusCode ?? 0;
        // 204/205/304 must not carry a body in a Response.
        const body = [204, 205, 304].includes(status) ? null : Buffer.concat(chunks);
        resolve(new Response(body, { status, headers: /** @type {HeadersInit} */ (response.headers) }));
      });
    });
    request.on('error', reject);
  });
}
