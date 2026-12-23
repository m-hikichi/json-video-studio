import React from 'react';
import {AbsoluteFill, Easing, Img, OffthreadVideo, interpolate, useCurrentFrame} from 'remotion';
import type {ResolvedScene, SceneVisual, VideoProject} from '../shared/video-types.js';
import {BOARD_FRAME, CHARACTER_FRAME, isCoverVisual, sameHeading, showsCharacters, subtitleAtFrame, textUnits} from './layout.js';

/**
 * board frame: a cream board that carries one heading and a few drawn parts,
 * while the narration does the explaining. Parts are added one at a time as
 * the narration reaches them.
 */
type BoardVisual = Extract<SceneVisual, {type: 'board'}>;
type BoardElement = BoardVisual['rows'][number][number];
type Tone = NonNullable<Extract<BoardElement, {kind: 'text'}>['tone']>;
type IconName = Extract<BoardElement, {kind: 'icon'}>['icon'];

const INK = '#23272E';
const PAPER = '#FBF7EE';
const TONES: Record<Tone, {line: string; fill: string; text: string}> = {
  ink: {line: INK, fill: '#FFFFFF', text: INK},
  accent: {line: '#C2410C', fill: '#FFE8DC', text: '#B63A08'},
  main: {line: '#1F5A7A', fill: '#DCECF4', text: '#1B5270'},
  sub: {line: '#8A8578', fill: '#F1EBDD', text: '#5E5A50'},
  good: {line: '#0F766E', fill: '#D6F0EB', text: '#0B645D'},
  bad: {line: '#B42335', fill: '#FBDDE0', text: '#A01E2F'},
};
const phraseWrap = {wordBreak: 'auto-phrase', lineBreak: 'strict', textWrap: 'balance'} as unknown as React.CSSProperties;

/** Line drawings on a 48x48 grid; `f` marks the shapes that take the tone fill. */
const ICON_PATHS: Record<IconName, Array<{d: string; f?: true}>> = {
  person: [{d: 'M24 6a8 8 0 1 1 0 16a8 8 0 0 1 0-16z', f: true}, {d: 'M8 42c0-10 7-16 16-16s16 6 16 16z', f: true}],
  robot: [{d: 'M10 16h28a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V20a4 4 0 0 1 4-4z', f: true}, {d: 'M24 16V8M21 7h6M17 25v5M31 25v5M19 35h10'}],
  chat: [{d: 'M8 8h32a3 3 0 0 1 3 3v20a3 3 0 0 1-3 3H22l-9 8v-8H8a3 3 0 0 1-3-3V11a3 3 0 0 1 3-3z', f: true}, {d: 'M13 17h22M13 25h14'}],
  file: [{d: 'M11 5h18l9 9v29H11z', f: true}, {d: 'M29 5v9h9M17 23h15M17 30h15M17 37h9'}],
  folder: [{d: 'M5 12h14l4 5h20v23H5z', f: true}, {d: 'M5 21h38'}],
  laptop: [{d: 'M10 9h28v22H10z', f: true}, {d: 'M4 38h40l-4-7H8z', f: true}],
  box: [{d: 'M24 5l18 9v20l-18 9l-18-9V14z', f: true}, {d: 'M6 14l18 9l18-9M24 23v20'}],
  video: [{d: 'M5 10h38v28H5z', f: true}, {d: 'M20 18v12l11-6z'}],
  voice: [{d: 'M6 20v8M13 14v20M20 8v32M27 15v18M34 11v26M41 19v10'}],
  eye: [{d: 'M4 24c6-9 13-13 20-13s14 4 20 13c-6 9-13 13-20 13S10 33 4 24z', f: true}, {d: 'M24 18a6 6 0 1 1 0 12a6 6 0 0 1 0-12z'}],
  check: [{d: 'M24 5a19 19 0 1 1 0 38a19 19 0 0 1 0-38z', f: true}, {d: 'M15 25l6 6l12-14'}],
  cross: [{d: 'M24 5a19 19 0 1 1 0 38a19 19 0 0 1 0-38z', f: true}, {d: 'M17 17l14 14M31 17L17 31'}],
  gear: [{d: 'M24 13a11 11 0 1 1 0 22a11 11 0 0 1 0-22z', f: true}, {d: 'M24 5v8M24 35v8M5 24h8M35 24h8M11 11l5 5M32 32l5 5M37 11l-5 5M16 32l-5 5M24 20a4 4 0 1 1 0 8a4 4 0 0 1 0-8z'}],
  image: [{d: 'M5 9h38v30H5z', f: true}, {d: 'M5 33l11-11l9 9l6-5l12 10M33 15a3 3 0 1 1 0 6a3 3 0 0 1 0-6z'}],
  clock: [{d: 'M24 5a19 19 0 1 1 0 38a19 19 0 0 1 0-38z', f: true}, {d: 'M24 13v11l8 5'}],
  coin: [{d: 'M24 5a19 19 0 1 1 0 38a19 19 0 0 1 0-38z', f: true}, {d: 'M16 14l8 10l8-10M24 24v11M17 25h14M17 30h14'}],
  search: [{d: 'M21 6a14 14 0 1 1 0 28a14 14 0 0 1 0-28z', f: true}, {d: 'M31 31l11 11'}],
  repeat: [{d: 'M10 20a15 15 0 0 1 27-4M38 28a15 15 0 0 1-27 4M38 7v10H28M10 41V31h10'}],
  warning: [{d: 'M24 5l20 36H4z', f: true}, {d: 'M24 18v11M24 34v2'}],
  key: [{d: 'M15 14a10 10 0 1 1 0 20a10 10 0 0 1 0-20z', f: true}, {d: 'M25 24h18v7M36 24v6M15 22a2 2 0 1 1 0 4a2 2 0 0 1 0-4z'}],
  list: [{d: 'M8 6h32v36H8z', f: true}, {d: 'M15 16l2 2l4-4M25 16h9M15 26l2 2l4-4M25 26h9M15 35h19'}],
  plug: [{d: 'M12 18h24v6a12 12 0 0 1-24 0z', f: true}, {d: 'M18 18V7M30 18V7M24 36v8'}],
};
const Icon = ({name, tone, size}: {name: IconName; tone: Tone; size: number}) => (
  <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={TONES[tone].line} strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" style={{flex: '0 0 auto'}}>
    {ICON_PATHS[name].map((path, index) => <path key={index} d={path.d} fill={path.f ? TONES[tone].fill : 'none'} />)}
  </svg>
);

