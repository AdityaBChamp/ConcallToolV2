export type ColKey =
  | "ticker"
  | "company"
  | "sector"
  | "mcap"
  | "pe"
  | "ltp"
  | "earn"
  | "concall"
  | "deltaEarn"
  | "deltaCall";

export interface ColumnDef {
  key: ColKey;
  label: string;
  always?: boolean;
}

export const COLUMNS: ColumnDef[] = [
  { key: "ticker", label: "Ticker", always: true },
  { key: "company", label: "Company" },
  { key: "sector", label: "Sector" },
  { key: "mcap", label: "MCap" },
  { key: "pe", label: "PE" },
  { key: "ltp", label: "LTP" },
  { key: "earn", label: "Earn" },
  { key: "concall", label: "Concall" },
  { key: "deltaEarn", label: "Δ earn %" },
  { key: "deltaCall", label: "Δ call %" },
];

export type ColumnVisibility = Record<ColKey, boolean>;

export const DEFAULT_VISIBILITY: ColumnVisibility = {
  ticker: true,
  company: true,
  sector: true,
  mcap: true,
  pe: true,
  ltp: true,
  earn: true,
  concall: true,
  deltaEarn: true,
  deltaCall: true,
};
