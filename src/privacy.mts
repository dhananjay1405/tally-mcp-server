// Privacy layer: pseudonymises everything except financial transaction data before it leaves
// this process for an AI model, and reverses it locally for reports saved to disk.
//
// * Party-type ledgers (debtors, creditors, banks, capital, loans ...), company names, mailing
//   names, addresses, phone numbers, emails, GSTINs and narrations are replaced by tokens such
//   as DEBTOR_3, COMPANY_1, NARRATION_12.
// * Any remaining text is scanned for Indian identifiers (PAN, Aadhaar, GSTIN, mobile, UPI, IFSC,
//   passport, voter ID, CIN, email, card, IP) using matchers ported from PDFCraft-IN.
// * Amounts, quantities, dates, voucher types/numbers, groups and accounting heads (Sales,
//   Rent, GST ledgers ...) pass through unchanged so analysis still works.
// * The token <-> value map lives only in memory for the lifetime of the server process. It is
//   never written to disk or returned to the model. Tokens in tool arguments are translated back
//   before Tally is queried, and export tools write reports with real values to local files.

import fs from 'node:fs';
import { randomInt } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { queryCollection } from './tally.mjs';
import { PII_PATTERNS, PII_TOKEN_PREFIX, PiiPattern, replacePii } from './pii-patterns.mjs';

// ---------------------------------------------------------------------------------------------
// Settings: environment variables give the defaults; an optional JSON file (PRIVACY_CONFIG) that
// only the user edits overrides them and is re-read whenever it changes, so privacy can be
// switched on/off or narrations opened up for an audit without restarting the MCP client.
// The AI model has no tool to change these settings.
// ---------------------------------------------------------------------------------------------

export type NarrationMode = 'token' | 'redact';
export type StateMode = 'token' | 'keep';

export interface PrivacySettings {
    enabled: boolean;
    /** token: whole narration becomes NARRATION_n; redact: text kept, names/identifiers inside tokenised */
    narration: NarrationMode;
    /** token: state names on ledgers / company become STATE_n; keep: shared as-is (GST place-of-supply analysis) */
    state: StateMode;
    extraGroups: string[];
    patterns: PiiPattern[];
    configFile?: string;
    configError?: string;
}

const csv = (s: string | undefined) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);

function envSettings(): PrivacySettings {
    const wanted = csv(process.env.PRIVACY_PATTERNS).map((x) => x.toLowerCase());
    return {
        enabled: process.env.PRIVACY_MODE !== '0',
        narration: process.env.PRIVACY_NARRATION === 'redact' ? 'redact' : 'token',
        state: process.env.PRIVACY_STATE === 'keep' ? 'keep' : 'token',
        extraGroups: csv(process.env.PRIVACY_EXTRA_GROUPS),
        patterns: wanted.length ? PII_PATTERNS.filter((p) => wanted.includes(p)) : PII_PATTERNS,
        configFile: process.env.PRIVACY_CONFIG || undefined
    };
}

let cachedSettings: PrivacySettings = envSettings();
let cachedStamp = '';

/** Current settings, re-reading the config file if it has changed. */
export function getSettings(): PrivacySettings {
    const file = process.env.PRIVACY_CONFIG;
    if (!file) return cachedSettings;
    let stamp = 'missing';
    try {
        const st = fs.statSync(file);
        stamp = `${st.mtimeMs}:${st.size}`;
    } catch { /* file absent: env defaults */ }
    if (stamp === cachedStamp) return cachedSettings;
    cachedStamp = stamp;
    const s = envSettings();
    if (stamp !== 'missing') {
        try {
            const j = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
            if (typeof j.privacyMode === 'boolean') s.enabled = j.privacyMode;
            if (j.narration === 'token' || j.narration === 'redact') s.narration = j.narration;
            if (j.state === 'token' || j.state === 'keep') s.state = j.state;
            if (Array.isArray(j.extraGroups)) s.extraGroups = j.extraGroups.map(String);
            if (Array.isArray(j.patterns)) s.patterns = PII_PATTERNS.filter((p) => j.patterns.map((x: any) => String(x).toLowerCase()).includes(p));
        } catch (err: any) {
            // unreadable file: keep privacy ON (fail closed) and report it in privacy-status
            s.enabled = true;
            s.configError = `could not read ${file}: ${err?.message ?? err}`;
        }
    }
    cachedSettings = s;
    return s;
}

