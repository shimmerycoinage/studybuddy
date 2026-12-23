import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        login: resolve(__dirname, 'src/pages/login.html'),
        register: resolve(__dirname, 'src/pages/register.html'),
        groups: resolve(__dirname, 'src/pages/groups.html'),
        group: resolve(__dirname, 'src/pages/group.html'),
        question: resolve(__dirname, 'src/pages/question.html'),
        notesDemo: resolve(__dirname, 'notes-demo.html'),
      },
    },
  },
});
