// Local export tools for privacy mode. The model writes a report (or SQL) using tokens; these
// tools replace the tokens with the real values inside this process and save the result to a
// file on the user's computer. Only the file path and a row count go back to the model.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { executeSQL } from './database.mjs';
import { vault, getSettings } from './privacy.mjs';

const reportDir = process.env.REPORT_DIR || path.join(os.homedir(), 'Documents', 'Tally MCP Reports');
const autoOpen = process.env.REPORT_AUTO_OPEN !== '0';

const escapeHTML = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function safeFileName(name: string, ext: string): string {
    // tokens are deliberately NOT revealed in the file name: the path is returned to the model
    const base = (name || 'report').replace(/[^\p{L}\p{N} _.-]/gu, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'report';
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    return `${base} ${stamp}.${ext}`;
}

function writeLocal(fileName: string, content: string): string {
    fs.mkdirSync(reportDir, { recursive: true });
    const full = path.join(reportDir, fileName);
    fs.writeFileSync(full, content, 'utf8');
    if (autoOpen) {
        try {
            const opener = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
            spawn(opener, [full], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
        } catch {
            // opening is a convenience only
        }
    }
    return full;
}

function csvCell(v: any): string {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function registerExportTools(mcpServer: McpServer) {
    mcpServer.registerTool(
        'privacy-status',
        {
            title: 'Privacy Status',
            description: `returns the current privacy settings chosen by the user: whether privacy mode is on, how narrations are shared (token = whole narration hidden as NARRATION_n, redact = readable text with names and identifiers inside replaced by tokens) and whether state names are tokenised (token) or shared (keep). These settings are read-only for you; the user changes them in the privacy config file.`,
            inputSchema: {},
            annotations: {
                readOnlyHint: true,
                openWorldHint: false
            }
        },
        async () => {
            const s = getSettings();
            const status = {
                privacyMode: s.enabled ? 'on' : 'off',
                narration: s.enabled ? s.narration : 'plain',
                state: s.enabled ? s.state : 'plain',
                extraGroups: s.extraGroups.length,
                identifierPatterns: s.patterns,
                configurable: s.configFile ? 'yes, by the user in the local privacy config file' : 'only through MCP environment variables',
                ...(s.configError ? { warning: 'privacy config file could not be read; privacy kept ON' } : {})
            };
            return { content: [{ type: 'text', text: JSON.stringify(status) }] };
        }
    );

    mcpServer.registerTool(
        'export-report',
        {
            title: 'Export Report (local, with real names)',
            description: `saves a report to a file on the user's computer after replacing privacy tokens (DEBTOR_3, NARRATION_7, COMPANY_1 ...) with the real values locally. The real values are never returned to you; the tool returns only the saved file path. Use this whenever the user wants to see a report, statement or analysis with actual names. Prefer format html with a complete self-contained HTML document (inline CSS, no external scripts, fonts or images); markdown and text are saved as-is.`,
            inputSchema: {
                title: z.string().describe('short report title, used for the file name (tokens in the title are not revealed)'),
                format: z.enum(['html', 'markdown', 'text']).describe('format of content'),
                content: z.string().describe('full report content containing privacy tokens exactly as received from tools')
            },
            annotations: {
                readOnlyHint: false,
                openWorldHint: false
            }
        },
        async (args) => {
            try {
                const ext = args.format === 'html' ? 'html' : args.format === 'markdown' ? 'md' : 'txt';
                const revealed = args.format === 'html' ? vault.reveal(args.content, escapeHTML) : vault.reveal(args.content);
                const saved = writeLocal(safeFileName(args.title, ext), revealed);
                return { content: [{ type: 'text', text: JSON.stringify({ saved, opened: autoOpen }) }] };
            } catch (err: any) {
                return { isError: true, content: [{ type: 'text', text: `Export failed: ${err?.code ?? 'error'}` }] };
            }
        }
    );

    mcpServer.registerTool(
        'export-query',
        {
            title: 'Export Query to CSV (local, with real names)',
            description: `runs a SELECT query on the cached in-memory tables (same as query-database), replaces privacy tokens with real values locally and saves the result as a CSV file (opens in Excel) on the user's computer. Returns only the file path and row count; the data itself is not returned to you. Use it when the user wants a detailed listing with actual party names, narrations etc.`,
            inputSchema: {
                sql: z.string().describe('SELECT query on cached tables, using tokens in WHERE clauses if needed'),
                title: z.string().describe('short title used for the file name (tokens are not revealed)')
            },
            annotations: {
                readOnlyHint: false,
                openWorldHint: false
            }
        },
        async (args) => {
            try {
                const rows: any[] = JSON.parse(await executeSQL(args.sql, 'JSON Array of Objects'));
                const header = rows.length ? Object.keys(rows[0]) : [];
                const lines = [header.map(csvCell).join(',')];
                for (const row of rows) {
                    lines.push(header.map((h) => csvCell(vault.revealDeep(row[h]))).join(','));
                }
                const saved = writeLocal(safeFileName(args.title, 'csv'), '﻿' + lines.join('\r\n'));
                return { content: [{ type: 'text', text: JSON.stringify({ saved, rows: rows.length, columns: header, opened: autoOpen }) }] };
            } catch (err: any) {
                return { isError: true, content: [{ type: 'text', text: `Export failed: ${err?.message ?? 'error'}` }] };
            }
        }
    );
}
