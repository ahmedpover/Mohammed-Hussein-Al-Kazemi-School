import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import CloudApp from './CloudApp.jsx';
import { SchoolDialogs } from './SchoolDialogs.jsx';
import './style.css';
import './formal.css';
import './mobile.css';
import './school-sections.css';
createRoot(document.getElementById('root')).render(<SchoolDialogs>{location.protocol==='file:' ? <App /> : <CloudApp />}</SchoolDialogs>);
if (location.protocol === 'https:' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
