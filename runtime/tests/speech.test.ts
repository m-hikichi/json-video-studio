import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {describe, expect, it} from 'vitest';
import {resolveSpeechText, pronunciationWarnings} from '../src/core/speech.js';
import {validateProject} from '../src/core/schema.js';
import type {VideoProject} from '../src/shared/video-types.js';
const schemaPath = resolve(import.meta.dirname, '../../schemas/video-project.schema.json');
const fixture = async (): Promise<VideoProject> => JSON.parse(await readFile(resolve(import.meta.dirname, '../../examples/dialogue.video-project.json'), 'utf8'));

describe('speech authoring', () => {
  it('supports names, place names, and context-dependent numerals beyond English acronyms', () => {
    const dictionary = [{term: '東海林', reading: 'しょうじ'}, {term: '日本橋', reading: 'にほんばし'}];
    expect(resolveSpeechText({text: '東海林さんと日本橋へ。'}, dictionary)).toBe('しょうじさんとにほんばしへ。');
    expect(resolveSpeechText({text: '日本橋へ。', speechText: 'にっぽんばしへ。'}, dictionary)).toBe('にっぽんばしへ。');
    expect(resolveSpeechText({text: '1日に出発する。', speechText: 'ついたちにしゅっぱつする。'})).toBe('ついたちにしゅっぱつする。');
    expect(resolveSpeechText({text: '1日で仕上げる。', speechText: 'いちにちでしあげる。'})).toBe('いちにちでしあげる。');
  });
  it('uses literal longest matches with ASCII boundaries, without recursive replacements', () => {
    const dictionary = [{term:'JSON', reading:'ジェーソン'}, {term:'JSON Schema', reading:'スキーマ'}, {term:'ジェーソン', reading:'別の読み'}];
    expect(resolveSpeechText({text:'JSONとJSON Schema、MYJSON JSON5 JSON_key json'},dictionary)).toBe('ジェーソンとスキーマ、MYJSON JSON5 JSON_key json');
    expect(resolveSpeechText({text:'JSON',speechText:'明示した読み'},dictionary)).toBe('明示した読み');
    expect(resolveSpeechText({text:'C++と(C++)'},[{term:'C++',reading:'シープラスプラス'}])).toBe('シープラスプラスと(シープラスプラス)');
  });
  it('warns on unconfigured uppercase acronyms only in synthesized speech', async () => {
    const project=await fixture();
    expect(pronunciationWarnings(project).some(w=>w.includes('JSON'))).toBe(true);
    project.pronunciations=[{term:'JSON',reading:'ジェーソン'}];
    expect(pronunciationWarnings(project).some(w=>w.includes('「JSON」'))).toBe(false);
    for(const section of project.sections) for(const scene of section.scenes) scene.speechText='明示した読み';
    expect(pronunciationWarnings(project)).toEqual([]);
  });
  it('validates flow bounds and rejects duplicate dictionary terms and unknown fields', async () => {
    const project=await fixture();
    const visual={type:'flow' as const,steps:[{title:'入力'},{title:'出力'}],activeStep:1};
    project.sections[0]!.scenes[0]!.visual=visual;
    await expect(validateProject(project,{schemaPath})).resolves.toBe(project);
    visual.activeStep=2;
    await expect(validateProject(project,{schemaPath})).rejects.toMatchObject({code:'FLOW_ACTIVE_STEP_INVALID'});
    visual.activeStep=1;
    project.pronunciations=[{term:'JSON',reading:'ジェーソン'},{term:'JSON',reading:'ジェイソン'}];
    await expect(validateProject(project,{schemaPath})).rejects.toMatchObject({code:'DUPLICATE_PRONUNCIATION'});
    delete project.pronunciations;
    Object.assign(visual.steps[0]!,{unknown:true});
    await expect(validateProject(project,{schemaPath})).rejects.toMatchObject({code:'SCHEMA_VALIDATION_FAILED'});
  });
  it('takes the voice from one source and rejects VOICEVOX speakers of earlier versions', async () => {
    const project=await fixture(), speaker=project.speakers[0]!;
    project.assets=[{id:'me',type:'audio',path:'me.wav',rights:{status:'owned'}}];
    speaker.voice={provider:'irodori',referenceAssetId:'me'};
    await expect(validateProject(project,{schemaPath})).resolves.toBe(project);
    speaker.voice={provider:'irodori',voice:'metan',referenceAssetId:'me'};
    await expect(validateProject(project,{schemaPath})).rejects.toMatchObject({code:'VOICE_SOURCE_CONFLICT'});
    speaker.voice={provider:'irodori',referenceAssetId:'missing'};
    await expect(validateProject(project,{schemaPath})).rejects.toMatchObject({code:'UNKNOWN_ASSET'});
    Object.assign(speaker,{voice:{provider:'voicevox',speakerUuid:'7ffcb7ce-00ec-4bdc-82cd-45a8889e43ff',styleId:2}});
    await expect(validateProject(project,{schemaPath})).rejects.toMatchObject({code:'SCHEMA_VALIDATION_FAILED'});
  });
});
