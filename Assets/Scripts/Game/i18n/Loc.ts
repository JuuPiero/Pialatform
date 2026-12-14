import { GameObject } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';

/** One translated string: the English source text and its translation. */
export interface LocaleEntry {
  en: string;
  text: string;
}

/** A language file (Assets/Locale/<id>.json, written by Tools~/locale.mjs, translated by hand). */
export interface LocaleDef {
  kind: string;
  /** Language code ('vi'). */
  id: string;
  /** The language's own name ("Tiếng Việt"). */
  name: string;
  entries: LocaleEntry[];
}

/**
 * The game's text in the player's language, gettext style: English is the source language and the key — every shown
 * string goes through `tr` (code), the content tables are translated in place (ContentText) and the scene's static
 * labels by `applyScene`. Untranslated strings stay English. The Sim never sees translated text (it only emits ids
 * and English reasons that the UI translates).
 */
export class Loc {
  private static _table: Map<string, string> | null = null;
  /** Language code of the table in use ('en' = none). */
  static id = 'en';
  /** Bumps on every language change (readers compare it to refresh their texts). */
  static version = 0;

  /** Switches language (null = English). */
  static use(def: LocaleDef | null): void {
    const id = def ? def.id : 'en';
    if (id === Loc.id) return;
    Loc.id = id;
    if (def) {
      const t = new Map<string, string>();
      for (const e of def.entries) if (e.text) t.set(e.en, e.text);
      Loc._table = t;
    } else Loc._table = null;
    Loc.version++;
  }

  /** The translation of an English string (itself when English or untranslated). */
  static tr(s: string): string {
    const t = Loc._table;
    if (!t || s === '' || !t.has(s)) return s;
    return t.get(s)!;
  }

  // ------------------------------------------------------------------ static labels of the scene

  private static readonly _labels: TextMeshProUGUI[] = [];
  /** The English text of each label. */
  private static readonly _source: string[] = [];
  /** What the label showed after the last pass (a different text = code changed it: that is the new source). */
  private static readonly _shown: string[] = [];

  /** Translates every UI label under `roots` (inactive ones too). */
  static applyScene(roots: GameObject[]): void {
    for (const root of roots) {
      for (const label of root.getComponentsInChildren(TextMeshProUGUI, true)) {
        let i = Loc._labels.indexOf(label);
        if (i < 0) {
          i = Loc._labels.length;
          Loc._labels.push(label);
          Loc._source.push(label.text);
          Loc._shown.push(label.text);
        } else if (label.text !== Loc._shown[i]) Loc._source[i] = label.text;
        const text = Loc.tr(Loc._source[i]);
        if (label.text !== text) label.text = text;
        Loc._shown[i] = text;
      }
    }
  }
}

/** Shorthand of Loc.tr. */
export function tr(s: string): string {
  return Loc.tr(s);
}

/** A translated template with `{0}`, `{1}`, `{2}` filled in (the template is the key: keep placeholders in translations). */
export function trf(template: string, a = '', b = '', c = ''): string {
  let s = Loc.tr(template);
  if (s.indexOf('{0}') >= 0) s = s.split('{0}').join(a);
  if (s.indexOf('{1}') >= 0) s = s.split('{1}').join(b);
  if (s.indexOf('{2}') >= 0) s = s.split('{2}').join(c);
  return s;
}

/** A Sim message (deny reasons, talent blockers): the few built from values become templates first. */
export function trMessage(s: string): string {
  if (s.startsWith('needs ')) return trf('needs {0}', s.slice(6));
  if (s.startsWith('reach level ') && s.endsWith(' first')) return trf('reach level {0} first', s.slice(12, s.length - 6));
  return Loc.tr(s);
}