/** 0 to 1 while a part arrives; parts read it to draw themselves (arrow, bar). */
const Arrival = React.createContext(1);
const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const POPS = new Set<BoardElement['kind']>(['icon', 'card', 'image', 'code']);
const DRAWS = new Set<BoardElement['kind']>(['arrow']);

/** Hidden parts keep their place, so nothing moves when the next one arrives. */
const Reveal = ({step, show, previousShow, staticPreview, grow, kind = 'text', order = 0, children}: {step: number; show: number; previousShow: number | undefined; staticPreview: boolean; grow?: boolean; kind?: BoardElement['kind']; order?: number; children: React.ReactNode}) => {
  const frame = useCurrentFrame();
  const visible = step <= show;
  const arriving = visible && !staticPreview && (previousShow === undefined || step > previousShow);
  const start = 3 + order * 5;
  const t = arriving ? interpolate(frame, [start, start + 14], [0, 1], {...clamp, easing: Easing.out(Easing.cubic)}) : 1;
  const pop = arriving && POPS.has(kind) ? interpolate(frame, [start, start + 14], [0.72, 1], {...clamp, easing: Easing.out(Easing.back(1.8))}) : 1;
  const motion = POPS.has(kind) ? `scale(${pop})` : DRAWS.has(kind) || kind === 'bars' || kind === 'list' ? 'none' : `translateY(${(1 - t) * 22}px)`;
  return (
    <Arrival.Provider value={t}>
      <div style={{visibility: visible ? 'visible' : 'hidden', opacity: DRAWS.has(kind) ? 1 : Math.min(1, t * 1.6), transform: motion, ...(grow ? {flex: '1 1 0', minWidth: 0, alignSelf: 'stretch', display: 'flex'} : {minWidth: 0})}}>{children}</div>
    </Arrival.Provider>
  );
};

