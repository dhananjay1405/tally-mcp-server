// Indian sensitive-identifier matchers.
//
// Ported from the "India sensitive data" patterns of PDFCraft-IN
// (https://github.com/SRathinaGiri/PDFCraft-IN, crates/redact/src/patterns.rs, Apache-2.0).
// Each matcher works on text as an array of Unicode characters (code points) and, given a start
// index, returns the length of the identifier found there or undefined. Matchers are hand-written
// rather than regexes so that boundaries, checksums and group separators behave exactly like the
// Rust original.

export type PiiPattern =
    | 'pan' | 'aadhaar' | 'gstin' | 'indian-mobile' | 'upi-id' | 'ifsc'
    | 'passport' | 'voter-id' | 'cin' | 'email' | 'credit-card' | 'ip-address';

/** All supported patterns, in precedence order (earlier wins when two matches have the same span). */
export const PII_PATTERNS: PiiPattern[] = [
    'email', 'gstin', 'cin', 'pan', 'aadhaar', 'credit-card', 'indian-mobile',
    'ifsc', 'passport', 'voter-id', 'upi-id', 'ip-address'
];

/** Token prefix used for each pattern, e.g. PAN_3. */
export const PII_TOKEN_PREFIX: Record<PiiPattern, string> = {
    'pan': 'PAN',
    'aadhaar': 'AADHAAR',
    'gstin': 'GSTIN',
    'indian-mobile': 'MOBILE',
    'upi-id': 'UPI',
    'ifsc': 'IFSC',
    'passport': 'PASSPORT',
    'voter-id': 'VOTERID',
    'cin': 'CIN',
    'email': 'EMAIL',
    'credit-card': 'CARD',
    'ip-address': 'IP'
};

type Chars = string[];
type Check = (c: string | undefined) => boolean;
type Matcher = (s: Chars, i: number) => number | undefined;

const at = (s: Chars, i: number): string | undefined => (i >= 0 && i < s.length ? s[i] : undefined);
const prev = (s: Chars, i: number) => at(s, i - 1);

const digit: Check = (c) => c !== undefined && c >= '0' && c <= '9';
const asciiAlpha: Check = (c) => c !== undefined && /^[A-Za-z]$/.test(c);
const asciiAlnum: Check = (c) => digit(c) || asciiAlpha(c);
const isZero: Check = (c) => c === '0';

/** Digits and the separators allowed between them, from `start`: [end, digit count]. */
function digitRun(s: Chars, start: number, seps: string[], maxLen: number): [number, number] {
    let i = start;
    let n = 0;
    while (i < s.length && i - start < maxLen) {
        const c = s[i];
        if (digit(c)) {
            n++;
        } else if (!(
            (seps.includes(c)
                && (digit(at(s, i + 1)) || at(s, i + 1) === '(')
                && (c !== '/' || (digit(at(s, i + 1)) && digit(prev(s, i)))))
            || ((c === '(' || c === ')') && seps.includes(c))
        )) {
            break;
        }
        i++;
    }
    // never end on a separator
    while (i > start && !digit(s[i - 1])) i--;
    return [i, n];
}

/** Whether the separated digit run goes on past `k` in direction `step` (1 or -1). */
function runContinues(s: Chars, k: number, step: 1 | -1, seps: string[]): boolean {
    let j = k;
    for (;;) {
        const c = at(s, j + step);
        if (c === undefined) return false;
        if (digit(c)) return true;
        if (!seps.includes(c)) return false;
        j += step;
    }
}

/** A fixed-width identifier at `i`, separated from adjacent identifier characters. */
function identifier(s: Chars, i: number, checks: Check[]): number | undefined {
    if (asciiAlnum(prev(s, i))) return undefined;
    for (let k = 0; k < checks.length; k++) {
        if (!checks[k](at(s, i + k))) return undefined;
    }
    return asciiAlnum(at(s, i + checks.length)) ? undefined : checks.length;
}

const A = asciiAlpha, D = digit, X = asciiAlnum;

