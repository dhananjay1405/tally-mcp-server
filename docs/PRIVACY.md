# Privacy mode (tokenisation of personal data)

This fork adds a privacy layer so that **only financial transaction data is shared with the AI
model**. Personal and identifying data is replaced by tokens inside the MCP server before any tool
result leaves your computer, and the tokens are translated back to real values locally when you
export a report.

Privacy mode is **on by default**. Set `PRIVACY_MODE=0` to get the original behaviour.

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
| Narrations | `NARRATION_n` |
| Mailing name, address, pincode, phone / mobile, email, GSTIN fields | `MAILNAME_n`, `ADDRESS_n`, `PINCODE_n`, `PHONE_n`, `EMAIL_n`, `GSTIN_n` |
| Identifiers found inside any other text | `PAN_n`, `AADHAAR_n`, `GSTIN_n`, `MOBILE_n`, `UPI_n`, `IFSC_n`, `PASSPORT_n`, `VOTERID_n`, `CIN_n`, `EMAIL_n`, `CARD_n`, `IP_n` |

Ledger sensitivity is decided from the group hierarchy, so ledgers in sub-groups (for example
*Sundry Debtors > Chennai Customers*) are covered. Unknown names in party columns are tokenised
(fail closed).

The same value always gets the same token within a session, so the AI can still group, count,
compare and filter (`WHERE party_name = 'DEBTOR_3'`).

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
| `PRIVACY_MODE` | `1` | `0` disables the privacy layer |
| `PRIVACY_EXTRA_GROUPS` | | Extra comma-separated group names whose ledgers are tokenised as `LEDGER_n` (e.g. `Salary Payable,Staff Advances`) |
| `PRIVACY_PATTERNS` | all | Comma-separated subset of `pan,aadhaar,gstin,indian-mobile,upi-id,ifsc,passport,voter-id,cin,email,credit-card,ip-address` |
| `REPORT_DIR` | `Documents\Tally MCP Reports` | Folder for exported reports |
| `REPORT_AUTO_OPEN` | `1` | `0` stops exported files from opening automatically |

## Limits

* Names of individuals inside free text are caught only when they match a known sensitive ledger
  or company name. Narrations are tokenised whole for this reason.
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
