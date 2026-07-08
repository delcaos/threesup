import './styles.css';
import type { GameConfig } from './engine/types';
import { renderSetup } from './ui/setup';
import { TableUI } from './ui/table';

const app = document.getElementById('app')!;
let table: TableUI | null = null;

function showSetup(): void {
  table?.destroy();
  table = null;
  renderSetup(app, startGame);
}

function startGame(cfg: GameConfig): void {
  table?.destroy();
  table = new TableUI(app, cfg, { onExit: showSetup, onRestart: startGame });
}

showSetup();
