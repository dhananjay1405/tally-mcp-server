# Tally Prime MCP Server
Tally Prime MCP (Model Context Protocol) Server implementation to feed Tally Prime ERP data to popular LLM like Claude, ChatGPT supporting MCP client. This MCP Server helps expose functionalities of Tally to LLM directly.


## Prerequisites
* Tally Prime (Silver / Gold)
* Node JS

Ensure below things are pre-installed and setup:
* Ensure to [download & install Node JS](https://nodejs.org/en) from official website
* XML Port of Tally Prime must be enabled (F1 &gt; Settings &gt; Connectivity &gt; Client/Server configuration) with below settings
```
TallyPrime acts as = Server
Port = 9000
```

*Note: Kindly avoid using Educational version of Tally Prime, which has limitations of date range. It will result in invalid / partial data being fed to LLM, leading to highly degraded &amp; incorrect responses.*

## Download
Avoid cloning repository directly. Utility is available for download (with required dependencies) on below link <br>
[https://excelkida.com/resource/tally-mcp-server-v7.14.zip](https://excelkida.com/resource/tally-mcp-server-v7.14.zip)

One-click installer **extension** for **Claude Desktop**<br>
[https://excelkida.com/resource/tally-mcp-server-v7.14.mcpb](https://excelkida.com/resource/tally-mcp-server-v7.14.mcpb)

Last updated: version **7.14** [29-Nov-2026]

Refer docs/CHANGELOG.md for details

## Contact
Project developed & maintained by:

**Dhananjay Gokhale** <br>
(Chartered Accountant)

Email: **info@excelkida.com** <br>
Whatsapp: **(+91) 90284-63366**

## Supported Platform
Implementation was tested on below AI platform

|Platform|Local|Remote|
|--|--|--|
|Claude AI| :heavy_check_mark: | :heavy_check_mark: |
|ChatGPT| :heavy_check_mark: | :heavy_check_mark: |
|Gemini|| :heavy_check_mark: |
|Grok|| :heavy_check_mark: |
|Mistral|| :heavy_check_mark: |
|LM Studio| :heavy_check_mark: ||


## Setup (Local)
This mode of setup is to be used when MCP Client (like Claude Desktop, Perplexity etc.) and Tally Prime both exists in local PC. MCP Client software itself runs the MCP Server internally in such scenario.

Simply download &amp; extract zip file somewhere on the disk.  Assuming that we downloaded &amp; extracted zip file on below path (folder)
```
D:\Software\Tally MCP Server
```

<image src="https://excelkida.com/image/github/explorer-tally-mcp-server.png" height="265" width="766" />

A sample setup for few popular tools is demonstrated.

### Claude Desktop
Video tutorial: [Claude Desktop (extension)](https://www.youtube.com/watch?v=0xeVSe2otJM)

Desktop version of Claude AI supports loading of local MCP server. Ensure you have Pro / Team / Max / Enterprise subscription of Claude, which supports higher limit compared to Free. MCP makes multiple calls to Tally for validation and inference, which might exhaust free limits quickly. Download Claude Desktop from following link
[claude.ai/download](https://claude.ai/download)

#### One-click installation (via Extension)

Go to menu &gt; File &gt; Settings

<image src="https://excelkida.com/image/github/claude-desktop-settings-menu.png" height="185" width="335">

Desktop app &gt; Extensions &gt; Manage

<image src="https://excelkida.com/image/github/claude-desktop-setting-app.png" height="788" width="1040" />

Click **Advanced Settings** button

<image src="https://excelkida.com/image/github/claude-desktop-extension-advance-settings.png" height="932" width="1072" />

Click on install extension button

<image src="https://excelkida.com/image/github/claude-desktop-extension-page-1.png" height="1306" width="1580">

Browse the extension file (with file extension mcpb) download at the start

<image src="https://excelkida.com/image/github/claude-desktop-extension-install-1.png" height="828" width="1026">

A dialog window will appear asking *Do you want to install Tally Prime?* click **Install** button, which would install the Tally MCP Server

#### Installation via Config file

Go to menu &gt; File &gt; Settings &gt; Desktop app &gt; Extensions > Manage

<image src="https://excelkida.com/image/github/claude-desktop-setting-app.png" height="788" width="1040" />

This will open Extension management page. Click **Edit config** button

<image src="https://excelkida.com/image/github/claude-desktop-local-mcp.png" height="908" width="1068" />

This will open My Computer window. Right click and edit **claude_desktop_config.json** file (via Notepad) with as below JSON
```json
{
  "mcpServers": {
	  "Tally Prime": {
		  "command": "node",
		  "args": ["D:\\Software\\Tally MCP Server\\dist\\index.mjs"]
	  }
  }
}
```
*Note: single slash in folder path needs to be substituted with double slash*

Save the file. Close Claude Desktop (menu &gt; File &gt; Exit) and again re-launch it.

Verify by clicking on Tools button and check if Tally Prime appears in the list (screenshot below)

<image src="https://excelkida.com/image/github/claude-desktop-tally-mcp-server-tool-display.png" height="595" width="722" />

### ChatGPT Desktop
Video tutorial: [ChatGPT Desktop](https://www.youtube.com/watch?v=RU1xmQilO1o)

Download &amp; install ChatGPT Desktop from Microsoft Store. Login to it.

Go to Edit &gt; Settings

Navigate to Integration &gt; Plugins. Click **Add** button and choose **Add MCP Server**

<image src="https://excelkida.com/image/github/chatgpt-desktop-plugin-add-mcp.png" height="798" width="1228">

In the MCP settings page enter / apply below options or values <br>
**Name** = *Tally Prime* (or any other value) <br>
**Command to launch** = *node* <br>
**Arguments** = *D:\\Software\\Tally MCP Server\\dist\\index.mjs* (or other path)

<image src="https://excelkida.com/image/github/chatgpt-desktop-stdio-settings.png" height="884" width="866">

Click **Save** button

Close &amp; Re-Open ChatGPT Desktop app

## Setup (Cloud)
This mode of setup is to be used, when using browser-based MCP client like ChatGPT, Claude AI, Copilot, OR mobile-based app for these LLM which cannot access Tally Prime running inside local PC. In this scenario, MCP Server needs to run as web-server, internally connected to Tally securely. Setup is quite complicated, and is covered in detail in **docs** folder of this project.
* [Linux-based Server](docs/server-setup-linux.md)
* Windows Server (exploration in-progress)

## Available Tools

This server currently exposes 23 MCP tools.

### metadata-collection
Returns metadata for supported collections.

**Input**
No input.

**Output**
JSON array with objects containing:
1. `collection`
1. `description`

### query-option-values
Returns predefined option values used by input fields.

**Input**
|Argument|Description|
|--|--|
|optionName|Supported: `country-state`|

**Output**
JSON array of option values for the selected option name.

### metadata-fields
Returns field metadata for a selected collection.

**Input**
|Argument|Description|
|--|--|
|collection|Collection name. Use `metadata-collection` to discover valid values|

**Output**
JSON array of field metadata containing field name, description (if any), and normalized datatype (`string`, `number`, `date`, `boolean`).

### query-database
Runs SQL query on in-memory pglite tables previously created by reporting tools.

**Input**
|Argument|Description|
|--|--|
|sql|SELECT query only|
|outputFormat|One of `JSON Array of Objects`, `JSON with Schema and Rows`, `CSV`, `Markdown Table`. Default is JSON Array of Objects which is preferred format|

**Output**
Query result in tab-separated text format.

### query-collection
Queries a Tally collection for selected fields and caches output in an in-memory table.

**Input**
|Argument|Description|
|--|--|
|collection|Collection name|
|fields|Array of field names to fetch|
|targetCompany (optional)|Company name (defaults to active company)|
|fromDate (optional)|Date in YYYY-MM-DD|
|toDate (optional)|Date in YYYY-MM-DD|

**Output**
JSON: `{ "tableID": "..." }`

### list-master
Fetches list of masters for validation and auto-completion.

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|collection|One of: `group`, `ledger`, `vouchertype`, `unit`, `godown`, `stockgroup`, `stockitem`, `costcategory`, `costcentre`, `attendancetype`, `company`, `currency`, `gstin`, `gstclassification`|
|containsFilter (optional)|filter to apply CONTAINS operation to restrict values|

**Output**
JSON: `{ "list": [ ... ] }`

### chart-of-accounts
Extracts Chart of Accounts (or Group hierarchy) useful for preparing Balance Sheet, Profit and Loss, Trial Balance

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|

**Output**
JSON: `{ "tableID": "..." }` with columns:
1. `ledger_name`
1. `group_name`
1. `primary_group`
1. `bs_pl` (boolean) [**true** = Profit &amp; Loss  / **false** = Balance Sheet]
1. `dr_cr` (boolean) [**true** = Debit / **false** = Credit]
1. `affects_gross_profit` (boolean) [**true** = Affects Gross Profit / **false** = Does not affect Gross Profit]
1. `sort_position` (number)

### trial-balance
Fetches trial balance for period.

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|fromDate|Date in YYYY-MM-DD|
|toDate|Date in YYYY-MM-DD|
|group_name (optional)|Filter by group name|

**Output**
JSON: `{ "tableID": "..." }` with columns:
1. `ledger_name`
1. `group_name`
1. `opening_balance` (number) [**negative** = Debit / **positive** = Credit]
1. `net_debit`
1. `net_credit`
1. `closing_balance` (number) [**negative** = Debit / **positive** = Credit]

**Sample Prompt**
I need trial balance for FY 2025-26 from my tally

### profit-loss
Fetches profit and loss data for period.

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|fromDate|Date in YYYY-MM-DD|
|toDate|Date in YYYY-MM-DD|

**Output**
JSON: `{ "tableID": "..." }` with columns:
1. `ledger_name`
1. `group_name`
1. `closing_balance` (number) [**negative** = Debit / **positive** = Credit]

**Sample Prompt**
Analyze profit loss for FY 2025-26 from my tally and display key ratio like Gross Profit Ratio, Net Profit Ratio, etc

### balance-sheet
Fetches balance sheet data for period.

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|fromDate|Date in YYYY-MM-DD|
|toDate|Date in YYYY-MM-DD|

**Output**
JSON: `{ "tableID": "..." }` with columns:
1. `ledger_name`
1. `group_name`
1. `closing_balance` (number) [**negative** = Debit / **positive** = Credit]

**Sample Prompt**
Analyze balance sheet for FY 2025-26 from my tally and help me understand how is my business performing with some key ratios

### stock-summary
Fetches stock item summary for period.

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|fromDate|Date in YYYY-MM-DD|
|toDate|Date in YYYY-MM-DD|
|stockGroup (optional)|Filter by stock group name|

**Output**
JSON: `{ "tableID": "..." }` with columns:
1. `stock_item_name`
1. `stock_group_name`
1. `opening_quantity` (number)
1. `opening_value` (number) [**negative** = Debit / **positive** = Credit]
1. `inward_quantity` (number)
1. `inward_value` (number)
1. `outward_quantity` (number)
1. `outward_value` (number)
1. `closing_quantity` (number)
1. `closing_value` (number) [**negative** = Debit / **positive** = Credit]

**Sample Prompt**
Analyze stock summary for FY 2025-26 in tally and help me identify my top 10 selling items value-wise

### ledger-balance
Returns ledger closing balance as on date.

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|ledgerName|Exact ledger name|
|toDate|Date in YYYY-MM-DD|

**Output**
JSON: `{ "amount": number }` where negative = Debit and positive = Credit.

**Sample Prompt**
What is closing balance of ledger Amazon as on 31 mar 2026 in tally

### stock-item-balance
Returns stock item closing quantity as on date.

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|itemName|Exact stock item name|
|toDate|Date in YYYY-MM-DD|

**Output**
JSON: `{ "quantity": number, "unit_of_measurement": string }` when found.

**Sample Prompt**
How many units of Drift Runner Men Black shoes are in stock as on today in my tally

### bills-outstanding
Fetches receivable/payable bill-wise outstanding as on date.

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|nature|`receivable` or `payable`|
|toDate|Date in YYYY-MM-DD|

**Output**
JSON: `{ "tableID": "..." }` with columns:
1. `bill_date`
1. `reference_number`
1. `outstanding_amount`
1. `party_name`
1. `overdue_days`

**Sample Prompt**
Analyze customer outstanding as on 31 Dec 2026 and create a pie chart of it from tally

### ledger-account
Fetches ledger account statement for period.

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|ledgerName|Ledger name|
|fromDate|Date in YYYY-MM-DD|
|toDate|Date in YYYY-MM-DD|

**Output**
JSON: `{ "tableID": "..." }` with columns:
1. `guid`
1. `date`
1. `voucher_type`
1. `voucher_number`
1. `alternate_ledger`
1. `party_name`
1. `amount` (number) [**negative** = Debit / **positive** = Credit]
1. `narration`

**Sample Prompt**
Analyze Amazon ledger for FY 2025-26 and create a column chart of monthly sales from tally

### stock-item-account
Fetches stock item account statement for period.

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|itemName|Stock item name|
|fromDate|Date in YYYY-MM-DD|
|toDate|Date in YYYY-MM-DD|

**Output**
JSON: `{ "tableID": "..." }` with columns:
1. `date`
1. `voucher_type`
1. `voucher_number`
1. `party_ledger`
1. `quantity`
1. `amount` (number) [**negative** = Debit / **positive** = Credit]
1. `narration`
1. `tracking_number`
1. `voucher_category`

**Sample Prompt**
Analyze item ledger for Drift Runner Men Black and identify variance in sales price in tally

### ledger-create-update
Creates or updates one or more ledger.

**Note: This tool has ability to modify existing ledger. Always backup your Company before instructing this tool.**

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|masters|Array of ledger master objects to create/update|

Master ledger object accepts following

|Property|Description|
|--|--|
|name|Ledger name or New Ledger name (during update)|
|_name|Existing ledger name|
|parent|Group under which ledger would exists|
|openingBalance|(optional) Opening Balance of the Ledger|
|isBillWise|(optional) flag to set Bill-by-Bill referencing|
|billCreditPeriod|(optional) Credit Period for bill in days|
|mailingDetails|(optional) Business Name for mailing purpose, country, state, pincode, address|
|gstRegistrationDetails|(optional) GST registration details like GST Number, Registration Type, Place of Supply (state)|

**Output**
JSON result returned by import operation (success/failure details).

**Sample Prompt**
Create a ledger for the customer Amazon with address ... and GST number ... in tally

### delete-master
Delete one (or more) masters from Tally

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|collection|Type of master or collection to delete. One of: `group`, `ledger`, `vouchertype`, `unit`, `godown`, `stockgroup`, `stockitem`, `costcategory`, `costcentre`, `attendancetype`, `company`, `currency`, `gstin`, `gstclassification` |
|name|array of name(s) of master to be deleted|

**Output**
JSON result returned by delete operation (count of deleted, skipped, etc).

**Sample Prompt**
Delete ledger Amazon from my tally

### voucher-journal
Creates one (or more) Journal vouchers in Tally.

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|vouchers|Array of journal voucher objects to create|

Voucher object accepts following

|Property|Description|
|--|--|
|isoptional|(optional) Set to `true` to create Optional voucher|
|date|Voucher date in YYYY-MM-DD|
|voucherType|(optional) Voucher type (defaults to `Journal` and must belong to Journal parent)|
|voucherNumber|(optional) Voucher number|
|narration|(optional) Narration text|
|accountingEntry|Array of accounting lines (minimum 2 lines and sum of amount must be zero)|

Accounting entry object accepts following

|Property|Description|
|--|--|
|ledgerName|Ledger name|
|amount|Amount for the line (**positive** = Credit / **negative** = Debit)|

**Output**
JSON result returned by import operation (success/failure details).

**Sample Prompt**
Book depreciation on Furniture of 30500 on 31 mar 2022 in tally

### voucher-receipt
Creates one or more Receipt vouchers in Tally.

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|vouchers|Array of receipt voucher objects to create|

Receipt voucher object accepts following:

|Property|Description|
|--|--|
|isoptional (optional)|Set to `true` to create an Optional voucher. It must be manually made regular in Tally to affect the books of accounts.|
|date|Voucher date in YYYY-MM-DD|
|voucherType|Receipt voucher type; must belong to the Receipt parent|
|voucherNumber (optional)|Voucher number|
|narration (optional)|Narration text|
|ledgerCashBank|Ledger under `Cash-in-Hand`, `Bank Accounts`, `Bank OD A/c`, or `Bank OCC A/c`|
|receiptAmount|Cash/bank entry amount; must be negative (debit)|
|bankAllocations|Array of bank allocation objects; the allocation amounts must sum to `receiptAmount`|
|accountingEntry|Array of other ledger entries (at least one); amounts must balance with `receiptAmount` so the voucher total is zero|

Bank allocation object accepts following:

|Property|Description|
|--|--|
|instrumentDate (optional)|Instrument date in YYYY-MM-DD; defaults to the voucher date|
|transactionType|One of `ATM`, `Card`, `Cash`, `Cheque/DD`, `ECS`, `e-Fund Transfer`, `Electronic Cheque`, `Electronic DD/PO`, `UPI`, `Others`|
|virtualPaymentAddress (optional)|Virtual payment address for UPI transactions|
|instrumentNumber (optional)|Instrument/reference number, such as a cheque number or UTR|
|bankName (optional)|Bank name|
|amount|Allocation amount; positive is credit and negative is debit|

Accounting entry object accepts following:

|Property|Description|
|--|--|
|ledgerName|Ledger name|
|amount|Amount for the ledger; positive is credit and negative is debit. The other ledger entries are usually credits.|

**Output**
JSON result returned by import operation (success/failure details).

**Sample Prompt**
Book a receipt of 15000 from Amazon in HDFC Bank with Cheque number 156207 on 15-Nov-2021 in tally

### voucher-payment
Creates one or more Payment vouchers in Tally.

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|vouchers|Array of payment voucher objects to create|

Payment voucher object accepts following:

|Property|Description|
|--|--|
|isoptional (optional)|Set to `true` to create an Optional voucher. It must be manually made regular in Tally to affect the books of accounts.|
|date|Voucher date in YYYY-MM-DD|
|voucherType|Payment voucher type; must belong to the Payment parent|
|voucherNumber (optional)|Voucher number|
|narration (optional)|Narration text|
|ledgerCashBank|Ledger under `Cash-in-Hand`, `Bank Accounts`, `Bank OD A/c`, or `Bank OCC A/c`|
|paymentAmount|Cash/bank entry amount; must be positive (credit)|
|bankAllocations|Array of bank allocation objects; the allocation amounts must sum to `paymentAmount`|
|accountingEntry|Array of other ledger entries (at least one); amounts must balance with `paymentAmount` so the voucher total is zero|

Bank allocation object accepts the same properties and transaction types documented under [voucher-receipt](#voucher-receipt).

Accounting entry object accepts following:

|Property|Description|
|--|--|
|ledgerName|Ledger name|
|amount|Amount for the ledger; positive is credit and negative is debit. The other ledger entries are usually debits.|

**Output**
JSON result returned by import operation (success/failure details).

**Sample Prompt**
Book a cash payment of 15000 to Amazon on 1 dec 2021 in tally

### voucher-contra
Creates one or more Contra vouchers in Tally for transferring funds between cash and bank accounts.

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|vouchers|Array of contra voucher objects to create|

Contra voucher object accepts following:

|Property|Description|
|--|--|
|isoptional (optional)|Set to `true` to create an Optional voucher. It must be manually made regular in Tally to affect the books of accounts.|
|date|Voucher date in YYYY-MM-DD|
|voucherType (optional)|Contra voucher type; must belong to the Contra parent (defaults to `Journal`)|
|voucherNumber (optional)|Voucher number|
|narration (optional)|Narration text|
|accountingEntry|Exactly two cash/bank ledger entries: credit entry first, then debit entry. Amounts must sum to zero.|

Accounting entry object accepts following:

|Property|Description|
|--|--|
|ledgerName|Cash/bank ledger name; must be under `Cash-in-Hand`, `Bank Accounts`, `Bank OD A/c`, or `Bank OCC A/c`|
|amount|Amount for the ledger; positive is credit and negative is debit|

**Output**
JSON result returned by import operation (success/failure details).

**Sample Prompt**
Book a cash withdrawl of 5000 from HDF bank on 15-dec-2021 in tally

### voucher-sales
Creates one or more Sales vouchers in Tally. With stock item lines the voucher is an item invoice and stock goes out of the godown; without them it is an accounting invoice (ledgers only).

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|vouchers|Array of sales voucher objects to create|

Sales voucher object accepts following:

|Property|Description|
|--|--|
|isoptional (optional)|Set to `true` to create an Optional voucher. It must be manually made regular in Tally to affect the books of accounts.|
|date|Voucher date in YYYY-MM-DD|
|voucherType|Sales voucher type; must belong to the Sales parent|
|voucherNumber (optional)|Invoice number|
|referenceNumber (optional)|Reference, such as the customer purchase order number|
|referenceDate (optional)|Reference date in YYYY-MM-DD|
|narration (optional)|Narration text|
|partyLedger|Party ledger, usually under `Sundry Debtors` (or a cash / bank ledger for a cash sale)|
|partyAmount|Invoice total for the party ledger; must be negative (debit)|
|billAllocations (optional)|Array of bill allocation objects for a bill-wise party ledger; the allocation amounts must sum to `partyAmount`|
|accountingEntry (optional)|Array of other ledger entries, such as tax and round-off ledgers (and the sales ledger in an accounting invoice); together with `partyAmount` and stock item line amounts the voucher total must be zero|
|inventoryEntry (optional)|Array of stock item lines; needs at least one line here or in `accountingEntry`|

Bill allocation object accepts following:

|Property|Description|
|--|--|
|name (optional)|Bill reference, usually the invoice number; required for every bill type except `On Account`|
|billType|One of `New Ref`, `Agst Ref`, `Advance`, `On Account`|
|creditPeriodDays (optional)|Credit period in days|
|amount|Allocation amount; positive is credit and negative is debit|

Stock item line object accepts following:

|Property|Description|
|--|--|
|stockItem|Stock item name|
|quantity|Quantity in the stock item's base unit|
|rate|Rate per base unit, before discount and tax|
|discountPercent (optional)|Discount percent on the line|
|godown (optional)|Godown of the stock; defaults to `Main Location`|
|ledgerName|Sales ledger the line amount goes to|

The line amount is quantity × rate less discount, posted as credit (positive).

Accounting entry object accepts following:

|Property|Description|
|--|--|
|ledgerName|Ledger name|
|amount|Amount for the ledger; positive is credit and negative is debit. The other ledger entries are usually credits.|

**Output**
JSON result returned by import operation (success/failure details).

**Sample Prompt**
Book a sales invoice INV-101 on 30-Nov-2026 to Ravi Traders for 1000 plus 18% GST (CGST and SGST), credit period 30 days, in tally

Book sales invoice INV-102 to Ravi Traders: 100 Kgs Steel Rod 12mm at 62.50 less 2% and 50 Nos Bolt M8 at 3 from Warehouse 2, with 9% CGST and 9% SGST, in tally

### voucher-purchase
Creates one or more Purchase vouchers in Tally. With stock item lines the voucher is an item invoice and stock comes into the godown; without them it is an accounting invoice (ledgers only).

**Input**
|Argument|Description|
|--|--|
|targetCompany (optional)|Company name (defaults to active company)|
|vouchers|Array of purchase voucher objects to create|

Purchase voucher object accepts following:

|Property|Description|
|--|--|
|isoptional (optional)|Set to `true` to create an Optional voucher. It must be manually made regular in Tally to affect the books of accounts.|
|date|Voucher date in YYYY-MM-DD|
|voucherType|Purchase voucher type; must belong to the Purchase parent|
|voucherNumber (optional)|Voucher number|
|referenceNumber (optional)|Supplier invoice number|
|referenceDate (optional)|Supplier invoice date in YYYY-MM-DD|
|narration (optional)|Narration text|
|partyLedger|Party ledger, usually under `Sundry Creditors` (or a cash / bank ledger for a cash purchase)|
|partyAmount|Invoice total for the party ledger; must be positive (credit)|
|billAllocations (optional)|Array of bill allocation objects for a bill-wise party ledger; the allocation amounts must sum to `partyAmount`|
|accountingEntry (optional)|Array of other ledger entries, such as tax and round-off ledgers (and the purchase ledger in an accounting invoice); together with `partyAmount` and stock item line amounts the voucher total must be zero|
|inventoryEntry (optional)|Array of stock item lines; needs at least one line here or in `accountingEntry`|

Bill allocation object accepts following:

|Property|Description|
|--|--|
|name (optional)|Bill reference, usually the invoice number; required for every bill type except `On Account`|
|billType|One of `New Ref`, `Agst Ref`, `Advance`, `On Account`|
|creditPeriodDays (optional)|Credit period in days|
|amount|Allocation amount; positive is credit and negative is debit|

Stock item line object accepts following:

|Property|Description|
|--|--|
|stockItem|Stock item name|
|quantity|Quantity in the stock item's base unit|
|rate|Rate per base unit, before discount and tax|
|discountPercent (optional)|Discount percent on the line|
|godown (optional)|Godown of the stock; defaults to `Main Location`|
|ledgerName|Purchase ledger the line amount goes to|

The line amount is quantity × rate less discount, posted as debit (negative).

Accounting entry object accepts following:

|Property|Description|
|--|--|
|ledgerName|Ledger name|
|amount|Amount for the ledger; positive is credit and negative is debit. The other ledger entries are usually debits.|

**Output**
JSON result returned by import operation (success/failure details).

**Sample Prompt**
Book purchase bill SS-778 dated 28-Nov-2026 from Shree Suppliers for 500 plus 18% GST (CGST and SGST) in tally

Book purchase bill SS-779 from Shree Suppliers for 400 Nos Bolt M8 at 2.50 with 9% CGST and 9% SGST in tally

### set-company
Sets active company context in Tally Prime.

**Input**
|Argument|Description|
|--|--|
|companyName|Company name to activate|

**Output**
JSON string: `"OK"` on success.

### set-period
Sets active reporting period context in Tally Prime.

**Input**
|Argument|Description|
|--|--|
|fromDate|Start date in YYYY-MM-DD|
|toDate|End date in YYYY-MM-DD|

**Output**
JSON string: `"OK"` on success.

## Environment Variables

End-users are free to hard-code few settings which needs to be applied

|Variable|Description|
|--|--|
|TALLY_PORT|Port Number of XML Server of Tally (*optional*, default is **9000**)|
|TALLY_HOST|Host name or IP where XML Server is running (*optional*, default is **localhost**)|
|BLOCK_WRITE|Controls if MCP completely block access of write functionality. Setting this flag to value **1** will completely hide write functionality tools from the tool list. [ **0 = Allow , 1 = Block** ] (optional, default is **0** i.e. allowed). Not applicable for Claude Desktop (as it offers graphical switch to disable write functionality)|
|PORT|Tally MCP Server port number. Applicable only if Tally Prime MCP Server is deployed as Remote MCP server (*optional*, default is **3000**). Not applicable for Claude Desktop|
|MCP_DOMAIN|Domain name of Tally MCP Server website (*optional*, default is https://localhost:9000). Not applicable for Claude Desktop|
|PASSWORD|Password for the OAuth Login front-end page to authenticate genuine user (kindly set this to some complex password default is **password**). Not applicable for Claude Desktop|
