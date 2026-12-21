import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // 체험판(--mode demo)은 GitHub Pages 의 /<저장소 이름>/ 아래에서 열리므로 상대 경로로 빌드한다
  base: mode === 'demo' ? './' : '/',
  server: { port: 5173, proxy: { '/api': 'http://localhost:3001' } },
}));
