import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@canvas/design/styles.css';
import './canvas.css';
import { App } from './App';
import { Hint } from './Hint';
import { Mishap } from './Mishap';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Mishap>
        <App />
        <Hint />
      </Mishap>
    </StrictMode>,
  );
}
