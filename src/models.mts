export interface ModelPullReportOutputFieldInfo {
    name: string;
    datatype: string;
}

export interface ModelPullReportInputInfo {
    name: string;
    datatype: string;
    validation_regex?: string;
    validation_message?: string;
}

export interface ModelPullResponse {
    data: any | undefined;
    error?: string;
}

export interface ModelPullReportInfo {
    name: string;
    input: ModelPullReportInputInfo[];
    output: ModelPullReportOutputFieldInfo[];
}

export interface TallyStaticVariable {
    name: string;
    value: string;
}

export interface TallyFieldDefinition {
    name: string;
    datatype: string;
    expression?: string;
    description?: string;
}

export interface TallyFilterDefinition {
    name: string;
    expression: string;
}

export interface TallyCollectionDefinition {
    collection: string;
    description?: string;
    fields: TallyFieldDefinition[];
}

export interface TallyActionVariableDefinition {
    name: string;
    value: string;
}

export interface TallyActionDefinition {
    targetReport: string;
    variables: TallyActionVariableDefinition[];
}

export interface CreateUpdateDeleteStatus {
    created?: number;
    altered?: number;
    deleted?: number;
    combined?: number;
    ignored?: number;
    cancelled?: number;
    exceptions?: number;
}

export interface VoucherAccountingEntry {
    ledgerName: string;
    amount: number;
    bankAllocations?: VoucherBankAllocation[];
    billAllocations?: VoucherBillAllocation[];
}

export interface VoucherBillAllocation {
    name?: string;
    billType: string;
    creditPeriodDays?: number;
    amount: number;
}

export interface VoucherBankAllocation {
    amount: number;
    instrumentDate?: string | Date;
    transactionType?: string;
    instrumentNumber?: string;
    bankName?: string;
    virtualPaymentAddress?: string;
}

export interface VoucherBase {
    date: string | Date;
    voucherType: string;
    voucherNumber?: string;
    narration?: string;
}

export interface VoucherAccounting extends VoucherBase {
    accountingEntry: VoucherAccountingEntry[];
}

export interface VoucherInventoryEntry {
    stockItem: string;
    quantity: number;
    rate: number;
    discountPercent?: number;
    godown: string;
    ledgerName: string;
    unit?: string;
    amount?: number;
}

export interface VoucherInvoiceAccounting extends VoucherAccounting {
    partyLedger: string;
    inventoryEntry?: VoucherInventoryEntry[];
    referenceNumber?: string;
    referenceDate?: string | Date;
}
