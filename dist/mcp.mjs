import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import dotenv from 'dotenv';
import { escapeDoubleQuotesTDL, deleteMasters, fetchReport, importMastersTransactions, invokeTallyAction, queryCollection, renameObjectArrayProperties, validateVoucherTypeParent, validateLedgers, validateVoucherDebitCreditBalancing, stripExtraDecimalVoucherAmount } from './tally.mjs';
import { cacheTable, executeSQL } from './database.mjs';
import { lstCollectionFields, lstOptionCountryState } from './definition.mjs';
import { utility } from './utility.mjs';
dotenv.config({ override: true, quiet: true });
const isWriteBlocked = process.env.BLOCK_WRITE === '1';
const lstCollections = lstCollectionFields.map((item) => item.collection);
export async function registerMcpServer() {
    const mcpServer = new McpServer({
        name: 'Tally Prime MCP Server',
        title: 'Tally Prime',
        version: '7.0.0'
    });
    mcpServer.registerTool('metadata-collection', {
        title: 'Metadata Collection',
        description: 'returns collections metadata with collection and description',
        inputSchema: {},
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async () => {
        const collections = lstCollectionFields.map(({ collection, description }) => ({
            collection,
            description
        }));
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify(collections)
                }
            ]
        };
    });
    mcpServer.registerTool('metadata-fields', {
        title: 'Metadata Fields',
        description: 'returns fields metadata for the selected tally collection containing field name, optional description and data type which can be string, number, date or boolean',
        inputSchema: {
            collection: z.enum(lstCollections).describe('target collection to fetch field metadata')
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        const fields = (lstCollectionFields.find((item) => item.collection === args.collection)?.fields ?? []).map((field) => {
            const lstFields = { ...field };
            // substitute amount, quantity and rate data types with number data type to make it more generic since these are all numeric fields
            if (lstFields.datatype === 'amount' || lstFields.datatype === 'quantity' || lstFields.datatype === 'rate') {
                lstFields.datatype = 'number';
            }
            // delete property expression from field if found
            if (lstFields.expression) {
                delete lstFields.expression;
            }
            return lstFields;
        });
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify(fields)
                }
            ]
        };
    });
    mcpServer.registerTool('query-option-values', {
        title: 'Query Option Values',
        description: 'returns predefined option values or drop-down values for the fields required for master and voucher creation, it returns back object array of pre-defined values',
        inputSchema: {
            optionName: z.enum(['country-state']).describe('option name to query')
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        let retval = undefined;
        if (args.optionName === 'country-state')
            retval = lstOptionCountryState;
        else {
            return {
                isError: true,
                content: [
                    {
                        type: 'text',
                        text: 'Invalid option name'
                    }
                ]
            };
        }
        ;
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify(retval)
                }
            ]
        };
    });
    mcpServer.registerTool('query-database', {
        title: 'Query Database',
        description: `executes sql query on pglite postgres in-memory database for querying cached Tally Prime report data in table generated as output by other tools (in tableID property from tool output response). These tables are temporary and will be dropped after 15 minutes automatically. Use this tool to run complex analytical queries to aggregate, filter, sort results`,
        inputSchema: {
            sql: z.string().describe('SQL query to execute on pglite postgres in-memory database, only SELECT queries are allowed. UPDATE, DELETE, INSERT queries are not allowed for data safety'),
            outputFormat: z.enum(['JSON Array of Objects', 'JSON with Schema and Rows', 'CSV', 'Markdown Table']).optional().describe('optional output format, default is JSON Array of Objects. JSON Array of Objects = [{"column1": "value1", "column2": "value2"}, {...}] , JSON with Schema and Rows = {"schema": ["column1", "column2"], "rows": [["value1", "value2"], [...]]}, CSV = comma separated values with header, Markdown Table = table format with header in markdown syntax which can be directly rendered in markdown supported viewers')
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        const resp = await executeSQL(args.sql, args.outputFormat || 'JSON Array of Objects');
        return {
            content: [{ type: 'text', text: resp }]
        };
    });
    mcpServer.registerTool('query-collection', {
        title: 'Query Collection',
        description: `queries a Tally Prime collection with selected fields and optional context like target company and reporting period. result is cached in pglite postgres in-memory table and returned as tableID. Use query-database tool to run SQL queries against that table for further analysis`,
        inputSchema: {
            collection: z.enum(lstCollections).describe('collection name to query, validate it using metadata-collection tool with exact collection name'),
            fields: z.array(z.string()).min(1).describe('list of field names to fetch for the selected collection. validate it using metadata-fields resource for that collection'),
            targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose default company. validate it using list-master tool with collection as company if specified'),
            fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('optional from date'),
            toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('optional to date')
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        try {
            const collection = args.collection.trim();
            const requestedFields = args.fields.map((field) => field.trim());
            const targetCollectionFields = lstCollectionFields.filter(p => p.collection == args.collection).map(p => p.fields)[0];
            // Validate that every requested field exists in the collection definition
            const validFieldNames = targetCollectionFields.map(f => f.name);
            const invalidFields = requestedFields.filter(f => !validFieldNames.includes(f));
            if (invalidFields.length > 0) {
                return {
                    isError: true,
                    content: [{ type: 'text', text: `The following fields do not exist in collection '${collection}': ${invalidFields.join(', ')}. Use metadata-fields resource to get valid field names.` }]
                };
            }
            const requestedFieldsMetadata = targetCollectionFields.filter(p => requestedFields.includes(p.name));
            const fromDate = args.fromDate ? new Date(args.fromDate) : undefined;
            const toDate = args.toDate ? new Date(args.toDate) : undefined;
            const result = await queryCollection(collection, requestedFields, new Map(), args.targetCompany, fromDate, toDate);
            // prepare Map of field name and data type for caching table metadata
            let fieldMetadataMap = new Map();
            requestedFieldsMetadata.forEach((field) => {
                if (field.datatype === 'amount' || field.datatype === 'quantity' || field.datatype === 'rate') {
                    fieldMetadataMap.set(field.name, 'number');
                }
                else if (field.datatype === 'date') {
                    fieldMetadataMap.set(field.name, 'date');
                }
                else if (field.datatype === 'boolean') {
                    fieldMetadataMap.set(field.name, 'boolean');
                }
                else {
                    fieldMetadataMap.set(field.name, 'string');
                }
            });
            const tableId = await cacheTable(fieldMetadataMap, result);
            return {
                content: [{ type: 'text', text: JSON.stringify({ tableID: tableId }) }]
            };
        }
        catch (err) {
            return {
                isError: true,
                content: [{ type: 'text', text: JSON.stringify(err) }]
            };
        }
    });
    mcpServer.registerTool('list-master', {
        title: 'List Masters',
        description: `fetches list of masters from Tally Prime collection e.g. group, ledger, vouchertype, unit, godown, stockgroup, stockitem, costcategory, costcentre, attendancetype, company, currency, gstin, gstclassification returns output in JSON string array in the property list`,
        inputSchema: {
            targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
            collection: z.enum(['group', 'ledger', 'vouchertype', 'unit', 'godown', 'stockgroup', 'stockitem', 'costcategory', 'costcentre', 'attendancetype', 'company', 'currency', 'gstin', 'gstclassification']),
            containsFilter: z.string().optional().describe('optional filter to apply on name field with contains operator to filter results with respective name value or keywords, case insensitive')
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        try {
            let targetCollection = lstCollections.find((item) => item.toLowerCase() === args.collection.toLowerCase());
            if (!targetCollection) {
                return {
                    isError: true,
                    content: [{ type: 'text', text: 'Invalid collection name' }]
                };
            }
            let lstFilters = new Map();
            if (args.containsFilter) {
                lstFilters.set('Search_Contains', `$Name CONTAINS "${args.containsFilter.replace(/"/g, '')}"`); //ensure to strip double quotes from filter value to avoid TDL syntax error
            }
            let result = await queryCollection(targetCollection, ['Name'], lstFilters, args.targetCompany);
            return {
                content: [{ type: 'text', text: JSON.stringify({ list: result.map((item) => item.Name) }) }]
            };
        }
        catch (err) {
            return {
                isError: true,
                content: [{ type: 'text', text: JSON.stringify(err) }]
            };
        }
    });
    mcpServer.registerTool('chart-of-accounts', {
        title: 'Chart of Accounts',
        description: `fetches chart of accounts or GL hierarchy with fields ledger_name, group_name, primary_group, bs_pl, dr_cr, affects_gross_profit, sort_position. the column bs_pl will have values false = Balance Sheet / true = Profit Loss. Column dr_cr as value true = Debit / false = Credit. primary_group is the primary group of parent or group, under which ledger is nested. The columns group and parent are tree structure represented in flat format. The column affects_gross_profit has values true / false, it is used to determine if ledger under this group will affect gross profit or not. sort_position determines position or placement order with respect to items of same level for display, returns output cached in pglite postgres in-memory table (specified in tableID property). Use query-database tool to run SQL queries against that table for further analysis`,
        inputSchema: {
            targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        try {
            let result = await queryCollection('Ledger', ['Name', 'Parent', '_PrimaryGroup', 'IsRevenue', 'IsDeemedPositive', 'AffectsGrossProfit', 'SortPosition'], new Map(), args.targetCompany);
            result = renameObjectArrayProperties(result, new Map([['Name', 'ledger_name'], ['Parent', 'group_name'], ['_PrimaryGroup', 'primary_group'], ['IsRevenue', 'bs_pl'], ['IsDeemedPositive', 'dr_cr'], ['AffectsGrossProfit', 'affects_gross_profit'], ['SortPosition', 'sort_position']]));
            let tableID = await cacheTable(new Map([['ledger_name', 'string'], ['group_name', 'string'], ['primary_group', 'string'], ['bs_pl', 'boolean'], ['dr_cr', 'boolean'], ['affects_gross_profit', 'boolean'], ['sort_position', 'number']]), result);
            return {
                content: [{ type: 'text', text: JSON.stringify({ tableID }) }]
            };
        }
        catch (err) {
            return {
                isError: true,
                content: [{ type: 'text', text: JSON.stringify(err) }]
            };
        }
    });
    mcpServer.registerTool('trial-balance', {
        title: 'Trial Balance',
        description: `fetches trial balance with fields ledger_name, group_name (blank if Profit & Loss), opening_balance, net_debit, net_credit, closing_balance. opening_balance and closing_balance negative is debit and positive is credit. kindly fetch data from chart-of-accounts tool to pull group hierarchy before calling this tool. returns output cached in pglite postgres in-memory table (specified in tableID property). Use query-database tool to run SQL queries against that table for further analysis`,
        inputSchema: {
            targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
            fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('from or start date'),
            toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('to or end date'),
            group_name: z.string().optional().describe('optional group name to filter trial balance results, validate it using list-master tool with collection as group if required')
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        try {
            let lstFilters = new Map();
            if (args.group_name) {
                lstFilters.set('Specific_Group', `$$IsEqual:$Parent:${escapeDoubleQuotesTDL(args.group_name)}`);
            }
            let result = await queryCollection('Ledger', ['Name', 'Parent', 'OpeningBalance', 'DebitTotals', 'CreditTotals', 'ClosingBalance'], lstFilters, args.targetCompany, new Date(args.fromDate), new Date(args.toDate));
            result = renameObjectArrayProperties(result, new Map([['Name', 'ledger_name'], ['Parent', 'group_name'], ['OpeningBalance', 'opening_balance'], ['DebitTotals', 'net_debit'], ['CreditTotals', 'net_credit'], ['ClosingBalance', 'closing_balance']]));
            let tableID = await cacheTable(new Map([['ledger_name', 'string'], ['group_name', 'string'], ['opening_balance', 'amount'], ['net_debit', 'amount'], ['net_credit', 'amount'], ['closing_balance', 'amount']]), result);
            return {
                content: [{ type: 'text', text: JSON.stringify({ tableID }) }]
            };
        }
        catch (err) {
            return {
                isError: true,
                content: [{ type: 'text', text: JSON.stringify(err) }]
            };
        }
    });
    mcpServer.registerTool('profit-loss', {
        title: 'Profit and Loss',
        description: `fetches profit and loss statement with fields like ledger_name, group_name, closing_balance. closing_balance negative is debit or expense and positive is credit or income. closing stock to be treated as credit, kindly fetch data from chart-of-accounts tool to pull group hierarchy before calling this tool. for detailed ledger level analysis call trial-balance tool, returns output cached in pglite postgres in-memory table (specified in tableID property). Use query-database tool to run SQL queries against that table for further analysis`,
        inputSchema: {
            targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
            fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('from or start date'),
            toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('to or end date')
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        try {
            let result = [];
            // ledger rows
            let result_ledger = await queryCollection('Ledger', ['Name', 'Parent', 'ClosingBalance'], new Map([['PL_Group', '$IsRevenue']]), args.targetCompany, new Date(args.fromDate), new Date(args.toDate));
            result_ledger = renameObjectArrayProperties(result_ledger, new Map([['Name', 'ledger_name'], ['Parent', 'group_name'], ['ClosingBalance', 'closing_balance']]));
            // opening and closing stock row
            let result_stock = await queryCollection('Group', ['Name', 'OpeningBalance', 'ClosingBalance'], new Map([['StockTypeGroup', '$$IsEqual:$Name:"Stock-in-Hand"']]), args.targetCompany, new Date(args.fromDate), new Date(args.toDate));
            if (result_stock.length > 0) {
                result.push({
                    ledger_name: 'Opening Stock',
                    group_name: 'Stock-in-Hand',
                    closing_balance: result_stock[0].OpeningBalance
                });
                result.push({
                    ledger_name: 'Closing Stock',
                    group_name: 'Stock-in-Hand',
                    closing_balance: -result_stock[0].ClosingBalance
                });
            }
            // merge ledger and stock results
            result.push(...result_ledger);
            let tableID = await cacheTable(new Map([['ledger_name', 'string'], ['group_name', 'string'], ['closing_balance', 'amount']]), result);
            return {
                content: [{ type: 'text', text: JSON.stringify({ tableID }) }]
            };
        }
        catch (err) {
            return {
                isError: true,
                content: [{ type: 'text', text: JSON.stringify(err) }]
            };
        }
    });
    mcpServer.registerTool('balance-sheet', {
        title: 'Balance Sheet',
        description: `fetches balance sheet with fields like ledger_name, group_name (blank if Profit & Loss A/c), closing_balance. closing balance negative is debit or asset and positive is credit or liability. kindly fetch data from chart-of-accounts tool to pull group hierarchy before calling this tool. returns output cached in pglite postgres in-memory table (specified in tableID property). Use query-database tool to run SQL queries against that table for further analysis`,
        inputSchema: {
            targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
            fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('period start or from date'),
            toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('period end or to date')
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        try {
            let result = [];
            // ledger rows
            let result_ledger = await queryCollection('Ledger', ['Name', 'Parent', 'ClosingBalance'], new Map([['BS_Group', 'NOT $IsRevenue'], ['Excl_Stock', 'NOT $$IsGroupStock']]), args.targetCompany, new Date(args.fromDate), new Date(args.toDate));
            result_ledger = renameObjectArrayProperties(result_ledger, new Map([['Name', 'ledger_name'], ['Parent', 'group_name'], ['ClosingBalance', 'closing_balance']]));
            result.push(...result_ledger);
            // closing stock row
            let result_stock = await queryCollection('Group', ['Name', 'ClosingBalance'], new Map([['StockTypeGroup', '$$IsEqual:$Name:"Stock-in-Hand"']]), args.targetCompany, new Date(args.fromDate), new Date(args.toDate));
            if (result_stock.length > 0) {
                result.push({
                    ledger_name: 'Closing Stock',
                    group_name: 'Stock-in-Hand',
                    closing_balance: result_stock[0].ClosingBalance
                });
            }
            // profit loss row
            let result_pl = await queryCollection('Ledger', ['ClosingBalance'], new Map([['PL_Ledger', '$$IsEqual:$Name:"Profit & Loss A/c"']]), args.targetCompany, new Date(args.fromDate), new Date(args.toDate));
            if (result_pl.length > 0) {
                result.push({
                    ledger_name: 'Profit & Loss A/c',
                    group_name: '',
                    closing_balance: result_pl[0].ClosingBalance
                });
            }
            let tableID = await cacheTable(new Map([['ledger_name', 'string'], ['group_name', 'string'], ['closing_balance', 'amount']]), result);
            return {
                content: [{ type: 'text', text: JSON.stringify({ tableID }) }]
            };
        }
        catch (err) {
            return {
                isError: true,
                content: [{ type: 'text', text: JSON.stringify(err) }]
            };
        }
    });
    mcpServer.registerTool('stock-summary', {
        title: 'Stock Summary',
        description: `fetches stock item summary with fields stock_item_name, stock_group_name, opening_quantity, opening_value, inward_quantity, inward_value, outward_quantity, outward_value, closing_quantity, closing_value, returns output cached in pglite postgres in-memory table (specified in tableID property). synonyms (name=stock item / parent=stock group) Use query-database tool to run SQL queries against that table for further analysis`,
        inputSchema: {
            targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
            fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('period start or from date'),
            toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('period end or to date'),
            stockGroup: z.string().optional().describe('optional stock group name to filter stock summary results, validate it using list-master tool with collection as stock group if required')
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        try {
            let lstFilters = new Map();
            if (args.stockGroup) {
                lstFilters.set('Specific_StockGroup', `$$IsEqual:$Parent:${escapeDoubleQuotesTDL(args.stockGroup)}`);
            }
            let result = await queryCollection('StockItem', ['Name', 'Parent', 'OpeningBalance', 'OpeningValue', 'InwardQuantity', 'InwardValue', 'OutwardQuantity', 'OutwardValue', 'ClosingBalance', 'ClosingValue', 'AffectsGrossProfit', 'SortPosition'], lstFilters, args.targetCompany, new Date(args.fromDate), new Date(args.toDate));
            result = renameObjectArrayProperties(result, new Map([['Name', 'stock_item_name'], ['Parent', 'stock_group_name'], ['OpeningBalance', 'opening_quantity'], ['OpeningValue', 'opening_value'], ['InwardQuantity', 'inward_quantity'], ['InwardValue', 'inward_value'], ['OutwardQuantity', 'outward_quantity'], ['OutwardValue', 'outward_value'], ['ClosingBalance', 'closing_quantity'], ['ClosingValue', 'closing_value']]));
            let tableID = await cacheTable(new Map([['stock_item_name', 'string'], ['stock_group_name', 'string'], ['opening_quantity', 'number'], ['opening_value', 'number'], ['inward_quantity', 'number'], ['inward_value', 'number'], ['outward_quantity', 'number'], ['outward_value', 'number'], ['closing_quantity', 'number'], ['closing_value', 'number']]), result);
            return {
                content: [{ type: 'text', text: JSON.stringify({ tableID }) }]
            };
        }
        catch (err) {
            return {
                isError: true,
                content: [{ type: 'text', text: JSON.stringify(err) }]
            };
        }
    });
    mcpServer.registerTool('ledger-balance', {
        title: 'Ledger Balance',
        description: `fetches ledger closing balance as on date, negative is debit and positive is credit, display Dr for Debit or Cr for Credit after the amount for better readability, instead of negative amount flip Debit or Credit to make it positive`,
        inputSchema: {
            targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
            ledgerName: z.string().describe('precise ledger name, always validate it using list-master tool with collection as ledger'),
            toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('as on date for which balance is required')
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        try {
            let lstFilters = new Map([['Exact_Ledger', `$$IsEqual:$Name:${escapeDoubleQuotesTDL(args.ledgerName)}`]]);
            let result = await queryCollection('Ledger', ['ClosingBalance'], lstFilters, args.targetCompany, undefined, new Date(args.toDate));
            if (result.length > 0) {
                return { content: [{ type: 'text', text: JSON.stringify({ amount: result[0].ClosingBalance }) }] };
            }
            else {
                return { isError: true, content: [{ type: 'text', text: 'No ledger found' }] };
            }
        }
        catch (err) {
            return {
                isError: true,
                content: [{ type: 'text', text: JSON.stringify(err) }]
            };
        }
    });
    mcpServer.registerTool('stock-item-balance', {
        title: 'Stock Item Balance',
        description: `fetches stock item remaining quantity balance as on date, tool returns quantity and unit of measurement`,
        inputSchema: {
            targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
            itemName: z.string().describe('precise stock item name, always validate it using list-master tool with collection as stockitem'),
            toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('as on date for which balance is required')
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        try {
            let lstFilters = new Map([['Exact_StockItem', `$$IsEqual:$Name:${escapeDoubleQuotesTDL(args.itemName)}`]]);
            let result = await queryCollection('StockItem', ['ClosingBalance', 'Unit'], lstFilters, args.targetCompany, undefined, new Date(args.toDate));
            return {
                content: [{ type: 'text', text: JSON.stringify(result.length ? { quantity: result[0].ClosingBalance, unit_of_measurement: result[0].Unit } : '') }]
            };
        }
        catch (err) {
            return {
                isError: true,
                content: [{ type: 'text', text: JSON.stringify(err) }]
            };
        }
    });
    mcpServer.registerTool('bills-outstanding', {
        title: 'Bills Outstanding',
        description: `fetches pending overdue outstanding bills receivable or payable as on date with fields bill_date,reference_number,outstanding_amount,party_name,overdue_days. outstanding_amount = Debit is negative and Credit is positive. party_name = ledger_name. returns output cached in pglite postgres in-memory table (specified in tableID property). Use query-database tool to run SQL queries against that table for further analysis`,
        inputSchema: {
            targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
            nature: z.enum(['receivable', 'payable']),
            toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('as on date')
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        try {
            let lstFilters = new Map();
            if (args.nature) {
                lstFilters.set('Nature', `$$IsEqual:($_PrimaryGroup:Group:($Parent:Ledger:$Parent)):"${args.nature === 'receivable' ? 'Sundry Debtors' : 'Sundry Creditors'}"`);
            }
            let result = await queryCollection('Bill', ['BillDate', 'Name', 'ClosingBalance', 'Parent', '_OverDueDays'], lstFilters, args.targetCompany, undefined, new Date(args.toDate));
            result = renameObjectArrayProperties(result, new Map([['BillDate', 'bill_date'], ['Name', 'reference_number'], ['ClosingBalance', 'outstanding_amount'], ['Parent', 'party_name'], ['_OverDueDays', 'overdue_days']]));
            let tableID = await cacheTable(new Map([['bill_date', 'date'], ['reference_number', 'string'], ['outstanding_amount', 'number'], ['party_name', 'string'], ['overdue_days', 'number']]), result);
            return {
                content: [{ type: 'text', text: JSON.stringify({ tableID }) }]
            };
        }
        catch (err) {
            return {
                isError: true,
                content: [{ type: 'text', text: JSON.stringify(err) }]
            };
        }
    });
    mcpServer.registerTool('ledger-account', {
        title: 'Ledger Account',
        description: `fetches GL ledger account statement with voucher level details containing fields guid, date, voucher_type, voucher_number, alternate_ledger, party_name, amount, narration . amount = debit is negative and credit is positive. alternate_ledger = if amount is credit then ledger by which it is debited and vice-a-versa (in case of multiple ledgers first one is displayed). returns output cached in pglite postgres in-memory table (specified in tableID property). Use query-database tool to run SQL queries against that table for further analysis`,
        inputSchema: {
            targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
            ledgerName: z.string().describe('ledger name, always verify if ledger exists using list-master tool with collection as ledger'),
            fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('from or start date'),
            toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('to or end date')
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        let inputParams = new Map([['fromDate', args.fromDate], ['toDate', args.toDate], ['ledgerName', args.ledgerName]]);
        if (args.targetCompany) {
            inputParams.set('targetCompany', args.targetCompany);
        }
        // verify if ledger exists before making report call to avoid unnecessary processing and load on Tally
        let lstLedger = await queryCollection('Ledger', ['Name'], new Map([['Exact_Ledger', `$$IsEqual:$Name:${escapeDoubleQuotesTDL(args.ledgerName)}`]]), args.targetCompany);
        if (lstLedger.length === 0) {
            return {
                isError: true,
                content: [{ type: 'text', text: 'No ledger found with the given name' }]
            };
        }
        const resp = await fetchReport('ledger-account', inputParams);
        if (resp.error) {
            return {
                isError: true,
                content: [{ type: 'text', text: resp.error }]
            };
        }
        else {
            //swap opening balance row to the top since it came at the end from Tally XML response
            if (Array.isArray(resp.data) && resp.data.length > 0) {
                const lastItem = resp.data.pop();
                resp.data.unshift(lastItem);
            }
            const tableId = await cacheTable(new Map([['guid', 'string'], ['date', 'date'], ['voucher_type', 'string'], ['voucher_number', 'string'], ['alternate_ledger', 'string'], ['party_name', 'string'], ['amount', 'number'], ['narration', 'string']]), resp.data);
            return {
                content: [{ type: 'text', text: JSON.stringify({ tableID: tableId }) }]
            };
        }
    });
    mcpServer.registerTool('stock-item-account', {
        title: 'Stock Item Account',
        description: `fetches GL stock item account statement with voucher level details containing fields date, voucher_type, voucher_number, party_name, quantity, amount, narration, tracking_number, voucher_category. party_name = ledger_name. quantity = inward as positive and outward as negative. amount = debit is negative and credit is positive, narration = notes / remarks. for calculating closing balance of quantity, consider rows with tracking_number as empty as it is, but for rows with tracking_number having text value, then duplicate rows need to be removed by preparing intermediate output with aggregation of tracking_number and voucher_category with sum of quantity and then comparing quantity of Receipt Note with Purchase and Delivery Note with Sales to identify and remove the rows with Receipt Note and Delivery Note if they are found to be tracked fully / partially . returns output cached in pglite postgres in-memory table (specified in tableID property). Use query-database tool to run SQL queries against that table for further analysis`,
        inputSchema: {
            targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
            itemName: z.string().describe('stock item name, validate it using list-master tool with collection as stockitem'),
            fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('from or start date'),
            toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('to or end date')
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        let inputParams = new Map([['fromDate', args.fromDate], ['toDate', args.toDate], ['itemName', args.itemName]]);
        if (args.targetCompany) {
            inputParams.set('targetCompany', args.targetCompany);
        }
        // verify if stock item exists before making report call to avoid unnecessary processing and load on Tally
        let lstStockItem = await queryCollection('StockItem', ['Name'], new Map([['Exact_StockItem', `$$IsEqual:$Name:${escapeDoubleQuotesTDL(args.itemName)}`]]), args.targetCompany);
        if (lstStockItem.length === 0) {
            return {
                isError: true,
                content: [{ type: 'text', text: 'No stock item found with the given name' }]
            };
        }
        const resp = await fetchReport('stock-item-account', inputParams);
        if (resp.error) {
            return {
                isError: true,
                content: [{ type: 'text', text: resp.error }]
            };
        }
        else {
            //swap opening balance row to the top since it came at the end from Tally XML response
            if (Array.isArray(resp.data) && resp.data.length > 0) {
                const lastItem = resp.data.pop();
                resp.data.unshift(lastItem);
            }
            const tableId = await cacheTable(new Map([['date', 'date'], ['voucher_type', 'string'], ['voucher_number', 'string'], ['party_ledger', 'string'], ['quantity', 'number'], ['amount', 'number'], ['narration', 'string'], ['tracking_number', 'string'], ['voucher_category', 'string']]), resp.data);
            return {
                content: [{ type: 'text', text: JSON.stringify({ tableID: tableId }) }]
            };
        }
    });
    mcpServer.registerTool('set-company', {
        title: 'Set Company',
        description: `sets the active company context in Tally Prime. This changes the global company context used by Tally for subsequent operations and report queries`,
        inputSchema: {
            companyName: z.string().describe('company name to set as active, validate it using list-master tool with collection as company')
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        try {
            let inputParams = new Map([['SVCurrentCompany', utility.String.escapeHTML(args.companyName)]]);
            await invokeTallyAction('ChangeCurrentCompany', inputParams);
            return { content: [{ type: 'text', text: JSON.stringify('OK') }] };
        }
        catch (err) {
            return {
                isError: true, content: [{ type: 'text', text: JSON.stringify(err) }]
            };
        }
    });
    mcpServer.registerTool('set-period', {
        title: 'Set Period',
        description: `sets the active reporting period in Tally Prime by specifying a from date and to date. This changes the global period context used by Tally for subsequent report queries`,
        inputSchema: {
            fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('start date of the period'),
            toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('end date of the period')
        },
        annotations: {
            readOnlyHint: true,
            openWorldHint: false
        }
    }, async (args) => {
        try {
            let _fromDate = new Date(args.fromDate);
            let _toDate = new Date(args.toDate);
            let inputParams = new Map([['SVFromDate', utility.Date.format(_fromDate, 'd-MMM-yyyy')], ['SVToDate', utility.Date.format(_toDate, 'd-MMM-yyyy')]]);
            await invokeTallyAction('Change Period', inputParams);
            return { content: [{ type: 'text', text: JSON.stringify('OK') }] };
        }
        catch (err) {
            return {
                isError: true, content: [{ type: 'text', text: JSON.stringify(err) }]
            };
        }
    });
    if (!isWriteBlocked) {
        mcpServer.registerTool('ledger-create-update', {
            title: 'Create or Update Ledger',
            description: `create or update ledger master data in Tally Prime, returns success count of created and / or altered records`,
            inputSchema: {
                targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
                masters: z.array(z.object({
                    name: z.string().describe('ledger name or updated ledger name for modify / update'),
                    _name: z.string().optional().describe('old ledger name to modify / update, validate if ledger exists using list-master tool with collection as ledger'),
                    parent: z.string().optional().describe('group name for the ledger, validate if group exists using list-master tool with collection as group'),
                    openingBalance: z.number().optional().describe('optional opening balance for the ledger debit is negative and credit is positive'),
                    isBillWise: z.boolean().optional().describe('optional billwise or bill by bill tracking is enabled for the ledger, default is false, set it undefined to keep it unchanged'),
                    billCreditPeriod: z.number().optional().describe('optional bill credit period in number of days, applicable only if isBillWise is true, set it undefined to keep it unchanged'),
                    mailingDetails: z.object({
                        name: z.string().optional().describe('business name for mailing details, set it undefined to keep it unchanged, set it blank to reset it to Not Applicable'),
                        country: z.string().describe('country for mailing details, validate it using query-option-values tool with input optionName as country-state, set it blank to reset it to Not Applicable'),
                        state: z.string().describe('state for mailing details, validate it using query-option-values tool with input optionName as country-state, set it blank to reset it to Not Applicable'),
                        address: z.string().optional().describe('address for mailing details, set it blank to reset it'),
                        pincode: z.string().regex(/^\d{6}$/).optional().describe('pincode for mailing details 6 digit number, set it blank to reset it, set it undefined to keep it unchanged'),
                    }).optional().describe('optional mailing details for the ledger'),
                    gstRegistrationDetails: z.object({
                        gstin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('GSTIN or GST number'),
                        registrationType: z.enum(['Composition', 'Regular', 'Unregistered/Consumer', 'Government entity / TDS', 'Regular - SEZ', 'Regular-Deemed Exporter', 'Regular-Exports (EOU)', 'e-Commerce Operator', 'Input Service Distributor', 'Embassy/UN Body', 'Non-Resident Taxpayer']).optional().describe('GST registration type'),
                        placeOfSupply: z.string().optional().describe('place of supply for GST, validate it using query-option-values tool with input optionName as country-state with value of state property, set it blank to reset it to Not Applicable, set it undefined to keep it unchanged'),
                    }).optional().describe('optional GST registration details for the ledger, applicable only if country in mailing details is India'),
                })).describe('array of master data objects to create or update'),
            },
            annotations: {
                readOnlyHint: false,
                openWorldHint: false,
                destructiveHint: true,
                idempotentHint: true
            }
        }, async (args) => {
            try {
                if (Array.isArray(args.masters) && args.masters.length > 0) {
                    let objMasterInput = new Map();
                    let lstObjMasters = [];
                    // assign books begin from date by calling queryCollection
                    let booksBeginFrom = new Date();
                    const resultBooksBeginFrom = await queryCollection('Company', ['Name', 'BooksFrom', 'IsActiveCompany'], new Map());
                    if (resultBooksBeginFrom.length === 0) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: 'No company found to determine books begin from date' }]
                        };
                    }
                    if (!args.targetCompany) { //choose Active company
                        booksBeginFrom = resultBooksBeginFrom.filter((item) => item.IsActiveCompany)[0].BooksFrom;
                    }
                    else { //choose specified target company
                        booksBeginFrom = resultBooksBeginFrom.filter((item) => item.Name === args.targetCompany)[0].BooksFrom;
                    }
                    args.masters.forEach((master) => {
                        let objLedger = {};
                        if (master._name)
                            objLedger._name = master._name;
                        if (master.name)
                            objLedger.name = master.name;
                        if (master.parent)
                            objLedger.parent = master.parent;
                        if (master.openingBalance !== undefined)
                            objLedger.openingBalance = master.openingBalance;
                        if (master.mailingDetails) {
                            objLedger.mailingDetails = master.mailingDetails;
                            objLedger.mailingDetails.applicableFrom = booksBeginFrom;
                        }
                        if (master.gstRegistrationDetails) {
                            objLedger.gstRegistrationDetails = master.gstRegistrationDetails;
                            objLedger.gstRegistrationDetails.applicableFrom = booksBeginFrom;
                        }
                        if (master.isBillWise !== undefined) {
                            objLedger.isBillWise = master.isBillWise;
                        }
                        if (master.isBillWise === true && master.billCreditPeriod !== undefined && typeof master.billCreditPeriod === 'number') {
                            let creditDays = Math.trunc(master.billCreditPeriod);
                            objLedger.billCreditPeriod = creditDays;
                        }
                        lstObjMasters.push(objLedger);
                    });
                    objMasterInput.set('masters', lstObjMasters);
                    if (args.targetCompany) {
                        objMasterInput.set('targetCompany', args.targetCompany);
                    }
                    let result = await importMastersTransactions('master-ledger', objMasterInput);
                    return {
                        content: [{ type: 'text', text: JSON.stringify(result) }]
                    };
                }
                else {
                    return {
                        isError: true,
                        content: [{ type: 'text', text: 'masters array is required with at least one master object to create or update' }]
                    };
                }
            }
            catch (err) {
                return {
                    isError: true,
                    content: [{ type: 'text', text: JSON.stringify(err) }]
                };
            }
        });
        mcpServer.registerTool('delete-master', {
            title: 'Delete Master',
            description: `deletes a master object from selected collection in Tally Prime and returns success count of deleted records`,
            inputSchema: {
                targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
                collection: z.enum(lstCollections).describe('target collection for deletion, validate collection and object name using list-master tool where applicable'),
                name: z.array(z.string()).describe('list of name of that specific master object from that collection to delete, validate it using list-master tool with collection as the target collection before calling this tool')
            },
            annotations: {
                readOnlyHint: false,
                openWorldHint: false,
                destructiveHint: true,
                idempotentHint: true
            }
        }, async (args) => {
            try {
                const targetCollection = args.collection.trim();
                // validate if name exists for the specified collection before making delete call to avoid unnecessary processing and load on Tally
                let lstNames = await queryCollection(targetCollection, ['Name'], new Map(), args.targetCompany);
                // iterate through args.name and check if each name exists in lstNames, if any name is not found then return error with list of names not found, if all names are found then proceed with delete operation
                let lstNamesNotFound = [];
                args.name.forEach((name) => {
                    if (!lstNames.some((item) => item.Name === name)) {
                        lstNamesNotFound.push(name);
                    }
                });
                if (lstNamesNotFound.length > 0) {
                    return {
                        isError: true,
                        content: [{ type: 'text', text: `No master object found with the given name(s) in the ${targetCollection} collection: ${lstNamesNotFound.join(', ')}. Kindly validate it using list-master tool` }]
                    };
                }
                const result = await deleteMasters(targetCollection, args.name, args.targetCompany);
                return {
                    content: [{ type: 'text', text: JSON.stringify(result) }]
                };
            }
            catch (err) {
                return {
                    isError: true,
                    content: [{ type: 'text', text: JSON.stringify(err) }]
                };
            }
        });
        mcpServer.registerTool('voucher-journal', {
            title: 'Journal Voucher',
            description: `creates a journal voucher in Tally Prime`,
            inputSchema: {
                targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
                vouchers: z.array(z.object({
                    isoptional: z.boolean().optional().default(false).describe('indicates if the voucher is optional, to be used when user wants to be on safe side, if this option is set to true then notify user that they need to manually make it regular to effect the books of accounts'),
                    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('voucher date'),
                    voucherType: z.string().optional().default('Journal').describe('voucher type validate using list-master tool with collection as vouchertype'),
                    voucherNumber: z.string().optional().describe('voucher number for the voucher'),
                    narration: z.string().optional().describe('narration for the voucher'),
                    accountingEntry: z.array(z.object({
                        ledgerName: z.string().describe('ledger name validate it using list-master tool with collection as ledger'),
                        amount: z.number().describe('amount for the ledger, positive for credit and negative for debit')
                    })).min(2).describe('accounting entries for the voucher, at least two entries required, sum of amount should be zero')
                }))
            },
            annotations: {
                readOnlyHint: false,
                openWorldHint: false,
                destructiveHint: true,
                idempotentHint: false
            }
        }, async (args) => {
            try {
                let lstTargetVouchers = args.vouchers;
                // Validate voucher type exists in the system before proceeding by iterating through individual vouchers
                let lstVoucherTypeNames = lstTargetVouchers.map(v => v.voucherType);
                let lstInvalidVoucherTypes = await validateVoucherTypeParent(lstVoucherTypeNames, 'Journal', args.targetCompany);
                if (lstInvalidVoucherTypes.length > 0) {
                    return {
                        isError: true,
                        content: [{ type: 'text', text: JSON.stringify(`Invalid Voucher Type(s): ${lstInvalidVoucherTypes.join(', ')}`) }]
                    };
                }
                // check if valid date is entered for each voucher, convert date property to Date object in the vouchers object
                for (const voucher of lstTargetVouchers) {
                    const voucherDate = typeof voucher.date === 'string' ? utility.Date.parse(voucher.date, 'yyyy-MM-dd') : undefined;
                    if (voucherDate === null || voucherDate === undefined) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: JSON.stringify(`Invalid date for voucher: ${voucher.date}`) }]
                        };
                    }
                    voucher.date = voucherDate;
                }
                // validate if all the ledger names exist in the system before proceeding by iterating through individual vouchers and accountingEntry lines
                let lstLedgerNames = args.vouchers.map(v => v.accountingEntry.map(e => e.ledgerName)).flat();
                let invalidLedgerNames = await validateLedgers(lstLedgerNames, args.targetCompany);
                if (invalidLedgerNames.length > 0) {
                    return {
                        isError: true,
                        content: [{ type: 'text', text: JSON.stringify(`Invalid Ledger(s): ${invalidLedgerNames.join(', ')}`) }]
                    };
                }
                // iterate through each voucher and strip extra decimal places for accounting entry amounts
                for (const voucher of lstTargetVouchers) {
                    await stripExtraDecimalVoucherAmount(voucher);
                }
                // validate if the total of accounting entries sum to zero for each voucher
                for (const voucher of lstTargetVouchers) {
                    const isValid = await validateVoucherDebitCreditBalancing(voucher);
                    if (!isValid) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: JSON.stringify('accountingEntry Debit and Credit do not balance, amount must sum to zero') }]
                        };
                    }
                }
                let objVoucherInput = new Map();
                objVoucherInput.set('vouchers', lstTargetVouchers);
                if (args.targetCompany)
                    objVoucherInput.set('targetCompany', args.targetCompany);
                const result = await importMastersTransactions('voucher-journal', objVoucherInput);
                return {
                    content: [{ type: 'text', text: JSON.stringify(result) }]
                };
            }
            catch (err) {
                return {
                    isError: true,
                    content: [{ type: 'text', text: JSON.stringify(err) }]
                };
            }
        });
        mcpServer.registerTool('voucher-receipt', {
            title: 'Receipt Voucher',
            description: `creates receipt voucher(s) in Tally Prime`,
            inputSchema: {
                targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
                vouchers: z.array(z.object({
                    isoptional: z.boolean().optional().default(false).describe('indicates if the voucher is optional, to be used when user wants to be on safe side, if this option is set to true then notify user that they need to manually make it regular to effect the books of accounts'),
                    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('voucher date'),
                    voucherType: z.string().describe('voucher type validate using list-master tool with collection as vouchertype with parent as Receipt'),
                    voucherNumber: z.string().optional().describe('voucher number for the voucher'),
                    narration: z.string().optional().describe('narration for the voucher'),
                    ledgerCashBank: z.string().describe('ledger under the primary group "Cash-in-Hand", "Bank Accounts", "Bank OD A/c", "Bank OCC A/c" validate it using list-master tool with collection as ledger'),
                    receiptAmount: z.number().describe('receipt amount for the voucher, should always be negative since it is debit'),
                    bankAllocations: z.array(z.object({
                        instrumentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('instrument date, applicable for post dates cheque; defaults to the voucher date if not assigned'),
                        transactionType: z.enum(['ATM', 'Card', 'Cash', 'Cheque/DD', 'ECS', 'e-Fund Transfer', 'Electronic Cheque', 'Electronic DD/PO', 'UPI', 'Others']).describe('transaction type'),
                        virtualPaymentAddress: z.string().optional().describe('virtual payment address required for UPI transaction type'),
                        instrumentNumber: z.string().optional().describe('instrument number, like cheque number or DD number or UTR for NEFT / RTGS or other transaction reference number'),
                        bankName: z.string().describe('bank name').optional(),
                        amount: z.number().describe('amount for the bank allocation, positive for credit and negative for debit')
                    })).describe('bank allocations for the ledger entry. applicable only for the ledger with primary group of parent as Bank Accounts, Cash-in-Hand, Bank OD A/c, Bank OCC A/c'),
                    accountingEntry: z.array(z.object({
                        ledgerName: z.string().describe('ledger name validate it using list-master tool with collection as ledger'),
                        amount: z.number().describe('amount for the ledger, positive for credit and negative for debit, mostly it should be positive since it represents the credit portion of the voucher, except negative for rounding or adjustment or any other things')
                    })).min(1).describe('credit portion of accounting entries for the voucher, other than cash bank entries, for any debit side adjustment or discount kindly use negative amount, total of the amount of accounting entry and receipt amount should be zero')
                }))
            },
            annotations: {
                readOnlyHint: false,
                openWorldHint: false,
                destructiveHint: true,
                idempotentHint: false
            }
        }, async (args) => {
            try {
                let lstTargetVouchers = args.vouchers;
                // Validate voucher type exists in the system before proceeding by iterating through individual vouchers
                let lstVoucherTypeNames = lstTargetVouchers.map(v => v.voucherType);
                let lstInvalidVoucherTypes = await validateVoucherTypeParent(lstVoucherTypeNames, 'Receipt', args.targetCompany);
                if (lstInvalidVoucherTypes.length > 0) {
                    return {
                        isError: true,
                        content: [{ type: 'text', text: JSON.stringify(`Invalid Voucher Type(s): ${lstInvalidVoucherTypes.join(', ')}`) }]
                    };
                }
                // check if valid date is entered for each voucher, convert date property to Date object in the vouchers object
                for (const voucher of lstTargetVouchers) {
                    const voucherDate = typeof voucher.date === 'string' ? utility.Date.parse(voucher.date, 'yyyy-MM-dd') : undefined;
                    if (voucherDate === null || voucherDate === undefined) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: JSON.stringify(`Invalid date for voucher: ${voucher.date}`) }]
                        };
                    }
                    voucher.date = voucherDate;
                }
                // obtain list of ledgers under the primary group "Cash-in-Hand", "Bank Accounts", "Bank OD A/c", "Bank OCC A/c" for validation purposes
                let lstCashBankLedgers = (await queryCollection('Ledger', ['Name'], new Map([["fltrIsCashBankLedger", '$$IsEqual:$_PrimaryGroup:"Cash-in-Hand" OR $$IsEqual:$_PrimaryGroup:"Bank Accounts" OR $$IsEqual:$_PrimaryGroup:"Bank OD A/c" OR $$IsEqual:$_PrimaryGroup:"Bank OCC A/c"']]), args.targetCompany)).map(l => l.Name);
                // iterate through each bank allocation (first item of the accounting entry) and validate if amount totals to the parent accounting entry amount, and the ledger should have primary group as Bank Accounts
                for (const voucher of args.vouchers) {
                    // validate if the ledger of the first accounting entry is under the primary group "Cash-in-Hand", "Bank Accounts", "Bank OD A/c", "Bank OCC A/c"
                    if (!lstCashBankLedgers.includes(voucher.ledgerCashBank)) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: JSON.stringify(`cash bank ledger (${voucher.ledgerCashBank}) is not under the primary group "Cash-in-Hand", "Bank Accounts", "Bank OD A/c", "Bank OCC A/c" for voucher: ${voucher.date}`) }]
                        };
                    }
                    // validate if receipt is not debit (should be negative)
                    if (voucher.receiptAmount >= 0) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: JSON.stringify(`Receipt amount (${voucher.receiptAmount}) must be negative since it is debit`) }]
                        };
                    }
                    // validate if receiptAmount matches the total of bank allocations
                    const totalBankAllocationAmount = voucher.bankAllocations.reduce((sum, allocation) => sum + allocation.amount, 0) || 0;
                    if (totalBankAllocationAmount !== voucher.receiptAmount) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: JSON.stringify(`Total bank allocation amount (${totalBankAllocationAmount}) does not match the receipt amount (${voucher.receiptAmount}) for voucher: ${voucher.date}`) }]
                        };
                    }
                }
                // add receiptAmount, ledgerCashBank, and bankAllocations to each voucher under accountingEntry as first item of the array
                for (let i = 0; i < lstTargetVouchers.length; i++) {
                    lstTargetVouchers[i].accountingEntry.unshift({
                        ledgerName: args.vouchers[i].ledgerCashBank,
                        amount: args.vouchers[i].receiptAmount,
                        bankAllocations: args.vouchers[i].bankAllocations
                    });
                }
                // check if valid date is entered for instrumentdate in each voucher and convert it to the date if found
                for (const voucher of lstTargetVouchers) {
                    // iterate through each allocation under first accounting entry to check instrument date
                    for (const allocation of voucher.accountingEntry[0].bankAllocations || []) {
                        const instrumentDate = typeof allocation.instrumentDate === 'string' ? (utility.Date.parse(allocation.instrumentDate, 'yyyy-MM-dd') || undefined) : undefined;
                        allocation.instrumentDate = instrumentDate;
                    }
                }
                // validate if all the ledger names exist in the system before proceeding by iterating through individual vouchers and accountingEntry lines
                let lstLedgerNames = args.vouchers.map(v => v.accountingEntry.map(e => e.ledgerName)).flat();
                let invalidLedgerNames = await validateLedgers(lstLedgerNames, args.targetCompany);
                if (invalidLedgerNames.length > 0) {
                    return {
                        isError: true,
                        content: [{ type: 'text', text: JSON.stringify(`Invalid Ledger(s): ${invalidLedgerNames.join(', ')}`) }]
                    };
                }
                // iterate through each voucher and strip extra decimal places for accounting entry amounts
                for (const voucher of lstTargetVouchers) {
                    await stripExtraDecimalVoucherAmount(voucher);
                }
                // validate if the total of accounting entries sum to zero for each voucher
                for (const voucher of lstTargetVouchers) {
                    const isValid = await validateVoucherDebitCreditBalancing(voucher);
                    if (!isValid) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: JSON.stringify('accountingEntry Debit and Credit do not balance, amount must sum to zero') }]
                        };
                    }
                }
                let objVoucherInput = new Map();
                objVoucherInput.set('vouchers', lstTargetVouchers);
                if (args.targetCompany)
                    objVoucherInput.set('targetCompany', args.targetCompany);
                const result = await importMastersTransactions('voucher-receipt-payment-contra', objVoucherInput);
                return {
                    content: [{ type: 'text', text: JSON.stringify(result) }]
                };
            }
            catch (err) {
                return {
                    isError: true,
                    content: [{ type: 'text', text: JSON.stringify(err) }]
                };
            }
        });
        mcpServer.registerTool('voucher-payment', {
            title: 'Payment Voucher',
            description: `creates payment voucher(s) in Tally Prime`,
            inputSchema: {
                targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
                vouchers: z.array(z.object({
                    isoptional: z.boolean().optional().default(false).describe('indicates if the voucher is optional, to be used when user wants to be on safe side, if this option is set to true then notify user that they need to manually make it regular to effect the books of accounts'),
                    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('voucher date'),
                    voucherType: z.string().describe('voucher type validate using list-master tool with collection as vouchertype with parent as Payment'),
                    voucherNumber: z.string().optional().describe('voucher number for the voucher'),
                    narration: z.string().optional().describe('narration for the voucher'),
                    ledgerCashBank: z.string().describe('ledger under the primary group "Cash-in-Hand", "Bank Accounts", "Bank OD A/c", "Bank OCC A/c" validate it using list-master tool with collection as ledger'),
                    paymentAmount: z.number().describe('payment amount for the voucher, should always be positive since it is credit'),
                    bankAllocations: z.array(z.object({
                        instrumentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('instrument date, applicable for post dates cheque; defaults to the voucher date if not assigned'),
                        transactionType: z.enum(['ATM', 'Card', 'Cash', 'Cheque/DD', 'ECS', 'e-Fund Transfer', 'Electronic Cheque', 'Electronic DD/PO', 'UPI', 'Others']).describe('transaction type'),
                        virtualPaymentAddress: z.string().optional().describe('virtual payment address required for UPI transaction type'),
                        instrumentNumber: z.string().optional().describe('instrument number, like cheque number or DD number or UTR for NEFT / RTGS or other transaction reference number'),
                        bankName: z.string().describe('bank name').optional(),
                        amount: z.number().describe('amount for the bank allocation, positive for credit and negative for debit')
                    })).describe('bank allocations for the ledger entry. applicable only for the ledger with primary group of parent as Bank Accounts, Cash-in-Hand, Bank OD A/c, Bank OCC A/c'),
                    accountingEntry: z.array(z.object({
                        ledgerName: z.string().describe('ledger name validate it using list-master tool with collection as ledger'),
                        amount: z.number().describe('amount for the ledger, positive for credit and negative for debit, mostly it should be negative since it represents the debit portion of the voucher, except positive for rounding or adjustment or any other things')
                    })).min(1).describe('debit portion of accounting entries for the voucher, other than cash bank entries, for any debit side adjustment or discount kindly use positive amount, total of the amount of accounting entry and receipt amount should be zero')
                }))
            },
            annotations: {
                readOnlyHint: false,
                openWorldHint: false,
                destructiveHint: true,
                idempotentHint: false
            }
        }, async (args) => {
            try {
                let lstTargetVouchers = args.vouchers;
                // Validate voucher type exists in the system before proceeding by iterating through individual vouchers
                let lstVoucherTypeNames = lstTargetVouchers.map(v => v.voucherType);
                let lstInvalidVoucherTypes = await validateVoucherTypeParent(lstVoucherTypeNames, 'Payment', args.targetCompany);
                if (lstInvalidVoucherTypes.length > 0) {
                    return {
                        isError: true,
                        content: [{ type: 'text', text: JSON.stringify(`Invalid Voucher Type(s): ${lstInvalidVoucherTypes.join(', ')}`) }]
                    };
                }
                // check if valid date is entered for each voucher, convert date property to Date object in the vouchers object
                for (const voucher of lstTargetVouchers) {
                    const voucherDate = typeof voucher.date === 'string' ? utility.Date.parse(voucher.date, 'yyyy-MM-dd') : undefined;
                    if (voucherDate === null || voucherDate === undefined) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: JSON.stringify(`Invalid date for voucher: ${voucher.date}`) }]
                        };
                    }
                    voucher.date = voucherDate;
                }
                // obtain list of ledgers under the primary group "Cash-in-Hand", "Bank Accounts", "Bank OD A/c", "Bank OCC A/c" for validation purposes
                let lstCashBankLedgers = (await queryCollection('Ledger', ['Name'], new Map([["fltrIsCashBankLedger", '$$IsEqual:$_PrimaryGroup:"Cash-in-Hand" OR $$IsEqual:$_PrimaryGroup:"Bank Accounts" OR $$IsEqual:$_PrimaryGroup:"Bank OD A/c" OR $$IsEqual:$_PrimaryGroup:"Bank OCC A/c"']]), args.targetCompany)).map(l => l.Name);
                // iterate through each bank allocation (first item of the accounting entry) and validate if amount totals to the parent accounting entry amount, and the ledger should have primary group as Bank Accounts
                for (const voucher of args.vouchers) {
                    // validate if the ledger of the first accounting entry is under the primary group "Cash-in-Hand", "Bank Accounts", "Bank OD A/c", "Bank OCC A/c"
                    if (!lstCashBankLedgers.includes(voucher.ledgerCashBank)) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: JSON.stringify(`cash bank ledger (${voucher.ledgerCashBank}) is not under the primary group "Cash-in-Hand", "Bank Accounts", "Bank OD A/c", "Bank OCC A/c" for voucher: ${voucher.date}`) }]
                        };
                    }
                    // validate if payment is not credit (should be positive)
                    if (voucher.paymentAmount <= 0) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: JSON.stringify(`Payment amount (${voucher.paymentAmount}) must be positive since it is credit`) }]
                        };
                    }
                    // validate if receiptAmount matches the total of bank allocations
                    const totalBankAllocationAmount = voucher.bankAllocations.reduce((sum, allocation) => sum + allocation.amount, 0) || 0;
                    if (totalBankAllocationAmount !== voucher.paymentAmount) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: JSON.stringify(`Total bank allocation amount (${totalBankAllocationAmount}) does not match the payment amount (${voucher.paymentAmount}) for voucher: ${voucher.date}`) }]
                        };
                    }
                }
                // add receiptAmount, ledgerCashBank, and bankAllocations to each voucher under accountingEntry as first item of the array
                for (let i = 0; i < lstTargetVouchers.length; i++) {
                    lstTargetVouchers[i].accountingEntry.unshift({
                        ledgerName: args.vouchers[i].ledgerCashBank,
                        amount: args.vouchers[i].paymentAmount,
                        bankAllocations: args.vouchers[i].bankAllocations
                    });
                }
                // check if valid date is entered for instrumentdate in each voucher and convert it to the date if found
                for (const voucher of lstTargetVouchers) {
                    // iterate through each allocation under first accounting entry to check instrument date
                    for (const allocation of voucher.accountingEntry[0].bankAllocations || []) {
                        const instrumentDate = typeof allocation.instrumentDate === 'string' ? (utility.Date.parse(allocation.instrumentDate, 'yyyy-MM-dd') || undefined) : undefined;
                        allocation.instrumentDate = instrumentDate;
                    }
                }
                // validate if all the ledger names exist in the system before proceeding by iterating through individual vouchers and accountingEntry lines
                let lstLedgerNames = args.vouchers.map(v => v.accountingEntry.map(e => e.ledgerName)).flat();
                let invalidLedgerNames = await validateLedgers(lstLedgerNames, args.targetCompany);
                if (invalidLedgerNames.length > 0) {
                    return {
                        isError: true,
                        content: [{ type: 'text', text: JSON.stringify(`Invalid Ledger(s): ${invalidLedgerNames.join(', ')}`) }]
                    };
                }
                // iterate through each voucher and strip extra decimal places for accounting entry amounts
                for (const voucher of lstTargetVouchers) {
                    await stripExtraDecimalVoucherAmount(voucher);
                }
                // validate if the total of accounting entries sum to zero for each voucher
                for (const voucher of lstTargetVouchers) {
                    const isValid = await validateVoucherDebitCreditBalancing(voucher);
                    if (!isValid) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: JSON.stringify('accountingEntry Debit and Credit do not balance, amount must sum to zero') }]
                        };
                    }
                }
                let objVoucherInput = new Map();
                objVoucherInput.set('vouchers', lstTargetVouchers);
                if (args.targetCompany)
                    objVoucherInput.set('targetCompany', args.targetCompany);
                const result = await importMastersTransactions('voucher-receipt-payment-contra', objVoucherInput);
                return {
                    content: [{ type: 'text', text: JSON.stringify(result) }]
                };
            }
            catch (err) {
                return {
                    isError: true,
                    content: [{ type: 'text', text: JSON.stringify(err) }]
                };
            }
        });
        mcpServer.registerTool('voucher-contra', {
            title: 'Contra Voucher',
            description: `creates a contra voucher in Tally Prime used for transferring funds between cash and bank accounts`,
            inputSchema: {
                targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
                vouchers: z.array(z.object({
                    isoptional: z.boolean().optional().default(false).describe('indicates if the voucher is optional, to be used when user wants to be on safe side, if this option is set to true then notify user that they need to manually make it regular to effect the books of accounts'),
                    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('voucher date'),
                    voucherType: z.string().optional().default('Journal').describe('voucher type validate using list-master tool with collection as vouchertype'),
                    voucherNumber: z.string().optional().describe('voucher number for the voucher'),
                    narration: z.string().optional().describe('narration for the voucher'),
                    accountingEntry: z.array(z.object({
                        ledgerName: z.string().describe('ledger name validate it using list-master tool with collection as ledger'),
                        amount: z.number().describe('amount for the ledger, positive for credit and negative for debit')
                    })).min(2).max(2).describe('accounting entries for the voucher, two entries required, credit portion first and next debit portion, sum of amount should be zero')
                }))
            },
            annotations: {
                readOnlyHint: false,
                openWorldHint: false,
                destructiveHint: true,
                idempotentHint: false
            }
        }, async (args) => {
            try {
                let lstTargetVouchers = args.vouchers;
                // Validate voucher type exists in the system before proceeding by iterating through individual vouchers
                let lstVoucherTypeNames = lstTargetVouchers.map(v => v.voucherType);
                let lstInvalidVoucherTypes = await validateVoucherTypeParent(lstVoucherTypeNames, 'Contra', args.targetCompany);
                if (lstInvalidVoucherTypes.length > 0) {
                    return {
                        isError: true,
                        content: [{ type: 'text', text: JSON.stringify(`Invalid Voucher Type(s): ${lstInvalidVoucherTypes.join(', ')}`) }]
                    };
                }
                // check if valid date is entered for each voucher, convert date property to Date object in the vouchers object
                for (const voucher of lstTargetVouchers) {
                    const voucherDate = typeof voucher.date === 'string' ? utility.Date.parse(voucher.date, 'yyyy-MM-dd') : undefined;
                    if (voucherDate === null || voucherDate === undefined) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: JSON.stringify(`Invalid date for voucher: ${voucher.date}`) }]
                        };
                    }
                    voucher.date = voucherDate;
                }
                // validate if all the ledger names exist in the system before proceeding by iterating through individual vouchers and accountingEntry lines
                let lstLedgerNames = args.vouchers.map(v => v.accountingEntry.map(e => e.ledgerName)).flat();
                let invalidLedgerNames = await validateLedgers(lstLedgerNames, args.targetCompany);
                if (invalidLedgerNames.length > 0) {
                    return {
                        isError: true,
                        content: [{ type: 'text', text: JSON.stringify(`Invalid Ledger(s): ${invalidLedgerNames.join(', ')}`) }]
                    };
                }
                // obtain list of ledgers under the primary group "Cash-in-Hand", "Bank Accounts", "Bank OD A/c", "Bank OCC A/c" for validation purposes
                let lstCashBankLedgers = (await queryCollection('Ledger', ['Name'], new Map([["fltrIsCashBankLedger", '$$IsEqual:$_PrimaryGroup:"Cash-in-Hand" OR $$IsEqual:$_PrimaryGroup:"Bank Accounts" OR $$IsEqual:$_PrimaryGroup:"Bank OD A/c" OR $$IsEqual:$_PrimaryGroup:"Bank OCC A/c"']]), args.targetCompany)).map(l => l.Name);
                // check if valid date is entered for instrumentdate in each voucher and convert it to the date if found
                for (const voucher of lstTargetVouchers) {
                    // iterate through each allocation under first accounting entry to check instrument date
                    for (const allocation of voucher.accountingEntry[0].bankAllocations || []) {
                        const instrumentDate = typeof allocation.instrumentDate === 'string' ? (utility.Date.parse(allocation.instrumentDate, 'yyyy-MM-dd') || undefined) : undefined;
                        allocation.instrumentDate = instrumentDate;
                    }
                    // iterate through each allocation under second (last) accounting entry to check instrument date
                    for (const allocation of voucher.accountingEntry[1].bankAllocations || []) {
                        const instrumentDate = typeof allocation.instrumentDate === 'string' ? (utility.Date.parse(allocation.instrumentDate, 'yyyy-MM-dd') || undefined) : undefined;
                        allocation.instrumentDate = instrumentDate;
                    }
                }
                // check if the ledgers used in the vouchers are valid cash/bank ledgers
                for (const voucher of lstTargetVouchers) {
                    for (const entry of voucher.accountingEntry) {
                        if (!lstCashBankLedgers.includes(entry.ledgerName)) {
                            return {
                                isError: true,
                                content: [{ type: 'text', text: JSON.stringify(`Invalid Cash/Bank Ledger: ${entry.ledgerName}`) }]
                            };
                        }
                    }
                }
                // iterate through each voucher and strip extra decimal places for accounting entry amounts
                for (const voucher of lstTargetVouchers) {
                    await stripExtraDecimalVoucherAmount(voucher);
                }
                // validate if the total of accounting entries sum to zero for each voucher
                for (const voucher of lstTargetVouchers) {
                    const isValid = await validateVoucherDebitCreditBalancing(voucher);
                    if (!isValid) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: JSON.stringify('accountingEntry Debit and Credit do not balance, amount must sum to zero') }]
                        };
                    }
                }
                let objVoucherInput = new Map();
                objVoucherInput.set('vouchers', lstTargetVouchers);
                if (args.targetCompany)
                    objVoucherInput.set('targetCompany', args.targetCompany);
                const result = await importMastersTransactions('voucher-receipt-payment-contra', objVoucherInput);
                return {
                    content: [{ type: 'text', text: JSON.stringify(result) }]
                };
            }
            catch (err) {
                return {
                    isError: true,
                    content: [{ type: 'text', text: JSON.stringify(err) }]
                };
            }
        });
        registerVoucherSalesPurchase(mcpServer, 'Sales');
        registerVoucherSalesPurchase(mcpServer, 'Purchase');
    }
    return mcpServer;
}
function registerVoucherSalesPurchase(mcpServer, voucherParent) {
    const isSales = voucherParent === 'Sales';
    const toolName = isSales ? 'voucher-sales' : 'voucher-purchase';
    const partySide = isSales ? 'debit' : 'credit';
    const otherSide = isSales ? 'credit' : 'debit';
    mcpServer.registerTool(toolName, {
        title: `${voucherParent} Voucher`,
        description: `creates ${voucherParent.toLowerCase()} voucher(s) in Tally Prime as an item invoice when stock item lines are given (moves stock) or else as an accounting invoice (ledgers only), returns success count of created and / or altered records`,
        inputSchema: {
            targetCompany: z.string().optional().describe('optional company name. leave it blank or skip this to choose for default company. validate it using list-master tool with collection as company if specified'),
            vouchers: z.array(z.object({
                isoptional: z.boolean().optional().default(false).describe('indicates if the voucher is optional, to be used when user wants to be on safe side, if this option is set to true then notify user that they need to manually make it regular to effect the books of accounts'),
                date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('voucher date'),
                voucherType: z.string().describe(`voucher type validate using list-master tool with collection as vouchertype with parent as ${voucherParent}`),
                voucherNumber: z.string().optional().describe(isSales ? 'invoice number for the voucher' : 'voucher number for the voucher'),
                referenceNumber: z.string().optional().describe(isSales ? 'reference number, like customer purchase order number' : 'supplier invoice number'),
                referenceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe(isSales ? 'reference date' : 'supplier invoice date'),
                narration: z.string().optional().describe('narration for the voucher'),
                partyLedger: z.string().describe(`party ledger, usually under ${isSales ? 'Sundry Debtors' : 'Sundry Creditors'} (or a cash / bank ledger for a cash ${voucherParent.toLowerCase()}), validate it using list-master tool with collection as ledger`),
                partyAmount: z.number().describe(`invoice total for the party ledger, should always be ${isSales ? 'negative' : 'positive'} since it is ${partySide}`),
                billAllocations: z.array(z.object({
                    name: z.string().optional().describe('bill reference name, usually the invoice number; required for all bill types except On Account'),
                    billType: z.enum(['New Ref', 'Agst Ref', 'Advance', 'On Account']).describe('bill type, New Ref for a new invoice'),
                    creditPeriodDays: z.number().int().min(0).optional().describe('credit period in days for New Ref bills'),
                    amount: z.number().describe('amount for the bill allocation, positive for credit and negative for debit')
                })).optional().describe('bill-wise allocations for the party ledger, applicable only when the party ledger is maintained bill-by-bill; total must equal partyAmount'),
                accountingEntry: z.array(z.object({
                    ledgerName: z.string().describe(`ledger name like ${isSales ? 'sales' : 'purchase'} ledger, GST / tax ledgers, round off, validate it using list-master tool with collection as ledger`),
                    amount: z.number().describe(`amount for the ledger, positive for credit and negative for debit, mostly it should be ${isSales ? 'positive' : 'negative'} since it represents the ${otherSide} portion of the voucher, except for discount, rounding or adjustment`)
                })).optional().default([]).describe(`${otherSide} portion of accounting entries for the voucher, other than the party ledger and stock items, total of the amount of accounting entry, stock items and party amount should be zero`),
                inventoryEntry: z.array(z.object({
                    stockItem: z.string().describe('stock item name, validate it using list-master tool with collection as stockitem'),
                    quantity: z.number().positive().describe('quantity in the base unit of the stock item'),
                    rate: z.number().min(0).describe('rate per base unit, before discount and tax'),
                    discountPercent: z.number().min(0).max(100).optional().describe('optional discount percent on the line'),
                    godown: z.string().optional().default('Main Location').describe('godown (location) of the stock, validate it using list-master tool with collection as godown'),
                    ledgerName: z.string().describe(`${isSales ? 'sales' : 'purchase'} ledger the line amount is posted to, validate it using list-master tool with collection as ledger`)
                })).optional().describe(`optional stock item lines; when given the voucher is created in item invoice mode and stock ${isSales ? 'goes out of' : 'comes into'} the godown. line amount is quantity x rate less discount, which is ${isSales ? 'credit (positive)' : 'debit (negative)'} and counts towards the voucher total; put only tax, round off and other ledgers in accountingEntry`)
            }))
        },
        annotations: {
            readOnlyHint: false,
            openWorldHint: false,
            destructiveHint: true,
            idempotentHint: false
        }
    }, async (args) => {
        try {
            let lstTargetVouchers = args.vouchers;
            // Validate voucher type exists in the system and belongs to the expected parent
            let lstVoucherTypeNames = lstTargetVouchers.map(v => v.voucherType);
            let lstInvalidVoucherTypes = await validateVoucherTypeParent(lstVoucherTypeNames, voucherParent, args.targetCompany);
            if (lstInvalidVoucherTypes.length > 0) {
                return {
                    isError: true,
                    content: [{ type: 'text', text: JSON.stringify(`Invalid Voucher Type(s): ${lstInvalidVoucherTypes.join(', ')}`) }]
                };
            }
            // check if valid date and reference date is entered for each voucher, convert them to Date object
            for (const voucher of lstTargetVouchers) {
                const voucherDate = typeof voucher.date === 'string' ? utility.Date.parse(voucher.date, 'yyyy-MM-dd') : undefined;
                if (voucherDate === null || voucherDate === undefined) {
                    return {
                        isError: true,
                        content: [{ type: 'text', text: JSON.stringify(`Invalid date for voucher: ${voucher.date}`) }]
                    };
                }
                voucher.date = voucherDate;
                if (voucher.referenceDate !== undefined) {
                    const referenceDate = typeof voucher.referenceDate === 'string' ? utility.Date.parse(voucher.referenceDate, 'yyyy-MM-dd') : undefined;
                    if (referenceDate === null || referenceDate === undefined) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: JSON.stringify(`Invalid reference date for voucher: ${voucher.referenceDate}`) }]
                        };
                    }
                    voucher.referenceDate = referenceDate;
                }
            }
            for (const voucher of args.vouchers) {
                // a voucher needs at least one ledger or stock item line besides the party
                if (voucher.accountingEntry.length === 0 && (voucher.inventoryEntry ?? []).length === 0) {
                    return {
                        isError: true,
                        content: [{ type: 'text', text: JSON.stringify(`accountingEntry or inventoryEntry must have at least one line for voucher: ${voucher.voucherNumber ?? voucher.date}`) }]
                    };
                }
                // validate party amount side
                if (isSales ? voucher.partyAmount >= 0 : voucher.partyAmount <= 0) {
                    return {
                        isError: true,
                        content: [{ type: 'text', text: JSON.stringify(`Party amount (${voucher.partyAmount}) must be ${isSales ? 'negative' : 'positive'} since it is ${partySide}`) }]
                    };
                }
                // validate bill allocations, if any
                if (voucher.billAllocations !== undefined && voucher.billAllocations.length > 0) {
                    for (const billAllocation of voucher.billAllocations) {
                        if (billAllocation.billType !== 'On Account' && (billAllocation.name === undefined || billAllocation.name.trim() === '')) {
                            return {
                                isError: true,
                                content: [{ type: 'text', text: JSON.stringify(`Bill name is required for bill type ${billAllocation.billType} for voucher: ${voucher.voucherNumber ?? voucher.date}`) }]
                            };
                        }
                    }
                    const totalBillAllocationAmount = voucher.billAllocations.reduce((sum, allocation) => sum + Math.round(allocation.amount * 100), 0);
                    if (totalBillAllocationAmount !== Math.round(voucher.partyAmount * 100)) {
                        return {
                            isError: true,
                            content: [{ type: 'text', text: JSON.stringify(`Total bill allocation amount (${totalBillAllocationAmount / 100}) does not match the party amount (${voucher.partyAmount}) for voucher: ${voucher.voucherNumber ?? voucher.date}`) }]
                        };
                    }
                }
            }
            // add party ledger entry as the first item of accountingEntry (the template marks the first entry as party ledger)
            for (let i = 0; i < lstTargetVouchers.length; i++) {
                lstTargetVouchers[i].accountingEntry.unshift({
                    ledgerName: args.vouchers[i].partyLedger,
                    amount: args.vouchers[i].partyAmount,
                    billAllocations: args.vouchers[i].billAllocations
                });
            }
            // validate stock items and godowns of stock item lines, then fill in unit and signed line amount
            if (args.vouchers.some(v => (v.inventoryEntry ?? []).length > 0)) {
                const lstStockItems = await queryCollection('StockItem', ['Name', 'Unit'], new Map(), args.targetCompany);
                const lstGodowns = (await queryCollection('Godown', ['Name'], new Map(), args.targetCompany)).map(g => g.Name);
                const lstErrors = [];
                for (const voucher of lstTargetVouchers) {
                    for (const line of voucher.inventoryEntry ?? []) {
                        const objStockItem = lstStockItems.find(s => s.Name === line.stockItem);
                        if (!objStockItem)
                            lstErrors.push(`invalid stock item: ${line.stockItem}`);
                        else if (!objStockItem.Unit)
                            lstErrors.push(`stock item has no unit: ${line.stockItem}`);
                        if (!lstGodowns.includes(line.godown))
                            lstErrors.push(`invalid godown: ${line.godown}`);
                        line.unit = objStockItem?.Unit;
                        line.rate = Math.round(line.rate * 100) / 100;
                        const lineAmount = Math.round(line.quantity * line.rate * (100 - (line.discountPercent ?? 0))) / 100;
                        line.amount = isSales ? lineAmount : -lineAmount;
                    }
                }
                if (lstErrors.length > 0) {
                    return {
                        isError: true,
                        content: [{ type: 'text', text: JSON.stringify(lstErrors.join('; ')) }]
                    };
                }
            }
            // validate if all the ledger names exist in the system
            let lstLedgerNames = lstTargetVouchers.map(v => [...v.accountingEntry.map(e => e.ledgerName), ...(v.inventoryEntry ?? []).map(e => e.ledgerName)]).flat();
            let invalidLedgerNames = await validateLedgers(lstLedgerNames, args.targetCompany);
            if (invalidLedgerNames.length > 0) {
                return {
                    isError: true,
                    content: [{ type: 'text', text: JSON.stringify(`Invalid Ledger(s): ${invalidLedgerNames.join(', ')}`) }]
                };
            }
            // strip extra decimal places for accounting entry and bill allocation amounts
            for (const voucher of lstTargetVouchers) {
                await stripExtraDecimalVoucherAmount(voucher);
                for (const billAllocation of voucher.accountingEntry[0].billAllocations ?? []) {
                    billAllocation.amount = Math.round(billAllocation.amount * 100) / 100;
                }
            }
            // validate if the party, ledger and stock item lines sum to zero for each voucher
            for (const voucher of lstTargetVouchers) {
                const netDebitCredit = [...voucher.accountingEntry, ...(voucher.inventoryEntry ?? [])].reduce((sum, line) => sum + Math.round((line.amount ?? 0) * 100), 0);
                if (netDebitCredit !== 0) {
                    return {
                        isError: true,
                        content: [{ type: 'text', text: JSON.stringify(`Debit and Credit do not balance by ${netDebitCredit / 100} for voucher: ${voucher.voucherNumber ?? voucher.date}; party amount, accountingEntry and stock item line amounts (quantity x rate less discount) must sum to zero`) }]
                    };
                }
            }
            let objVoucherInput = new Map();
            objVoucherInput.set('vouchers', lstTargetVouchers);
            if (args.targetCompany)
                objVoucherInput.set('targetCompany', args.targetCompany);
            const result = await importMastersTransactions('voucher-sales-purchase', objVoucherInput);
            return {
                content: [{ type: 'text', text: JSON.stringify(result) }]
            };
        }
        catch (err) {
            return {
                isError: true,
                content: [{ type: 'text', text: JSON.stringify(err) }]
            };
        }
    });
}
//# sourceMappingURL=mcp.mjs.map