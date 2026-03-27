import { resolve4, resolve6 } from 'node:dns/promises';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata.internal',
]);

/**
 * Check if an IPv4 address falls within a private/reserved range.
 */
function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => isNaN(p))) return true; // malformed → block

  const [a, b] = parts;
  return (
    a === 127 ||                            // 127.0.0.0/8
    a === 10 ||                             // 10.0.0.0/8
    (a === 172 && b >= 16 && b <= 31) ||    // 172.16.0.0/12
    (a === 192 && b === 168) ||             // 192.168.0.0/16
    (a === 169 && b === 254) ||             // 169.254.0.0/16
    a === 0                                 // 0.0.0.0/8
  );
}

/**
 * Check if an IPv6 address is private/reserved.
 */
function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  return (
    normalized === '::1' ||
    normalized.startsWith('fc') ||    // fc00::/7 (includes fd)
    normalized.startsWith('fd') ||
    normalized.startsWith('fe80')     // fe80::/10
  );
}

/**
 * Validate that a URL is safe to fetch (no SSRF).
 * Throws an error if the URL targets a private/internal address.
 */
async function validateUrl(url: string): Promise<void> {
  const parsed = new URL(url);

  // Only allow http(s)
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https protocols are allowed');
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, ''); // strip IPv6 brackets

  // Block known internal hostnames
  if (BLOCKED_HOSTNAMES.has(hostname.toLowerCase())) {
    throw new Error('Requests to internal hosts are not allowed');
  }

  // If hostname is a raw IP literal, check it directly
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
    if (isPrivateIPv4(hostname)) {
      throw new Error('Requests to private IP addresses are not allowed');
    }
    return;
  }

  if (hostname.includes(':')) {
    // IPv6 literal
    if (isPrivateIPv6(hostname)) {
      throw new Error('Requests to private IP addresses are not allowed');
    }
    return;
  }

  // Resolve DNS and check all returned IPs
  const checks: Promise<void>[] = [];

  checks.push(
    resolve4(hostname)
      .then((addresses) => {
        for (const addr of addresses) {
          if (isPrivateIPv4(addr)) {
            throw new Error('Requests to private IP addresses are not allowed');
          }
        }
      })
      .catch((err: Error) => {
        if (err.message.includes('private')) throw err;
        // ENODATA / ENOTFOUND for IPv4 is okay if IPv6 resolves
      })
  );

  checks.push(
    resolve6(hostname)
      .then((addresses) => {
        for (const addr of addresses) {
          if (isPrivateIPv6(addr)) {
            throw new Error('Requests to private IP addresses are not allowed');
          }
        }
      })
      .catch((err: Error) => {
        if (err.message.includes('private')) throw err;
        // ENODATA / ENOTFOUND for IPv6 is okay if IPv4 resolves
      })
  );

  await Promise.all(checks);
}

/**
 * A fetch wrapper that validates the target URL is not a private/internal address
 * before making the request.
 */
export async function safeFetch(
  url: string,
  options?: RequestInit
): Promise<Response> {
  await validateUrl(url);
  return fetch(url, options);
}
