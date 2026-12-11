import { RadioMessage } from '../types/simulation';
import { SimulationEngine, WorldInteractable } from '../simulation/SimulationEngine';
import { ActiveFieldTool } from '../world/AvatarSystem';
import { MinimapNpcDot, MinimapRenderer } from './MinimapRenderer';

export interface ProjectedWorldMarker {
  x: number;
  y: number;
  visible: boolean;
  label: string;
  sublabel?: string;
  kind: 'interact' | 'mission';
}

export interface LiveToolReadout {
  activeTool: ActiveFieldTool;
  laserElevationM?: number;
  laserDistanceM?: number;
  laserSector?: string;
  tapeDistanceM?: number | null;
}

const UI_ICONS = {
  tablet: './assets/ui/ultrarealista/tablet.png',
  measure: './assets/ui/ultrarealista/regla.png',
  camera: './assets/ui/ultrarealista/camara.png',
  weather: './assets/ui/ultrarealista/clima.png',
  settings: './assets/ui/ultrarealista/ajustes.png',
  radio: './assets/ui/ultrarealista/radio.png',
};

/**
 * Interfaz de Campo Ultralimpia PC (contrato plano_hud.json + estilo GTA VI / Persona 5 elegante):
 * - CERO textos fijos en reposo (sin títulos de fase, distancias, barras, presupuesto ni listas).
 * - Los PNG RGBA 3D fotorrealistas se superponen directamente sobre la escena sin cajas ni fondos.
 * - Arriba-izquierda: clima visual (`clima.png`); Arriba-derecha: pausa/ajustes (`ajustes.png`).
 * - Abajo-izquierda: minimapa táctico real de la parcela (126×126).
 * - Abajo-derecha: 4 botones visuales (`tablet.png`, `regla.png`, `camara.png`, `radio.png`).
 */
export class HudOverlay {
  private minimapHost: HTMLElement;
  private minimap: MinimapRenderer;
  private interactFloatEl: HTMLElement;
  private interactLabelEl: HTMLElement;
  private interactSubEl: HTMLElement;
  private missionFloatEl: HTMLElement;
  private controls: HTMLElement;
  private measurePopover: HTMLElement;
  private measureButton: HTMLButtonElement;
  private radioButton: HTMLButtonElement;
  private weatherButton: HTMLButtonElement;
  private mainHudLayer: HTMLElement;
  private panelLayer: HTMLElement;

  private radioMenuOpen = false;
  private helpModalOpen = false;
  private handoverDismissed = false;
  private activeSubtitle: RadioMessage | null = null;
  private subtitleTimeout: number | null = null;
  private banner: { title: string; detail: string; kind: string } | null = null;
  private bannerTimeout: number | null = null;
  private lastHudKey = '';
  private lastPanelKey = '';
  public subtitlesEnabled = true;

  public onRadioOrder?: (cmd: string) => void;
  public onOpenTablet?: (tab?: string) => void;
  public onTakePhoto?: () => void;
  public onToggleOverview?: () => void;
  public onSelectTool?: (tool: ActiveFieldTool) => void;
  public onTogglePause?: () => void;

