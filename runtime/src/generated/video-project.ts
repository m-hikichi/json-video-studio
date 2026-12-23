/* eslint-disable */
/**
 * Generated from schemas/video-project.schema.json.
 * Do not edit by hand; run `npm run generate:types`.
 */

export type Identifier = string;
export type Color = string;
export type LocalPath = string;
export type Rights = {
  [k: string]: any;
} & {
  status: 'owned' | 'licensed' | 'public-domain' | 'unknown';
  license?: string;
  author?: string;
  source?: string;
  attribution?: string;
};
export type Scene = {
  id: Identifier;
  speakerId?: Identifier;
  text?: string;
  subtitle?: string;
  /**
   * Explicit synthesis text; overrides the project pronunciation dictionary without changing displayed text or subtitles.
   */
  speechText?: string;
  audioAssetId?: Identifier;
  sfxAssetId?: Identifier;
  durationMs?: number;
  holdAfterMs?: number;
  visual: SceneVisual;
} & Scene1;
export type SceneVisual =
  | TitleVisual
  | BulletsVisual
  | SplitVisual
  | MediaVisual
  | CodeVisual
  | QuoteVisual
  | MetricVisual
  | OutroVisual
  | FlowVisual
  | TableVisual
  | StatementVisual
  | SlideVisual
  | DiagramVisual
  | NestVisual
  | TimelineVisual
  | BoardVisual;
export type MetricVisual = {
  type: 'metric';
  variant: 'number' | 'bar' | 'line';
  label: string;
  value?: string;
  /**
   * @minItems 1
   * @maxItems 12
   */
  values?: number[];
  /**
   * @minItems 1
   * @maxItems 12
   */
  labels?: string[];
} & MetricVisual1;
export type MetricVisual1 =
  | {
      variant?: 'number';
      value: string;
      [k: string]: any;
    }
  | {
      variant?: 'bar' | 'line';
      /**
       * @minItems 1
       * @maxItems 12
       */
      values: number[];
      [k: string]: any;
    };
export type SlideBlock =
  | {
      kind: 'text';
      span?: BlockSpan;
      label?: string;
      heading?: string;
      text: string;
      emphasis?: EmphasisTerms;
    }
  | {
      kind: 'callout';
      span?: BlockSpan;
      text: string;
      emphasis?: EmphasisTerms;
    }
  | {
      kind: 'table';
      span?: BlockSpan;
      heading?: string;
      labelHeader?: string;
      /**
       * @minItems 1
       * @maxItems 6
       */
      columns: string[];
      /**
       * @minItems 1
       * @maxItems 8
       */
      rows: {
        label: string;
        /**
         * @minItems 1
         * @maxItems 6
         */
        cells: string[];
      }[];
      highlightRows?: HighlightIndexes;
      highlightColumns?: HighlightIndexes;
      note?: string;
    }
  | {
      kind: 'cards';
      span?: BlockSpan;
      /**
       * @minItems 1
       * @maxItems 4
       */
      items: {
        title: string;
        body: string;
        note?: string;
      }[];
      highlight?: HighlightIndexes;
    }
  | {
      kind: 'kpis';
      span?: BlockSpan;
      /**
       * @minItems 1
       * @maxItems 4
       */
      items: {
        label: string;
        value: string;
        note?: string;
      }[];
      highlight?: HighlightIndexes;
    }
  | {
      kind: 'list';
      span?: BlockSpan;
      heading?: string;
      /**
       * @minItems 1
       * @maxItems 6
       */
      items: string[];
      highlight?: HighlightIndexes;
    }
  | {
      kind: 'steps';
      span?: BlockSpan;
      /**
       * @minItems 2
       * @maxItems 6
       */
      items: {
        title: string;
        detail?: string;
      }[];
      highlight?: HighlightIndexes;
      /**
       * Label drawn before each step title: number (default: 1, 2, 3), chapter (第1章 …) or none.
       */
      numbering?: 'number' | 'chapter' | 'none';
    }
  | {
      kind: 'code';
      span?: BlockSpan;
      heading?: string;
      code: string;
      /**
       * @maxItems 24
       */
      highlightLines?: number[];
    }
  | {
      kind: 'image';
      span?: BlockSpan;
      heading?: string;
      assetId: Identifier;
      caption?: string;
    };
