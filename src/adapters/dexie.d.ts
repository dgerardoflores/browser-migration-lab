import type { MigrationAdapter, MigrationContext } from '../index.js';

export interface DexieConnection {
  open(): Promise<unknown>;
  backendDB(): IDBDatabase;
  close(): unknown;
}
export function dexieAdapter(create: (name: string, version: number, context: MigrationContext) =>
  DexieConnection | Promise<DexieConnection>): MigrationAdapter;
