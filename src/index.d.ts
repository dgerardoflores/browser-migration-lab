export class MigrationExecutionError extends Error {
  stage?: string;
  cleanupError?: unknown;
  timeoutMs?: number;
}

export interface MigrationIssue {
  code: string;
  message: string;
  path?: string;
  recordIndex?: number;
  scenario?: string;
}
export type MigrationKey = IDBValidKey;
export interface OpenOptions {
  timeoutMs?: number;
  onBlocked?: (event: IDBVersionChangeEvent) => void;
  signal?: AbortSignal;
}
export function openDatabase(indexedDB: IDBFactory, name: string, version?: number | null,
  upgrade?: (db: IDBDatabase, transaction: IDBTransaction, event: IDBVersionChangeEvent) => void,
  options?: OpenOptions): Promise<IDBDatabase>;
export function readAll<T = unknown>(db: IDBDatabase, storeName: string, options?: {
  maxRecords?: number;
  signal?: AbortSignal;
}): Promise<T[]>;
export interface Page<T> {
  rows: T[];
  hasMore: boolean;
  nextKey?: IDBValidKey;
  keys?: IDBValidKey[];
}
export function readPage<T = unknown>(db: IDBDatabase, storeName: string, options?: {
  query?: IDBValidKey | IDBKeyRange;
  afterKey?: IDBValidKey;
  limit?: number;
  includeKeys?: boolean;
  keyRange?: Pick<typeof IDBKeyRange, 'lowerBound'>;
  signal?: AbortSignal;
}): Promise<Page<T>>;
export function compareIds<T>(before: readonly T[], after: readonly T[], key?: keyof T & string,
  indexedDB?: Pick<IDBFactory, 'cmp'>): MigrationIssue[];
export function checkRequiredFields<T>(rows: readonly T[], fields: readonly string[]): MigrationIssue[];
export function checkUnique<T>(rows: readonly T[], field: string): MigrationIssue[];
export function checkReferences<T>(rows: readonly T[], options: {
  field: string;
  targetIds: Iterable<IDBValidKey>;
  allowNull?: boolean;
  indexedDB?: Pick<IDBFactory, 'cmp'>;
}): MigrationIssue[];
export function compareFields<T>(before: readonly T[], after: readonly T[], options?: {
  key?: keyof T & string;
  fields?: readonly string[];
  equals?: (before: unknown, after: unknown) => boolean;
  indexedDB?: Pick<IDBFactory, 'cmp'>;
}): MigrationIssue[];

export interface StoreSchema {
  name: string;
  keyPath: string | string[] | null;
  autoIncrement: boolean;
  indexes: Array<{
    name: string;
    keyPath: string | string[];
    unique: boolean;
    multiEntry: boolean;
  }>;
}
export interface DatabaseSchema {
  version: number;
  stores: StoreSchema[];
}
export function inspectDatabase(indexedDB: IDBFactory, name: string, options?: {
  timeoutMs?: number;
}): Promise<DatabaseSchema | null>;
export function compareSchemas(actual: DatabaseSchema, expected: DatabaseSchema): MigrationIssue[];

export interface MigrationContext {
  indexedDB: IDBFactory;
  name: string;
  seed: number;
  scenario: string;
  fromVersion: number;
  toVersion: number;
  timeoutMs: number;
  signal: AbortSignal;
}
export type MigrationStage =
  | 'create' | 'inspect-before' | 'snapshot-before' | 'migrate' | 'inspect-after'
  | 'snapshot-after' | 'verify' | 'verify-rollback' | 'verify-schema' | 'migrate-repeat'
  | 'inspect-repeat' | 'snapshot-repeat' | 'verify-repeat-schema';
