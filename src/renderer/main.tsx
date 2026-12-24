import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

document.documentElement.classList.add(
  /Mac|iPhone|iPad/.test(navigator.platform) ? 'platform-darwin' : 'platform-other');

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