export const isPrivacyEnabled = () => getSettings().enabled;

/** Primary groups whose ledgers identify people or accounts, with the token prefix used for them. */
const DEFAULT_SENSITIVE_GROUPS: [string, string][] = [
    ['Sundry Debtors', 'DEBTOR'],
    ['Sundry Creditors', 'CREDITOR'],
    ['Bank Accounts', 'BANK'],
    ['Bank OD A/c', 'BANK'],
    ['Bank OCC A/c', 'BANK'],
    ['Capital Account', 'CAPITAL'],
    ['Loans (Liability)', 'LOAN'],
    ['Secured Loans', 'LOAN'],
    ['Unsecured Loans', 'LOAN'],
    ['Loans & Advances (Asset)', 'ADVANCE'],
    ['Deposits (Asset)', 'DEPOSIT'],
    ['Branch / Divisions', 'BRANCH']
];

function configuredGroups(extraGroups: string[]): Map<string, string> {
    const map = new Map<string, string>(DEFAULT_SENSITIVE_GROUPS.map(([g, p]) => [g.toLowerCase(), p]));
    // extra group names (any level) whose ledgers are also tokenised
    for (const g of extraGroups) map.set(g.trim().toLowerCase(), 'LEDGER');
    return map;
}

/** Narration column policy for the current settings. */
const narrationPolicy = (): ColumnPolicy => (getSettings().narration === 'redact' ? SCAN : tokenPolicy('NARRATION'));

/** Names Tally reports synthesise that are not personal data. */
const SYNTHETIC_NAMES = new Set(['opening stock', 'closing stock', 'profit & loss a/c', 'opening balance', 'closing balance', 'total']);

const DIRECTORY_TTL_MS = 5 * 60 * 1000;
const SYSTEM_KEYS = new Set(['tableID', 'guid']);
const SYSTEM_ID_RE = /^t_[0-9a-f]{32}$/;
const TOKEN_RE = /\b([A-Z][A-Z0-9]*)_(\d+)\b/g;

export type ColumnPolicy =
    | { kind: 'keep' }
    | { kind: 'scan' }
    | { kind: 'ledger' }
    | { kind: 'token'; prefix: string };

const KEEP: ColumnPolicy = { kind: 'keep' };
const SCAN: ColumnPolicy = { kind: 'scan' };
const LEDGER: ColumnPolicy = { kind: 'ledger' };
const tokenPolicy = (prefix: string): ColumnPolicy => ({ kind: 'token', prefix });

/** Policy for the fixed columns produced by the report tools. */
const REPORT_COLUMN_POLICY = new Map<string, ColumnPolicy>([
    ['ledger_name', LEDGER],
    ['party_name', LEDGER],
    ['party_ledger', LEDGER],
    ['alternate_ledger', LEDGER],
    ['guid', KEEP]
]);

/** Policy for a field requested through query-collection. */
export function collectionFieldPolicy(collection: string, field: string): ColumnPolicy {
    const c = collection.toLowerCase();
    const f = field.toLowerCase();
    if (c === 'company' && f === 'name') return tokenPolicy('COMPANY');
    if (c === 'ledger' && f === 'name') return LEDGER;
    if (c === 'bill' && f === 'parent') return LEDGER;
    if (c === 'voucher' && f === 'partyledgername') return LEDGER;
    if (f === 'guid') return KEEP;
    if (f === 'mailingname') return tokenPolicy('MAILNAME');
    if (f.includes('address')) return tokenPolicy('ADDRESS');
    if (f === 'pincode') return tokenPolicy('PINCODE');
    if (f.includes('email')) return tokenPolicy('EMAIL');
    if (f.includes('phone') || f.includes('mobile')) return tokenPolicy('PHONE');
    if (f === 'gstn' || f.includes('gstin')) return tokenPolicy('GSTIN');
    // free text about the party: same treatment as a narration
    if (f.includes('narration') || (c === 'ledger' && f === 'description')) return narrationPolicy();
    if (f.includes('statename') || f === 'placeofsupply') return getSettings().state === 'keep' ? KEEP : tokenPolicy('STATE');
    return SCAN;
}

