// What a site sees of piogino-board (copied to dist/piogino-board.d.ts by build.mjs): the adapter it writes, the doc
// it saves, mountBoard. Keep in step with src/types.ts and src/index.tsx.

/** One of the site's own entries as a card. `ref` is the site's key ("artworks/mona-lisa"). */
export interface BoardEntry {
  ref: string;
  type: string;
  title: string;
  subtitle?: string | null;
  image?: string | null;
  /** the entry's own page: an http(s) address or a path of the site */
  url?: string | null;
}
export interface RelatedEntry { label: string; direction: 'out' | 'in' | 'both'; entry: BoardEntry }
export interface RelatedGroup { label: string; items: RelatedEntry[] }

export interface BoardAdapter {
  searchPlaceholder?: string;
  search?(q: string): Promise<BoardEntry[]>;
  related?(entry: BoardEntry): Promise<RelatedGroup[]>;
  refresh?(entries: BoardEntry[]): Promise<BoardEntry[]>;
  typeLabel?(type: string): string;
  typeColor?(type: string): string;
  upload?(file: File): Promise<string>;
}

/** The saved board: plain JSON, the same on every site. */
export interface BoardDoc {
  v: 1;
  nodes: unknown[];
  edges: unknown[];
  viewport?: { x: number; y: number; zoom: number };
  grid?: { show: boolean; snap: boolean };
}
export type Theme = 'light' | 'dark';

export interface MountOptions {
  doc?: BoardDoc | null;
  adapter?: BoardAdapter;
  theme?: Theme;
  readOnly?: boolean;
  onChange?(doc: BoardDoc): void;
  strings?: Record<string, unknown>;
  /** the file name of exports, without extension */
  name?: string;
}
export interface BoardHandle {
  getDoc(): BoardDoc;
  setTheme(theme: Theme): void;
  setReadOnly(readOnly: boolean): void;
  setDoc(doc: BoardDoc): void;
  destroy(): void;
}

export declare function mountBoard(el: HTMLElement, opts?: MountOptions): BoardHandle;
export declare function emptyDoc(): BoardDoc;
export declare function readDoc(d: unknown): BoardDoc;