  constructor(root: HTMLElement) {
    const markersLayer = document.createElement('div');
    markersLayer.className = 'world-markers-layer';

    this.interactFloatEl = document.createElement('div');
    this.interactFloatEl.className = 'world-interact-float';
    this.interactFloatEl.hidden = true;
    const interactKey = document.createElement('kbd');
    interactKey.textContent = 'E';
    const textWrap = document.createElement('div');
    textWrap.className = 'world-interact-text';
    this.interactLabelEl = document.createElement('span');
    this.interactLabelEl.className = 'world-interact-title';
    this.interactSubEl = document.createElement('small');
    this.interactSubEl.className = 'world-interact-sub';
    textWrap.append(this.interactLabelEl, this.interactSubEl);
    this.interactFloatEl.append(interactKey, textWrap);

    this.missionFloatEl = document.createElement('div');
    this.missionFloatEl.className = 'world-mission-diamond';
    this.missionFloatEl.setAttribute('aria-hidden', 'true');
    this.missionFloatEl.hidden = true;
    markersLayer.append(this.interactFloatEl, this.missionFloatEl);

    this.mainHudLayer = document.createElement('div');
    this.mainHudLayer.className = 'hud-main-layer';
    this.panelLayer = document.createElement('div');
    this.panelLayer.className = 'hud-panel-layer';

    this.minimapHost = document.createElement('div');
    this.minimapHost.className = 'hud-minimap-dock';
    this.minimapHost.hidden = true;
    const minimapCanvas = document.createElement('canvas');
    minimapCanvas.className = 'hud-minimap-canvas';
    minimapCanvas.setAttribute('role', 'img');
    minimapCanvas.setAttribute('aria-label', 'Minimapa de la obra');
    this.minimapHost.append(minimapCanvas);
    this.minimap = new MinimapRenderer(minimapCanvas);

    // Botones puramente iconográficos RGBA transparentes siguiendo plano_hud.json (44×44, icono 40×40, gap 5px!)
    this.controls = document.createElement('div');
    this.controls.className = 'field-controls';
    this.controls.hidden = true;
    this.controls.innerHTML =
      `<button id="hud-btn-weather" class="hud-icon-btn field-weather" type="button" aria-label="Estado meteorológico y vista panorámica" title="Vista general (V)">` +
        `<img src="${UI_ICONS.weather}" alt="" width="40" height="40" draggable="false" />` +
      `</button>` +
      `<button class="hud-icon-btn field-pause" type="button" aria-label="Pausa y ajustes" title="Pausa y ajustes (Esc)">` +
        `<img src="${UI_ICONS.settings}" alt="" width="40" height="40" draggable="false" />` +
      `</button>` +
      `<div class="field-actions">` +
        `<button id="mm-btn-tablet" class="hud-icon-btn" type="button" aria-label="Abrir tableta de obra" title="Tableta de obra (Tab)">` +
          `<img src="${UI_ICONS.tablet}" alt="" width="40" height="40" draggable="false" />` +
        `</button>` +
        `<button id="field-measure-button" class="hud-icon-btn" type="button" aria-label="Herramientas de medición" title="Medir: Láser / Cinta (1 / 6)" aria-expanded="false" aria-controls="field-measure-popover">` +
          `<img src="${UI_ICONS.measure}" alt="" width="40" height="40" draggable="false" />` +
        `</button>` +
        `<button id="mm-btn-camera" class="hud-icon-btn" type="button" aria-label="Fotografía técnica" title="Foto técnica (F)">` +
          `<img src="${UI_ICONS.camera}" alt="" width="40" height="40" draggable="false" />` +
        `</button>` +
        `<button id="mm-btn-radio" class="hud-icon-btn" type="button" aria-label="Radio de obra" title="Radio de obra (R)" aria-expanded="false">` +
          `<img src="${UI_ICONS.radio}" alt="" width="40" height="40" draggable="false" />` +
        `</button>` +
      `</div>` +
      `<div id="field-measure-popover" class="field-tools p5-popover" hidden>` +
        `<button type="button" data-tool="laser" aria-pressed="false"><kbd>1</kbd> Mira láser de cota</button>` +
        `<button type="button" data-tool="tape" aria-pressed="false"><kbd>6</kbd> Cinta métrica</button>` +
        `<button id="mm-btn-view" type="button"><kbd>V</kbd> Vista panorámica 3D</button>` +
        `<button id="hud-btn-help" type="button"><kbd>H</kbd> Atajos de teclado</button>` +
      `</div>`;

    this.weatherButton = this.controls.querySelector<HTMLButtonElement>('#hud-btn-weather')!;
    this.measurePopover = this.controls.querySelector<HTMLElement>('#field-measure-popover')!;
    this.measureButton = this.controls.querySelector<HTMLButtonElement>('#field-measure-button')!;
    this.radioButton = this.controls.querySelector<HTMLButtonElement>('#mm-btn-radio')!;

    this.controls.querySelector('.field-pause')?.addEventListener('click', () => this.onTogglePause?.());
    this.weatherButton.addEventListener('click', () => this.onToggleOverview?.());
    this.controls.querySelector('#mm-btn-tablet')?.addEventListener('click', () => {
      this.setMeasureOpen(false);
      this.toggleHelpModal(false);
      this.onOpenTablet?.('plan');
    });
    this.controls.querySelector('#mm-btn-camera')?.addEventListener('click', () => {
      this.setMeasureOpen(false);
      this.onTakePhoto?.();
    });
    this.controls.querySelector('#mm-btn-view')?.addEventListener('click', () => {
      this.setMeasureOpen(false);
      this.onToggleOverview?.();
    });
    this.controls.querySelector('#hud-btn-help')?.addEventListener('click', () => this.toggleHelpModal());
    this.radioButton.addEventListener('click', () => this.onSelectTool?.('radio'));
    this.measureButton.addEventListener('click', () => {
      const wasOpen = !this.measurePopover.hidden;
      this.toggleRadioMenu(false);
      this.toggleHelpModal(false);
      this.setMeasureOpen(!wasOpen);
    });
    this.measurePopover.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((button) => {
      button.addEventListener('click', () => {
        this.setMeasureOpen(false);
        this.onSelectTool?.(button.dataset.tool as ActiveFieldTool);
      });
    });

    root.replaceChildren(markersLayer, this.mainHudLayer, this.minimapHost, this.controls, this.panelLayer);
  }