/**
 * Width in a 12-column grid.
 */
export type BlockSpan = number;
/**
 * Exact substrings of the block text to emphasize.
 *
 * @maxItems 8
 */
export type EmphasisTerms = string[];
/**
 * Zero-based item indexes to emphasize; the other items are dimmed.
 *
 * @maxItems 8
 */
export type HighlightIndexes = number[];
export type BoardElement =
  | {
      id?: Identifier;
      /**
       * The element appears when the scene's show reaches this number (default 0: visible from the start).
       */
      step?: number;
      kind: 'text';
      text: string;
      size?: 'small' | 'normal' | 'large' | 'huge';
      tone?: 'ink' | 'accent' | 'main' | 'sub' | 'good' | 'bad';
    }
  | {
      id?: Identifier;
      /**
       * The element appears when the scene's show reaches this number (default 0: visible from the start).
       */
      step?: number;
      kind: 'icon';
      icon: BoardIcon;
      label?: string;
      detail?: string;
      tone?: 'ink' | 'accent' | 'main' | 'sub' | 'good' | 'bad';
      size?: 'normal' | 'large';
    }
  | {
      id?: Identifier;
      /**
       * The element appears when the scene's show reaches this number (default 0: visible from the start).
       */
      step?: number;
      kind: 'card';
      title: string;
      icon?: BoardIcon;
      detail?: string;
      /**
       * @minItems 1
       * @maxItems 4
       */
      lines?: string[];
      tone?: 'ink' | 'accent' | 'main' | 'sub' | 'good' | 'bad';
    }
  | {
      id?: Identifier;
      /**
       * The element appears when the scene's show reaches this number (default 0: visible from the start).
       */
      step?: number;
      kind: 'arrow';
      label?: string;
      direction?: 'right' | 'left' | 'both' | 'down';
      tone?: 'ink' | 'accent' | 'main' | 'sub' | 'good' | 'bad';
    }
  | {
      id?: Identifier;
      /**
       * The element appears when the scene's show reaches this number (default 0: visible from the start).
       */
      step?: number;
      kind: 'list';
      mark?: 'check' | 'cross' | 'number' | 'dot';
      /**
       * @minItems 1
       * @maxItems 6
       */
      items: {
        text: string;
        /**
         * The element appears when the scene's show reaches this number (default 0: visible from the start).
         */
        step?: number;
      }[];
    }
  | {
      id?: Identifier;
      /**
       * The element appears when the scene's show reaches this number (default 0: visible from the start).
       */
      step?: number;
      kind: 'bars';
      /**
       * @minItems 1
       * @maxItems 5
       */
      items: {
        label: string;
        value: number;
        text: string;
        tone?: 'ink' | 'accent' | 'main' | 'sub' | 'good' | 'bad';
        /**
         * The element appears when the scene's show reaches this number (default 0: visible from the start).
         */
        step?: number;
      }[];
    }
  | {
      id?: Identifier;
      /**
       * The element appears when the scene's show reaches this number (default 0: visible from the start).
       */
      step?: number;
      kind: 'code';
      code: string;
      label?: string;
    }
  | {
      id?: Identifier;
      /**
       * The element appears when the scene's show reaches this number (default 0: visible from the start).
       */
      step?: number;
      kind: 'image';
      assetId: Identifier;
      caption?: string;
      /**
       * Set false for a drawing on the board's own colour, so it sits on the board without an outline (default true).
       */
      frame?: boolean;
    };
export type BoardIcon =
  | 'person'
  | 'robot'
  | 'chat'
  | 'file'
  | 'folder'
  | 'laptop'
  | 'box'
  | 'video'
  | 'voice'
  | 'eye'
  | 'check'
  | 'cross'
  | 'gear'
  | 'image'
  | 'clock'
  | 'coin'
  | 'search'
  | 'repeat'
  | 'warning'
  | 'key'
  | 'list'
  | 'plug';
