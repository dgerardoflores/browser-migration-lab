import type { BrowserContext, Page } from '@playwright/test';

export function withMigrationTabs<T>(options: { context: BrowserContext; url: string },
  run: (tabs: { first: Page; second: Page }) => T | Promise<T>): Promise<T>;
export function holdDatabase(page: Page, options: { name: string; version: number; timeoutMs?: number }): Promise<{
  waitForVersionChange(): Promise<{ oldVersion: number; newVersion: number | null }>;
  release(): Promise<void>;
}>;
export function checkBlockedUpgrade(options: {
  context: BrowserContext;
  url: string;
  fromVersion?: number;
  toVersion?: number;
  timeoutMs?: number;
  prepare?: (options: { page: Page; name: string; version: number }) => void | Promise<void>;
}): Promise<{
  blocked: boolean;
  change: { oldVersion: number; newVersion: number | null };
  version: number;
}>;