  private setMeasureOpen(open: boolean): void {
    this.measurePopover.hidden = !open;
    this.measureButton.setAttribute('aria-expanded', String(open));
  }

  public isRadioOpen(): boolean {
    return this.radioMenuOpen;
  }

  public toggleRadioMenu(force?: boolean): void {
    this.radioMenuOpen = force ?? !this.radioMenuOpen;
    this.radioButton.setAttribute('aria-expanded', String(this.radioMenuOpen));
    this.radioButton.classList.toggle('is-active', this.radioMenuOpen);
    if (this.radioMenuOpen) {
      this.helpModalOpen = false;
      this.setMeasureOpen(false);
    }
  }

  public toggleHelpModal(force?: boolean): void {
    this.helpModalOpen = force ?? !this.helpModalOpen;
    if (this.helpModalOpen) {
      this.toggleRadioMenu(false);
      this.setMeasureOpen(false);
    }
  }

  public showSubtitle(msg: RadioMessage): void {
    this.activeSubtitle = msg;
    if (this.subtitleTimeout) window.clearTimeout(this.subtitleTimeout);
    this.subtitleTimeout = window.setTimeout(() => {
      this.activeSubtitle = null;
    }, 6400);
  }

  public showBanner(title: string, detail: string, kind: 'warn' | 'error' | 'ok' | 'info'): void {
    this.banner = { title, detail, kind };
    if (this.bannerTimeout) window.clearTimeout(this.bannerTimeout);
    this.bannerTimeout = window.setTimeout(() => {
      this.banner = null;
    }, 4800);
  }