/** Wipes an arrow open from its tail toward its head. */
const WIPE = {right: (hidden: number) => `inset(-10px ${hidden}% -10px 0)`, both: (hidden: number) => `inset(-10px ${hidden}% -10px 0)`, left: (hidden: number) => `inset(-10px 0 -10px ${hidden}%)`, down: (hidden: number) => `inset(0 -10px ${hidden}% -10px)`} as const;
const Arrow = ({element}: {element: Extract<BoardElement, {kind: 'arrow'}>}) => {
  const t = React.useContext(Arrival);
  const direction = element.direction ?? 'right';
  const tone = TONES[element.tone ?? 'accent'];
  return (
    <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
      // The space under a labelled arrow keeps its line level with unlabelled ones.
      paddingBottom: element.label ? 58 : 0}}>
      {element.label ? <div lang="ja" style={{fontSize: 38, height: 52, fontWeight: 900, color: tone.text, whiteSpace: 'nowrap', opacity: t}}>{element.label}</div> : null}
      <svg width={118} height={67} viewBox="0 0 84 48" fill="none" stroke={tone.line} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" style={{clipPath: WIPE[direction]((1 - t) * 100)}}><path d={ARROWS[direction]} /></svg>
    </div>
  );
};

/** The bar grows to its length first; the figure follows. */
const Bar = ({item}: {item: Extract<BoardElement, {kind: 'bars'}>['items'][number]}) => {
  const t = React.useContext(Arrival);
  const tone = TONES[item.tone ?? 'main'];
  return (
    <div style={{display: 'flex', alignItems: 'center', gap: 28}}>
      <span lang="ja" style={{flex: '0 0 430px', textAlign: 'right', fontSize: 46, fontWeight: 800}}>{item.label}</span>
      <span style={{flex: '0 0 auto', width: Math.max(16, 760 * item.value) * t, height: 74, borderRadius: 10, background: tone.line}} />
      <span lang="ja" style={{fontSize: 52, fontWeight: 900, whiteSpace: 'nowrap', color: tone.text, opacity: interpolate(t, [0.8, 1], [0, 1], clamp)}}>{item.text}</span>
    </div>
  );
};

const TEXT_SIZE = {small: 38, normal: 52, large: 80, huge: 136} as const;
const ARROWS = {right: 'M4 24h72M60 8l18 16l-18 16', left: 'M80 24H8M24 8L6 24l18 16', both: 'M10 24h64M22 10L6 24l16 14M62 10l16 14l-16 14', down: 'M42 2v40M26 28l16 16l16-16'} as const;
const MARK = {check: 'check', cross: 'cross'} as const;

