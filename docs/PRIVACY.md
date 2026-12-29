# Privacy mode (tokenisation of personal data)

This fork adds a privacy layer so that **only financial transaction data is shared with the AI
model**. Personal and identifying data is replaced by tokens inside the MCP server before any tool
result leaves your computer, and the tokens are translated back to real values locally when you
export a report.

Privacy mode is **on by default**. It can be switched on or off at any time from a config file
(see [Switching privacy on / off](#switching-privacy-on--off)), or with `PRIVACY_MODE=0` for the
original behaviour.

## What the AI sees

| Data | Sent to AI as |
|--|--|
| Amounts, quantities, rates, dates | real values |
| Voucher types, voucher numbers, bill references | real values (scanned for identifiers) |
| Groups and accounting-head ledgers (Sales, Rent, CGST, Cash ...) | real values |
| Stock items, stock groups, units, godown names | real values (scanned for identifiers) |
| Ledgers under Sundry Debtors / Creditors | `DEBTOR_n`, `CREDITOR_n` |
| Ledgers under Bank Accounts / Bank OD / Bank OCC | `BANK_n` |
| Ledgers under Capital Account, Loans, Loans & Advances, Deposits, Branch / Divisions | `CAPITAL_n`, `LOAN_n`, `ADVANCE_n`, `DEPOSIT_n`, `BRANCH_n` |
| Party names on vouchers that are not known ledgers | `PARTY_n` |
| Company names | `COMPANY_n` |
| Narrations, and ledger descriptions / notes | `NARRATION_n` (default), or readable text with names and identifiers inside tokenised (`narration: "redact"`) |
| Mailing name, address, pincode, phone / mobile, email, GSTIN fields | `MAILNAME_n`, `ADDRESS_n`, `PINCODE_n`, `PHONE_n`, `EMAIL_n`, `GSTIN_n` |
| Voucher party (`PartyLedgerName`) and party GSTIN | same tokens as the ledger (`DEBTOR_n`, `CREDITOR_n`, `BANK_n` ...; `PARTY_n` if not a known ledger) and `GSTIN_n` |
| State on ledgers / company / vouchers (`LedStateName`, `StateName`, `PlaceOfSupply`) | `STATE_n` (default), or real names with `state: "keep"` |
| Identifiers found inside any other text | `PAN_n`, `AADHAAR_n`, `GSTIN_n`, `MOBILE_n`, `UPI_n`, `IFSC_n`, `PASSPORT_n`, `VOTERID_n`, `CIN_n`, `EMAIL_n`, `CARD_n`, `IP_n` |

Ledger sensitivity is decided from the group hierarchy, so ledgers in sub-groups (for example
*Sundry Debtors > Chennai Customers*) are covered. Unknown names in party columns are tokenised
(fail closed).

The same value always gets the same token within a session, so the AI can still group, count,
compare and filter (`WHERE party_name = 'DEBTOR_4821'`). Token numbers are random and change every
session, so they reveal nothing about alphabetical or ledger order, and conversations from
different sessions cannot be linked through tokens.

## Switching privacy on / off

Point `PRIVACY_CONFIG` at a JSON file (in the MCP client config). The server re-reads the file
whenever it changes, so edits apply to the next tool call without restarting Claude:

```json
{
  "privacyMode": true,
  "narration": "token",
  "state": "token",
  "extraGroups": [],
  "patterns": ["pan", "aadhaar", "gstin", "indian-mobile", "upi-id", "ifsc", "passport", "voter-id", "cin", "email", "credit-card", "ip-address"]
}
```

| Setting | Values |
|--|--|
| `privacyMode` | `true` = tokenise personal data; `false` = send everything as-is |
| `narration` | `token` = whole narration becomes `NARRATION_n`; `redact` = narration text is shared so the AI can read it, with known party/bank/company names and identifiers inside replaced by tokens |
| `state` | `token` = state names become `STATE_n` (a state plus an amount can point to a known client); `keep` = real state names, e.g. for GST inter-state analysis |
| `extraGroups` | extra group names whose ledgers are tokenised as `LEDGER_n` |
| `patterns` | identifier matchers to apply inside text |

Only the user edits this file. The AI has no tool to change it; it can only read the current
mode with the read-only `privacy-status` tool. If the file cannot be parsed, privacy stays **on**
and `privacy-status` reports a warning.

Example: for a narration audit set `"narration": "redact"`. A narration such as
*Being amount received from ACME TRADERS vide UPI ravi.k@okhdfc, PAN ABCDE1234F, against bill 42*
reaches the AI as
*Being amount received from DEBTOR_1 vide UPI UPI_1, PAN PAN_1, against bill 42*.
Set it back to `token` when the audit is done.

Tokens issued earlier in the session keep resolving after a switch, so `export-report` still shows
real names.

## How it works

1. **Arguments**: tokens in tool arguments are translated back to real names before Tally is
   queried, so the AI can ask for `ledger-account` of `DEBTOR_3`.
2. **Cache**: rows are tokenised *before* they are stored in the in-memory SQL database, so no
   `query-database` call can return a real value.
3. **Output**: every tool result is passed through a final scan (known names plus the identifier
   matchers) before it is returned.
4. **Reveal locally**: `export-report` (HTML / Markdown / text) and `export-query` (CSV) replace
   tokens with real values inside the server and save the file to
   `%USERPROFILE%\Documents\Tally MCP Reports`. Only the file path goes back to the AI.

The token map exists only in memory for the life of the server process. It is never written to
disk or sent to the AI. After the MCP client restarts the server, old tokens can no longer be
revealed.

## Identifier matchers

The PAN, Aadhaar, GSTIN, mobile, UPI, IFSC, passport, voter ID, CIN, email, card (Luhn) and IP
matchers in `src/pii-patterns.mts` are ported from
[PDFCraft-IN](https://github.com/SRathinaGiri/PDFCraft-IN) (`crates/redact/src/patterns.rs`,
Apache-2.0), with its test cases in `test/pii-patterns.test.mjs` (`npm test`).

## Configuration

| Variable | Default | Description |
|--|--|--|
| `PRIVACY_CONFIG` | | Path of the JSON settings file above (overrides the variables below, live) |
| `PRIVACY_MODE` | `1` | `0` disables the privacy layer |
| `PRIVACY_STATE` | `token` | `keep` shares state names |
| `PRIVACY_NARRATION` | `token` | `redact` shares narration text with names/identifiers inside tokenised |
| `PRIVACY_EXTRA_GROUPS` | | Extra comma-separated group names whose ledgers are tokenised as `LEDGER_n` (e.g. `Salary Payable,Staff Advances`) |
| `PRIVACY_PATTERNS` | all | Comma-separated subset of `pan,aadhaar,gstin,indian-mobile,upi-id,ifsc,passport,voter-id,cin,email,credit-card,ip-address` |
| `REPORT_DIR` | `Documents\Tally MCP Reports` | Folder for exported reports |
| `REPORT_AUTO_OPEN` | `1` | `0` stops exported files from opening automatically |

## Limits

* Names of individuals inside free text are caught only when they match a known sensitive ledger
  or company name. With `narration: "redact"`, a person who is not a ledger (e.g. an employee
  named only in a narration) is shared as written. Use `token` mode when that matters.
* Ledgers under accounting-head groups (expenses, income, duties & taxes, fixed assets ...) stay
  visible. If such ledgers are named after people (e.g. salary ledgers per employee), add their
  group to `PRIVACY_EXTRA_GROUPS`.
* Cost centres, godowns and stock items are not tokenised (they are scanned for identifiers).
* A 12-digit number starting 2-9 in free text is treated as an Aadhaar number and tokenised.
* Whatever you type in your own prompt is sent to the AI as typed.

## Also fixed

Ledger and stock item names that Tally stores with a trailing line break (common after Excel
imports) were returned as literal `&#13;&#10;` text and could not be looked up by
`ledger-balance`, `ledger-account`, `stock-item-account` etc. Numeric character references are now
decoded and line breaks are sent back to Tally as `$$StrByCharCode`, so these names resolve.