export type Scene1 =
  | {
      audioAssetId: Identifier;
      [k: string]: any;
    }
  | {
      speakerId: Identifier;
      text: string;
      [k: string]: any;
    }
  | {
      durationMs: number;
      [k: string]: any;
    };

/**
 * Authoring contract for json-video/v1. All asset paths are local and relative to the project file.
 */
export interface JSONVideoStudioProject {
  schemaVersion: '1.0.0';
  meta: Meta;
  canvas: Canvas;
  theme: Theme;
  /**
   * @maxItems 500
   */
  assets: Asset[];
  /**
   * @maxItems 20
   */
  speakers: Speaker[];
  /**
   * @minItems 1
   * @maxItems 100
   */
  sections: Section[];
  navigation?: Navigation;
  audio?: AudioMix;
  /**
   * @maxItems 200
   */
  pronunciations?: {
    term: string;
    reading: string;
  }[];
  thumbnail: Thumbnail;
  outputs: Outputs;
  policies: Policies;
}
export interface Meta {
  id: Identifier;
  title: string;
  description?: string;
  language: 'ja-JP';
}
export interface Canvas {
  preset: 'youtube-1080p';
  fps: 30;
}
export interface Theme {
  backgroundColor: Color;
  foregroundColor: Color;
  accentColor: Color;
  /**
   * v0.1 uses the Noto Sans CJK JP family bundled in the Docker image so resolved and rendered output use the same locked font.
   */
  fontFamily: 'Noto Sans CJK JP';
  spacing?: 'compact' | 'comfortable';
  subtitleStyle?: SubtitleStyle;
  frame?: Frame;
}
export interface SubtitleStyle {
  fontSize?: number;
  maxLines?: 1 | 2;
  backgroundColor?: Color;
  color?: Color;
  /**
   * auto (default) splits a subtitle that does not fit one line into sentence cues timed to the narration; none always shows the whole subtitle.
   */
  split?: 'auto' | 'none';
}
/**
 * Slide-deck frame: gradient background, white content card, footer with logo, footer text and page number, chapter chips and progress line at the bottom, and a cover layout for title/outro visuals. Colors come from palette (brand-neutral defaults). style board: a cream board over a blurred backdrop, outlined subtitles and numbered section cards; use with board/title/outro visuals.
 */
