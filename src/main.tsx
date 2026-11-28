import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles/global.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary
      fallback={(error) => (
        <div style={{ padding: 40, color: '#FCA5A5', background: '#1B130E', height: '100vh' }}>
          <h2>界面发生意外错误</h2>
          <p style={{ whiteSpace: 'pre-wrap' }}>{error.message}</p>
          <p style={{ color: '#F3E5C8' }}>学习进度已自动保存在本地 data/sessions/ 目录，刷新页面即可继续。</p>
          <button onClick={() => window.location.reload()}>刷新页面</button>
        </div>
      )}
    >
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
