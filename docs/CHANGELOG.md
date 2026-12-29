# Release History

### Version: v7.17 [29-Dec-2026]

Fixed:
* [#68](https://github.com/dhananjay1405/tally-mcp-server/issues/68) Fields of type boolean or logical (Yes/No) were not being parsed correctly from Tally XML response resulting to every value being reported as false. This was affecting charts of accounts, and other tools where logical value was used.
* [#71](https://github.com/dhananjay1405/tally-mcp-server/issues/71) Optional and Cancelled voucher were not shown correctly due to logical datatype parsing issue.
* [#74](https://github.com/dhananjay1405/tally-mcp-server/issues/74) **Contra** voucher type was being treated as *Journal* due to incorrect value specified in tool input schema.
* [#72](https://github.com/dhananjay1405/tally-mcp-server/issues/72) Tool set-company was displaying result OK, even when the company was not found open in Tally. Validation for checking company is now in place.
* [#76](https://github.com/dhananjay1405/tally-mcp-server/issues/76) Every tool (where targetCompany was defined optional) was throwing XML to Tally without validating if that company is open in Tally. Now validation checks have been enforced with error returned by tool if company is not found.
* [#61](https://github.com/dhananjay1405/tally-mcp-server/issues/61) Unreadable characters like TAB / CR / LF which enter into the fields of Tally mainly due to copy-pasting values from Word (multi-line text) or Excel (multi cell) were not parsed correctly due to which few tools were breaking. Parsing was fixed for it. Also, hint is added in the tool for warning user of data quality issues which can be used for fixing them.
* [#75](https://github.com/dhananjay1405/tally-mcp-server/issues/75) If Tally connection is lost the tool was not receiving error leading to tool call being shown as false success.
* Tool *ledger-account* was not displaying party_ledger due to incorrect field name passed to database

Added:
* [#60](https://github.com/dhananjay1405/tally-mcp-server/issues/60) Ability to hide the fields of nature PII (Personally Identifiable Information) or sensitive data from the code itself using environment variable HIDE_PII. Just set this to true which will force MCP Server to not even list the fields marked as PII in collection fields definition. In the event of forcefully request by LLM, tool will simply answer field not found. 

### Version: v7.16 [24-Dec-2026]

Fixed:
* Address field captured by tool *ledger-create-update* was not implemented in Tally XML request due to which it was getting ommited, now included
* Fields were not getting fetched due to incorrect placement of FETCH XML tag in Tally XML request as pointed out in [#65](https://github.com/dhananjay1405/tally-mcp-server/issues/65)
* Fields with datatype **quantity** Tail Units were not being handled correctly
* Autocomplete (or Auto Suggest) of State for respective countries JSON object had a small inconsistency due to which LLM was doing extra work of streamlining it
* Part Number field was incorrect capturing Base Units as pointed on in [#65](https://github.com/dhananjay1405/tally-mcp-server/issues/65)

Added:
* Field **Description** and **Notes** added to the collection definition of **Ledger** and **StockItem** for deeper analysis requirements

### Version: v7.15 [15-Dec-2026]

Fixed:
* Tool **query-collection** was accepting zero fields creating unexpected behaviour

Added:
* Definition of fields for quering collection **Voucher** by the tool **query-collection** which can enable extraction of voucher level GSTN, Place of Supply, etc
* Documenation for setup of Remote MCP Server on Windows Server OS using IIS

### Version: v7.14 [29-Nov-2026]

Fixed:
* Tools **voucher-receipt**, **voucher-payment**, and **voucher-contra** was not handling instrument date field leading to error while generating voucher XML, now corrected by handling of date conversion [#49](https://github.com/dhananjay1405/tally-mcp-server/issues/49)
* When acting as remote MCP server, session was getting expired after 1 hour triggering authorization, which is now handled using refresh token implementation of oAuth specification [#48](https://github.com/dhananjay1405/tally-mcp-server/issues/48)

### Version: v7.13 [24-Nov-2026]

Added:
* Tools **voucher-receipt**, **voucher-payment**, and **voucher-contra** to create Receipt, Payment, and Contra vouchers in Tally Prime, including bank allocation details where applicable.

### Version: v7.12 [25-Oct-2026]

Fixed:
* Special characters `&`, `<` and `>` in ledger and stock item names were not escaped for the *ledger-account* and *stock-item-account* tools, which broke the Tally XML request. These characters are now escaped, including filters and opening balances.
* *query-collection* was not handling the same special characters in field expressions (for example `Reserves & Surplus`), which broke the collection request. Expressions are now escaped so the request is valid XML.

### Version: v7.11 [24-Oct-2026]

Fixed:
* Fixed double quote escaping in ledger and stock item names for the *ledger-account* and *stock-item-account* tools, including filters and opening balances.

### Version: v7.10 [23-Oct-2026]
Fixed:
* Some tools were returing blank output due to TDL expression breaking, now resolved

### Version: v7.9 [18-Oct-2026]

Fixed:
* Special character like double quotes was not being handled correctly in filter expression leading of crashing of tally.exe process as reported in bug [#37](https://github.com/dhananjay1405/tally-mcp-server/issues/37). Proper escaping now put into the place

### Version: v7.8 [11-Oct-2026]

Added:
* Documentation for the support of ChatGPT Desktop connectivity with Tally MCP Server locally

Fixed:
* Costing Method property was included twice in collection due to which Tally process was crashing [#35](https://github.com/dhananjay1405/tally-mcp-server/issues/35)

### Version: v7.7 [01-Oct-2026]

Added:
* Tool *voucher-journal* introduced to create Journal vouchers directly in Tally Prime

### Version: v7.6 [04-Sep-2026]
Fixed:
* Tool *ledger-account* with instance where the target ledger being queried is used multiple times in a single voucher was not being aggregated leading to incorret data being returned as reporting in [#28](https://github.com/dhananjay1405/tally-mcp-server/issues/28) is now fixed

### Version: v7.5 [10-Aug-2026]

Added:
* Add many fields into collection definition to make query-collection even more robust
* Introduced feature of blocking access to Write functionality tool as discussed in [#26](https://github.com/dhananjay1405/tally-mcp-server/issues/26) by introduction of environment variable BLOCK_WRITE
* MCP was unable to connect to tally running of PC other than local, as localhost was hard-coded in Tally Host setting. Based on suggestion for improvement in [#25](https://github.com/dhananjay1405/tally-mcp-server/issues/25) environment variable TALLY_HOST was introduced to allow setting of IP address to connect Tally running on different computer

Fixed:
* House-keeping task like upgrading of depedencies (node packages)
* Improvement in the documentation

### Version: v7.4 [03-Jul-2026]

Added:
* Tool delete-master introduce to delete master type collection [#14](https://github.com/dhananjay1405/tally-mcp-server/issues/14)

Fixed:
* Date was being shifted by 1 day due to UTC offset. Fixed applied addressing issue [#23](https://github.com/dhananjay1405/tally-mcp-server/issues/23)

### Version: v7.3 [31-May-2026]

Fixed:
* Tool query-collection was crashing Tally instance when the all of the fields requested did not exists in Tally, due to which bad Tally XML request was being generated, which is fixed in https://github.com/dhananjay1405/tally-mcp-server/pull/20

### Version: v7.2 [13-May-2026]

Added:
* Bundled version of Tally MCP Server for Claude Desktop i.e. Extension, for one-click installation

### Version: v7.1 [13-May-2026]

Fixed:
* Internal TDL syntax in XML request were breaking when double quote was specified in input for tools, which is now escaped properly
* Faulty handling for 0 and blank string is fixed
* In v7 tool chart-of-accounts was modified to extract only group, due to which response cycle was getting longer consuming more tokens. This behavious is reverted back to orginal
* In tool **ledger-account** field displaying alternate ledger is introduced, since party name field is found empty for journal type vouchers

### Version: v7 [12-May-2026]

Added:
* Tools **set-period** and **set-company** which can act as extra safeguard if user wants to set it as default for subsequent tool calls
* Tool **query-collection** to quickly query various fields of collection dynamically for ad-hoc information gathering [#11](https://github.com/dhananjay1405/tally-mcp-server/issues/11)
* Tools **metadata-collection** and **metadata-fields** to be used as helper functionality to gather listing of available collections and their fields for *query-collection* tool
* Tool **query-option-values** to gather listing of drop-down values from Tally for various data-entry screens [#12](https://github.com/dhananjay1405/tally-mcp-server/issues/12)
* Tool **ledger-create-update** to create or update ledger(s) on-the-fly in Tally [#7](https://github.com/dhananjay1405/tally-mcp-server/issues/7)

Fixed:
* Database of in-memory query was changed from **DuckDB** to **PgLite** for better cross-platform experience. Justification behind this change was increasing adoption of this MCP server in Mac OS [[#10](https://github.com/dhananjay1405/tally-mcp-server/issues/10)]
* Migrated many reports to use tool query-collection internally to reduce static XML templates. As a result many of XML template files are now removed in favour of internal tool call. Reports are left only for few tools which have complex TDL expression which is difficult to accommodate in query collection functionality.
* Tool usage for reports were found to be reading template file from disk for every tool call. Caching of these templates was implemented by storing minified XML of these template in key-value variables [#13](https://github.com/dhananjay1405/tally-mcp-server/issues/13)
* TSV (Tab Separated Value) format was facing issue for few AI agents, which are designed to work only with JSON output. TSV has been removed in favour of introduction of 4 output format CSV, Markdown, JSON Array of Objects, JSON Schema and Rows

### Version: v6 [11-Nov-2025]

Added:
* Introducing of DuckDB based in-memory database caching of tabular output into temporary table (which persists for 15 min), for quick and accurate aggregation, filtering, sorting, calculation (which LLM is not capable of). This feature helps to do away with context size limitation of LLM for MCP output, which often produced error or hallucination. LLM now smartly handles by using SQL query to get this done.

Fixed:
* Renaming of column names for better readability and SQL querying by MCP
* Fixed few prompt description
* Amount was coming as 0 for *ledger-account* tool for few scenario, is now fixed by relevant XML TDL expression changes
* Quantity fetched by *stock-item-balance* tool was in absolute number ignoring negative balance scenario, is fixed by applying changes to XML
* Debit / Credit total in *trial-balance* tool was suppose to be positive for net Debit or net Credit respetively, is now fixed by applying changes on XML

### Version: v5 [06-Nov-2025]

Added:
* Stock Item Account tool

Fixed:
* ledger-account tool was ignoring Debit / Credit sign for opening balance. XML was fixed to prefix Dr / Cr sign


### Version: v4 [30-Oct-2025]

Added:
* Ease of configuration of setting via **.env** file instead of environment variables
* Balance Sheet and Profit Loss tools

Fixed:
* Ability to fetch from specific targetCompany was not working, which is now fixed
* ledger-account tool was skipping vouchers for some scenario. XML was fixed to query it and optimize it further as per Tally Solution TDL blog for best practise
* Unnecessary XML files used during initial development phase were removed


### Version: v3 [09-Oct-2025]

Added:
* Tool **chart-of-accounts** to grab group hierarchy structure
* Tool **stock-summary** to pull summary of all stock items with opening / inward / outward / closing values of quantity and amount

Fixed:
* Revamped MCP code to enhance connectivity with ChatGPT
* Minor fixes in Tally XML handling
* Tool **ledger-account** was skipping opening balance, which is not added into it
* Converted output of all the possible tools to tab separated format for optimization and light-weight response


### Version: v2 [04-Oct-2025]

Added:
* Tool **ledger-account** to grab ledger account
* Support for **ChatGPT** platform remote MCP

Fixed:
* oAuth implementation was revamped to adhere better to specification 2.1. These fixes allowed ChatGPT connectivity.
* Tabular response format was changed from JSON (which is heavy) to tab-separated for optimization. This allowed fitting of more data in response context.
* CLIENT_SECRET term was mistakenly used in entire code base, which was renamed as PASSWORD which is precise description of it.


### Version: v1 [02-Sep-2025]

Added:
* Entire implementation of Local &amp; Remote MCP