export interface Frame {
  style: 'deck' | 'board';
  /**
   * Frame colors. Omitted keys fall back to neutral defaults.
   */
  palette?: {
    gradientStart?: Color;
    gradientEnd?: Color;
    primary?: Color;
    dark?: Color;
    light?: Color;
    text?: Color;
    marker?: Color;
  };
  footerLogoAssetId?: Identifier;
  coverLogoAssetId?: Identifier;
  coverMarkAssetId?: Identifier;
  footerText?: string;
  coverCaption?: string;
  /**
   * Bottom chrome of the deck frame. full (default) = logo/footer text, chapter chips and page number; progress = only the thin progress line, and the content card and subtitle get the freed space; none = no chrome.
   */
  footer?: 'full' | 'progress' | 'none';
  /**
   * board only. sides: the talking speaker's face appears beside the subtitle (first speaker left, second right), and everyone stands on title and outro scenes and the thumbnail. none (default): no characters.
   */
  characters?: 'none' | 'sides';
}
export interface Asset {
  id: Identifier;
  type: 'image' | 'video' | 'audio' | 'font';
  path: LocalPath;
  rights: Rights;
}
export interface Speaker {
  id: Identifier;
  displayName: string;
  voice?: IrodoriVoice;
  volume?: number;
  speed?: number;
  /**
   * Picture of this speaker, drawn when theme.frame.characters is sides. Any image works; a transparent background looks best.
   */
  character?: {
    assetId: Identifier;
    /**
     * Same picture with the mouth open; alternated while the speaker talks.
     */
    speakingAssetId?: string;
  };
}
export interface IrodoriVoice {
  provider: 'irodori';
  /**
   * Bundled voice: zundamon (default), metan or tsumugi. Not combined with referenceAssetId.
   */
  voice?: string;
  /**
   * Audio asset whose voice is imitated instead of a bundled voice. Only with the consent of the person speaking.
   */
  referenceAssetId?: string;
  /**
   * Delivery in words, for example: 落ち着いた、はきはきした話し方。
   */
  style?: string;
  /**
   * Another seed gives another take of the same line. Default 0.
   */
  seed?: number;
  /**
   * Above 1.2 the model may drop the end of a sentence.
   */
  speedScale?: number;
  volumeScale?: number;
}
export interface Section {
  id: Identifier;
  title: string;
  backgroundAssetId?: Identifier;
  bgmAssetId?: Identifier;
  /**
   * @minItems 1
   * @maxItems 1000
   */
  scenes: Scene[];
}
export interface TitleVisual {
  type: 'title';
  title: string;
  subtitle?: string;
  /**
   * Section number shown on a section card.
   */
  number?: number;
}
export interface BulletsVisual {
  type: 'bullets';
  title?: string;
  /**
   * @minItems 1
   * @maxItems 5
   */
  items: string[];
  /**
   * Zero-based item indexes to emphasize. Other items are dimmed. Consecutive scenes that differ only by highlight keep the layout on screen.
   *
   * @maxItems 5
   */
  highlight?: number[];
}
export interface SplitVisual {
  type: 'split';
  left: string;
  right: string;
  leftTitle?: string;
  rightTitle?: string;
}
export interface MediaVisual {
  type: 'media';
  assetId: Identifier;
  caption?: string;
  fit?: 'contain' | 'cover';
}
export interface CodeVisual {
  type: 'code';
  variant: 'source' | 'diff' | 'terminal';
  code: string;
  language?: string;
  title?: string;
  /**
   * One-based line numbers to emphasize; other lines stay readable. Consecutive scenes that differ only by highlightLines keep the code on screen.
   *
   * @maxItems 24
   */
  highlightLines?: number[];
}
export interface QuoteVisual {
  type: 'quote';
  quote: string;
  attribution?: string;
}
export interface OutroVisual {
  type: 'outro';
  title: string;
  subtitle?: string;
}
export interface FlowVisual {
  type: 'flow';
  title?: string;
  /**
   * @minItems 2
   * @maxItems 4
   */
  steps: {
    title: string;
    detail?: string;
  }[];
  activeStep: number;
}
export interface TableVisual {
  type: 'table';
  title?: string;
  /**
   * @minItems 1
   * @maxItems 5
   */
  columns: string[];
  /**
   * @minItems 1
   * @maxItems 6
   */
  rows: {
    label: string;
    /**
     * @minItems 1
     * @maxItems 5
     */
    cells: string[];
  }[];
  /**
   * Zero-based row indexes to emphasize.
   *
   * @maxItems 6
   */
  highlightRows?: number[];
  /**
   * Zero-based column indexes to emphasize.
   *
   * @maxItems 5
   */
  highlightColumns?: number[];
  note?: string;
}
export interface StatementVisual {
  type: 'statement';
  label?: string;
  title?: string;
  text: string;
  /**
   * Exact substrings of text to emphasize with the accent color.
   *
   * @maxItems 6
   */
  emphasis?: string[];
}
/**
 * A composed slide page: tag + title header and up to six blocks in a 12-column grid. Consecutive scenes with the same slide keep the page on screen and only move emphasis.
 */
export interface SlideVisual {
  type: 'slide';
  tag?: string;
  title: string;
  /**
   * @minItems 1
   * @maxItems 6
   */
  blocks: SlideBlock[];
  /**
   * Enlarges every block of the page. Use large/xlarge when the page has little content instead of leaving small text in a mostly empty card.
   */
  scale?: 'normal' | 'large' | 'xlarge';
  /**
   * Vertical placement of the blocks inside the card (default top).
   */
  align?: 'top' | 'center';
}
/**
 * Connection diagram: 2-5 nodes in a row, optional groups enclosing adjacent nodes, links between nodes, and an active state (emphasized nodes/links and a labelled packet moving along one link). Consecutive scenes that differ only by active keep the diagram on screen.
 */
