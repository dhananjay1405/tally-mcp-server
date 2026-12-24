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
    stockItemName: string;
    quantity: number;
    unit: string;
    rate: number;
    discountPercent?: number;
    amount: number;
    salesLedger: string;
    godownName?: string;
}

export interface VoucherSales extends VoucherAccounting {
    partyLedger: string;
    partyMailingName?: string;
    partyAddress?: string;
    partyCountry?: string;
    partyState?: string;
    partyGstRegistrationType?: string;
    partyGstin?: string;
    inventoryEntry: VoucherInventoryEntry[];
}
