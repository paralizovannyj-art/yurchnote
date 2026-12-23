import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // Иначе React попадает в чанк редактора и тот грузится сразу
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|use-sync-external-store)[\\/]/, priority: 10 },
            { name: 'supabase', test: /node_modules[\\/]@supabase/ },
            { name: 'markdown', test: /node_modules[\\/](react-markdown|remark-|rehype-|unified|mdast-|micromark|hast-|unist-|vfile)/ },
            { name: 'prosemirror', test: /node_modules[\\/](prosemirror-|@tiptap[\\/]pm|orderedmap|rope-sequence|w3c-keyname)/ },
            { name: 'tiptap', test: /node_modules[\\/]@tiptap/ },
            { name: 'dnd', test: /node_modules[\\/]@dnd-kit/ },
          ],
        },
      },
    },
  },
})