export interface MigrationStep {
  stage: MigrationStage;
  durationMs: number;
  status: 'passed' | 'failed';
}
export interface MigrationReport<T> {
  passed: boolean;
  scenario: string;
  fromVersion: number;
  toVersion: number;
  seed: number;
  durationMs: number;
  steps: MigrationStep[];
  beforeSchema: DatabaseSchema;
  afterSchema: DatabaseSchema;
  issues: MigrationIssue[];
  schemaIssues: MigrationIssue[];
  migrationError?: { name: string; message: string };
  before?: T;
  after?: T;
  afterRepeat?: T;
}
export interface MigrationOptions<T> {
  indexedDB?: IDBFactory;
  seed?: number;
  scenario?: string;
  fromVersion?: number;
  toVersion?: number;
  timeoutMs?: number;
  includeSnapshots?: boolean;
  expectedSchema?: DatabaseSchema;
  schemaCheck?: 'required' | 'version-only';
  expectedMigrationFailure?: boolean | ((error: unknown) => boolean);
  verifyIdempotent?: boolean;
  equalsSnapshot?: (before: T, after: T) => boolean;
  create: (context: MigrationContext) => void | Promise<void>;
  migrate: (context: MigrationContext) => void | Promise<void>;
  snapshot: (context: MigrationContext) => T | Promise<T>;
  verify: (before: T, after: T, context: MigrationContext) => MigrationIssue[] | Promise<MigrationIssue[]>;
  verifySchema?: (before: DatabaseSchema, after: DatabaseSchema, context: MigrationContext) =>
    MigrationIssue[] | Promise<MigrationIssue[]>;
}
export function runMigration<T = unknown>(options: MigrationOptions<T>): Promise<MigrationReport<T>>;

export type MigrationCase = Partial<Pick<MigrationOptions<unknown>,
  'scenario' | 'fromVersion' | 'toVersion' | 'seed' | 'expectedSchema' |
  'expectedMigrationFailure' | 'verifyIdempotent'>>;
export interface MigrationMatrixResult<T> {
  passed: boolean;
  results: Array<MigrationReport<T> | {
    passed: false;
    scenario: string;
    error: { name: string; message: string };
    stage?: string;
    cleanupError?: { name: string; message: string };
  }>;
  issues: MigrationIssue[];
}
export function runMigrationMatrix<T = unknown>(options: Omit<MigrationOptions<T>,
  'scenario' | 'fromVersion' | 'toVersion' | 'seed'> & { cases: MigrationCase[] }): Promise<MigrationMatrixResult<T>>;

export interface MigrationAdapter {
  versionScale: number;
  open(name: string, version: number, context: MigrationContext):
    Promise<{ db: IDBDatabase; close(): void }>;
}
export function nativeAdapter(open: (name: string, version: number, context: MigrationContext) =>
  IDBDatabase | Promise<IDBDatabase>): MigrationAdapter;

export interface SummaryOptions {
  sum?: readonly string[];
  pageSize?: number;
}
export interface StoreSummary {
  count: number;
  sums: Record<string, number>;
  fingerprint?: string;
  issues?: MigrationIssue[];
}
export function readSummary(db: IDBDatabase, store: string, options?: SummaryOptions & {
  keyRange?: Pick<typeof IDBKeyRange, 'lowerBound'>;
  signal?: AbortSignal;
  required?: readonly string[];
  fingerprint?: boolean | readonly string[];
}): Promise<StoreSummary>;

export interface SuiteStore {
  name: string;
  key?: string;
  fields?: readonly string[];
  required?: readonly string[];
  maxRecords?: number;
  summary?: SummaryOptions;
  optional?: boolean;
  preserve?: boolean;
}
export type SuiteSnapshot = Record<string, unknown[] | StoreSummary | null>;
export interface SuiteOptions {
  adapter: MigrationAdapter;
  indexedDB?: IDBFactory;
  keyRange?: Pick<typeof IDBKeyRange, 'lowerBound'>;
  stores: readonly SuiteStore[];
  fixtures: (context: MigrationContext & { version: number }) =>
    Record<string, readonly unknown[]> | Promise<Record<string, readonly unknown[]>>;
  allowEmpty?: boolean;
  verify?: (before: SuiteSnapshot, after: SuiteSnapshot, context: MigrationContext) =>
    MigrationIssue[] | Promise<MigrationIssue[]>;
}
export type SuiteRunOptions = Omit<MigrationOptions<SuiteSnapshot>,
  'indexedDB' | 'create' | 'migrate' | 'snapshot' | 'verify' | 'verifySchema' | 'equalsSnapshot' | 'schemaCheck'> & {
    schemaCheck?: 'fresh' | 'version-only';
  };
export function createMigrationSuite(options: SuiteOptions): {
  run(options?: SuiteRunOptions): Promise<MigrationReport<SuiteSnapshot>>;
};