const pan: Matcher = (s, i) => identifier(s, i, [A, A, A, A, A, D, D, D, D, A]);
const ifsc: Matcher = (s, i) => identifier(s, i, [A, A, A, A, isZero, X, X, X, X, X, X]);
const passport: Matcher = (s, i) => identifier(s, i, [A, D, D, D, D, D, D, D]);
const voterId: Matcher = (s, i) => identifier(s, i, [A, A, A, D, D, D, D, D, D, D]);

const aadhaar: Matcher = (s, i) => {
    const c = at(s, i);
    if (!(c !== undefined && c >= '2' && c <= '9') || digit(prev(s, i))) return undefined;
    const digitsAt = (from: number, n: number) => { for (let k = 0; k < n; k++) if (!digit(at(s, from + k))) return false; return true; };
    if (digitsAt(i, 12) && !digit(at(s, i + 12))) return 12;
    for (const sep of [' ', '-']) {
        if (digitsAt(i, 4) && at(s, i + 4) === sep && digitsAt(i + 5, 4) && at(s, i + 9) === sep
            && digitsAt(i + 10, 4) && !digit(at(s, i + 14))) return 14;
    }
    return undefined;
};

const gstin: Matcher = (s, i) => {
    if (asciiAlnum(prev(s, i))) return undefined;
    const a = at(s, i), b = at(s, i + 1);
    if (!digit(a) || !digit(b)) return undefined;
    const state = parseInt(a! + b!, 10);
    if (state < 1 || state > 37) return undefined;
    for (let n = 2; n < 7; n++) if (!asciiAlpha(at(s, i + n))) return undefined;
    for (let n = 7; n < 11; n++) if (!digit(at(s, i + n))) return undefined;
    if (!asciiAlpha(at(s, i + 11)) || !asciiAlnum(at(s, i + 12))) return undefined;
    if ((at(s, i + 13) ?? '').toLowerCase() !== 'z' || !asciiAlnum(at(s, i + 14))) return undefined;
    return asciiAlnum(at(s, i + 15)) ? undefined : 15;
};

const indianMobile: Matcher = (s, i) => {
    if (digit(prev(s, i))) return undefined;
    let start: number, prefix: number;
    if (at(s, i) === '+' && at(s, i + 1) === '9' && at(s, i + 2) === '1') {
        const sep = at(s, i + 3) === ' ' || at(s, i + 3) === '-' ? 1 : 0;
        start = i + 3 + sep;
        prefix = 3 + sep;
    } else if (at(s, i) === '0' && /^[6-9]$/.test(at(s, i + 1) ?? '')) {
        start = i + 1;
        prefix = 1;
    } else {
        start = i;
        prefix = 0;
    }
    if (!/^[6-9]$/.test(at(s, start) ?? '')) return undefined;
    const [end, n] = digitRun(s, start, [' ', '-'], 12);
    return n === 10 && !digit(at(s, end)) ? prefix + end - start : undefined;
};

const upiId: Matcher = (s, i) => {
    const local = (c: string | undefined) => c !== undefined && (asciiAlnum(c) || '._-'.includes(c));
    if (!local(at(s, i)) || local(prev(s, i))) return undefined;
    let p = i;
    while (local(at(s, p))) p++;
    if (p - i < 2 || at(s, p) !== '@') return undefined;
    let end = p + 1;
    while ((() => { const c = at(s, end); return c !== undefined && (asciiAlnum(c) || c === '-' || c === '.'); })()) end++;
    return end - (p + 1) >= 2 && !asciiAlnum(at(s, end)) ? end - i : undefined;
};

const cin: Matcher = (s, i) => {
    if (!'lLuU'.includes(at(s, i) ?? '#') || asciiAlnum(prev(s, i))) return undefined;
    const all = (from: number, to: number, f: Check) => { for (let n = from; n < to; n++) if (!f(at(s, i + n))) return false; return true; };
    if (!all(1, 6, digit) || !all(6, 8, asciiAlpha) || !all(8, 12, digit) || !all(12, 15, asciiAlpha) || !all(15, 21, digit)) return undefined;
    return asciiAlnum(at(s, i + 21)) ? undefined : 21;
};

