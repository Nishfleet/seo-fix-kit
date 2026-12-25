export interface LocaleOptions {
  locales?: string[];
  defaultLocale?: string;
  defaults?: string[];
}

export type PageFetcher = (url: string) => Promise<{ ok: boolean; text(): Promise<string> } | null | undefined>;

export interface LocaleConnection {
  id?: string | number | null;
  siteHost?: string;
  meta?: { locale?: string };
}

export interface ValidOp {
  pageUrl: string;
  key: string;
  value: string | null;
  issueIds?: string[];
}

export type CheckedOp = { ok: true; op: ValidOp; error?: undefined } | { ok: false; error: string; op?: undefined };
