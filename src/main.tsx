import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ProgressWindow } from './Progress';
import { SettingsWindow } from './Settings';
import { WizardWindow } from './Wizard';
import './styles.css';

const { label } = getCurrentWebviewWindow();
const screens: Record<string, ReactNode> = { wizard: <WizardWindow />, progress: <ProgressWindow />, settings: <SettingsWindow /> };
createRoot(document.getElementById('root')!).render(screens[label] ?? <App />);
