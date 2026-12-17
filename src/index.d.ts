export interface MigrationIssue {
  code: string;
  message: string;
  path?: string;
  recordIndex?: number;
}
export type MigrationKey = string | number | boolean;
export interface OpenOptions {
  timeoutMs?: number;
  onBlocked?: (event: IDBVersionChangeEvent) => void;
}
export function openDatabase(indexedDB: IDBFactory, name: string, version?: number | null,
  upgrade?: (db: IDBDatabase, transaction: IDBTransaction, event: IDBVersionChangeEvent) => void,
  options?: OpenOptions): Promise<IDBDatabase>;
export function readAll<T = unknown>(db: IDBDatabase, storeName: string): Promise<T[]>;
export function compareIds<T>(before: readonly T[], after: readonly T[], key?: keyof T): MigrationIssue[];
export function checkRequiredFields<T>(rows: readonly T[], fields: readonly string[]): MigrationIssue[];
export function checkUnique<T>(rows: readonly T[], field: string): MigrationIssue[];
export function checkReferences<T>(rows: readonly T[], options: {
  field: string;
  targetIds: Iterable<MigrationKey>;
  allowNull?: boolean;
}): MigrationIssue[];
export function compareFields<T>(before: readonly T[], after: readonly T[], options?: {
  key?: keyof T & string;
  fields?: readonly string[];
  equals?: (before: unknown, after: unknown) => boolean;
}): MigrationIssue[];
export interface MigrationContext {
  indexedDB: IDBFactory;
  name: string;
  seed: number;
  scenario: string;
  fromVersion: number;
  toVersion: number;
  timeoutMs: number;
}
export interface MigrationStep {
  stage: 'create' | 'snapshot-before' | 'migrate' | 'snapshot-after' | 'verify';
  durationMs: number;
}
export interface MigrationReport<T> {
  passed: boolean;
  scenario: string;
  fromVersion: number;
  toVersion: number;
  seed: number;
  durationMs: number;
  steps: MigrationStep[];
  before: T;
  after: T;
  issues: MigrationIssue[];
}
export function runMigration<T>(options: {
  indexedDB?: IDBFactory;
  seed?: number;
  scenario?: string;
  fromVersion?: number;
  toVersion?: number;
  timeoutMs?: number;
  create: (context: MigrationContext) => void | Promise<void>;
  migrate: (context: MigrationContext) => void | Promise<void>;
  snapshot: (context: MigrationContext) => T | Promise<T>;
  verify: (before: T, after: T, context: MigrationContext) => MigrationIssue[] | Promise<MigrationIssue[]>;
}): Promise<MigrationReport<T>>;
