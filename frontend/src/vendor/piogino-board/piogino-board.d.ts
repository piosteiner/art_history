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
  /** when it was, in years (1889.4; negative = BCE) — timelines place cards by it */
  start?: number | null;
  end?: number | null;
  /** a timeline row it belongs in ("Avery" for Avery's stops); else its kind */
  lane?: string | null;
}
export interface RelatedEntry {
  label: string;
  direction: 'out' | 'in' | 'both';
  entry: BoardEntry;
  /** layout "rows": 0 = beside the card, −1 above, 1 below; order within the row */
  row?: number;
  order?: number;
  /** false: no line to the card asked */
  link?: boolean;
}
/** `via`: a second entry — the line runs from `from` to the middle of the line between `to` and `via` (a child to its two parents) */
export interface RelatedLink { from: string; to: string; label?: string; arrow?: boolean; dash?: 'solid' | 'dashed' | 'dotted'; via?: string }
export interface RelatedGroup {
  label: string;
  items: RelatedEntry[];
  layout?: 'ring' | 'rows' | 'grid' | 'chain';
  /** lines among the group's entries (refs), drawn when both ends are on the board */
  links?: RelatedLink[];
  note?: string;
}

export interface BoardAdapter {
  searchPlaceholder?: string;
  /** the label of the button that opens the search ("Add artworks, artists, places…") */
  addLabel?: string;
  search?(q: string): Promise<BoardEntry[]>;
  related?(entry: BoardEntry): Promise<RelatedGroup[]>;
  refresh?(entries: BoardEntry[]): Promise<BoardEntry[]>;
  typeLabel?(type: string): string;
  typeColor?(type: string): string;
  upload?(file: File): Promise<string>;
  /** years of entries without `start` (a timeline's "Arrange") */
  dates?(entries: BoardEntry[]): Promise<Record<string, { start: number | null; end: number | null }>>;
  /** where a dated card sits on a timeline when "Arrange" places it: its left edge on its start (default), or its middle on
   *  the middle of its span — a life from birth to death */
  timeAnchor?(entry: BoardEntry): 'start' | 'middle';
  /** the links known between these entries ("Connect the cards") */
  links?(entries: BoardEntry[]): Promise<RelatedLink[]>;
  /** a picture only the person looking may see, for a card that has none of its own (a private reference image): shown
   *  on their screen, loaded with their login (CORS with credentials), never saved into the board, left out of exports */
  ownImage?(entry: BoardEntry): string | null;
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
export interface Peer { id: string; name: string; color: string }
export type LiveStatus = 'connecting' | 'live' | 'offline' | 'closed';
export interface LiveOptions {
  /** the site's WebSocket address for this board (its server runs board-live.js) */
  url: string;
  onStatus?(status: LiveStatus, peers: Peer[]): void;
}

export interface MountOptions {
  doc?: BoardDoc | null;
  adapter?: BoardAdapter;
  theme?: Theme;
  readOnly?: boolean;
  onChange?(doc: BoardDoc): void;
  strings?: Record<string, unknown>;
  /** the file name of exports, without extension */
  name?: string;
  /** editing together; while live, the server saves the board — the site's own saving should rest */
  live?: LiveOptions;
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
