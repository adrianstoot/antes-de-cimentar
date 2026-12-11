import { CABIN_SPECS, EXCAVATION_SECTORS, SITE_POLYGON } from '../simulation/SiteLayout';
import { SimulationEngine } from '../simulation/SimulationEngine';
import { RIO_CENTER, RIO_WIDTH, ULLAL_CENTER, ULLAL_WIDTH } from '../world/StreetPlan';

const STREETS = [
  { points: ULLAL_CENTER.getPoints(85), width: ULLAL_WIDTH },
  { points: RIO_CENTER.getPoints(74), width: RIO_WIDTH },
];

export interface MinimapNpcDot {
  x: number;
  z: number;
  isPrimary?: boolean;
}

/**
 * Minimapa táctico circular giratorio en vivo (Canvas2D Retina, inspirado en Refs 1 y 3):
 * Muestra la trama urbana real de Peñíscola (C/ Ullal, C/ Río, Parc de l'Estany), la parcela exacta,
 * casetas implantadas, sectores de excavación A/B/C, NPCs, baliza dorada pulsante y flecha direccional del jugador.
 */
export class MinimapRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private readonly size = 162;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = this.size * dpr;
    this.canvas.height = this.size * dpr;
    this.canvas.style.width = `${this.size}px`;
    this.canvas.style.height = `${this.size}px`;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
  }

  public render(
    sim: SimulationEngine,
    playerX: number,
    playerZ: number,
    playerYaw: number,
    cameraYaw: number,
    npcs: MinimapNpcDot[],
    elapsed: number
  ): void {
    const ctx = this.ctx;
    const S = this.size;
    const cx = S * 0.5;
    const cy = S * 0.5;
    const R = S * 0.48;
    const scale = 2.05; // pixels per meter (~76m radar diameter!)

    ctx.clearRect(0, 0, S, S);
    ctx.save();

    // Circular radar mask
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    // Dark slate tactical background
    ctx.fillStyle = '#151c26';
    ctx.fillRect(0, 0, S, S);

    // Transform world -> rotated radar space (up = camera forward!)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(cameraYaw);

    const toX = (wx: number) => (wx - playerX) * scale;
    const toY = (wz: number) => (wz - playerZ) * scale;

    // 1. Parc de l'Estany Lagoon (West)
    ctx.fillStyle = '#14444a';
    ctx.fillRect(toX(-74), toY(-45), 32 * scale, 92 * scale);

    ctx.strokeStyle = '#252f3d';
    ctx.lineJoin = 'round';
    for (const { points, width } of STREETS) {
      ctx.beginPath();
      ctx.moveTo(toX(points[0].x), toY(points[0].z));
      for (let i = 1; i < points.length; i++) ctx.lineTo(toX(points[i].x), toY(points[i].z));
      ctx.lineWidth = width * scale;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.ellipse(toX(-16.4), toY(-54.7), 5.55 * scale, 5.05 * scale, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#1e3a2d';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.stroke();

    // 3. Surrounding Building Footprints
    ctx.fillStyle = '#2e3948';
    const bldgs: Array<[number, number, number, number]> = [
      [-22, -36, 17, 11],
      [-23, 33, 16, 12],
      [9, 25, 15, 11],
      [-7, 38, 17, 11],
      [12, 38, 16, 11],
    ];
    for (const [bx, bz, bw, bd] of bldgs) {
      ctx.fillRect(toX(bx), toY(bz), bw * scale, bd * scale);
    }

    // 4. Exact Site Parcel Polygon (Centro de Salud de Peñíscola!)
    ctx.beginPath();
    SITE_POLYGON.forEach((p, idx) => {
      const px = toX(p.x);
      const py = toY(p.z);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = 'rgba(138, 112, 76, 0.34)';
    ctx.fill();
    ctx.strokeStyle = sim.flags.perimeterClosed ? '#38bdf8' : '#e2e8f0';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 5. Excavation Sectors A, B, C (shown from Phase 07+)
    if (sim.phase >= 7) {
      for (const id of ['A', 'B', 'C'] as const) {
        const r = EXCAVATION_SECTORS[id];
        const st = sim.sectors[id].status;
        ctx.fillStyle =
          st === 'bloqueado'
            ? 'rgba(239, 68, 68, 0.45)'
            : st === 'excavado' || st === 'aceptado'
              ? 'rgba(34, 197, 94, 0.38)'
              : st === 'excavando'
                ? 'rgba(245, 158, 11, 0.50)'
                : 'rgba(250, 204, 21, 0.16)';
        ctx.fillRect(toX(r.minX), toY(r.minZ), (r.maxX - r.minX) * scale, (r.maxZ - r.minZ) * scale);
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.55)';
        ctx.lineWidth = 1;
        ctx.strokeRect(toX(r.minX), toY(r.minZ), (r.maxX - r.minX) * scale, (r.maxZ - r.minZ) * scale);
      }
    }

    // 6. Placed Cabins (Plan 808)
    if (sim.flags.cabinsDelivered) {
      ctx.fillStyle = '#60a5fa';
      for (const c of CABIN_SPECS) {
        ctx.save();
        ctx.translate(toX(c.x), toY(c.z));
        ctx.rotate(-c.rotY);
        ctx.fillRect((-c.length * scale) / 2, (-c.width * scale) / 2, c.length * scale, c.width * scale);
        ctx.restore();
      }
    }

    // 7. NPC Dots
    for (const n of npcs) {
      ctx.beginPath();
      ctx.arc(toX(n.x), toY(n.z), n.isPrimary ? 3.8 : 2.6, 0, Math.PI * 2);
      ctx.fillStyle = n.isPrimary ? '#facc15' : '#38bdf8';
      ctx.fill();
    }

    // 8. Pulsing Golden Objective Waypoint
    const wp = sim.getPrimaryWaypoint();
    if (wp) {
      let wx = toX(wp.pos.x);
      let wy = toY(wp.pos.z);
      const distPx = Math.hypot(wx, wy);
      if (distPx > R - 11) {
        wx = (wx / distPx) * (R - 11);
        wy = (wy / distPx) * (R - 11);
      }
      const pulse = 5.5 + Math.sin(elapsed * 5.0) * 2.2;
      ctx.beginPath();
      ctx.arc(wx, wy, pulse, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.78)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(wx, wy, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = '#facc15';
      ctx.fill();
    }

    ctx.restore(); // end world rotation

    // 9. Player Vision Cone + Crisp Yellow Directional Arrow at center!
    ctx.save();
    ctx.translate(cx, cy);
    // Relative player facing angle in radar space
    const relHeading = cameraYaw - playerYaw + Math.PI;
    ctx.rotate(relHeading);

    // Subtle vision cone
    const cone = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
    cone.addColorStop(0, 'rgba(250, 204, 21, 0.32)');
    cone.addColorStop(1, 'rgba(250, 204, 21, 0.0)');
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 30, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fill();

    // Yellow arrow icon
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(5.8, 6.2);
    ctx.lineTo(0, 3.2);
    ctx.lineTo(-5.8, 6.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore(); // end clip

    // 10. Outer glass bezel + orbiting North 'N' compass badge!
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // North direction in rotated radar: world -Z is North -> angle = cameraYaw - PI/2
    const nAng = cameraYaw - Math.PI * 0.5;
    const nx = cx + Math.cos(nAng) * (R - 2);
    const ny = cy + Math.sin(nAng) * (R - 2);
    ctx.beginPath();
    ctx.arc(nx, ny, 9.5, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 10px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny + 0.5);
  }
}
