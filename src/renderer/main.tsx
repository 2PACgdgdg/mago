import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/global.css';
import './styles/auth.css';
import './styles/app.css';
import './styles/scan.css';
import './styles/engine.css';
import './styles/exec.css';
import './styles/tutorials.css';
import './styles/profile.css';
import './styles/monitor.css';
import './styles/patchnotes.css';
import './styles/updates.css';
import './styles/landing.css';
import './styles/onboarding.css';
import './styles/care.css';
import './styles/play.css';
import './styles/home.css';
import './styles/extreme.css';
import './styles/tools.css';

const root = document.getElementById('root');
if (!root) throw new Error('Elemento #root não encontrado.');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
);
