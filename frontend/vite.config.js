import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  build: {
    rollupOptions: {
      input: {
        ui: resolve(import.meta.dirname, 'ui.html'),
        main: resolve(import.meta.dirname, 'index.html'),
        login: resolve(import.meta.dirname, 'src/pages/login.html'),
        register: resolve(import.meta.dirname, 'src/pages/register.html'),
        groups: resolve(import.meta.dirname, 'src/pages/groups.html'),
        group: resolve(import.meta.dirname, 'src/pages/group.html'),
        question: resolve(import.meta.dirname, 'src/pages/question.html'),
        noteEditor: resolve(import.meta.dirname, 'src/pages/note-editor.html'),
        notesDemo: resolve(import.meta.dirname, 'notes-demo.html'),
      },
    },
  },
});