/** Scripts written without spaces (Thai, CJK, Hangul ...) never join an email address. */
function spaceless(c: string): boolean {
    const u = c.codePointAt(0)!;
    return (u >= 0x0E00 && u <= 0x0EFF) || (u >= 0x1000 && u <= 0x109F) || (u >= 0x1100 && u <= 0x11FF)
        || (u >= 0x1780 && u <= 0x17FF) || (u >= 0x2E80 && u <= 0x9FFF) || (u >= 0xA960 && u <= 0xA97F)
        || (u >= 0xAC00 && u <= 0xD7FF) || (u >= 0xF900 && u <= 0xFAFF) || (u >= 0xFF00 && u <= 0xFFEF)
        || (u >= 0x20000 && u <= 0x3FFFF);
}

function addressChar(c: string | undefined): boolean {
    if (c === undefined) return false;
    return asciiAlnum(c) || (/^[\p{L}\p{N}]$/u.test(c) && !spaceless(c));
}

const email: Matcher = (s, i) => {
    const local = (c: string | undefined) => c !== undefined && (addressChar(c) || '._%+-'.includes(c));
    if (!local(s[i]) || local(prev(s, i))) return undefined;
    let j = i;
    while (j < s.length && local(s[j])) j++;
    if (at(s, j) !== '@' || !s.slice(i, j).some(addressChar)) return undefined;
    const d0 = j + 1;
    let k = d0;
    while (k < s.length && (addressChar(s[k]) || s[k] === '-' || (s[k] === '.' && addressChar(at(s, k + 1))))) k++;
    const domain = s.slice(d0, k).join('');
    const tld = domain.split('.').pop() ?? '';
    const tldChars = Array.from(tld);
    return domain.includes('.') && tldChars.length >= 2 && tldChars.every((c) => /^\p{L}$/u.test(c)) ? k - i : undefined;
};

function luhn(digits: number[]): boolean {
    let sum = 0;
    for (let k = 0; k < digits.length; k++) {
        const d = digits[digits.length - 1 - k];
        if (k % 2 === 1) {
            const x = d * 2;
            sum += x > 9 ? x - 9 : x;
        } else {
            sum += d;
        }
    }
    return sum % 10 === 0;
}

const creditCard: Matcher = (s, i) => {
    if (!digit(s[i]) || digit(prev(s, i))) return undefined;
    const seps = [' ', '-'];
    // room for the longest card (19 digits in groups, 23 characters) and a tail of up to four digits
    const [end, n] = digitRun(s, i, seps, 29);
    if (end === i || runContinues(s, end - 1, 1, seps)) return undefined;
    // the run may carry a trailing number (expiry, year, CVV): try it, then each shorter run ending
    // at a group boundary, longest first, dropping at most four digits
    let count = n;
    for (let e = end; e >= i + 1; e--) {
        if (n - count > 4) break;
        if (!digit(at(s, e - 1))) continue;
        const boundary = e === end ? !digit(at(s, end)) : (at(s, e) === ' ' || at(s, e) === '-');
        if (boundary && count >= 13 && count <= 19) {
            const ds = s.slice(i, e).filter(digit).map(Number);
            if (luhn(ds)) return e - i;
        }
        count = Math.max(0, count - 1);
    }
    return undefined;
};

