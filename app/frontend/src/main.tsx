import React from 'react';
import {createRoot} from 'react-dom/client';
import './theme/tokens.css';
import './styles/base.css';
import './styles/lab.css';
import './styles/redesign.css';
import ControlHint from './ui/ControlHint';
import EntryApp from './entrance/EntryApp';
import './styles/responsive.css';
import './styles/station.css';
import './styles/controls.css';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root container');
createRoot(container).render(<><EntryApp /><ControlHint /></>);