export interface DiagramVisual {
  type: 'diagram';
  tag?: string;
  title?: string;
  /**
   * @minItems 2
   * @maxItems 5
   */
  nodes: {
    id: Identifier;
    label: string;
    detail?: string;
    group?: Identifier;
  }[];
  /**
   * @maxItems 3
   */
  groups?: {
    id: Identifier;
    label: string;
  }[];
  /**
   * @minItems 1
   * @maxItems 6
   */
  links: {
    from: Identifier;
    to: Identifier;
    label?: string;
  }[];
  /**
   * Emphasis for this scene. nodes and groups are ids to emphasize; links and packet.link are zero-based indexes into links; packet.reverse sends the packet from `to` back to `from`.
   */
  active?: {
    /**
     * @maxItems 5
     */
    nodes?: Identifier[];
    /**
     * @maxItems 6
     */
    links?: number[];
    packet?: {
      link: number;
      label?: string;
      reverse?: boolean;
    };
    /**
     * @maxItems 3
     */
    groups?: Identifier[];
  };
  note?: string;
}
/**
 * Containment diagram: one outer box that contains up to four boxes, each of which may contain up to four boxes. highlight lists the ids to emphasize.
 */
export interface NestVisual {
  type: 'nest';
  tag?: string;
  title?: string;
  root: {
    id: Identifier;
    label: string;
    detail?: string;
    /**
     * @minItems 1
     * @maxItems 4
     */
    children?: {
      id: Identifier;
      label: string;
      detail?: string;
      /**
       * @minItems 1
       * @maxItems 4
       */
      children?: {
        id: Identifier;
        label: string;
        detail?: string;
      }[];
    }[];
  };
  /**
   * @maxItems 8
   */
  highlight?: Identifier[];
  note?: string;
}
/**
 * Timeline: 1-4 tracks of segments on one shared axis from 0 to end. highlight lists segment ids to emphasize and cursor draws a position line that moves between scenes. Consecutive scenes that differ only by highlight/cursor keep the timeline on screen.
 */
export interface TimelineVisual {
  type: 'timeline';
  tag?: string;
  title?: string;
  unit?: string;
  end: number;
  /**
   * @maxItems 12
   */
  ticks?: number[];
  /**
   * @minItems 1
   * @maxItems 4
   */
  tracks: {
    label: string;
    /**
     * @minItems 1
     * @maxItems 8
     */
    segments: {
      id: Identifier;
      label: string;
      start: number;
      end: number;
    }[];
  }[];
  /**
   * @maxItems 16
   */
  highlight?: Identifier[];
  cursor?: number;
  note?: string;
}
/**
 * One cream board with a heading and a few drawn parts, for theme.frame.style board. The narration carries the explanation; the board shows one thing at a time.
 */
export interface BoardVisual {
  type: 'board';
  title: string;
  /**
   * Exact substring of title underlined with the marker.
   */
  mark?: string;
  /**
   * @minItems 1
   * @maxItems 3
   */
  rows: BoardElement[][];
  /**
   * Reveals elements up to this step (default: all). Consecutive scenes that differ only by show/focus keep the board on screen and add to it.
   */
  show?: number;
  /**
   * Ids of the elements being talked about; they get a ring.
   *
   * @maxItems 4
   */
  focus?: Identifier[];
}
/**
 * Persistent chapter bar shown above every scene. Each group bundles one or more sections in order.
 */
export interface Navigation {
  /**
   * @minItems 2
   * @maxItems 6
   */
  groups: {
    title: string;
    /**
     * @minItems 1
     * @maxItems 100
     */
    sectionIds: Identifier[];
  }[];
}
export interface AudioMix {
  bgmAssetId?: Identifier;
  bgmVolume?: number;
  sfxVolume?: number;
}
export interface Thumbnail {
  backgroundAssetId?: Identifier;
  /**
   * @minItems 1
   * @maxItems 2
   */
  textLines: string[];
  layout?: 'left' | 'center' | 'right';
}
export interface Outputs {
  /**
   * v0.1 always renders the primary MP4.
   */
  video: true;
  captions: boolean;
  chapters: boolean;
  thumbnail: boolean;
  /**
   * v0.1 always generates storyboard assets for the mandatory review gate.
   */
  storyboard: true;
}
export interface Policies {
  allowUnknownRights: boolean;
  maxDurationMinutes: number;
}