const Element = ({element, focused, reveal, assetUrls}: {element: BoardElement; focused: boolean; reveal: {show: number; previousShow: number | undefined; staticPreview: boolean}; assetUrls: Record<string, string>}) => {
  const ring = focused ? `0 0 0 6px ${TONES.accent.line}` : '';
  switch (element.kind) {
    case 'text': return <div lang="ja" style={{fontSize: TEXT_SIZE[element.size ?? 'normal'], fontWeight: 900, lineHeight: 1.25, textAlign: 'center', color: TONES[element.tone ?? 'ink'].text, ...phraseWrap}}>{element.text}</div>;
    case 'icon': return (
      <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, borderRadius: 28, padding: '12px 26px', boxShadow: ring || undefined}}>
        <Icon name={element.icon} tone={element.tone ?? 'main'} size={element.size === 'large' ? 300 : 230} />
        {element.label ? <div lang="ja" style={{fontSize: 54, fontWeight: 900, lineHeight: 1.2, textAlign: 'center'}}>{element.label}</div> : null}
        {element.detail ? <div lang="ja" style={{fontSize: 40, fontWeight: 600, color: TONES.sub.text, textAlign: 'center'}}>{element.detail}</div> : null}
      </div>
    );
    case 'card': {
      const tone = TONES[element.tone ?? 'ink'];
      return (
        <div style={{flex: 1, background: '#fff', border: `5px solid ${tone.line}`, borderRadius: 18, boxShadow: [ring, '10px 10px 0 rgba(35,39,46,.14)'].filter(Boolean).join(', '), display: 'flex', flexDirection: 'column', overflow: 'hidden'}}>
          <div style={{background: tone.fill, padding: '18px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12}}>
            {element.icon ? <Icon name={element.icon} tone={element.tone ?? 'ink'} size={element.detail || element.lines ? 120 : 170} /> : null}
            <span lang="ja" style={{fontSize: 48, fontWeight: 900, lineHeight: 1.2, color: tone.text, ...phraseWrap}}>{element.title}</span>
          </div>
          {element.detail || element.lines ? (
            <div style={{flex: 1, padding: '26px 28px 30px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 16}}>
              {element.detail ? <div lang="ja" style={{fontSize: 42, fontWeight: 700, lineHeight: 1.35, textAlign: 'center', ...phraseWrap}}>{element.detail}</div> : null}
              {element.lines?.map((line, index) => <div key={index} lang="ja" style={{fontSize: 42, fontWeight: 700, lineHeight: 1.3, paddingLeft: 38, position: 'relative', ...phraseWrap}}><span style={{position: 'absolute', left: 4, top: 20, width: 15, height: 15, borderRadius: 8, background: tone.line}} />{line}</div>)}
            </div>
          ) : null}
        </div>
      );
    }
    case 'arrow': return <Arrow element={element} />;
    case 'list': return (
      <div style={{display: 'flex', flexDirection: 'column', gap: 34}}>
        {element.items.map((item, index) => (
          <Reveal key={index} step={item.step ?? 0} order={reveal.previousShow === undefined && !item.step ? index : 0} {...reveal}>
            <div style={{display: 'flex', alignItems: 'center', gap: 28}}>
              {element.mark === 'number' ? <span style={{flex: '0 0 auto', width: 72, height: 72, borderRadius: 40, background: TONES.main.line, color: '#fff', fontSize: 42, fontWeight: 900, display: 'grid', placeItems: 'center'}}>{index + 1}</span>
                : element.mark === 'dot' ? <span style={{flex: '0 0 auto', width: 22, height: 22, borderRadius: 12, background: TONES.accent.line}} />
                : <Icon name={MARK[element.mark ?? 'check']} tone={element.mark === 'cross' ? 'bad' : 'good'} size={74} />}
              <span lang="ja" style={{fontSize: 60, fontWeight: 800, lineHeight: 1.2, ...phraseWrap}}>{item.text}</span>
            </div>
          </Reveal>
        ))}
      </div>
    );
    case 'bars': return (
      <div style={{flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 44}}>
        {element.items.map((item, index) => (
          <Reveal key={index} step={item.step ?? 0} kind="bars" order={reveal.previousShow === undefined && !item.step ? index : 0} {...reveal}><Bar item={item} /></Reveal>
        ))}
      </div>
    );
    case 'code': return (
      <div style={{flex: 1, borderRadius: 16, background: '#1D2430', color: '#F3F6FA', overflow: 'hidden', boxShadow: [ring, '10px 10px 0 rgba(35,39,46,.14)'].filter(Boolean).join(', ')}}>
        {element.label ? <div lang="ja" style={{background: '#2F3A4B', padding: '12px 28px', fontSize: 34, fontWeight: 700}}>{element.label}</div> : null}
        <pre style={{margin: 0, padding: '28px 32px', fontFamily: '"Noto Sans Mono CJK JP", "Noto Sans Mono", monospace', fontSize: 46, lineHeight: 1.55, whiteSpace: 'pre-wrap'}}>{element.code}</pre>
      </div>
    );
    case 'image': return (
      <div style={{flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14}}>
        {assetUrls[element.assetId] ? <Picture src={assetUrls[element.assetId]!} ring={ring} framed={element.frame !== false} maxHeight={element.frame === false && !element.caption ? 570 : 510} /> : null}
        {element.caption ? <div lang="ja" style={{fontSize: 38, fontWeight: 800}}>{element.caption}</div> : null}
      </div>
    );
  }
};

/** A still, or a muted clip that starts from its beginning in every scene. */
const Picture = ({src, ring, framed, maxHeight}: {src: string; ring: string; framed: boolean; maxHeight: number}) => {
  const style: React.CSSProperties = {maxWidth: '100%', maxHeight, minHeight: 0, objectFit: 'contain', borderRadius: 14, border: framed ? `4px solid ${INK}` : 'none', boxSizing: 'border-box', boxShadow: ring || undefined};
  return /\.(?:mp4|webm|mov)(?:$|\?)/iu.test(src) ? <OffthreadVideo src={src} muted style={style} /> : <Img src={src} style={style} />;
};

const GROWS = new Set<BoardElement['kind']>(['card', 'bars', 'code', 'image']);

const Heading = ({title, mark, arriving}: {title: string; mark?: string | undefined; arriving: boolean}) => {
  const frame = useCurrentFrame();
  const drawn = arriving ? interpolate(frame, [10, 26], [0, 100], {...clamp, easing: Easing.inOut(Easing.cubic)}) : 100;
  const at = mark ? title.indexOf(mark) : -1;
  const marked = {backgroundImage: 'linear-gradient(transparent 62%, #FFC9AE 62%, #FFC9AE 94%, transparent 94%)', backgroundRepeat: 'no-repeat', backgroundSize: `${drawn}% 100%`};
  return (
    <div lang="ja" style={{fontSize: 62, fontWeight: 900, lineHeight: 1.25, textAlign: 'center', padding: '34px 50px 0', ...phraseWrap}}>
      {at < 0 || !mark ? title : <>{title.slice(0, at)}<span style={marked}>{mark}</span>{title.slice(at + mark.length)}</>}
    </div>
  );
};

const Board = ({visual, previousVisual, continuing, staticPreview, assetUrls}: {visual: BoardVisual; previousVisual: SceneVisual | undefined; continuing: boolean; staticPreview: boolean; assetUrls: Record<string, string>}) => {
  const show = visual.show ?? 20;
  // Under an unchanged heading a swapped picture replaces the old one in place, so it must not pop in again.
  const previousShow = previousVisual?.type === 'board' && (continuing || sameHeading(previousVisual, visual)) ? previousVisual.show ?? 20 : undefined;
  const reveal = {show, previousShow, staticPreview};
  return (
    <div style={{position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', color: INK}}>
      <Heading title={visual.title} mark={visual.mark} arriving={!staticPreview && previousShow === undefined} />
      <div style={{flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 34, padding: '20px 70px 40px'}}>
        {visual.rows.map((row, rowIndex) => (
          <div key={rowIndex} style={{display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 34}}>
            {row.map((element, index) => (
              <Reveal key={index} step={element.step ?? 0} kind={element.kind} order={row.slice(0, index).filter((other) => (other.step ?? 0) === (element.step ?? 0)).length} grow={GROWS.has(element.kind)} {...reveal}>
                <Element element={element} focused={Boolean(element.id && visual.focus?.includes(element.id))} reveal={reveal} assetUrls={assetUrls} />
              </Reveal>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};

/** Blurred lights; drawn with gradients so no picture (and no licence) is needed. */
export const BoardBackdrop = ({project, frame}: {project: VideoProject; frame: number}) => {
  const drift = Math.sin(frame / 190) * 26;
  const light = (x: number, y: number, r: number, color: string) => `radial-gradient(circle at ${x}% ${y}%, ${color} 0, transparent ${r}px)`;
  return (
    <AbsoluteFill style={{background: project.theme.backgroundColor, overflow: 'hidden'}}>
      <div style={{position: 'absolute', inset: -60, transform: `translateX(${drift}px)`, background: [
        light(8, 88, 210, 'rgba(255,190,120,.30)'), light(27, 96, 150, 'rgba(120,200,230,.24)'), light(47, 90, 190, 'rgba(255,150,110,.20)'),
        light(68, 97, 160, 'rgba(255,215,150,.26)'), light(90, 87, 230, 'rgba(110,180,220,.26)'), light(96, 20, 260, 'rgba(255,180,130,.16)'), light(3, 25, 240, 'rgba(120,190,230,.16)'),
      ].join(', ')}} />
    </AbsoluteFill>
  );
};

/** Eight-way outline: readable over any backdrop without a box behind the text. */
const outline = (color: string, width: number): string => Array.from({length: 16}, (_, index) => {
  const angle = (index / 16) * Math.PI * 2;
  return `${(Math.cos(angle) * width).toFixed(1)}px ${(Math.sin(angle) * width).toFixed(1)}px 0 ${color}`;
}).join(', ');

/** Two narrators are told apart by the outline of their subtitles. */
const SUBTITLE_OUTLINES = ['#1B5270', '#B63A08'] as const;

type CharacterProps = {project: VideoProject; assetUrls: Record<string, string>; speakerIndex: number; speaking: boolean; frame: number};
const characterUrl = ({project, assetUrls, speakerIndex, speaking, frame}: CharacterProps) => {
  const character = project.speakers[speakerIndex]?.character;
  return assetUrls[(speaking && frame % 10 < 5 ? character?.speakingAssetId : undefined) ?? character?.assetId ?? ''];
};

/** Covers have no board to compete with, so everyone stands there, the waist hidden by the subtitle band. */
const StandingCharacters = (props: CharacterProps) => (
  <>
    {props.project.speakers.slice(0, 2).map((speaker, index) => {
      const speaking = props.speaking && index === props.speakerIndex;
      const url = characterUrl({...props, speakerIndex: index, speaking});
      return url ? <Img key={speaker.id} src={url} style={{position: 'absolute', top: 350, ...(index ? {right: 70} : {left: 70}), width: 464, height: 580, objectFit: 'contain', objectPosition: 'bottom', transform: `translateY(${speaking ? Math.abs(Math.sin(props.frame / 6)) * 9 : 0}px)`}} /> : null;
    })}
    <div style={{position: 'absolute', left: 0, right: 0, top: BOARD_FRAME.board.top + BOARD_FRAME.board.height, bottom: 0, background: '#0E131C'}} />
  </>
);

/** Face of the one talking, beside the subtitle: first speaker on the left, second on the right. */
const TalkingFace = (props: CharacterProps) => {
  const {speakerIndex} = props;
  const url = characterUrl(props);
  const {side, size} = CHARACTER_FRAME;
  return url ? (
    <div style={{position: 'absolute', top: BOARD_FRAME.subtitleTop, ...(speakerIndex % 2 ? {right: side} : {left: side}), width: size, height: size, borderRadius: '50%', overflow: 'hidden', background: PAPER, border: `5px solid ${SUBTITLE_OUTLINES[speakerIndex % 2]!}`, boxSizing: 'border-box'}}>
      <Img src={url} style={{position: 'absolute', top: '3%', left: '-20%', width: '140%'}} />
    </div>
  ) : null;
};

export const BoardBody = ({scene, project, assetUrls, staticPreview, continuing, previousVisual, fade, showSubtitle, speaking = false, frame}: {scene: ResolvedScene; project: VideoProject; assetUrls: Record<string, string>; staticPreview: boolean; continuing: boolean; previousVisual?: SceneVisual | undefined; fade: number; showSubtitle: boolean; speaking?: boolean; frame: number}) => {
  const section = project.sections.find((candidate) => candidate.id === scene.sectionId);
  const speakerIndex = Math.max(0, project.speakers.findIndex((speaker) => speaker.id === scene.speakerId));
  const characters = showsCharacters(project);
  const {subtitleWidth} = characters ? CHARACTER_FRAME : BOARD_FRAME;
  const visual = scene.visual;
  const cover = isCoverVisual(visual);
  const enter = staticPreview || continuing ? 1 : interpolate(frame, [2, 18], [0, 1], {...clamp, easing: Easing.out(Easing.back(1.4))});
  const fontSize = project.theme.subtitleStyle?.fontSize ?? 54;
  return (
    <AbsoluteFill>
      <BoardBackdrop project={project} frame={scene.startFrame + (staticPreview ? 0 : frame)} />
      {cover ? (
        <AbsoluteFill style={{opacity: fade, justifyContent: characters ? 'flex-start' : 'center', paddingTop: characters ? 96 : 0, paddingBottom: 40}}>
          <div style={{display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 52, minHeight: 250, padding: '30px 90px', boxSizing: 'border-box', background: 'rgba(12,16,24,.78)', borderTop: '6px solid #FFC9AE', borderBottom: '6px solid #FFC9AE'}}>
            {visual.type === 'title' && visual.number ? <div style={{flex: '0 0 auto', fontSize: 54, fontWeight: 900, letterSpacing: '.08em', color: INK, background: '#FFC9AE', padding: '20px 36px', borderRadius: 10, transform: `scale(${enter})`}}>{`第${visual.number}章`}</div> : null}
            <div style={{transform: `translateY(${(1 - enter) * 16}px)`}}>
              <div lang="ja" style={{fontSize: 100, fontWeight: 900, lineHeight: 1.25, color: '#fff', textAlign: 'center', ...phraseWrap}}>{'title' in visual ? visual.title : ''}</div>
              {'subtitle' in visual && visual.subtitle ? <div lang="ja" style={{fontSize: 50, fontWeight: 700, color: '#FFE3D3', textAlign: 'center', ...phraseWrap}}>{visual.subtitle}</div> : null}
            </div>
          </div>
        </AbsoluteFill>
      ) : (
        <div style={{position: 'absolute', ...BOARD_FRAME.board, background: PAPER, borderRadius: 26, boxShadow: '0 16px 40px rgba(0,0,0,.34)', overflow: 'hidden'}}>
          <div style={{position: 'absolute', inset: 0, opacity: fade}}>
            {visual.type === 'board' ? <Board visual={visual} previousVisual={previousVisual} continuing={continuing} staticPreview={staticPreview} assetUrls={assetUrls} /> : null}
          </div>
        </div>
      )}
      {section && !cover ? <div lang="ja" style={{position: 'absolute', left: 62, top: 3, fontSize: 28, fontWeight: 700, color: 'rgba(255,255,255,.82)'}}>{section.title}</div> : null}
      {characters && cover ? <StandingCharacters project={project} assetUrls={assetUrls} speakerIndex={speakerIndex} speaking={speaking} frame={frame} /> : null}
      {characters && !cover && scene.speakerId ? <TalkingFace project={project} assetUrls={assetUrls} speakerIndex={speakerIndex} speaking={speaking} frame={frame} /> : null}
      {showSubtitle ? (
        <div style={{position: 'absolute', left: (1920 - subtitleWidth) / 2, width: subtitleWidth, top: BOARD_FRAME.subtitleTop, height: BOARD_FRAME.subtitleHeight, display: 'grid', placeItems: 'center'}}>
          <div lang="ja" style={{fontSize, fontWeight: 900, lineHeight: 1.25, textAlign: 'center', color: project.theme.subtitleStyle?.color ?? '#fff', textShadow: outline(SUBTITLE_OUTLINES[speakerIndex % 2]!, 5), ...phraseWrap}}>{subtitleAtFrame(scene, frame, staticPreview)}</div>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

/** Largest size up to `size` at which the line fits the 1280px thumbnail; bold Latin letters are about 0.7em wide. */
export const thumbnailFontSize = (line: string, size: number): number =>
  Math.min(size, Math.floor(1180 / Array.from(line).reduce((width, character) => width + (textUnits(character) === 1 ? 1 : 0.7), 0)));

export const BoardThumbnail = ({project, assetUrls}: {project: VideoProject; assetUrls: Record<string, string>}) => (
  <AbsoluteFill>
    <BoardBackdrop project={project} frame={0} />
    <AbsoluteFill style={{alignItems: 'center', gap: 26, ...(showsCharacters(project) ? {paddingTop: 44} : {justifyContent: 'center'})}}>
      {project.thumbnail.textLines.map((line, index) => <div key={index} lang="ja" style={{fontSize: thumbnailFontSize(line, index ? 150 : 118), fontWeight: 900, lineHeight: 1.15, whiteSpace: 'nowrap', color: index ? '#FFD166' : '#fff', textShadow: outline(INK, 8)}}>{line}</div>)}
    </AbsoluteFill>
    {showsCharacters(project) ? project.speakers.slice(0, 2).map(({id, character}, index) => {
      const url = assetUrls[character?.assetId ?? ''];
      return url ? <Img key={id} src={url} style={{position: 'absolute', bottom: 0, ...(index ? {right: 14} : {left: 14}), width: 256, height: 320, objectFit: 'contain', objectPosition: 'bottom'}} /> : null;
    }) : null}
  </AbsoluteFill>
);
