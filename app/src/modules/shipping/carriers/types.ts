export interface Party {
  name: string;
  nameKana?: string;
  postalCode: string;
  address1: string;
  address2?: string;
  phone: string;
}

export interface ShipmentRecord {
  orderRef: string;
  recipient: Party;
  sender: Party;
  itemName: string;
  shipDate: string;
  deliveryDate?: string;
  deliveryTime?: "morning" | "12-14" | "14-16" | "16-18" | "18-20" | "19-21";
  temperature: "normal" | "refrigerated" | "frozen";
  quantity?: number;
  note?: string;
}

export interface CarrierCsv {
  filename: string;
  content: string;
  encoding: "shift_jis" | "utf-8";
}

export interface TrackingRow {
  orderRef: string;
  trackingNumber: string;
}

export interface CarrierError {
  orderRef: string;
  field: string;
  message: string;
}

export type CarrierResult = { ok: true; value: CarrierCsv } | { ok: false; errors: CarrierError[] };

export interface YamatoOptions {
  invoiceType?: "0" | "2" | "5";
  billingCustomerCode?: string;
  fareManagementNumber?: string;
}

export interface SagawaOptions {
  customerCode?: string;
  senderCode?: string;
}

export interface JapanPostOptions {
  productType?: string;
}
