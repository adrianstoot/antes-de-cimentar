import './style.css';
import { GameApp } from './engine/GameApp';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const app = new GameApp(canvas);

app.bootstrap().catch((err) => {
  console.error('Error crítico iniciando Antes de Cimentar:', err);
  const st = document.getElementById('loading-status');
  if (st) st.textContent = `Error al iniciar WebGL/Simulador: ${err instanceof Error ? err.message : String(err)}`;
});
