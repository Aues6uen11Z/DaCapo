# DaCapo Frontend

React 19 + TypeScript + Vite + Tailwind CSS frontend for the Wails desktop app.

## Development

```bash
npm install
npm run dev
```

Wails expects the dev server at `http://127.0.0.1:9245`.

## Validation

```bash
npm run typecheck
npm run build
```

`npm run build` writes `dist/`, which is embedded by Wails v3 into `build/bin/DaCapo.exe`.
