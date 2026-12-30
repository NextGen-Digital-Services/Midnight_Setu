import './styles/main.css';
import { loadSettings } from './core/storage';
import { GameUI } from './ui/ui';

function bootstrap(): void {
  const settings = loadSettings();
  new GameUI(settings);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
