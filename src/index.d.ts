export interface MigrationIssue { code: string; message: string }
export interface OpenOptions {
  timeoutMs?: number;
  onBlocked?: (event: IDBVersionChangeEvent) => void;
}
export function openDatabase(indexedDB: IDBFactory, name: string, version?: number | null,
  upgrade?: (db: IDBDatabase, transaction: IDBTransaction, event: IDBVersionChangeEvent) => void,
  options?: OpenOptions): Promise<IDBDatabase>;
export function readAll<T = unknown>(db: IDBDatabase, storeName: string): Promise<T[]>;
export function compareIds<T>(before: readonly T[], after: readonly T[], key?: keyof T): MigrationIssue[];
export interface MigrationContext {
  indexedDB: IDBFactory;
  name: string;
  seed: number;
  timeoutMs: number;
}
export interface MigrationReport<T> {
  passed: boolean;
  seed: number;
  before: T;
  after: T;
  issues: MigrationIssue[];
}
export function runMigration<T>(options: {
  indexedDB?: IDBFactory;
  seed?: number;
  timeoutMs?: number;
  create: (context: MigrationContext) => void | Promise<void>;
  migrate: (context: MigrationContext) => void | Promise<void>;
  snapshot: (context: MigrationContext) => T | Promise<T>;
  verify: (before: T, after: T) => MigrationIssue[] | Promise<MigrationIssue[]>;
}): Promise<MigrationReport<T>>;