interface Directory {
    loadedAt: number;
    /** lower-case ledger name -> token prefix (sensitive) or null (accounting head, keep) */
    ledgers: Map<string, string | null>;
}

interface NetName { raw: string; prefix: string }

class Vault {
    private rawToToken = new Map<string, string>();
    private tokenToRaw = new Map<string, string>();
    /** token numbers already used per prefix (numbers are random, so they reveal no ordering) */
    private used = new Map<string, Set<number>>();
    private directories = new Map<string, Directory>();
    private netNames = new Map<string, NetName>();
    private netRegex: RegExp | null = null;
    private netDirty = true;
    private companiesLoadedAt = 0;
    private groupsKey = '';
    private groupsMap = configuredGroups([]);
    readonly context = new AsyncLocalStorage<{ company?: string }>();

    /** Sensitive groups for the current settings; a change of extra groups rebuilds the ledger map. */
    private get groups(): Map<string, string> {
        const extra = getSettings().extraGroups;
        const key = extra.map((g) => g.toLowerCase()).sort().join('|');
        if (key !== this.groupsKey) {
            this.groupsKey = key;
            this.groupsMap = configuredGroups(extra);
            this.directories.clear();
        }
        return this.groupsMap;
    }

    token(prefix: string, raw: string): string {
        const existing = this.rawToToken.get(raw);
        if (existing) return existing;
        // random number per session: DEBTOR_4821 says nothing about alphabetical or ledger order
        let used = this.used.get(prefix);
        if (!used) this.used.set(prefix, (used = new Set()));
        let ceiling = 10000;
        while (used.size >= (ceiling - 100) / 2) ceiling *= 10; // keep the space at most half full
        let n: number;
        do { n = randomInt(100, ceiling); } while (used.has(n));
        used.add(n);
        const t = `${prefix}_${n}`;
        this.rawToToken.set(raw, t);
        this.tokenToRaw.set(t, raw);
        return t;
    }

    private addNetName(raw: string, prefix: string) {
        const key = raw.trim().toLowerCase();
        if (key.length < 4 || SYNTHETIC_NAMES.has(key) || this.netNames.has(key)) return;
        // keep the exact stored value (Tally names may end in a line break) so it reveals correctly
        this.netNames.set(key, { raw, prefix });
        this.netDirty = true;
    }

    /** Replace known sensitive names that appear inside free text. */
    private netReplace(text: string): string {
        if (this.netNames.size === 0) return text;
        if (this.netDirty || !this.netRegex) {
            const alternatives = [...this.netNames.keys()]
                .sort((a, b) => b.length - a.length)
                .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
            this.netRegex = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
            this.netDirty = false;
        }
        return text.replace(this.netRegex, (m) => {
            const n = this.netNames.get(m.toLowerCase());
            return n ? this.token(n.prefix, n.raw) : m;
        });
    }

    /** Pattern-scan free text for identifiers and known names. */
    scanText(text: string): string {
        if (!text) return text;
        const named = this.netReplace(text);
        return replacePii(named, (value, pattern) => this.token(PII_TOKEN_PREFIX[pattern], value), getSettings().patterns);
    }

    private async loadCompanies() {
        if (Date.now() - this.companiesLoadedAt < DIRECTORY_TTL_MS) return;
        try {
            const companies = await queryCollection('Company', ['Name'], new Map<string, string>());
            for (const c of companies) if (c.Name) this.addNetName(String(c.Name), 'COMPANY');
            this.companiesLoadedAt = Date.now();
        } catch {
            // Tally unreachable: the tool call itself will report the error
        }
    }