  public updateLiveFrame(
    sim: SimulationEngine,
    playerX: number,
    playerZ: number,
    playerYaw: number,
    cameraYaw: number,
    npcs: MinimapNpcDot[],
    elapsed: number,
    interactMarker: ProjectedWorldMarker | null,
    missionMarker: ProjectedWorldMarker | null,
    hideHudOverlays: boolean,
    redrawMinimap = true
  ): void {
    const hideField = hideHudOverlays || (sim.flags.handoverSigned && !this.handoverDismissed);
    this.controls.hidden = hideField;
    this.minimapHost.hidden = hideField;
    this.mainHudLayer.hidden = hideField;
    if (!hideField && redrawMinimap) {
      this.minimap.render(sim, playerX, playerZ, playerYaw, cameraYaw, npcs, elapsed);
    }

    this.interactFloatEl.hidden = hideField || !interactMarker?.visible;
    if (!this.interactFloatEl.hidden && interactMarker) {
      this.interactFloatEl.style.transform =
        `translate3d(${interactMarker.x.toFixed(1)}px, ${interactMarker.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      if (this.interactLabelEl.textContent !== interactMarker.label) {
        this.interactLabelEl.textContent = interactMarker.label;
      }
      const sub = interactMarker.sublabel ?? '';
      if (this.interactSubEl.textContent !== sub) {
        this.interactSubEl.textContent = sub;
        this.interactSubEl.hidden = !sub;
      }
    }

    this.missionFloatEl.hidden = hideField || !missionMarker?.visible || !!interactMarker?.visible;
    if (!this.missionFloatEl.hidden && missionMarker) {
      this.missionFloatEl.style.transform =
        `translate3d(${missionMarker.x.toFixed(1)}px, ${missionMarker.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
  }

  public render(
    sim: SimulationEngine,
    _playerPos: { x: number; z: number },
    _nearestInteractable: WorldInteractable | null,
    cameraMode: string,
    _streetName: string,
    toolReadout: LiveToolReadout
  ): void {
    if (!sim.flags.handoverSigned) this.handoverDismissed = false;
    const hidden = !!sim.activeDialogue || cameraMode === 'cinematic';
    this.renderPanels(sim, hidden);
    if (hidden) return;

    // Reflejar estado meteorológico / urgencia visualmente en los iconos transparentes (CERO cajas de texto fijas!)
    const hasUrgentHazard =
      sim.flags.rainIncidentActive ||
      sim.flags.trafficIncidentActive ||
      (sim.flags.serviceIncidentTriggered && !sim.flags.serviceIncidentResolved);
    this.weatherButton.classList.toggle('is-rain', sim.flags.rainIncidentActive);
    this.weatherButton.classList.toggle('is-dusk', sim.flags.timeOfDay === 'dusk');
    this.weatherButton.title = sim.flags.rainIncidentActive
      ? 'Lluvia y freático activo · Clic: Vista general (V)'
      : sim.flags.timeOfDay === 'dusk'
        ? 'Atardecer · Prueba de alumbrado · Clic: Vista general (V)'
        : 'Mediterráneo despejado · Clic: Vista general (V)';

    const needsRadioOrder =
      sim.phase === 9 ||
      (sim.phase >= 10 && sim.phase <= 11 && !sim.flags.excavationRunning) ||
      (sim.phase === 12 && !sim.flags.machineParkedForHandover) ||
      hasUrgentHazard;
    this.radioButton.classList.toggle('is-pulse', needsRadioOrder && !this.radioMenuOpen);

    const activeTool = toolReadout.activeTool;
    this.measureButton.classList.toggle('is-active', activeTool === 'laser' || activeTool === 'tape');

    const banner = this.banner;
    const subtitle = this.subtitlesEnabled && !this.radioMenuOpen && !this.helpModalOpen ? this.activeSubtitle : null;
    const laserCota = activeTool === 'laser' ? toolReadout.laserElevationM?.toFixed(2) : undefined;
    const laserDistance = activeTool === 'laser' ? toolReadout.laserDistanceM?.toFixed(1) : undefined;
    const tapeDistance = activeTool === 'tape' ? toolReadout.tapeDistanceM?.toFixed(2) : undefined;

    const key = [
      sim.flags.handoverSigned,
      banner?.title,
      banner?.detail,
      banner?.kind,
      subtitle?.id,
      activeTool,
      laserCota,
      laserDistance,
      tapeDistance,
      this.radioMenuOpen,
      this.helpModalOpen,
    ].join('|');
    if (key === this.lastHudKey) return;
    this.lastHudKey = key;

    for (const button of this.measurePopover.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
      button.setAttribute('aria-pressed', String(button.dataset.tool === activeTool));
    }

    const readout =
      activeTool === 'laser' && laserCota !== undefined
        ? `<div class="tool-live-pill">COTA <b>${Number(laserCota) > 0 ? '+' : ''}${laserCota} m</b>${laserDistance ? ` · ${laserDistance} m` : ''}</div>`
        : activeTool === 'tape'
          ? `<div class="tool-live-pill">CINTA <b>${tapeDistance ?? '0.00'} m</b></div>`
          : '';

    // ¡CERO paneles fijos de fase/distancia/presupuesto/normativa! Solo alertas urgentes transitorias, subtítulos y útil activo.
    this.mainHudLayer.innerHTML =
      (banner
        ? `<div class="hud-banner p5-toast banner-${banner.kind}" role="${banner.kind === 'error' || banner.kind === 'warn' ? 'alert' : 'status'}">` +
            `<strong>${banner.title}</strong><span>${banner.detail}</span>` +
          `</div>`
        : '') +
      (this.radioMenuOpen || this.helpModalOpen ? '' : readout) +
      (subtitle
        ? `<div class="hud-subtitle${subtitle.urgent ? ' urgent' : ''}">` +
            `<strong>${subtitle.sender}</strong> <span>${subtitle.text}</span>` +
          `</div>`
        : '');
  }

  private renderPanels(sim: SimulationEngine, hidden: boolean): void {
    const f = sim.flags;
    const showHandover = f.handoverSigned && !this.handoverDismissed;
    const key = hidden
      ? 'hidden'
      : showHandover
        ? 'handover'
        : this.radioMenuOpen
          ? [
              'radio',
              sim.phase,
              f.machineEnteredSite,
              f.machinePositioned,
              f.radioCommand,
              f.swingTestDone,
              f.rainIncidentActive,
              f.pumpInstalled,
              f.trafficIncidentActive,
              f.trafficIncidentCleared,
              f.machineParkedForHandover,
              sim.sectors.A.status,
              sim.sectors.B.status,
              sim.sectors.C.status,
              sim.radioLog[0]?.id,
            ].join('|')
          : this.helpModalOpen
            ? 'help|' + sim.phase
            : '';
    if (key === this.lastPanelKey) return;
    this.lastPanelKey = key;

    if (hidden || !key) {
      this.panelLayer.replaceChildren();
      return;
    }

    if (showHandover) {
      const reconciled = Math.round((sim.metrics.disposedM3 + sim.metrics.stockpiledM3) * 10) / 10;
      const diff = Math.abs(sim.metrics.excavatedTotalM3 - reconciled);
      this.panelLayer.innerHTML =
        `<div class="handover-modal"><div class="handover-card p5-modal">` +
          `<div class="handover-stamp">ACTA DE RECEPCIÓN · HITO 4</div>` +
          `<h2>EXCAVACIÓN ACEPTADA PARA CIMENTACIÓN</h2>` +
          `<div class="handover-kpis">` +
            `<div><span>Excavado real</span><strong>${sim.metrics.excavatedTotalM3.toFixed(1)} m³</strong></div>` +
            `<div><span>Conciliado (RCD + Acopio)</span><strong>${reconciled.toFixed(1)} m³ (Δ ${diff.toFixed(1)})</strong></div>` +
            `<div><span>Viajes bañera (≤12 m³)</span><strong>${sim.trips.length}</strong></div>` +
            `<div><span>Evidencias / Cotas P1–P8</span><strong>${sim.evidences.length} · OK</strong></div>` +
          `</div>` +
          `<button id="btn-close-handover" class="p5-cta-primary"><span class="cta-label">CONTEMPLAR LA OBRA</span><span class="cta-arrow">▸</span></button>` +
        `</div></div>`;
      this.panelLayer.querySelector('#btn-close-handover')?.addEventListener('click', () => {
        this.handoverDismissed = true;
        this.renderPanels(sim, false);
      });
      return;
    }

    if (this.helpModalOpen) {
      this.panelLayer.innerHTML =
        `<div class="help-toast-card p5-popover">` +
          `<div class="help-head"><strong>CONTROLES PC</strong><button id="help-close" aria-label="Cerrar controles">×</button></div>` +
          `<div class="help-grid">` +
            `<span><kbd>WASD</kbd> Caminar · <kbd>Shift</kbd> Paso rápido</span>` +
            `<span><kbd>Ratón</kbd> Cámara · <kbd>Q</kbd> Cambiar hombro</span>` +
            `<span><kbd>E</kbd> Interactuar · <kbd>Esc</kbd> Pausa</span>` +
            `<span><kbd>Tab</kbd> Tableta · <kbd>R</kbd> Radio · <kbd>V</kbd> Vista 3D</span>` +
            `<span><kbd>F</kbd> Foto técnica · <kbd>1</kbd> Láser · <kbd>6</kbd> Cinta</span>` +
          `</div>` +
        `</div>`;
      this.panelLayer.querySelector('#help-close')?.addEventListener('click', () => {
        this.toggleHelpModal(false);
        this.renderPanels(sim, false);
      });
      return;
    }

    const activeCommand = (document.activeElement as HTMLElement | null)?.dataset.radioCmd;
    const scrollPosition = this.panelLayer.querySelector('.radio-dock')?.scrollTop ?? 0;
    this.panelLayer.innerHTML = this.buildRadioPanel(sim);
    const radio = this.panelLayer.querySelector<HTMLElement>('.radio-dock')!;
    radio.scrollTop = scrollPosition;
    radio.querySelectorAll<HTMLButtonElement>('[data-radio-cmd]').forEach((button) => {
      if (activeCommand === button.dataset.radioCmd) button.focus({ preventScroll: true });
      button.addEventListener('click', () => this.onRadioOrder?.(button.dataset.radioCmd!));
    });
    radio.querySelector('#radio-close-btn')?.addEventListener('click', () => {
      this.onSelectTool?.('radio');
      this.radioButton.focus();
    });
  }

  private buildRadioPanel(sim: SimulationEngine): string {
    const f = sim.flags;
    const entrancePhase = sim.phase === 9;
    const entering = entrancePhase && f.machineEnteredSite && !f.machinePositioned;
    return `
      <div class="radio-dock p5-panel">
        <div class="radio-dock-head">
          <span>RADIO UHF · MANIOBRA Y SEGURIDAD</span>
          <button id="radio-close-btn" aria-label="Cerrar radio">×</button>
        </div>
        <div class="radio-dock-grid">
          <button data-radio-cmd="stop" class="rbtn rbtn-danger">PARADA INMEDIATA («Cazo abajo»)</button>
          <button data-radio-cmd="hold" class="rbtn">«Mantener espera» (Camiones fuera)</button>
          ${
            entrancePhase && !f.machineEnteredSite
              ? `<button data-radio-cmd="enter_machine" class="rbtn rbtn-ok">Autorizar entrada de maquinaria</button>`
              : ''
          }
          ${
            entering && f.radioCommand === 'clear'
              ? `<p class="radio-in-motion" role="status">Entrada en curso · Mantén la zona despejada</p>`
              : ''
          }
          ${
            entering && f.radioCommand !== 'clear'
              ? `<button data-radio-cmd="enter_machine" class="rbtn rbtn-ok">Reanudar entrada de maquinaria</button>`
              : ''
          }
          ${
            entrancePhase && f.machinePositioned && !f.swingTestDone
              ? `<button data-radio-cmd="swing_test" class="rbtn rbtn-ok">Ordenar prueba de giro en vacío (Joel)</button>`
              : ''
          }
          ${
            sim.phase >= 10 && sim.phase <= 11
              ? `
                <button data-radio-cmd="start_sector_A" class="rbtn ${sim.sectors.A.status === 'bloqueado' ? 'rbtn-warn' : 'rbtn-ok'}">
                  Sector A · ${sim.sectors.A.status.toUpperCase()} (${sim.sectors.A.excavatedM3.toFixed(0)} m³)
                </button>
                <button data-radio-cmd="start_sector_B" class="rbtn ${sim.sectors.B.status === 'bloqueado' ? 'rbtn-warn' : 'rbtn-ok'}">
                  Sector B · ${sim.sectors.B.status.toUpperCase()} (${sim.sectors.B.excavatedM3.toFixed(0)} m³)
                </button>
                <button data-radio-cmd="start_sector_C" class="rbtn ${sim.sectors.C.status === 'bloqueado' ? 'rbtn-warn' : 'rbtn-ok'}">
                  Sector C · ${sim.sectors.C.status.toUpperCase()} (${sim.sectors.C.excavatedM3.toFixed(0)} m³)
                </button>
              `
              : ''
          }
          ${
            f.rainIncidentActive
              ? `<button data-radio-cmd="install_pump" class="rbtn rbtn-ok">Instalar bomba de achique y verificar talud</button>`
              : ''
          }
          ${
            f.trafficIncidentActive
              ? `<button data-radio-cmd="clear_traffic_incident" class="rbtn rbtn-ok">Despejar vehículo en boca de Ullal d’Estany</button>`
              : ''
          }
          ${
            sim.phase === 12 && !f.machineParkedForHandover
              ? `<button data-radio-cmd="park_machine" class="rbtn rbtn-ok">Detener y aparcar máquina en punto de espera</button>`
              : ''
          }
          ${
            sim.phase === 11 && !f.rainIncidentActive && !f.pumpInstalled
              ? `<button data-radio-cmd="trigger_alt_rain" class="rbtn rbtn-subtle">Ensayar incidencia: Lluvia / Freático</button>`
              : ''
          }
          ${
            sim.phase === 11 && !f.trafficIncidentActive && !f.trafficIncidentCleared
              ? `<button data-radio-cmd="trigger_alt_traffic" class="rbtn rbtn-subtle">Ensayar incidencia: Bloqueo tráfico Ullal</button>`
              : ''
          }
        </div>
        <div class="radio-recent">
          ${sim.radioLog
            .slice(0, 1)
            .map((m) => `<div class="radio-line"><span>${m.time}</span> <strong>${m.sender}:</strong> ${m.text}</div>`)
            .join('')}
        </div>
      </div>
    `;
  }
}