function validIPv6(candidate: string): boolean {
    // structural IPv6 check equivalent to Rust's Ipv6Addr::from_str for the forms found in text
    if (!/^[0-9A-Fa-f:.]+$/.test(candidate)) return false;
    let parts = candidate;
    const lastColon = parts.lastIndexOf(':');
    const tail = parts.slice(lastColon + 1);
    if (tail.includes('.')) {
        // embedded IPv4 tail (::ffff:1.2.3.4) counts as two groups
        const oct = tail.split('.');
        if (oct.length !== 4 || !oct.every((o) => /^\d{1,3}$/.test(o) && Number(o) <= 255)) return false;
        parts = parts.slice(0, lastColon + 1) + '0:0';
    }
    const dbl = parts.split('::');
    if (dbl.length > 2) return false;
    const groups = (p: string) => (p === '' ? [] : p.split(':'));
    const head = groups(dbl[0]);
    const rest = dbl.length === 2 ? groups(dbl[1]) : [];
    const all = [...head, ...rest];
    if (!all.every((g) => /^[0-9A-Fa-f]{1,4}$/.test(g))) return false;
    return dbl.length === 2 ? all.length < 8 : all.length === 8;
}

const ipAddress: Matcher = (s, i) => {
    if (asciiAlnum(prev(s, i)) || prev(s, i) === ':') return undefined;
    let end = i;
    while ((() => { const c = at(s, end); return c !== undefined && (/^[0-9A-Fa-f]$/.test(c) || c === ':' || c === '.'); })()) end++;
    let candEnd = end;
    while (candEnd > i && s[candEnd - 1] === '.') candEnd--;
    const candidate = s.slice(i, candEnd).join('');
    const oct = candidate.split('.');
    const validV4 = oct.length === 4 && oct.every((p) => p.length > 0 && p.length <= 3 && /^\d+$/.test(p) && Number(p) <= 255);
    const validV6 = candidate.includes(':') && validIPv6(candidate);
    return candEnd > i && (validV4 || validV6) && !asciiAlnum(at(s, candEnd)) ? candEnd - i : undefined;
};

const MATCHERS: Record<PiiPattern, Matcher> = {
    'pan': pan,
    'aadhaar': aadhaar,
    'gstin': gstin,
    'indian-mobile': indianMobile,
    'upi-id': upiId,
    'ifsc': ifsc,
    'passport': passport,
    'voter-id': voterId,
    'cin': cin,
    'email': email,
    'credit-card': creditCard,
    'ip-address': ipAddress
};

export interface PiiMatch {
    pattern: PiiPattern;
    start: number; // character (code point) index
    end: number;   // exclusive
}

/** Find all matches of one pattern, scanning left to right without overlap. */
export function findPattern(pattern: PiiPattern, chars: Chars): PiiMatch[] {
    const f = MATCHERS[pattern];
    const out: PiiMatch[] = [];
    let i = 0;
    while (i < chars.length) {
        const n = f(chars, i);
        if (n !== undefined && n > 0) {
            out.push({ pattern, start: i, end: i + n });
            i += n;
        } else {
            i++;
        }
    }
    return out;
}

/**
 * Find matches of all enabled patterns in text. Overlaps are resolved greedily: the earliest
 * match wins, then the longest, then the pattern listed first in PII_PATTERNS.
 */
export function findPii(text: string, enabled: PiiPattern[] = PII_PATTERNS): PiiMatch[] {
    const chars = Array.from(text);
    const candidates: PiiMatch[] = [];
    for (const p of PII_PATTERNS) {
        if (enabled.includes(p)) candidates.push(...findPattern(p, chars));
    }
    const rank = (p: PiiPattern) => PII_PATTERNS.indexOf(p);
    candidates.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start) || rank(a.pattern) - rank(b.pattern));
    const out: PiiMatch[] = [];
    let cursor = 0;
    for (const m of candidates) {
        if (m.start >= cursor) {
            out.push(m);
            cursor = m.end;
        }
    }
    return out;
}

/** Replace every match in text with the value returned by `replacer`. */
export function replacePii(text: string, replacer: (value: string, pattern: PiiPattern) => string, enabled: PiiPattern[] = PII_PATTERNS): string {
    const matches = findPii(text, enabled);
    if (matches.length === 0) return text;
    const chars = Array.from(text);
    let out = '';
    let cursor = 0;
    for (const m of matches) {
        out += chars.slice(cursor, m.start).join('');
        out += replacer(chars.slice(m.start, m.end).join(''), m.pattern);
        cursor = m.end;
    }
    return out + chars.slice(cursor).join('');
}
