import type { IDBPDatabase } from 'idb';
import type { MigrationAdapter, MigrationContext } from '../index.js';

export function idbAdapter(
  open: (name: string, version: number, context: MigrationContext) => IDBPDatabase<any> | Promise<IDBPDatabase<any>>,
  unwrap: (database: IDBPDatabase<any>) => IDBDatabase
): MigrationAdapter;
