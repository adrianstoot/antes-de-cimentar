import { AccessibilitySettings, MilestoneId, SaveSnapshot, TabletLayerFlags } from '../types/simulation';
import {
  ACCESS_POINTS,
  CABIN_SPECS,
  EXCAVATION_SECTORS,
  PEDESTRIAN_CORRIDOR,
  PEDESTRIAN_DETOUR_OUTSIDE,
  SITE_POLYGON,
  TOPO_CONTROL_POINTS,
  VEHICLE_PATH_ULLAL,
} from '../simulation/SiteLayout';
import { CATALOG_ITEMS, PHASE_META } from '../simulation/ScriptData';
import { SimulationEngine } from '../simulation/SimulationEngine';
import { MACHINE_TECHNICAL_SHEETS, verifyManeuverEnvelope } from '../simulation/MachinerySpecs';
import { TerrainSystem } from '../world/TerrainSystem';

type TabletTab = 'plan' | 'tasks' | 'docs' | 'catalog' | 'earth' | 'specs' | 'settings';

/**
 * Tableta Técnica del Jefe de Obra (Tab):
 * - Plano 2D interactivo en vivo con 9 capas conmutables (incluye Grúa Torre 35 m y Servicios Enterrados)
 * - Tareas, motivos de bloqueo y 4 Hitos Persistentes cargables
 * - Planos originales PNG (803, 807, 808, 813) y fotografías documentales del TFG Peñíscola
 * - Catálogo visual completo con los PNGs y normativa vigente
 * - Control de tierras, justificantes RCD, lecturas topográficas P1–P8 y evidencias fotográficas
 * - Ajustes de accesibilidad (sensibilidad, movimiento reducido, subtítulos y volúmenes por canal)
 */
export class TabletUI {
  private root: HTMLElement;
  public isOpen = false;
  private activeTab: TabletTab = 'plan';
  private catalogFilter = 'Todos';

  public layers: TabletLayerFlags = {
    perimeter: true,
    pedestrianRoutes: true,
    vehicleEnvelope: true,
    utilitiesWater: true,
    utilitiesPower: true,
    buriedServices: false,
    excavationSectors: true,
    emergencyEvac: true,
    futureCrane35m: false,
  };

  public onLayersChanged?: (layers: TabletLayerFlags) => void;
  public onLoadSave?: (snap: SaveSnapshot) => void;
  public onPracticeJump?: (stage: 'phase02' | 'phase04_crane' | 'phase05_dusk' | 'phase10_dig' | 'phase12_final') => void;
  public onSettingsChanged?: (settings: AccessibilitySettings) => void;
  public onClose?: () => void;

  constructor(root: HTMLElement) {
    this.root = root;
  }

  public open(sim: SimulationEngine, terrain: TerrainSystem, playerPos: { x: number; z: number }, settings: AccessibilitySettings): void {
    this.isOpen = true;
    this.render(sim, terrain, playerPos, settings);
  }

  public close(): void {
    this.isOpen = false;
    this.root.innerHTML = '';
    this.root.classList.remove('open');
    this.onClose?.();
  }

  public render(
    sim: SimulationEngine,
    terrain: TerrainSystem,
    playerPos: { x: number; z: number },
    settings: AccessibilitySettings
  ): void {
    if (!this.isOpen) return;
    this.root.classList.add('open');

    const tabs: Array<{ id: TabletTab; label: string }> = [
      { id: 'plan', label: '🗺️ Plano' },
      { id: 'tasks', label: '✅ Tareas e Hitos' },
      { id: 'docs', label: '📐 Planos TFG' },
      { id: 'catalog', label: '🧰 Catálogo' },
      { id: 'earth', label: '🚜 Tierras y Fotos' },
      { id: 'specs', label: '🔬 Fichas SI' },
      { id: 'settings', label: '⚙️ Ajustes' },
    ];

    let bodyHtml = '';
    if (this.activeTab === 'plan') bodyHtml = this.renderPlanTab(sim);
    else if (this.activeTab === 'tasks') bodyHtml = this.renderTasksTab(sim);
    else if (this.activeTab === 'docs') bodyHtml = this.renderDocsTab();
    else if (this.activeTab === 'catalog') bodyHtml = this.renderCatalogTab();
    else if (this.activeTab === 'earth') bodyHtml = this.renderEarthTab(sim);
    else if (this.activeTab === 'specs') bodyHtml = this.renderSpecsTab(sim, playerPos);
    else bodyHtml = this.renderSettingsTab(sim, settings);

    this.root.innerHTML = `
      <div class="tablet-shell">
        <header class="tablet-header">
          <div class="tablet-brand">
            <strong>TABLETA DE IMPLANTACIÓN · PEÑÍSCOLA</strong>
            <span>Fase ${PHASE_META[sim.phase].code}: ${PHASE_META[sim.phase].title} · ${sim.formatClock()}</span>
          </div>
          <div class="tablet-mode-tag">${sim.mode === 'learning' ? '⏸ RELOJ PAUSADO (APRENDIZAJE)' : '▶ TIEMPO EN CURSO (COORDINACIÓN)'}</div>
          <button id="tablet-close" class="tablet-close-btn">Cerrar <kbd>Tab</kbd></button>
        </header>

        <nav class="tablet-tabs">
          ${tabs
            .map(
              (t) =>
                `<button class="tab-btn ${this.activeTab === t.id ? 'active' : ''}" data-tab="${t.id}">${t.label}</button>`
            )
            .join('')}
        </nav>

        <div class="tablet-body">${bodyHtml}</div>
      </div>
    `;

    this.root.querySelector('#tablet-close')?.addEventListener('click', () => this.close());
    this.root.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((b) => {
      b.addEventListener('click', () => {
        this.activeTab = b.dataset.tab as TabletTab;
        this.render(sim, terrain, playerPos, settings);
      });
    });

    if (this.activeTab === 'plan') {
      this.bindPlanEvents(sim, terrain, playerPos, settings);
      this.drawLivePlanCanvas(sim, terrain, playerPos);
    } else if (this.activeTab === 'tasks') {
      this.bindTasksEvents(sim);
    } else if (this.activeTab === 'catalog') {
      this.root.querySelectorAll<HTMLButtonElement>('[data-cat-filter]').forEach((b) => {
        b.addEventListener('click', () => {
          this.catalogFilter = b.dataset.catFilter!;
          this.render(sim, terrain, playerPos, settings);
        });
      });
    } else if (this.activeTab === 'settings') {
      this.bindSettingsEvents(settings);
    }
  }

