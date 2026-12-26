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

export type FieldValue = string | null;
export type FieldValues = Record<string, FieldValue>;

export interface StatusError extends Error {
  status?: number;
}

export type FixRequest = (url: string, init?: RequestInit) => Promise<Response>;

export interface FixConnection<Meta = Record<string, unknown>, Credentials = Record<string, unknown>> {
  id?: string | number | null;
  provider?: string;
  siteHost: string;
  accountLabel?: string;
  meta: Meta;
  credentials: Credentials;
}

export interface FixTarget {
  id: string | number;
  kind?: string;
  label: string;
  adminUrl?: string;
  language?: string;
}

/** What an adapter's resolve answers: a target when ok, otherwise the reason (and any hand-edit hints) for the customer. */
export interface ResolveResult<Target> {
  ok: boolean;
  target?: Target;
  reason?: string;
  [extra: string]: unknown;
}

export interface PrecheckResult {
  ok: boolean;
  code?: string;
  error?: string;
}

export interface PublishOptions {
  publish?: boolean;
  publishAll?: boolean;
  rollback?: boolean;
}

export interface FixChange<Target = FixTarget> {
  pageUrl: string;
  key: string;
  before: FieldValue;
  after: FieldValue;
  requested?: FieldValue;
  stored?: FieldValue;
  issueIds: string[];
  target: Target;
}

export interface ApplyOptions extends PublishOptions {
  expectedBefore?: import("./ops.js").ExpectedRow[] | Record<string, unknown>;
  saveSnapshot?: (changes: FixChange[]) => unknown;
  sleep?: (ms: number) => Promise<unknown>;
}

export interface FixAdapter<Connection = FixConnection, Target = FixTarget> {
  provider: string;
  label: string;
  supportedKeys(connection: Connection, target: Target): string[];
  resolve(connection: Connection, pageUrl: string): Promise<ResolveResult<Target>>;
  read(connection: Connection, target: Target, keys: string[]): Promise<FieldValues>;
  /** Where the platform has a version check, read keeps the version on the target and write sends it, throwing versionConflict before writing anything if the page moved on. */
  write(connection: Connection, target: Target, values: FieldValues): Promise<unknown>;
  /** Plain words, with the steps to finish, when undo can't put the live page back; null when it can. Checks the published page. */
  undoLimit?(
    connection: Connection,
    target: Target,
    changes: FixChange<Target>[],
    options?: { publish: boolean }
  ): Promise<string | null>;
  handEdit?(op: ValidOp, target: Target): Record<string, unknown> | null | undefined;
  precheck?(connection: Connection, options: PublishOptions, targets: Target[]): Promise<PrecheckResult>;
  afterApply?(connection: Connection, targets: Target[], options: PublishOptions): Promise<unknown>;
  rateLimitWaitMs?(): number;
}

export interface PreviewRow<Target = FixTarget> {
  pageUrl: string;
  key: string;
  label: string;
  before: FieldValue;
  after: FieldValue;
  changed: boolean;
  issueIds: string[];
  target: Target;
}

export interface BatchFailure {
  ok?: boolean;
  status?: number;
  code?: string;
  rateLimited?: boolean;
  error?: string;
}

export interface PreviewResult extends BatchFailure {
  rows: PreviewRow[];
  unsupported: Record<string, unknown>[];
}

export interface ApplyResult extends BatchFailure {
  ok: boolean;
  invalid?: Record<string, unknown>[];
  unsupported?: Record<string, unknown>[];
  unknownKeys?: unknown;
  conflicts?: { pageUrl: string; key: string; expected: unknown; current: FieldValue }[];
  signInRefused?: boolean;
  publishHeld?: boolean;
  noop?: boolean;
  changes?: FixChange[];
  rolledBack?: boolean;
  restoreErrors?: { pageUrl: string; error: string }[];
  afterApply?: unknown;
  heldKinds?: string[];
}

export interface RollbackResult {
  ok: boolean;
  publishHeld?: string;
  stillLive?: (FixChange & { reason: string })[];
  rateLimited?: boolean;
  error?: string;
  restored: FixChange[];
  alreadyRestored: FixChange[];
  changedSince: (FixChange & { current: FieldValue })[];
  failed: (FixChange & { error: string })[];
  afterApply: unknown;
}
