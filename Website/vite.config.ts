import tailwindcss from '@tailwindcss/postcss';
import vinext from 'vinext';
import {defineConfig} from 'vite';
export default defineConfig({define:{'process.env.NEXT_PUBLIC_RESUME_ENABLED':JSON.stringify('1'),'process.env.NEXT_PUBLIC_RESUME_API_URL':JSON.stringify('')},css:{postcss:{plugins:[tailwindcss()]}},plugins:[vinext()]});
