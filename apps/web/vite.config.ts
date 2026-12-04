import { defineConfig } from 'vite';

const proxy = { '/api': 'http://localhost:3003' };
export default defineConfig({ server: { proxy }, preview: { proxy }, build: { target: 'es2022' } });