  private renderPlanTab(sim: SimulationEngine): string {
    const toggles: Array<{ key: keyof TabletLayerFlags; label: string; badge: string }> = [
      { key: 'perimeter', label: 'Cerramiento y accesos', badge: '⬜' },
      { key: 'pedestrianRoutes', label: 'Rutas peatonales y desvío', badge: '🟢' },
      { key: 'vehicleEnvelope', label: 'Maniobra camiones (Ullal)', badge: '🟠' },
      { key: 'utilitiesWater', label: 'Agua y saneamiento (808)', badge: '🔵' },
      { key: 'utilitiesPower', label: 'Cuadro IP45, cables y tierra', badge: '⚡' },
      { key: 'buriedServices', label: 'Servicios enterrados (3D+2D)', badge: '⚠️' },
      { key: 'excavationSectors', label: 'Sectores excavación A/B/C', badge: '🟫' },
      { key: 'emergencyEvac', label: 'Evacuación y Punto Reunión', badge: '✚' },
      { key: 'futureCrane35m', label: 'Previsión Grúa Torre R=35m (3D)', badge: '🏗️' },
    ];
    return `
      <div class="plan-layout">
        <div class="plan-canvas-wrap">
          <canvas id="live-plan-canvas" width="760" height="540"></canvas>
          <div class="plan-caption">Datum (0,0) · Escala métrica 1:1 · Referencia Láminas 803 y 808 · Tu posición aparece en tiempo real</div>
        </div>
        <aside class="plan-sidebar">
          <h4>Capas de planificación</h4>
          <div class="layer-list">
            ${toggles
              .map(
                (t) => `
              <label class="layer-toggle">
                <input type="checkbox" data-layer="${t.key}" ${this.layers[t.key] ? 'checked' : ''} />
                <span>${t.badge} ${t.label}</span>
              </label>
            `
              )
              .join('')}
          </div>
          <div class="plan-kpi-mini">
            <div><span>Estado recinto:</span><strong>${sim.flags.perimeterClosed ? 'Cerrado' : 'Abierto'}</strong></div>
            <div><span>Casetas (808):</span><strong>${sim.flags.cabinsDelivered ? 'Asentadas (6)' : 'Pendiente'}</strong></div>
            <div><span>Electricidad/Luz:</span><strong>${sim.flags.powerTestCertified ? 'Certificada' : 'Pendiente'}</strong></div>
            <div><span>Excavación total:</span><strong>${sim.metrics.excavatedTotalM3.toFixed(1)} m³</strong></div>
          </div>
        </aside>
      </div>
    `;
  }

