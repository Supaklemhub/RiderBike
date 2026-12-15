// RiderBike — choix des voix (0.8.2) : coach et annonces, commentateur de course.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { availableVoices, COACH_PACES, onVoices, saveVoiceSetup, say, shout, SPEAKER_STYLES, unlockAudio, voiceSetup, type CoachPace, type SpeakerStyle } from '../app/speech';
import { h } from './dom';

const SAMPLES = {
  coach: 'Trente secondes. Dernier intervalle, tiens bon !',
  speaker: 'Et il attaque dans la côte ! Quel coup de pédale, le peloton est à la peine !',
};

/** Liste déroulante des voix, remplie à nouveau quand l'appareil charge ses voix (souvent après coup). */
function voiceSelect(which: 'coach' | 'speaker'): HTMLSelectElement {
  const sel = h('select', {
    onchange: (e: Event) => {
      const v = (e.target as HTMLSelectElement).value;
      saveVoiceSetup(which === 'coach' ? { coach: v } : { speaker: v });
      test(which);
    },
  }) as HTMLSelectElement;
  const fill = (): void => {
    const cur = which === 'coach' ? voiceSetup().coach : voiceSetup().speaker;
    const voices = availableVoices();
    sel.replaceChildren(
      h('option', { value: '', selected: !cur }, which === 'coach' ? 'Automatique' : 'Automatique (autre voix)'),
      ...voices.map((v) => h('option', { value: v.voiceURI, selected: v.voiceURI === cur }, `${v.name}${v.lang === 'fr-FR' ? '' : ` (${v.lang})`}`)),
    );
    if (cur && !voices.some((v) => v.voiceURI === cur)) sel.value = '';
  };
  fill();
  onVoices(fill);
  return sel;
}

function test(which: 'coach' | 'speaker'): void {
  unlockAudio();
  if (which === 'coach') say(SAMPLES.coach, false, true);
  else shout(SAMPLES.speaker, true, true);
}

function chipRow<K extends string>(table: Record<K, { label: string }>, cur: K, pick: (k: K) => void): HTMLElement {
  const row = h('div', { class: 'row voice-chips' });
  const draw = (sel: K): void => {
    row.replaceChildren(
      ...(Object.keys(table) as K[]).map((k) =>
        h('button', { class: `chip ${k === sel ? 'on' : ''}`, onclick: () => { pick(k); draw(k); } }, table[k].label),
      ),
    );
  };
  draw(cur);
  return row;
}

/** Réglage d'une voix : liste, ton (commentateur) ou débit (coach), bouton « Écouter ». */
export function voicePicker(which: 'coach' | 'speaker'): HTMLElement {
  const s = voiceSetup();
  const tone =
    which === 'coach'
      ? chipRow(COACH_PACES, s.coachPace, (k: CoachPace) => { saveVoiceSetup({ coachPace: k }); test('coach'); })
      : chipRow(SPEAKER_STYLES, s.style, (k: SpeakerStyle) => { saveVoiceSetup({ style: k }); test('speaker'); });
  return h(
    'div',
    { class: 'field voice-pick' },
    h('span', {}, which === 'coach' ? 'Voix du coach et des annonces' : 'Voix du commentateur'),
    h('div', { class: 'row voice-row' }, voiceSelect(which), h('button', { class: 'btn ghost', onclick: () => test(which) }, 'Écouter')),
    h('small', { class: 'hint' }, which === 'coach' ? 'Débit' : 'Ton'),
    tone,
  );
}

/** Les deux réglages, avec une note sur les voix disponibles. */
export function voiceCard(): HTMLElement {
  return h(
    'div',
    { class: 'voice-card' },
    voicePicker('coach'),
    voicePicker('speaker'),
    h('p', { class: 'hint' }, 'Les voix sont celles de l’appareil. Sur iPad : Réglages › Accessibilité › Contenu énoncé › Voix › Français pour en télécharger d’autres (voix « améliorées »), puis rouvrir RiderBike.'),
  );
}
