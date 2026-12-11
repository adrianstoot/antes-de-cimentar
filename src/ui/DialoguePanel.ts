import { ActiveDialogue } from '../types/simulation';
import { CREW_PROFILES } from '../simulation/NpcDirector';

/**
 * Panel Cinematográfico de Diálogo (estilo GTA VI / Persona 5 elegante, contrato plano_hud.json PC):
 * - Centrado inferior (`bottom: 112px`, `max-width: 620px`) sin cajas intrusivas en las esquinas.
 * - Acento diagonal ámbar-carbón, foco reactivo de teclado (W/S/A/D, flechas, E/Enter, 1–5, Esc) y ratón.
 */
export class DialoguePanel {
  private root: HTMLElement;
  private currentDialogue: ActiveDialogue | null = null;
  private selectedIdx = 0;

  constructor(root: HTMLElement) {
    this.root = root;
  }

  public moveSelection(delta: number): void {
    if (!this.currentDialogue) return;
    const enabled = this.currentDialogue.choices
      .map((c, idx) => ({ idx, disabled: !!c.disabled }))
      .filter((x) => !x.disabled);
    if (enabled.length === 0) return;

    const pos = enabled.findIndex((x) => x.idx === this.selectedIdx);
    const nextPos = pos === -1 ? 0 : (pos + delta + enabled.length) % enabled.length;
    this.selectedIdx = enabled[nextPos].idx;
    this.syncFocusClasses();
  }

  public confirmSelected(): boolean {
    if (!this.currentDialogue) return false;
    const ch = this.currentDialogue.choices[this.selectedIdx];
    if (ch && !ch.disabled) {
      ch.action();
      return true;
    }
    const first = this.currentDialogue.choices.find((c) => !c.disabled);
    if (first) {
      first.action();
      return true;
    }
    return false;
  }

  public selectNumber(idx: number): boolean {
    if (!this.currentDialogue) return false;
    const ch = this.currentDialogue.choices[idx];
    if (ch && !ch.disabled) {
      ch.action();
      return true;
    }
    return false;
  }

  private syncFocusClasses(): void {
    this.root.querySelectorAll<HTMLButtonElement>('.dlg-choice').forEach((btn) => {
      const idx = Number(btn.dataset.choiceIdx);
      const isFocused = idx === this.selectedIdx;
      btn.classList.toggle('is-focused', isFocused);
      const hintTag = btn.querySelector('.dlg-confirm-pill') as HTMLElement | null;
      if (hintTag) hintTag.style.display = isFocused ? 'inline-flex' : 'none';
    });
  }

  public render(dialogue: ActiveDialogue | null, _missionContext?: { title: string; detail: string }): void {
    this.currentDialogue = dialogue;
    if (!dialogue) {
      this.root.innerHTML = '';
      this.root.classList.remove('open');
      return;
    }

    const firstEnabled = dialogue.choices.findIndex((c) => !c.disabled);
    this.selectedIdx = firstEnabled >= 0 ? firstEnabled : 0;

    this.root.classList.add('open');

    const choicesHtml = dialogue.choices
      .map((c, idx) => {
        const isFocused = idx === this.selectedIdx && !c.disabled;
        return `
        <button class="dlg-choice ${c.disabled ? 'is-disabled' : ''} ${isFocused ? 'is-focused' : ''}" data-choice-idx="${idx}" ${c.disabled ? 'disabled' : ''}>
          <div class="dlg-choice-main">
            <span class="dlg-key">${idx + 1}</span>
            <span class="dlg-label">${c.label}</span>
          </div>
          <div class="dlg-choice-meta">
            ${c.badge ? `<span class="dlg-badge">${c.badge}</span>` : ''}
            ${c.hint ? `<small>${c.hint}</small>` : ''}
            ${!c.disabled ? `<span class="dlg-confirm-pill" style="display:${isFocused ? 'inline-flex' : 'none'}"><kbd>E</kbd></span>` : ''}
          </div>
        </button>
      `;
      })
      .join('');

    const bioProfile = dialogue.speakerId ? CREW_PROFILES[dialogue.speakerId] : undefined;

    this.root.innerHTML = `
      <div class="dlg-card p5-dialogue">
        <div class="dlg-accent-bar"></div>
        <div class="dlg-header">
          <div class="dlg-who">
            <strong class="dlg-speaker">${dialogue.speakerName}</strong>
            <span class="dlg-role">${dialogue.speakerRole}</span>
          </div>
          <button class="dlg-close" id="dlg-btn-close" aria-label="Cerrar diálogo" title="Cerrar (Esc)">×</button>
        </div>
        ${bioProfile ? `<div class="dlg-bio" style="font-size:11.5px;color:rgba(226,232,240,.72);margin:-4px 0 8px;line-height:1.35;border-left:2px solid #f59e0b;padding-left:8px;">${bioProfile.bio}</div>` : ''}
        <p class="dlg-text">${dialogue.text}</p>
        <div class="dlg-choices">${choicesHtml}</div>
      </div>
    `;

    this.root.querySelector('#dlg-btn-close')?.addEventListener('click', () => {
      const last = dialogue.choices[dialogue.choices.length - 1];
      if (last && !last.disabled) last.action();
    });

    this.root.querySelectorAll<HTMLButtonElement>('.dlg-choice').forEach((btn) => {
      const idx = Number(btn.dataset.choiceIdx);
      btn.addEventListener('mouseenter', () => {
        if (!dialogue.choices[idx]?.disabled) {
          this.selectedIdx = idx;
          this.syncFocusClasses();
        }
      });
      btn.addEventListener('click', () => {
        const choice = dialogue.choices[idx];
        if (choice && !choice.disabled) choice.action();
      });
    });
  }
}