  private bindPlanEvents(
    sim: SimulationEngine,
    terrain: TerrainSystem,
    playerPos: { x: number; z: number },
    settings: AccessibilitySettings
  ): void {
    this.root.querySelectorAll<HTMLInputElement>('[data-layer]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const key = cb.dataset.layer as keyof TabletLayerFlags;
        this.layers[key] = cb.checked;
        this.onLayersChanged?.(this.layers);
        this.drawLivePlanCanvas(sim, terrain, playerPos);
        void settings;
      });
    });
  }

  private drawLivePlanCanvas(sim: SimulationEngine, terrain: TerrainSystem, playerPos: { x: number; z: number }): void {
    const canvas = this.root.querySelector('#live-plan-canvas') as HTMLCanvasElement | null;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const W = canvas.width;
    const H = canvas.height;
    ctx.fillStyle = '#0d151d';
    ctx.fillRect(0, 0, W, H);

    // Transformación mundo (-38..+32 en X, -28..+24 en Z) -> canvas
    const scale = 9.6;
    const ox = W * 0.52;
    const oy = H * 0.54;
    const toX = (wx: number) => ox + wx * scale;
    const toY = (wz: number) => oy + wz * scale;

    // Retícula métrica cada 5 m
    ctx.strokeStyle = 'rgba(148,163,184,0.1)';
    ctx.lineWidth = 1;
    for (let gx = -40; gx <= 40; gx += 5) {
      ctx.beginPath();
      ctx.moveTo(toX(gx), 0);
      ctx.lineTo(toX(gx), H);
      ctx.stroke();
    }
    for (let gz = -30; gz <= 30; gz += 5) {
      ctx.beginPath();
      ctx.moveTo(0, toY(gz));
      ctx.lineTo(W, toY(gz));
      ctx.stroke();
    }

    // Calles exteriores etiquetadas
    ctx.fillStyle = 'rgba(51,65,85,0.55)';
    ctx.fillRect(toX(-33.5), 0, 9.5 * scale, H);
    ctx.save();
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 13px Inter, sans-serif';
    ctx.translate(toX(-28.7), toY(0));
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('CALLE ULLAL D\'ESTANY (9,50 m)', -110, 4);
    ctx.restore();

    ctx.save();
    ctx.translate(toX(16), toY(-12));
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = 'rgba(51,65,85,0.55)';
    ctx.fillRect(-180, -32, 360, 60);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 13px Inter, sans-serif';
    ctx.fillText('CALLE RÍO (6,31 m)', -70, 2);
    ctx.restore();

    // Polígono del solar
    ctx.beginPath();
    SITE_POLYGON.forEach((p, i) => (i === 0 ? ctx.moveTo(toX(p.x), toY(p.z)) : ctx.lineTo(toX(p.x), toY(p.z))));
    ctx.closePath();
    ctx.fillStyle = 'rgba(180,154,116,0.18)';
    ctx.fill();
    if (this.layers.perimeter) {
      ctx.strokeStyle = sim.flags.perimeterClosed ? '#e2e8f0' : '#64748b';
      ctx.lineWidth = sim.flags.perimeterClosed ? 3 : 1.5;
      ctx.setLineDash(sim.flags.perimeterClosed ? [] : [6, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Sectores de excavación con mapa real de progreso
    if (this.layers.excavationSectors) {
      for (const id of ['A', 'B', 'C'] as const) {
        const r = EXCAVATION_SECTORS[id];
        const st = sim.sectors[id];
        ctx.fillStyle =
          st.status === 'bloqueado'
            ? 'rgba(239,68,68,0.32)'
            : st.status === 'excavado'
              ? 'rgba(34,197,94,0.28)'
              : st.status === 'excavando'
                ? 'rgba(245,158,11,0.34)'
                : 'rgba(148,163,184,0.16)';
        ctx.fillRect(toX(r.minX), toY(r.minZ), (r.maxX - r.minX) * scale, (r.maxZ - r.minZ) * scale);
        ctx.strokeStyle = st.status === 'bloqueado' ? '#ef4444' : '#f59e0b';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(toX(r.minX), toY(r.minZ), (r.maxX - r.minX) * scale, (r.maxZ - r.minZ) * scale);

        ctx.fillStyle = '#f8fafc';
        ctx.font = '700 12px Inter, sans-serif';
        ctx.fillText(
          `SECTOR ${id} (${st.excavatedM3.toFixed(0)} m³)`,
          toX((r.minX + r.maxX) / 2) - 46,
          toY((r.minZ + r.maxZ) / 2)
        );
      }
      // Puntos topográficos P1..P8
      for (const p of TOPO_CONTROL_POINTS) {
        const h = terrain.getHeightAt(p.x, p.z);
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(toX(p.x), toY(p.z), 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '600 10px JetBrains Mono, monospace';
        ctx.fillText(`${p.id}:${h.toFixed(1)}`, toX(p.x) + 5, toY(p.z) + 3);
      }
    }

    // Casetas modulares exactas (Lámina 808)
    for (const c of CABIN_SPECS) {
      ctx.save();
      ctx.translate(toX(c.x), toY(c.z));
      ctx.rotate(-c.rotY);
      ctx.fillStyle = sim.flags.cabinsDelivered ? '#f1f5f9' : 'rgba(241,245,249,0.22)';
      ctx.fillRect((-c.length / 2) * scale, (-c.width / 2) * scale, c.length * scale, c.width * scale);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.2;
      ctx.strokeRect((-c.length / 2) * scale, (-c.width / 2) * scale, c.length * scale, c.width * scale);
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 8px Inter, sans-serif';
      ctx.fillText(c.code, -c.code.length * 2.5, 3);
      ctx.restore();
    }

    // Rutas peatonales y desvío
    if (this.layers.pedestrianRoutes) {
      const drawPoly = (pts: Array<{ x: number; z: number }>, color: string, dashed = false) => {
        ctx.beginPath();
        pts.forEach((p, i) => (i === 0 ? ctx.moveTo(toX(p.x), toY(p.z)) : ctx.lineTo(toX(p.x), toY(p.z))));
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.setLineDash(dashed ? [6, 4] : []);
        ctx.stroke();
        ctx.setLineDash([]);
      };
      drawPoly(PEDESTRIAN_CORRIDOR, sim.flags.palletBlockingExit ? '#ef4444' : '#22c55e', false);
      drawPoly(PEDESTRIAN_DETOUR_OUTSIDE, '#4ade80', true);
    }

    // Envolvente de vehículos y portón
    if (this.layers.vehicleEnvelope) {
      ctx.beginPath();
      VEHICLE_PATH_ULLAL.forEach((p, i) => (i === 0 ? ctx.moveTo(toX(p.x), toY(p.z)) : ctx.lineTo(toX(p.x), toY(p.z))));
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.fillStyle = '#fb923c';
      ctx.font = '700 10px Inter, sans-serif';
      ctx.fillText('PORTÓN VEHÍCULOS', toX(-23.2), toY(9.2));
    }

    // Redes provisionales
    if (this.layers.utilitiesWater) {
      ctx.strokeStyle = '#0ea5e9';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(toX(ACCESS_POINTS.waterConnection.x), toY(ACCESS_POINTS.waterConnection.z));
      ctx.lineTo(toX(-15.5), toY(-12.5));
      ctx.stroke();
    }
    if (this.layers.utilitiesPower) {
      ctx.fillStyle = '#facc15';
      ctx.fillRect(toX(ACCESS_POINTS.powerBoard.x) - 5, toY(ACCESS_POINTS.powerBoard.z) - 5, 10, 10);
      ctx.font = '700 10px Inter, sans-serif';
      ctx.fillText('C.O. IP45', toX(ACCESS_POINTS.powerBoard.x) - 24, toY(ACCESS_POINTS.powerBoard.z) - 9);
    }

    // Servicios enterrados
    if (this.layers.buriedServices) {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 4]);
      ctx.beginPath();
      ctx.moveTo(toX(-12.5), toY(-9.2));
      ctx.lineTo(toX(ACCESS_POINTS.buriedServiceSpot.x), toY(ACCESS_POINTS.buriedServiceSpot.z));
      ctx.lineTo(toX(2.5), toY(-7.8));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#f59e0b';
      ctx.font = '700 10px Inter, sans-serif';
      ctx.fillText('⚠ SERVICIO DUDOSO', toX(ACCESS_POINTS.buriedServiceSpot.x) - 38, toY(ACCESS_POINTS.buriedServiceSpot.z) - 8);
    }

    // Evacuación y punto de reunión
    if (this.layers.emergencyEvac) {
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(toX(ACCESS_POINTS.musterPoint.x), toY(ACCESS_POINTS.musterPoint.z), 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#4ade80';
      ctx.font = '700 10px Inter, sans-serif';
      ctx.fillText('PUNTO REUNIÓN', toX(ACCESS_POINTS.musterPoint.x) - 38, toY(ACCESS_POINTS.musterPoint.z) + 22);
    }

    // Capa futura Grúa Torre R = 35 m (Lámina 803)
    if (this.layers.futureCrane35m) {
      ctx.strokeStyle = 'rgba(56,189,248,0.85)';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.arc(
        toX(ACCESS_POINTS.futureCraneCenter.x),
        toY(ACCESS_POINTS.futureCraneCenter.z),
        ACCESS_POINTS.futureCraneCenter.radius * scale,
        0,
        Math.PI * 2
      );
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 11px Inter, sans-serif';
      ctx.fillText('RESERVA GRÚA TORRE R = 35 m (FASE POSTERIOR)', toX(-16), toY(-24));
    }

    // Posición EN VIVO del jugador (Jefe de Obra)
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(toX(playerPos.x), toY(playerPos.z), 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 11px Inter, sans-serif';
    ctx.fillText('TÚ', toX(playerPos.x) + 10, toY(playerPos.z) + 4);
  }

  private renderTasksTab(sim: SimulationEngine): string {
    const saves = sim.listSaves();
    const milestones: Array<{ id: MilestoneId; title: string; desc: string }> = [
      { id: 'M1_EXPEDIENTE', title: 'Hito 1 · Expediente listo', desc: 'Fases 00–01: reconocimiento, PSS y cita.' },
      { id: 'M2_RECINTO', title: 'Hito 2 · Recinto funcional', desc: 'Fases 02–06: vallas, casetas, redes y ronda.' },
      { id: 'M3_REPLANTEO', title: 'Hito 3 · Replanteo validado', desc: 'Fases 07–08: ejes, servicios y protecciones.' },
      { id: 'M4_EXCAVACION', title: 'Hito 4 · Excavación aceptada', desc: 'Fases 09–12: vaciado, incidencia y acta final.' },
    ];

    return `
      <div class="milestones-grid">
        ${milestones
          .map((m) => {
            const snap = saves[m.id];
            const done = sim.completedMilestones.has(m.id);
            return `
            <div class="milestone-card ${done ? 'done' : ''}">
              <div class="ms-head">
                <strong>${done ? '✅' : '⏳'} ${m.title}</strong>
                ${snap ? `<span class="ms-time">Guardado ${snap.savedAt}</span>` : ''}
              </div>
              <p>${m.desc}</p>
              ${snap ? `<button class="btn-load-ms" data-load-ms="${m.id}">↺ Cargar este hito</button>` : '<small>Se guarda automáticamente al alcanzarlo</small>'}
            </div>`;
          })
          .join('')}
      </div>

      <h4 class="section-sub">Práctica directa por escenario clave (acceso rápido)</h4>
      <div class="practice-bar">
        <button class="btn-load-ms" data-practice="phase02">🚧 F02 · Primera valla y cartel</button>
        <button class="btn-load-ms" data-practice="phase04_crane">🏗️ F04 · Camión Grúa e izado de casetas</button>
        <button class="btn-load-ms" data-practice="phase05_dusk">🌙 F05 · Atardecer con focos LED</button>
        <button class="btn-load-ms" data-practice="phase10_dig">🚜 F10 · Excavadora y camión en Sector A</button>
        <button class="btn-load-ms" data-practice="phase12_final">📐 F12 · Excavación completa y entrega</button>
      </div>

      <h4 class="section-sub">Secuencia completa de obra (Estado único sincronizado)</h4>
      <div class="task-list">
        ${sim.tasks
          .map(
            (t) => `
          <div class="task-row status-${t.status}">
            <div class="task-badge">${t.status.toUpperCase()}</div>
            <div class="task-info">
              <strong>F${String(t.phase).padStart(2, '0')} · ${t.title}</strong>
              <small>Responsable: ${t.actor} · Ubicación: ${t.location} ${t.normRef ? `· ${t.normRef}` : ''}</small>
              ${
                t.blockReasons.length > 0
                  ? `<div class="task-blocks">${t.blockReasons.map((b) => `<span>⛔ ${b.title} — ${b.resolution}</span>`).join('')}</div>`
                  : ''
              }
            </div>
          </div>`
          )
          .join('')}
      </div>
    `;
  }

  private bindTasksEvents(sim: SimulationEngine): void {
    const saves = sim.listSaves();
    this.root.querySelectorAll<HTMLButtonElement>('[data-load-ms]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.loadMs as MilestoneId;
        const snap = saves[id];
        if (snap) {
          this.onLoadSave?.(snap);
          this.close();
        }
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-practice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const stage = btn.dataset.practice as 'phase02' | 'phase04_crane' | 'phase05_dusk' | 'phase10_dig' | 'phase12_final';
        this.onPracticeJump?.(stage);
        this.close();
      });
    });
  }

  private renderDocsTab(): string {
    const laminas = [
      { title: 'Lámina 803 · Organización original (1:150)', file: './docs/laminas/803_proyecto_original_organizacion.png', note: 'Cerramiento, accesos, casetas, acopios y grúa torre R=35 m.' },
      { title: 'Lámina 807 · Detalles de seguridad y electricidad', file: './docs/laminas/807_proyecto_original_detalles.png', note: 'Esquema de cuadro provisional, arqueta de puesta a tierra y vallado.' },
      { title: 'Lámina 808 · Auxiliares en cimentación (1:250)', file: './docs/laminas/808_auxiliares_cimentacion.png', note: 'Base del escenario: C/ Ullal d’Estany, C/ Río y módulos 6,00/3,70/2,55×2,40 m.' },
      { title: 'Lámina 813 · Protección y evacuación planta baja', file: './docs/laminas/813_proteccion_y_evacuacion_planta_baja.png', note: 'Principios de recorridos y salidas aplicados al solar en excavación.' },
    ];
    const fotos = [
      { title: 'Foto 01 (p. 484) · Entorno urbano y casetas', file: './docs/fotos/01_p484_entorno_urbano_y_edificio.jpg' },
      { title: 'Foto 04 (p. 534) · Vallado durante urbanización', file: './docs/fotos/04_p534_vallado_local_durante_urbanizacion.jpg' },
      { title: 'Foto 05 (p. 756) · Excavación y achique (incidencia)', file: './docs/fotos/05_p756_excavacion_con_deficiencia_documentada.jpg' },
      { title: 'Foto 06 (p. 759) · Barandilla de borde con rodapié', file: './docs/fotos/06_p759_barandilla_de_borde.jpg' },
    ];
    return `
      <div class="doc-attribution">
        <strong>Base documental:</strong> Ángel Navalpotro Riosalido, <em>Control de seguimiento de la ejecución de centro de salud en Peñíscola</em> (ETSIE · Universitat Politècnica de València, 2015, handle 10251/54566). Valores de diálogos, cotas didácticas de excavación y sucesos marcados como parámetros simulados.
      </div>
      <div class="docs-grid">
        ${laminas
          .map(
            (l) => `
          <a class="doc-card" href="${l.file}" target="_blank" rel="noopener">
            <img src="${l.file}" alt="${l.title}" loading="lazy" />
            <div><strong>${l.title}</strong><small>${l.note}</small></div>
          </a>`
          )
          .join('')}
      </div>
      <h4 class="section-sub">Fotografías documentales de la obra de Peñíscola</h4>
      <div class="docs-grid">
        ${fotos
          .map(
            (f) => `
          <a class="doc-card" href="${f.file}" target="_blank" rel="noopener">
            <img src="${f.file}" alt="${f.title}" loading="lazy" />
            <div><strong>${f.title}</strong></div>
          </a>`
          )
          .join('')}
      </div>
    `;
  }

  private renderCatalogTab(): string {
    const groups = ['Todos', 'Cerramiento y accesos', 'Personal y emergencias', 'Servicios provisionales', 'Replanteo y protecciones', 'Maquinaria y logística'];
    const filtered = this.catalogFilter === 'Todos' ? CATALOG_ITEMS : CATALOG_ITEMS.filter((c) => c.group === this.catalogFilter);
    return `
      <div class="cat-filters">
        ${groups
          .map(
            (g) => `<button class="cat-chip ${this.catalogFilter === g ? 'active' : ''}" data-cat-filter="${g}">${g}</button>`
          )
          .join('')}
      </div>
      <div class="catalog-grid">
        ${filtered
          .map(
            (item) => `
          <div class="catalog-card">
            <div class="cat-img-box"><img src="${item.img}" alt="${item.name}" loading="lazy" /></div>
            <div class="cat-copy">
              <strong>${item.name}</strong>
              <p>${item.usage}</p>
              <small>${item.norm}</small>
            </div>
          </div>`
          )
          .join('')}
      </div>
    `;
  }

  private renderEarthTab(sim: SimulationEngine): string {
    const topoRows = sim.lastControlPoints.length
      ? sim.lastControlPoints
          .map(
            (p) => `
          <tr class="${p.compliant ? 'row-ok' : 'row-err'}">
            <td><strong>${p.id}</strong> (Sec. ${p.sector})</td>
            <td>${p.targetY.toFixed(2)} m</td>
            <td>${p.measuredY.toFixed(2)} m</td>
            <td>${p.deviationM > 0 ? '+' : ''}${p.deviationM.toFixed(2)} m</td>
            <td>${p.compliant ? '✅ CONFORME' : '⛔ REPASO REQ.'}</td>
          </tr>`
          )
          .join('')
      : '<tr><td colspan="5">Aún no se ha ejecutado el levantamiento final de control (Fase 12).</td></tr>';

    const reconciledM3 = Math.round((sim.metrics.disposedM3 + sim.metrics.stockpiledM3 + sim.metrics.truckLoadedM3) * 10) / 10;
    const unexplainedM3 = Math.max(0, Math.round(Math.abs(sim.metrics.excavatedTotalM3 - reconciledM3) * 10) / 10);

    return `
      <div class="reconcile-banner ${unexplainedM3 > 0.5 ? 'is-warn' : ''}">
        <span>BALANCE EXACTO DE TIERRAS (SI): Excavado <strong>${sim.metrics.excavatedTotalM3.toFixed(1)} m³</strong> = Gestor <strong>${sim.metrics.disposedM3.toFixed(1)}</strong> + Acopio <strong>${sim.metrics.stockpiledM3.toFixed(1)}</strong> + En caja <strong>${sim.metrics.truckLoadedM3.toFixed(1)}</strong></span>
        <strong>Sin explicar: ${unexplainedM3.toFixed(1)} m³ ${unexplainedM3 <= 0.5 ? '✅' : '⚠️'}</strong>
      </div>
      <div class="earth-grid">
        <section class="earth-panel">
          <h4>Conciliación de tierras y justificantes (RD 105/2008)</h4>
          <div class="earth-summary">
            <div><span>Excavado real</span><strong>${sim.metrics.excavatedTotalM3.toFixed(1)} m³</strong></div>
            <div><span>Retirado a gestor</span><strong>${sim.metrics.disposedM3.toFixed(1)} m³</strong></div>
            <div><span>Acopio temporal</span><strong>${sim.metrics.stockpiledM3.toFixed(1)} m³</strong></div>
            <div><span>Viajes acreditados (≤12 m³)</span><strong>${sim.trips.length}</strong></div>
          </div>
          <div class="trips-list">
            ${
              sim.trips.length
                ? sim.trips
                    .map(
                      (t) => `<div class="trip-row"><strong>${t.manifestId}</strong> · Sec. ${t.sector} · ${t.volumeM3} m³ · ${t.driver} (${t.truckPlate}) → ${t.destination === 'vertedero_autorizado' ? 'Gestor RCD' : 'Acopio autorizado'} <span>${t.time}</span></div>`
                    )
                    .join('')
                : '<p class="muted-note">Los justificantes aparecerán aquí conforme Dani retire tierras conciliadas con Marta.</p>'
            }
          </div>
        </section>

        <section class="earth-panel">
          <h4>Control topográfico de cotas (Estación Fija · Iván)</h4>
          <table class="topo-table">
            <thead><tr><th>Punto</th><th>Objetivo</th><th>Medido</th><th>Desviación</th><th>Estado</th></tr></thead>
            <tbody>${topoRows}</tbody>
          </table>
        </section>
      </div>

      <h4 class="section-sub">Evidencias registradas y fotografías técnicas (${sim.evidences.length})</h4>
      <div class="evidences-grid">
        ${sim.evidences
          .map(
            (e) => `
          <div class="ev-card">
            ${e.imageDataUrl ? `<img src="${e.imageDataUrl}" alt="${e.title}" class="ev-thumb" />` : ''}
            <div class="ev-body">
              <div class="ev-head"><span>${e.type.toUpperCase()}</span><small>F${String(e.phase).padStart(2, '0')} · ${e.timestamp}</small></div>
              <strong>${e.title}</strong>
              <p>${e.details}</p>
              <small>${e.actor}${e.normRef ? ` · ${e.normRef}` : ''}</small>
            </div>
          </div>`
          )
          .join('')}
      </div>
    `;
  }

  private renderSpecsTab(sim: SimulationEngine, playerPos: { x: number; z: number }): string {
    const obs = ACCESS_POINTS.safeObservationPad;
    const distObs = Math.hypot(playerPos.x - obs.x, playerPos.z - obs.z);
    const checks = verifyManeuverEnvelope({
      gateOpen: sim.flags.gatesConfigured && sim.flags.gateSweepVerified,
      vanBlocking: sim.flags.vanBlockingSweep && sim.flags.vanConflictResolved === 'none',
      trafficIncident: sim.flags.trafficIncidentActive,
      rainActive: sim.flags.rainIncidentActive,
      pedestrianDetourPlaced: sim.flags.pedestrianDetourPlaced,
      playerDistToObsM: distObs,
      luciaVisibleToDriver: sim.flags.visitedUllal || sim.flags.gateSweepVerified,
      activeSector: sim.flags.activeExcavationSector,
    });
    const reconciled = Math.round((sim.metrics.disposedM3 + sim.metrics.stockpiledM3 + sim.metrics.truckLoadedM3) * 10) / 10;
    const diff = Math.round(Math.abs(sim.metrics.excavatedTotalM3 - reconciled) * 10) / 10;

    return `
      <div class="reconcile-banner ${diff > 0.5 ? 'is-warn' : ''}">
        <span>DIAGNÓSTICO EN VIVO · Variante activa: <strong>${sim.flags.machineVariant === 'backhoe_loader' ? 'RETROEXCAVADORA MIXTA (8,4 t)' : 'EXCAVADORA ORUGAS CAT 336'}</strong> · Balance tierras: <strong>${sim.metrics.excavatedTotalM3.toFixed(1)} m³</strong> (Δ ${diff.toFixed(1)} m³)</span>
        <strong>${checks.every((c) => c.passed) ? '✅ ENVOLVENTE VALIDADA' : '⚠️ CONDICIONES PENDIENTES'}</strong>
      </div>

      <h4 class="section-sub">Verificación geométrica de maniobra en Calle Ullal d’Estany (Unidades SI)</h4>
      <div class="env-check-grid">
        ${checks
          .map(
            (c) => `
          <div class="env-check-card ${c.passed ? 'is-ok' : 'is-block'}">
            <div class="env-check-top">
              <strong>${c.label}</strong>
              <span>${c.passed ? '✅ OK' : '⛔ BLOQ'}</span>
            </div>
            <div class="env-check-vals">Medido: <b>${c.measured} ${c.unit}</b> · Requisito: ${c.comparator} ${c.required} ${c.unit} · ${c.source}</div>
            ${c.blockCause ? `<div class="env-cause">Causa: ${c.blockCause}</div>` : ''}
          </div>`
          )
          .join('')}
      </div>

      <h4 class="section-sub">Fichas técnicas de maquinaria y equipos (Medido 3D vs Objetivo fabricante · SI)</h4>
      <div class="specs-grid">
        ${MACHINE_TECHNICAL_SHEETS.map(
          (sheet) => `
          <article class="spec-card">
            <h4>${sheet.name}</h4>
            <div class="spec-sub">${sheet.modelRef} · ${sheet.category}</div>
            <table class="spec-table">
              <thead><tr><th>Parámetro</th><th>Medido</th><th>Objetivo</th><th>Tol.</th><th>Fuente</th></tr></thead>
              <tbody>
                ${sheet.params
                  .map(
                    (p) => `
                  <tr>
                    <td>${p.label}${p.isDidactic ? ' *' : ''}</td>
                    <td><b>${p.measured} ${p.unit}</b></td>
                    <td>${p.target} ${p.unit}</td>
                    <td>±${p.tolerance}</td>
                    <td>${p.source}</td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
            <div class="spec-links">
              ${sheet.normativeRefs
                .map((r) => `<a class="spec-link-chip" href="${r.url}" target="_blank" rel="noopener">${r.code} ↗</a>`)
                .join('')}
            </div>
          </article>`
        ).join('')}
      </div>
    `;
  }

  private renderSettingsTab(sim: SimulationEngine, s: AccessibilitySettings): string {
    return `
      <div class="settings-grid">
        <section class="earth-panel">
          <h4>Ajustes de cámara, accesibilidad y audio</h4>
          <label class="set-row">
            <span>Sensibilidad de cámara (${s.mouseSensitivity.toFixed(1)}×)</span>
            <input type="range" id="set-sens" min="0.4" max="2.2" step="0.1" value="${s.mouseSensitivity}" />
          </label>
          <label class="set-row">
            <span>Movimiento reducido (sin balanceo ni vibración)</span>
            <input type="checkbox" id="set-redmot" ${s.reducedMotion ? 'checked' : ''} />
          </label>
          <label class="set-row">
            <span>Subtítulos de radio y campo</span>
            <input type="checkbox" id="set-subs" ${s.subtitles ? 'checked' : ''} />
          </label>
          <label class="set-row">
            <span>Volumen maestro (${Math.round(s.masterVolume * 100)}%)</span>
            <input type="range" id="set-vmaster" min="0" max="1" step="0.05" value="${s.masterVolume}" />
          </label>
          <label class="set-row">
            <span>Volumen ambiente calle (${Math.round(s.ambientVolume * 100)}%)</span>
            <input type="range" id="set-vamb" min="0" max="1" step="0.05" value="${s.ambientVolume}" />
          </label>
          <label class="set-row">
            <span>Volumen efectos obra y maquinaria (${Math.round(s.sfxVolume * 100)}%)</span>
            <input type="range" id="set-vsfx" min="0" max="1" step="0.05" value="${s.sfxVolume}" />
          </label>
          <label class="set-row">
            <span>Volumen radio UHF (${Math.round(s.radioVolume * 100)}%)</span>
            <input type="range" id="set-vrad" min="0" max="1" step="0.05" value="${s.radioVolume}" />
          </label>
        </section>

        <section class="earth-panel">
          <h4>Registro de comunicaciones de obra (${sim.radioLog.length})</h4>
          <div class="radio-history">
            ${sim.radioLog
              .map(
                (m) => `<div class="rh-item ${m.urgent ? 'urgent' : ''}"><span>[${m.time} · ${m.channel}]</span> <strong>${m.sender}:</strong> ${m.text}</div>`
              )
              .join('')}
          </div>
        </section>
      </div>
    `;
  }

  private bindSettingsEvents(s: AccessibilitySettings): void {
    const emit = () => this.onSettingsChanged?.({ ...s });
    const sens = this.root.querySelector('#set-sens') as HTMLInputElement | null;
    sens?.addEventListener('input', () => { s.mouseSensitivity = parseFloat(sens.value); emit(); });
    const red = this.root.querySelector('#set-redmot') as HTMLInputElement | null;
    red?.addEventListener('change', () => { s.reducedMotion = red.checked; emit(); });
    const sub = this.root.querySelector('#set-subs') as HTMLInputElement | null;
    sub?.addEventListener('change', () => { s.subtitles = sub.checked; emit(); });
    const vm = this.root.querySelector('#set-vmaster') as HTMLInputElement | null;
    vm?.addEventListener('input', () => { s.masterVolume = parseFloat(vm.value); emit(); });
    const va = this.root.querySelector('#set-vamb') as HTMLInputElement | null;
    va?.addEventListener('input', () => { s.ambientVolume = parseFloat(va.value); emit(); });
    const vs = this.root.querySelector('#set-vsfx') as HTMLInputElement | null;
    vs?.addEventListener('input', () => { s.sfxVolume = parseFloat(vs.value); emit(); });
    const vr = this.root.querySelector('#set-vrad') as HTMLInputElement | null;
    vr?.addEventListener('input', () => { s.radioVolume = parseFloat(vr.value); emit(); });
  }
}