    /** Ledger -> sensitivity map for a company, built from the group hierarchy. */
    async directory(company?: string): Promise<Directory | undefined> {
        await this.loadCompanies();
        const groups = this.groups; // may invalidate cached directories when settings change
        const key = (company ?? '').toLowerCase();
        const cached = this.directories.get(key);
        if (cached && Date.now() - cached.loadedAt < DIRECTORY_TTL_MS) return cached;
        try {
            const tallyGroups = await queryCollection('Group', ['Name', 'Parent'], new Map<string, string>(), company);
            const ledgers = await queryCollection('Ledger', ['Name', 'Parent'], new Map<string, string>(), company);
            const parentOf = new Map<string, string>(tallyGroups.map((g) => [String(g.Name ?? '').trim().toLowerCase(), String(g.Parent ?? '').trim().toLowerCase()]));
            const prefixForGroup = (group: string): string | null => {
                let g = group.trim().toLowerCase();
                for (let depth = 0; g && depth < 64; depth++) {
                    const p = groups.get(g);
                    if (p) return p;
                    g = parentOf.get(g) ?? '';
                }
                return null;
            };
            const dir: Directory = { loadedAt: Date.now(), ledgers: new Map() };
            for (const l of ledgers) {
                const name = String(l.Name ?? '');
                if (!name) continue;
                const prefix = prefixForGroup(String(l.Parent ?? ''));
                dir.ledgers.set(name.trim().toLowerCase(), prefix);
                if (prefix) this.addNetName(name, prefix);
            }
            this.directories.set(key, dir);
            return dir;
        } catch {
            return cached; // stale or undefined: unknown ledgers are then tokenised (fail closed)
        }
    }

    /** Tokenise a ledger / party name unless it is a known accounting head. */
    ledgerValue(value: any, dir: Directory | undefined): any {
        if (typeof value !== 'string' || !value.trim()) return value;
        const lower = value.trim().toLowerCase();
        if (SYNTHETIC_NAMES.has(lower)) return value;
        if (dir && dir.ledgers.has(lower)) {
            const prefix = dir.ledgers.get(lower);
            return prefix ? this.token(prefix, value) : value;
        }
        // not a ledger we know of (e.g. a party name typed on a voucher): fail closed
        this.addNetName(value, 'PARTY');
        return this.token('PARTY', value);
    }

    applyPolicy(policy: ColumnPolicy, value: any, dir: Directory | undefined): any {
        if (typeof value !== 'string' || value === '') return value;
        switch (policy.kind) {
            case 'keep': return value;
            case 'scan': return this.scanText(value);
            case 'ledger': return this.ledgerValue(value, dir);
            case 'token': {
                if (policy.prefix === 'COMPANY' || policy.prefix === 'MAILNAME') this.addNetName(value, policy.prefix);
                return this.token(policy.prefix, value);
            }
        }
    }

    /** Protect rows before they are cached in the in-memory SQL database. */
    async protectRows(columns: Map<string, string>, rows: any[], policy?: Map<string, ColumnPolicy>): Promise<any[]> {
        const dir = await this.directory(this.context.getStore()?.company);
        const textColumns = [...columns.entries()]
            .filter(([, type]) => !['number', 'amount', 'quantity', 'rate', 'date', 'boolean'].includes(type))
            .map(([name]) => name);
        return rows.map((row) => {
            const copy = { ...row };
            for (const col of textColumns) {
                const p = policy?.get(col) ?? (col === 'narration' ? narrationPolicy() : REPORT_COLUMN_POLICY.get(col)) ?? SCAN;
                copy[col] = this.applyPolicy(p, copy[col], dir);
            }
            return copy;
        });
    }

    /** Translate tokens back to the original values (local use only). */
    reveal(text: string, escape: (s: string) => string = (s) => s): string {
        return text.replace(TOKEN_RE, (t) => {
            const raw = this.tokenToRaw.get(t);
            return raw === undefined ? t : escape(raw);
        });
    }

    revealDeep(value: any): any {
        if (typeof value === 'string') return this.reveal(value);
        if (Array.isArray(value)) return value.map((v) => this.revealDeep(v));
        if (value && typeof value === 'object') {
            return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, this.revealDeep(v)]));
        }
        return value;
    }

    /** Sanitise the JSON / text returned by a tool before it goes to the model. */
    async sanitizeToolText(toolName: string, args: any, text: string): Promise<string> {
        const alreadyProtected = toolName === 'query-database'; // rows were protected when cached
        let parsed: any;
        try {
            parsed = JSON.parse(text);
        } catch {
            return alreadyProtected ? this.netReplace(text) : this.scanText(text);
        }
        if (toolName === 'list-master' && parsed && Array.isArray(parsed.list)) {
            const collection = String(args?.collection ?? '').toLowerCase();
            const dir = collection === 'ledger' ? await this.directory(args?.targetCompany) : undefined;
            parsed.list = parsed.list.map((name: any) => {
                if (collection === 'ledger') return this.ledgerValue(name, dir);
                if (collection === 'company') return this.applyPolicy(tokenPolicy('COMPANY'), name, undefined);
                return typeof name === 'string' ? this.scanText(name) : name;
            });
        }
        const walk = (v: any, key?: string): any => {
            if (typeof v === 'string') {
                // system identifiers (cache table names, voucher GUIDs) contain digit runs that
                // look like Aadhaar / card numbers; they carry no personal data
                if ((key && SYSTEM_KEYS.has(key)) || SYSTEM_ID_RE.test(v)) return v;
                return alreadyProtected ? this.netReplace(v) : this.scanText(v);
            }
            if (Array.isArray(v)) return v.map((x) => walk(x, key));
            if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
            return v;
        };
        return JSON.stringify(walk(parsed));
    }

    stats() {
        return Object.fromEntries([...this.used.entries()].map(([k, v]) => [k, v.size]));
    }
}

export const vault = new Vault();

/** Tools whose output is static metadata and needs no sanitising. */
const STATIC_TOOLS = new Set(['metadata-collection', 'metadata-fields', 'query-option-values', 'privacy-status']);
/** Tools whose arguments must keep their tokens (SQL over tokenised tables, local export tools). */
const KEEP_TOKENS_IN_ARGS = new Set(['query-database', 'export-report', 'export-query']);
/** Tools that write locally and return only a file path. */
const LOCAL_OUTPUT_TOOLS = new Set(['export-report', 'export-query']);

/**
 * Wrap a tool handler: translate tokens in arguments back to real values for Tally, run the
 * handler inside a context that knows the target company, then sanitise everything it returns.
 */
export function wrapHandler(toolName: string, handler: (...a: any[]) => any) {
    return async (...callArgs: any[]) => {
        const hasArgs = callArgs.length >= 2;
        let args = hasArgs ? callArgs[0] : undefined;
        if (hasArgs && !KEEP_TOKENS_IN_ARGS.has(toolName)) {
            args = vault.revealDeep(args);
            callArgs = [args, ...callArgs.slice(1)];
        }
        const company = typeof args?.targetCompany === 'string' ? args.targetCompany : undefined;
        const result = await vault.context.run({ company }, () => handler(...callArgs));
        // privacy switched off in the config file: tokens from earlier calls still resolve above,
        // but results go out unchanged
        if (!isPrivacyEnabled()) return result;
        if (STATIC_TOOLS.has(toolName) || LOCAL_OUTPUT_TOOLS.has(toolName) || !result || !Array.isArray(result.content)) {
            return result;
        }
        const content = [];
        for (const item of result.content) {
            if (item?.type === 'text' && typeof item.text === 'string') {
                content.push({ ...item, text: await vault.sanitizeToolText(toolName, args, item.text) });
            } else {
                content.push(item);
            }
        }
        return { ...result, content };
    };
}

export const PRIVACY_INSTRUCTIONS = `This server can run in privacy mode, which the user switches on or off in a local config file (call privacy-status to see the current mode; you cannot change it). In privacy mode personal and identifying data from Tally is replaced by tokens before you see it: party ledgers (DEBTOR_n, CREDITOR_n, BANK_n, CAPITAL_n, LOAN_n, ADVANCE_n, DEPOSIT_n, BRANCH_n, PARTY_n), COMPANY_n, ADDRESS_n, STATE_n, PHONE_n, EMAIL_n, GSTIN_n, PAN_n, AADHAAR_n and similar (token numbers are random). Narrations are either whole tokens (NARRATION_n) or readable text with names and identifiers inside replaced by tokens, depending on the user's setting. Amounts, dates, quantities, voucher types and accounting heads are real. Treat each token as an opaque name: use it verbatim in tool arguments (for example ledgerName: "DEBTOR_3" or SQL WHERE party_name = 'DEBTOR_3') and the server translates it back locally. Never guess or ask for the real values. When the user wants a report showing real names, write the report with tokens and call export-report (or export-query for tabular data); the server replaces the tokens locally and saves the file on the user's computer without returning the real values to you. If an audit needs readable narrations and they are NARRATION_n tokens, tell the user they can set narration to redact in the privacy config file.`;
